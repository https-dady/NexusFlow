import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { User } from '../models/User.js';
import { hashPassword } from '../utils/security.js';
import { getSettings } from '../modules/settings/settings.service.js';
import {
  AccountToken,
  Alert,
  AuditLog,
  Device,
  DeviceActivity,
  DeviceStatusHistory,
  JobLock,
  Notification,
  Rule,
  RuleExecution,
  Session,
  SimulationRun,
  SimulationScenario,
  SystemSettings,
  TelemetryRollup,
} from '../models/index.js';

const telemetryCollection = () => mongoose.connection.db.collection('telemetry');

export async function ensureTelemetryCollection() {
  const db = mongoose.connection.db;
  const exists = await db.listCollections({ name: 'telemetry' }).hasNext();
  if (!exists) {
    await db.createCollection('telemetry', {
      timeseries: {
        timeField: 'ts',
        metaField: 'meta',
        granularity: 'seconds',
      },
    });
    logger.info('Created telemetry time-series collection');
  }

  const collection = telemetryCollection();
  await collection.createIndex({ 'meta.device': 1, ts: -1 }, { name: 'telemetry_device_ts' });

  const settings = await getSettings();
  await syncTelemetryRetention(settings.telemetryRetentionDays);
}

export async function syncTelemetryRetention(days) {
  const seconds = Math.max(1, Number(days) || 30) * 86400;
  const collection = telemetryCollection();
  let indexes = [];
  try {
    indexes = await collection.indexes();
  } catch (error) {
    if (error.codeName !== 'NamespaceNotFound') throw error;
  }
  const existing = indexes.find((index) => index.name === 'telemetry_ttl');
  if (existing && existing.expireAfterSeconds === seconds) return;
  if (existing) {
    await collection.dropIndex('telemetry_ttl');
  }
  await collection.createIndex(
    { ts: 1 },
    {
      expireAfterSeconds: seconds,
      name: 'telemetry_ttl',
      partialFilterExpression: { 'meta.device': { $exists: true } },
    }
  );
  logger.info({ retentionDays: days }, 'Telemetry retention index synchronized');
}

export async function ensureIndexes() {
  const models = [
    User,
    Session,
    AccountToken,
    Device,
    TelemetryRollup,
    Rule,
    RuleExecution,
    Alert,
    Notification,
    DeviceActivity,
    DeviceStatusHistory,
    AuditLog,
    SimulationScenario,
    SimulationRun,
    SystemSettings,
    JobLock,
  ];
  for (const model of models) {
    try {
      await model.createIndexes();
    } catch (error) {
      logger.warn({ model: model.modelName, error: error.message }, 'Index creation failed');
    }
  }
}

export async function ensureSettings() {
  const existing = await SystemSettings.findOne({ key: 'system' });
  if (!existing) {
    await SystemSettings.create({
      key: 'system',
      registrationEnabled: env.REGISTRATION_ENABLED,
    });
    logger.info('Created default system settings');
  }
}

export async function ensureSuperAdmin() {
  if (!env.SEED_SUPERADMIN_EMAIL || !env.SEED_SUPERADMIN_PASSWORD) return;
  const email = env.SEED_SUPERADMIN_EMAIL.toLowerCase().trim();
  const existing = await User.findOne({ email });
  if (existing) return;
  const passwordHash = await hashPassword(env.SEED_SUPERADMIN_PASSWORD);
  await User.create({
    name: env.SEED_SUPERADMIN_NAME,
    email,
    passwordHash,
    role: 'super_admin',
    status: 'active',
    passwordChangedAt: new Date(),
  });
  logger.info({ email }, 'Initial super administrator created');
}

export async function initializeDatabase() {
  await ensureSettings();
  await ensureTelemetryCollection();
  await ensureIndexes();
  await ensureSuperAdmin();
}
