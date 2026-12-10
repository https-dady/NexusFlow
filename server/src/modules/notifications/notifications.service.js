import { Notification } from '../../models/Notification.js';
import { User } from '../../models/User.js';
import { emitNotification, emitToUser } from '../../sockets/publisher.js';
import { sendAlertEmail } from '../auth/email.service.js';
import { logger } from '../../config/logger.js';
import { parsePagination, paginated } from '../../utils/helpers.js';

const severityRank = { info: 0, warning: 1, critical: 2 };

export async function createNotificationsForUsers(users, payload) {
  if (!users.length) return [];
  const docs = users.map((user) => ({
    recipient: user._id,
    type: payload.type ?? 'system',
    title: payload.title,
    message: payload.message,
    severity: payload.severity ?? 'info',
    link: payload.link ?? '',
    source: payload.source ?? {},
  }));
  const notifications = await Notification.insertMany(docs, { ordered: false });
  for (const notification of notifications) emitNotification(notification);
  return notifications;
}

export async function notifyAlert(alert, { roles = [], email = true } = {}) {
  const roleFilter = roles.length
    ? { role: { $in: roles } }
    : { role: { $in: ['super_admin', 'admin', 'operator', 'viewer'] } };
  const users = await User.find({
    ...roleFilter,
    status: 'active',
    'preferences.alerts': { $ne: false },
  })
    .select('email name role preferences')
    .limit(200)
    .lean();

  const notifications = await createNotificationsForUsers(users, {
    type: 'alert',
    title: `${alert.severity === 'critical' ? 'Critical' : alert.severity === 'warning' ? 'Warning' : 'Notice'}: ${alert.title}`,
    message: alert.message,
    severity: alert.severity,
    link: `/alerts`,
    source: { device: alert.device, rule: alert.rule, alert: alert._id },
  });

  if (email) {
    const threshold = severityRank[alert.severity] ?? 0;
    for (const user of users) {
      const preferences = user.preferences ?? {};
      if (!preferences.emailAlerts) continue;
      if (threshold < (severityRank[preferences.emailSeverity ?? 'critical'] ?? 2)) continue;
      sendAlertEmail(user, alert).catch((error) => {
        logger.warn({ error: error.message, user: user.email }, 'Alert email failed');
      });
    }
  }
  return notifications;
}

export async function notifySystem({
  title,
  message,
  severity = 'info',
  type = 'system',
  link = '',
  roles = [],
  source = {},
}) {
  const roleFilter = roles.length
    ? { role: { $in: roles } }
    : { role: { $in: ['super_admin', 'admin', 'operator', 'viewer'] } };
  const users = await User.find({
    ...roleFilter,
    status: 'active',
    'preferences.system': { $ne: false },
  })
    .select('_id')
    .limit(200)
    .lean();
  return createNotificationsForUsers(users, { title, message, severity, type, link, source });
}

export async function notifyUser(userId, payload) {
  const notification = await Notification.create({ recipient: userId, ...payload });
  emitNotification(notification);
  return notification;
}

export async function listNotifications(userId, query = {}) {
  const { page, limit, skip } = parsePagination(query, {
    limit: 20,
    allowedSort: ['createdAt'],
    sort: '-createdAt',
  });
  const filter = { recipient: userId };
  if (query.unread === 'true') filter.readAt = null;
  if (query.type) filter.type = query.type;
  const [notifications, total, unread] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments({ recipient: userId, readAt: null }),
  ]);
  return {
    ...paginated(
      notifications.map((notification) => ({
        ...notification,
        id: String(notification._id),
        _id: undefined,
      })),
      total,
      { page, limit }
    ),
    unread,
  };
}

export async function unreadNotificationCount(userId) {
  return Notification.countDocuments({ recipient: userId, readAt: null });
}

export async function markNotificationRead(userId, notificationId) {
  const notification = await Notification.findOneAndUpdate(
    { _id: notificationId, recipient: userId, readAt: null },
    { $set: { readAt: new Date() } },
    { returnDocument: 'after' }
  );
  if (!notification) return null;
  emitToUser(userId, 'notification:read', { id: String(notification._id) });
  return { id: String(notification._id), readAt: notification.readAt };
}

export async function markAllNotificationsRead(userId) {
  const result = await Notification.updateMany(
    { recipient: userId, readAt: null },
    { $set: { readAt: new Date() } }
  );
  emitToUser(userId, 'notification:read_all', { count: result.modifiedCount });
  return { updated: result.modifiedCount };
}

export async function clearReadNotifications(userId) {
  const result = await Notification.deleteMany({ recipient: userId, readAt: { $ne: null } });
  return { deleted: result.deletedCount };
}
