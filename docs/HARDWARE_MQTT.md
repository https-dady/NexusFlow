# Hardware ingestion over MQTT

NexusFlow is simulation-first but hardware-ready. The MQTT bridge is a thin ingress adapter: it parses a topic and payload, then calls the same ingestion service used by the simulator. Everything downstream — validation, time-series persistence, rollups, health, rules, alerts, notifications and sockets — is identical.

> **Safety:** the bridge subscribes to telemetry topics only. It does not publish commands and there is no actuator path. `ACTUATORS_ENABLED` is forced to `false` by configuration.

## Topic contract

Default prefix: `nexusflow/v1` (`MQTT_TOPIC_PREFIX`).

Subscribe patterns:

```
nexusflow/v1/devices/+/telemetry
nexusflow/v1/devices/+/readings
```

The `+` segment is the device id, for example:

```
nexusflow/v1/devices/NF-ENV-1001/telemetry
nexusflow/v1/devices/NF-ENV-1001/readings
```

The bridge extracts the device id from the topic, but a `deviceId` in the payload takes precedence. The device must already exist in NexusFlow and be assigned `source: "mqtt"`; unknown or archived devices are rejected and logged.

## Payload

Minimal:

```json
{
  "readings": { "temperature": 4.2, "humidity": 61.8, "battery": 98 }
}
```

Full:

```json
{
  "schemaVersion": 1,
  "deviceId": "NF-ENV-1001",
  "ts": "2026-11-13T10:00:00.000Z",
  "seq": 1042,
  "readings": { "temperature": 4.2, "humidity": 61.8, "battery": 98, "rssi": -56 },
  "quality": { "temperature": "good", "humidity": "good" },
  "meta": { "firmware": "fw-2.1.0", "site": "warehouse-north" }
}
```

Field rules:

| Field | Required | Notes |
| --- | --- | --- |
| `readings` | Yes | Object of metric key → finite number. `metrics` is accepted as an alias. |
| `deviceId` | No | Overrides the topic device id. Must match a provisioned device. |
| `ts` | No | ISO 8601. Defaults to ingestion time. |
| `seq` | No | Integer for diagnostics; duplicates are stored, not dropped. |
| `quality` | No | Object of metric key → short status string. |
| `meta` | No | Small object copied into the telemetry `meta` (avoid unbounded data). |

Metric keys should match the device's sensor keys so charts, health and rules interpret them correctly. Extra numeric metrics are stored but have no sensor metadata; they will not appear in sensor-driven UI.

## Envelope normalisation

The bridge builds:

```js
{
  schemaVersion: payload.schemaVersion ?? 1,
  deviceId,
  source: 'mqtt',
  ts: payload.ts,
  readings: payload.readings ?? payload.metrics,
  quality: payload.quality,
  seq: payload.seq,
  meta: payload.meta
}
```

`source` is always forced to `mqtt`, regardless of what the payload claims. The ingestion service then:

- validates the device and readings,
- normalises metric keys and finite values,
- stores the raw point with `meta.device`, `meta.deviceKey`, `meta.source`, `meta.deviceType`,
- updates the device's last-seen, battery, signal and uptime,
- recomputes health and emits `device:status` if it changed,
- upserts 1-minute and 1-hour rollups,
- evaluates active rules and creates alerts/notifications,
- emits `telemetry:new` to subscribed sockets (throttled to 1/s per device).

## Provisioning a hardware device

1. Sign in as an administrator or operator.
2. Open **Devices → Add device**.
3. Choose the device type and set **source** to **MQTT**.
4. Define sensors whose keys match your payload (for example `temperature`, `humidity`, `battery`).
5. Save. The device id is generated (`NF-…`) and shown on the detail page.
6. Publish to `nexusflow/v1/devices/<deviceId>/telemetry`.

Tips:

- Set `warnLow`/`warnHigh`/`criticalLow`/`criticalHigh` so health and rules have meaningful bands.
- Set `model` fields even for hardware devices if you also want to run the simulator against them.
- Device source is immutable after creation; create a new device if you need to switch source.

## Broker setup

### Docker Compose profile

`docker-compose.yml` includes an optional Mosquitto service:

