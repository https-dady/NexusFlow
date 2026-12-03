import { z } from 'zod';
import { DEVICE_TYPES, SENSOR_TYPES } from '../models/Device.js';
import { ROLES } from '../config/permissions.js';

const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid identifier.');
const datetime = z.string().datetime({ offset: true });
const page = z.coerce.number().int().min(1).optional();
const limit = z.coerce.number().int().min(1).max(200).optional();
const search = z.string().trim().max(120).optional();
const password = z
  .string()
  .min(10, 'Password must be at least 10 characters.')
  .max(128, 'Password must be at most 128 characters.')
  .refine((value) => /[a-z]/.test(value), 'Include a lowercase letter.')
  .refine((value) => /[A-Z]/.test(value), 'Include an uppercase letter.')
  .refine((value) => /\d/.test(value), 'Include a number.');

export const registerSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().toLowerCase().email().max(254),
  password,
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(1).max(128),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
});

export const resetPasswordSchema = z.object({
  token: z.string().min(20).max(500),
  password,
});

export const acceptInviteSchema = z.object({
  token: z.string().min(20).max(500),
  name: z.string().trim().min(2).max(80).optional(),
  password,
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: password,
});

export const profileSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  timezone: z.string().trim().max(80).optional(),
  avatarColor: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i)
    .optional(),
});

export const preferencesSchema = z.object({
  alerts: z.boolean().optional(),
  deviceStatus: z.boolean().optional(),
  ruleExecution: z.boolean().optional(),
  system: z.boolean().optional(),
  emailAlerts: z.boolean().optional(),
  emailSeverity: z.enum(['warning', 'critical']).optional(),
});

export const usersQuerySchema = z.object({
  page,
  limit,
  role: z.enum(ROLES).optional(),
  status: z.enum(['active', 'suspended', 'invited']).optional(),
  search,
});

export const inviteUserSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().toLowerCase().email().max(254),
  role: z.enum(ROLES),
});

export const updateUserSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  role: z.enum(ROLES).optional(),
  status: z.enum(['active', 'suspended', 'invited']).optional(),
  timezone: z.string().trim().max(80).optional(),
});

const sensorSchema = z.object({
  key: z.string().regex(/^[a-z][a-zA-Z0-9_]{0,39}$/, 'Sensor keys start with a letter.'),
  label: z.string().trim().min(1).max(80),
  type: z.enum(SENSOR_TYPES),
  unit: z.string().max(20).optional(),
  min: z.coerce.number(),
  max: z.coerce.number(),
  precision: z.coerce.number().int().min(0).max(6).optional(),
  enabled: z.boolean().optional(),
  warnLow: z.coerce.number().nullable().optional(),
  warnHigh: z.coerce.number().nullable().optional(),
  criticalLow: z.coerce.number().nullable().optional(),
  criticalHigh: z.coerce.number().nullable().optional(),
  model: z
    .object({
      type: z.enum(['random_walk', 'sine', 'constant']).optional(),
      base: z.coerce.number().nullable().optional(),
      amplitude: z.coerce.number().nullable().optional(),
      noise: z.coerce.number().nullable().optional(),
    })
    .optional(),
});

const healthOverridesSchema = z.object({
  offlineAfterSec: z.coerce.number().int().min(10).max(86400).nullable().optional(),
  staleAfterSec: z.coerce.number().int().min(5).max(86400).nullable().optional(),
  batteryWarn: z.coerce.number().min(0).max(100).nullable().optional(),
  batteryCritical: z.coerce.number().min(0).max(100).nullable().optional(),
  rssiWarn: z.coerce.number().min(-150).max(0).nullable().optional(),
  rssiCritical: z.coerce.number().min(-150).max(0).nullable().optional(),
});

