# Presentation deck

15 slides for a 10-minute review. Each slide lists the headline, on-screen content, speaker notes and an optional visual.

Design direction: white canvas, black title bar, `#FD8549` accents, `#FFC123` highlights, Plus Jakarta Sans. Use product screenshots rather than stock imagery. Charts and tables should be legible at projector distance.

---

## Slide 1 — Title

**NexusFlow**
Visual IoT Telemetry & Rule Engine

MERN · MongoDB time-series · Socket.IO · MQTT-ready

*Speaker notes:* “NexusFlow is an IoT operations platform: ingest telemetry, evaluate rules, alert the right people, and keep the whole pipeline observable. It runs without hardware, but the hardware path is real.”

*Visual:* product wordmark on black, dashboard crop on the right.

## Slide 2 — The problem

**IoT demos usually stop at the chart.**

- Data lives in the browser, not a database.
- Rules are hard-coded or unsafe.
- Everyone is an administrator.
- Retention and rollups are an afterthought.
- Nothing works until a device is connected.

*Speaker notes:* “The assignment is not ‘draw a dashboard’. It is ‘build the system behind the dashboard’.”

## Slide 3 — The solution

**One pipeline, four surfaces**

1. **Ingest** — simulator or MQTT, same envelope.
2. **Persist** — raw time-series + 1m/1h rollups.
3. **Evaluate** — structured rules, debounce, dedupe.
4. **Operate** — live, alerts, analytics, audit, health.

*Visual:* four-column flow diagram.

## Slide 4 — Architecture

**React → Express → MongoDB, with two ingress adapters**

```
Simulator ─┐
           ├─► ingestTelemetry ─► time-series ─► rollups
MQTT ──────┘         │
                     ├─► rule engine ─► alerts ─► notifications
                     └─► Socket.IO ─► live UI
```

*Speaker notes:* “The simulator is not a mock screen. It calls the same ingestion function as hardware. If MQTT works, the pipeline works.”

## Slide 5 — Live product

**Dashboard and live monitor**

- Fleet pulse, throughput, alert mix, attention devices.
- Up to four device subscriptions.
- Server throttling to one event per device per second.
- 120-sample rolling chart window.

*Visual:* dashboard screenshot + live monitor screenshot, side by side.

*Speaker notes:* point out the socket badge, streaming sample counter and moving chart.

## Slide 6 — Data model

**MongoDB time-series, not a table of JSON blobs**

- `meta.device` meta field, `ts` time field.
- Compound index for device history.
- Partial TTL for raw retention.
- Rollups store sum/count/min/max/last.
- 30 / 90 / 730-day defaults.

*Visual:* document shape snippet and retention table.

## Slide 7 — Rule engine

**Rules are data, never code**

```json
{
  "conditions": {
    "logic": "AND",
    "items": [{ "metric": "temperature", "operator": "gt", "value": 42 }]
  },
  "actions": [{ "type": "alert" }, { "type": "notify", "roles": ["operator"] }]
}
```

- Eight operators, AND/OR, 10 conditions max.
- Cooldown 0–86400 s.
- Partial unique index on active rule+device.
- Auto-resolve when the condition clears.

*Speaker notes:* “No eval, no scripts, no hidden execution. Every rule is validated before it is stored.”

## Slide 8 — Simulator

**Deterministic, controllable, recoverable**

- Five scenarios: standard, heat wave, degradation, network, night shift.
- Seed + scenario + device = reproducible stream.
- Live offline, sensor failure, anomaly and bias controls.
- Backfill capped at 5,000 points.
- Runs resume after restart.

*Visual:* simulator page with runs and controls.

## Slide 9 — Hardware path

**MQTT is an adapter, not a second product**

- Topic: `nexusflow/v1/devices/<id>/telemetry`.
- Same validation, persistence, health, rules and sockets.
- Broker ACLs are the device authentication boundary.
- Actuators permanently disabled.

*Speaker notes:* “Switch `MQTT_ENABLED=true`, publish one JSON message, and it appears in the same live view.”

