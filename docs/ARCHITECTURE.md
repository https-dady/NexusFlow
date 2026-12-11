# Architecture

NexusFlow is a single-tenant IoT telemetry and rule-evaluation platform. It is deliberately split into two runtimes — a React single-page application and an Express API — with MongoDB as the shared source of truth. The simulator and the optional MQTT bridge are **ingress adapters**: they produce the same telemetry envelope and share every downstream stage.

```
Browser (React 19 + Vite)
   │  REST /api/v1  ·  Socket.IO
   ▼
Express 5 API
   ├─ authentication, RBAC, validation, rate limits, audit
   ├─ device + rule + alert services
   ├─ ingestion pipeline ──► MongoDB time-series + rollups
   ├─ rule engine ──► alerts ──► notifications ──► Socket.IO
   └─ scheduler (leases) + health diagnostics
        ▲                    ▲
        │                    │
  Simulator adapter     MQTT bridge
  (deterministic)       (hardware)
```

## Design principles

1. **One ingestion pipeline.** A reading is accepted only through a single normalisation path. Source is metadata, not a fork in business logic.
2. **Data, not code.** Rules are stored as validated JSON. There is no `eval`, no user-supplied JavaScript, and no dynamic module loading.
3. **Server-side authority.** Permission checks exist in middleware, not only in the UI. Hiding a control is a courtesy; the API is the boundary.
4. **Explicit retention.** Raw telemetry, rollups and operational logs have independent, documented lifetimes.
5. **Deterministic simulation.** A scenario and seed reproduce the same stream, which makes demos and tests repeatable.
6. **Observable failure.** Errors are structured, jobs report heartbeats, and the health endpoint reports dependencies.
7. **No hidden hardware writes.** Actuators are disabled by policy at configuration and adapter level.

## Runtime topology

| Process | Responsibility | Scaling |
| --- | --- | --- |
| `client` (Vite dev / static build) | UI, routing, charts, socket subscriptions | Static files, CDN-friendly |
| `server` (Express + Socket.IO) | REST API, ingestion, rule engine, scheduler, websocket fan-out | Horizontal with sticky sessions or a Socket.IO adapter; scheduler uses leases |
| MongoDB 7 | Time-series telemetry, rollups, operational collections | Replica set recommended for production |
| MQTT broker (optional) | Hardware ingress | External or Compose profile |

The API also serves `client/dist` when it exists, so the Compose image runs a single application container behind port 5000.

## Request lifecycle

1. **Request id** — `requestId` middleware assigns or forwards `X-Request-Id`. It is returned in responses and error bodies.
2. **Security headers / CORS / compression / cookies** — Helmet, an explicit origin allow-list, and `credentials: true` only for configured origins.
3. **Rate limiting** — global API limiter plus stricter login, registration, password-reset and ingestion limiters.
4. **Sanitisation** — query keys beginning with `$` or containing dots are rejected; prototype-pollution keys are stripped.
5. **Authentication** — `Authorization: Bearer <access token>` is verified with the JWT secret. The user is loaded, checked for `active` status and a matching `tokenVersion`.
6. **Authorisation** — route middleware checks a permission constant against the role matrix.
7. **Validation** — Zod schemas validate `body`, `query` and `params` before controllers run.
8. **Service** — business logic runs in `server/src/modules/<feature>`. Services throw `ApiError` for expected failures.
9. **Response** — JSON with the documented envelope. Errors are converted by the global error handler into `{ error: { code, message, details?, requestId } }`.

## Authentication model

- **Access token** — short-lived JWT (default 15 minutes) held in memory by the SPA. It is never written to `localStorage`.
- **Refresh token** — opaque random value stored hashed in the `sessions` collection and sent as an HTTP-only, `SameSite=Lax` cookie. Every refresh rotates the token and revokes the previous value.
- **Session revocation** — deleting a session or incrementing the user's `tokenVersion` invalidates outstanding access tokens on the next request or socket handshake.
- **Password storage** — bcrypt with a work factor configured in the auth service.
- **Invitations and resets** — single-use, expiring tokens stored hashed in `accounttokens`; email delivery is optional and logs a warning when SMTP is absent.

## Adapter boundary

`server/src/adapters/` defines the device adapter contract. Two implementations exist:

- **Simulator adapter** — generates readings from a scenario definition and deterministic PRNG, then hands envelopes to the ingestion service.
- **MQTT bridge** — subscribes to the configured topic prefix, validates topic and payload, then hands the same envelope shape to ingestion.

Adapters never write to MongoDB directly. They call `ingestTelemetry` / `ingestEnvelopeBatch`, which is the only place that:

- normalises metric names and numeric values,
- rejects unknown or archived devices,
- writes raw time-series documents,
- updates device status and health,
- increments 1-minute and 1-hour rollups,
- evaluates active rules,
- emits socket events and creates alerts/notifications.

The adapter contract also exposes a command method that **always rejects actuator writes** while `ACTUATORS_ENABLED` is false.

## Ingestion and evaluation flow

```
envelope ──► validate device + readings
          ──► normalise metrics / quality / sequence
          ──► insert raw Telemetry (time-series)
          ──► upsert 1m + 1h rollups
          ──► update Device lastSeen/status/health
          ──► emit telemetry:new + device:status
          ──► evaluate enabled rules for the device
                 └─ match ──► debounce/dedupe ──► Alert
                              └─► Notification ──► Socket.IO
```

Batch ingestion (seed and backfill) uses `insertMany` with `ordered: false` and the same rollups/rules path. The seed intentionally bypasses only the live socket fan-out, not persistence or rule semantics.

