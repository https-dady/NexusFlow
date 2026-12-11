import mongoose from 'mongoose';
import os from 'node:os';
import { env } from '../../config/env.js';
import { Alert } from '../../models/Alert.js';
import { Device } from '../../models/Device.js';
import { Telemetry } from '../../models/Telemetry.js';
import { User } from '../../models/User.js';
import { getJobStatuses, getMqttStatus } from '../../runtime/state.js';
import { simulationSummary } from '../simulator/simulator.service.js';

export async function basicHealth() {
  const connected = mongoose.connection.readyState === 1;
  return {
    status: connected ? 'ok' : 'degraded',
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    version: '1.0.0',
  };
}

export async function readiness() {
  const startedAt = Date.now();
  let database = 'disconnected';
  try {
    if (mongoose.connection.readyState === 1) {
      await mongoose.connection.db.admin().ping();
      database = 'connected';
    }
  } catch {
    database = 'unreachable';
  }
  const ready = database === 'connected';
  return {
    ready,
    checks: {
      database,
      latencyMs: Date.now() - startedAt,
    },
    timestamp: new Date().toISOString(),
  };
}

export async function systemHealth(io) {
  const dbStart = Date.now();
  let ping = null;
  let dbError = null;
  try {
    ping = await mongoose.connection.db.admin().ping();
  } catch (error) {
    dbError = error.message;
  }
  const dbLatencyMs = Date.now() - dbStart;

  const [users, devices, activeAlerts, telemetryEstimate, simulations] = await Promise.all([
    User.countDocuments({}),
    Device.countDocuments({ archivedAt: null }),
    Alert.countDocuments({ active: true }),
    Telemetry.estimatedDocumentCount(),
    simulationSummary(),
  ]);

  const memory = process.memoryUsage();
  const dbConnected = mongoose.connection.readyState === 1;
  const status = dbConnected && !dbError ? 'healthy' : 'degraded';

  return {
    status,
    timestamp: new Date().toISOString(),
    version: '1.0.0',
    environment: env.NODE_ENV,
    process: {
      pid: process.pid,
      node: process.version,
      platform: `${os.type()} ${os.release()}`,
      uptimeSeconds: Math.round(process.uptime()),
      memory: {
        rssMb: Math.round(memory.rss / 1024 / 1024),
        heapUsedMb: Math.round(memory.heapUsed / 1024 / 1024),
        heapTotalMb: Math.round(memory.heapTotal / 1024 / 1024),
      },
      loadAverage: os.loadavg().map((value) => Number(value.toFixed(2))),
    },
    database: {
      status: dbConnected ? (dbError ? 'unreachable' : 'connected') : 'disconnected',
      name: mongoose.connection.name,
      latencyMs: dbLatencyMs,
      ping: ping?.ok === 1,
      error: dbError,
      counts: { users, devices, activeAlerts, telemetry: telemetryEstimate },
    },
    sockets: {
      connected: io?.engine?.clientsCount ?? 0,
    },
    jobs: getJobStatuses(),
    mqtt: getMqttStatus(),
    simulations: {
      active: simulations.active,
      states: simulations.states,
      runtime: simulations.runtime,
    },
    retention: {
      telemetryDays: env.TELEMETRY_RETENTION_DAYS,
      rollup1mDays: env.ROLLUP_1M_RETENTION_DAYS,
      rollup1hDays: env.ROLLUP_1H_RETENTION_DAYS,
    },
    config: {
      mqttEnabled: env.MQTT_ENABLED,
      emailConfigured: env.smtpConfigured,
      rateLimitEnabled: env.RATE_LIMIT_ENABLED,
      actuatorsEnabled: false,
    },
  };
}
