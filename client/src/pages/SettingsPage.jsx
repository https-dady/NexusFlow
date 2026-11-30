import { useEffect, useMemo, useState } from 'react';
import { useDispatch } from 'react-redux';
import {
  Activity,
  BellRing,
  Clock3,
  Cpu,
  Database,
  FileLock2,
  Gauge,
  KeyRound,
  LockKeyhole,
  Mail,
  Radio,
  RotateCcw,
  Save,
  ServerCog,
  Timer,
  Waves,
  Zap,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { Card, CardHeader } from '../components/ui/Card.jsx';
import { Button } from '../components/ui/Button.jsx';
import { Badge } from '../components/ui/Badge.jsx';
import { Input, Select, Toggle } from '../components/ui/Form.jsx';
import { ErrorState, InlineNotice, Skeleton } from '../components/ui/Feedback.jsx';
import { DataRow, PageHeader } from '../components/ui/DataDisplay.jsx';
import {
  useGetSettingsQuery,
  useGetSettingsReferenceQuery,
  useUpdateSettingsMutation,
} from '../store/api/nexusApi.js';
import { useAuth } from '../hooks/useAuth.js';
import { PERMISSIONS } from '../lib/permissions.js';
import { deviceTypeMeta, errorMessage, formatDateTime, titleCase } from '../lib/utils.js';
import { pushToast } from '../store/uiSlice.js';

const fallbackTimezones = [
  'UTC',
  'Africa/Cairo',
  'Africa/Johannesburg',
  'America/Chicago',
  'America/Los_Angeles',
  'America/New_York',
  'America/Sao_Paulo',
  'Asia/Dubai',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Australia/Sydney',
  'Europe/Amsterdam',
  'Europe/Berlin',
  'Europe/London',
  'Europe/Paris',
];

const timezones = (() => {
  try {
    const supported = Intl.supportedValuesOf?.('timeZone');
    if (Array.isArray(supported) && supported.length > 0) {
      return supported.includes('UTC') ? supported : ['UTC', ...supported];
    }
  } catch {
    // Fall through to the curated list.
  }
  return fallbackTimezones;
})();

const emptyForm = {
  orgName: '',
  timezone: 'UTC',
  registrationEnabled: true,
  simulatorEnabled: true,
  telemetryRetentionDays: '30',
  health: {
    offlineAfterSec: '90',
    staleAfterSec: '45',
    batteryWarn: '20',
    batteryCritical: '10',
    rssiWarn: '-85',
    rssiCritical: '-100',
  },
  simulation: {
    defaultIntervalSec: '5',
    autoResume: true,
  },
  deviceDefaults: {
    type: 'temperature_humidity',
    zone: 'Unassigned',
  },
};

function toForm(settings) {
  if (!settings) return emptyForm;
  return {
    orgName: settings.orgName ?? '',
    timezone: settings.timezone ?? 'UTC',
    registrationEnabled: Boolean(settings.registrationEnabled),
    simulatorEnabled: Boolean(settings.simulatorEnabled),
    telemetryRetentionDays: String(settings.telemetryRetentionDays ?? 30),
    health: {
      offlineAfterSec: String(settings.health?.offlineAfterSec ?? 90),
      staleAfterSec: String(settings.health?.staleAfterSec ?? 45),
      batteryWarn: String(settings.health?.batteryWarn ?? 20),
      batteryCritical: String(settings.health?.batteryCritical ?? 10),
      rssiWarn: String(settings.health?.rssiWarn ?? -85),
      rssiCritical: String(settings.health?.rssiCritical ?? -100),
    },
    simulation: {
      defaultIntervalSec: String(settings.simulation?.defaultIntervalSec ?? 5),
      autoResume: Boolean(settings.simulation?.autoResume),
    },
    deviceDefaults: {
      type: settings.deviceDefaults?.type ?? 'temperature_humidity',
      zone: settings.deviceDefaults?.zone ?? 'Unassigned',
    },
  };
}

function normalize(form) {
  return {
    ...form,
    health: {
      offlineAfterSec: Number(form.health.offlineAfterSec),
      staleAfterSec: Number(form.health.staleAfterSec),
      batteryWarn: Number(form.health.batteryWarn),
      batteryCritical: Number(form.health.batteryCritical),
      rssiWarn: Number(form.health.rssiWarn),
      rssiCritical: Number(form.health.rssiCritical),
    },
    simulation: {
      defaultIntervalSec: Number(form.simulation.defaultIntervalSec),
      autoResume: Boolean(form.simulation.autoResume),
    },
    deviceDefaults: {
      type: form.deviceDefaults.type,
      zone: form.deviceDefaults.zone.trim(),
    },
    telemetryRetentionDays: Number(form.telemetryRetentionDays),
    orgName: form.orgName.trim(),
    timezone: form.timezone.trim(),
  };
}

function validate(form) {
  const errors = {};
  if (form.orgName.trim().length < 1) errors.orgName = 'Give your workspace a name.';
  if (form.orgName.trim().length > 100) errors.orgName = 'Keep the name under 100 characters.';
  const retention = Number(form.telemetryRetentionDays);
  if (!Number.isInteger(retention) || retention < 1 || retention > 365) {
    errors.telemetryRetentionDays = 'Choose between 1 and 365 days.';
  }
  const offline = Number(form.health.offlineAfterSec);
  const stale = Number(form.health.staleAfterSec);
  if (!Number.isFinite(offline) || offline < 10 || offline > 86_400) {
    errors.offlineAfterSec = 'Offline threshold must be 10–86400 seconds.';
  }
  if (!Number.isFinite(stale) || stale < 5 || stale > 86_400) {
    errors.staleAfterSec = 'Stale threshold must be 5–86400 seconds.';
  }
  if (Number.isFinite(offline) && Number.isFinite(stale) && stale >= offline) {
    errors.staleAfterSec = 'Stale must be shorter than the offline threshold.';
  }
  const batteryWarn = Number(form.health.batteryWarn);
  const batteryCritical = Number(form.health.batteryCritical);
  if (!Number.isFinite(batteryWarn) || batteryWarn < 0 || batteryWarn > 100) {
    errors.batteryWarn = 'Battery warning must be between 0 and 100%.';
  }
  if (!Number.isFinite(batteryCritical) || batteryCritical < 0 || batteryCritical > 100) {
    errors.batteryCritical = 'Battery critical must be between 0 and 100%.';
  }
  if (
    Number.isFinite(batteryWarn) &&
    Number.isFinite(batteryCritical) &&
    batteryCritical >= batteryWarn
  ) {
    errors.batteryCritical = 'Critical must be lower than the warning threshold.';
  }
  const rssiWarn = Number(form.health.rssiWarn);
  const rssiCritical = Number(form.health.rssiCritical);
  if (!Number.isFinite(rssiWarn) || rssiWarn < -150 || rssiWarn > 0) {
    errors.rssiWarn = 'RSSI warning must be between -150 and 0 dBm.';
  }
  if (!Number.isFinite(rssiCritical) || rssiCritical < -150 || rssiCritical > 0) {
    errors.rssiCritical = 'RSSI critical must be between -150 and 0 dBm.';
  }
  if (Number.isFinite(rssiWarn) && Number.isFinite(rssiCritical) && rssiCritical >= rssiWarn) {
    errors.rssiCritical = 'Critical must be weaker (lower) than the warning threshold.';
  }
  const interval = Number(form.simulation.defaultIntervalSec);
  if (!Number.isFinite(interval) || interval < 2 || interval > 3600) {
    errors.defaultIntervalSec = 'Choose an interval between 2 and 3600 seconds.';
  }
  if (form.deviceDefaults.zone.trim().length > 80)
    errors.zone = 'Keep the zone under 80 characters.';
  return errors;
}

function SectionCard({ icon: Icon, eyebrow, title, description, children, action }) {
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line/60 px-5 py-4">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-flame/10 text-flame-deep">
            <Icon className="h-4 w-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="mb-0.5 text-[10.5px] font-semibold tracking-[0.16em] text-muted uppercase">
              {eyebrow}
            </p>
            <h2 className="text-[15px] font-bold tracking-[-0.01em] text-ink">{title}</h2>
            {description && (
              <p className="mt-0.5 max-w-2xl text-[12.5px] leading-relaxed text-muted">
                {description}
              </p>
            )}
          </div>
        </div>
        {action}
      </div>
      <div className="px-5 py-4">{children}</div>
    </Card>
  );
}

