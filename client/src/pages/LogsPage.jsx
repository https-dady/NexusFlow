import { useMemo, useState } from 'react';
import {
  Activity,
  BellRing,
  CheckCircle2,
  CircleSlash,
  Clock3,
  FilterX,
  History,
  ScrollText,
  ShieldCheck,
  SlidersHorizontal,
  TriangleAlert,
  UserCog,
} from 'lucide-react';
import { Card } from '../components/ui/Card.jsx';
import { Button } from '../components/ui/Button.jsx';
import { Badge } from '../components/ui/Badge.jsx';
import { SearchInput, SegmentedControl, Select } from '../components/ui/Form.jsx';
import { EmptyState, ErrorState, TableSkeleton } from '../components/ui/Feedback.jsx';
import { PageHeader, Pagination, Tabs } from '../components/ui/DataDisplay.jsx';
import {
  useGetAuditLogsQuery,
  useGetDeviceActivityLogQuery,
  useGetDeviceOptionsQuery,
  useGetLogSummaryQuery,
  useGetRuleExecutionsQuery,
} from '../store/api/nexusApi.js';
import { useAuth } from '../hooks/useAuth.js';
import { PERMISSIONS } from '../lib/permissions.js';
import { cn, formatDateTime, relativeTime, roleLabels, titleCase } from '../lib/utils.js';

const ranges = [
  { value: '24h', label: '24 hours' },
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
  { value: 'all', label: 'All time' },
];

const auditCategories = [
  'auth',
  'device',
  'rule',
  'alert',
  'simulation',
  'settings',
  'user',
  'report',
  'system',
  'security',
];

const activityActions = [
  { value: 'device_created', label: 'Device created' },
  { value: 'device_updated', label: 'Device updated' },
  { value: 'device_archived', label: 'Device archived' },
  { value: 'device_restored', label: 'Device restored' },
];

const executionTones = { triggered: 'danger', suppressed: 'neutral', error: 'danger' };

function rangeParams(range) {
  if (range === 'all') return {};
  const hours = range === '24h' ? 24 : range === '7d' ? 24 * 7 : 24 * 30;
  return {
    from: new Date(Date.now() - hours * 3_600_000).toISOString(),
    to: new Date().toISOString(),
  };
}

function SummaryTile({ label, value, hint, icon: Icon, tone = 'bg-white', accent = 'text-flame' }) {
  return (
    <div className={cn('rounded-2xl border border-line/70 p-4 shadow-card', tone)}>
      <div className="flex items-center justify-between">
        <p className="text-[10px] font-bold tracking-[0.16em] text-muted uppercase">{label}</p>
        <Icon className={cn('h-4 w-4', accent)} aria-hidden />
      </div>
      <p className="mt-1.5 text-2xl font-extrabold tracking-tight text-ink">{value}</p>
      <p className="mt-1 text-[10.5px] text-muted">{hint}</p>
    </div>
  );
}

