import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  BellRing,
  Cpu,
  Gauge,
  Percent,
  ShieldCheck,
  TrendingUp,
  Zap,
} from 'lucide-react';
import { Card, CardHeader, StatCard } from '../components/ui/Card.jsx';
import { PageHeader, ProgressBar } from '../components/ui/DataDisplay.jsx';
import { SegmentedControl } from '../components/ui/Form.jsx';
import { Badge, StatusBadge } from '../components/ui/Badge.jsx';
import { ErrorState, Skeleton, TableSkeleton, EmptyState } from '../components/ui/Feedback.jsx';
import { Area, AreaChart, CartesianGrid, Tooltip, XAxis, YAxis } from 'recharts';
import {
  ChartShell,
  ChartTooltip,
  StackedAlertTrend,
  chartColors,
} from '../components/charts/ChartKit.jsx';
import { useGetAnalyticsDevicesQuery, useGetAnalyticsQuery } from '../store/api/nexusApi.js';
import {
  deviceTypeMeta,
  formatMetric,
  formatNumber,
  formatTime,
  percent,
  relativeTime,
  titleCase,
} from '../lib/utils.js';

const ranges = [
  { value: '24h', label: '24 hours' },
  { value: '3d', label: '3 days' },
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
];

export default function AnalyticsPage() {
  const [range, setRange] = useState('24h');
  const { data, isLoading, isError, error, refetch, isFetching } = useGetAnalyticsQuery({ range });
  const devicesQuery = useGetAnalyticsDevicesQuery({ range });

  if (isError) {
    return (
      <Card>
        <ErrorState error={error} onRetry={refetch} title="Analytics are unavailable" />
      </Card>
    );
  }

  const devices = data?.devices ?? {};
  const alerts = data?.alerts ?? {};
  const telemetry = data?.telemetry ?? {};
  const rules = data?.rules ?? {};
  const metrics = data?.metrics ?? [];
  const topDevices = data?.topDevices ?? [];
  const deviceRows = devicesQuery.data?.data ?? [];
  const executionEntries = Object.entries(rules.executions ?? {}).filter(
    ([key]) => key !== 'total'
  );

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Insights"
        title="Analytics"
        description="Historical rollups, alert pressure and rule throughput across the selected window."
        actions={
          <>
            <SegmentedControl options={ranges} value={range} onChange={setRange} />
            {isFetching && !isLoading && (
              <span className="text-[10.5px] text-muted">Refreshing…</span>
            )}
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Telemetry points"
          value={isLoading ? '—' : formatNumber(telemetry.points ?? 0)}
          icon={Activity}
          accent="#FD8549"
          hint={`${telemetry.perMinute ?? 0} / minute · ${data?.range?.resolution ?? '—'} rollup`}
          loading={isLoading}
        />
        <StatCard
          label="Alerts raised"
          value={isLoading ? '—' : (alerts.total ?? 0)}
          icon={BellRing}
          accent="#D9483B"
          hint={`${alerts.resolvedInRange ?? 0} resolved in range`}
          loading={isLoading}
        />
        <StatCard
          label="Resolution rate"
          value={isLoading ? '—' : `${alerts.resolutionRate ?? 0}%`}
          icon={Percent}
          accent="#1F8A5B"
          hint={`Avg ack ${alerts.avgAckMinutes ?? '—'}m · resolve ${alerts.avgResolveMinutes ?? '—'}m`}
          loading={isLoading}
        />
        <StatCard
          label="Rule evaluations"
          value={isLoading ? '—' : formatNumber(rules.executions?.total ?? 0)}
          icon={Zap}
          accent="#FFC123"
          hint={`${rules.top?.length ?? 0} rules with activity`}
          loading={isLoading}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader
            eyebrow="Volume"
            title="Telemetry throughput"
            description={`Sample volume in ${data?.range?.resolution === '1h' ? 'hourly' : 'sub-hourly'} buckets across the window.`}
            action={<Badge tone="flame">{range.toUpperCase()}</Badge>}
          />
          <div className="px-5 pb-5">
            {isLoading ? (
              <Skeleton className="h-[280px] w-full" />
            ) : (telemetry.volume ?? []).length === 0 ? (
              <EmptyState
                icon={BarChart3}
                title="No telemetry in this window"
                description="Start a simulation or backfill data to populate analytics."
                className="py-16"
              />
            ) : (
              <ChartShell height={280}>
                <AreaChart
                  data={telemetry.volume}
                  margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="analyticsFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={chartColors.flame} stopOpacity={0.3} />
                      <stop offset="100%" stopColor={chartColors.flame} stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke={chartColors.grid} vertical={false} />
                  <XAxis
                    dataKey="ts"
                    tickFormatter={(value) =>
                      range === '24h'
                        ? formatTime(value).slice(0, 5)
                        : new Date(value).toLocaleDateString('en-US', {
                            day: 'numeric',
                            month: 'short',
                          })
                    }
                    tickLine={false}
                    axisLine={false}
                    minTickGap={28}
                  />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    width={46}
                    tickFormatter={formatNumber}
                  />
                  <Tooltip content={<ChartTooltip />} />
                  <Area
                    type="monotone"
                    dataKey="count"
                    name="Points"
                    stroke={chartColors.flame}
                    strokeWidth={2.2}
                    fill="url(#analyticsFill)"
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ChartShell>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader
            eyebrow="Devices"
            title="Fleet composition"
            description="Status split for active devices."
          />
          <div className="px-5 pb-5">
            {isLoading ? (
              <Skeleton className="h-52" />
            ) : (
              <div className="space-y-2.5">
                {[
                  ['Online', devices.online, chartColors.green],
                  ['Warning', devices.warning, chartColors.gold],
                  ['Critical', devices.critical, chartColors.red],
                  ['Offline', devices.offline, '#A8A399'],
                  ['Maintenance', devices.maintenance, chartColors.blue],
                ].map(([label, value, color]) => (
                  <div key={label}>
                    <div className="mb-1 flex items-center justify-between text-[11.5px]">
                      <span className="inline-flex items-center gap-1.5 font-medium text-ink/75">
                        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
                        {label}
                      </span>
                      <span className="font-bold text-ink">{value ?? 0}</span>
                    </div>
                    <ProgressBar value={percent(value ?? 0, devices.total || 1)} tone={color} />
                  </div>
                ))}
                <div className="mt-3 rounded-xl bg-ink px-3.5 py-3 text-white">
                  <p className="text-[9.5px] font-bold tracking-[0.16em] text-white/45 uppercase">
                    Total active
                  </p>
                  <p className="mt-0.5 text-xl font-extrabold">{devices.total ?? 0}</p>
                </div>
              </div>
            )}
          </div>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader
            eyebrow="Pressure"
            title="Alert trend"
            description="Alerts raised by severity over time."
            action={
              <div className="flex items-center gap-2 text-[10px] text-muted">
                <span className="inline-flex items-center gap-1">
                  <span
                    className="h-1.5 w-3 rounded-full"
                    style={{ backgroundColor: chartColors.red }}
                  />{' '}
                  Critical
                </span>
                <span className="inline-flex items-center gap-1">
                  <span
                    className="h-1.5 w-3 rounded-full"
                    style={{ backgroundColor: chartColors.gold }}
                  />{' '}
                  Warning
                </span>
                <span className="inline-flex items-center gap-1">
                  <span
                    className="h-1.5 w-3 rounded-full"
                    style={{ backgroundColor: chartColors.sand }}
                  />{' '}
                  Info
                </span>
              </div>
            }
          />
          <div className="px-5 pb-5">
            {isLoading ? (
              <Skeleton className="h-[240px] w-full" />
            ) : (data?.alertTrend ?? []).length === 0 ? (
              <EmptyState
                icon={ShieldCheck}
                title="No alerts raised"
                description="A quiet window. Nothing to chart here."
                className="py-14"
              />
            ) : (
              <StackedAlertTrend data={data.alertTrend} height={240} />
            )}
          </div>
        </Card>

        <Card>
          <CardHeader
            eyebrow="Health"
            title="Rules by outcome"
            description="Executions in the selected window."
          />
          <div className="space-y-2 px-5 pb-5">
            {isLoading ? (
              Array.from({ length: 4 }).map((_, index) => <Skeleton key={index} className="h-9" />)
            ) : executionEntries.length === 0 ? (
              <p className="py-4 text-center text-[11.5px] text-muted">
                No rule executions in this window.
              </p>
            ) : (
              executionEntries.map(([key, value]) => (
                <div
                  key={key}
                  className="flex items-center justify-between rounded-xl border border-line/60 bg-cream/40 px-3 py-2.5"
                >
                  <span className="text-[11.5px] font-medium text-ink/75">{titleCase(key)}</span>
                  <span className="text-[12px] font-extrabold text-ink">{value}</span>
                </div>
              ))
            )}
            <div className="mt-3 rounded-xl border border-line/60 p-3">
              <p className="text-[10px] font-bold tracking-[0.14em] text-muted uppercase">
                Most active rules
              </p>
              <div className="mt-2 space-y-2">
                {(rules.top ?? []).slice(0, 4).map((rule) => (
                  <div
                    key={rule._id ?? rule.name}
                    className="flex items-center justify-between gap-2"
                  >
                    <span className="truncate text-[11px] text-ink/75">{rule.name}</span>
                    <span className="text-[10.5px] font-bold text-muted">{rule.count ?? 0}</span>
                  </div>
                ))}
                {(rules.top ?? []).length === 0 && (
                  <p className="text-[11px] text-muted">No rule activity yet.</p>
                )}
              </div>
            </div>
          </div>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader
            eyebrow="Metrics"
            title="Measurement summary"
            description="Average, minimum and maximum across all metric rollups."
          />
          {isLoading ? (
            <TableSkeleton rows={6} columns={5} />
          ) : metrics.length === 0 ? (
            <EmptyState
              icon={Gauge}
              title="No metric rollups"
              description="Rollups appear once telemetry is ingested."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="table-shell">
                <thead>
                  <tr>
                    <th>Metric</th>
                    <th className="text-right">Average</th>
                    <th className="text-right">Min</th>
                    <th className="text-right">Max</th>
                    <th className="text-right">Samples</th>
                  </tr>
                </thead>
                <tbody>
                  {metrics.map((metric) => (
                    <tr key={metric.key}>
                      <td>
                        <span className="text-[12px] font-semibold text-ink">{metric.label}</span>
                        <span className="ml-1.5 font-mono text-[9.5px] text-muted">
                          {metric.unit}
                        </span>
                      </td>
                      <td className="text-right text-[12px] font-bold text-ink">
                        {formatMetric(metric.average)}
                      </td>
                      <td className="text-right text-[11.5px] text-muted">
                        {formatMetric(metric.min)}
                      </td>
                      <td className="text-right text-[11.5px] text-muted">
                        {formatMetric(metric.max)}
                      </td>
                      <td className="text-right text-[11px] text-muted">
                        {formatNumber(metric.samples)}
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
            eyebrow="Risk"
            title="Alert hotspots"
            description="Devices with the most alerts in range."
            action={<TrendingUp className="h-4 w-4 text-flame" />}
          />
          <div className="space-y-2 px-5 pb-5">
            {topDevices.length === 0 && (
              <p className="py-4 text-center text-[11.5px] text-muted">No alerts to rank.</p>
            )}
            {topDevices.map((device, index) => (
              <Link
                key={device.deviceId}
                to={`/devices/${device.deviceId}`}
                className="flex items-center gap-3 rounded-xl border border-line/60 bg-cream/40 px-3 py-2.5 transition hover:border-flame/40 hover:bg-white"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-ink text-[9.5px] font-extrabold text-white">
                  {index + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[11.5px] font-semibold text-ink">
                    {device.name}
                  </span>
                  <span className="block text-[9.5px] text-muted">
                    {device.occurrences} occurrences
                  </span>
                </span>
                <span className="text-[12px] font-extrabold text-danger">{device.alerts}</span>
              </Link>
            ))}
          </div>
        </Card>
      </div>

      <Card className="overflow-hidden">
        <CardHeader
          eyebrow="Per device"
          title="Device usage"
          description="Telemetry volume and alert load for every active device."
          action={<Badge tone="neutral">{deviceRows.length} devices</Badge>}
        />
        {devicesQuery.isLoading ? (
          <TableSkeleton rows={6} columns={6} />
        ) : deviceRows.length === 0 ? (
          <EmptyState icon={Cpu} title="No active devices" />
        ) : (
          <div className="overflow-x-auto">
            <table className="table-shell">
              <thead>
                <tr>
                  <th>Device</th>
                  <th>Type</th>
                  <th>Zone</th>
                  <th>Status</th>
                  <th className="text-right">Points</th>
                  <th className="text-right">Alerts</th>
                  <th>Health</th>
                  <th className="text-right">Last telemetry</th>
                </tr>
              </thead>
              <tbody>
                {deviceRows.map((device) => (
                  <tr key={device.id}>
                    <td>
                      <Link
                        to={`/devices/${device.deviceId}`}
                        className="text-[12px] font-semibold text-ink hover:text-flame-deep"
                      >
                        {device.name}
                      </Link>
                      <p className="font-mono text-[9px] text-muted">{device.deviceId}</p>
                    </td>
                    <td className="text-[11.5px] text-muted">
                      {deviceTypeMeta[device.type]?.label ?? titleCase(device.type)}
                    </td>
                    <td className="text-[11.5px] text-muted">{device.zone || '—'}</td>
                    <td>
                      <StatusBadge status={device.status} />
                    </td>
                    <td className="text-right text-[12px] font-semibold text-ink">
                      {formatNumber(device.points)}
                    </td>
                    <td className="text-right">
                      <span
                        className={
                          device.alerts > 0
                            ? 'text-[12px] font-bold text-danger'
                            : 'text-[12px] text-muted'
                        }
                      >
                        {device.alerts}
                      </span>
                    </td>
                    <td className="w-28">
                      <div className="flex items-center gap-2">
                        <ProgressBar
                          value={device.healthScore}
                          tone={device.healthScore >= 80 ? chartColors.green : chartColors.gold}
                          className="w-16"
                        />
                        <span className="text-[10.5px] font-bold text-ink">
                          {device.healthScore}
                        </span>
                      </div>
                    </td>
                    <td className="text-right text-[10.5px] text-muted">
                      {device.lastTelemetryAt ? relativeTime(device.lastTelemetryAt) : 'Never'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
