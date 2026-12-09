import { Router } from 'express';
import { asyncHandler } from '../utils/apiError.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { PERMISSIONS } from '../config/permissions.js';
import {
  archiveDeviceSchema,
  createDeviceSchema,
  deviceOptionsQuerySchema,
  devicesQuerySchema,
  sensorsSchema,
  updateDeviceSchema,
} from '../validation/schemas.js';
import {
  archiveDevice,
  createDevice,
  getDeviceHealth,
  getDeviceOptions,
  getDeviceResponse,
  getTemplates,
  listDeviceActivity,
  listDevices,
  restoreDevice,
  updateDevice,
  updateSensors,
} from '../modules/devices/devices.service.js';
import { resolveAlertsForArchivedDevice } from '../modules/alerts/alerts.service.js';

const router = Router();
router.use(authenticate);

router.get(
  '/templates',
  authorize(PERMISSIONS.DEVICES_READ),
  asyncHandler(async (_req, res) => res.json(getTemplates()))
);

router.get(
  '/options',
  authorize(PERMISSIONS.DEVICES_READ),
  validate({ query: deviceOptionsQuerySchema }),
  asyncHandler(async (req, res) => res.json({ data: await getDeviceOptions(req.query) }))
);

router.get(
  '/',
  authorize(PERMISSIONS.DEVICES_READ),
  validate({ query: devicesQuerySchema }),
  asyncHandler(async (req, res) => res.json(await listDevices(req.query)))
);

router.post(
  '/',
  authorize(PERMISSIONS.DEVICES_WRITE),
  validate({ body: createDeviceSchema }),
  asyncHandler(async (req, res) => {
    const device = await createDevice(req.body, req.user, req);
    res.status(201).json({ device });
  })
);

router.get(
  '/:deviceId',
  authorize(PERMISSIONS.DEVICES_READ),
  asyncHandler(async (req, res) =>
    res.json({ device: await getDeviceResponse(req.params.deviceId) })
  )
);

router.patch(
  '/:deviceId',
  authorize(PERMISSIONS.DEVICES_WRITE),
  validate({ body: updateDeviceSchema }),
  asyncHandler(async (req, res) => {
    const device = await updateDevice(req.params.deviceId, req.body, req.user, req);
    res.json({ device });
  })
);

router.put(
  '/:deviceId/sensors',
  authorize(PERMISSIONS.DEVICES_WRITE),
  validate({ body: sensorsSchema }),
  asyncHandler(async (req, res) => {
    const device = await updateSensors(req.params.deviceId, req.body.sensors, req.user, req);
    res.json({ device });
  })
);

router.post(
  '/:deviceId/archive',
  authorize(PERMISSIONS.DEVICES_ARCHIVE),
  validate({ body: archiveDeviceSchema }),
  asyncHandler(async (req, res) => {
    const device = await archiveDevice(req.params.deviceId, req.body.confirmation, req.user, req);
    await resolveAlertsForArchivedDevice(device, req.user, req);
    res.json({ device });
  })
);

router.post(
  '/:deviceId/restore',
  authorize(PERMISSIONS.DEVICES_ARCHIVE),
  asyncHandler(async (req, res) => {
    const device = await restoreDevice(req.params.deviceId, req.user, req);
    res.json({ device });
  })
);

router.get(
  '/:deviceId/activity',
  authorize(PERMISSIONS.DEVICES_READ),
  asyncHandler(async (req, res) => {
    res.json(await listDeviceActivity(req.params.deviceId, req.query));
  })
);

router.get(
  '/:deviceId/health',
  authorize(PERMISSIONS.DEVICES_READ),
  asyncHandler(async (req, res) => {
    res.json(await getDeviceHealth(req.params.deviceId));
  })
);

export default router;
