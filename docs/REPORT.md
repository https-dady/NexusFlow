# NexusFlow — Project Report

**Visual IoT Telemetry & Rule Engine**

Version 1.0 · November 2026

---

## Abstract

NexusFlow is a full-stack IoT operations platform for ingesting device telemetry, evaluating threshold rules, and surfacing alerts in real time. It combines a React single-page application with an Express API, MongoDB time-series storage and Socket.IO fan-out. The system is simulation-first: a deterministic simulator produces realistic device streams without hardware, while an MQTT bridge accepts the same envelope from physical devices. Every reading traverses one ingestion pipeline that persists raw data, maintains one-minute and one-hour rollups, updates device health, evaluates structured rules, and publishes alerts and notifications. Role-based access control, audit logging, CSV reporting and operational diagnostics make the project suitable for demonstration as a production-style system rather than a UI prototype.

**Keywords:** IoT, telemetry, rule engine, MERN, MongoDB time-series, Socket.IO, MQTT, React, observability.

---

## 1. Introduction

Operational teams need a single place to answer four questions:

1. Are my devices alive and healthy?
2. What is happening right now?
3. What happened over time?
4. Which conditions should notify me automatically?

Most student IoT projects stop at a dashboard fed by random numbers. NexusFlow treats telemetry as a pipeline: ingress, validation, persistence, aggregation, evaluation, notification and audit. The visual layer is a first-class deliverable, but it is backed by real persistence, real authentication and a real rule engine.

The project was built for the Infotact Solutions assignment window (10 November – 10 December 2026) with a fixed MERN and JavaScript-only stack.

## 2. Problem statement

IoT prototypes commonly suffer from:

- **Disconnected demos** — charts generated in the browser with no storage or API.
- **Unsafe automation** — rules expressed as arbitrary code, or no rule engine at all.
- **Single-role access** — everyone can edit everything, with no audit trail.
- **Unbounded data** — raw readings retained forever, or deleted with no rollup strategy.
- **Hardware dependency** — nothing can be demonstrated until a device is present.
- **Fake real-time** — polling every second and calling it streaming.

NexusFlow addresses each directly: server-side persistence, a structured rule model, four roles with server enforcement, time-series retention with rollups, a deterministic simulator, and Socket.IO with server-side throttling.

## 3. Objectives

| # | Objective | Outcome |
| --- | --- | --- |
| 1 | Implement secure authentication and RBAC | JWT access token + rotating refresh cookie, four roles, lockout, audit |
| 2 | Provide real-time and historical telemetry | Socket.IO live monitor, raw/1m/1h queries, CSV export |
| 3 | Build a safe structured rule engine | Validated JSON conditions, eight operators, AND/OR, cooldown and dedupe |
| 4 | Manage devices end to end | Provision, edit, sensor sets, health, archive/restore, activity |
| 5 | Simulate realistically | Five scenarios, deterministic generator, live controls, backfill |
| 6 | Be hardware-ready | MQTT bridge sharing the ingestion pipeline, no actuator path |
| 7 | Operate the system | Dashboard, analytics, alerts, notifications, logs, reports, health, settings, users |
| 8 | Deliver quality evidence | Automated tests, docs, Docker assets, demo script |

## 4. Scope

### Included

- Single-tenant workspace with four fixed roles.
- Device registry for five device types plus custom devices.
- Telemetry ingestion from simulator and MQTT.
- Raw, one-minute and one-hour time-series query paths.
- Rule evaluation with alert lifecycle and role-targeted notifications.
- Dashboard, live monitor, analytics, logs, reports, users, settings, profile and health pages.
- CSV exports and append-only audit.
- Docker Compose deployment and an in-memory demo runner.

### Excluded

- Actuator control. Commands are permanently rejected by policy.
- Multi-tenancy and organisation switching.
- Arbitrary scripting or user-supplied code in rules.
- PDF report generation (CSV only).
- Billing, mobile applications and public device APIs.

## 5. Technology review

