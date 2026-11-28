import { useEffect, useMemo, useState } from 'react';
import { useDispatch } from 'react-redux';
import {
  BellRing,
  Check,
  CheckCheck,
  CircleAlert,
  Clock,
  FilterX,
  Inbox,
  ShieldCheck,
  Siren,
  TriangleAlert,
} from 'lucide-react';
import { Card } from '../../components/ui/Card.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Badge, SeverityBadge, StatusBadge } from '../../components/ui/Badge.jsx';
import { SearchInput, Select, Toggle } from '../../components/ui/Form.jsx';
import {
  EmptyState,
  ErrorState,
  InlineNotice,
  TableSkeleton,
} from '../../components/ui/Feedback.jsx';
import { DataRow, PageHeader, Pagination } from '../../components/ui/DataDisplay.jsx';
import { Modal } from '../../components/ui/Modal.jsx';
import { Textarea } from '../../components/ui/Form.jsx';
import {
  useAcknowledgeAlertMutation,
  useBulkAcknowledgeAlertsMutation,
  useGetAlertSummaryQuery,
  useGetAlertsQuery,
  useGetDeviceOptionsQuery,
  useResolveAlertMutation,
} from '../../store/api/nexusApi.js';
import { pushToast } from '../../store/uiSlice.js';
import { useDebounced } from '../../hooks/useDebounced.js';
import { useAuth } from '../../hooks/useAuth.js';
import { PERMISSIONS } from '../../lib/permissions.js';
import {
  errorMessage,
  formatDateTime,
  relativeTime,
  severityTone,
  smartTime,
  titleCase,
} from '../../lib/utils.js';

