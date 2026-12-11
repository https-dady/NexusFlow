# Troubleshooting

## Startup

### `MONGODB_URI is required in production`

`NODE_ENV=production` requires an explicit MongoDB URI. Set it in the environment or `.env.docker`. Development falls back to `mongodb://127.0.0.1:27017/nexusflow`.

### `JWT_ACCESS_SECRET must be at least 32 characters in production`

Generate a strong secret and set it everywhere the API runs:

```bash
openssl rand -base64 48
```

Changing the secret invalidates every access token and forces users to sign in again.

### `SEED_SUPERADMIN_PASSWORD is required for the initial administrator in production`

Production startup refuses to create an admin with the demo password. Set a unique password of at least 10 characters containing upper case, lower case and a digit. Change it after the first sign-in.

### `Invalid environment configuration`

The message lists the failing Zod paths. Common causes: `PORT` not numeric, `LOG_LEVEL` not a pino level, `ACCESS_TOKEN_TTL_MINUTES` outside 5–60, `SIM_MAX_BACKFILL_POINTS` above 20000, or an invalid enum value.

### API exits immediately after boot

Check the last log line. Frequent causes:

- MongoDB unreachable or rejecting authentication;
- port already in use (`EADDRINUSE`);
- a bad `CLIENT_ORIGIN` value (empty entries are filtered, so an empty string disables CORS entirely);
- production static serving attempted when `client/dist` is missing (the API still starts; only SPA routes 404).

### Port already in use

Windows:

```powershell
Get-NetTCPConnection -LocalPort 5000 -State Listen | Select-Object OwningProcess
Stop-Process -Id <pid> -Force
```

macOS/Linux:

```bash
lsof -i :5000
kill <pid>
```

Or run on another port: `PORT=5100 npm run dev -w server`, and update the Vite proxy target if the UI is separate.

## Database

### `MongoServerError: not authorized`

The URI user lacks privileges. The bootstrap needs `createCollection` and `createIndex` on the `nexusflow` database. Grant `readWrite` plus collection/index creation, or run bootstrap once with an admin user.

### Time-series collection errors on startup

NexusFlow requires MongoDB 7.0+. Older servers or DocumentDB-compatible engines may not support `timeseries` or partial TTL indexes. Check:

```js
db.version()
db.getCollectionInfos({ name: 'telemetry' })
```

### TTL index conflict

Only one TTL index may exist on `ts`. `syncTelemetryRetention()` drops the previous index before creating the new one. If startup fails, inspect:

```js
db.telemetry.getIndexes()
```

Drop a stale index manually only when the app is stopped, then restart so bootstrap recreates it.

### Telemetry grows without bound

- Confirm `TELEMETRY_RETENTION_DAYS` is set to the intended value.
- Confirm the TTL index exists and has `expireAfterSeconds`.
- TTL deletion runs in the background every ~60 seconds; disk space is not reclaimed immediately.
- Historical backfills within the retention window are allowed and will expire normally.

### Seed takes a long time

The demo seed writes ~5,900 telemetry points across six devices and builds rollups. On a laptop this takes 15–30 seconds. It is idempotent, so restarting does not duplicate points when `lastTelemetryAt` is already set.

## Authentication

### `401 NO_REFRESH_TOKEN` on first page load

Expected. A fresh browser has no `nf_rt` cookie; the SPA calls `/auth/refresh`, receives 401 and shows the sign-in page. It is not an application error.

### `401 REFRESH_REUSE_DETECTED`

Two tabs refreshed simultaneously, or a stale cookie was replayed. The session is revoked for safety. Sign in again. If it happens repeatedly, check for clock skew or a proxy caching the refresh response — `/auth/refresh` must never be cached.

### Cookie is not set

- Production requires HTTPS because the cookie is `Secure`.
- `CLIENT_ORIGIN` must match the browser origin exactly (scheme, host, port). A mismatch fails CORS and the browser discards the response.
- A reverse proxy must forward `Set-Cookie` unchanged.
- Do not run the UI and API on different sites; `SameSite=Lax` intentionally blocks cross-site cookies.

### Account locked

Five failed passwords lock the account for 15 minutes. Wait, or have a super admin reset the password. The response deliberately does not reveal whether the email exists.

### Everyone is signed out after deploy

`JWT_ACCESS_SECRET` changed, or `tokenVersion` was incremented (password change, forced sign-out, suspension). Sign in again.

## Real-time

### Live monitor says “Reconnecting” or “Socket connected” but no samples

1. Confirm the device is online and a simulation run is active (Simulator page).
2. Confirm only online devices are selected; offline devices produce no events.
3. Check the browser console for websocket errors and the API log for handshake failures.
4. Verify the proxy forwards `Upgrade` and `Connection` headers.
5. Socket telemetry is throttled to one event per device per second — a 15-second wait should still show multiple samples.
6. The live page keeps the last 120 samples in memory; a reload clears the window.

### `auth:expired` loop

