import { AuditLog } from '../../models/AuditLog.js';
import { DeviceActivity } from '../../models/DeviceActivity.js';
import { logger } from '../../config/logger.js';

export async function recordAudit({
  user = null,
  action,
  category,
  description,
  targetType = '',
  targetId = '',
  metadata = {},
  req = null,
  actorEmail = null,
  actorRole = null,
}) {
  try {
    await AuditLog.create({
      actor: user?.id ?? user?._id ?? null,
      actorEmail: actorEmail ?? user?.email ?? 'system',
      actorRole: actorRole ?? user?.role ?? 'system',
      action,
      category,
      description,
      targetType,
      targetId: targetId ? String(targetId) : '',
      ip: req?.ip ?? '',
      userAgent: req?.get?.('user-agent')?.slice(0, 500) ?? '',
      metadata,
      requestId: req?.id ?? '',
    });
  } catch (error) {
    logger.error({ error: error.message, action, category }, 'Failed to write audit log');
  }
}

export async function recordDeviceActivity({
  device,
  action,
  description,
  actor = null,
  actorName = 'System',
  meta = {},
}) {
  try {
    await DeviceActivity.create({
      device: device._id ?? device.id ?? device,
      deviceKey: device.deviceId ?? device.deviceKey ?? '',
      action,
      description,
      actor: actor?.id ?? actor?._id ?? null,
      actorName,
      meta,
    });
  } catch (error) {
    logger.error({ error: error.message, action }, 'Failed to write device activity');
  }
}
