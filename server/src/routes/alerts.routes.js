import { Router } from 'express';
import { asyncHandler } from '../utils/apiError.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { PERMISSIONS } from '../config/permissions.js';
import {
  alertsQuerySchema,
  bulkAcknowledgeSchema,
  resolveAlertSchema,
} from '../validation/schemas.js';
import {
  acknowledgeAlert,
  alertSummary,
  bulkAcknowledge,
  getAlert,
  listAlerts,
  resolveAlert,
} from '../modules/alerts/alerts.service.js';

const router = Router();
router.use(authenticate);

router.get(
  '/summary',
  authorize(PERMISSIONS.ALERTS_READ),
  asyncHandler(async (_req, res) => res.json(await alertSummary()))
);

router.get(
  '/',
  authorize(PERMISSIONS.ALERTS_READ),
  validate({ query: alertsQuerySchema }),
  asyncHandler(async (req, res) => res.json(await listAlerts(req.query)))
);

router.post(
  '/bulk-acknowledge',
  authorize(PERMISSIONS.ALERTS_ACT),
  validate({ body: bulkAcknowledgeSchema }),
  asyncHandler(async (req, res) => {
    res.json(await bulkAcknowledge(req.body.alertIds, req.user, req));
  })
);

router.get(
  '/:id',
  authorize(PERMISSIONS.ALERTS_READ),
  asyncHandler(async (req, res) => res.json({ alert: await getAlert(req.params.id) }))
);

router.post(
  '/:id/acknowledge',
  authorize(PERMISSIONS.ALERTS_ACT),
  asyncHandler(async (req, res) => {
    res.json({ alert: await acknowledgeAlert(req.params.id, req.user, req) });
  })
);

router.post(
  '/:id/resolve',
  authorize(PERMISSIONS.ALERTS_ACT),
  validate({ body: resolveAlertSchema }),
  asyncHandler(async (req, res) => {
    res.json({ alert: await resolveAlert(req.params.id, req.body.note, req.user, req) });
  })
);

export default router;