export const createDeviceSchema = z.object({
  name: z.string().trim().min(2).max(100),
  type: z.enum(DEVICE_TYPES),
  source: z.enum(['simulated', 'mqtt']).optional(),
  description: z.string().max(500).optional(),
  location: z
    .object({
      zone: z.string().trim().max(80).optional(),
      label: z.string().trim().max(120).optional(),
    })
    .optional(),
  firmware: z.string().max(80).optional(),
  tags: z.array(z.string().trim().max(40)).max(20).optional(),
  sensors: z.array(sensorSchema).min(1).max(30).optional(),
  healthOverrides: healthOverridesSchema.optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

export const updateDeviceSchema = createDeviceSchema.partial().extend({
  type: z.enum(DEVICE_TYPES).optional(),
});

export const sensorsSchema = z.object({
  sensors: z.array(sensorSchema).min(1).max(30),
});

export const archiveDeviceSchema = z.object({
  confirmation: z.string().trim().min(1).max(80),
});

export const devicesQuerySchema = z.object({
  page,
  limit,
  status: z.enum(['online', 'offline', 'warning', 'critical', 'maintenance']).optional(),
  type: z.enum(DEVICE_TYPES).optional(),
  source: z.enum(['simulated', 'mqtt']).optional(),
  zone: z.string().trim().max(80).optional(),
  search,
  includeArchived: z.enum(['true', 'false']).optional(),
  archived: z.enum(['true', 'false']).optional(),
  sort: z.string().max(40).optional(),
});

export const deviceOptionsQuerySchema = z.object({
  search,
});

const conditionSchema = z.object({
  metric: z.string().trim().min(1).max(50),
  operator: z.enum(['gt', 'gte', 'lt', 'lte', 'eq', 'neq', 'between', 'outside']),
  value: z.coerce.number(),
  value2: z.coerce.number().nullable().optional(),
});

const actionSchema = z.object({
  type: z.enum(['alert', 'notify']),
  roles: z.array(z.enum(ROLES)).max(4).optional(),
  message: z.string().max(500).optional(),
});

const ruleBody = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string().max(500).optional(),
  enabled: z.boolean().optional(),
  severity: z.enum(['info', 'warning', 'critical']).optional(),
  deviceSelector: z.object({
    mode: z.enum(['all', 'device', 'type']),
    deviceIds: z.array(objectId).max(100).optional(),
    deviceTypes: z.array(z.enum(DEVICE_TYPES)).max(10).optional(),
  }),
  conditions: z.object({
    logic: z.enum(['AND', 'OR']).optional(),
    items: z.array(conditionSchema).min(1).max(10),
  }),
  actions: z.array(actionSchema).min(1).max(5),
  cooldownSec: z.coerce.number().int().min(0).max(86400).optional(),
});

export const createRuleSchema = ruleBody;
export const updateRuleSchema = ruleBody.partial();
export const toggleRuleSchema = z.object({ enabled: z.boolean() });

export const rulesQuerySchema = z.object({
  page,
  limit,
  enabled: z.enum(['true', 'false']).optional(),
  severity: z.enum(['info', 'warning', 'critical']).optional(),
  search,
});

export const alertsQuerySchema = z.object({
  page,
  limit,
  status: z.enum(['open', 'acknowledged', 'resolved']).optional(),
  severity: z.enum(['info', 'warning', 'critical']).optional(),
  deviceId: z.string().trim().max(80).optional(),
  ruleId: objectId.optional(),
  search,
  active: z.enum(['true', 'false']).optional(),
  from: datetime.optional(),
  to: datetime.optional(),
});

export const resolveAlertSchema = z.object({
  note: z.string().trim().max(1000).optional(),
});

export const bulkAcknowledgeSchema = z.object({
  alertIds: z.array(objectId).min(1).max(100),
});

export const notificationsQuerySchema = z.object({
  page,
  limit,
  unread: z.enum(['true', 'false']).optional(),
  type: z.enum(['alert', 'device', 'rule', 'system', 'simulation']).optional(),
});

export const analyticsQuerySchema = z.object({
  range: z.enum(['24h', '3d', '7d', '30d']).optional(),
  from: datetime.optional(),
  to: datetime.optional(),
});

const scenarioBody = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string().max(500).optional(),
  intervalSec: z.coerce.number().min(2).max(3600).optional(),
  seed: z.string().trim().max(100).optional(),
  behavior: z
    .object({
      anomalyChance: z.coerce.number().min(0).max(1).optional(),
      sensorFailureChance: z.coerce.number().min(0).max(1).optional(),
      offlineChance: z.coerce.number().min(0).max(1).optional(),
      temperatureBias: z.coerce.number().min(-30).max(30).optional(),
      humidityBias: z.coerce.number().min(-50).max(50).optional(),
    })
    .optional(),
  sensorOverrides: z
    .array(
      z.object({
        key: z.string().trim().min(1).max(50),
        base: z.coerce.number().nullable().optional(),
        amplitude: z.coerce.number().nullable().optional(),
        noise: z.coerce.number().nullable().optional(),
      })
    )
    .max(30)
    .optional(),
});