export default function LogsPage() {
  const { can } = useAuth();
  const canAudit = can(PERMISSIONS.LOGS_AUDIT);
  const [tab, setTab] = useState('executions');
  const [range, setRange] = useState('24h');
  const [page, setPage] = useState(1);

  const [auditSearch, setAuditSearch] = useState('');
  const [auditCategory, setAuditCategory] = useState('');
  const [executionStatus, setExecutionStatus] = useState('');
  const [executionDevice, setExecutionDevice] = useState('');
  const [activityDevice, setActivityDevice] = useState('');
  const [activityAction, setActivityAction] = useState('');

  const summaryQuery = useGetLogSummaryQuery(undefined, { pollingInterval: 30_000 });
  const devicesQuery = useGetDeviceOptionsQuery();
  const rangeFilter = useMemo(() => rangeParams(range), [range]);

  const auditQuery = useGetAuditLogsQuery(
    {
      page,
      limit: 30,
      search: auditSearch || undefined,
      category: auditCategory || undefined,
      ...rangeFilter,
    },
    { skip: !canAudit || tab !== 'audit' }
  );
  const executionQuery = useGetRuleExecutionsQuery(
    {
      page,
      limit: 30,
      status: executionStatus || undefined,
      deviceId: executionDevice || undefined,
      ...rangeFilter,
    },
    { skip: tab !== 'executions' }
  );
  const activityQuery = useGetDeviceActivityLogQuery(
    {
      page,
      limit: 30,
      deviceId: activityDevice || undefined,
      action: activityAction || undefined,
      ...rangeFilter,
    },
    { skip: tab !== 'activity' }
  );

  const activeQuery =
    tab === 'audit' ? auditQuery : tab === 'executions' ? executionQuery : activityQuery;
  const rows = activeQuery.data?.data ?? [];
  const meta = activeQuery.data?.meta;
  const summary = summaryQuery.data ?? {};
  const devices = devicesQuery.data?.data ?? [];
  const executionSummary = executionQuery.data?.summary ?? {};

  const tabs = [
    { value: 'executions', label: 'Rule executions', icon: SlidersHorizontal },
    { value: 'activity', label: 'Device activity', icon: History },
    ...(canAudit ? [{ value: 'audit', label: 'Audit trail', icon: ScrollText }] : []),
  ];

  const changeTab = (value) => {
    setTab(value);
    setPage(1);
  };

  const changeRange = (value) => {
    setRange(value);
    setPage(1);
  };

  const resetFilters = () => {
    setAuditSearch('');
    setAuditCategory('');
    setExecutionStatus('');
    setExecutionDevice('');
    setActivityDevice('');
    setActivityAction('');
    setPage(1);
  };

  const filtersActive =
    auditSearch ||
    auditCategory ||
    executionStatus ||
    executionDevice ||
    activityDevice ||
    activityAction;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Observability"
        title="Logs & activity"
        description="A complete operational trail: rule evaluations, device lifecycle events and the security audit log."
        actions={<SegmentedControl options={ranges} value={range} onChange={changeRange} />}
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryTile
          label="Rule evaluations · 24h"
          value={summary.executions24h ?? 0}
          hint={`${summary.enabledRules ?? 0} rules currently enabled`}
          icon={SlidersHorizontal}
          accent="text-flame"
        />
        <SummaryTile
          label="Device activity · 24h"
          value={summary.activity24h ?? 0}
          hint="Configuration and lifecycle events"
          icon={Activity}
          accent="text-[#1F8A5B]"
        />
        <SummaryTile
          label="Audit events · 24h"
          value={summary.audit24h ?? 0}
          hint={canAudit ? 'Authentication, users and settings' : 'Visible to administrators only'}
          icon={ShieldCheck}
          accent="text-gold"
        />
        <SummaryTile
          label="Open alerts"
          value={summary.openAlerts ?? 0}
          hint="Active signals across the fleet"
          icon={BellRing}
          accent="text-danger"
        />
      </div>

      <Card className="overflow-hidden">
        <Tabs tabs={tabs} value={tab} onChange={changeTab} className="px-2" />

        <div className="flex flex-wrap items-end gap-2.5 border-b border-line/70 px-4 py-3.5">
          {tab === 'audit' && (
            <>
              <SearchInput
                value={auditSearch}
                onChange={setAuditSearch}
                placeholder="Search description, actor, target…"
                className="min-w-[210px] flex-1"
              />
              <Select
                value={auditCategory}
                onChange={(event) => setAuditCategory(event.target.value)}
                containerClassName="w-40"
              >
                <option value="">All categories</option>
                {auditCategories.map((category) => (
                  <option key={category} value={category}>
                    {titleCase(category)}
                  </option>
                ))}
              </Select>
            </>
          )}

          {tab === 'executions' && (
            <>
              <Select
                value={executionStatus}
                onChange={(event) => setExecutionStatus(event.target.value)}
                containerClassName="w-40"
              >
                <option value="">Any outcome</option>
                <option value="triggered">Triggered</option>
                <option value="suppressed">Suppressed</option>
                <option value="error">Error</option>
              </Select>
              <Select
                value={executionDevice}
                onChange={(event) => setExecutionDevice(event.target.value)}
                containerClassName="w-52"
              >
                <option value="">All devices</option>
                {devices.map((device) => (
                  <option key={device.deviceId} value={device.deviceId}>
                    {device.name}
                  </option>
                ))}
              </Select>
              <div className="ml-auto flex flex-wrap items-center gap-1.5">
                <Badge tone="danger">{executionSummary.triggered ?? 0} triggered</Badge>
                <Badge tone="neutral">{executionSummary.suppressed ?? 0} suppressed</Badge>
                <Badge tone="gold">{executionSummary.error ?? 0} errors</Badge>
              </div>
            </>
          )}

          {tab === 'activity' && (
            <>
              <Select
                value={activityDevice}
                onChange={(event) => setActivityDevice(event.target.value)}
                containerClassName="w-52"
              >
                <option value="">All devices</option>
                {devices.map((device) => (
                  <option key={device.deviceId} value={device.deviceId}>
                    {device.name}
                  </option>
                ))}
              </Select>
              <Select
                value={activityAction}
                onChange={(event) => setActivityAction(event.target.value)}
                containerClassName="w-44"
              >
                <option value="">All actions</option>
                {activityActions.map((action) => (
                  <option key={action.value} value={action.value}>
                    {action.label}
                  </option>
                ))}
              </Select>
            </>
          )}

          {filtersActive && (
            <Button variant="ghost" size="sm" icon={FilterX} onClick={resetFilters}>
              Reset
            </Button>
          )}
          {activeQuery.isFetching && !activeQuery.isLoading && (
            <span className="ml-auto text-[10.5px] font-medium text-muted">Refreshing…</span>
          )}
        </div>

        {activeQuery.isError ? (
          <ErrorState
            error={activeQuery.error}
            onRetry={activeQuery.refetch}
            title="This log could not be loaded"
          />
        ) : activeQuery.isLoading ? (
          <TableSkeleton rows={9} columns={5} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={tab === 'audit' ? ScrollText : tab === 'executions' ? SlidersHorizontal : History}
            title="No entries in this window"
            description={
              filtersActive
                ? 'Try widening the range or clearing the filters.'
                : 'Nothing has been recorded for this log in the selected time range.'
            }
            action={
              filtersActive ? (
                <Button variant="outline" size="sm" icon={FilterX} onClick={resetFilters}>
                  Clear filters
                </Button>
              ) : null
            }
          />
        ) : (
          <>
            {tab === 'audit' && (
              <div className="overflow-x-auto">
                <table className="table-shell">
                  <thead>
                    <tr>
                      <th>Actor</th>
                      <th>Action</th>
                      <th>Description</th>
                      <th>Target</th>
                      <th>Category</th>
                      <th>IP</th>
                      <th className="text-right">When</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((entry) => (
                      <tr key={entry.id}>
                        <td>
                          <div className="flex items-center gap-2">
                            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-ink text-[9px] font-extrabold text-white">
                              <UserCog className="h-3 w-3" />
                            </span>
                            <div className="min-w-0">
                              <p className="max-w-44 truncate text-[11.5px] font-semibold text-ink">
                                {entry.actorEmail || 'system'}
                              </p>
                              <p className="text-[9.5px] text-muted">
                                {roleLabels[entry.actorRole] ??
                                  titleCase(entry.actorRole ?? 'system')}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td>
                          <span className="font-mono text-[10.5px] text-ink/70">
                            {entry.action}
                          </span>
                        </td>
                        <td>
                          <p className="max-w-80 text-[11.5px] leading-relaxed text-ink/80">
                            {entry.description}
                          </p>
                        </td>
                        <td>
                          <p className="text-[10.5px] text-muted">
                            {entry.targetType || '—'}
                            {entry.targetId ? (
                              <span className="ml-1 font-mono text-[9.5px] opacity-70">
                                {entry.targetId}
                              </span>
                            ) : null}
                          </p>
                        </td>
                        <td>
                          <Badge tone={entry.category === 'security' ? 'danger' : 'neutral'}>
                            {titleCase(entry.category ?? 'unknown')}
                          </Badge>
                        </td>
                        <td>
                          <span className="font-mono text-[10px] text-muted">
                            {entry.ip || '—'}
                          </span>
                        </td>
                        <td className="text-right">
                          <p className="text-[11px] text-ink/75">
                            {formatDateTime(entry.createdAt)}
                          </p>
                          <p className="text-[9.5px] text-muted">{relativeTime(entry.createdAt)}</p>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {tab === 'executions' && (
              <div className="overflow-x-auto">
                <table className="table-shell">
                  <thead>
                    <tr>
                      <th>Rule</th>
                      <th>Device</th>
                      <th>Outcome</th>
                      <th>Metrics</th>
                      <th>Message</th>
                      <th className="text-right">Duration</th>
                      <th className="text-right">When</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((entry) => (
                      <tr key={entry.id}>
                        <td>
                          <p className="max-w-56 truncate text-[12px] font-semibold text-ink">
                            {entry.ruleName}
                          </p>
                          <p className="text-[9.5px] text-muted">
                            {titleCase(entry.severity ?? 'warning')}
                          </p>
                        </td>
                        <td>
                          <span className="font-mono text-[10.5px] text-ink/70">
                            {entry.deviceKey}
                          </span>
                        </td>
                        <td>
                          <Badge tone={executionTones[entry.status] ?? 'neutral'} dot>
                            {titleCase(entry.status)}
                          </Badge>
                        </td>
                        <td>
                          <div className="flex max-w-56 flex-wrap gap-1">
                            {Object.entries(entry.metrics ?? {})
                              .slice(0, 4)
                              .map(([key, value]) => (
                                <span
                                  key={key}
                                  className="rounded-md bg-mist px-1.5 py-0.5 font-mono text-[9.5px] text-ink/70"
                                >
                                  {key}={String(value)}
                                </span>
                              ))}
                            {Object.keys(entry.metrics ?? {}).length === 0 && (
                              <span className="text-[10.5px] text-muted">—</span>
                            )}
                          </div>
                        </td>
                        <td>
                          <p className="max-w-64 text-[11px] leading-relaxed text-muted">
                            {entry.error || entry.message || '—'}
                          </p>
                        </td>
                        <td className="text-right text-[10.5px] text-muted">
                          {entry.durationMs ? `${entry.durationMs} ms` : '—'}
                        </td>
                        <td className="text-right">
                          <p className="text-[11px] text-ink/75">
                            {formatDateTime(entry.createdAt)}
                          </p>
                          <p className="text-[9.5px] text-muted">{relativeTime(entry.createdAt)}</p>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {tab === 'activity' && (
              <div className="divide-y divide-line/50">
                {rows.map((entry) => (
                  <div key={entry.id} className="flex items-start gap-3 px-5 py-3.5">
                    <span
                      className={cn(
                        'mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                        entry.action?.includes('archiv')
                          ? 'bg-danger/10 text-danger'
                          : entry.action?.includes('restor')
                            ? 'bg-success/10 text-success'
                            : 'bg-flame/10 text-flame-deep'
                      )}
                    >
                      {entry.action?.includes('archiv') ? (
                        <CircleSlash className="h-3.5 w-3.5" />
                      ) : entry.action?.includes('restor') ? (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      ) : entry.action?.includes('created') ? (
                        <Activity className="h-3.5 w-3.5" />
                      ) : (
                        <Clock3 className="h-3.5 w-3.5" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[12px] font-semibold text-ink">{entry.description}</p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-muted">
                        <span className="font-mono">{entry.deviceKey}</span>
                        <span aria-hidden>·</span>
                        <span>{titleCase(entry.action)}</span>
                        <span aria-hidden>·</span>
                        <span>{entry.actorName || 'System'}</span>
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-[10.5px] text-ink/70">{formatDateTime(entry.createdAt)}</p>
                      <p className="text-[9.5px] text-muted">{relativeTime(entry.createdAt)}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <Pagination meta={meta} onPageChange={setPage} className="border-t border-line/70" />
          </>
        )}
      </Card>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-line/70 bg-white p-4 shadow-card">
          <div className="flex items-center gap-2 text-[11px] font-bold text-ink">
            <StatusDot tone="#1F8A5B" /> Append-only audit trail
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-muted">
            Audit entries are never edited or deleted. They expire on the retention schedule defined
            for your deployment.
          </p>
        </div>
        <div className="rounded-2xl border border-line/70 bg-white p-4 shadow-card">
          <div className="flex items-center gap-2 text-[11px] font-bold text-ink">
            <TriangleAlert className="h-3.5 w-3.5 text-gold" /> Suppressed executions
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-muted">
            Cooldown windows and deduplication are recorded as suppressed — proof that the rule
            engine is guarding against alert storms.
          </p>
        </div>
        <div className="rounded-2xl border border-line/70 bg-white p-4 shadow-card">
          <div className="flex items-center gap-2 text-[11px] font-bold text-ink">
            <ScrollText className="h-3.5 w-3.5 text-flame" /> Export to CSV
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-muted">
            Need a snapshot? The reports workspace exports audit, execution and activity logs as CSV
            with an export audit entry.
          </p>
        </div>
      </div>
    </div>
  );
}

function StatusDot({ tone }) {
  return <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: tone }} />;
}