## Slide 10 — Security

**Server-side authority**

- bcrypt 12, 5 failures → 15-minute lockout.
- 15-minute JWT + rotating HTTP-only refresh cookie.
- Reuse detection revokes the session.
- Four roles, permission middleware, hierarchy guards.
- Zod validation, operator stripping, rate limits.
- Append-only audit with request ids.

*Visual:* role matrix and token lifecycle diagram.

## Slide 11 — Operations

**The unglamorous parts that make it real**

- Health and readiness endpoints.
- Deep diagnostics: DB ping, sockets, jobs, MQTT, retention.
- Lease-protected scheduler jobs.
- CSV exports with row headers and truncation flags.
- Seven report types; every export audited.

*Visual:* health page screenshot.

## Slide 12 — Quality

**Evidence, not claims**

- 41 backend tests across 5 files.
- 22 client tests across 4 files.
- ESLint clean, production build passes.
- Manual browser pass over every page.
- Seven real issues found and fixed during verification.

*Speaker notes:* mention the options-projection bug, the simulator bias bug and the analytics response-envelope bug as examples of verification catching real issues.

## Slide 13 — Demo

**Three minutes, one command**

```bash
npm run demo:memory
```

1. Live telemetry on three devices.
2. Inject an anomaly → critical alert.
3. Acknowledge → notification count drops.
4. Open the audit trail → every action recorded.

*Visual:* terminal + alert screenshot.

## Slide 14 — Trade-offs and next

**Deliberate boundaries**

- Single workspace, single API instance.
- CSV only, in-app + email notifications.
- No actuator surface.

**Next:** Redis socket adapter, maintenance windows, webhook channels, Playwright E2E, OpenAPI generation.

## Slide 15 — Close

**NexusFlow**

Telemetry in. Decisions out. Nothing hidden.

Repository: `README.md` → `docs/` → `npm run demo:memory`

*Speaker notes:* “The demo is deterministic, the hardware path is real, and the safety model is explicit. Thank you — I’m happy to go deeper on the rule engine, the time-series design or the security model.”

---

## Appendix — anticipated questions

**Why MongoDB time-series instead of InfluxDB?**
The assignment fixes MongoDB. Native time-series gives bucket compression and efficient range scans without adding a second datastore; rollups cover long ranges.

**Why not WebSockets for ingestion?**
MQTT is the hardware contract. The browser uses Socket.IO for fan-out, not for device ingress.

**How do you prevent alert storms?**
A partial unique index on active rule+device, plus cooldown and an occurrence counter. Repeated matches update one alert instead of inserting many.

**What happens if two operators start the same device?**
A partial unique index on active simulation runs rejects the second request with a conflict.

**How is the refresh token protected?**
HTTP-only, SameSite=Lax, Secure in production, path-scoped to `/api/v1/auth`, hashed at rest, rotated on every use, reuse revokes the session.

**Can rules execute code?**
No. Conditions are a fixed schema and a pure evaluator. There is no eval, dynamic import or template compilation.

**Can the system control actuators?**
No. The adapter command method always rejects and the flag is forced false.

**How does it scale?**
Stateless API + MongoDB replica set; scheduler already uses leases. Add a Redis Socket.IO adapter and sticky sessions for multi-instance fan-out.

**What is not finished?**
No native mobile app, no PDF exports, no automated browser E2E. Docker runtime verification requires a running daemon.

## Capture list for the deck

1. Dashboard at 1440 px, light theme.
2. Live monitor with at least 15 samples and three device cards.
3. Device detail with the trend chart.
4. Rule editor with two conditions.
5. Alert detail with acknowledge/resolve actions.
6. Simulator runs and controls.
7. Analytics with a 7-day range.
8. Reports catalogue and CSV preview.
9. Users role matrix.
10. System health.
11. Login page.
12. Mobile view of the dashboard.

Use a clean seed (`npm run demo:memory`), hide browser chrome, and capture at 2× scale for crisp projection.
