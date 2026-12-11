# Database design

NexusFlow uses a single MongoDB database (default `nexusflow`). Operational documents live in ordinary collections; telemetry uses MongoDB's native **time-series** collection, with pre-aggregated rollups for charts and analytics.

## Collections at a glance

| Collection | Model | Purpose | Retention |
| --- | --- | --- | --- |
| `users` | `User` | Accounts, roles, preferences, lockout state | Permanent |
| `sessions` | `Session` | Refresh-token families and revocation | TTL at `expiresAt` |
| `accounttokens` | `AccountToken` | Password-reset and invite tokens | TTL at `expiresAt` |
| `devices` | `Device` | Device registry, sensor definitions, health | Permanent (soft archive) |
| `deviceactivities` | `DeviceActivity` | Configuration history | 180 days |
| `devicestatushistories` | `DeviceStatusHistory` | Status transitions and reasons | 365 days |
| `telemetry` | `Telemetry` | Raw readings (time-series) | 30 days (configurable) |
| `telemetryrollups` | `TelemetryRollup` | 1-minute and 1-hour aggregates | 90 / 730 days |
| `rules` | `Rule` | Structured rule definitions | Permanent (soft archive) |
| `ruleexecutions` | `RuleExecution` | Evaluation outcomes | 90 days |
| `alerts` | `Alert` | Alert lifecycle and occurrences | Permanent |
| `notifications` | `Notification` | Per-user inbox | 90 days |
| `simulationscenarios` | `SimulationScenario` | Scenario templates and custom scenarios | Permanent (soft archive) |
| `simulationruns` | `SimulationRun` | Run state, controls, counters | Permanent |
| `systemsettings` | `SystemSettings` | Single workspace settings document | Permanent |
| `auditlogs` | `AuditLog` | Append-only security and change trail | 365 days |
| `joblocks` | `JobLock` | Scheduler leases | Overwritten/expired |

Mongoose model names are pluralised into collection names; the telemetry and rollup collections are explicitly named.

## Telemetry time-series collection

Created by `initializeDatabase()` (and by `createCollection`) with:

```js
db.createCollection('telemetry', {
  timeseries: {
    timeField: 'ts',
    metaField: 'meta',
    granularity: 'seconds',
  },
});
```

Document shape:

```json
{
  "ts": "2026-11-13T10:00:00.000Z",
  "meta": {
    "device": "652f…",
    "deviceKey": "NF-ENV-1001",
    "source": "simulator",
    "deviceType": "temperature_humidity"
  },
  "metrics": { "temperature": 4.2, "humidity": 61.8, "battery": 98, "rssi": -56 },
  "quality": { "temperature": "good" },
  "seq": 1042,
  "backfill": false
}
```

Why this shape:

- `meta` holds the dimensions used for filtering and grouping. MongoDB stores one bucket per meta-value combination, which keeps device queries efficient.
- Metrics remain a flexible map so custom devices can define arbitrary numeric keys without a migration.
- `quality` carries per-metric status (`good`, `degraded`, `missing`, `sensor_failure`) without changing the metric value type.
- `seq` is retained for diagnostics; ingestion does not reject out-of-order or duplicate sequence numbers.
- `backfill` distinguishes historical generation from live ingestion in exports and analytics.

### Raw retention

`syncTelemetryRetention(days)` creates a TTL index on `ts` with a **partial filter** on `meta.device`:

```js
collection.createIndex(
  { ts: 1 },
  {
    expireAfterSeconds: days * 86400,
    name: 'telemetry_ttl',
    partialFilterExpression: { 'meta.device': { $exists: true } },
  }
);
```

The partial filter avoids TTL conflicts with MongoDB's internal time-series bucket documents. Changing retention in settings calls the same routine; the old index is dropped and recreated with the new window. The scheduler also trims data as a backstop.

Default: 30 days. Maximum: 365 days.

## Rollups

`telemetryrollups` stores one document per device, resolution and bucket:

```json
{
  "device": "652f…",
  "deviceKey": "NF-ENV-1001",
  "resolution": "1m",
  "bucketStart": "2026-11-13T10:00:00.000Z",
  "metrics": {
    "temperature": { "sum": 246.4, "count": 60, "min": 3.8, "max": 5.1, "last": 4.4 }
  },
  "sampleCount": 60,
  "expireAt": "2027-02-11T10:00:00.000Z"
}
```

- Writes are idempotent upserts keyed by `{ device, resolution, bucketStart }`.
- `expireAt` is computed per bucket from the configured retention, and a TTL index with `expireAfterSeconds: 0` removes expired buckets.
- 1-minute rollups default to 90 days; hourly rollups to 730 days.
- The hourly job repairs recent windows; live ingestion updates both resolutions immediately.
- Query resolution is chosen by range: raw for short windows, `1m` for up to 7 days, `1h` beyond that.

Rollup read model: `sum`, `count`, `min`, `max`, `last` per metric. Averages are computed as `sum / count` at read time, never stored as a lossy float.

