import { Alert } from '../../models/Alert.js';
import { Device } from '../../models/Device.js';
import { Rule } from '../../models/Rule.js';
import { RuleExecution } from '../../models/RuleExecution.js';
import { TelemetryRollup } from '../../models/TelemetryRollup.js';
import { ApiError } from '../../utils/apiError.js';
import { SENSOR_TYPE_LABELS, SENSOR_UNITS } from '../../models/Device.js';
import { telemetryVolumeSeries } from './dashboard.service.js';

export function parseAnalyticsRange(query = {}) {
  const range = query.range ?? '24h';
  const map = { '24h': 24, '3d': 72, '7d': 168, '30d': 720 };
  const hours = map[range] ?? 24;
  const to = query.to ? new Date(query.to) : new Date();
  const from = query.from ? new Date(query.from) : new Date(to.getTime() - hours * 3_600_000);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from >= to) {
    throw ApiError.badRequest('The analytics range is invalid.');
  }
  if (to.getTime() - from.getTime() > 90 * 86_400_000) {
    throw ApiError.badRequest('Analytics ranges are limited to 90 days.');
  }
  return { from, to, range };
}

const pickResolution = (from, to) =>
  new Date(to).getTime() - new Date(from).getTime() > 14 * 86_400_000 ? '1h' : '1m';

export async function metricSummary(from, to) {
  const resolution = pickResolution(from, to);
  const rows = await TelemetryRollup.aggregate([
    { $match: { resolution, bucketStart: { $gte: from, $lte: to } } },
    { $project: { metrics: { $objectToArray: '$metrics' } } },
    { $unwind: '$metrics' },
    {
      $group: {
        _id: '$metrics.k',
        sum: { $sum: '$metrics.v.sum' },
        count: { $sum: '$metrics.v.count' },
        min: { $min: '$metrics.v.min' },
        max: { $max: '$metrics.v.max' },
      },
    },
    { $sort: { _id: 1 } },
  ]);
  const devices = await Device.find({ archivedAt: null })
    .select('sensors.key sensors.label sensors.type sensors.unit')
    .lean();
  const labels = new Map();
  for (const device of devices) {
    for (const sensor of device.sensors ?? []) {
      if (!labels.has(sensor.key)) {
        labels.set(sensor.key, {
          label: sensor.label ?? SENSOR_TYPE_LABELS[sensor.type] ?? sensor.key,
          unit: sensor.unit ?? SENSOR_UNITS[sensor.type] ?? '',
        });
      }
    }
  }
  return rows.map((row) => ({
    key: row._id,
    label: labels.get(row._id)?.label ?? row._id,
    unit: labels.get(row._id)?.unit ?? '',
    average: row.count ? Number((row.sum / row.count).toFixed(2)) : null,
    min: row.min === null ? null : Number(Number(row.min).toFixed(2)),
    max: row.max === null ? null : Number(Number(row.max).toFixed(2)),
    samples: row.count,
  }));
}

async function alertTrends(from, to, unit = 'day') {
  const rows = await Alert.aggregate([
    { $match: { triggeredAt: { $gte: from, $lte: to } } },
    {
      $group: {
        _id: {
          bucket: { $dateTrunc: { date: '$triggeredAt', unit } },
          severity: '$severity',
        },
        count: { $sum: 1 },
      },
    },
    { $sort: { '_id.bucket': 1 } },
  ]);
  const map = new Map();
  for (const row of rows) {
    const key = new Date(row._id.bucket).toISOString();
    const entry = map.get(key) ?? {
      ts: row._id.bucket,
      info: 0,
      warning: 0,
      critical: 0,
      total: 0,
    };
    entry[row._id.severity] = row.count;
    entry.total += row.count;
    map.set(key, entry);
  }
  return [...map.values()];
}

async function averageDurations(from, to) {
  const rows = await Alert.aggregate([
    { $match: { triggeredAt: { $gte: from, $lte: to } } },
    {
      $project: {
        ackMs: {
          $cond: [
            { $ne: ['$acknowledgedAt', null] },
            { $subtract: ['$acknowledgedAt', '$triggeredAt'] },
            null,
          ],
        },
        resolveMs: {
          $cond: [
            { $ne: ['$resolvedAt', null] },
            { $subtract: ['$resolvedAt', '$triggeredAt'] },
            null,
          ],
        },
      },
    },
    {
      $group: {
        _id: null,
        avgAckMs: { $avg: '$ackMs' },
        avgResolveMs: { $avg: '$resolveMs' },
      },
    },
  ]);
  const row = rows[0] ?? {};
  return {
    avgAckMinutes: row.avgAckMs ? Number((row.avgAckMs / 60_000).toFixed(1)) : null,
    avgResolveMinutes: row.avgResolveMs ? Number((row.avgResolveMs / 60_000).toFixed(1)) : null,
  };
}

