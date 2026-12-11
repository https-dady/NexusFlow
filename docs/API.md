# API reference

Base URL: `http://localhost:5000/api/v1` (development default).

All endpoints except the public auth routes and liveness probes require `Authorization: Bearer <accessToken>`.

## Conventions

### Success envelopes

| Shape | Used by |
| --- | --- |
| `{ data, meta }` | Paginated collections |
| `{ data }` | Simple lists and lookups |
| `{ device }`, `{ rule }`, `{ alert }`, `{ user }`, `{ settings }`, `{ user, accessToken }` | Single resources |

Paginated `meta`:

```json
{ "page": 1, "limit": 20, "total": 42, "totalPages": 3 }
```

### Error envelope

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "The request contains invalid data.",
    "details": [{ "path": "name", "message": "Too small" }],
    "requestId": "0f0a4a68-6b9a-4d04-8c0e-5f37df8f3f3c"
  }
}
```

Common codes: `VALIDATION_ERROR` (422), `UNAUTHORIZED` (401), `FORBIDDEN` (403), `NOT_FOUND` (404), `CONFLICT` (409), `RATE_LIMITED` (429), `INTERNAL_ERROR` (500), `PAYLOAD_TOO_LARGE` (413).

### Date and time

All timestamps are ISO 8601 UTC strings. Query filters accept ISO strings with an offset, for example `2026-11-01T00:00:00.000Z`.

### Pagination and filters

`page` starts at 1, `limit` is capped at 200. Search strings are escaped before regex use. Sort syntax is a field name with an optional `-` prefix where supported.

---

## Authentication

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| POST | `/auth/register` | Public | Create the first account. Controlled by `REGISTRATION_ENABLED`. |
| POST | `/auth/login` | Public | Email + password. Returns `{ user, accessToken }` and sets the refresh cookie. |
| POST | `/auth/refresh` | Cookie | Rotates the refresh token and returns a new access token. |
| POST | `/auth/logout` | Public | Revokes the current refresh session and clears the cookie. |
| POST | `/auth/forgot-password` | Public | Sends or logs a reset link. Always returns a generic success response. |
| POST | `/auth/reset-password` | Public | `{ token, password }`. |
| POST | `/auth/accept-invite` | Public | `{ token, password, name? }`. Activates an invited account. |
| GET | `/auth/me` | Any | Current user profile and preferences. |
| PATCH | `/auth/me` | Any | Update `name`, `timezone`, `avatarColor`. |
| PATCH | `/auth/me/preferences` | Any | Update notification preference booleans and `emailSeverity`. |
| POST | `/auth/change-password` | Any | `{ currentPassword, newPassword }`; returns a rotated `accessToken`. |
| GET | `/auth/sessions` | Any | List active refresh sessions. |
| DELETE | `/auth/sessions/:id` | Any | Revoke one session. |
| POST | `/auth/logout-all` | Any | Revoke every session for the current user. |

Login request:

```json
{ "email": "admin@nexusflow.local", "password": "NexusFlow!Demo2026" }
```

Login response:

```json
{
  "user": {
    "id": "652f…",
    "name": "NexusFlow Admin",
    "email": "admin@nexusflow.local",
    "role": "super_admin",
    "permissions": ["dashboard:view", "…"],
    "preferences": { "alerts": true, "deviceStatus": true, "ruleExecution": false, "system": true }
  },
  "accessToken": "eyJhbGciOi…"
}
```

Passwords require at least 10 characters with lower case, upper case and a digit.

---

## Users

All routes require `users:read` except mutations, which require `users:write`. Role changes require `users:roles` and are restricted by the actor's role.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/users` | Paginated team list. Filters: `role`, `status`, `search`. |
| GET | `/users/roles/matrix` | Role/permission matrix used by the UI. |
| POST | `/users/invite` | Invite `{ name, email, role }`. |
| GET | `/users/:id` | User detail. |
| PATCH | `/users/:id` | Update `name`, `role`, `status`, `timezone`. |
| POST | `/users/:id/resend-invite` | Re-issue an invitation email/token. |
| POST | `/users/:id/revoke-sessions` | Force sign-out everywhere. |
| POST | `/users/:id/force-password-reset` | Issue a reset token and email it. |

