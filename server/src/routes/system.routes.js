import { Router } from 'express';
import { asyncHandler } from '../utils/apiError.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { PERMISSIONS } from '../config/permissions.js';
import { systemHealth } from '../modules/system/system.service.js';
import { simulationRuntime } from '../modules/simulator/simulator.service.js';
import { getMqttStatus } from '../runtime/state.js';

const router = Router();
router.use(authenticate);

router.get(
  '/health',
  authorize(PERMISSIONS.DIAGNOSTICS_READ),
  asyncHandler(async (req, res) => {
    res.json(await systemHealth(req.app.get('io')));
  })
);

router.get(
  '/mqtt',
  authorize(PERMISSIONS.DIAGNOSTICS_READ),
  asyncHandler(async (_req, res) => {
    res.json({ mqtt: getMqttStatus(), runtime: simulationRuntime() });
  })
);

export default router;
