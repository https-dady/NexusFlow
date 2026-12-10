import crypto from 'node:crypto';
import os from 'node:os';
import { logger } from '../config/logger.js';
import { JobLock } from '../models/JobLock.js';
import { Device } from '../models/Device.js';
import { applyHealth } from '../modules/devices/health.service.js';
import { aggregateHourlyRollups } from '../modules/telemetry/rollup.service.js';
import { getJobStatuses, setJobStatus } from '../runtime/state.js';

const OWNER = `${os.hostname()}:${process.pid}:${crypto.randomBytes(4).toString('hex')}`;
let timers = [];
let started = false;

const statusFor = (name) => getJobStatuses().find((job) => job.name === name);

async function acquireLock(name, ttlSeconds) {
  const now = new Date();
  const leaseUntil = new Date(now.getTime() + ttlSeconds * 1000);
  let lock = await JobLock.findOne({ name });
  if (!lock) {
    try {
      await JobLock.create({ name, owner: OWNER, leaseUntil, heartbeatAt: now });
      return true;
    } catch (error) {
      if (error.code !== 11000) throw error;
      lock = await JobLock.findOne({ name });
    }
  }
  if (!lock) return false;
  if (lock.owner !== OWNER && new Date(lock.leaseUntil).getTime() > now.getTime()) {
    return false;
  }
  const result = await JobLock.updateOne(
    { _id: lock._id },
    { $set: { owner: OWNER, leaseUntil, heartbeatAt: now } }
  );
  return result.modifiedCount === 1;
}

async function releaseLock(name) {
  await JobLock.updateOne({ name, owner: OWNER }, { $set: { leaseUntil: new Date(0) } }).catch(
    () => {}
  );
}

async function withJobLock(name, ttlSeconds, fn) {
  let acquired = false;
  try {
    acquired = await acquireLock(name, ttlSeconds);
  } catch (error) {
    logger.error({ error: error.message, job: name }, 'Job lock acquisition failed');
    return { skipped: true };
  }
  if (!acquired) {
    setJobStatus(name, { skipped: (statusFor(name)?.skipped ?? 0) + 1 });
    return { skipped: true };
  }
  const startedAt = Date.now();
  setJobStatus(name, { lastRunAt: new Date(startedAt), lastError: null });
  try {
    const result = await fn();
    setJobStatus(name, {
      lastFinishedAt: new Date(),
      lastDurationMs: Date.now() - startedAt,
      lastResult: result ?? null,
      runs: (statusFor(name)?.runs ?? 0) + 1,
    });
    return result;
  } catch (error) {
    logger.error({ error: error.message, job: name }, 'Background job failed');
    setJobStatus(name, {
      lastFinishedAt: new Date(),
      lastDurationMs: Date.now() - startedAt,
      lastError: error.message,
      runs: (statusFor(name)?.runs ?? 0) + 1,
    });
    return { error: error.message };
  } finally {
    await releaseLock(name);
  }
}

export async function healthSweep() {
  return withJobLock('device-health-sweep', 60, async () => {
    const devices = await Device.find({ archivedAt: null });
    const chunkSize = 25;
    let transitions = 0;
    for (let index = 0; index < devices.length; index += chunkSize) {
      const chunk = devices.slice(index, index + chunkSize);
      await Promise.all(
        chunk.map(async (device) => {
          const before = device.status;
          try {
            await applyHealth(device);
            if (device.status !== before) transitions += 1;
          } catch (error) {
            logger.warn(
              { error: error.message, device: device.deviceId },
              'Health evaluation failed'
            );
          }
        })
      );
    }
    return { devices: devices.length, transitions };
  });
}

export async function rollupJob() {
  return withJobLock('hourly-rollup', 300, async () => {
    const now = new Date();
    const to = new Date(now);
    to.setUTCMinutes(0, 0, 0);
    const from = new Date(to.getTime() - 4 * 3_600_000);
    return aggregateHourlyRollups(from, to);
  });
}

export async function cleanupJob() {
  return withJobLock('maintenance-cleanup', 600, async () => {
    const result = await JobLock.deleteMany({
      leaseUntil: { $lt: new Date(Date.now() - 86_400_000) },
    });
    return { locksRemoved: result.deletedCount };
  });
}

export function startScheduler() {
  if (started) return;
  started = true;

  const runSafely = (fn, name) => {
    fn().catch((error) =>
      logger.error({ error: error.message, job: name }, 'Scheduled job crashed')
    );
  };

  setTimeout(() => runSafely(healthSweep, 'device-health-sweep'), 5_000);
  timers.push(setInterval(() => runSafely(healthSweep, 'device-health-sweep'), 20_000));

  setTimeout(() => runSafely(rollupJob, 'hourly-rollup'), 45_000);
  timers.push(setInterval(() => runSafely(rollupJob, 'hourly-rollup'), 5 * 60_000));

  timers.push(setInterval(() => runSafely(cleanupJob, 'maintenance-cleanup'), 6 * 3_600_000));

  logger.info(
    { jobs: ['device-health-sweep', 'hourly-rollup', 'maintenance-cleanup'] },
    'Scheduler started'
  );
}

export function stopScheduler() {
  for (const timer of timers) {
    clearTimeout(timer);
    clearInterval(timer);
  }
  timers = [];
  started = false;
}

export const jobOwner = OWNER;
