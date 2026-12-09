import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { ROLLUP_RETENTION, TelemetryRollup } from '../../models/TelemetryRollup.js';

const BUCKET_MS = { '1m': 60_000, '1h': 3_600_000 };

export const bucketStartFor = (date, resolution) => {
  const ms = BUCKET_MS[resolution];
  return new Date(Math.floor(new Date(date).getTime() / ms) * ms);
};

export function rollupUpdate(device, telemetry, resolution) {
  const bucketStart = bucketStartFor(telemetry.ts, resolution);
  const retentionDays = ROLLUP_RETENTION[resolution] ?? 90;
  const expireAt = new Date(bucketStart.getTime() + retentionDays * 86_400_000);
  const inc = { sampleCount: 1 };
  const min = {};
  const max = {};
  const set = { lastUpdatedAt: telemetry.ts };
  for (const [key, value] of Object.entries(telemetry.metrics ?? {})) {
    if (!Number.isFinite(value)) continue;
    inc[`metrics.${key}.sum`] = value;
    inc[`metrics.${key}.count`] = 1;
    min[`metrics.${key}.min`] = value;
    max[`metrics.${key}.max`] = value;
    set[`metrics.${key}.last`] = value;
  }
  return {
    bucketStart,
    expireAt,
    update: {
      $setOnInsert: {
        device: device._id,
        deviceKey: device.deviceId,
        resolution,
        bucketStart,
        expireAt,
      },
      $inc: inc,
      $set: set,
      ...(Object.keys(min).length ? { $min: min, $max: max } : {}),
    },
  };
}

export async function updateRollup(device, telemetry, resolution = '1m') {
  const { update } = rollupUpdate(device, telemetry, resolution);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await TelemetryRollup.updateOne(
        {
          device: device._id,
          resolution,
          bucketStart: bucketStartFor(telemetry.ts, resolution),
        },
        update,
        { upsert: true }
      );
      return;
    } catch (error) {
      if (error.code === 11000 && attempt === 0) continue;
      throw error;
    }
  }
}

export async function updateRollupBatch(device, telemetryItems) {
  for (const telemetry of telemetryItems) {
    await updateRollup(device, telemetry, '1m');
  }
}

const hourFloor = (date) => {
  const value = new Date(date);
  value.setUTCMinutes(0, 0, 0);
  return value;
};

export async function aggregateHourlyRollups(from, to) {
  const start = hourFloor(from);
  const end = hourFloor(to);
  const rows = await TelemetryRollup.aggregate([
    { $match: { resolution: '1m', bucketStart: { $gte: start, $lt: end } } },
    {
      $group: {
        _id: {
          device: '$device',
          bucketStart: { $dateTrunc: { date: '$bucketStart', unit: 'hour' } },
        },
        deviceKey: { $first: '$deviceKey' },
        sampleCount: { $sum: '$sampleCount' },
        metrics: { $push: '$metrics' },
      },
    },
  ]);

  let written = 0;
  for (const row of rows) {
    const metrics = {};
    for (const bucket of row.metrics) {
      for (const [key, value] of Object.entries(bucket ?? {})) {
        const entry = (metrics[key] ??= {
          sum: 0,
          min: Infinity,
          max: -Infinity,
          count: 0,
          last: null,
        });
        entry.sum += Number(value.sum ?? 0);
        entry.min = Math.min(entry.min, Number(value.min ?? Infinity));
        entry.max = Math.max(entry.max, Number(value.max ?? -Infinity));
        entry.count += Number(value.count ?? 0);
        if (value.last !== undefined) entry.last = value.last;
      }
    }
    const bucketStart = row._id.bucketStart;
    const expireAt = new Date(bucketStart.getTime() + (ROLLUP_RETENTION['1h'] ?? 730) * 86_400_000);
    const normalized = {};
    for (const [key, entry] of Object.entries(metrics)) {
      normalized[key] = {
        sum: entry.sum,
        min: entry.min === Infinity ? null : entry.min,
        max: entry.max === -Infinity ? null : entry.max,
        count: entry.count,
        last: entry.last,
      };
    }
    try {
      await TelemetryRollup.updateOne(
        { device: row._id.device, resolution: '1h', bucketStart },
        {
          $set: {
            device: row._id.device,
            deviceKey: row.deviceKey,
            metrics: normalized,
            sampleCount: row.sampleCount,
            expireAt,
            lastUpdatedAt: new Date(),
          },
        },
        { upsert: true }
      );
      written += 1;
    } catch (error) {
      logger.error({ error: error.message }, 'Failed to write hourly rollup');
    }
  }
  return { buckets: rows.length, written };
}

export async function rollupCatchUp(hours = 3) {
  const now = new Date();
  const to = hourFloor(now);
  const from = new Date(to.getTime() - hours * 3_600_000);
  return aggregateHourlyRollups(from, to);
}

export const rollupResolutionForRange = (from, to) => {
  const spanMs = new Date(to).getTime() - new Date(from).getTime();
  if (spanMs <= 6 * 3_600_000) return 'auto';
  if (spanMs <= 14 * 86_400_000) return '1m';
  return '1h';
};

export const telemetryMaxRangeDays = Math.min(env.TELEMETRY_RETENTION_DAYS, 365);
