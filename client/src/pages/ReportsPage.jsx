import { useEffect, useMemo, useState } from 'react';
import { useDispatch } from 'react-redux';
import {
  BellRing,
  Check,
  Cpu,
  Download,
  FileSpreadsheet,
  FileText,
  History,
  LoaderCircle,
  LockKeyhole,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Table2,
  Waves,
  Zap,
} from 'lucide-react';
import { Card, CardHeader } from '../components/ui/Card.jsx';
import { Button } from '../components/ui/Button.jsx';
import { Badge } from '../components/ui/Badge.jsx';
import { Input, SearchInput, Select } from '../components/ui/Form.jsx';
import { EmptyState, ErrorState, InlineNotice, Skeleton } from '../components/ui/Feedback.jsx';
import { PageHeader } from '../components/ui/DataDisplay.jsx';
import {
  useGetDeviceOptionsQuery,
  useGetReportCatalogQuery,
  usePreviewReportQuery,
} from '../store/api/nexusApi.js';
import { downloadReport } from '../lib/api.js';
import {
  downloadBlob,
  errorMessage,
  formatNumber,
  localeDateInput,
  titleCase,
} from '../lib/utils.js';
import { pushToast } from '../store/uiSlice.js';
import { useAuth } from '../hooks/useAuth.js';
import { PERMISSIONS } from '../lib/permissions.js';

const reportIcons = {
  telemetry: Waves,
  alerts: BellRing,
  devices: Cpu,
  rules: SlidersHorizontal,
  executions: Zap,
  activity: History,
  audit: ShieldCheck,
};

const reportAccents = {
  telemetry: '#FD8549',
  alerts: '#D9483B',
  devices: '#4F6B8C',
  rules: '#FFC123',
  executions: '#DDBD72',
  activity: '#1F8A5B',
  audit: '#171717',
};

const statusOptions = {
  alerts: ['open', 'acknowledged', 'resolved'],
  executions: ['triggered', 'suppressed', 'error'],
};

