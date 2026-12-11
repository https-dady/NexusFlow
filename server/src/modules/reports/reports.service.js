import { ApiError } from '../../utils/apiError.js';
import { toCsv } from '../../utils/helpers.js';
import { Alert } from '../../models/Alert.js';
import { Device } from '../../models/Device.js';
import { DeviceActivity } from '../../models/DeviceActivity.js';
import { Rule } from '../../models/Rule.js';
import { RuleExecution } from '../../models/RuleExecution.js';
import { queryTelemetry, flattenTelemetryPoints } from '../telemetry/telemetry.service.js';
import { listAuditLogs } from '../logs/logs.service.js';
import { recordAudit } from '../audit/audit.service.js';

const timestamp = () => new Date().toISOString().slice(0, 19).replaceAll(':', '-');

function dateRange(query, defaults = 24) {
  const to = query.to ? new Date(query.to) : new Date();
  const from = query.from ? new Date(query.from) : new Date(to.getTime() - defaults * 3_600_000);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from >= to) {
    throw ApiError.badRequest('A valid report date range is required.');
  }
  return { from, to };
}

async function telemetryReport(query) {
  const { from, to } = dateRange(query, 24);
  const result = await queryTelemetry({
    deviceIds: query.deviceIds,
    from: from.toISOString(),
    to: to.toISOString(),
    resolution: query.resolution ?? 'raw',
    limit: 5000,
  });
  const { headers, rows } = flattenTelemetryPoints(result.points);
  return {
    headers,
    rows,
    filename: `nexusflow-telemetry-${timestamp()}.csv`,
    meta: { resolution: result.resolution, truncated: result.meta.truncated },
  };
}

async function alertsReport(query) {
  const { from, to } = dateRange(query, 720);
  const filter = { triggeredAt: { $gte: from, $lte: to } };
  if (query.status) filter.status = query.status;
  if (query.severity) filter.severity = query.severity;
  const alerts = await Alert.find(filter).sort({ triggeredAt: -1 }).limit(10_000).lean();
  return {
    headers: [
      'id',
      'triggered_at',
      'severity',
      'status',
      'device_id',
      'device_name',
      'rule',
      'title',
      'occurrences',
      'acknowledged_at',
      'resolved_at',
      'resolution_note',
    ],
    rows: alerts.map((alert) => ({
      id: String(alert._id),
      triggered_at: alert.triggeredAt?.toISOString?.() ?? '',
      severity: alert.severity,
      status: alert.status,
      device_id: alert.deviceKey,
      device_name: alert.deviceName,
      rule: alert.ruleName,
      title: alert.title,
      occurrences: alert.occurrenceCount,
      acknowledged_at: alert.acknowledgedAt?.toISOString?.() ?? '',
      resolved_at: alert.resolvedAt?.toISOString?.() ?? '',
      resolution_note: alert.resolutionNote ?? '',
    })),
    filename: `nexusflow-alerts-${timestamp()}.csv`,
    meta: { count: alerts.length },
  };
}

async function devicesReport() {
  const devices = await Device.find({}).sort({ name: 1 }).limit(5000).lean();
  return {
    headers: [
      'device_id',
      'name',
      'type',
      'source',
      'status',
      'health_score',
      'zone',
      'location',
      'firmware',
      'sensors',
      'last_telemetry_at',
      'created_at',
      'archived_at',
    ],
    rows: devices.map((device) => ({
      device_id: device.deviceId,
      name: device.name,
      type: device.type,
      source: device.source,
      status: device.status,
      health_score: device.health?.score ?? 0,
      zone: device.location?.zone ?? '',
      location: device.location?.label ?? '',
      firmware: device.firmware,
      sensors: (device.sensors ?? []).map((sensor) => sensor.key).join('|'),
      last_telemetry_at: device.lastTelemetryAt?.toISOString?.() ?? '',
      created_at: device.createdAt?.toISOString?.() ?? '',
      archived_at: device.archivedAt?.toISOString?.() ?? '',
    })),
    filename: `nexusflow-devices-${timestamp()}.csv`,
    meta: { count: devices.length },
  };
}

async function rulesReport() {
  const rules = await Rule.find({ archivedAt: null }).sort({ name: 1 }).limit(2000).lean();
  return {
    headers: [
      'name',
      'severity',
      'enabled',
      'logic',
      'conditions',
      'actions',
      'cooldown_seconds',
      'trigger_count',
      'last_triggered_at',
      'created_at',
    ],
    rows: rules.map((rule) => ({
      name: rule.name,
      severity: rule.severity,
      enabled: rule.enabled,
      logic: rule.conditions?.logic,
      conditions: (rule.conditions?.items ?? [])
        .map(
          (item) =>
            `${item.metric} ${item.operator} ${item.value}${item.value2 ? `..${item.value2}` : ''}`
        )
        .join(' | '),
      actions: (rule.actions ?? []).map((action) => action.type).join('|'),
      cooldown_seconds: rule.cooldownSec,
      trigger_count: rule.triggerCount,
      last_triggered_at: rule.lastTriggeredAt?.toISOString?.() ?? '',
      created_at: rule.createdAt?.toISOString?.() ?? '',
    })),
    filename: `nexusflow-rules-${timestamp()}.csv`,
    meta: { count: rules.length },
  };
}