Role hierarchy rules: super admins can manage everyone; administrators can manage operators and viewers but cannot grant admin/super-admin or modify their peers; operators and viewers cannot manage users.

---

## Devices

| Method | Path | Permission | Description |
| --- | --- | --- | --- |
| GET | `/devices` | `devices:read` | Paginated device inventory. Filters: `status`, `type`, `source`, `archived`, `search`, `sort`. |
| GET | `/devices/options` | `devices:read` | Lightweight list with full sensor definitions for pickers and live charts. |
| GET | `/devices/templates` | `devices:read` | Device type and sensor templates. |
| POST | `/devices` | `devices:write` | Provision a device. |
| GET | `/devices/:deviceId` | `devices:read` | Device detail, sensors and health. |
| PATCH | `/devices/:deviceId` | `devices:write` | Update metadata, source, health overrides. |
| PUT | `/devices/:deviceId/sensors` | `devices:write` | Replace the sensor set (validated). |
| POST | `/devices/:deviceId/archive` | `devices:archive` | Soft archive. Body: `{ confirmation: "<deviceId>" }`. |
| POST | `/devices/:deviceId/restore` | `devices:archive` | Restore an archived device. |
| GET | `/devices/:deviceId/activity` | `devices:read` | Paginated configuration activity. |
| GET | `/devices/:deviceId/health` | `devices:read` | Current health evaluation and reasons. |

Create device:

```json
{
  "name": "Cold Room B",
  "type": "temperature_humidity",
  "source": "simulated",
  "description": "Overflow cold storage",
  "location": { "zone": "Warehouse North", "label": "Cold Room B · Rack 1" },
  "tags": ["cold-chain"],
  "sensors": [
    {
      "key": "temperature",
      "label": "Temperature",
      "type": "temperature",
      "unit": "°C",
      "min": -20,
      "max": 60,
      "precision": 1,
      "warnHigh": 35,
      "criticalHigh": 42,
      "model": { "type": "random_walk", "base": 4, "amplitude": 1, "noise": 0.2 }
    }
  ]
}
```

`deviceId` is generated server-side from the type prefix (`ENV`, `PWR`, `PRS`, `AIR`, `DEV`). Archive is a soft delete: historical telemetry and audit records remain. Archived devices stop accepting ingestion.

---

## Telemetry

| Method | Path | Permission | Description |
| --- | --- | --- | --- |
| GET | `/telemetry` | `telemetry:read` | Query historical series. |
| GET | `/telemetry/latest` | `telemetry:read` | Latest point for up to 100 devices. |
| GET | `/telemetry/device/:deviceId` | `telemetry:read` | Convenience series for one device. |
| GET | `/telemetry/export` | `telemetry:read` | CSV of the same query. |
| POST | `/telemetry/ingest` | `devices:write` | Ingest one envelope. Rate limited. |

Query parameters:

| Parameter | Values | Notes |
| --- | --- | --- |
| `deviceIds` | comma-separated device ids | Required in practice; unknown ids are ignored. |
| `from`, `to` | ISO datetime | Maximum range 365 days. |
| `resolution` | `auto`, `raw`, `1m`, `1h` | `auto` selects a rollup based on range. |
| `metrics` | comma-separated metric keys | Projection filter. |
| `limit` | 1–5000 | Default 1000, hard cap 5000. |

`auto` resolution: ranges up to 6 hours → raw, up to 7 days → 1-minute rollups, longer → hourly rollups. Raw is available for the retention window (default 30 days).

Response:

```json
{
  "resolution": "1m",
  "from": "2026-11-12T00:00:00.000Z",
  "to": "2026-11-13T00:00:00.000Z",
  "points": [
    {
      "ts": "2026-11-13T10:00:00.000Z",
      "deviceId": "NF-ENV-1001",
      "metrics": { "temperature": 4.2, "humidity": 61.8 },
      "quality": {},
      "source": "simulator"
    }
  ],
  "meta": { "count": 1, "truncated": false }
}
```

Ingest envelope (shared by simulator and MQTT):

```json
{
  "schemaVersion": 1,
  "deviceId": "NF-ENV-1001",
  "source": "simulator",
  "ts": "2026-11-13T10:00:00.000Z",
  "readings": { "temperature": 4.2, "humidity": 61.8, "battery": 98 },
  "quality": { "temperature": "good" },
  "seq": 1042,
  "meta": { "firmware": "sim-1.0.0" }
}
```

