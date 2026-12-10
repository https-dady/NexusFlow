import { Alert } from '../../models/Alert.js';
import { ApiError } from '../../utils/apiError.js';
import { escapeRegex, paginated, parsePagination } from '../../utils/helpers.js';
import { recordAudit } from '../audit/audit.service.js';
import { emitAlert } from '../../sockets/publisher.js';
import { notifySystem } from '../notifications/notifications.service.js';

export async function listAlerts(query = {}) {
  const { page, limit, skip, sort } = parsePagination(query, {
    limit: 20,
    allowedSort: ['triggeredAt', 'severity', 'status', 'occurrenceCount', 'lastObservedAt'],
    sort: '-triggeredAt',
  });
  const filter = {};
  if (query.status) {
    filter.status = query.status;
  } else if (query.active === 'true') {
    filter.active = true;
  }
  if (query.severity) filter.severity = query.severity;
  if (query.deviceId) filter.deviceKey = query.deviceId;
  if (query.ruleId) filter.rule = query.ruleId;
  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search.trim()), 'i');
    filter.$or = [{ title: regex }, { deviceName: regex }, { ruleName: regex }, { message: regex }];
  }
  if (query.from || query.to) {
    filter.triggeredAt = {};
    if (query.from) filter.triggeredAt.$gte = new Date(query.from);
    if (query.to) filter.triggeredAt.$lte = new Date(query.to);
  }
  const [alerts, total, summaryRows] = await Promise.all([
    Alert.find(filter).sort(sort).skip(skip).limit(limit).lean(),
    Alert.countDocuments(filter),
    Alert.aggregate([
      { $match: { active: true } },
      { $group: { _id: '$severity', count: { $sum: 1 } } },
    ]),
  ]);

  const summary = { info: 0, warning: 0, critical: 0, total: 0 };
  for (const row of summaryRows) {
    summary[row._id] = row.count;
    summary.total += row.count;
  }

  return {
    ...paginated(
      alerts.map((alert) => ({
        ...alert,
        id: String(alert._id),
        deviceId: alert.deviceKey,
        _id: undefined,
      })),
      total,
      { page, limit }
    ),
    summary,
  };
}

export async function getAlert(alertId) {
  const alert = await Alert.findById(alertId).lean();
  if (!alert) throw ApiError.notFound('Alert not found.');
  return { ...alert, id: String(alert._id), deviceId: alert.deviceKey, _id: undefined };
}

export async function alertSummary() {
  const [rows, statusRows, todayCount] = await Promise.all([
    Alert.aggregate([
      { $match: { active: true } },
      { $group: { _id: '$severity', count: { $sum: 1 } } },
    ]),
    Alert.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    Alert.countDocuments({ triggeredAt: { $gte: new Date(Date.now() - 86_400_000) } }),
  ]);
  const bySeverity = { info: 0, warning: 0, critical: 0, total: 0 };
  for (const row of rows) {
    bySeverity[row._id] = row.count;
    bySeverity.total += row.count;
  }
  const byStatus = { open: 0, acknowledged: 0, resolved: 0 };
  for (const row of statusRows) byStatus[row._id] = row.count;
  return { active: bySeverity, byStatus, last24Hours: todayCount };
}

export async function acknowledgeAlert(alertId, actor, req) {
  const alert = await Alert.findById(alertId);
  if (!alert) throw ApiError.notFound('Alert not found.');
  if (alert.status === 'resolved') throw ApiError.conflict('This alert is already resolved.');
  if (alert.status === 'acknowledged') return alert;
  alert.status = 'acknowledged';
  alert.acknowledgedBy = actor._id;
  alert.acknowledgedAt = new Date();
  await alert.save();
  emitAlert(alert, 'updated');
  await recordAudit({
    user: actor,
    action: 'alert.acknowledged',
    category: 'alert',
    description: `Acknowledged ${alert.severity} alert "${alert.title}"`,
    targetType: 'alert',
    targetId: alert._id,
    req,
  });
  return alert;
}

export async function resolveAlert(alertId, note, actor, req) {
  const alert = await Alert.findById(alertId);
  if (!alert) throw ApiError.notFound('Alert not found.');
  if (alert.status === 'resolved') throw ApiError.conflict('This alert is already resolved.');
  alert.status = 'resolved';
  alert.active = false;
  alert.resolvedBy = actor._id;
  alert.resolvedAt = new Date();
  alert.resolutionNote = note ?? '';
  await alert.save();
  emitAlert(alert, 'updated');
  await recordAudit({
    user: actor,
    action: 'alert.resolved',
    category: 'alert',
    description: `Resolved alert "${alert.title}" for ${alert.deviceName}`,
    targetType: 'alert',
    targetId: alert._id,
    metadata: { note: note ?? '' },
    req,
  });
  return alert;
}

export async function bulkAcknowledge(alertIds, actor, req) {
  const alerts = await Alert.find({ _id: { $in: alertIds }, status: 'open' });
  let updated = 0;
  for (const alert of alerts) {
    alert.status = 'acknowledged';
    alert.acknowledgedBy = actor._id;
    alert.acknowledgedAt = new Date();
    await alert.save();
    emitAlert(alert, 'updated');
    updated += 1;
  }
  if (updated) {
    await recordAudit({
      user: actor,
      action: 'alert.bulk_acknowledged',
      category: 'alert',
      description: `Acknowledged ${updated} alerts`,
      targetType: 'alert',
      metadata: { count: updated },
      req,
    });
  }
  return { updated };
}

export async function autoResolveAlert(alert, reason = 'Condition cleared automatically.') {
  alert.status = 'resolved';
  alert.active = false;
  alert.resolvedAt = new Date();
  alert.resolutionNote = reason;
  await alert.save();
  emitAlert(alert, 'updated');
  return alert;
}

export async function resolveAlertsForArchivedDevice(device, actor, req) {
  const alerts = await Alert.find({ device: device._id, active: true });
  for (const alert of alerts) {
    alert.status = 'resolved';
    alert.active = false;
    alert.resolvedBy = actor?._id ?? null;
    alert.resolvedAt = new Date();
    alert.resolutionNote = 'Device was archived.';
    await alert.save();
    emitAlert(alert, 'updated');
  }
  if (alerts.length) {
    await recordAudit({
      user: actor,
      action: 'alert.resolved_by_archive',
      category: 'alert',
      description: `Resolved ${alerts.length} alerts because ${device.deviceId} was archived`,
      targetType: 'device',
      targetId: device._id,
      req,
    });
  }
}

export async function notifyAlertEscalation(alert) {
  await notifySystem({
    title: `Unresolved critical alert: ${alert.title}`,
    message: `The alert on ${alert.deviceName} remains active.`,
    severity: 'critical',
    type: 'alert',
    link: '/alerts',
    roles: ['super_admin', 'admin'],
  });
}
