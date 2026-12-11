# Security model

NexusFlow is a single-workspace application with server-enforced role-based access control. This document describes what the code actually enforces, where the boundaries are, and what an operator must configure before exposing the system beyond a trusted network.

## Threat model

In scope:

- Unauthenticated access to telemetry, devices, rules, users, settings or exports.
- Privilege escalation between the four roles.
- Credential stuffing, brute force and session theft.
- Injection through query strings, JSON bodies, route parameters and CSV exports.
- Abuse of ingestion to exhaust storage or CPU.
- Accidental actuation of physical equipment.

Out of scope:

- Multi-tenant isolation (the deployment is one workspace).
- Malicious administrators: they already control the workspace.
- Broker-level device authentication (delegated to MQTT ACLs).
- Supply-chain compromise of npm dependencies.

## Authentication

### Passwords

- Hashed with bcrypt, cost factor **12** (4 in the test environment for speed).
- Minimum 10 characters with at least one lower-case letter, one upper-case letter and one digit. Maximum 128.
- `passwordHash` is `select: false` and never serialised by `toSafeJSON()`.
- Password changes increment `tokenVersion`, revoking every access token immediately, and revoke all other refresh sessions.

### Login and lockout

- `POST /auth/login` compares against a bcrypt hash even for unknown emails (timing parity).
- Five consecutive failures lock the account for **15 minutes** (`lockedUntil`), then the counter resets.
- Suspended and invited accounts cannot sign in.
- Every successful and failed login writes an audit entry (`auth.login`, `auth.login_failed`).
- The login route is rate limited to **12 attempts per 15 minutes per IP**; the global API limiter adds 600 requests/minute/IP.
- Error messages do not reveal whether an email exists.

### Access token

- JWT signed with `JWT_ACCESS_SECRET`, issuer `nexusflow`, audience `nexusflow-web`.
- Lifetime: `ACCESS_TOKEN_TTL_MINUTES`, default **15 minutes** (validated 5–60).
- Claims: `sub` (user id), `role`, `tv` (token version), `sid` (session id).
- Held in Redux memory only; never written to `localStorage` or `sessionStorage`.
- Every authenticated request loads the user, checks `status === 'active'` and compares `tokenVersion`. A password change, forced sign-out or role suspension therefore invalidates live tokens on the next request.
- In production a secret shorter than 32 characters aborts startup.

### Refresh token

- 48 random bytes, base64url encoded; only a SHA-256 hash is stored in `sessions`.
- Delivered as cookie `nf_rt` with `httpOnly: true`, `sameSite: 'lax'`, `secure` in production, `path: /api/v1/auth`, expiry matching `REFRESH_TOKEN_TTL_DAYS` (default 7).
- Rotated on every refresh: the old hash is replaced, and a second use of the old value is treated as **reuse detection**. The session is revoked, the cookie cleared, the event audited (`auth.refresh_reuse_detected`) and the request rejected.
- A concurrent rotation race (two tabs refreshing at once) is detected via a `rotatedAt` guard and rejected with `REFRESH_REUSE_DETECTED`; the client recovers by sending the user to sign in.
- Logout, logout-all, session revocation and user suspension clear or invalidate the cookie/session.

### Socket.IO

The handshake uses the same access token. It verifies the signature, expiry, `tokenVersion` and active status before joining any room. Failures return `AUTH_REQUIRED`, `AUTH_FAILED`, `ACCOUNT_INACTIVE` or `SESSION_REVOKED`. On token expiry the server emits `auth:expired` and disconnects; the client refreshes and reconnects.

### Invitations and password resets

- Single-use, expiring tokens (`accounttokens`) stored as SHA-256 hashes.
- Reset tokens expire after 60 minutes; invites after 7 days.
- Requests for unknown emails return the same generic response as known emails.
- Using a token marks `usedAt` and invalidates outstanding sessions.
- Email delivery is optional. Without SMTP the link is logged at `warn` for local development; the API never returns the token in a response.

## Authorisation

Four fixed roles: `super_admin`, `admin`, `operator`, `viewer`.

| Capability | Super Admin | Administrator | Operator | Viewer |
| --- | --- | --- | --- | --- |
| View dashboard, devices, telemetry, alerts, analytics | Yes | Yes | Yes | Yes |
| Acknowledge / resolve alerts | Yes | Yes | Yes | No |
| Create / edit devices and rules | Yes | Yes | Yes | No |
| Archive devices and rules | Yes | Yes | No | No |
| Manage simulator, scenarios, backfill | Yes | Yes | Yes | No |
| Export reports | Yes | Yes | Yes | Yes |
| Read audit trail | Yes | Yes | No | No |
| Read rule executions / device activity | Yes | Yes | Yes | No |
| Invite or edit users | Yes | Yes | No | No |
| Change roles | Yes | Limited (operator/viewer only) | No | No |
| Read/write workspace settings | Yes | Yes | Read only | Read only |
| Deep diagnostics and job health | Yes | Yes | No | No |

Additional server-side rules:

- A route declares a permission; `authorize(permission)` rejects with `403 FORBIDDEN`.
- Administrators cannot grant `admin` or `super_admin`, cannot modify another administrator or a super admin, and cannot suspend themselves.
- Super admins cannot demote the last remaining active super admin.
- Users can always read and update their own profile and preferences.
- Archive operations require `devices:archive` / `rules:archive`; deleting via `DELETE /rules/:id` is a soft archive.