const activityActions = [
  { value: 'device_created', label: 'Device created' },
  { value: 'device_updated', label: 'Device updated' },
  { value: 'device_archived', label: 'Device archived' },
  { value: 'device_restored', label: 'Device restored' },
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

const defaultRange = () => {
  const now = new Date();
  return {
    from: localeDateInput(new Date(now.getTime() - 24 * 3_600_000)),
    to: localeDateInput(now),
  };
};

function formatCell(value) {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) return value.join(', ');
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

export default function ReportsPage() {
  const dispatch = useDispatch();
  const { can } = useAuth();
  const canAudit = can(PERMISSIONS.LOGS_AUDIT);

  const catalogQuery = useGetReportCatalogQuery();
  const devicesQuery = useGetDeviceOptionsQuery();

  const [selectedType, setSelectedType] = useState('');
  const [range, setRange] = useState(defaultRange);
  const [resolution, setResolution] = useState('auto');
  const [deviceIds, setDeviceIds] = useState([]);
  const [status, setStatus] = useState('');
  const [severity, setSeverity] = useState('');
  const [category, setCategory] = useState('');
  const [search, setSearch] = useState('');
  const [applied, setApplied] = useState({});
  const [downloading, setDownloading] = useState(false);

  const catalog = catalogQuery.data?.data ?? [];
  const devices = devicesQuery.data?.data ?? [];
  const selectedReport = catalog.find((report) => report.type === selectedType);
  const hasRange = ['telemetry', 'alerts', 'executions', 'activity', 'audit'].includes(
    selectedType
  );
  const dirty = useMemo(() => {
    const next = JSON.stringify(buildParams());
    return next !== JSON.stringify(applied);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range, resolution, deviceIds, status, severity, category, search, selectedType, applied]);

  const previewQuery = usePreviewReportQuery(
    { type: selectedType, ...applied },
    { skip: !selectedType }
  );

  useEffect(() => {
    if (selectedType || catalog.length === 0) return;
    selectReport(catalog[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalog, selectedType]);

  function buildParams() {
    const params = {};
    if (hasRange && range.from && range.to) {
      params.from = new Date(range.from).toISOString();
      params.to = new Date(range.to).toISOString();
    }
    if (selectedType === 'telemetry') {
      if (deviceIds.length) params.deviceIds = deviceIds.join(',');
      if (resolution) params.resolution = resolution;
    }
    if (selectedType === 'alerts') {
      if (status) params.status = status;
      if (severity) params.severity = severity;
    }
    if (selectedType === 'executions' && status) params.status = status;
    if (selectedType === 'activity' && category) params.category = category;
    if (selectedType === 'audit') {
      if (category) params.category = category;
      if (search) params.search = search;
    }
    return params;
  }

  function selectReport(report) {
    if (report.type === 'audit' && !canAudit) {
      dispatch(
        pushToast({
          title: 'Administrator only',
          message: 'Audit exports require administrator access.',
          tone: 'warning',
        })
      );
      return;
    }
    setSelectedType(report.type);
    setResolution('auto');
    setDeviceIds([]);
    setStatus(report.type === 'alerts' ? 'open' : '');
    setSeverity('');
    setCategory('');
    setSearch('');
    const nextRange = defaultRange();
    setRange(nextRange);
    setApplied(
      report.type === 'alerts'
        ? {
            status: 'open',
            from: new Date(nextRange.from).toISOString(),
            to: new Date(nextRange.to).toISOString(),
          }
        : hasRangeFor(report.type)
          ? {
              from: new Date(nextRange.from).toISOString(),
              to: new Date(nextRange.to).toISOString(),
            }
          : {}
    );
  }

  function hasRangeFor(type) {
    return ['telemetry', 'alerts', 'executions', 'activity', 'audit'].includes(type);
  }

  const apply = () => {
    setApplied(buildParams());
  };

  const setPreset = (hours) => {
    const now = new Date();
    setRange({
      from: localeDateInput(new Date(now.getTime() - hours * 3_600_000)),
      to: localeDateInput(now),
    });
  };

  const toggleDevice = (deviceId) => {
    setDeviceIds((previous) =>
      previous.includes(deviceId)
        ? previous.filter((entry) => entry !== deviceId)
        : [...previous, deviceId]
    );
  };

  const download = async () => {
    if (!selectedType) return;
    setDownloading(true);
    try {
      const result = await downloadReport(selectedType, buildParams());
      downloadBlob(result.blob, result.filename);
      dispatch(
        pushToast({
          title: 'Report exported',
          message: `${formatNumber(result.rows)} rows · ${result.filename}${
            result.truncated ? ' (truncated)' : ''
          }`,
          tone: result.truncated ? 'warning' : 'success',
        })
      );
    } catch (requestError) {
      dispatch(
        pushToast({
          title: 'Export failed',
          message: errorMessage(requestError, 'The report could not be generated.'),
          tone: 'danger',
        })
      );
    } finally {
      setDownloading(false);
    }
  };

  const preview = previewQuery.data;
  const previewRows = preview?.preview ?? [];
  const filtersDirty = dirty && previewQuery.data;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Evidence"
        title="Reports & exports"
        description="Generate CSV snapshots of telemetry, alerts, rules, devices and the audit trail. Every export is itself audited."
        actions={
          <Button
            icon={Download}
            loading={downloading}
            disabled={!selectedType || Boolean(previewQuery.isError)}
            onClick={download}
          >
            Export CSV
          </Button>
        }
      />

      <div className="grid gap-4 xl:grid-cols-12">
        <Card className="xl:col-span-4">
          <CardHeader
            eyebrow="Catalogue"
            title="Choose a report"
            description="Each report has its own filters and export limits."
          />
          <div className="space-y-2 px-4 pb-4">
            {catalogQuery.isLoading &&
              Array.from({ length: 6 }).map((_, index) => (
                <Skeleton key={index} className="h-16" />
              ))}
            {catalogQuery.isError && (
              <ErrorState
                error={catalogQuery.error}
                onRetry={catalogQuery.refetch}
                title="Catalogue unavailable"
              />
            )}
            {catalog.map((report) => {
              const Icon = reportIcons[report.type] ?? FileText;
              const locked = report.type === 'audit' && !canAudit;
              const active = selectedType === report.type;
              return (
                <button
                  key={report.type}
                  type="button"
                  onClick={() => selectReport(report)}
                  className={`flex w-full cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-3 text-left transition ${
                    active
                      ? 'border-ink bg-ink text-white shadow-card'
                      : 'border-line/70 bg-white hover:border-ink/25 hover:bg-cream/40'
                  } ${locked ? 'opacity-55' : ''}`}
                >
                  <span
                    className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                    style={{
                      backgroundColor: active
                        ? 'rgba(255,255,255,0.1)'
                        : `${reportAccents[report.type]}18`,
                      color: active ? '#FD8549' : reportAccents[report.type],
                    }}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span
                        className={`text-[12.5px] font-bold ${active ? 'text-white' : 'text-ink'}`}
                      >
                        {report.label}
                      </span>
                      {locked && <LockKeyhole className="h-3 w-3 text-muted" />}
                      {active && <Check className="ml-auto h-3.5 w-3.5 text-flame" />}
                    </span>
                    <span
                      className={`mt-0.5 block text-[10.5px] leading-relaxed ${
                        active ? 'text-white/55' : 'text-muted'
                      }`}
                    >
                      {report.description}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
          <div className="border-t border-line/70 px-5 py-3.5 text-[10.5px] leading-relaxed text-muted">
            CSV files are UTF-8 encoded with a BOM so Excel opens accented characters correctly.
          </div>
        </Card>

        <div className="space-y-4 xl:col-span-8">
          <Card>
            <CardHeader
              eyebrow="Builder"
              title={selectedReport ? selectedReport.label : 'Configure the export'}
              description={
                selectedReport
                  ? selectedReport.description
                  : 'Pick a report from the catalogue to configure its filters.'
              }
              action={
                selectedType ? (
                  <Badge tone={filtersDirty ? 'gold' : 'neutral'} dot>
                    {filtersDirty ? 'Filters changed' : 'Preview current'}
                  </Badge>
                ) : null
              }
            />

            {!selectedType ? (
              <EmptyState
                icon={Table2}
                title="Select a report"
                description="The builder will show the filters that apply to the selected report."
                className="py-10"
              />
            ) : (
              <div className="px-5 pb-5">
                {hasRange && (
                  <div className="mb-4">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[11px] font-semibold tracking-[0.12em] text-muted uppercase">
                        Date range
                      </p>
                      <div className="flex gap-1.5">
                        <Button size="sm" variant="outline" onClick={() => setPreset(24)}>
                          24h
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => setPreset(24 * 7)}>
                          7d
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => setPreset(24 * 30)}>
                          30d
                        </Button>
                      </div>
                    </div>
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <Input
                        label="From"
                        type="datetime-local"
                        value={range.from}
                        onChange={(event) =>
                          setRange((previous) => ({ ...previous, from: event.target.value }))
                        }
                      />
                      <Input
                        label="To"
                        type="datetime-local"
                        value={range.to}
                        onChange={(event) =>
                          setRange((previous) => ({ ...previous, to: event.target.value }))
                        }
                      />
                    </div>
                  </div>
                )}

                {selectedType === 'telemetry' && (
                  <div className="mb-4 space-y-3">
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <Select
                        label="Resolution"
                        value={resolution}
                        onChange={(event) => setResolution(event.target.value)}
                        hint="Raw is the highest fidelity and is capped by the export limit."
                      >
                        <option value="auto">Automatic</option>
                        <option value="raw">Raw readings</option>
                        <option value="1m">1-minute rollups</option>
                        <option value="1h">1-hour rollups</option>
                      </Select>
                      <div className="flex items-end">
                        <div className="w-full rounded-xl border border-line/70 bg-cream/50 px-3.5 py-2.5">
                          <p className="text-[10px] font-bold tracking-[0.12em] text-muted uppercase">
                            Devices
                          </p>
                          <p className="mt-0.5 text-[13px] font-bold text-ink">
                            {deviceIds.length === 0
                              ? 'All active devices'
                              : `${deviceIds.length} selected`}
                          </p>
                        </div>
                      </div>
                    </div>
                    <div>
                      <div className="mb-1.5 flex items-center justify-between">
                        <p className="text-[11px] font-semibold tracking-[0.12em] text-muted uppercase">
                          Limit to devices
                        </p>
                        {deviceIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setDeviceIds([])}
                            className="cursor-pointer text-[10.5px] font-semibold text-flame-deep hover:underline"
                          >
                            Clear selection
                          </button>
                        )}
                      </div>
                      <div className="grid max-h-44 gap-1 overflow-y-auto rounded-xl border border-line/70 bg-cloud/40 p-2 sm:grid-cols-2">
                        {devices.map((device) => (
                          <label
                            key={device.deviceId}
                            className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-[11.5px] transition ${
                              deviceIds.includes(device.deviceId)
                                ? 'border-flame/40 bg-flame/[0.07] text-ink'
                                : 'border-transparent text-ink/70 hover:bg-white'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={deviceIds.includes(device.deviceId)}
                              onChange={() => toggleDevice(device.deviceId)}
                              className="h-3.5 w-3.5 accent-[#FD8549]"
                            />
                            <span className="min-w-0 flex-1 truncate font-medium">
                              {device.name}
                            </span>
                            <span className="font-mono text-[9px] text-muted">
                              {device.deviceId}
                            </span>
                          </label>
                        ))}
                        {devices.length === 0 && (
                          <p className="col-span-full px-2 py-3 text-[11.5px] text-muted">
                            No active devices available.
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {selectedType === 'alerts' && (
                  <div className="mb-4 grid gap-2.5 sm:grid-cols-2">
                    <Select
                      label="Status"
                      value={status}
                      onChange={(event) => setStatus(event.target.value)}
                    >
                      <option value="">Any status</option>
                      {statusOptions.alerts.map((option) => (
                        <option key={option} value={option}>
                          {titleCase(option)}
                        </option>
                      ))}
                    </Select>
                    <Select
                      label="Severity"
                      value={severity}
                      onChange={(event) => setSeverity(event.target.value)}
                    >
                      <option value="">Any severity</option>
                      <option value="critical">Critical</option>
                      <option value="warning">Warning</option>
                      <option value="info">Info</option>
                    </Select>
                  </div>
                )}

                {selectedType === 'executions' && (
                  <div className="mb-4">
                    <Select
                      label="Outcome"
                      value={status}
                      onChange={(event) => setStatus(event.target.value)}
                      containerClassName="sm:w-64"
                    >
                      <option value="">All outcomes</option>
                      {statusOptions.executions.map((option) => (
                        <option key={option} value={option}>
                          {titleCase(option)}
                        </option>
                      ))}
                    </Select>
                  </div>
                )}

                {selectedType === 'activity' && (
                  <div className="mb-4">
                    <Select
                      label="Activity type"
                      value={category}
                      onChange={(event) => setCategory(event.target.value)}
                      containerClassName="sm:w-64"
                    >
                      <option value="">All activity</option>
                      {activityActions.map((action) => (
                        <option key={action.value} value={action.value}>
                          {action.label}
                        </option>
                      ))}
                    </Select>
                  </div>
                )}

                {selectedType === 'audit' && (
                  <div className="mb-4 grid gap-2.5 sm:grid-cols-2">
                    <SearchInput
                      value={search}
                      onChange={setSearch}
                      placeholder="Search audit descriptions…"
                    />
                    <Select value={category} onChange={(event) => setCategory(event.target.value)}>
                      <option value="">All categories</option>
                      {auditCategories.map((entry) => (
                        <option key={entry} value={entry}>
                          {titleCase(entry)}
                        </option>
                      ))}
                    </Select>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <Button icon={RefreshCw} loading={previewQuery.isFetching} onClick={apply}>
                    Apply & preview
                  </Button>
                  <Button
                    variant="outline"
                    icon={Download}
                    loading={downloading}
                    onClick={download}
                    disabled={Boolean(previewQuery.isError)}
                  >
                    Export CSV
                  </Button>
                  {filtersDirty && (
                    <span className="text-[10.5px] text-muted">
                      Preview reflects the last applied filters.
                    </span>
                  )}
                </div>

                {selectedType === 'audit' && (
                  <InlineNotice tone="warning" title="Sensitive export" className="mt-4">
                    Audit exports include actor emails and IP addresses. Only administrators can
                    generate them, and the export itself is recorded in the audit trail.
                  </InlineNotice>
                )}
              </div>
            )}
          </Card>

          <Card className="overflow-hidden">
            <CardHeader
              eyebrow="Preview"
              title="First rows"
              description="A sample of the CSV. The export uses the same filters and preserves the full column set."
              action={
                preview ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone="neutral">{formatNumber(preview.totalRows)} rows</Badge>
                    {preview.meta?.truncated && <Badge tone="gold">Truncated</Badge>}
                    {preview.meta?.resolution && (
                      <Badge tone="flame">{preview.meta.resolution}</Badge>
                    )}
                  </div>
                ) : null
              }
            />

            {!selectedType || previewQuery.isLoading ? (
              <div className="space-y-2 px-5 pb-5">
                <Skeleton className="h-8 w-full" />
                {Array.from({ length: 6 }).map((_, index) => (
                  <Skeleton key={index} className="h-6 w-full" />
                ))}
              </div>
            ) : previewQuery.isError ? (
              <ErrorState
                error={previewQuery.error}
                onRetry={previewQuery.refetch}
                title="Preview could not be generated"
              />
            ) : previewRows.length === 0 ? (
              <EmptyState
                icon={FileSpreadsheet}
                title="No rows match these filters"
                description="Widen the date range or relax the filters, then apply the preview again."
              />
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="table-shell">
                    <thead>
                      <tr>
                        {(preview?.headers ?? []).map((header) => (
                          <th key={header} className="whitespace-nowrap">
                            {titleCase(header)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {previewRows.map((row, rowIndex) => (
                        <tr key={rowIndex}>
                          {(preview?.headers ?? []).map((header) => (
                            <td
                              key={header}
                              className="max-w-56 truncate text-[11px] text-ink/75"
                              title={formatCell(row[header])}
                            >
                              {formatCell(row[header])}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex items-center gap-2 border-t border-line/60 bg-cloud/40 px-5 py-3 text-[10.5px] text-muted">
                  <FileText className="h-3.5 w-3.5" />
                  {preview?.filename}
                  {preview?.meta?.count !== undefined && (
                    <span>· {formatNumber(preview.meta.count)} exported rows</span>
                  )}
                </div>
              </>
            )}
          </Card>
        </div>
      </div>

      {previewQuery.isFetching && !previewQuery.isLoading && (
        <div className="fixed bottom-5 left-1/2 z-30 inline-flex -translate-x-1/2 items-center gap-2 rounded-full border border-line bg-white px-3.5 py-2 text-[11px] font-semibold text-ink shadow-float">
          <LoaderCircle className="h-3.5 w-3.5 animate-spin text-flame" /> Building preview…
        </div>
      )}
    </div>
  );
}