| Layer | Technology | Reason |
| --- | --- | --- |
| UI | React 19, Vite 8 | Fast HMR, modern JSX runtime, lazy routes |
| Styling | Tailwind CSS v4 | Token-driven design system without hand-written CSS architecture |
| Routing | React Router 7 | Nested layouts, lazy pages, route guards |
| State | Redux Toolkit + RTK Query | Auth/UI slices, cache-aware server state, one API slice |
| HTTP | Axios | Interceptors for bearer token and one-shot refresh/retry |
| Charts | Recharts 3 | Composable SVG charts with responsive containers |
| Icons | Lucide React | Consistent icon set |
| API | Node.js 24, Express 5 | Mature middleware ecosystem, async error propagation |
| Database | MongoDB 7 + Mongoose 9 | Native time-series collections, flexible metric maps |
| Real time | Socket.IO 4 | Auth handshake, rooms, acknowledgements, reconnect |
| IoT | MQTT.js | Lightweight hardware ingress |
| Auth | JWT + bcrypt | Short-lived access tokens, slow password hashing |
| Validation | Zod 4 | One schema for body, query and params |
| Logging | Pino | Structured, fast, request-scoped |
| Tests | Vitest, Supertest, Testing Library | Fast unit and integration coverage |
| Tooling | ESLint 9, Prettier 3 | Consistent code quality |
| Deployment | Docker multi-stage, Compose | Reproducible app + database stack |

The stack intentionally avoids TypeScript per the assignment constraint. Runtime validation compensates at the API boundary.

## 6. System analysis

### Actors

| Actor | Goals |
| --- | --- |
| Super Admin | Full control, including administrators and security audit |
| Administrator | Operate the workspace, manage operators/viewers, cannot escalate roles |
| Operator | Run simulations, tune rules, acknowledge alerts, export reports |
| Viewer | Read-only observability |

### Core use cases

1. Sign in, refresh silently, sign out everywhere.
2. Provision a device and define its sensors.
3. Start/pause/stop a simulation and inject faults.
4. Publish hardware readings over MQTT.
5. Watch live telemetry for up to four devices.
6. Query history and export CSV.
7. Create a rule and test it against latest data.
8. Acknowledge and resolve alerts.
9. Review rule executions and audit events.
10. Monitor database, jobs, sockets, MQTT and retention.

### Non-functional requirements

- **Security** — no secrets in the client, server-enforced permissions, safe cookies.
- **Performance** — indexed time-series queries, rollups for long ranges, throttled sockets.
- **Reliability** — idempotent ingestion, lease-protected jobs, simulator recovery, dedupe.
- **Operability** — structured logs, request ids, health/readiness, audited changes.
- **Usability** — responsive layout, explicit empty/error/loading states.
- **Maintainability** — module boundaries, validated inputs, tests and documentation.

## 7. Architecture

```
React SPA ──REST + Socket.IO──► Express API
                                  ├─ auth / RBAC / validation / audit
                                  ├─ devices, rules, alerts, users, settings
                                  ├─ ingestion ─► MongoDB time-series + rollups
                                  ├─ rule engine ─► alerts ─► notifications
                                  └─ scheduler + health
                                        ▲              ▲
                                 Simulator        MQTT bridge
```

### Layers

- **Presentation** — pages, layout shell, UI primitives, chart kit, Redux store.
- **API** — routes, middleware, Zod validation, controllers.
- **Domain** — services for auth, users, devices, telemetry, rules, alerts, notifications, analytics, reports, logs, settings, simulator, system.
- **Persistence** — Mongoose models, indexes, time-series bootstrap, seed.
- **Integration** — simulator adapter, MQTT bridge, email, Socket.IO.
- **Runtime** — scheduler leases, in-process simulation registry, health state.

### Key decisions

