import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { connectDatabase, disconnectDatabase } from './connect.js';
import { ensureIndexes, ensureSettings, ensureTelemetryCollection } from './bootstrap.js';
import { logger } from '../config/logger.js';
import { env } from '../config/env.js';
import { Alert } from '../models/Alert.js';
import { AuditLog } from '../models/AuditLog.js';
import { Device, defaultSensorsForType } from '../models/Device.js';
import { DeviceActivity } from '../models/DeviceActivity.js';
import { Notification } from '../models/Notification.js';
import { Rule } from '../models/Rule.js';
import { RuleExecution } from '../models/RuleExecution.js';
import { SimulationRun } from '../models/SimulationRun.js';
import { SimulationScenario } from '../models/SimulationScenario.js';
import { User } from '../models/User.js';
import { getSettings } from '../modules/settings/settings.service.js';
import { hashPassword } from '../utils/security.js';
import { generateBackfillEnvelopes } from '../modules/simulator/simulator.generator.js';
import { ingestEnvelopeBatch } from '../modules/telemetry/telemetry.service.js';
import { aggregateHourlyRollups } from '../modules/telemetry/rollup.service.js';

const DEMO_PASSWORD = process.env.SEED_DEMO_PASSWORD || 'NexusFlow!Demo2026';
const now = new Date();

const users = [
  {
    name: 'Priya Nair',
    email: 'administrator@nexusflow.local',
    role: 'admin',
    avatarColor: '#FD8549',
    timezone: 'Asia/Kolkata',
  },
  {
    name: 'Arjun Patel',
    email: 'operator@nexusflow.local',
    role: 'operator',
    avatarColor: '#FFC123',
    timezone: 'Asia/Kolkata',
  },
  {
    name: 'Leah Ortiz',
    email: 'viewer@nexusflow.local',
    role: 'viewer',
    avatarColor: '#DDBD72',
    timezone: 'UTC',
  },
];

const devices = [
  {
    deviceId: 'NF-ENV-1001',
    name: 'Cold Room A',
    type: 'temperature_humidity',
    source: 'simulated',
    description: 'Primary cold storage room for temperature-sensitive inventory.',
    location: { zone: 'Warehouse North', label: 'Cold Room A · Rack 4' },
    tags: ['cold-chain', 'warehouse', 'critical'],
  },
  {
    deviceId: 'NF-ENV-1002',
    name: 'Server Room',
    type: 'temperature_humidity',
    source: 'simulated',
    description: 'Edge server room environmental monitor.',
    location: { zone: 'HQ · Level 2', label: 'Server Room · North wall' },
    tags: ['it', 'environment'],
  },
  {
    deviceId: 'NF-PWR-2001',
    name: 'Main Feeder',
    type: 'energy_meter',
    source: 'simulated',
    description: 'Three-phase mains feeder for the assembly hall.',
    location: { zone: 'Assembly Hall', label: 'Main distribution board' },
    tags: ['energy', 'assembly'],
  },
  {
    deviceId: 'NF-PRS-3001',
    name: 'Boiler Line 1',
    type: 'pressure_sensor',
    source: 'simulated',
    description: 'Steam pressure sensor on boiler line one.',
    location: { zone: 'Utilities', label: 'Boiler room · Line 1' },
    tags: ['pressure', 'utilities'],
  },
  {
    deviceId: 'NF-AIR-4001',
    name: 'Assembly Air',
    type: 'air_quality',
    source: 'simulated',
    description: 'Indoor air quality monitor above the assembly floor.',
    location: { zone: 'Assembly Hall', label: 'Ceiling grid · Bay 2' },
    tags: ['air-quality', 'safety'],
  },
  {
    deviceId: 'NF-DEV-5001',
    name: 'Water Tank Level',
    type: 'custom',
    source: 'simulated',
    description: 'Custom telemetry node monitoring the reserve water tank.',
    location: { zone: 'Utilities', label: 'Reservoir compound' },
    tags: ['water', 'custom'],
  },
];

