# Testing

NexusFlow is verified at three levels: unit tests for pure logic, integration tests against a real Express app and an in-memory MongoDB, and a manual end-to-end pass over the running demo.

## Commands

From the repository root:

```bash
npm test              # server suite, then client suite
npm run test:server   # Vitest + Supertest + MongoMemoryServer
npm run test:client   # Vitest + Testing Library + jsdom
npm run lint          # ESLint for server and client
npm run format        # Prettier write
npm run build         # production client bundle
```

Requirements: Node.js 20.19+ (verified on 24.18.1), npm 10+. The server suite downloads a MongoDB binary on first run via `mongodb-memory-server`; no local `mongod` is required.

Expected final state:

```
server  Test Files  5 passed (5)
        Tests       41 passed (41)
client  Test Files  4 passed (4)
        Tests       22 passed (22)
```

## Server suites

### `server/tests/unit/simulator.generator.test.js`

Pure generator tests, no database:

- deterministic sequences for a fixed seed;
- readings stay inside sensor bounds across 200 ticks;
- injected sensor failures omit the reading and set `quality: fault`;
- scenario temperature bias raises the first reading;
- backfill batches are bounded and include the full inclusive time range;
- over-limit backfills throw;
- PRNG repeatability.

### `server/tests/unit/rule-engine.test.js`

- comparison operators (`gt`, `gte`, `lt`, `lte`, `eq`, `neq`, `between`, `outside`);
- AND / OR condition lists;
- short-circuit behaviour when a metric is missing;
- between/outside validation;
- alert dedupe key stability.

### `server/tests/unit/health.test.js`

- health score penalties for battery, signal, stale data and offline state;
- effective thresholds merged from workspace settings;
- reason strings and severity ordering.

### `server/tests/unit/helpers.test.js`

- pagination coercion and caps;
- regex escaping;
- rounding and clamping;
- token generation/hash shape;
- safe serialisation basics.

### `server/tests/integration/api.test.js`

Runs against a bootstrapped app with an isolated in-memory database. Covers:

- liveness and readiness endpoints;
- unauthenticated access rejection;
- weak-password rejection;
- register → login → refresh rotation;
- role permission enforcement and privilege-escalation attempts;
- device creation and telemetry ingestion through the real pipeline;
- rule creation, ingestion-triggered alert, dedupe on repeat, alert summary and rule executions;
- operator archive rejection;
- dashboard and analytics aggregates;
- CSV export headers and audit-export restrictions;
- audit-log permission checks and query sanitisation (`$where`, dotted keys);
- settings update as admin and rejection for operators;
- deep system health;
- simulator start/pause/resume/stop lifecycle;
- backfill persistence;
- duplicate active-run conflict.

Integration tests set `NODE_ENV=test`, which lowers bcrypt rounds to 4 and disables rate limiting. They never touch a developer database.

## Client suites

- `login.test.jsx` — accessible fields, labels, links to register and recovery.
- `permissions.test.js` — permission checks for present, missing and any-of cases.
- `ui.test.jsx` — status badges, button loading/disabled behaviour, toggle semantics, empty/error states, stat cards, modal portal and Escape handling.
- `utils.test.js` — metric formatting, compact counts, labels, initials, percentages, truncation, durations, status tones and error message extraction.

Charts and socket behaviour are exercised manually because jsdom lacks layout and a real websocket server.

## Manual end-to-end checklist

Start the demo:

```bash
npm run demo:memory
```

Open `http://localhost:5180` and sign in with `admin@nexusflow.local` / `NexusFlow!Demo2026`.

| # | Check | Expected |
| --- | --- | --- |
| 1 | Dashboard | Fleet counts, throughput chart, alert mix, attention list and active simulations render without console errors. |
| 2 | Devices | Six seeded devices, filters work, status badges match the detail pages. |
| 3 | Device detail | Live snapshot appears within one or two ticks; trend chart shows points; tabs switch without refetch loops. |
| 4 | Live monitor | Socket badge reads **Socket connected**; online devices are preselected; samples counter increases; chart lines move; no React key warnings. |
| 5 | Simulator | Three runs listed; pause stops the sample count; resume restarts; controls (offline, sensor failure, anomaly, bias) visibly affect live data. |
| 6 | Rules | Five seeded rules; create a rule with two conditions; test it against latest telemetry; toggle and duplicate. |
| 7 | Alerts | Seeded critical/warning alerts; acknowledge one; resolve with a note; summary counts update over the socket. |
| 8 | Notifications | Bell shows unread count; marking one read decrements the badge; mark-all works. |
| 9 | Analytics | Range switch changes resolution and charts; top devices table populated. |
| 10 | Logs | Audit, executions and activity tabs paginate; filters apply; audit tab hidden for operators. |
| 11 | Reports | Catalogue lists seven report types; preview shows rows; CSV downloads with a filename and row header. |
| 12 | Users | Admin can invite/update operator and viewer; role change to admin is blocked for an administrator; viewer cannot open the page. |
| 13 | Settings | Read-only for operators; admin can change workspace name and retention; save persists after reload. |
| 14 | Profile | Name/timezone update persists; password change rotates the session and other sessions are revoked. |
| 15 | Health | Database, sockets, jobs, MQTT status, simulations and retention render; no secret values. |
| 16 | RBAC sweep | Sign in as operator and viewer; confirm hidden actions and direct-URL denial. |
| 17 | Responsive | 1440 px, 1024 px and 390 px widths: navigation collapses, tables scroll, charts remain legible. |

## API smoke tests

With a running API:

```bash
curl http://localhost:5000/api/v1/health
curl http://localhost:5000/api/v1/ready
```

Sign in and keep the token:

```bash
curl -s -X POST http://localhost:5000/api/v1/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"admin@nexusflow.local","password":"NexusFlow!Demo2026"}'
```

Then exercise representative endpoints with `Authorization: Bearer <token>`:

```bash
curl -s http://localhost:5000/api/v1/devices/options
curl -s 'http://localhost:5000/api/v1/telemetry/latest?deviceIds=NF-ENV-1001'
curl -s 'http://localhost:5000/api/v1/telemetry/device/NF-ENV-1001?resolution=1m&limit=100'
curl -s 'http://localhost:5000/api/v1/alerts?status=open'
curl -s http://localhost:5000/api/v1/system/health
```

Expected: `200` with the documented envelopes; `401` without a token; `403` for a viewer calling `POST /devices`; `422` for a rule with an empty condition list.

## Negative checks worth repeating

- `GET /api/v1/devices?$where=1` → `422` (operator keys stripped).
- `PATCH /settings` as operator → `403`.
- `POST /auth/refresh` twice with the same cookie → second call `401 REFRESH_REUSE_DETECTED`.
- Six wrong passwords → account locked for 15 minutes, message does not reveal existence.
- `POST /telemetry/ingest` for an archived device → `404`/`409` depending on resolution stage.
- Rule with `eval` text in the name → stored as inert text; no execution path exists.
- CSV export as viewer → allowed; audit export → `403`.
- Direct socket handshake without a token → `AUTH_REQUIRED` error and disconnect.

## CI shape

A minimal pipeline:

```yaml
- npm ci
- npm run lint
- npm test
- npm run build
```

Optionally add `npm audit --omit=dev` and a Docker build. The test suite is deterministic and does not require external services.
