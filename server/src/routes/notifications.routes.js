import { Router } from 'express';
import { asyncHandler, ApiError } from '../utils/apiError.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { PERMISSIONS } from '../config/permissions.js';
import { notificationsQuerySchema } from '../validation/schemas.js';
import {
  clearReadNotifications,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  unreadNotificationCount,
} from '../modules/notifications/notifications.service.js';

const router = Router();
router.use(authenticate);

router.get(
  '/',
  authorize(PERMISSIONS.NOTIFICATIONS_READ),
  validate({ query: notificationsQuerySchema }),
  asyncHandler(async (req, res) => {
    res.json(await listNotifications(req.user._id, req.query));
  })
);

router.get(
  '/unread-count',
  authorize(PERMISSIONS.NOTIFICATIONS_READ),
  asyncHandler(async (req, res) => {
    res.json({ unread: await unreadNotificationCount(req.user._id) });
  })
);

router.post(
  '/read-all',
  authorize(PERMISSIONS.NOTIFICATIONS_READ),
  asyncHandler(async (req, res) => {
    res.json(await markAllNotificationsRead(req.user._id));
  })
);

router.delete(
  '/read',
  authorize(PERMISSIONS.NOTIFICATIONS_READ),
  asyncHandler(async (req, res) => {
    res.json(await clearReadNotifications(req.user._id));
  })
);

router.patch(
  '/:id/read',
  authorize(PERMISSIONS.NOTIFICATIONS_READ),
  asyncHandler(async (req, res) => {
    const result = await markNotificationRead(req.user._id, req.params.id);
    if (!result) throw ApiError.notFound('Notification not found.');
    res.json(result);
  })
);

export default router;