1. **One ingestion function.** Simulator, MQTT and manual ingest all call the same service. Source is metadata.
2. **Data-driven rules.** A flat list of comparisons joined by AND/OR, validated by Zod, evaluated by a pure function.
3. **Time-series first.** MongoDB `timeseries` with `meta.device` as the meta field, plus rollups for longer ranges.
4. **Stateless auth.** Access tokens in memory; refresh tokens hashed in MongoDB and rotated per use.
5. **No transaction dependency.** Idempotent upserts and partial unique indexes instead of multi-document transactions.
6. **Deterministic simulation.** FNV-1a + mulberry32 with a seed per run and sensor phases.

## 8. Database design

### Collections

`users`, `sessions`, `accounttokens`, `devices`, `deviceactivities`, `devicestatushistories`, `telemetry`, `telemetryrollups`, `rules`, `ruleexecutions`, `alerts`, `notifications`, `simulationscenarios`, `simulationruns`, `systemsettings`, `auditlogs`, `joblocks`.

### Telemetry

```js
{
  ts: Date,
  meta: { device: ObjectId, deviceKey: 'NF-ENV-1001', source: 'simulator', deviceType },
  metrics: { temperature: 4.2, humidity: 61.8, battery: 98 },
  quality: { temperature: 'good' },
  seq: 1042,
  backfill: false
}
```

- Time-series collection: `timeField: ts`, `metaField: meta`, `granularity: seconds`.
- Compound index `{ 'meta.device': 1, ts: -1 }`.
- Partial TTL index on `ts` for raw retention (default 30 days), excluding internal bucket documents.

### Rollups

One document per `{ device, resolution, bucketStart }` containing `sum`, `count`, `min`, `max`, `last` per metric, `sampleCount` and `expireAt`. Averages are computed at read time, avoiding lossy stored floats. A TTL index removes expired buckets.

### Alert dedupe

A partial unique index on `dedupeKey` where `active: true` guarantees at most one active alert per rule+device. Repeated matches increment `occurrenceCount` and update `lastObservedAt`; historical alerts keep their key without blocking future ones.

### Retention

| Data | Default |
| --- | --- |
| Raw telemetry | 30 days |
| 1-minute rollups | 90 days |
| Hourly rollups | 730 days |
| Rule executions | 90 days |
| Notifications | 90 days |
| Device activity | 180 days |
| Status history | 365 days |
| Audit logs | 365 days |

## 9. Implementation

### Authentication and RBAC

- bcrypt cost 12; password policy 10+ chars with upper, lower and digit.
- Five failures → 15-minute lockout.
- JWT access token, 15-minute lifetime, issuer/audience checked, `tokenVersion` and session id embedded.
- Refresh token: 48 random bytes, SHA-256 hash stored, HTTP-only `nf_rt` cookie, rotation and reuse detection.
- Permission middleware on every protected route; hierarchy rules for user management.
- Socket handshake repeats the same checks.

### Devices and telemetry

- Device ids generated from type prefixes (`ENV`, `PWR`, `PRS`, `AIR`, `DEV`).
- Sensors carry key, label, type, unit, range, precision, warning/critical bands and a simulator model.
- Ingestion normalises numbers, rejects unknown/archived devices, writes raw points, upserts rollups, updates last-seen/battery/signal/uptime and health, evaluates rules and emits sockets.
- Batch ingestion supports seed and backfill with `ordered: false`.

### Rule engine

- `conditions: { logic: 'AND' | 'OR', items: [{ metric, operator, value, value2? }] }`.
- Operators: `gt`, `gte`, `lt`, `lte`, `eq`, `neq`, `between`, `outside`.
- `actions: [{ type: 'alert' | 'notify', roles?, message? }]`.
- Device selector: all, by type, or explicit ids.
- Cooldown 0–86400 s, severity info/warning/critical, enable/disable, soft archive.
- Short-lived cache invalidated on writes.
- Missing metrics fail the comparison safely; unknown operators cannot be stored.

### Alerts and notifications

- Lifecycle: open → acknowledged → resolved; auto-resolve when a later reading stops matching.
- Dedupe index plus cooldown; occurrence counters prevent storms.
- Notifications are per-user with type, severity, link and source references.
- Unread counts and new alerts are pushed over user/device rooms.
- Audit records acknowledgement, resolution and bulk actions.