export const createScenarioSchema = scenarioBody;
export const updateScenarioSchema = scenarioBody.partial();
export const startSimulationSchema = z.object({
  deviceId: z.string().trim().min(1).max(80),
  scenarioId: objectId.optional(),
  intervalSec: z.coerce.number().min(2).max(3600).optional(),
  seed: z.string().trim().max(100).optional(),
});
export const simulationControlsSchema = z.object({
  offline: z.boolean().optional(),
  durationSec: z.coerce.number().min(5).max(3600).optional(),
  sensorFailure: z
    .object({
      key: z.string().trim().min(1).max(50),
      durationSec: z.coerce.number().min(5).max(3600).optional(),
      reason: z.string().max(200).optional(),
    })
    .optional(),
  clearSensorFailures: z.boolean().optional(),
  anomaly: z
    .object({
      key: z.string().trim().min(1).max(50),
      value: z.coerce.number(),
      durationSec: z.coerce.number().min(5).max(3600).optional(),
    })
    .optional(),
  clearAnomalies: z.boolean().optional(),
  bias: z.record(z.string(), z.number()).optional(),
});
export const backfillSchema = z.object({
  deviceId: z.string().trim().min(1).max(80),
  scenarioId: objectId.optional(),
  intervalSec: z.coerce.number().min(2).max(3600).optional(),
  seed: z.string().trim().max(100).optional(),
  from: datetime.optional(),
  to: datetime.optional(),
});

export const settingsUpdateSchema = z.object({
  orgName: z.string().trim().min(1).max(100).optional(),
  timezone: z.string().trim().max(80).optional(),
  registrationEnabled: z.boolean().optional(),
  simulatorEnabled: z.boolean().optional(),
  telemetryRetentionDays: z.coerce.number().int().min(1).max(365).optional(),
  health: z
    .object({
      offlineAfterSec: z.coerce.number().int().min(10).max(86400).optional(),
      staleAfterSec: z.coerce.number().int().min(5).max(86400).optional(),
      batteryWarn: z.coerce.number().min(0).max(100).optional(),
      batteryCritical: z.coerce.number().min(0).max(100).optional(),
      rssiWarn: z.coerce.number().min(-150).max(0).optional(),
      rssiCritical: z.coerce.number().min(-150).max(0).optional(),
    })
    .optional(),
  simulation: z
    .object({
      defaultIntervalSec: z.coerce.number().min(2).max(3600).optional(),
      autoResume: z.boolean().optional(),
    })
    .optional(),
  deviceDefaults: z
    .object({
      type: z.enum(DEVICE_TYPES).optional(),
      zone: z.string().trim().max(80).optional(),
    })
    .optional(),
});

export const logsQuerySchema = z.object({
  page,
  limit,
  category: z
    .enum([
      'auth',
      'device',
      'rule',
      'alert',
      'simulation',
      'settings',
      'user',
      'report',
      'system',
      'security',
    ])
    .optional(),
  action: z.string().trim().max(100).optional(),
  actor: z.string().trim().max(100).optional(),
  search,
  from: datetime.optional(),
  to: datetime.optional(),
});

export const executionsQuerySchema = z.object({
  page,
  limit,
  status: z.enum(['triggered', 'suppressed', 'error']).optional(),
  ruleId: objectId.optional(),
  deviceId: z.string().trim().max(80).optional(),
  from: datetime.optional(),
  to: datetime.optional(),
});

export const activityQuerySchema = z.object({
  page,
  limit,
  deviceId: z.string().trim().max(80).optional(),
  action: z.string().trim().max(80).optional(),
  from: datetime.optional(),
  to: datetime.optional(),
});

export const reportQuerySchema = z.object({
  from: datetime.optional(),
  to: datetime.optional(),
  deviceIds: z.string().trim().max(2000).optional(),
  status: z.string().trim().max(40).optional(),
  severity: z.string().trim().max(40).optional(),
  category: z.string().trim().max(40).optional(),
  search,
  resolution: z.enum(['auto', 'raw', '1m', '1h']).optional(),
});

export const telemetryIngestSchema = z.object({
  schemaVersion: z.coerce.number().optional(),
  deviceId: z.string().trim().min(3).max(80),
  source: z.enum(['simulator', 'mqtt']).optional(),
  ts: z.union([z.string(), z.date()]).optional(),
  readings: z.record(z.string().max(50), z.number().finite()),
  quality: z.record(z.string().max(50), z.string().max(20)).optional(),
  seq: z.coerce.number().int().min(0).optional(),
  meta: z.record(z.string(), z.unknown()).optional(),
});

export const latestTelemetryQuerySchema = z.object({
  deviceIds: z.string().trim().max(2000).optional(),
});

export const telemetryQuerySchema = z.object({
  deviceIds: z.string().trim().max(2000).optional(),
  from: datetime.optional(),
  to: datetime.optional(),
  resolution: z.enum(['auto', 'raw', '1m', '1h']).optional(),
  metrics: z.string().trim().max(500).optional(),
  limit: z.coerce.number().int().min(1).max(5000).optional(),
});

export const reportTypes = [
  'telemetry',
  'alerts',
  'devices',
  'rules',
  'audit',
  'executions',
  'activity',
];
