let ioInstance = null;
let unsubscribe = null;
const lastTelemetryEmit = new Map();

export function initPublisher(io) {
  ioInstance = io;
}

export function emitToRoom(room, event, payload) {
  ioInstance?.to(room).emit(event, payload);
}

export function emitToUser(userId, event, payload) {
  ioInstance?.to(`user:${userId}`).emit(event, payload);
}

export function emitToAll(event, payload) {
  ioInstance?.emit(event, payload);
}

export function emitTelemetry(device, telemetry) {
  if (!ioInstance) return;
  const key = device.deviceId ?? telemetry.deviceKey;
  const previous = lastTelemetryEmit.get(key) ?? 0;
  const now = Date.now();
  if (now - previous < 1000) return;
  lastTelemetryEmit.set(key, now);
  const payload = {
    deviceId: device.deviceId,
    id: String(device._id),
    timestamp: telemetry.ts,
    metrics: telemetry.metrics,
    quality: telemetry.quality,
    source: telemetry.meta?.source,
    backfill: Boolean(telemetry.backfill),
  };
  ioInstance.to(`device:${device.deviceId}`).emit('telemetry:new', payload);
  ioInstance.to('dashboard').emit('telemetry:new', payload);
}

export function emitDeviceStatus(device, reason = '') {
  if (!ioInstance) return;
  const payload = {
    id: String(device._id ?? device.id),
    deviceId: device.deviceId,
    name: device.name,
    status: device.status,
    health: device.health,
    lastSeenAt: device.lastSeenAt,
    lastTelemetryAt: device.lastTelemetryAt,
    reason,
  };
  ioInstance.to(`device:${device.deviceId}`).emit('device:status', payload);
  ioInstance.to('dashboard').emit('device:status', payload);
}

export function emitAlert(alert, mode = 'new') {
  if (!ioInstance) return;
  const payload = {
    id: String(alert._id ?? alert.id),
    deviceId: alert.deviceKey,
    deviceName: alert.deviceName,
    ruleName: alert.ruleName,
    severity: alert.severity,
    status: alert.status,
    title: alert.title,
    message: alert.message,
    occurrenceCount: alert.occurrenceCount,
    triggeredAt: alert.triggeredAt,
    readAt: alert.readAt,
    active: alert.active,
  };
  ioInstance.emit(mode === 'updated' ? 'alert:updated' : 'alert:new', payload);
  ioInstance.to('dashboard').emit('alert:summary:changed', payload);
}

export function emitAlertSummaryChanged() {
  if (!ioInstance) return;
  ioInstance.to('dashboard').emit('alert:summary:changed');
}

export function emitNotification(notification) {
  if (!ioInstance) return;
  const payload = {
    id: String(notification._id ?? notification.id),
    type: notification.type,
    title: notification.title,
    message: notification.message,
    severity: notification.severity,
    link: notification.link,
    readAt: notification.readAt,
    createdAt: notification.createdAt,
  };
  emitToUser(notification.recipient, 'notification:new', payload);
}

export function emitSimulation(run) {
  if (!ioInstance) return;
  emitToAll('simulation:status', {
    id: String(run._id ?? run.id),
    deviceId: run.deviceKey,
    state: run.state,
    generatedCount: run.generatedCount,
    intervalSec: run.intervalSec,
    lastError: run.lastError,
  });
}

export function emitAuthExpired(userId) {
  emitToUser(userId, 'auth:expired', { reason: 'SESSION_EXPIRED' });
}

export const publisher = {
  initPublisher,
  emitToRoom,
  emitToUser,
  emitToAll,
  emitTelemetry,
  emitDeviceStatus,
  emitAlert,
  emitAlertSummaryChanged,
  emitNotification,
  emitSimulation,
  emitAuthExpired,
};

export function setPublisherUnsubscribe(fn) {
  unsubscribe = fn;
}

export function getPublisherUnsubscribe() {
  return unsubscribe;
}