`readings` must be finite numbers. Unknown device, archived device or non-numeric readings are rejected. Sequence numbers are stored for duplicate diagnostics, not used to drop points.

---

## Rules

| Method | Path | Permission | Description |
| --- | --- | --- | --- |
| GET | `/rules` | `rules:read` | Paginated rules. Filters: `enabled`, `severity`, `search`, `archived`. |
| GET | `/rules/options` | `rules:read` | Metrics, operators, device selectors and role options. |
| POST | `/rules` | `rules:write` | Create a rule. |
| GET | `/rules/:id` | `rules:read` | Rule detail. |
| PATCH | `/rules/:id` | `rules:write` | Update a rule. |
| PATCH | `/rules/:id/toggle` | `rules:write` | `{ enabled: true }`. |
| POST | `/rules/:id/duplicate` | `rules:write` | Copy a rule with a new name. |
| DELETE | `/rules/:id` | `rules:archive` | Soft archive a rule. |
| GET | `/rules/:id/test` | `rules:read` | Evaluate against the latest telemetry for its device scope. |

Rule payload:

```json
{
  "name": "Cold room overheating",
  "description": "Critical when a cold-chain temperature exceeds 42 °C.",
  "severity": "critical",
  "enabled": true,
  "cooldownSec": 120,
  "deviceSelector": { "mode": "type", "deviceTypes": ["temperature_humidity"] },
  "conditions": {
    "logic": "AND",
    "items": [
      { "metric": "temperature", "operator": "gt", "value": 42 }
    ]
  },
  "actions": [
    { "type": "alert", "message": "{device} reached {value} °C" },
    { "type": "notify", "roles": ["super_admin", "admin", "operator"] }
  ]
}
```

Supported comparison operators: `gt`, `gte`, `lt`, `lte`, `eq`, `neq`, `between` (uses `value` and `value2`), `outside`. Conditions use a flat list with `AND` / `OR` logic, 1–10 items. Unknown metrics, operators, empty condition lists and invalid device selectors are rejected.

---

## Alerts

| Method | Path | Permission | Description |
| --- | --- | --- | --- |
| GET | `/alerts` | `alerts:read` | Paginated alerts. Filters: `status`, `severity`, `deviceId`, `active`, `search`, `from`, `to`. |
| GET | `/alerts/summary` | `alerts:read` | Counts by severity and status. |
| GET | `/alerts/:id` | `alerts:read` | Alert detail with rule and device context. |
| POST | `/alerts/:id/acknowledge` | `alerts:act` | Move an open alert to acknowledged. |
| POST | `/alerts/:id/resolve` | `alerts:act` | Resolve with an optional note. |
| POST | `/alerts/bulk-acknowledge` | `alerts:act` | `{ alertIds: ["…"] }`; capped at 100. |

Resolve body: `{ "note": "Ventilation restored" }` (optional, max 500 characters). Duplicate acknowledgement returns a conflict error rather than silently changing state twice.

---

## Notifications

| Method | Path | Permission | Description |
| --- | --- | --- | --- |
| GET | `/notifications` | `notifications:read` | Current user's notifications. Filter `unread=true`. |
| GET | `/notifications/unread-count` | `notifications:read` | `{ count }` for the topbar. |
| PATCH | `/notifications/:id/read` | `notifications:read` | Mark one as read. |
| POST | `/notifications/read-all` | `notifications:read` | Mark all as read. |
| DELETE | `/notifications/read` | `notifications:read` | Delete read notifications. |

Notifications are scoped to `recipient`; users cannot read or mutate another user's notifications.

---

## Dashboard and analytics

| Method | Path | Permission | Description |
| --- | --- | --- | --- |
| GET | `/dashboard/overview` | `dashboard:view` | Fleet pulse, throughput series, alert mix, recent alerts, attention devices, simulations, rule health. |
| GET | `/analytics/overview` | `analytics:read` | Range-based throughput, alert trend, rule activity, top devices. |
| GET | `/analytics/devices` | `analytics:read` | Per-device health, uptime and telemetry totals. |

Dashboard response (abridged):

