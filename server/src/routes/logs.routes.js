import { Router } from 'express';
import { asyncHandler } from '../utils/apiError.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { PERMISSIONS } from '../config/permissions.js';
import {
  activityQuerySchema,
  executionsQuerySchema,
  logsQuerySchema,
} from '../validation/schemas.js';
import {
  listAuditLogs,
  listDeviceActivity,
  listRuleExecutions,
  logSummary,
} from '../modules/logs/logs.service.js';

const router = Router();
router.use(authenticate);

router.get(
  '/summary',
  authorize(PERMISSIONS.LOGS_READ),
  asyncHandler(async (_req, res) => res.json(await logSummary()))
);

router.get(
  '/audit',
  authorize(PERMISSIONS.LOGS_AUDIT),
  validate({ query: logsQuerySchema }),
  asyncHandler(async (req, res) => res.json(await listAuditLogs(req.query)))
);

router.get(
  '/executions',
  authorize(PERMISSIONS.LOGS_READ),
  validate({ query: executionsQuerySchema }),
  asyncHandler(async (req, res) => res.json(await listRuleExecutions(req.query)))
);

router.get(
  '/activity',
  authorize(PERMISSIONS.LOGS_READ),
  validate({ query: activityQuerySchema }),
  asyncHandler(async (req, res) => res.json(await listDeviceActivity(req.query)))
);

export default router;