const scenarios = [
  {
    name: 'Standard telemetry stream',
    description: 'Balanced steady-state telemetry with occasional minor fluctuations.',
    intervalSec: 5,
    seed: 'nexusflow-standard',
    behavior: {
      anomalyChance: 0.008,
      sensorFailureChance: 0.001,
      offlineChance: 0.002,
      temperatureBias: 0,
      humidityBias: 0,
    },
    isTemplate: true,
  },
  {
    name: 'Heat wave stress test',
    description: 'Rising temperature bias that drives cooling rules and critical alerts.',
    intervalSec: 5,
    seed: 'nexusflow-heatwave',
    behavior: {
      anomalyChance: 0.02,
      sensorFailureChance: 0.002,
      offlineChance: 0,
      temperatureBias: 20,
      humidityBias: 6,
    },
    isTemplate: true,
  },
  {
    name: 'Sensor degradation',
    description: 'Intermittent sensor faults and missing readings for resilience testing.',
    intervalSec: 5,
    seed: 'nexusflow-degradation',
    behavior: {
      anomalyChance: 0,
      sensorFailureChance: 0.08,
      offlineChance: 0,
      temperatureBias: 0,
      humidityBias: 0,
    },
    isTemplate: true,
  },
  {
    name: 'Network instability',
    description: 'Short network interruptions to exercise health and offline handling.',
    intervalSec: 5,
    seed: 'nexusflow-network',
    behavior: {
      anomalyChance: 0,
      sensorFailureChance: 0,
      offlineChance: 0.12,
      temperatureBias: 0,
      humidityBias: 0,
    },
    isTemplate: true,
  },
  {
    name: 'Night shift baseline',
    description: 'Low-variance overnight baseline for quiet-period analytics.',
    intervalSec: 15,
    seed: 'nexusflow-night',
    behavior: {
      anomalyChance: 0,
      sensorFailureChance: 0,
      offlineChance: 0,
      temperatureBias: -2,
      humidityBias: 2,
    },
    isTemplate: false,
  },
];

const ruleDefinitions = [
  {
    name: 'Cold room overheating',
    description: 'Triggers when a cold-chain device temperature exceeds the safe threshold.',
    severity: 'critical',
    deviceSelector: { mode: 'type', deviceTypes: ['temperature_humidity'] },
    conditions: { logic: 'AND', items: [{ metric: 'temperature', operator: 'gt', value: 42 }] },
    actions: [
      {
        type: 'alert',
        roles: ['super_admin', 'admin', 'operator'],
        message: '{device} temperature reached {value}°C.',
      },
      { type: 'notify', roles: ['super_admin', 'admin', 'operator'] },
    ],
    cooldownSec: 120,
  },
  {
    name: 'Humidity out of range',
    description: 'Warns when humidity leaves the 30–70% operating band.',
    severity: 'warning',
    deviceSelector: { mode: 'type', deviceTypes: ['temperature_humidity', 'air_quality'] },
    conditions: {
      logic: 'OR',
      items: [
        { metric: 'humidity', operator: 'gt', value: 70 },
        { metric: 'humidity', operator: 'lt', value: 30 },
      ],
    },
    actions: [
      {
        type: 'alert',
        roles: ['admin', 'operator'],
        message: '{device} humidity is outside the operating range at {value}%.',
      },
      { type: 'notify', roles: ['admin', 'operator'] },
    ],
    cooldownSec: 600,
  },
  {
    name: 'Boiler pressure excursion',
    description: 'Critical when pressure leaves the 980–1040 hPa band.',
    severity: 'critical',
    deviceSelector: { mode: 'type', deviceTypes: ['pressure_sensor'] },
    conditions: {
      logic: 'AND',
      items: [{ metric: 'pressure', operator: 'outside', value: 980, value2: 1040 }],
    },
    actions: [
      {
        type: 'alert',
        roles: ['super_admin', 'admin', 'operator'],
        message: 'Boiler pressure excursion on {device}: {value} hPa.',
      },
      { type: 'notify', roles: ['super_admin', 'admin', 'operator'] },
    ],
    cooldownSec: 180,
  },
  {
    name: 'Air quality emergency',
    description: 'Critical when PM2.5 or CO₂ crosses the safety limit.',
    severity: 'critical',
    deviceSelector: { mode: 'type', deviceTypes: ['air_quality'] },
    conditions: {
      logic: 'OR',
      items: [
        { metric: 'pm25', operator: 'gt', value: 75 },
        { metric: 'co2', operator: 'gt', value: 1500 },
      ],
    },
    actions: [
      {
        type: 'alert',
        roles: ['super_admin', 'admin', 'operator'],
        message: 'Air quality emergency in {device}. Latest value {value}.',
      },
      { type: 'notify', roles: ['super_admin', 'admin', 'operator'] },
    ],
    cooldownSec: 300,
  },
  {
    name: 'Battery needs attention',
    description: 'Warns when any device battery drops below 15%.',
    severity: 'warning',
    deviceSelector: { mode: 'all', deviceIds: [], deviceTypes: [] },
    conditions: { logic: 'AND', items: [{ metric: 'battery', operator: 'lt', value: 15 }] },
    actions: [
      {
        type: 'alert',
        roles: ['admin', 'operator'],
        message: '{device} battery is low at {value}%.',
      },
      { type: 'notify', roles: ['admin', 'operator'] },
    ],
    cooldownSec: 1800,
  },
];