```json
{
  "fleet": { "total": 6, "online": 3, "offline": 3, "avgHealth": 50 },
  "telemetry24h": 1938,
  "telemetry1h": 144,
  "throughput": [{ "ts": "…", "count": 480 }],
  "alertSummary": { "critical": 3, "warning": 1, "info": 0, "active": 4, "resolved": 2 },
  "recentAlerts": [],
  "attentionDevices": [],
  "activeRuns": 3,
  "ruleStats": { "total": 5, "enabled": 5, "executions24h": 25, "failed": 0 },
  "unreadNotifications": 7
}
```

`attentionDevices` includes `critical`, `warning` **and** `offline` devices so the dashboard never claims the fleet is healthy while devices are unreachable.

Analytics query: `from`, `to`, `deviceIds`, `resolution` (`1m` / `1h` / `auto`).

---

## Simulator

| Method | Path | Permission | Description |
| --- | --- | --- | --- |
| GET | `/simulator/scenarios` | `simulator:manage` | List scenarios (templates + custom, non-archived). |
| POST | `/simulator/scenarios` | `simulator:manage` | Create a scenario. |
| GET | `/simulator/scenarios/:id` | `simulator:manage` | Scenario detail. |
| PATCH | `/simulator/scenarios/:id` | `simulator:manage` | Update a scenario. |
| POST | `/simulator/scenarios/:id/duplicate` | `simulator:manage` | Duplicate with a new name. |
| DELETE | `/simulator/scenarios/:id` | `simulator:manage` | Soft archive. |
| GET | `/simulator/runs` | `simulator:manage` | Current and recent runs. |
| POST | `/simulator/runs/start` | `simulator:manage` | Start a run. |
| POST | `/simulator/runs/:id/pause` | `simulator:manage` | Pause. |
| POST | `/simulator/runs/:id/resume` | `simulator:manage` | Resume. |
| POST | `/simulator/runs/:id/stop` | `simulator:manage` | Stop and persist final state. |
| PATCH | `/simulator/runs/:id/controls` | `simulator:manage` | Live fault injection. |
| POST | `/simulator/backfill` | `simulator:manage` | Generate a historical batch. |
| GET | `/simulator/summary` | `simulator:manage` | Counts for the simulator header. |
| POST | `/simulator/recover` | `simulator:manage` | Explicitly resume runs after restart. |

Start request:

```json
{ "deviceId": "NF-ENV-1001", "scenarioId": "…", "intervalSec": 5, "seed": "optional" }
```

Controls request (all optional):

```json
{
  "offline": true,
  "durationSec": 45,
  "sensorFailure": { "key": "temperature", "durationSec": 120, "reason": "Probe disconnected" },
  "clearSensorFailures": false,
  "anomaly": { "key": "temperature", "value": 55, "durationSec": 60 },
  "clearAnomalies": false,
  "bias": { "temperature": 5, "humidity": -4 }
}
```

`offline`, sensor failures and anomalies auto-expire after `durationSec` (5–3600 seconds; default 60). Bias persists until replaced or the run stops.

Backfill request:

```json
{ "deviceId": "NF-ENV-1001", "scenarioId": "…", "from": "2026-10-15T00:00:00.000Z", "to": "2026-10-16T00:00:00.000Z", "intervalSec": 60 }
```

Batch size is capped by `SIM_MAX_BACKFILL_POINTS` (default 5000) and the start must be inside the telemetry retention window.

---

## Settings

| Method | Path | Permission | Description |
| --- | --- | --- | --- |
| GET | `/settings` | `settings:read` | Workspace settings. |
| PATCH | `/settings` | `settings:write` | Update settings. Audit logged. |
| GET | `/settings/reference` | `settings:read` | Roles, limits, integration status and retention values. |

Settings include workspace name, retention days, health thresholds, alert defaults, registration/rate-limit toggles and integration status. Secrets (SMTP password, MQTT password, JWT secret) are never returned.

---

## Logs and audit