### Simulation

- Five seeded scenarios: standard, heat wave (+20 °C), sensor degradation, network instability, night shift.
- Run state persisted (`running`, `paused`, `stopped`), one active run per device enforced by a partial unique index.
- Live controls: offline, sensor failure, anomaly, per-metric bias; all time-bounded except bias.
- Backfill capped at 5000 points and restricted to the retention window.
- Runs resume after restart when auto-resume is enabled.

### Frontend

- Lazy-loaded routes with `Suspense`; protected pages wrapped in `PermissionGate`.
- Access token in memory; Axios interceptor performs one refresh and retries the original request.
- RTK Query endpoints cover every API surface; tags drive invalidation after mutations.
- Socket singleton plus hooks for telemetry, alerts, notifications and connection state.
- Reusable UI primitives: buttons, cards, badges, tables, dialogs, drawers, tabs, forms, toasts, skeletons, empty and error states.
- Charts: area, multi-line, severity bars, distribution and sparklines with consistent tokens.
- Responsive layout: collapsible sidebar on small screens, scrollable tables, fluid grids.

### Design system

| Token | Value |
| --- | --- |
| Ink | `#000000` |
| Flame | `#FD8549` |
| Gold | `#FFC123` |
| Mist | `#F1F3F5` |
| Warm gold | `#DDBD72` |
| Display face | Plus Jakarta Sans (Sofia Pro unavailable, self-hosted fallback) |

The visual language follows the supplied Dribbble reference: high-contrast black navigation, warm accent cards, generous whitespace, rounded surfaces, compact uppercase eyebrow labels and data-dense but calm tables.

## 10. Security

- Helmet headers, explicit CORS allow-list, 1 MB body limit.
- Zod validation and recursive stripping of Mongo operators and prototype keys.
- Regex escaping for search; bounded pagination and exports.
- Login/registration/reset/ingest rate limits; global API limiter.
- HTTP-only, `SameSite=Lax`, `Secure`-in-production refresh cookie scoped to `/api/v1/auth`.
- Refresh rotation with reuse detection; session revocation and `tokenVersion`.
- Password reset and invitation tokens stored hashed, single-use and expiring.
- Secrets never returned by settings or health; logger redaction; production startup checks.
- Actuators hard-disabled in configuration and adapter code.
- Append-only audit with actor, action, target, IP, user agent and request metadata.

## 11. Testing and results

### Automated

| Suite | Result |
| --- | --- |
| Server unit + integration | 41 tests passing across 5 files |
| Client unit/component | 22 tests passing across 4 files |
| ESLint | 0 errors |
| Production build | Successful Vite bundle |

Backend integration tests run against an in-memory MongoDB and cover auth/RBAC, devices, ingestion, rules, alerts, dashboards, analytics, reports, logs, settings, system health and the simulator lifecycle.

### Manual verification

The running demo was exercised in a real browser:

- dashboard aggregates and charts;
- device inventory and detail with live snapshot and history;
- live monitor with 15+ streaming samples and no console errors;
- alerts, rules, simulator, analytics, reports, logs, users, settings, profile and health;
- responsive layouts at desktop and mobile widths;
- CSV download headers;
- role-specific navigation and actions.

### Defects found and fixed during verification

1. **Device options projection** returned empty sensor objects, breaking the live metric selector and charts. Fixed by selecting the full `sensors` array.
2. **Live subscription order** selected offline devices first. Fixed to prioritise online devices.
3. **Dashboard attention list** omitted offline devices. Fixed to treat offline as attention-worthy.
4. **Device trend chart** included RSSI, compressing temperature/humidity. Fixed to exclude signal and uptime sensors.
5. **Simulator bias accumulation** applied scenario bias before storing walker state, driving values to the sensor maximum. Fixed to keep the walk unbiased and apply bias to the emitted reading only.
6. **Analytics device table** treated the paginated `{ data }` envelope as an array, crashing the page with `deviceRows.map is not a function`. Fixed to read the envelope; the table now renders all six devices.
7. **Seed data ownership** is explicit: deterministic ids, idempotent upserts, no duplicate telemetry on restart.