async function auditReport(query) {
  const { from, to } = dateRange(query, 720);
  const result = await listAuditLogs({
    ...query,
    from: from.toISOString(),
    to: to.toISOString(),
    page: 1,
    limit: 100,
  });
  const logs = [];
  let page = 1;
  let totalPages = result.meta.totalPages;
  logs.push(...result.data);
  while (page < totalPages && page < 100) {
    page += 1;
    const next = await listAuditLogs({
      ...query,
      from: from.toISOString(),
      to: to.toISOString(),
      page,
      limit: 100,
    });
    logs.push(...next.data);
    totalPages = next.meta.totalPages;
  }
  return {
    headers: [
      'created_at',
      'actor',
      'role',
      'action',
      'category',
      'description',
      'target_type',
      'target_id',
      'ip',
    ],
    rows: logs.map((log) => ({
      created_at: log.createdAt?.toISOString?.() ?? '',
      actor: log.actorEmail,
      role: log.actorRole,
      action: log.action,
      category: log.category,
      description: log.description,
      target_type: log.targetType,
      target_id: log.targetId,
      ip: log.ip,
    })),
    filename: `nexusflow-audit-${timestamp()}.csv`,
    meta: { count: logs.length },
  };
}

async function executionsReport(query) {
  const { from, to } = dateRange(query, 720);
  const filter = { createdAt: { $gte: from, $lte: to } };
  if (query.status) filter.status = query.status;
  const executions = await RuleExecution.find(filter).sort({ createdAt: -1 }).limit(10_000).lean();
  return {
    headers: [
      'created_at',
      'rule',
      'device_id',
      'status',
      'severity',
      'metrics',
      'message',
      'error',
    ],
    rows: executions.map((execution) => ({
      created_at: execution.createdAt?.toISOString?.() ?? '',
      rule: execution.ruleName,
      device_id: execution.deviceKey,
      status: execution.status,
      severity: execution.severity,
      metrics: Object.entries(execution.metrics ?? {})
        .map(([key, value]) => `${key}=${value}`)
        .join('|'),
      message: execution.message,
      error: execution.error,
    })),
    filename: `nexusflow-rule-executions-${timestamp()}.csv`,
    meta: { count: executions.length },
  };
}

async function activityReport(query) {
  const { from, to } = dateRange(query, 720);
  const filter = { createdAt: { $gte: from, $lte: to } };
  if (query.category) filter.action = query.category;
  const activities = await DeviceActivity.find(filter).sort({ createdAt: -1 }).limit(10_000).lean();
  return {
    headers: ['created_at', 'device_id', 'action', 'description', 'actor'],
    rows: activities.map((activity) => ({
      created_at: activity.createdAt?.toISOString?.() ?? '',
      device_id: activity.deviceKey,
      action: activity.action,
      description: activity.description,
      actor: activity.actorName,
    })),
    filename: `nexusflow-device-activity-${timestamp()}.csv`,
    meta: { count: activities.length },
  };
}

const builders = {
  telemetry: telemetryReport,
  alerts: alertsReport,
  devices: devicesReport,
  rules: rulesReport,
  audit: auditReport,
  executions: executionsReport,
  activity: activityReport,
};

export async function buildReport(type, query, actor, req) {
  const builder = builders[type];
  if (!builder) throw ApiError.badRequest(`Unknown report type "${type}".`);
  if (type === 'audit' && !['super_admin', 'admin'].includes(actor.role)) {
    throw ApiError.forbidden('Only administrators can export audit logs.');
  }
  const report = await builder(query);
  const csv = toCsv(report.headers, report.rows);
  await recordAudit({
    user: actor,
    action: 'report.exported',
    category: 'report',
    description: `Exported the ${type} report (${report.rows.length} rows)`,
    targetType: 'report',
    targetId: type,
    metadata: { type, rows: report.rows.length, filename: report.filename, ...report.meta },
    req,
  });
  return { ...report, csv };
}

export async function reportPreview(type, query, actor) {
  const builder = builders[type];
  if (!builder) throw ApiError.badRequest(`Unknown report type "${type}".`);
  if (type === 'audit' && !['super_admin', 'admin'].includes(actor.role)) {
    throw ApiError.forbidden('Only administrators can export audit logs.');
  }
  const report = await builder(query);
  return {
    filename: report.filename,
    meta: report.meta,
    headers: report.headers,
    preview: report.rows.slice(0, 8),
    totalRows: report.rows.length,
  };
}

export async function reportCatalog() {
  return [
    {
      type: 'telemetry',
      label: 'Telemetry history',
      description: 'Raw or aggregated sensor readings for selected devices.',
    },
    {
      type: 'alerts',
      label: 'Alerts',
      description: 'Alert history with severity, lifecycle and resolution notes.',
    },
    {
      type: 'devices',
      label: 'Device inventory',
      description: 'Device configuration, health and location details.',
    },
    {
      type: 'rules',
      label: 'Rule catalogue',
      description: 'Rule definitions, conditions and trigger counts.',
    },
    {
      type: 'executions',
      label: 'Rule executions',
      description: 'Every triggered or suppressed rule evaluation.',
    },
    {
      type: 'activity',
      label: 'Device activity',
      description: 'Device lifecycle and configuration activity.',
    },
    {
      type: 'audit',
      label: 'Audit trail',
      description: 'Security and administration audit logs (administrators only).',
    },
  ];
}