```bash
docker compose --env-file .env.docker --profile mqtt up -d
```

Configuration: `docker/mosquitto.conf`. It allows anonymous access for local demos. **Do not expose it publicly.** For production:

- enable `allow_anonymous false`,
- create per-device or per-gateway users,
- terminate TLS on 8883,
- restrict the broker to the private network,
- keep the bridge credentials in secrets, not the image.

Enable the bridge in the app environment:

```env
MQTT_ENABLED=true
MQTT_URL=mqtt://mqtt:1883
MQTT_TOPIC_PREFIX=nexusflow/v1
MQTT_USERNAME=nexusflow
MQTT_PASSWORD=…
```

### Local broker

Any MQTT 3.1.1/5 broker works. With Mosquitto installed locally:

```conf
listener 1883
allow_anonymous true
```

```bash
mosquitto -c mosquitto.conf
```

Set `MQTT_ENABLED=true` and `MQTT_URL=mqtt://127.0.0.1:1883` in `.env`, restart the API, and confirm the health page shows the bridge connected.

## Publishing a test reading

Using Mosquitto clients:

```bash
mosquitto_pub \
  -h 127.0.0.1 -p 1883 \
  -t nexusflow/v1/devices/NF-ENV-1001/telemetry \
  -m '{"readings":{"temperature":4.2,"humidity":61.8,"battery":98,"rssi":-56}}'
```

Expected result:

1. `GET /api/v1/telemetry/latest?deviceIds=NF-ENV-1001` returns the point.
2. The Live monitor shows the device when subscribed.
3. The device detail chart gains a point.
4. If a rule matches, an alert appears in the alert centre and a notification is created.

Using MQTT.js:

```js
import mqtt from 'mqtt';

const client = mqtt.connect('mqtt://127.0.0.1:1883');
client.on('connect', () => {
  client.publish(
    'nexusflow/v1/devices/NF-ENV-1001/telemetry',
    JSON.stringify({
      ts: new Date().toISOString(),
      readings: { temperature: 4.2, humidity: 61.8 },
    })
  );
  client.end();
});
```

## QoS and delivery

The bridge subscribes with QoS 1. Broker redelivery can produce duplicate points; `seq` is stored for diagnosis but the pipeline is intentionally idempotent at the state level (last-seen, health, rollups) rather than deduplicating every raw point. If duplicates are unacceptable, use QoS 0 for high-frequency telemetry or add device-side sequencing and a unique index on `(device, seq)` in a future iteration.

Clean session is enabled, so the bridge does not receive a backlog after downtime. Historical gaps can be filled with the simulator's backfill or a device replay.

## Failure handling

| Condition | Behaviour |
| --- | --- |
| Invalid JSON | Increment error counter, log warning, drop message |
| Missing device id | Increment error counter, drop |
| Unknown/archived device | Ingestion throws; bridge logs and increments error counter |
| Non-numeric readings | Ingestion rejects; bridge logs and increments |
| Broker unreachable | Client reconnects every 5 s; health shows disconnected and the last error |
| API restart | Bridge reconnects; clean session means no replay |

Counters and connection state are exposed on **System health** (`/system/mqtt`).

## Security checklist

- Never expose Mosquitto anonymously to the internet.
- Use TLS (`mqtts://`) and per-device credentials.
- Restrict topic ACLs so a device can publish only to its own `devices/<id>/…` tree.
- Keep `MQTT_PASSWORD` out of source control and logs; the logger redacts it.
- Put the broker on a private network shared with the API.
- Monitor rejected-message counters for abuse or misconfiguration.
- Remember that ingestion is authorised by the bridge's service identity, not by the device. Broker ACLs are the device authentication boundary.

## Extending the adapter

To support another protocol (HTTP webhook, LoRaWAN, OPC-UA):

1. Validate and normalise the inbound payload into the canonical envelope.
2. Call `ingestTelemetry` or `ingestEnvelopeBatch`; do not write models directly.
3. Add connection state and counters to `runtime/state.js` and the health page.
4. Add integration tests with a fake transport.
5. Keep command/actuator support out unless the safety model is explicitly redesigned.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the pipeline boundary and [API.md](API.md) for the ingestion envelope.