export async function analyticsOverview(query = {}) {
  const { from, to, range } = parseAnalyticsRange(query);
  const resolution = pickResolution(from, to);
  const [
    deviceRows,
    alertRows,
    resolvedInRange,
    volume,
    metrics,
    durations,
    executionRows,
    topRules,
    topDevices,
    alertTrend,
  ] = await Promise.all([
    Device.aggregate([
      { $match: { archivedAt: null } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
    Alert.aggregate([
      { $match: { triggeredAt: { $gte: from, $lte: to } } },
      {
        $group: {
          _id: '$severity',
          count: { $sum: 1 },
          occurrences: { $sum: '$occurrenceCount' },
        },
      },
    ]),
    Alert.countDocuments({ resolvedAt: { $gte: from, $lte: to } }),
    telemetryVolumeSeries({
      from,
      to,
      resolution,
      binMinutes: range === '24h' ? 60 : range === '3d' ? 180 : 1440,
    }),
    metricSummary(from, to),
    averageDurations(from, to),
    RuleExecution.aggregate([
      { $match: { createdAt: { $gte: from, $lte: to } } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
    Rule.find({ archivedAt: null })
      .sort({ triggerCount: -1 })
      .limit(5)
      .select('name severity triggerCount lastTriggeredAt enabled')
      .lean(),
    Alert.aggregate([
      { $match: { triggeredAt: { $gte: from, $lte: to } } },
      {
        $group: {
          _id: { deviceKey: '$deviceKey', deviceName: '$deviceName' },
          alerts: { $sum: 1 },
          occurrences: { $sum: '$occurrenceCount' },
        },
      },
      { $sort: { alerts: -1 } },
      { $limit: 8 },
    ]),
    alertTrends(from, to, range === '24h' ? 'hour' : 'day'),
  ]);

  const statuses = { online: 0, offline: 0, warning: 0, critical: 0, maintenance: 0 };
  for (const row of deviceRows) statuses[row._id] = row.count;
  const totalDevices = Object.values(statuses).reduce((sum, value) => sum + value, 0);

  const alerts = { total: 0, info: 0, warning: 0, critical: 0, occurrences: 0 };
  for (const row of alertRows) {
    alerts[row._id] = row.count;
    alerts.total += row.count;
    alerts.occurrences += row.occurrences;
  }

  const executions = { triggered: 0, suppressed: 0, error: 0, total: 0 };
  for (const row of executionRows) {
    executions[row._id] = row.count;
    executions.total += row.count;
  }

  const volumeTotal = volume.reduce((sum, point) => sum + point.count, 0);
  const windowMinutes = Math.max(1, (to.getTime() - from.getTime()) / 60_000);

  return {
    range: { from, to, key: range, resolution },
    devices: { total: totalDevices, ...statuses },
    alerts: {
      ...alerts,
      resolvedInRange,
      resolutionRate: alerts.total ? Math.round((resolvedInRange / alerts.total) * 100) : 0,
      ...durations,
    },
    telemetry: {
      points: volumeTotal,
      perMinute: Number((volumeTotal / windowMinutes).toFixed(2)),
      volume,
    },
    metrics,
    rules: { executions, top: topRules },
    topDevices: topDevices.map((row) => ({
      deviceId: row._id.deviceKey,
      name: row._id.deviceName,
      alerts: row.alerts,
      occurrences: row.occurrences,
    })),
    alertTrend,
  };
}

export async function deviceUsage(query = {}) {
  const { from, to } = parseAnalyticsRange(query);
  const resolution = pickResolution(from, to);
  const [devices, volumeRows, alertRows] = await Promise.all([
    Device.find({ archivedAt: null })
      .select('deviceId name type status health location lastTelemetryAt')
      .lean(),
    TelemetryRollup.aggregate([
      { $match: { resolution, bucketStart: { $gte: from, $lte: to } } },
      { $group: { _id: '$device', points: { $sum: '$sampleCount' } } },
    ]),
    Alert.aggregate([
      { $match: { triggeredAt: { $gte: from, $lte: to } } },
      {
        $group: { _id: '$device', alerts: { $sum: 1 }, occurrences: { $sum: '$occurrenceCount' } },
      },
    ]),
  ]);
  const volumeMap = new Map(volumeRows.map((row) => [String(row._id), row.points]));
  const alertMap = new Map(alertRows.map((row) => [String(row._id), row]));
  return devices
    .map((device) => ({
      id: String(device._id),
      deviceId: device.deviceId,
      name: device.name,
      type: device.type,
      status: device.status,
      zone: device.location?.zone ?? '',
      healthScore: device.health?.score ?? 0,
      lastTelemetryAt: device.lastTelemetryAt,
      points: volumeMap.get(String(device._id)) ?? 0,
      alerts: alertMap.get(String(device._id))?.alerts ?? 0,
      occurrences: alertMap.get(String(device._id))?.occurrences ?? 0,
    }))
    .sort((a, b) => b.points - a.points);
}
