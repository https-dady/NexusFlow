import {
  Activity,
  CheckCircle2,
  CircleAlert,
  Clock3,
  Cpu,
  Database,
  Gauge,
  HardDrive,
  Mail,
  MemoryStick,
  Radio,
  RefreshCw,
  ShieldCheck,
  Timer,
  TriangleAlert,
  Waves,
  Zap,
} from 'lucide-react';
import { Card, CardHeader, StatCard } from '../components/ui/Card.jsx';
import { Button } from '../components/ui/Button.jsx';
import { Badge, StatusBadge } from '../components/ui/Badge.jsx';
import { ErrorState, Skeleton } from '../components/ui/Feedback.jsx';
import { DataRow, PageHeader, ProgressBar } from '../components/ui/DataDisplay.jsx';
import { useGetSystemHealthQuery } from '../store/api/nexusApi.js';
import {
  cn,
  formatDateTime,
  formatNumber,
  relativeTime,
  secondsToReadable,
  titleCase,
} from '../lib/utils.js';

const healthColor = {
  healthy: '#1F8A5B',
  degraded: '#FFC123',
  unreachable: '#D9483B',
  disconnected: '#D9483B',
};

function JobBadge({ job }) {
  if (job.lastError)
    return (
      <Badge tone="danger" dot>
        Error
      </Badge>
    );
  if (job.lastRunAt)
    return (
      <Badge tone="success" dot>
        Healthy
      </Badge>
    );
  return (
    <Badge tone="neutral" dot>
      Idle
    </Badge>
  );
}

function formatResult(result) {
  if (result === null || result === undefined) return '—';
  if (typeof result === 'string') return result;
  if (typeof result === 'number') return String(result);
  try {
    const json = JSON.stringify(result);
    return json.length > 90 ? `${json.slice(0, 89)}…` : json;
  } catch {
    return String(result);
  }
}

function RuntimeRow({ entry }) {
  return (
    <tr>
      <td>
        <span className="font-mono text-[10.5px] text-ink/75">{entry.deviceId}</span>
      </td>
      <td>
        <StatusBadge status={entry.state ?? (entry.connected ? 'online' : 'offline')} />
      </td>
      <td className="text-[11px] text-ink/75">{formatNumber(entry.generatedCount ?? 0)}</td>
      <td className="text-[10.5px] text-muted">
        {entry.lastTickAt ? relativeTime(entry.lastTickAt) : '—'}
      </td>
      <td className="text-right text-[10.5px] text-muted">
        {entry.nextTickAt ? formatDateTime(entry.nextTickAt, 'HH:mm:ss') : '—'}
      </td>
    </tr>
  );
}

