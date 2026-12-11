# Demo script

A 10–12 minute walkthrough that exercises every module. Commands assume the in-memory demo, but the flow is identical against MongoDB.

## Before the demo

```bash
npm run demo:memory
```

or, with the UI in a second terminal:

```bash
npm run demo:memory          # API :5100 after overrides, or :5000
npm run dev -w client
```

The runner seeds six devices, five rules, five scenarios, ~29 days of telemetry, three active simulation runs, alerts, notifications, audit entries and rule executions. Seeding takes 15–30 seconds.

Open the printed UI URL (default `http://localhost:5173` for `npm run dev`, `http://localhost:5180` when using the demo override).

Credentials:

| Role | Email | Password |
| --- | --- | --- |
| Super Admin | `admin@nexusflow.local` | `NexusFlow!Demo2026` |
| Administrator | `administrator@nexusflow.local` | `NexusFlow!Demo2026` |
| Operator | `operator@nexusflow.local` | `NexusFlow!Demo2026` |
| Viewer | `viewer@nexusflow.local` | `NexusFlow!Demo2026` |

Tabs to pre-open: Dashboard, Devices, Live monitor, Alerts, Simulator. Use a 1440 px window; keep the browser console closed.

## 1. Sign in and orient (60 s)

1. Open the app. It shows the split auth layout with the product pitch.
2. Sign in as the **super admin**.
3. Point out the shell: black sidebar, workspace badge, alert count, notification bell, profile menu.
4. Dashboard: fleet pulse (6 devices, 3 online), 24-hour throughput, alert mix, attention devices, active simulations, rule health.
5. Say: “Every number here comes from MongoDB aggregations over the same telemetry the charts use — there is no mock dashboard state.”

## 2. Dashboard and live data (90 s)

1. Leave the dashboard open for 5–10 seconds. The throughput and fleet counts refresh; the alert summary updates over Socket.IO.
2. Open **Live monitor**.
3. Three online devices are preselected (Cold Room A, Server Room, Main Feeder). The badge reads **Socket connected**.
4. Wait for the sample counter to pass 10. Metrics, per-device cards and the multi-line chart update.
5. Toggle a fourth device, then pause the chart. “The socket stays connected; only the chart freezes.”
6. Mention server-side throttling: at most one telemetry event per device per second, 120 samples retained client-side.

## 3. Devices and telemetry history (90 s)

1. Open **Devices**. Filter by status and type; search “cold”.
2. Open **Cold Room A**.
3. Live snapshot shows the latest 1-minute rollup. Wait for the next tick; values update.
4. Trend chart shows the last 24 hours (hundreds of points). Switch range if the UI offers it.
5. Tabs: **Health** shows the score and reasons; **Activity** shows configuration history.
6. Point out **Export CSV**, **Simulate**, **Edit**, **Archive** — all wired to real endpoints and permission-gated.
7. Say: “Archive is a soft delete. Telemetry and audit history are retained; ingestion stops.”

## 4. Rule engine (120 s)

1. Open **Rule engine**. Five seeded rules with severity, conditions, cooldown, trigger counts and device scope.
2. Point at **Cold room overheating**: `temperature > 42`, critical, 120 s cooldown.
3. Explain the safety model: conditions are data (`AND`/`OR` over a fixed operator set), no scripts, max 10 conditions and 5 actions.
4. Open **New rule**. Create:
   - name “Demo humidity guard”;
   - severity warning;
   - device selector: all devices;
   - condition `humidity > 70`;
   - action notify operator and admin;
   - cooldown 60 s.
5. Save. The new rule appears enabled.
6. Use **Test** on the rule (or wait for a matching reading). Show the evaluation result against the latest telemetry.
7. Toggle it off and on. “The cache is invalidated on write; the next reading uses the new state.”

If you prefer not to create data live, use the seeded **Battery needs attention** rule and explain its condition instead.

## 5. Alerts and notifications (90 s)

1. Open **Alert centre**. Filter by severity and status.
2. Seeded: critical cold-room alert, acknowledged boiler pressure, warning air quality, resolved humidity and battery alerts.
3. Open the cold-room alert. Show metrics, device, rule context, occurrence count and timeline.
4. **Acknowledge** it. Counts and the bell update over the socket.
5. Open the boiler alert and **Resolve** with a note (“Pressure normalized after valve adjustment”). Show the resolved filter.
6. Open the notification bell; mark one read, then mark all read.
7. Say: “Dedupe is a partial unique index on active rule+device, with an occurrence window, so a flapping sensor cannot create an alert storm.”

