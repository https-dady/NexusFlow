# Deployment

NexusFlow can run in three ways:

1. **Local development** — Vite dev server + API, MongoDB installed locally.
2. **In-memory demo** — one command, throwaway MongoDB, seeded data. Ideal for review.
3. **Docker Compose** — production-style single application container plus MongoDB 7, optional Mosquitto.

## Prerequisites

| Requirement | Version |
| --- | --- |
| Node.js | 20.19+ (tested on 24.18.1) |
| npm | 10+ |
| MongoDB | 7.0+ (time-series collections, partial TTL indexes) |
| Docker | 24+ with Compose v2 (Docker path only) |

## Option 1 — local development

```bash
cp .env.example .env       # edit secrets and origins
npm install
npm run seed               # optional: deterministic demo data
npm run dev                # API :5000 + Vite :5173
```

`npm run seed` requires a reachable MongoDB. It creates indexes, the time-series collection, the initial super admin and demo records. It is idempotent.

The API watches `server/src`; Vite proxies `/api` and Socket.IO to port 5000. Open `http://localhost:5173`.

## Option 2 — in-memory demo

```bash
npm run demo:memory
```

This boots `mongodb-memory-server` on port 27100, seeds demo data, imports the real `server.js`, and prints the UI/API URLs and credentials. Data is discarded when the process stops.

Environment overrides:

```bash
PORT=5100 DEMO_DB_PORT=27100 CLIENT_UI_PORT=5180 npm run demo:memory
```

The runner is `server/scripts/demo-memory.js`. It also handles SIGINT/SIGTERM and stops the in-memory database cleanly.

To run the UI alongside it in a second terminal:

```bash
npm run dev -w client -- --port 5180
```

Or use `npm run demo`, which starts both with `concurrently`.

## Option 3 — Docker Compose

```bash
cp .env.docker.example .env.docker
# edit every placeholder
docker compose --env-file .env.docker up -d --build
```

Services:

| Service | Image | Port | Notes |
| --- | --- | --- | --- |
| `app` | built from `Dockerfile` | `${APP_PORT:-5000}` | Express API + built SPA, non-root user |
| `mongo` | `mongo:7.0` | internal 27017 | Root auth, persistent volume, healthcheck |
| `mqtt` | `eclipse-mosquitto:2` | `${MQTT_PORT:-1883}` | Optional profile `mqtt` |

The app waits for MongoDB to become healthy. The image is multi-stage: dependencies and the Vite build run in `node:22-alpine`, then only production modules, `server/src` and `client/dist` are copied into the runtime image. The container runs as an unprivileged `nexusflow` user with an init process and HTTP healthcheck.

Start MQTT too:

```bash
docker compose --env-file .env.docker --profile mqtt up -d --build
```

Then set `MQTT_ENABLED=true` and `MQTT_URL=mqtt://mqtt:1883` in `.env.docker` and restart the app service.

Stop without deleting data:

```bash
docker compose --env-file .env.docker down
```

Delete volumes (destructive):

```bash
docker compose --env-file .env.docker down -v
```

### Verifying the stack

```bash
docker compose --env-file .env.docker ps
curl http://localhost:5000/api/v1/health
curl http://localhost:5000/api/v1/ready
docker compose --env-file .env.docker logs -f app
```

`/health` reports liveness; `/ready` returns `503` until MongoDB answers. On first start the bootstrap creates indexes, the initial super administrator and default settings.

## Environment variables

