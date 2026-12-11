import { Router } from 'express';
import { asyncHandler } from '../utils/apiError.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { PERMISSIONS, ROLES, ROLE_LABELS, ROLE_MATRIX } from '../config/permissions.js';
import { settingsUpdateSchema } from '../validation/schemas.js';
import {
  getSettings,
  serializeSettings,
  updateSettings,
} from '../modules/settings/settings.service.js';
import { recordAudit } from '../modules/audit/audit.service.js';
import { env } from '../config/env.js';

const router = Router();
router.use(authenticate);

router.get(
  '/',
  authorize(PERMISSIONS.SETTINGS_READ),
  asyncHandler(async (_req, res) => {
    const settings = await getSettings();
    res.json({ settings: serializeSettings(settings) });
  })
);

router.patch(
  '/',
  authorize(PERMISSIONS.SETTINGS_WRITE),
  validate({ body: settingsUpdateSchema }),
  asyncHandler(async (req, res) => {
    const settings = await updateSettings(req.body, req.user._id);
    await recordAudit({
      user: req.user,
      action: 'settings.updated',
      category: 'settings',
      description: 'Updated system settings',
      targetType: 'settings',
      targetId: 'system',
      metadata: { fields: Object.keys(req.body) },
      req,
    });
    res.json({ settings: serializeSettings(settings) });
  })
);

router.get(
  '/reference',
  authorize(PERMISSIONS.SETTINGS_READ),
  asyncHandler(async (_req, res) => {
    res.json({
      roles: ROLES.map((role) => ({
        role,
        label: ROLE_LABELS[role],
        permissions: ROLE_MATRIX.find((entry) => entry.role === role)?.permissions ?? [],
      })),
      limits: {
        maxBackfillPoints: env.maxBackfillPoints,
        simulatorMinIntervalSec: env.simulatorMinIntervalSec,
        telemetryRetentionDays: env.TELEMETRY_RETENTION_DAYS,
        rollup1mRetentionDays: env.ROLLUP_1M_RETENTION_DAYS,
        rollup1hRetentionDays: env.ROLLUP_1H_RETENTION_DAYS,
        accessTokenTtlSeconds: env.accessTokenTtlSeconds,
        refreshTokenTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
      },
      integrations: {
        mqttEnabled: env.MQTT_ENABLED,
        mqttTopicPrefix: env.MQTT_TOPIC_PREFIX,
        emailConfigured: env.smtpConfigured,
        actuatorsEnabled: false,
      },
    });
  })
);

export default router;