## 6. Simulator and fault injection (150 s)

1. Open **Simulator**. Three active runs, interval 5 s, counters increasing.
2. Show scenarios: standard, heat wave, sensor degradation, network instability, night shift.
3. Select **Cold Room A**, pause the run. The sample counter freezes.
4. Resume. Counters continue from the stored value.
5. Inject an **offline** control for 30 seconds. Device status flips to offline; live samples stop; health shows offline.
6. Inject a **sensor failure** on `temperature` for 30 seconds. Quality becomes `fault`; the metric disappears from readings.
7. Inject an **anomaly** on `temperature` at 55 °C. A critical alert fires within a tick (rule `> 42`), notification appears, dashboard attention updates.
8. Explain determinism: same scenario + seed + device reproduces the stream, which is why demos and tests are stable.
9. Optional: run a **backfill** for one hour at 60 s intervals, then show the new historical points. Point out the 5000-point cap and retention check.

## 7. Analytics and reports (90 s)

1. Open **Analytics**. Switch range 24 h → 7 d → 30 d. Resolution changes from raw/1m to hourly; charts and top-device table update.
2. Open **Reports & exports**. Seven report types: telemetry, alerts, devices, rules, audit, executions, activity.
3. Preview **Alerts**, then download CSV. Show the filename and the `X-Report-Rows` header in DevTools (optional).
4. Say: “CSV is UTF-8 with a BOM for Excel, row-capped, and every export is audited.”

## 8. Logs and audit (60 s)

1. Open **Logs**. Tabs: audit, rule executions, device activity.
2. Filter executions by `triggered`. Show the metric snapshot and rule/device references.
3. Open **Audit**. The sign-in, rule creation, alert acknowledge, resolve and export are present with actor, IP and request id.
4. Say: “Audit is append-only and TTL-expired after a year; operators can read executions but not security audit entries.”

## 9. Users, settings, profile (90 s)

1. Open **Users**. Four accounts: super admin, administrator, operator, viewer.
2. Invite a viewer with a temporary email; the invite link is shown in the API log when SMTP is not configured. (Do not wait for email.)
3. Edit the operator's timezone. Try to change a role to Administrator while signed in as an administrator later — blocked by hierarchy.
4. Open **Settings**. Show workspace name, retention, health thresholds, simulator defaults and integration status. Change the workspace name; save; reload to prove persistence.
5. Open **Profile**. Update the display name and timezone. Show active sessions and revoke one.
6. Say: “Secrets are never returned; SMTP and MQTT appear only as configured/not configured.”

## 10. Health and RBAC sweep (90 s)

1. Open **System health**. Process, database ping, socket count, jobs with heartbeats, MQTT state, simulations, retention, actuators disabled.
2. Sign out. Sign in as **Administrator** (`administrator@nexusflow.local`).
3. Users page: the administrator can manage operator/viewer but the role selector cannot grant admin. Try to edit the super admin — blocked.
4. Settings is writable. Audit is visible. Devices/rules/alerts are writable.
5. Sign out. Sign in as **Operator**. Audit is hidden; settings read-only; archive buttons absent.
6. Sign out. Sign in as **Viewer**. No create/edit/acknowledge controls; pages are read-only; direct navigation to `/users` and `/settings` write actions is denied.
7. Finish on the dashboard: “Same API, same data, four permission surfaces, enforced server-side.”

## Closing statement (20 s)

> NexusFlow is simulation-first but hardware-ready. The simulator and MQTT bridge feed one ingestion pipeline into a MongoDB time-series store with 1-minute and 1-hour rollups. Rules are structured data evaluated with debounce and dedupe; alerts, notifications and dashboards update over Socket.IO. Actuators are disabled by design. The stack is tested, documented, containerised and seeded for repeatable demos.

## Recovery notes

- **No live samples**: confirm the run is not paused or offline; wait 10 seconds; check the socket badge.
- **No new alert after anomaly**: the rule may be in cooldown, or an active alert already exists. Acknowledge/resolve it first.
- **Session expired**: the access token lasts 15 minutes; the SPA refreshes silently. If refresh fails, sign in again.
- **Demo data changed**: restart `npm run demo:memory` for a clean, deterministic seed.
- **Slow first start**: the in-memory MongoDB binary and ~5,900 seeded points take up to 30 seconds.

## Timing variants

- **5 minutes**: dashboard → live → alerts → simulator anomaly → health.
- **10 minutes**: add devices, rules, analytics/reports.
- **15 minutes**: full script including users, settings, logs and the RBAC sweep.