The access token expired and the refresh failed. Check the refresh cookie, CORS and the API clock. After a successful refresh the client reconnects automatically.

### Too many subscriptions

A socket may subscribe to at most four devices. Deselect one before adding another.

## Simulator

### Start returns `409`

A device can have one active run. Stop the existing run first. The partial unique index enforces this even under concurrent requests.

### No new points after Start

- The run may be paused.
- The offline control may be active until `durationSec` expires.
- The scenario may roll `offlineChance` (Network instability) — expected.
- `simulatorEnabled` may be false in workspace settings.
- Check `generatedCount` and `lastTickAt` on the run. If `lastError` is set, read the message.

### Temperature pinned at the sensor maximum

Fixed in the current generator: scenario and control biases affect the emitted reading, not the persisted random-walk state. If you run an older build, restart with the current code. Extreme bias combined with a low `max` will still clamp by design.

### Backfill rejected

- The range exceeds `SIM_MAX_BACKFILL_POINTS`.
- The start predates the telemetry retention window.
- `from` is after `to`, or the interval is below the minimum.

Reduce the range or increase the interval. Backfill is audited with its seed and counts.

## Rules and alerts

### Rule never fires

- The rule is disabled or archived.
- The device selector does not match the device (check mode and ids/types).
- The metric key is missing from telemetry, or the condition group is AND and one item never matches.
- Values are inside the threshold; use **Test** on the rule page to evaluate against the latest point.
- Cooldown is suppressing repeat alerts; check the existing alert's `occurrenceCount` and `lastObservedAt`.

### Duplicate alerts

Dedupe is per rule + device while an alert is active. Two different rules, or a seeded alert with a different dedupe key, produce separate alerts. Repeated matches inside cooldown increment the occurrence count instead of inserting.

### Alert does not auto-resolve

Auto-resolution happens on the next ingested reading that no longer matches. If the device stopped sending, resolve manually or fix ingestion.

## Reports

### CSV opens with garbled characters

The file is UTF-8 with a BOM for Excel compatibility. Import as UTF-8 or open in a modern spreadsheet. Do not strip the BOM.

### `X-Report-Truncated: true`

The row cap was reached. Narrow the date range or add filters. The header tells you the export is partial.

### Preview works but download fails

Check the browser's download permissions and the API log. Exports are audited; a failed audit write can fail the request if the database is unavailable.

## Frontend

### Blank page after build

- Serve `client/dist` through the API in production (`NODE_ENV=production`) or a static host with SPA fallback to `index.html`.
- Check the browser console for a chunk load error after a deploy; hard-refresh to clear cached hashed chunks.

### 403 on a page that should be visible

The role matrix is server-enforced. Confirm the account's role and permissions in `/auth/me`. Administrators cannot grant admin/super-admin; a viewer cannot acknowledge alerts or manage devices.

### Actions disappear after refresh

Expected. The UI derives controls from the permissions returned by `/auth/me`; it does not cache stale capabilities.

## MQTT

### Bridge disabled

`MQTT_ENABLED=false` or the broker is unreachable. Check `/api/v1/system/mqtt` and the API log. The client reconnects every 5 seconds.

### Messages are rejected

- Unknown or archived device.
- Device source is not `mqtt`.
- `readings`/`metrics` missing or non-numeric.
- Topic does not match `nexusflow/v1/devices/<id>/telemetry|readings`.

Rejected messages increment the error counter but do not crash the bridge.

## Docker

### `Cannot connect to the Docker daemon`

Start Docker Desktop or the Docker service. On Windows, ensure WSL 2 is running. Verify with `docker info`.

### `mongo` is unhealthy

The healthcheck uses `mongosh` with the root credentials. Confirm `MONGO_ROOT_USER` and `MONGO_ROOT_PASSWORD` are set in `.env.docker` and contain no characters that need shell escaping. Inspect logs:

```bash
docker compose --env-file .env.docker logs mongo
```

### App cannot reach MongoDB

Use the service name `mongo`, not `localhost`, inside Compose. The provided URI already does this and includes `authSource=admin`.

### Changes not reflected

Rebuild: `docker compose --env-file .env.docker up -d --build`. The SPA is baked into the image at build time; restarting alone is not enough after a client change.

## Logs and diagnostics

- API logs are JSON in production, pretty-printed in development, and include a request id.
- Send the `X-Request-Id` from an error response when investigating.
- `GET /api/v1/system/health` shows database ping, socket counts, job heartbeats, MQTT state, simulation counts, retention and configuration flags.
- `GET /api/v1/ready` is the correct probe for orchestrators; `GET /api/v1/health` is liveness.
- Audit records answer “who changed what”; rule executions answer “why did this alert fire”.

## Still stuck?

Collect:

1. the failing request and its `requestId`;
2. the API log lines for that id;
3. `/api/v1/system/health` output with secrets removed;
4. browser console and network entries;
5. exact steps and whether the demo or a real database is in use.

Do not paste `.env` contents, JWTs, cookies or database passwords into an issue.
