import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '..', '.env') });

const booleanFromEnv = (defaultValue) =>
  z.preprocess((value) => {
    if (value === undefined || value === '') return defaultValue;
    if (typeof value === 'boolean') return value;
    return ['true', '1', 'yes', 'on'].includes(String(value).toLowerCase());
  }, z.boolean());

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(5000),
  MONGODB_URI: z.string().default('mongodb://127.0.0.1:27017/nexusflow'),
  CLIENT_ORIGIN: z.string().default('http://localhost:5173,http://127.0.0.1:5173'),
  JWT_ACCESS_SECRET: z.string().optional(),
  ACCESS_TOKEN_TTL_MINUTES: z.coerce.number().int().min(5).max(60).default(15),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(30).default(7),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  TRUST_PROXY: booleanFromEnv(false),
  RATE_LIMIT_ENABLED: booleanFromEnv(true),
  REGISTRATION_ENABLED: booleanFromEnv(true),
  TELEMETRY_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  ROLLUP_1M_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(90),
  ROLLUP_1H_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(730),
  SIM_MIN_INTERVAL_SEC: z.coerce.number().int().min(1).max(60).default(2),
  SIM_MAX_BACKFILL_POINTS: z.coerce.number().int().min(10).max(20000).default(5000),
  MQTT_ENABLED: booleanFromEnv(false),
  MQTT_URL: z.string().default('mqtt://127.0.0.1:1883'),
  MQTT_USERNAME: z.string().optional().default(''),
  MQTT_PASSWORD: z.string().optional().default(''),
  MQTT_TOPIC_PREFIX: z.string().default('nexusflow/v1'),
  SMTP_HOST: z.string().optional().default(''),
  SMTP_PORT: z.coerce.number().int().positive().default(1025),
  SMTP_SECURE: booleanFromEnv(false),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  SMTP_FROM: z.string().default('NexusFlow <no-reply@nexusflow.local>'),
  SEED_SUPERADMIN_NAME: z.string().default('NexusFlow Admin'),
  SEED_SUPERADMIN_EMAIL: z.string().default('admin@nexusflow.local'),
  SEED_SUPERADMIN_PASSWORD: z.string().optional().default(''),
  AUTO_SEED_DEMO: booleanFromEnv(false),
  ACTUATORS_ENABLED: booleanFromEnv(false),
});

let parsed;
try {
  parsed = envSchema.parse(process.env);
} catch (error) {
  console.error('Invalid environment configuration', error.issues ?? error.message);
  throw error;
}

const isProduction = parsed.NODE_ENV === 'production';
const isTest = parsed.NODE_ENV === 'test';

if (isProduction) {
  if (!parsed.JWT_ACCESS_SECRET || parsed.JWT_ACCESS_SECRET.length < 32) {
    throw new Error('JWT_ACCESS_SECRET must be at least 32 characters in production.');
  }
  if (!process.env.MONGODB_URI) {
    throw new Error('MONGODB_URI is required in production.');
  }
  if (!process.env.SEED_SUPERADMIN_PASSWORD) {
    throw new Error(
      'SEED_SUPERADMIN_PASSWORD is required for the initial administrator in production.'
    );
  }
}

export const env = {
  ...parsed,
  isProduction,
  isTest,
  isDevelopment: parsed.NODE_ENV === 'development',
  jwtAccessSecret:
    parsed.JWT_ACCESS_SECRET ||
    (isTest
      ? 'test-access-secret-that-is-long-enough-for-tests'
      : 'dev-access-secret-change-me-before-deploying-123456'),
  clientOrigins: parsed.CLIENT_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
  cookieName: 'nf_rt',
  accessTokenTtlSeconds: parsed.ACCESS_TOKEN_TTL_MINUTES * 60,
  simulatorMinIntervalSec: parsed.SIM_MIN_INTERVAL_SEC,
  maxBackfillPoints: parsed.SIM_MAX_BACKFILL_POINTS,
  telemetryRetentionDays: isTest ? 30 : parsed.TELEMETRY_RETENTION_DAYS,
  actuatorsEnabled: false,
  smtpConfigured: Boolean(parsed.SMTP_HOST),
};

export const isEmailConfigured = () => Boolean(env.SMTP_HOST);