| Method | Path | Permission | Description |
| --- | --- | --- | --- |
| GET | `/logs/summary` | `logs:read` | Counts for audit, executions and activity. |
| GET | `/logs/audit` | `logs:audit` | Paginated audit trail. Filters: `category`, `actor`, `search`, `from`, `to`. |
| GET | `/logs/executions` | `logs:read` | Paginated rule executions. Filters: `status`, `ruleId`, `deviceId`, `from`, `to`. |
| GET | `/logs/activity` | `logs:read` | Device activity history. Filters: `deviceId`, `action`, `search`, `from`, `to`. |

Audit records are append-only. The audit endpoint requires the higher `logs:audit` permission so operators can inspect rule outcomes without reading security events.

---

## Reports

| Method | Path | Permission | Description |
| --- | --- | --- | --- |
| GET | `/reports/catalog` | `reports:export` | Available report types and descriptions. |
| GET | `/reports/preview/:type` | `reports:export` | JSON preview: `{ filename, meta, headers, preview, totalRows }`. |
| GET | `/reports/:type` | `reports:export` | CSV download. |

Report types: `telemetry`, `alerts`, `devices`, `rules`, `audit`, `executions`, `activity`. The CSV response is UTF-8 with a BOM, and includes `X-Report-Rows`; when the row cap is reached, `X-Report-Truncated: true` is also set. Exports are audit logged.

Query parameters vary by type but share `from`, `to`, `deviceIds`, `status`, `severity`, `category`, `search`.

---

## System

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| GET | `/api/v1/health` | Public | Liveness: `{ status, timestamp, uptimeSeconds, version }`. |
| GET | `/api/v1/ready` | Public | Readiness: checks MongoDB; 503 when not ready. |
| GET | `/api/v1` | Public | API index and version. |
| GET | `/system/health` | `diagnostics:read` | Deep health: process, DB, sockets, jobs, MQTT, simulations, retention, config. |
| GET | `/system/mqtt` | `diagnostics:read` | MQTT bridge status and simulation runtime summary. |

Deep health response (abridged):

```json
{
  "status": "ok",
  "environment": "development",
  "process": { "uptimeSec": 320, "memoryMb": 84, "node": "v24.18.1" },
  "database": { "connected": true, "state": "connected", "pingMs": 1 },
  "sockets": { "connected": 1, "rooms": 4 },
  "jobs": [{ "name": "device-health-sweep", "lastRunAt": "…", "nextRunAt": "…" }],
  "mqtt": { "enabled": false, "connected": false, "published": 0, "received": 0 },
  "simulations": { "running": 3, "paused": 0, "total": 3 },
  "retention": { "telemetryDays": 30, "rollup1mDays": 90, "rollup1hDays": 730 },
  "config": { "actuatorsEnabled": false, "registrationEnabled": true },
  "actuators": false
}
```

---

## Socket.IO

Connect with:

```js
io('http://localhost:5000', { auth: { token: accessToken }, transports: ['websocket', 'polling'] })
```

The handshake verifies the JWT, the user's active status and the token version. Failure reasons: `AUTH_REQUIRED`, `AUTH_FAILED`, `ACCOUNT_INACTIVE`, `SESSION_REVOKED`.

Client → server:

| Event | Payload | Notes |
| --- | --- | --- |
| `subscribe:device` | `deviceId` | Joins the device room; maximum four per socket. |
| `unsubscribe:device` | `deviceId` | Leaves the room. |

Server → client:

| Event | Payload |
| --- | --- |
| `telemetry:new` | `{ deviceId, ts, metrics, quality, source, seq, deviceName }` |
| `device:status` | `{ deviceId, status, health, lastSeenAt }` |
| `alert:new` | Alert summary object |
| `alert:updated` | Alert summary object |
| `alert:summary:changed` | Counts object |
| `notification:new` | Notification object (user room only) |
| `simulation:status` | `{ runId, deviceId, state, … }` |
| `auth:expired` | `{ reason }` followed by disconnect |

Telemetry fan-out is throttled server-side to at most one event per device per second. The live page keeps the last 120 samples client-side.

---

## Rate limits

| Scope | Default |
| --- | --- |
| All `/api` routes | 600 requests / minute / IP |
| Login | 12 attempts / 15 minutes / IP |
| Registration | 10 / hour / IP |
| Password reset / forgot | 6 / hour / IP |
| Telemetry ingest | 3000 / minute / identity |

`RATE_LIMIT_ENABLED=false` disables limiters for local demos. Do not disable them in production.
