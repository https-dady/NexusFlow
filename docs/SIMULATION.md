# Simulation

NexusFlow ships with a deterministic simulator so the product can be demonstrated, tested and benchmarked without hardware. The simulator is not a mock: it feeds the same ingestion pipeline, persists to the same time-series collections, evaluates the same rules and emits the same socket events as MQTT.

## Model

```
SimulationScenario  ──1:N──  SimulationRun  ──1:1──  SimulatorAdapter
   behaviour                 state/controls            timer + generator
   sensor overrides          seed/interval             canonical envelopes
```

### Scenario

A scenario defines:

| Field | Meaning |
| --- | --- |
| `name`, `description` | Human labels |
| `intervalSec` | Default tick interval (2–3600 s) |
| `seed` | Base seed for all runs using this scenario |
| `behavior.anomalyChance` | Probability a reading is pushed to its warning/critical band |
| `behavior.sensorFailureChance` | Probability a sensor is omitted (quality `fault`) |
| `behavior.offlineChance` | Probability a whole tick is treated as offline |
| `behavior.temperatureBias` | Constant offset applied to temperature |
| `behavior.humidityBias` | Constant offset applied to humidity |
| `sensorOverrides` | Per-sensor `base`, `amplitude`, `noise` overrides |
| `isTemplate` | Templates are read-only; duplicate to customise |

### Run

A run pins a scenario to one simulated device:

- `seed` (or a random 12-character seed if omitted),
- `intervalSec` (default from scenario or workspace settings),
- `state`: `running`, `paused`, `stopped`, `completed`, `error`,
- `active`: true while it holds the one-active-run-per-device slot,
- `generatedCount`, `startedAt`, `lastTickAt`, `nextTickAt`,
- persisted `controls` for fault injection.

Starting a second active run for the same device returns a conflict; a partial unique index enforces the invariant at the database level.

## Determinism

`createPrng(seed)` hashes `seed:deviceId` with FNV-1a and runs a mulberry32-style generator. Sensor phases are derived from `hash(seed:sensorKey)`.

Consequences:

- The same scenario, device and seed produce the same sequence of readings.
- Re-running a demo with a fixed seed reproduces the same charts, alerts and rule outcomes.
- Tests can assert exact values without sleeping or mocking randomness.

The seed is stored on the run and included in the audit metadata for backfills, so a historical batch can be reproduced.

## Reading generation

Each tick iterates the device's enabled sensors:

| Sensor type | Behaviour |
| --- | --- |
| `temperature` | Random walk (or sine/constant per sensor model), plus scenario bias and control bias |
| `humidity` | Tracks temperature inversely, then random walk noise, plus biases |
| `battery` | Slow downward drift, clamped to 0–100 |
| `uptime` | Increases by the interval each tick |
| `rssi` | Random walk with occasional 8 dBm drops |
| `pressure`, `voltage`, `current`, `co2`, `pm25` | Random walk around the sensor's configured base |
| `custom` | Random walk in the sensor's configured range |

Values are clamped to `[min, max]` and rounded to the sensor's precision. Faulted or randomly failed sensors are omitted from `readings` and marked in `quality` as `fault`.

An anomaly forces the reading to the sensor's `warnHigh` (or `criticalHigh`, or 85% of max). This lets reviewers trigger rules on demand without waiting for chance.

The canonical envelope:

```json
{
  "schemaVersion": 1,
  "deviceId": "NF-ENV-1001",
  "source": "simulator",
  "ts": "2026-11-13T10:00:00.000Z",
  "readings": { "temperature": 4.2, "humidity": 61.8 },
  "quality": { "temperature": "good", "humidity": "good" },
  "meta": { "firmware": "sim-1.0.0", "scenarioId": "652f…" }
}
```

## Runtime

`startSimulation()`:

1. Loads workspace settings; refuses when `simulatorEnabled` is false.
2. Resolves the device and verifies it is simulated, active and not archived.
3. Resolves a scenario (custom or template) and computes the interval, capped by `SIM_MIN_INTERVAL_SEC`.
4. Creates a `SimulationRun` document.
5. Creates a `SimulatorAdapter`, which schedules ticks on a timer.
6. Emits `simulation:status`.

Each tick:

1. Generate an envelope.
2. If the offline control is active (or the scenario rolls offline), mark the device offline without inserting telemetry.
3. Otherwise call `ingestTelemetry`, which persists, updates health, evaluates rules and fans out sockets.
4. Update `generatedCount`, `lastTickAt` and `nextTickAt`.
5. Emit a status event at a throttled cadence.

Pause clears the timer and persists `paused`. Resume recreates the timer with the remaining interval. Stop clears the timer, sets `active: false`, `state: stopped` and `stoppedAt`.

## Live controls

`PATCH /simulator/runs/:id/controls` accepts:

```json
{
  "offline": true,
  "durationSec": 60,
  "sensorFailure": { "key": "temperature", "durationSec": 120, "reason": "Probe disconnected" },
  "clearSensorFailures": true,
  "anomaly": { "key": "temperature", "value": 55, "durationSec": 60 },
  "clearAnomalies": true,
  "bias": { "temperature": 5 }
}
```

- Offline: stops ingestion for the duration, then automatically resumes. `durationSec` is clamped to 5–3600 seconds.
- Sensor failure: omits that sensor from readings for the duration. Repeated injections replace the previous entry for the same key.
- Anomaly: overrides the metric with a fixed value for the duration. Useful for demonstrating a critical rule without changing the scenario.
- Bias: additive per-metric offsets that persist until replaced or the run stops.
- Clear flags remove all failures or anomalies immediately.

Controls are persisted on the run, so a paused or restarted run keeps its injected state until expiry.

## Backfill

`POST /simulator/backfill` generates historical data in one request:

1. Resolve the device and scenario.
2. Default `from` to the largest window that fits under the point cap, or seven days, whichever is smaller.
3. Reject ranges starting before the telemetry retention window.
4. Calculate `count = floor((to - from) / interval) + 1` and reject when it exceeds `SIM_MAX_BACKFILL_POINTS` (default 5000).
5. Generate the batch with the same deterministic generator.
6. Insert with `ingestEnvelopeBatch(..., { backfill: true })`.
7. Audit the operation with the seed, range, interval and inserted/skipped counts.

Backfill bypasses live socket emission for each point but still writes rollups and evaluates rules. This means a backfilled heat wave can produce alerts long after the fact — which is intentional and visible in the audit trail.

## Restart recovery

Simulation runs are persisted, not just in memory.

- On API boot, `recoverSimulations()` loads `{ active: true }` runs when `simulation.autoResume` is enabled.
- Each run is rehydrated with its seed, interval, scenario and controls.
- The first tick is scheduled immediately; `startedAt` is preserved and `generatedCount` continues from the stored value.
- Runs whose device was archived or deleted are marked `error` with a bounded `lastError` message.
- `POST /simulator/recover` is an explicit operator escape hatch.
- `shutdownSimulations()` clears timers on SIGINT/SIGTERM so the process exits cleanly.

The in-memory demo runner (`npm run demo:memory`) seeds three active runs, restarts them on boot and shows this recovery path on every demo start.

## Guardrails

- Maximum four live device subscriptions per socket, independent of simulation count.
- Minimum interval `SIM_MIN_INTERVAL_SEC` (default 2 s) prevents accidental load.
- Interval maximum 3600 s.
- Backfill cap 5000 points per request.
- Retention window check on backfill start.
- One active run per device (unique partial index).
- Simulator can be disabled workspace-wide.
- No actuator commands are generated by the simulator.

## Demo scenarios

The seed creates five scenarios:

| Scenario | Intent |
| --- | --- |
| Standard telemetry stream | Balanced baseline; low anomaly and failure rates |
| Heat wave stress test | +20 °C bias; drives cold-room critical rules |
| Sensor degradation | 8% sensor failure rate; exercises quality and missing readings |
| Network instability | 12% offline chance; exercises health and reconnect handling |
| Night shift baseline | Low variance, negative temperature bias, 15 s interval |

Three runs are queued by the seed: Cold Room A on the heat wave, Server Room and Main Feeder on the standard stream. This produces live charts and at least one critical alert shortly after boot.

## Testing the simulator

Unit tests cover:

- deterministic output for a fixed seed,
- clamping and rounding to sensor ranges,
- humidity coupling,
- anomaly and failure injection,
- backfill count limits.

See [TESTING.md](TESTING.md) for commands. To verify end to end, start the demo, open **Live monitor**, select the running devices and watch the sample counter increase. Open **Simulator** to pause a run and confirm the sample counter stops while the socket stays connected.