export default function AlertsPage() {
  const dispatch = useDispatch();
  const { can } = useAuth();
  const [search, setSearch] = useState('');
  const debounced = useDebounced(search, 350);
  const [status, setStatus] = useState('open');
  const [severity, setSeverity] = useState('');
  const [deviceId, setDeviceId] = useState('');
  const [activeOnly, setActiveOnly] = useState(true);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState([]);
  const [detail, setDetail] = useState(null);
  const [resolveNote, setResolveNote] = useState('');

  const summaryQuery = useGetAlertSummaryQuery(undefined, { pollingInterval: 30_000 });
  const devicesQuery = useGetDeviceOptionsQuery();
  const { data, isLoading, isFetching, isError, error, refetch } = useGetAlertsQuery(
    {
      page,
      limit: 20,
      search: debounced || undefined,
      status: status || undefined,
      severity: severity || undefined,
      deviceId: deviceId || undefined,
      active: activeOnly ? 'true' : undefined,
    },
    { pollingInterval: 30_000 }
  );
  const [acknowledge, { isLoading: acknowledging }] = useAcknowledgeAlertMutation();
  const [resolve, { isLoading: resolving }] = useResolveAlertMutation();
  const [bulkAcknowledge, { isLoading: bulkLoading }] = useBulkAcknowledgeAlertsMutation();

  const alerts = useMemo(() => data?.data ?? [], [data]);
  const summary = summaryQuery.data ?? {};
  const active = summary.active ?? {};
  const devices = useMemo(() => devicesQuery.data?.data ?? [], [devicesQuery.data]);

  useEffect(() => setPage(1), [debounced, status, severity, deviceId, activeOnly]);
  useEffect(() => setSelected([]), [page, status, severity, deviceId, activeOnly]);

  const selectable = useMemo(() => alerts.filter((alert) => alert.status === 'open'), [alerts]);
  const allSelected = selectable.length > 0 && selected.length === selectable.length;

  const toggleAll = () => setSelected(allSelected ? [] : selectable.map((alert) => alert.id));
  const toggleOne = (id) =>
    setSelected((previous) =>
      previous.includes(id) ? previous.filter((entry) => entry !== id) : [...previous, id]
    );

  const refreshDetail = (alert) => {
    setDetail(alert);
    setResolveNote('');
  };

  const onAcknowledge = async (alert) => {
    try {
      await acknowledge(alert.id).unwrap();
      dispatch(pushToast({ title: 'Alert acknowledged', message: alert.title }));
      setDetail((previous) =>
        previous?.id === alert.id ? { ...previous, status: 'acknowledged' } : previous
      );
    } catch (requestError) {
      dispatch(
        pushToast({
          title: 'Unable to acknowledge',
          message: errorMessage(requestError),
          tone: 'danger',
        })
      );
    }
  };

  const onResolve = async () => {
    if (!detail) return;
    try {
      await resolve({ id: detail.id, note: resolveNote }).unwrap();
      dispatch(pushToast({ title: 'Alert resolved', message: detail.title }));
      setDetail(null);
      setResolveNote('');
    } catch (requestError) {
      dispatch(
        pushToast({
          title: 'Unable to resolve',
          message: errorMessage(requestError),
          tone: 'danger',
        })
      );
    }
  };

  const onBulk = async () => {
    try {
      const result = await bulkAcknowledge(selected).unwrap();
      dispatch(
        pushToast({
          title: 'Alerts acknowledged',
          message: `${result.updated} open alerts updated.`,
        })
      );
      setSelected([]);
    } catch (requestError) {
      dispatch(
        pushToast({
          title: 'Bulk action failed',
          message: errorMessage(requestError),
          tone: 'danger',
        })
      );
    }
  };

  const resetFilters = () => {
    setSearch('');
    setStatus('');
    setSeverity('');
    setDeviceId('');
    setActiveOnly(false);
  };

  const filtersActive = Boolean(search || status || severity || deviceId || !activeOnly);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Signal"
        title="Alert centre"
        description="Every rule-triggered signal with deduplication, occurrences and a clear acknowledgement trail."
        actions={
          can(PERMISSIONS.ALERTS_ACT) && selected.length > 0 ? (
            <Button icon={CheckCheck} loading={bulkLoading} onClick={onBulk}>
              Acknowledge {selected.length}
            </Button>
          ) : null
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-danger/20 bg-white p-4 shadow-card">
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-bold tracking-[0.16em] text-danger uppercase">
              Critical
            </p>
            <Siren className="h-4 w-4 text-danger" />
          </div>
          <p className="mt-1.5 text-3xl font-extrabold tracking-tight">{active.critical ?? 0}</p>
          <p className="mt-1 text-[11px] text-muted">Active right now</p>
        </div>
        <div className="rounded-2xl border border-gold/40 bg-white p-4 shadow-card">
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-bold tracking-[0.16em] text-[#8a6400] uppercase">
              Warning
            </p>
            <TriangleAlert className="h-4 w-4 text-[#b8860b]" />
          </div>
          <p className="mt-1.5 text-3xl font-extrabold tracking-tight">{active.warning ?? 0}</p>
          <p className="mt-1 text-[11px] text-muted">Active right now</p>
        </div>
        <div className="rounded-2xl border border-line/70 bg-white p-4 shadow-card">
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-bold tracking-[0.16em] text-muted uppercase">Open</p>
            <Inbox className="h-4 w-4 text-muted" />
          </div>
          <p className="mt-1.5 text-3xl font-extrabold tracking-tight">
            {summary.byStatus?.open ?? 0}
          </p>
          <p className="mt-1 text-[11px] text-muted">
            {summary.byStatus?.acknowledged ?? 0} acknowledged
          </p>
        </div>
        <div className="rounded-2xl border border-ink bg-ink p-4 text-white shadow-card">
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-bold tracking-[0.16em] text-white/40 uppercase">
              Last 24h
            </p>
            <Clock className="h-4 w-4 text-gold" />
          </div>
          <p className="mt-1.5 text-3xl font-extrabold tracking-tight">
            {summary.last24Hours ?? 0}
          </p>
          <p className="mt-1 text-[11px] text-white/45">
            {summary.byStatus?.resolved ?? 0} resolved lifetime
          </p>
        </div>
      </div>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-end gap-2.5 border-b border-line/70 px-4 py-3.5">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search title, device, message…"
            className="min-w-[200px] flex-1"
          />
          <Select
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            containerClassName="w-36"
          >
            <option value="">Any status</option>
            <option value="open">Open</option>
            <option value="acknowledged">Acknowledged</option>
            <option value="resolved">Resolved</option>
          </Select>
          <Select
            value={severity}
            onChange={(event) => setSeverity(event.target.value)}
            containerClassName="w-32"
          >
            <option value="">Any severity</option>
            <option value="critical">Critical</option>
            <option value="warning">Warning</option>
            <option value="info">Info</option>
          </Select>
          <Select
            value={deviceId}
            onChange={(event) => setDeviceId(event.target.value)}
            containerClassName="w-44"
          >
            <option value="">All devices</option>
            {devices.map((device) => (
              <option key={device.deviceId} value={device.deviceId}>
                {device.name}
              </option>
            ))}
          </Select>
          <Toggle
            checked={activeOnly}
            onChange={setActiveOnly}
            label="Active only"
            className="h-10 items-center border-line bg-white px-3 py-2"
          />
          {filtersActive && (
            <Button variant="ghost" size="sm" icon={FilterX} onClick={resetFilters}>
              Reset
            </Button>
          )}
          {isFetching && !isLoading && (
            <span className="ml-auto text-[10.5px] text-muted">Refreshing…</span>
          )}
        </div>

        {isError ? (
          <ErrorState error={error} onRetry={refetch} title="Alerts could not be loaded" />
        ) : isLoading ? (
          <TableSkeleton rows={8} columns={6} />
        ) : alerts.length === 0 ? (
          <EmptyState
            icon={filtersActive ? Inbox : ShieldCheck}
            title={filtersActive ? 'No alerts match these filters' : 'All clear'}
            description={
              filtersActive
                ? 'Try widening the status or severity filters.'
                : 'No alerts have been raised. The rule engine is watching quietly.'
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
            <div className="overflow-x-auto">
              <table className="table-shell">
                <thead>
                  <tr>
                    <th className="w-10">
                      <input
                        type="checkbox"
                        checked={allSelected}
                        onChange={toggleAll}
                        className="h-3.5 w-3.5 accent-[#FD8549]"
                        aria-label="Select all open alerts"
                        disabled={selectable.length === 0}
                      />
                    </th>
                    <th>Alert</th>
                    <th>Device</th>
                    <th>Severity</th>
                    <th>Status</th>
                    <th>Occurrences</th>
                    <th>Triggered</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {alerts.map((alert) => (
                    <tr
                      key={alert.id}
                      className="cursor-pointer"
                      onClick={() => refreshDetail(alert)}
                    >
                      <td onClick={(event) => event.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={selected.includes(alert.id)}
                          onChange={() => toggleOne(alert.id)}
                          disabled={alert.status !== 'open'}
                          className="h-3.5 w-3.5 accent-[#FD8549] disabled:opacity-30"
                          aria-label={`Select ${alert.title}`}
                        />
                      </td>
                      <td>
                        <div className="flex items-start gap-2.5">
                          <span
                            className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                            style={{
                              backgroundColor:
                                severityTone(alert.severity) === 'danger'
                                  ? 'rgba(217,72,59,0.1)'
                                  : 'rgba(255,193,35,0.14)',
                              color:
                                severityTone(alert.severity) === 'danger' ? '#D9483B' : '#8A6400',
                            }}
                          >
                            <BellRing className="h-3.5 w-3.5" />
                          </span>
                          <div className="min-w-0">
                            <p className="max-w-72 truncate text-[12.5px] font-bold text-ink">
                              {alert.title}
                            </p>
                            <p className="mt-0.5 max-w-72 truncate text-[10.5px] text-muted">
                              {alert.message}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td>
                        <p className="text-[11.5px] font-medium text-ink/80">{alert.deviceName}</p>
                        <p className="font-mono text-[9px] text-muted">{alert.deviceId}</p>
                      </td>
                      <td>
                        <SeverityBadge severity={alert.severity} />
                      </td>
                      <td>
                        <StatusBadge status={alert.status} />
                      </td>
                      <td>
                        <span className="inline-flex items-center gap-1 rounded-full bg-mist px-2 py-0.5 text-[10.5px] font-bold text-ink/70">
                          ×{alert.occurrenceCount ?? 1}
                        </span>
                      </td>
                      <td>
                        <p className="text-[11.5px] text-ink/75">{smartTime(alert.triggeredAt)}</p>
                        <p className="text-[9.5px] text-muted">{relativeTime(alert.triggeredAt)}</p>
                      </td>
                      <td onClick={(event) => event.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1">
                          {can(PERMISSIONS.ALERTS_ACT) && alert.status === 'open' && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 px-2 text-[10.5px]"
                              loading={acknowledging}
                              onClick={() => onAcknowledge(alert)}
                            >
                              Acknowledge
                            </Button>
                          )}
                          {can(PERMISSIONS.ALERTS_ACT) && alert.status !== 'resolved' && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 px-2 text-[10.5px]"
                              onClick={() => refreshDetail(alert)}
                            >
                              Resolve
                            </Button>
                          )}
                          {alert.status === 'resolved' && (
                            <Badge tone="neutral" icon={Check}>
                              Closed
                            </Badge>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              meta={data?.meta}
              onPageChange={setPage}
              className="border-t border-line/70"
            />
          </>
        )}
      </Card>

      <Modal
        open={Boolean(detail)}
        onClose={() => {
          setDetail(null);
          setResolveNote('');
        }}
        title={detail?.title ?? 'Alert detail'}
        description={detail ? `${detail.deviceName} · ${detail.ruleName}` : undefined}
        size="lg"
        footer={
          detail ? (
            <>
              <Button variant="outline" onClick={() => setDetail(null)} disabled={resolving}>
                Close
              </Button>
              {can(PERMISSIONS.ALERTS_ACT) && detail.status === 'open' && (
                <Button
                  variant="outline"
                  icon={Check}
                  loading={acknowledging}
                  onClick={() => onAcknowledge(detail)}
                >
                  Acknowledge
                </Button>
              )}
              {can(PERMISSIONS.ALERTS_ACT) && detail.status !== 'resolved' && (
                <Button variant="danger" icon={ShieldCheck} loading={resolving} onClick={onResolve}>
                  Resolve alert
                </Button>
              )}
            </>
          ) : null
        }
      >
        {detail && (
          <div className="space-y-4">
            <InlineNotice
              tone={severityTone(detail.severity) === 'danger' ? 'danger' : 'warning'}
              title={detail.message}
            >
              Triggered by <strong>{detail.ruleName}</strong> on{' '}
              {formatDateTime(detail.triggeredAt)}. The rule has observed this condition{' '}
              <strong>{detail.occurrenceCount ?? 1}</strong> time
              {(detail.occurrenceCount ?? 1) === 1 ? '' : 's'}.
            </InlineNotice>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-line/70 bg-cream/40 p-3.5">
                <p className="text-[10px] font-bold tracking-[0.14em] text-muted uppercase">
                  Lifecycle
                </p>
                <div className="mt-2 divide-y divide-line/50">
                  <DataRow label="Status" value={<StatusBadge status={detail.status} />} />
                  <DataRow label="Triggered" value={formatDateTime(detail.triggeredAt)} />
                  <DataRow label="Last observed" value={formatDateTime(detail.lastObservedAt)} />
                  <DataRow
                    label="Acknowledged"
                    value={detail.acknowledgedAt ? formatDateTime(detail.acknowledgedAt) : '—'}
                  />
                  <DataRow
                    label="Resolved"
                    value={detail.resolvedAt ? formatDateTime(detail.resolvedAt) : '—'}
                  />
                </div>
              </div>
              <div className="rounded-xl border border-line/70 bg-cream/40 p-3.5">
                <p className="text-[10px] font-bold tracking-[0.14em] text-muted uppercase">
                  Context
                </p>
                <div className="mt-2 divide-y divide-line/50">
                  <DataRow label="Device" value={detail.deviceName} />
                  <DataRow
                    label="Device ID"
                    value={<span className="font-mono text-[10.5px]">{detail.deviceId}</span>}
                  />
                  <DataRow label="Rule" value={detail.ruleName} />
                  <DataRow label="Severity" value={titleCase(detail.severity)} />
                  <DataRow label="Occurrences" value={detail.occurrenceCount ?? 1} />
                </div>
                {detail.metrics && Object.keys(detail.metrics).length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {Object.entries(detail.metrics).map(([key, value]) => (
                      <Badge key={key} tone="flame">
                        {key}: {String(value)}
                      </Badge>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {detail.resolutionNote && (
              <div className="rounded-xl border border-success/20 bg-success/5 p-3.5 text-[12px] text-[#15724a]">
                <p className="font-bold">Resolution note</p>
                <p className="mt-0.5">{detail.resolutionNote}</p>
              </div>
            )}

            {can(PERMISSIONS.ALERTS_ACT) && detail.status !== 'resolved' && (
              <Textarea
                label="Resolution note"
                rows={3}
                value={resolveNote}
                onChange={(event) => setResolveNote(event.target.value)}
                placeholder="What was done to clear this alert? (optional)"
                hint="Stored on the alert and included in CSV reports."
              />
            )}

            {detail.status === 'resolved' && (
              <div className="flex items-center gap-2 rounded-xl border border-success/20 bg-success/5 px-3.5 py-3 text-[11.5px] text-success">
                <CircleAlert className="h-4 w-4" /> This alert is closed. Its audit trail remains
                available.
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
