import { Alert } from '../../models/Alert.js';
import { Device } from '../../models/Device.js';
import { Notification } from '../../models/Notification.js';
import { Rule } from '../../models/Rule.js';
import { RuleExecution } from '../../models/RuleExecution.js';
import { SimulationRun } from '../../models/SimulationRun.js';
import { Telemetry } from '../../models/Telemetry.js';
import { TelemetryRollup } from '../../models/TelemetryRollup.js';
import { alertSummary } from '../alerts/alerts.service.js';

const n = (value) => Number(value ?? 0);

export async function telemetryVolumeSeries({ from, to, resolution = '1m', binMinutes = 30 }) {
  const match = { resolution, bucketStart: { $gte: from, $lte: to } };
  const unit = binMinutes >= 1440 ? 'day' : 'minute';
  const rows = await TelemetryRollup.aggregate([
    { $match: match },
    {
      $group: {
        _id: {
          $dateTrunc: {
            date: '$bucketStart',
            unit,
            ...(unit === 'minute' ? { binSize: Math.max(1, binMinutes) } : {}),
          },
        },
        count: { $sum: '$sampleCount' },
      },
    },
    { $sort: { _id: 1 } },
  ]);
  return rows.map((row) => ({ ts: row._id, count: n(row.count) }));
}

export async function dashboardOverview() {
  const now = new Date();
  const since24h = new Date(now.getTime() - 86_400_000);
  const since1h = new Date(now.getTime() - 3_600_000);
  const since12h = new Date(now.getTime() - 12 * 3_600_000);

  const [
    deviceStatusRows,
    deviceTypeRows,
    totalDevices,
    alertInfo,
    recentAlerts,
    recentDevices,
    telemetry24h,
    telemetry1h,
    sparklineRows,
    activeRuns,
    unreadNotifications,
    ruleStats,
    topAlertDevices,
    attentionDevices,
  ] = await Promise.all([
    Device.aggregate([
      { $match: { archivedAt: null } },
      { $group: { _id: '$status', count: { $sum: 1 }, avgHealth: { $avg: '$health.score' } } },
    ]),
    Device.aggregate([
      { $match: { archivedAt: null } },
      { $group: { _id: '$type', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]),
    Device.countDocuments({ archivedAt: null }),
    alertSummary(),
    Alert.find({ active: true }).sort({ severity: -1, triggeredAt: -1 }).limit(6).lean(),
    Device.find({ archivedAt: null }).sort({ createdAt: -1 }).limit(5).lean(),
    Telemetry.countDocuments({ ts: { $gte: since24h } }),
    Telemetry.countDocuments({ ts: { $gte: since1h } }),
    telemetryVolumeSeries({ from: since12h, to: now, resolution: '1m', binMinutes: 30 }),
    SimulationRun.countDocuments({ active: true }),
    Notification.countDocuments({ readAt: null }),
    Promise.all([
      Rule.countDocuments({ archivedAt: null }),
      Rule.countDocuments({ archivedAt: null, enabled: true }),
      RuleExecution.countDocuments({ createdAt: { $gte: since24h } }),
    ]),
    Alert.aggregate([
      { $match: { triggeredAt: { $gte: new Date(now.getTime() - 7 * 86_400_000) } } },
      {
        $group: {
          _id: { deviceKey: '$deviceKey', deviceName: '$deviceName' },
          count: { $sum: 1 },
          critical: { $sum: { $cond: [{ $eq: ['$severity', 'critical'] }, 1, 0] } },
        },
      },
      { $sort: { count: -1 } },
      { $limit: 5 },
    ]),
    Device.find({ archivedAt: null, status: { $in: ['critical', 'warning', 'offline'] } })
      .sort({ 'health.score': 1 })
      .limit(5)
      .select('deviceId name status health lastTelemetryAt')
      .lean(),
  ]);

  const statuses = { online: 0, offline: 0, warning: 0, critical: 0, maintenance: 0 };
  let healthTotal = 0;
  let healthCount = 0;
  for (const row of deviceStatusRows) {
    statuses[row._id] = n(row.count);
    healthTotal += n(row.avgHealth) * n(row.count);
    healthCount += n(row.count);
  }
  const onlineRate = totalDevices
    ? Math.round(((statuses.online + statuses.warning) / totalDevices) * 100)
    : 0;

  const [rulesTotal, rulesEnabled, executions24h] = ruleStats;

  return {
    generatedAt: now,
    devices: {
      total: totalDevices,
      ...statuses,
      onlineRate,
    },
    deviceTypes: deviceTypeRows.map((row) => ({ type: row._id, count: row.count })),
    alerts: alertInfo,
    telemetry: {
      last24h: telemetry24h,
      lastHour: telemetry1h,
      perMinute: Number((telemetry1h / 60).toFixed(2)),
      sparkline: sparklineRows,
    },
    rules: {
      total: rulesTotal,
      enabled: rulesEnabled,
      executions24h,
    },
    simulations: { active: activeRuns },
    notifications: { unread: unreadNotifications },
    health: {
      averageScore: healthCount ? Math.round(healthTotal / healthCount) : 0,
      attention: attentionDevices.map((device) => ({
        id: String(device._id),
        deviceId: device.deviceId,
        name: device.name,
        status: device.status,
        health: device.health,
        lastTelemetryAt: device.lastTelemetryAt,
      })),
    },
    recentAlerts: recentAlerts.map((alert) => ({
      id: String(alert._id),
      deviceId: alert.deviceKey,
      deviceName: alert.deviceName,
      ruleName: alert.ruleName,
      severity: alert.severity,
      status: alert.status,
      title: alert.title,
      message: alert.message,
      occurrenceCount: alert.occurrenceCount,
      triggeredAt: alert.triggeredAt,
    })),
    recentDevices: recentDevices.map((device) => ({
      id: String(device._id),
      deviceId: device.deviceId,
      name: device.name,
      type: device.type,
      status: device.status,
      location: device.location,
      lastSeenAt: device.lastSeenAt,
      createdAt: device.createdAt,
    })),
    topDevices: topAlertDevices.map((row) => ({
      deviceId: row._id.deviceKey,
      name: row._id.deviceName,
      alerts: row.count,
      critical: row.critical,
    })),
  };
}