| Variable | Default | Notes |
| --- | --- | --- |
| `NODE_ENV` | `development` | `production` enables secure cookies, static SPA serving and strict secret checks |
| `PORT` | `5000` | API port |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/nexusflow` | Required in production; include `authSource` when using auth |
| `CLIENT_ORIGIN` | `http://localhost:5173,http://127.0.0.1:5173` | Comma-separated CORS allow-list; exact scheme/host/port |
| `JWT_ACCESS_SECRET` | dev fallback | ≥32 characters; startup fails in production if missing/short |
| `ACCESS_TOKEN_TTL_MINUTES` | `15` | 5–60 |
| `REFRESH_TOKEN_TTL_DAYS` | `7` | 1–30 |
| `LOG_LEVEL` | `info` | pino level |
| `RATE_LIMIT_ENABLED` | `true` | Keep `true` in production |
| `REGISTRATION_ENABLED` | `true` | Set `false` after the first account |
| `TRUST_PROXY` | `false` | `true` only behind a trusted reverse proxy |
| `SEED_SUPERADMIN_NAME` | `NexusFlow Admin` | First administrator |
| `SEED_SUPERADMIN_EMAIL` | `admin@nexusflow.local` | Change for production |
| `SEED_SUPERADMIN_PASSWORD` | empty | Required in production; ≥10 chars with upper/lower/digit |
| `TELEMETRY_RETENTION_DAYS` | `30` | 1–365; recreates the TTL index |
| `ROLLUP_1M_RETENTION_DAYS` | `90` | 1-minute rollup lifetime |
| `ROLLUP_1H_RETENTION_DAYS` | `730` | Hourly rollup lifetime |
| `SIM_MIN_INTERVAL_SEC` | `2` | Minimum simulator tick |
| `SIM_MAX_BACKFILL_POINTS` | `5000` | Backfill cap |
| `MQTT_ENABLED` | `false` | Enable hardware ingress |
| `MQTT_URL` | `mqtt://127.0.0.1:1883` | Use `mqtts://` in production |
| `MQTT_USERNAME` / `MQTT_PASSWORD` | empty | Broker credentials |
| `MQTT_TOPIC_PREFIX` | `nexusflow/v1` | Must match device publishers |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` | empty / 1025 / false | Invitations and resets log links when unset |
| `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM` | empty | Never returned by the API |
| `ACTUATORS_ENABLED` | `false` | Parsed but forced false in code |

`server/src/config/env.js` validates the environment with Zod at startup. Invalid values abort the process with a readable error instead of failing later.

## Reverse proxy

Terminate TLS at Nginx, Caddy or a cloud load balancer and forward both HTTP and WebSocket traffic to port 5000.

Nginx example:

```nginx
server {
  listen 443 ssl http2;
  server_name nexusflow.example.com;

  ssl_certificate     /etc/letsencrypt/live/nexusflow.example.com/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/nexusflow.example.com/privkey.pem;
  add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;

  location / {
    proxy_pass http://127.0.0.1:5000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 120s;
  }
}
```

Set:

```env
NODE_ENV=production
CLIENT_ORIGIN=https://nexusflow.example.com
TRUST_PROXY=true
```

The refresh cookie is `secure` in production, so HTTPS is mandatory. CORS rejects any origin not listed exactly.

## Database

- Use MongoDB 7 and a replica set for production durability.
- Enable authentication and TLS; keep the database on a private network.
- The app creates the time-series collection and indexes on boot. The database user needs `createCollection` and `createIndex` on first run; afterwards normal read/write privileges suffice.
- Telemetry retention is enforced by a partial TTL index on `ts`. Changing `TELEMETRY_RETENTION_DAYS` or the setting in the UI drops and recreates the index.
- Rollups carry their own `expireAt` TTL.

Backups:

```bash
mongodump --uri "$MONGODB_URI" --out ./backup/$(date +%F)
mongorestore --uri "$MONGODB_URI" --drop ./backup/2026-11-13
```

Include `users`, `systemsettings`, `rules`, `alerts` and `auditlogs`. Raw telemetry can be regenerated by the simulator, but alert and audit history cannot.

## Scaling notes

- The HTTP API is stateless apart from the in-process scheduler leases and simulation timers.
- Scheduler jobs use MongoDB leases (`joblocks`), so multiple API instances can run safely.
- Simulations are started by the instance that owns the run; on failure another instance can resume queued runs on boot. For strict HA, run the simulator role on one instance or add a leader election.
- Socket.IO fan-out is in-process. For more than one API instance, add `@socket.io/redis-adapter` and a Redis service, and enable sticky sessions at the proxy.
- Static assets can be served by a CDN; the API serves them only as a convenience in the single-container deployment.

## Upgrade procedure

1. Back up MongoDB.
2. Pull the new image or code.
3. Run `npm ci`, `npm run build` (or `docker compose build`).
4. Restart the app. Bootstrap is idempotent and creates any new indexes.
5. Check `/api/v1/health`, `/api/v1/ready` and `/api/v1/system/health`.
6. Verify sign-in, live telemetry and one rule evaluation.

Schema changes should be additive. Destructive migrations require a dual-read deploy, a backfill script and a later cleanup release.

## Post-deploy checklist

- [ ] Health and readiness return `200`
- [ ] Sign-in works over HTTPS and the refresh cookie is `Secure; HttpOnly`
- [ ] CORS rejects an unknown origin
- [ ] Rate limits are active
- [ ] A simulator run produces live points and a rule alert
- [ ] CSV export downloads with `X-Report-Rows`
- [ ] Audit log records the sign-in and settings changes
- [ ] MQTT (if enabled) shows connected and accepts a test reading
- [ ] Jobs report recent heartbeats on the health page
- [ ] No secrets appear in `/settings`, `/system/health` or logs