## Indexes

### Users and sessions

```
users.email                      unique
users.role                       index
users.status                     index
sessions.tokenHash               unique
sessions.expiresAt               TTL (0)
sessions.user + createdAt        index
accounttokens.tokenHash          unique
accounttokens.expiresAt          TTL (0)
accounttokens.user + type + createdAt
```

### Devices

```
devices.deviceId                 unique
devices.status + type            compound
devices.name                     index
devices.archivedAt               index
devices.status                   index
devices.type                     index
devices.source                   index
```

### Telemetry and rollups

```
telemetry.meta.device + ts       compound (descending ts)
telemetry.ts                     partial TTL (meta.device exists)
telemetryrollups.device + resolution + bucketStart   unique
telemetryrollups.expireAt        TTL (0)
telemetryrollups.resolution + bucketStart
telemetryrollups.device + resolution + bucketStart
```

### Rules, executions and alerts

```
rules.severity + enabled
rules.deviceSelector.mode
rules.enabled
rules.archivedAt
ruleexecutions.rule + createdAt
ruleexecutions.device + createdAt
ruleexecutions.status
ruleexecutions.createdAt         TTL 90 days
alerts.status + severity + triggeredAt
alerts.device + triggeredAt
alerts.rule + device + triggeredAt
alerts.dedupeKey                 unique, partial { active: true }
```

The partial unique index on `dedupeKey` is the concurrency guard against alert storms: only one **active** alert may exist for a given rule+device key. Historical resolved alerts keep their dedupe key without blocking new ones.

### Simulation

```
simulationruns.state + createdAt
simulationruns.device            unique, partial { active: true }
simulationscenarios.name
simulationscenarios.isTemplate + archivedAt
```

The partial unique index enforces one active run per device even if two operators press Start simultaneously.

### Operational logs

```
auditlogs.createdAt              TTL 365 days
auditlogs.createdAt (desc)
auditlogs.category + createdAt
deviceactivities.device + createdAt
deviceactivities.createdAt       TTL 180 days
devicestatushistories.device + changedAt
devicestatushistories.changedAt  TTL 365 days
notifications.recipient + readAt + createdAt
notifications.createdAt          TTL 90 days
```

## Write paths

### Ingestion

1. Resolve device by `deviceId`; reject missing or archived.
2. Normalise readings (finite numbers, metric key length/format).
3. `Telemetry.insertMany` (single or batch, unordered).
4. Upsert 1m and 1h rollup buckets.
5. Update the device's `lastSeenAt`, `lastTelemetryAt`, last battery/signal/uptime and health.
6. Evaluate rules and write `RuleExecution` + `Alert` + `Notification` documents as needed.

The pipeline does not rely on multi-document transactions. Ordering and idempotent upserts make partial failure recoverable: the next reading repairs the current state, and the hourly job repairs rollups.

### Alert creation

The service computes a deterministic `dedupeKey` (`rule:<ruleId>:device:<deviceId>`), then attempts an update-or-insert. A duplicate key error is interpreted as "active alert already exists" and increments the occurrence count inside the cooldown instead of failing the ingestion request.

### Seed

`seedDemoData()` is idempotent per collection:

- users are upserted by email;
- devices by `deviceId`;
- scenarios by name;
- rules by name;
- telemetry only when the device has no history;
- alerts only when no `seed:` dedupe keys exist;
- simulation runs are queued and resumed by the server on boot.

This keeps local resets predictable and avoids duplicating demo data on restart.

## Query patterns

- **Latest point per device** — `find({ 'meta.device': { $in: ids } }).sort({ ts: -1 })` with a per-device limit, or the rollup `last` values for large fleets.
- **Series** — raw for short windows, rollups for long windows, with metric projection to keep payloads small.
- **Dashboard counts** — aggregation on devices and alerts; throughput uses rollups grouped with `$dateTrunc`.
- **Reports** — paginated at the service boundary and capped before CSV generation to protect memory.

## Operational guidance

- Use a replica set in production. Time-series collections work on standalone MongoDB 7, but replica sets provide durability and transactions for future needs.
- Monitor index sizes and the `telemetry` bucket count. TTL deletes are background operations and do not free disk immediately.
- Run `db.adminCommand({ compact: 'telemetry' })` only during maintenance if disk reclamation is required.
- Back up with `mongodump` or a managed snapshot. Include `systemsettings` and `users`; telemetry can be regenerated by the simulator but audit logs cannot.
- Do not edit `auditlogs` in place. They are the compliance record.
- Changing retention drops and recreates the TTL index; schedule it during low write volume.

## Migrations

The project intentionally avoids a migration framework. Schema changes should be additive and backward compatible, with indexes created in `ensureIndexes()`. For destructive changes:

1. Deploy code that reads both shapes.
2. Backfill with a one-off script under `server/scripts/`.
3. Remove the old field in a later release.

The seed and bootstrap routines are safe to run repeatedly, which covers fresh environments and demos.
