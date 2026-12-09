import { Router } from 'express';
import { asyncHandler, ApiError } from '../utils/apiError.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { PERMISSIONS } from '../config/permissions.js';
import { ingestLimiter } from '../middleware/rateLimit.middleware.js';
import {
  latestTelemetryQuerySchema,
  telemetryIngestSchema,
  telemetryQuerySchema,
} from '../validation/schemas.js';
import {
  getDeviceTelemetry,
  ingestTelemetry,
  latestTelemetryForDevices,
  queryTelemetry,
  resolveDevices,
} from '../modules/telemetry/telemetry.service.js';
import { parseDeviceIdList } from '../modules/telemetry/telemetry.schema.js';
import { flattenTelemetryPoints } from '../modules/telemetry/telemetry.service.js';
import { toCsv } from '../utils/helpers.js';
import { recordAudit } from '../modules/audit/audit.service.js';

const router = Router();
router.use(authenticate);

router.get(
  '/',
  authorize(PERMISSIONS.TELEMETRY_READ),
  validate({ query: telemetryQuerySchema }),
  asyncHandler(async (req, res) => {
    res.json(await queryTelemetry(req.query));
  })
);

router.get(
  '/latest',
  authorize(PERMISSIONS.TELEMETRY_READ),
  validate({ query: latestTelemetryQuerySchema }),
  asyncHandler(async (req, res) => {
    const identifiers = parseDeviceIdList(req.query.deviceIds);
    const devices = await resolveDevices(identifiers);
    const latest = await latestTelemetryForDevices(devices.map((device) => device._id));
    res.json({
      data: devices.map((device) => {
        const point = latest.get(String(device._id));
        return {
          id: String(device._id),
          deviceId: device.deviceId,
          name: device.name,
          ts: point?.ts ?? null,
          metrics: point?.metrics ?? {},
          quality: point?.quality ?? {},
        };
      }),
    });
  })
);

router.get(
  '/export',
  authorize(PERMISSIONS.REPORTS_EXPORT),
  validate({ query: telemetryQuerySchema }),
  asyncHandler(async (req, res) => {
    const result = await queryTelemetry({ ...req.query, limit: 5000 });
    if (!result.points.length) throw ApiError.badRequest('No telemetry matches this export.');
    const { headers, rows } = flattenTelemetryPoints(result.points);
    const csv = toCsv(headers, rows);
    await recordAudit({
      user: req.user,
      action: 'report.exported',
      category: 'report',
      description: `Exported ${rows.length} telemetry rows`,
      targetType: 'telemetry',
      metadata: { resolution: result.resolution, rows: rows.length },
      req,
    });
    const filename = `nexusflow-telemetry-${new Date().toISOString().slice(0, 10)}.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(`\uFEFF${csv}`);
  })
);

router.get(
  '/device/:deviceId',
  authorize(PERMISSIONS.TELEMETRY_READ),
  validate({ query: telemetryQuerySchema }),
  asyncHandler(async (req, res) => {
    res.json(await getDeviceTelemetry(req.params.deviceId, req.query));
  })
);

router.post(
  '/ingest',
  ingestLimiter,
  authorize(PERMISSIONS.DEVICES_WRITE),
  validate({ body: telemetryIngestSchema }),
  asyncHandler(async (req, res) => {
    const result = await ingestTelemetry(req.body, { evaluateRules: true });
    res.status(202).json({
      accepted: true,
      deviceId: result.device.deviceId,
      ts: result.telemetry.ts,
      quality: result.telemetry.quality,
      health: result.health,
    });
  })
);

export default router;