## Rule engine

Rules are documents with:

- `deviceSelector` — all devices, selected device types, or explicit device ids;
- `conditions` — a flat list of comparisons joined by `AND` / `OR` (up to 10 items);
- `actions` — at least one `alert` or `notify` action with role targeting;
- `severity`, `cooldownSec`, `enabled`.

Operators are a fixed set: `gt`, `gte`, `lt`, `lte`, `eq`, `neq`, `between`, `outside`. The evaluator reads only numeric metrics and returns a structured result per condition. A rule match creates at most one active alert per rule+device within the cooldown window. The alert carries an occurrence count and last-observed timestamp instead of creating a storm of duplicates.

The rule cache is short-lived (15 seconds) and invalidated on create/update/toggle/archive.

## Alert and notification lifecycle

```
open ──acknowledge──► acknowledged ──resolve──► resolved
  └──────────────────────resolve──────────────────┘
```

- **Dedupe** — a partial unique index on `{ rule, device, active }` (only active alerts) plus a service-level cooldown check.
- **Occurrences** — repeated matches inside the cooldown increment `occurrenceCount` and update `lastObservedAt`; no new alert is inserted.
- **Auto-resolution** — when a subsequent reading no longer matches the rule, the active alert for that rule+device is resolved automatically.
- **Notifications** — recipients are derived from the alert's rule notification roles and the device's zone/owners. Unread counts are served from a dedicated endpoint and pushed over Socket.IO.
- **Audit** — acknowledgement, resolution and bulk actions are recorded in the audit log.

## Real-time layer

Socket.IO authenticates in a handshake middleware using the same access token and session checks as REST.

- Every user joins `user:<id>`.
- Clients subscribe to up to four devices with `subscribe:device`; the server joins a `device:<deviceId>` room and refuses more than four per socket.
- The publisher throttles telemetry fan-out to one event per device per second.
- Events: `telemetry:new`, `device:status`, `alert:new`, `alert:updated`, `alert:summary:changed`, `notification:new`, `simulation:status`, `auth:expired`.
- On token expiry the server emits `auth:expired` and disconnects; the client refreshes its token and reconnects.

## Scheduler

Three jobs run on timers with MongoDB leases (`joblocks`):

| Job | Cadence | Purpose |
| --- | --- | --- |
| `device-health-sweep` | 60 s | Recompute health/offline state from last-seen timestamps |
| `hourly-rollup` | 5 min | Repair/aggregate hourly rollups for recent windows |
| `maintenance-cleanup` | hourly | Trim stale jobs, sessions, notifications, tokens and old rollups |

Leases make concurrent API instances safe: only the lease owner runs a job. Heartbeats and last/next run times are exposed on the health page.

## Frontend structure

- **Routing** — React Router with lazy-loaded pages, `AuthGate` for public auth routes and `PermissionGate` for protected pages.
- **State** — Redux Toolkit for auth and UI toasts; RTK Query (`nexusApi`) for all server state. Axios is the custom base query and handles 401 → refresh → retry once.
- **Tokens** — access token in module memory, refresh cookie handled by the browser. A bootstrap request restores the session on reload.
- **Sockets** — a singleton socket client, a version hook for connection changes, and dedicated hooks for telemetry, alerts and notifications.
- **Charts** — Recharts wrapped in a chart kit with consistent axes, tooltips, colours and empty states.
- **Design system** — Tailwind CSS v4 tokens, a consolidated UI primitive library (buttons, cards, badges, tables, dialogs, tabs, forms, feedback), Plus Jakarta Sans as the display face.
- **Errors** — route-level error states, inline notices, toast messages and a global unauthorized handler that returns the user to `/login`.

## Directory map

```
client/
  src/components/layout/    shell, sidebar, topbar, notifications, auth layout
  src/components/ui/        buttons, cards, badges, tables, dialogs, forms, feedback
  src/components/charts/    chart primitives and colour tokens
  src/hooks/                auth, sockets, live telemetry, debounce
  src/lib/                  axios client, permissions, socket, formatting
  src/pages/                one folder or file per feature
  src/store/                store, authSlice, uiSlice, nexusApi
server/
  src/adapters/             adapter contract + simulator adapter
  src/config/               env, permissions, logger
  src/db/                   connect, bootstrap, seed
  src/integrations/         MQTT bridge, email
  src/jobs/                 lease-protected scheduler
  src/middleware/           auth, validation, rate limits, errors, sanitisation
  src/models/               Mongoose models and indexes
  src/modules/              domain services + route modules
  src/runtime/              in-process state for jobs/simulations
  src/sockets/              handshake auth, rooms, publisher
  src/utils/                API errors, helpers, serializers, security
server/scripts/             in-memory demo runner
server/tests/               unit + integration suites
```

## Extension points

- **New device type** — add to `DEVICE_TYPES`, sensor templates and simulator profiles; the adapter/pipeline require no changes.
- **New rule operator** — add to the validation enum and evaluator switch; keep it pure and covered by unit tests.
- **New ingress protocol** — implement an adapter that emits the canonical envelope and calls the ingestion service.
- **New report** — add a builder to `reports.service.js` and a catalogue entry; streaming and CSV headers are handled centrally.
- **Horizontal scale** — use a Socket.IO Redis adapter and a shared MongoDB replica set; the scheduler is already lease-safe.

## Deliberate non-goals

- No actuator control surface. Commands are rejected by policy.
- No multi-tenant organisation model. The deployment is a single workspace.
- No arbitrary scripting in rules.
- No file uploads or binary payloads.
- No client-side PDF generation; reports are CSV.
