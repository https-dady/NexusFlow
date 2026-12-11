import { Router } from 'express';
import { asyncHandler } from '../utils/apiError.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { PERMISSIONS } from '../config/permissions.js';
import { analyticsQuerySchema } from '../validation/schemas.js';
import { analyticsOverview, deviceUsage } from '../modules/analytics/analytics.service.js';
import { dashboardOverview } from '../modules/analytics/dashboard.service.js';

const router = Router();
router.use(authenticate);

router.get(
  '/overview',
  authorize(PERMISSIONS.DASHBOARD_VIEW),
  asyncHandler(async (_req, res) => res.json(await dashboardOverview()))
);

export default router;

export const analyticsRouter = Router();
analyticsRouter.use(authenticate);

analyticsRouter.get(
  '/overview',
  authorize(PERMISSIONS.ANALYTICS_READ),
  validate({ query: analyticsQuerySchema }),
  asyncHandler(async (req, res) => res.json(await analyticsOverview(req.query)))
);

analyticsRouter.get(
  '/devices',
  authorize(PERMISSIONS.ANALYTICS_READ),
  validate({ query: analyticsQuerySchema }),
  asyncHandler(async (req, res) => res.json({ data: await deviceUsage(req.query) }))
);