## 12. Results and discussion

NexusFlow meets the assignment requirements with a coherent, working system rather than disconnected screens:

- A reading published by the simulator or MQTT is stored, aggregated, evaluated and delivered to the UI without any alternate path.
- Rules are expressive enough for real thresholds while remaining safe and auditable.
- Time-series storage plus rollups keeps dashboards responsive and retention explicit.
- Permissions are enforced at the API, not only hidden in the UI.
- The demo is reproducible: one command, deterministic seed, three active simulations and a predictable alert.

Trade-offs:

- A single API instance keeps the deployment simple; horizontal scaling needs a Socket.IO adapter and a shared simulator leader.
- CSV is intentionally the only export format.
- The UI does not expose actuator commands, by policy.
- Docker assets are provided, but runtime validation depends on a Docker daemon being available in the review environment.

## 13. Limitations

- Single workspace; no tenant isolation.
- No mobile-native app.
- No PDF/Excel exports.
- No OTA firmware management or device provisioning certificates.
- MQTT authentication is delegated to broker ACLs.
- Simulation runs are resumed by the API instance that owns them; strict HA requires leader election.
- Automated browser E2E tests are not included; the manual checklist covers the UI paths.

## 14. Future scope

1. Redis adapter for multi-instance sockets and shared presence.
2. Rule scheduling windows (time-of-day, maintenance suppression).
3. Notification channels beyond in-app/email (webhook, Slack, SMS).
4. Device groups and hierarchical zones.
5. Anomaly detection alongside threshold rules.
6. Signed firmware metadata and device certificates.
7. PDF/Excel exports and scheduled report delivery.
8. Playwright E2E suite and visual regression snapshots.
9. OpenAPI specification generated from Zod schemas.
10. Multi-tenant organisations with scoped roles.

## 15. Conclusion

NexusFlow demonstrates that a student-scale MERN application can still behave like an operational system. The simulator and MQTT bridge share one pipeline; rules are data rather than code; alerts are deduplicated; telemetry is stored in a time-series collection with rollups and retention; permissions and audit are enforced server-side; and the interface is a deliberate, responsive design rather than a collection of default components. The result is a complete, testable and documented IoT telemetry platform that can be demonstrated without hardware and extended toward production.

---

## Appendix A — Page inventory

| Area | Pages |
| --- | --- |
| Auth | Login, Register, Forgot password, Reset password, Accept invite |
| Operations | Dashboard, Devices, Device detail, Live monitor |
| Automation | Rules, Rule editor, Alerts, Simulator |
| Insight | Analytics, Logs, Reports |
| Administration | Users, Settings, Profile, System health |

## Appendix B — API surface

`/auth`, `/users`, `/devices`, `/telemetry`, `/rules`, `/alerts`, `/notifications`, `/dashboard`, `/analytics`, `/simulator`, `/settings`, `/logs`, `/reports`, `/system`. See [API.md](API.md) for payloads and permissions.

## Appendix C — Repository map

```
client/       React SPA (pages, components, hooks, store, lib)
server/       Express API (routes, modules, models, middleware, integrations)
server/tests/ unit and integration suites
docs/         architecture, API, database, simulation, hardware, security, testing, deployment
docker/       Mosquitto configuration
Dockerfile    multi-stage production image
docker-compose.yml
```

## Appendix D — References

- MongoDB documentation: time-series collections and TTL indexes.
- Express 5, Mongoose 9, Socket.IO 4 and React 19 documentation.
- OWASP Application Security Verification Standard (session, access control and input validation guidance).
- MQTT 3.1.1 specification.
- Dribbble “Modern LMS/ERP UI Design” reference supplied for the visual direction.