async function upsertUser(seedUser, passwordHash) {
  const existing = await User.findOne({ email: seedUser.email });
  if (existing) return existing;
  return User.create({
    ...seedUser,
    passwordHash,
    status: 'active',
    passwordChangedAt: now,
  });
}

async function ensureSuperAdmin() {
  const email = env.SEED_SUPERADMIN_EMAIL || 'admin@nexusflow.local';
  let superAdmin = await User.findOne({ email });
  if (superAdmin) return superAdmin;
  const passwordHash = await hashPassword(env.SEED_SUPERADMIN_PASSWORD || DEMO_PASSWORD);
  superAdmin = await User.create({
    name: env.SEED_SUPERADMIN_NAME || 'NexusFlow Admin',
    email,
    passwordHash,
    role: 'super_admin',
    status: 'active',
    avatarColor: '#000000',
    passwordChangedAt: now,
  });
  return superAdmin;
}

export async function seedDemoData() {
  await ensureSettings();
  await ensureTelemetryCollection();
  await ensureIndexes();

  const settings = await getSettings(true);
  const superAdmin = await ensureSuperAdmin();
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const [adminUser, operatorUser] = await Promise.all([
    upsertUser(users[0], passwordHash),
    upsertUser(users[1], passwordHash),
    upsertUser(users[2], passwordHash),
  ]);

  const deviceDocs = [];
  for (const definition of devices) {
    let device = await Device.findOne({ deviceId: definition.deviceId });
    if (!device) {
      device = await Device.create({
        ...definition,
        sensors: defaultSensorsForType(definition.type),
        firmware: 'sim-1.0.0',
        status: 'offline',
        health: { state: 'offline', score: 0, reasons: ['No telemetry received yet'] },
        createdBy: superAdmin._id,
      });
      await DeviceActivity.create({
        device: device._id,
        deviceKey: device.deviceId,
        action: 'device_created',
        description: `${device.name} was registered by the demo seed`,
        actorName: superAdmin.name,
      });
    }
    deviceDocs.push(device);
  }

  for (const scenario of scenarios) {
    await SimulationScenario.findOneAndUpdate(
      { name: scenario.name },
      {
        $setOnInsert: {
          ...scenario,
          createdBy: superAdmin._id,
          updatedBy: superAdmin._id,
        },
      },
      { upsert: true }
    );
  }

  for (const definition of ruleDefinitions) {
    await Rule.findOneAndUpdate(
      { name: definition.name },
      {
        $setOnInsert: {
          ...definition,
          enabled: true,
          createdBy: superAdmin._id,
          updatedBy: superAdmin._id,
        },
      },
      { upsert: true }
    );
  }

  const ruleMap = new Map(
    (await Rule.find({ name: { $in: ruleDefinitions.map((item) => item.name) } })).map((rule) => [
      rule.name,
      rule,
    ])
  );

  const scenarioMap = new Map(
    (await SimulationScenario.find({ isTemplate: true })).map((item) => [item.name, item])
  );

  let historyInserted = 0;
  for (const device of deviceDocs) {
    const existing = await Device.countDocuments({
      _id: device._id,
      lastTelemetryAt: { $ne: null },
    });
    if (existing) continue;
    const scenario =
      scenarioMap.get(
        device.type === 'temperature_humidity'
          ? 'Night shift baseline'
          : 'Standard telemetry stream'
      ) ?? scenarioMap.get('Standard telemetry stream');
    const monthFrom = new Date(now.getTime() - 29 * 86_400_000);
    const hourly = generateBackfillEnvelopes({
      device,
      scenario,
      seed: `seed-${device.deviceId}-month`,
      intervalSec: 3_600,
      from: monthFrom,
      to: now,
      maxPoints: 1000,
    });
    const daily = generateBackfillEnvelopes({
      device,
      scenario,
      seed: `seed-${device.deviceId}-day`,
      intervalSec: 300,
      from: new Date(now.getTime() - 24 * 3_600_000),
      to: now,
      maxPoints: 400,
    });
    const result = await ingestEnvelopeBatch(device, [...hourly, ...daily], { backfill: true });
    historyInserted += result.inserted;
    logger.info({ device: device.deviceId, points: result.inserted }, 'Seeded telemetry history');
  }

  if (historyInserted) {
    await aggregateHourlyRollups(new Date(now.getTime() - 30 * 86_400_000), now);
  }

  const [coldRoom, serverRoom, feeder, boiler, air, water] = deviceDocs;
  if (!(await Alert.exists({ dedupeKey: /^seed:/ }))) {
    const alertSeeds = [
      {
        device: coldRoom,
        severity: 'critical',
        status: 'open',
        title: 'Cold room overheating',
        message: 'Cold Room A temperature reached 46.3°C — above the 42°C critical limit.',
        metrics: { temperature: 46.3, humidity: 58.2 },
        occurrenceCount: 7,
        triggeredAt: new Date(now.getTime() - 42 * 60_000),
        lastObservedAt: new Date(now.getTime() - 2 * 60_000),
        dedupeKey: 'seed:cold-room',
      },
      {
        device: boiler,
        severity: 'critical',
        status: 'acknowledged',
        title: 'Boiler pressure excursion',
        message: 'Boiler Line 1 pressure is 1053.4 hPa, outside the 980–1040 hPa band.',
        metrics: { pressure: 1053.4, temperature: 31.6 },
        occurrenceCount: 3,
        triggeredAt: new Date(now.getTime() - 3 * 3_600_000),
        acknowledgedAt: new Date(now.getTime() - 2.6 * 3_600_000),
        acknowledgedBy: adminUser._id,
        lastObservedAt: new Date(now.getTime() - 11 * 60_000),
        dedupeKey: 'seed:boiler',
      },
      {
        device: air,
        severity: 'warning',
        status: 'open',
        title: 'Air quality emergency',
        message: 'Assembly Air CO₂ reached 1,612 ppm — above the 1,500 ppm safety limit.',
        metrics: { co2: 1612, pm25: 31.4 },
        occurrenceCount: 2,
        triggeredAt: new Date(now.getTime() - 7 * 3_600_000),
        lastObservedAt: new Date(now.getTime() - 6.4 * 3_600_000),
        dedupeKey: 'seed:air',
      },
      {
        device: feeder,
        severity: 'info',
        status: 'resolved',
        title: 'Humidity out of range',
        message: 'Humidity returned to the normal operating band after ventilation was adjusted.',
        metrics: { humidity: 74.2 },
        occurrenceCount: 11,
        triggeredAt: new Date(now.getTime() - 26 * 3_600_000),
        resolvedAt: new Date(now.getTime() - 24 * 3_600_000),
        resolvedBy: operatorUser._id,
        resolutionNote: 'Ventilation damper opened and humidity normalised.',
        active: false,
        dedupeKey: 'seed:humidity',
      },
      {
        device: water,
        severity: 'warning',
        status: 'resolved',
        title: 'Battery needs attention',
        message: 'Water Tank Level battery dropped to 12%.',
        metrics: { battery: 12 },
        occurrenceCount: 1,
        triggeredAt: new Date(now.getTime() - 30 * 3_600_000),
        resolvedAt: new Date(now.getTime() - 29 * 3_600_000),
        resolvedBy: adminUser._id,
        resolutionNote: 'Battery pack replaced during scheduled maintenance.',
        active: false,
        dedupeKey: 'seed:battery',
      },
    ];
    const createdAlerts = [];
    for (const seed of alertSeeds) {
      const alert = await Alert.create({
        rule: null,
        ruleName: seed.title,
        device: seed.device._id,
        deviceKey: seed.device.deviceId,
        deviceName: seed.device.name,
        severity: seed.severity,
        status: seed.status,
        active: seed.active ?? seed.status !== 'resolved',
        dedupeKey: seed.dedupeKey,
        title: seed.title,
        message: seed.message,
        metrics: seed.metrics,
        occurrenceCount: seed.occurrenceCount,
        triggeredAt: seed.triggeredAt,
        lastObservedAt: seed.lastObservedAt,
        acknowledgedAt: seed.acknowledgedAt ?? null,
        acknowledgedBy: seed.acknowledgedBy ?? null,
        resolvedAt: seed.resolvedAt ?? null,
        resolvedBy: seed.resolvedBy ?? null,
        resolutionNote: seed.resolutionNote ?? '',
        lastCountedAt: seed.lastObservedAt ?? seed.triggeredAt,
      });
      createdAlerts.push(alert);
      const rule = ruleMap.get(seed.title);
      if (!rule) continue;
      await RuleExecution.create({
        rule: rule._id,
        ruleName: rule.name,
        device: seed.device._id,
        deviceKey: seed.device.deviceId,
        status: 'triggered',
        severity: seed.severity,
        metrics: seed.metrics,
        conditionResults: [],
        message: seed.message,
        alert: alert._id,
        durationMs: 12,
      });
    }

    if (!(await Notification.exists({}))) {
      const recipients = [adminUser, operatorUser];
      await Notification.insertMany(
        createdAlerts
          .filter((alert) => alert.active)
          .flatMap((alert) =>
            recipients.map((user) => ({
              recipient: user._id,
              type: 'alert',
              title: `${alert.severity === 'critical' ? 'Critical' : 'Warning'}: ${alert.title}`,
              message: alert.message,
              severity: alert.severity,
              link: '/alerts',
              source: { device: alert.device, alert: alert._id },
              readAt: null,
            }))
          )
      );
    }
  }

  if (!(await AuditLog.exists({}))) {
    await AuditLog.insertMany([
      {
        actor: superAdmin._id,
        actorEmail: superAdmin.email,
        actorRole: 'super_admin',
        action: 'system.demo_seeded',
        category: 'system',
        description: 'Demo workspace seeded with devices, rules and telemetry',
        targetType: 'system',
        targetId: 'seed',
        ip: '127.0.0.1',
        metadata: { devices: deviceDocs.length, rules: ruleDefinitions.length },
      },
      {
        actor: adminUser._id,
        actorEmail: adminUser.email,
        actorRole: 'admin',
        action: 'device.updated',
        category: 'device',
        description: 'Updated Cold Room A sensor thresholds',
        targetType: 'device',
        targetId: String(coldRoom._id),
        ip: '127.0.0.1',
      },
      {
        actor: operatorUser._id,
        actorEmail: operatorUser.email,
        actorRole: 'operator',
        action: 'alert.acknowledged',
        category: 'alert',
        description: 'Acknowledged boiler pressure excursion',
        targetType: 'alert',
        ip: '127.0.0.1',
      },
    ]);
  }

  if (settings.simulatorEnabled && !(await SimulationRun.exists({ active: true }))) {
    const standard = scenarioMap.get('Standard telemetry stream');
    const heatwave = scenarioMap.get('Heat wave stress test');
    const starts = [
      { device: coldRoom, scenario: heatwave },
      { device: serverRoom, scenario: standard },
      { device: feeder, scenario: standard },
    ];
    for (const start of starts) {
      await SimulationRun.create({
        scenario: start.scenario._id,
        device: start.device._id,
        deviceKey: start.device.deviceId,
        state: 'running',
        active: true,
        seed: `seed-live-${start.device.deviceId}`,
        intervalSec: 5,
        startedAt: now,
        createdBy: superAdmin._id,
      });
    }
    logger.info('Queued three live simulation runs; they resume when the API starts.');
  }

  logger.info(
    {
      users: [
        `${superAdmin.email} (super admin)`,
        ...users.map((user) => `${user.email} (${user.role})`),
      ],
      devices: deviceDocs.length,
      rules: ruleDefinitions.length,
      scenarios: scenarios.length,
      points: historyInserted,
    },
    'Demo seed complete'
  );
  // eslint-disable-next-line no-console
  console.log(`
NexusFlow demo data is ready.

Super Admin : ${env.SEED_SUPERADMIN_EMAIL || 'admin@nexusflow.local'} / ${env.SEED_SUPERADMIN_PASSWORD || DEMO_PASSWORD}
Administrator: administrator@nexusflow.local / ${DEMO_PASSWORD}
Operator      : operator@nexusflow.local / ${DEMO_PASSWORD}
Viewer        : viewer@nexusflow.local / ${DEMO_PASSWORD}

Change these credentials before sharing the demo.
`);
}

async function main() {
  await connectDatabase();
  await seedDemoData();
  await disconnectDatabase();
}

const invokedDirectly =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (invokedDirectly) {
  main()
    .then(() => process.exit(0))
    .catch(async (error) => {
      logger.fatal({ err: error }, 'Demo seed failed');
      console.error(error);
      await disconnectDatabase().catch(() => {});
      process.exit(1);
    });
}