UI gating (`PermissionGate`, hidden actions) mirrors these rules but is not the security boundary. Direct API calls are authorised independently.

## Input validation and injection defence

- **Zod** validates body, query and params before controllers run. Unknown fields are stripped by object schemas; enums constrain roles, statuses, severities, operators, resolutions and report types.
- **Mongo operator stripping**: `sanitizeRequest` removes keys beginning with `$`, keys containing `.`, and the prototype-pollution keys `__proto__`, `constructor` and `prototype` from body, query and params.
- **Regex search** is escaped with `escapeRegex()` before use, and search strings are length capped.
- **Object ids** are validated with a 24-hex regex before queries.
- **Pagination** is coerced and capped at 200; telemetry series at 5000 points; report rows at the configured cap.
- **Rule definitions are data**, never code. There is no `eval`, `Function`, template compilation or dynamic import of user input. Operators are a fixed enum and metrics must match the device sensor keys.
- **JSON body size** is limited to 1 MB; URL-encoded bodies to 1 MB.
- **CSV exports** use a BOM and quote fields; values are serialised as text, not executed. Exported filenames are generated server-side from the report type and timestamp.

## Transport and headers

- Helmet sets standard security headers. CSP is delegated to the reverse proxy because the SPA and API can be served from different origins in development.
- CORS is an explicit allow-list from `CLIENT_ORIGIN` (comma separated). Unknown origins are rejected. `credentials: true` is required for the refresh cookie; it is never `*`.
- `TRUST_PROXY` must be enabled behind a reverse proxy so rate limits and `req.ip` see the real client address. Do not enable it when the API is directly exposed.
- In production, serve the SPA and API over HTTPS. The refresh cookie is `secure`, so plain HTTP will not work.

## Rate limiting and abuse control

| Limiter | Default | Scope |
| --- | --- | --- |
| Global API | 600 / minute | Per IP, all `/api` routes |
| Login | 12 / 15 minutes | Per IP |
| Registration | 10 / hour | Per IP |
| Password reset / forgot | 6 / hour | Per IP |
| Telemetry ingest | 3000 / minute | Per identity |

Limiters are skipped only when `NODE_ENV=test` or `RATE_LIMIT_ENABLED=false`. Disabling them is a local-demo convenience, not a production option. Responses use the standard `RateLimit-*` headers and return `429 RATE_LIMITED` with a request id.

Ingestion is also bounded by schema validation, unknown-device rejection, archive checks and simulator caps (minimum interval, 5000-point backfill, retention window).

## Audit trail

Append-only `auditlogs` records capture:

- authentication: login, failed login, logout, logout-all, refresh reuse, password change/reset;
- user management: invite, update, role change, suspension, session revocation;
- device and rule changes: create, update, sensor replacement, archive, restore;
- alerts: acknowledge, resolve, bulk acknowledge;
- imports/exports: backfill, report download;
- settings changes.

Each record includes actor, action, category, target type/id, a short summary, bounded metadata, IP, user agent and timestamp. Audit records are TTL-expired after 365 days and are never updated in place. The audit endpoint requires `logs:audit`; operators see rule executions and device activity without seeing security events.

## Secrets

Never commit or return:

- `JWT_ACCESS_SECRET`
- `MONGODB_URI` credentials
- `SMTP_PASS`
- `MQTT_PASSWORD`
- `SEED_SUPERADMIN_PASSWORD`

The settings API returns boolean integration status (`smtpConfigured`, `mqttEnabled`) rather than secret values. The logger redacts authorization headers, cookies and known secret keys. `.env`, `.env.docker` and build output are ignored by Git; `.env.example` contains placeholders only.

Production startup refuses to run without a strong JWT secret, a MongoDB URI and a seed administrator password. Rotate the JWT secret to invalidate every session at once.

## Actuator safety

`ACTUATORS_ENABLED` is parsed but `env.actuatorsEnabled` is hard-coded to `false`. The adapter contract exposes a command method that always rejects. The UI has no actuator controls and the simulator never emits commands. Enabling actuators requires a deliberate code and policy change, not a configuration flag.

## Deployment checklist

- [ ] `NODE_ENV=production`
- [ ] 32+ character random `JWT_ACCESS_SECRET` stored in a secret manager
- [ ] MongoDB with authentication, TLS and a replica set
- [ ] `CLIENT_ORIGIN` set to the exact HTTPS origin(s)
- [ ] `TRUST_PROXY=true` only behind a trusted proxy
- [ ] HTTPS termination with HSTS at the proxy
- [ ] `RATE_LIMIT_ENABLED=true`
- [ ] Unique, strong `SEED_SUPERADMIN_PASSWORD`; change it after first sign-in
- [ ] SMTP over TLS if email is enabled
- [ ] MQTT over TLS with per-device credentials and topic ACLs
- [ ] Broker not publicly exposed; anonymous access disabled
- [ ] Backups include `users`, `systemsettings`, `rules`, `auditlogs` and `alerts`
- [ ] Log aggregation and alerting on 5xx, auth failures and job failures
- [ ] Dependency audit (`npm audit`) in CI
- [ ] Review `GET /api/v1/system/health` after every deploy

## Reporting a vulnerability

Do not open a public issue for a suspected vulnerability. Contact the maintainer privately with reproduction steps, affected endpoint and impact. Rotate any credential that may have been exposed before investigating further.