export default function HealthPage() {
  const healthQuery = useGetSystemHealthQuery(undefined, { pollingInterval: 15_000 });
  const health = healthQuery.data;

  if (healthQuery.isError && !health) {
    return (
      <div className="space-y-5">
        <PageHeader
          eyebrow="Diagnostics"
          title="System health"
          description="Live diagnostics for the API, database, scheduler, realtime layer and simulator runtime."
        />
        <Card>
          <ErrorState
            error={healthQuery.error}
            onRetry={healthQuery.refetch}
            title="Diagnostics could not be loaded"
          />
        </Card>
      </div>
    );
  }

  if (!health) {
    return (
      <div className="space-y-5">
        <PageHeader
          eyebrow="Diagnostics"
          title="System health"
          description="Live diagnostics for the API, database, scheduler, realtime layer and simulator runtime."
        />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-28" />
          ))}
        </div>
        <Skeleton className="h-72" />
        <Skeleton className="h-64" />
      </div>
    );
  }

  const processInfo = health.process ?? {};
  const memory = processInfo.memory ?? {};
  const database = health.database ?? {};
  const counts = database.counts ?? {};
  const mqtt = health.mqtt ?? {};
  const simulations = health.simulations ?? {};
  const retention = health.retention ?? {};
  const config = health.config ?? {};
  const jobs = health.jobs ?? [];
  const runtime = simulations.runtime ?? [];
  const states = simulations.states ?? {};
  const heapPercent = memory.heapTotalMb
    ? Math.round((memory.heapUsedMb / memory.heapTotalMb) * 100)
    : 0;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Diagnostics"
        title="System health"
        description="Live diagnostics for the API, database, scheduler, realtime layer and simulator runtime. This view polls every 15 seconds."
        actions={
          <>
            <span className="hidden items-center gap-1.5 text-[10.5px] text-muted sm:inline-flex">
              <span className="relative flex h-1.5 w-1.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success/60" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-success" />
              </span>
              Auto-refresh on
            </span>
            <Button
              variant="outline"
              icon={RefreshCw}
              loading={healthQuery.isFetching}
              onClick={healthQuery.refetch}
            >
              Refresh
            </Button>
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Overall status"
          value={titleCase(health.status ?? 'unknown')}
          icon={health.status === 'healthy' ? CheckCircle2 : CircleAlert}
          accent={healthColor[health.status] ?? '#8A867D'}
          hint={`${health.environment ?? 'unknown'} · v${health.version ?? '1.0.0'}`}
        />
        <StatCard
          label="Database latency"
          value={database.latencyMs ?? '—'}
          suffix="ms"
          icon={Database}
          accent={database.status === 'connected' ? '#1F8A5B' : '#D9483B'}
          hint={`${database.name ?? '—'} · ${titleCase(database.status ?? 'unknown')}`}
        />
        <StatCard
          label="Process uptime"
          value={secondsToReadable(processInfo.uptimeSeconds)}
          icon={Timer}
          accent="#4F6B8C"
          hint={`PID ${processInfo.pid ?? '—'} · Node ${processInfo.node ?? '—'}`}
        />
        <StatCard
          label="Realtime sockets"
          value={formatNumber(health.sockets?.connected ?? 0)}
          icon={Waves}
          accent="#FD8549"
          hint={`${simulations.active ?? 0} active simulation${simulations.active === 1 ? '' : 's'}`}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-12">
        <div className="space-y-4 xl:col-span-8">
          <Card>
            <CardHeader
              eyebrow="Persistence"
              title="Database"
              description="MongoDB connection state, ping latency and collection estimates."
              action={<StatusBadge status={database.status} />}
            />
            <div className="grid gap-x-8 px-5 pb-5 sm:grid-cols-2">
              <div className="divide-y divide-line/60">
                <DataRow label="Connection" value={titleCase(database.status ?? 'unknown')} />
                <DataRow label="Database" value={database.name ?? '—'} />
                <DataRow label="Ping latency" value={`${database.latencyMs ?? '—'} ms`} />
                <DataRow
                  label="Ping"
                  value={
                    database.ping ? (
                      <Badge tone="success" dot>
                        OK
                      </Badge>
                    ) : (
                      <Badge tone="danger" dot>
                        Failed
                      </Badge>
                    )
                  }
                />
              </div>
              <div className="divide-y divide-line/60">
                <DataRow label="Users" value={formatNumber(counts.users ?? 0)} />
                <DataRow label="Devices (active)" value={formatNumber(counts.devices ?? 0)} />
                <DataRow label="Active alerts" value={formatNumber(counts.activeAlerts ?? 0)} />
                <DataRow
                  label="Telemetry documents"
                  value={`${formatNumber(counts.telemetry ?? 0)} est.`}
                />
              </div>
            </div>
            {database.error && (
              <div className="mx-5 mb-5 rounded-xl border border-danger/20 bg-danger/5 px-4 py-3 text-[11.5px] text-danger">
                <span className="font-semibold">Database error:</span> {database.error}
              </div>
            )}
          </Card>

          <Card>
            <CardHeader
              eyebrow="Scheduler"
              title="Background jobs"
              description="Lease-protected jobs reconcile rollups, health states, alert expiry and retention."
              action={<Badge tone="neutral">{jobs.length} registered</Badge>}
            />
            {jobs.length === 0 ? (
              <div className="px-5 pb-5">
                <div className="rounded-xl border border-dashed border-line bg-cream/40 px-4 py-8 text-center">
                  <Clock3 className="mx-auto h-5 w-5 text-muted" />
                  <p className="mt-2 text-[12px] font-semibold text-ink">No job heartbeat yet</p>
                  <p className="mt-0.5 text-[11px] text-muted">
                    Jobs register on their first scheduled tick, usually within a minute of boot.
                  </p>
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="table-shell">
                  <thead>
                    <tr>
                      <th>Job</th>
                      <th>Status</th>
                      <th>Last run</th>
                      <th>Duration</th>
                      <th className="text-right">Runs</th>
                      <th className="text-right">Skipped</th>
                      <th>Last result</th>
                    </tr>
                  </thead>
                  <tbody>
                    {jobs.map((job) => (
                      <tr key={job.name}>
                        <td>
                          <p className="font-mono text-[11px] font-semibold text-ink">{job.name}</p>
                          {job.lastError && (
                            <p
                              className="mt-0.5 max-w-56 truncate text-[9.5px] text-danger"
                              title={job.lastError}
                            >
                              {job.lastError}
                            </p>
                          )}
                        </td>
                        <td>
                          <JobBadge job={job} />
                        </td>
                        <td>
                          <p className="text-[11px] text-ink/75">
                            {job.lastRunAt ? relativeTime(job.lastRunAt) : '—'}
                          </p>
                          <p className="text-[9.5px] text-muted">
                            {job.lastFinishedAt
                              ? formatDateTime(job.lastFinishedAt, 'HH:mm:ss')
                              : ''}
                          </p>
                        </td>
                        <td className="text-[11px] text-ink/75">
                          {job.lastDurationMs !== null && job.lastDurationMs !== undefined
                            ? `${job.lastDurationMs} ms`
                            : '—'}
                        </td>
                        <td className="text-right text-[11px] text-ink/75">
                          {formatNumber(job.runs ?? 0)}
                        </td>
                        <td className="text-right text-[11px] text-muted">
                          {formatNumber(job.skipped ?? 0)}
                        </td>
                        <td>
                          <p
                            className="max-w-64 truncate font-mono text-[9.5px] text-muted"
                            title={formatResult(job.lastResult)}
                          >
                            {formatResult(job.lastResult)}
                          </p>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card>
            <CardHeader
              eyebrow="Simulation runtime"
              title="Active adapters"
              description="Each running adapter holds its own deterministic generator, seed and injected controls."
              action={
                <Badge tone={simulations.active ? 'success' : 'neutral'}>
                  {simulations.active ?? 0} active
                </Badge>
              }
            />
            <div className="grid gap-2 px-5 pb-4 sm:grid-cols-3">
              {Object.entries(states).map(([state, count]) => (
                <div
                  key={state}
                  className="rounded-xl border border-line/70 bg-cream/40 px-3 py-2.5 text-center"
                >
                  <p className="text-lg font-extrabold tracking-tight text-ink">{count}</p>
                  <p className="text-[10px] font-semibold tracking-[0.1em] text-muted uppercase">
                    {titleCase(state)}
                  </p>
                </div>
              ))}
              {Object.keys(states).length === 0 && (
                <p className="col-span-full rounded-xl border border-dashed border-line bg-cream/40 px-4 py-4 text-center text-[11.5px] text-muted">
                  No simulations are queued or running.
                </p>
              )}
            </div>
            {runtime.length > 0 ? (
              <div className="overflow-x-auto border-t border-line/60">
                <table className="table-shell">
                  <thead>
                    <tr>
                      <th>Device</th>
                      <th>State</th>
                      <th>Generated</th>
                      <th>Last tick</th>
                      <th className="text-right">Next tick</th>
                    </tr>
                  </thead>
                  <tbody>
                    {runtime.map((entry) => (
                      <RuntimeRow key={entry.runId ?? entry.deviceId} entry={entry} />
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="border-t border-line/60 px-5 py-3.5 text-[11px] text-muted">
                Generated this session: {formatNumber(simulations.generatedThisSession ?? 0)}{' '}
                readings.
              </p>
            )}
          </Card>
        </div>

        <div className="space-y-4 xl:col-span-4">
          <Card>
            <CardHeader
              eyebrow="Compute"
              title="Process"
              description="Node runtime and memory footprint of this API instance."
              action={<Badge tone="info">v{health.version ?? '1.0.0'}</Badge>}
            />
            <div className="divide-y divide-line/60 px-5 pb-2">
              <DataRow label="PID" value={processInfo.pid ?? '—'} />
              <DataRow label="Node" value={processInfo.node ?? '—'} />
              <DataRow label="Platform" value={processInfo.platform ?? '—'} />
              <DataRow label="Environment" value={titleCase(health.environment ?? 'unknown')} />
              <DataRow label="Uptime" value={secondsToReadable(processInfo.uptimeSeconds)} />
              <DataRow
                label="Load average"
                value={(processInfo.loadAverage ?? []).join(' · ') || '—'}
              />
            </div>
            <div className="space-y-3 px-5 pt-1 pb-5">
              <ProgressBar
                label={`Heap · ${memory.heapUsedMb ?? 0} / ${memory.heapTotalMb ?? 0} MB`}
                value={heapPercent}
                tone={heapPercent > 85 ? '#D9483B' : '#FD8549'}
              />
              <div className="flex items-center justify-between rounded-xl bg-cream/60 px-3 py-2 text-[10.5px]">
                <span className="flex items-center gap-1.5 text-muted">
                  <MemoryStick className="h-3.5 w-3.5" /> RSS
                </span>
                <span className="font-semibold text-ink">{memory.rssMb ?? 0} MB</span>
              </div>
            </div>
          </Card>

          <Card>
            <CardHeader
              eyebrow="Hardware path"
              title="MQTT bridge"
              description="MQTT telemetry enters the same normalisation and rule pipeline as simulations."
              action={
                <Badge tone={mqtt.connected ? 'success' : mqtt.enabled ? 'gold' : 'neutral'} dot>
                  {mqtt.connected ? 'Connected' : mqtt.enabled ? 'Waiting' : 'Disabled'}
                </Badge>
              }
            />
            <div className="divide-y divide-line/60 px-5 pb-2">
              <DataRow label="Enabled" value={mqtt.enabled ? 'Yes' : 'No'} />
              <DataRow label="Connected" value={mqtt.connected ? 'Yes' : 'No'} />
              <DataRow
                label="Last connected"
                value={mqtt.lastConnectedAt ? relativeTime(mqtt.lastConnectedAt) : '—'}
              />
              <DataRow label="Messages" value={formatNumber(mqtt.messages ?? 0)} />
              <DataRow label="Rejected" value={formatNumber(mqtt.rejected ?? 0)} />
            </div>
            {mqtt.lastError ? (
              <div className="mx-5 mb-5 rounded-xl border border-gold/40 bg-gold/10 px-4 py-3 text-[11px] leading-relaxed text-[#7d6100]">
                <p className="font-semibold">Last broker error</p>
                <p className="mt-0.5 break-all">{mqtt.lastError}</p>
              </div>
            ) : (
              <p className="border-t border-line/60 px-5 py-3 text-[10.5px] leading-relaxed text-muted">
                Broker credentials and topics are environment configuration, never editable in the
                browser.
              </p>
            )}
          </Card>

          <Card>
            <CardHeader
              eyebrow="Storage"
              title="Retention"
              description="Effective TTL windows for raw telemetry and rollups."
            />
            <div className="divide-y divide-line/60 px-5 pb-2">
              <DataRow label="Raw telemetry" value={`${retention.telemetryDays ?? '—'} days`} />
              <DataRow label="1-minute rollups" value={`${retention.rollup1mDays ?? '—'} days`} />
              <DataRow label="1-hour rollups" value={`${retention.rollup1hDays ?? '—'} days`} />
            </div>
            <p className="border-t border-line/60 px-5 py-3 text-[10.5px] leading-relaxed text-muted">
              TTL monitors run asynchronously. Expired readings disappear from queries immediately,
              even while MongoDB reclaims disk in the background.
            </p>
          </Card>

          <Card>
            <CardHeader
              eyebrow="Configuration"
              title="Feature flags"
              description="Resolved from environment at boot."
            />
            <div className="divide-y divide-line/60 px-5 pb-2">
              <DataRow
                label="MQTT ingestion"
                value={
                  <Badge tone={config.mqttEnabled ? 'success' : 'neutral'}>
                    {config.mqttEnabled ? 'On' : 'Off'}
                  </Badge>
                }
              />
              <DataRow
                label="Email delivery"
                value={
                  <Badge tone={config.emailConfigured ? 'success' : 'neutral'}>
                    {config.emailConfigured ? 'Configured' : 'Log only'}
                  </Badge>
                }
              />
              <DataRow
                label="Rate limiting"
                value={
                  <Badge tone={config.rateLimitEnabled ? 'success' : 'neutral'}>
                    {config.rateLimitEnabled ? 'On' : 'Off'}
                  </Badge>
                }
              />
              <DataRow label="Actuators" value={<Badge tone="danger">Disabled</Badge>} />
            </div>
            <div className="border-t border-line/60 px-5 py-3">
              <div className="flex items-start gap-2 text-[10.5px] leading-relaxed text-muted">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />
                Actuator commands are rejected at the adapter layer by policy. Telemetry and
                alerting remain fully functional.
              </div>
            </div>
          </Card>

          <div className="rounded-2xl border border-line/70 bg-ink px-5 py-4 text-white shadow-card">
            <div className="flex items-center gap-2">
              <Gauge className="h-4 w-4 text-gold" />
              <p className="text-[11.5px] font-bold">Observable by design</p>
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-white/55">
              Every request carries a request id. Failures surface structured errors with codes, and
              job heartbeats are exposed here rather than hidden in logs.
            </p>
            <p className="mt-3 flex items-center gap-1.5 text-[10px] text-white/35">
              <Clock3 className="h-3 w-3" />
              Snapshot {health.timestamp ? formatDateTime(health.timestamp, 'HH:mm:ss') : '—'}
              {healthQuery.isFetching ? ' · refreshing…' : ''}
            </p>
          </div>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="flex items-start gap-3 rounded-2xl border border-line/70 bg-white p-4 shadow-card">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-success/10 text-success">
            <Database className="h-4 w-4" />
          </span>
          <div>
            <p className="text-[11.5px] font-bold text-ink">Time-series first</p>
            <p className="mt-0.5 text-[10.5px] leading-relaxed text-muted">
              Raw readings live in a MongoDB time-series collection with compound device/time
              indexes.
            </p>
          </div>
        </div>
        <div className="flex items-start gap-3 rounded-2xl border border-line/70 bg-white p-4 shadow-card">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-flame/10 text-flame-deep">
            <Radio className="h-4 w-4" />
          </span>
          <div>
            <p className="text-[11.5px] font-bold text-ink">One ingestion pipeline</p>
            <p className="mt-0.5 text-[10.5px] leading-relaxed text-muted">
              Simulator and MQTT adapters normalise to the same envelope before persistence and rule
              evaluation.
            </p>
          </div>
        </div>
        <div className="flex items-start gap-3 rounded-2xl border border-line/70 bg-white p-4 shadow-card">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gold/15 text-[#8a6400]">
            <Zap className="h-4 w-4" />
          </span>
          <div>
            <p className="text-[11.5px] font-bold text-ink">Safe by default</p>
            <p className="mt-0.5 text-[10.5px] leading-relaxed text-muted">
              Rules are structured data, never code. Actuators are disabled and hardware commands
              are refused.
            </p>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[10px] text-muted">
        <span className="inline-flex items-center gap-1">
          <Cpu className="h-3 w-3" /> {processInfo.platform ?? '—'}
        </span>
        <span className="inline-flex items-center gap-1">
          <HardDrive className="h-3 w-3" /> {formatNumber(counts.telemetry ?? 0)} telemetry est.
        </span>
        <span className="inline-flex items-center gap-1">
          <Activity className="h-3 w-3" /> {formatNumber(counts.devices ?? 0)} devices
        </span>
        <span className="inline-flex items-center gap-1">
          <Mail className="h-3 w-3" /> Email {config.emailConfigured ? 'configured' : 'log-only'}
        </span>
        <span
          className={cn(
            'inline-flex items-center gap-1',
            health.status === 'healthy' ? 'text-success' : 'text-[#8a6400]'
          )}
        >
          <TriangleAlert className="h-3 w-3" /> {titleCase(health.status ?? 'unknown')}
        </span>
      </div>
    </div>
  );
}
