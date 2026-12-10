import { Router } from 'express';
import { asyncHandler } from '../utils/apiError.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { PERMISSIONS } from '../config/permissions.js';
import {
  backfillSchema,
  createScenarioSchema,
  simulationControlsSchema,
  startSimulationSchema,
  updateScenarioSchema,
} from '../validation/schemas.js';
import {
  archiveScenario,
  createScenario,
  duplicateScenario,
  getScenario,
  listRuns,
  listScenarios,
  pauseSimulation,
  recoverSimulations,
  resumeSimulation,
  runBackfill,
  simulationSummary,
  startSimulation,
  stopSimulation,
  updateScenario,
  updateSimulationControls,
} from '../modules/simulator/simulator.service.js';

const router = Router();
router.use(authenticate);

router.get(
  '/scenarios',
  authorize(PERMISSIONS.SIMULATOR_MANAGE),
  asyncHandler(async (req, res) => res.json(await listScenarios(req.query)))
);

router.post(
  '/scenarios',
  authorize(PERMISSIONS.SIMULATOR_MANAGE),
  validate({ body: createScenarioSchema }),
  asyncHandler(async (req, res) => {
    res.status(201).json({ scenario: await createScenario(req.body, req.user, req) });
  })
);

router.get(
  '/scenarios/:id',
  authorize(PERMISSIONS.SIMULATOR_MANAGE),
  asyncHandler(async (req, res) => res.json({ scenario: await getScenario(req.params.id) }))
);

router.patch(
  '/scenarios/:id',
  authorize(PERMISSIONS.SIMULATOR_MANAGE),
  validate({ body: updateScenarioSchema }),
  asyncHandler(async (req, res) => {
    res.json({ scenario: await updateScenario(req.params.id, req.body, req.user, req) });
  })
);

router.post(
  '/scenarios/:id/duplicate',
  authorize(PERMISSIONS.SIMULATOR_MANAGE),
  asyncHandler(async (req, res) => {
    res.status(201).json({ scenario: await duplicateScenario(req.params.id, req.user, req) });
  })
);

router.delete(
  '/scenarios/:id',
  authorize(PERMISSIONS.SIMULATOR_MANAGE),
  asyncHandler(async (req, res) => {
    res.json(await archiveScenario(req.params.id, req.user, req));
  })
);

router.get(
  '/runs',
  authorize(PERMISSIONS.SIMULATOR_MANAGE),
  asyncHandler(async (req, res) => res.json(await listRuns(req.query)))
);

router.post(
  '/runs/start',
  authorize(PERMISSIONS.SIMULATOR_MANAGE),
  validate({ body: startSimulationSchema }),
  asyncHandler(async (req, res) => {
    res.status(201).json({ run: await startSimulation(req.body, req.user, req) });
  })
);

router.post(
  '/runs/:id/pause',
  authorize(PERMISSIONS.SIMULATOR_MANAGE),
  asyncHandler(async (req, res) => {
    res.json({ run: await pauseSimulation(req.params.id, req.user, req) });
  })
);

router.post(
  '/runs/:id/resume',
  authorize(PERMISSIONS.SIMULATOR_MANAGE),
  asyncHandler(async (req, res) => {
    res.json({ run: await resumeSimulation(req.params.id, req.user, req) });
  })
);

router.post(
  '/runs/:id/stop',
  authorize(PERMISSIONS.SIMULATOR_MANAGE),
  asyncHandler(async (req, res) => {
    res.json({ run: await stopSimulation(req.params.id, req.user, req) });
  })
);

router.patch(
  '/runs/:id/controls',
  authorize(PERMISSIONS.SIMULATOR_MANAGE),
  validate({ body: simulationControlsSchema }),
  asyncHandler(async (req, res) => {
    res.json({ run: await updateSimulationControls(req.params.id, req.body, req.user, req) });
  })
);

router.post(
  '/backfill',
  authorize(PERMISSIONS.SIMULATOR_MANAGE),
  validate({ body: backfillSchema }),
  asyncHandler(async (req, res) => {
    res.status(201).json(await runBackfill(req.body, req.user, req));
  })
);

router.get(
  '/summary',
  authorize(PERMISSIONS.SIMULATOR_MANAGE),
  asyncHandler(async (_req, res) => res.json(await simulationSummary()))
);

router.post(
  '/recover',
  authorize(PERMISSIONS.SIMULATOR_MANAGE),
  asyncHandler(async (_req, res) => {
    await recoverSimulations();
    res.json({ success: true, runtime: await simulationSummary() });
  })
);

export default router;