function IntegrationRow({ icon: Icon, label, value, tone = 'neutral', hint }) {
  return (
    <div className="flex items-start gap-2.5 py-2.5">
      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-cream text-muted ring-1 ring-line/60">
        <Icon className="h-3.5 w-3.5" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11.5px] font-semibold text-ink">{label}</p>
          <Badge tone={tone}>{value}</Badge>
        </div>
        {hint && <p className="mt-0.5 text-[10.5px] leading-relaxed text-muted">{hint}</p>}
      </div>
    </div>
  );
}

export default function SettingsPage() {
  const dispatch = useDispatch();
  const { can } = useAuth();
  const canWrite = can(PERMISSIONS.SETTINGS_WRITE);

  const settingsQuery = useGetSettingsQuery();
  const referenceQuery = useGetSettingsReferenceQuery();
  const [updateSettings, { isLoading: saving }] = useUpdateSettingsMutation();

  const [form, setForm] = useState(emptyForm);
  const [baseline, setBaseline] = useState(emptyForm);
  const [errors, setErrors] = useState({});

  useEffect(() => {
    if (!settingsQuery.data?.settings) return;
    const next = toForm(settingsQuery.data.settings);
    setForm(next);
    setBaseline(next);
  }, [settingsQuery.data]);

  const dirty = useMemo(() => JSON.stringify(form) !== JSON.stringify(baseline), [form, baseline]);

  const update = (path, value) => {
    setForm((previous) => {
      const next = { ...previous };
      if (path.includes('.')) {
        const [group, key] = path.split('.');
        next[group] = { ...previous[group], [key]: value };
      } else {
        next[path] = value;
      }
      return next;
    });
    setErrors((previous) => ({ ...previous, [path.split('.').pop()]: undefined }));
  };

  const reset = () => {
    setForm(baseline);
    setErrors({});
  };

  const save = async () => {
    const found = validate(form);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      dispatch(
        pushToast({
          title: 'Check the highlighted fields',
          message: 'Some settings need attention before they can be saved.',
          tone: 'warning',
        })
      );
      return;
    }
    try {
      const result = await updateSettings(normalize(form)).unwrap();
      const next = toForm(result.settings);
      setForm(next);
      setBaseline(next);
      dispatch(
        pushToast({
          title: 'Settings saved',
          message: 'Your workspace configuration is now in effect.',
        })
      );
    } catch (requestError) {
      dispatch(
        pushToast({
          title: 'Could not save settings',
          message: errorMessage(requestError, 'Please review the values and try again.'),
          tone: 'danger',
        })
      );
    }
  };

  const settings = settingsQuery.data?.settings;
  const reference = referenceQuery.data;
  const limits = reference?.limits ?? {};
  const integrations = reference?.integrations ?? {};
  const readOnly = !canWrite;

  if (settingsQuery.isError) {
    return (
      <div className="space-y-5">
        <PageHeader
          eyebrow="Workspace"
          title="Settings"
          description="Configure the defaults that shape telemetry, health scoring and simulations."
        />
        <Card>
          <ErrorState
            error={settingsQuery.error}
            onRetry={settingsQuery.refetch}
            title="Settings could not be loaded"
          />
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Workspace"
        title="Settings"
        description="Configure the defaults that shape telemetry retention, device health scoring, simulations and new devices."
        actions={
          <>
            <Button
              variant="outline"
              icon={RotateCcw}
              onClick={reset}
              disabled={!dirty || saving || readOnly}
            >
              Discard
            </Button>
            <Button icon={Save} loading={saving} disabled={!dirty || readOnly} onClick={save}>
              Save changes
            </Button>
          </>
        }
      >
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Badge tone={dirty ? 'gold' : 'neutral'} dot>
            {dirty ? 'Unsaved changes' : 'All changes saved'}
          </Badge>
          {settings?.updatedAt && (
            <span className="text-[10.5px] text-muted">
              Last updated {formatDateTime(settings.updatedAt)}
            </span>
          )}
        </div>
      </PageHeader>

      {readOnly && (
        <InlineNotice tone="info" icon={LockKeyhole} title="Read-only access">
          You can review the workspace configuration, but only users with the settings:write
          permission can change it.
        </InlineNotice>
      )}

      <div className="grid gap-4 xl:grid-cols-12">
        <div className="space-y-4 xl:col-span-8">
          {settingsQuery.isLoading ? (
            <div className="space-y-4">
              <Skeleton className="h-64" />
              <Skeleton className="h-72" />
            </div>
          ) : (
            <>
              <SectionCard
                icon={ServerCog}
                eyebrow="Identity"
                title="Workspace"
                description="The name shown in the sidebar and on exports, plus the timezone used for schedules and reports."
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  <Input
                    label="Workspace name"
                    value={form.orgName}
                    onChange={(event) => update('orgName', event.target.value)}
                    error={errors.orgName}
                    disabled={readOnly}
                    maxLength={100}
                    placeholder="Northwind Facilities"
                  />
                  <div>
                    <Input
                      label="Default timezone"
                      value={form.timezone}
                      onChange={(event) => update('timezone', event.target.value)}
                      list="nexusflow-timezones"
                      hint="IANA timezone identifier."
                      disabled={readOnly}
                    />
                    <datalist id="nexusflow-timezones">
                      {timezones.map((zone) => (
                        <option key={zone} value={zone} />
                      ))}
                    </datalist>
                  </div>
                </div>
                <div className="mt-4 space-y-2.5">
                  <Toggle
                    label="Allow self-service registration"
                    description="When enabled, anyone with your deployment URL can create a Viewer account. Invitations remain available regardless of this setting."
                    checked={form.registrationEnabled}
                    onChange={(value) => update('registrationEnabled', value)}
                    disabled={readOnly}
                  />
                  <Toggle
                    label="Enable the built-in simulator"
                    description="Operators can start deterministic simulations and backfills. Disable this to run the workspace purely on hardware telemetry."
                    checked={form.simulatorEnabled}
                    onChange={(value) => update('simulatorEnabled', value)}
                    disabled={readOnly}
                  />
                </div>
              </SectionCard>

              <SectionCard
                icon={Clock3}
                eyebrow="Storage"
                title="Telemetry retention"
                description="Raw readings are stored in a MongoDB time-series collection. Rollups are kept on their own schedules so charts stay fast."
                action={<Badge tone="flame">{form.telemetryRetentionDays} days raw</Badge>}
              >
                <div className="grid items-end gap-4 sm:grid-cols-2">
                  <Input
                    label="Raw telemetry retention (days)"
                    type="number"
                    min={1}
                    max={365}
                    value={form.telemetryRetentionDays}
                    onChange={(event) => update('telemetryRetentionDays', event.target.value)}
                    error={errors.telemetryRetentionDays}
                    disabled={readOnly}
                    hint="Retention is applied through a time-series TTL index."
                  />
                  <div className="rounded-xl border border-line/70 bg-cream/40 px-3.5 py-2.5">
                    <p className="text-[10px] font-bold tracking-[0.12em] text-muted uppercase">
                      Rollup retention
                    </p>
                    <p className="mt-0.5 text-[12.5px] font-semibold text-ink">
                      1-minute: {limits.rollup1mRetentionDays ?? '—'} days · 1-hour:{' '}
                      {limits.rollup1hRetentionDays ?? '—'} days
                    </p>
                    <p className="mt-0.5 text-[10.5px] text-muted">
                      Rollups are rebuilt from raw data by the scheduler.
                    </p>
                  </div>
                </div>
                <InlineNotice
                  tone="warning"
                  icon={Database}
                  title="Retention changes are immediate"
                  className="mt-4"
                >
                  Lowering retention updates the TTL monitor and can expire older readings within
                  minutes. Export any historical data you need before shortening the window.
                </InlineNotice>
              </SectionCard>

              <SectionCard
                icon={Activity}
                eyebrow="Health scoring"
                title="Device thresholds"
                description="These thresholds drive the online / stale / offline state machine and the fleet health penalty model."
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  <Input
                    label="Offline after (seconds)"
                    type="number"
                    min={10}
                    max={86_400}
                    value={form.health.offlineAfterSec}
                    onChange={(event) => update('health.offlineAfterSec', event.target.value)}
                    error={errors.offlineAfterSec}
                    disabled={readOnly}
                  />
                  <Input
                    label="Stale after (seconds)"
                    type="number"
                    min={5}
                    max={86_400}
                    value={form.health.staleAfterSec}
                    onChange={(event) => update('health.staleAfterSec', event.target.value)}
                    error={errors.staleAfterSec}
                    disabled={readOnly}
                  />
                  <Input
                    label="Battery warning (%)"
                    type="number"
                    min={0}
                    max={100}
                    value={form.health.batteryWarn}
                    onChange={(event) => update('health.batteryWarn', event.target.value)}
                    error={errors.batteryWarn}
                    disabled={readOnly}
                  />
                  <Input
                    label="Battery critical (%)"
                    type="number"
                    min={0}
                    max={100}
                    value={form.health.batteryCritical}
                    onChange={(event) => update('health.batteryCritical', event.target.value)}
                    error={errors.batteryCritical}
                    disabled={readOnly}
                  />
                  <Input
                    label="RSSI warning (dBm)"
                    type="number"
                    min={-150}
                    max={0}
                    value={form.health.rssiWarn}
                    onChange={(event) => update('health.rssiWarn', event.target.value)}
                    error={errors.rssiWarn}
                    hint="Example: −85 dBm for a weak-but-usable signal."
                    disabled={readOnly}
                  />
                  <Input
                    label="RSSI critical (dBm)"
                    type="number"
                    min={-150}
                    max={0}
                    value={form.health.rssiCritical}
                    onChange={(event) => update('health.rssiCritical', event.target.value)}
                    error={errors.rssiCritical}
                    hint="Example: −100 dBm for a failing link."
                    disabled={readOnly}
                  />
                </div>
              </SectionCard>

              <SectionCard
                icon={Waves}
                eyebrow="Simulation"
                title="Simulator defaults"
                description="Applied when an operator starts a new run without overriding the interval. Scenarios stay individually configurable."
                action={<Badge tone="gold">{form.simulation.defaultIntervalSec}s default</Badge>}
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  <Input
                    label="Default interval (seconds)"
                    type="number"
                    min={2}
                    max={3600}
                    value={form.simulation.defaultIntervalSec}
                    onChange={(event) =>
                      update('simulation.defaultIntervalSec', event.target.value)
                    }
                    error={errors.defaultIntervalSec}
                    disabled={readOnly}
                    hint={`Platform minimum: ${limits.simulatorMinIntervalSec ?? 2}s.`}
                  />
                  <div className="flex items-end">
                    <div className="w-full rounded-xl border border-line/70 bg-cream/40 px-3.5 py-2.5">
                      <p className="text-[10px] font-bold tracking-[0.12em] text-muted uppercase">
                        Backfill ceiling
                      </p>
                      <p className="mt-0.5 text-[12.5px] font-semibold text-ink">
                        {limits.maxBackfillPoints?.toLocaleString('en-US') ?? '—'} points per
                        request
                      </p>
                      <p className="mt-0.5 text-[10.5px] text-muted">
                        Larger ranges are split or rejected by validation.
                      </p>
                    </div>
                  </div>
                </div>
                <div className="mt-4">
                  <Toggle
                    label="Resume eligible runs after a restart"
                    description="When the server restarts, runs that were active are resumed with their persisted controls and seed. Disable for strict manual control."
                    checked={form.simulation.autoResume}
                    onChange={(value) => update('simulation.autoResume', value)}
                    disabled={readOnly}
                  />
                </div>
              </SectionCard>

              <SectionCard
                icon={Cpu}
                eyebrow="Fleet"
                title="New device defaults"
                description="Pre-fills the registration form. Every device still stores its own sensors and sampling interval."
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  <Select
                    label="Default device type"
                    value={form.deviceDefaults.type}
                    onChange={(event) => update('deviceDefaults.type', event.target.value)}
                    disabled={readOnly}
                  >
                    {Object.entries(deviceTypeMeta).map(([value, meta]) => (
                      <option key={value} value={value}>
                        {meta.label}
                      </option>
                    ))}
                  </Select>
                  <Input
                    label="Default zone"
                    value={form.deviceDefaults.zone}
                    onChange={(event) => update('deviceDefaults.zone', event.target.value)}
                    error={errors.zone}
                    disabled={readOnly}
                    maxLength={80}
                    placeholder="Building A · Floor 2"
                  />
                </div>
              </SectionCard>
            </>
          )}
        </div>

        <div className="space-y-4 xl:col-span-4">
          <Card>
            <CardHeader
              eyebrow="Runtime"
              title="Integrations"
              description="Read-only deployment facts, resolved from environment configuration."
              action={
                <Link
                  to="/health"
                  className="text-[11px] font-semibold text-flame-deep hover:underline"
                >
                  Diagnostics
                </Link>
              }
            />
            <div className="divide-y divide-line/60 px-5 pb-3">
              <IntegrationRow
                icon={Radio}
                label="MQTT ingestion"
                value={integrations.mqttEnabled ? 'Enabled' : 'Disabled'}
                tone={integrations.mqttEnabled ? 'success' : 'neutral'}
                hint={
                  integrations.mqttEnabled
                    ? `Hardware telemetry is accepted on the shared pipeline. Prefix: ${integrations.mqttTopicPrefix ?? '—'}`
                    : 'Only the simulator feeds telemetry. Set MQTT_ENABLED to connect a broker.'
                }
              />
              <IntegrationRow
                icon={Mail}
                label="Email delivery"
                value={integrations.emailConfigured ? 'Configured' : 'Not configured'}
                tone={integrations.emailConfigured ? 'success' : 'neutral'}
                hint={
                  integrations.emailConfigured
                    ? 'Invitations, resets and critical alerts can be emailed.'
                    : 'Emails are written to the server log and invite links are returned to administrators.'
                }
              />
              <IntegrationRow
                icon={Zap}
                label="Actuators"
                value="Disabled"
                tone="danger"
                hint="Hardware commands are permanently blocked by policy. NexusFlow is telemetry and alerting only."
              />
              <IntegrationRow
                icon={FileLock2}
                label="Audit trail"
                value="Append-only"
                tone="info"
                hint="Authentication, user, settings and export events are recorded with actor and IP context."
              />
            </div>
          </Card>

          <Card>
            <CardHeader
              eyebrow="Limits"
              title="Platform guardrails"
              description="Validation ceilings and token lifetimes served by the backend."
            />
            <div className="divide-y divide-line/60 px-5 pb-2">
              <DataRow
                label="Access token"
                value={
                  limits.accessTokenTtlSeconds
                    ? `${Math.round(limits.accessTokenTtlSeconds / 60)} minutes`
                    : '—'
                }
              />
              <DataRow
                label="Refresh token"
                value={limits.refreshTokenTtlDays ? `${limits.refreshTokenTtlDays} days` : '—'}
              />
              <DataRow
                label="Backfill points"
                value={limits.maxBackfillPoints?.toLocaleString('en-US') ?? '—'}
              />
              <DataRow
                label="Simulator minimum"
                value={limits.simulatorMinIntervalSec ? `${limits.simulatorMinIntervalSec}s` : '—'}
              />
              <DataRow
                label="Raw retention factory"
                value={
                  limits.telemetryRetentionDays ? `${limits.telemetryRetentionDays} days` : '—'
                }
              />
            </div>
            <div className="border-t border-line/60 px-5 py-3 text-[10.5px] leading-relaxed text-muted">
              Changing secrets or broker credentials requires a deployment update — they are
              intentionally not editable from the browser.
            </div>
          </Card>

          <Card>
            <CardHeader
              eyebrow="Access"
              title="Workspace roles"
              description="One fixed matrix, four roles."
            />
            <div className="space-y-2 px-5 pb-5">
              {(reference?.roles ?? []).map((role) => (
                <div
                  key={role.role}
                  className="flex items-center justify-between rounded-xl border border-line/70 bg-cream/40 px-3 py-2"
                >
                  <div>
                    <p className="text-[11.5px] font-semibold text-ink">{role.label}</p>
                    <p className="text-[9.5px] text-muted">{role.permissions.length} permissions</p>
                  </div>
                  <Badge tone={role.role === 'super_admin' ? 'dark' : 'neutral'}>
                    {titleCase(role.role)}
                  </Badge>
                </div>
              ))}
              <Link
                to="/users"
                className="mt-1 inline-flex items-center gap-1.5 text-[11px] font-semibold text-flame-deep hover:underline"
              >
                Manage team & roles
              </Link>
            </div>
          </Card>

          <div className="rounded-2xl border border-line/70 bg-ink px-5 py-4 text-white shadow-card">
            <div className="flex items-center gap-2">
              <Gauge className="h-4 w-4 text-gold" />
              <p className="text-[11.5px] font-bold">Simulation-first, hardware-ready</p>
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-white/55">
              Simulator and MQTT telemetry share the same normalisation, rule and alert pipeline.
              Swap the source without rewriting your automations.
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              <Badge tone="dark" className="bg-white/10 text-white ring-white/10">
                <KeyRound className="h-2.5 w-2.5" /> JWT + refresh rotation
              </Badge>
              <Badge tone="dark" className="bg-white/10 text-white ring-white/10">
                <Timer className="h-2.5 w-2.5" /> 1m / 1h rollups
              </Badge>
            </div>
          </div>

          <div className="rounded-2xl border border-line/70 bg-white p-4 shadow-card">
            <div className="flex items-center gap-2 text-[11px] font-bold text-ink">
              <BellRing className="h-3.5 w-3.5 text-flame" /> Notification defaults
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-muted">
              Personal alert and email preferences live on your profile so each teammate can tune
              their own signal-to-noise ratio.
            </p>
            <Link
              to="/profile"
              className="mt-2 inline-flex items-center gap-1 text-[10.5px] font-semibold text-flame-deep hover:underline"
            >
              Open my profile
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
