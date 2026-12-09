import { ApiError } from '../../utils/apiError.js';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { Device } from '../../models/Device.js';
import { Telemetry } from '../../models/Telemetry.js';
import { TelemetryRollup } from '../../models/TelemetryRollup.js';
import { emitTelemetry } from '../../sockets/publisher.js';
import { applyHealth } from '../devices/health.service.js';
import { envelopeSchema, parseDeviceIdList } from './telemetry.schema.js';
import { bucketStartFor, rollupResolutionForRange, updateRollup } from './rollup.service.js';
import { processTelemetryRules } from '../rules/rule-engine.service.js';

const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000;

export async function resolveDevices(identifiers = []) {
  if (!identifiers.length) return [];
  const objectIds = identifiers.filter((id) => /^[a-f0-9]{24}$/i.test(id));
  return Device.find({
    archivedAt: null,
    $or: [{ deviceId: { $in: identifiers } }, { _id: { $in: objectIds } }],
  }).lean();
}

function normalizeEnvelope(envelope, device) {
  let parsed;
  try {
    parsed = envelopeSchema.parse(envelope);
  } catch (error) {
    throw ApiError.unprocessable('The telemetry payload is invalid.', error.issues);
  }

  const source = parsed.source ?? (device.source === 'mqtt' ? 'mqtt' : 'simulator');
  if (device.source === 'mqtt' && source !== 'mqtt') {
    throw ApiError.unprocessable('This device only accepts MQTT telemetry.');
  }
  if (device.source === 'simulated' && source !== 'simulator') {
    throw ApiError.unprocessable('This device only accepts simulator telemetry.');
  }

  const ts = parsed.ts ? new Date(parsed.ts) : new Date();
  if (Number.isNaN(ts.getTime()))
    throw ApiError.unprocessable('The telemetry timestamp is invalid.');
  const now = Date.now();
  if (ts.getTime() > now + MAX_FUTURE_SKEW_MS) {
    throw ApiError.unprocessable('The telemetry timestamp is in the future.');
  }
  if (ts.getTime() < now - env.telemetryRetentionDays * 86_400_000) {
    throw ApiError.unprocessable('The telemetry timestamp is outside the retention window.');
  }

  const sensorMap = new Map(
    (device.sensors ?? [])
      .filter((sensor) => sensor.enabled !== false)
      .map((sensor) => [sensor.key, sensor])
  );
  const metrics = {};
  const quality = { ...(parsed.quality ?? {}) };
  for (const [key, value] of Object.entries(parsed.readings)) {
    const sensor = sensorMap.get(key);
    if (!sensor) {
      quality[key] = 'unmapped';
      continue;
    }
    metrics[key] = value;
    if (value < sensor.min || value > sensor.max) quality[key] = 'invalid';
    else if (!quality[key]) quality[key] = 'good';
  }
  for (const key of sensorMap.keys()) {
    if (metrics[key] === undefined && !quality[key]) quality[key] = 'missing';
  }
  if (!Object.keys(metrics).length) {
    throw ApiError.unprocessable('No readings match the sensors configured for this device.');
  }

  return {
    ts,
    metrics,
    quality,
    seq: parsed.seq ?? null,
    source,
    rawMeta: parsed.meta ?? {},
  };
}

async function buildTelemetryDoc(device, normalized, backfill) {
  return {
    ts: normalized.ts,
    meta: {
      device: device._id,
      deviceKey: device.deviceId,
      source: normalized.source,
      deviceType: device.type,
    },
    metrics: normalized.metrics,
    quality: normalized.quality,
    seq: normalized.seq,
    backfill: Boolean(backfill),
  };
}

export async function ingestTelemetry(envelope, { evaluateRules = true, backfill = false } = {}) {
  const rawDeviceId = envelope?.deviceId;
  if (!rawDeviceId) throw ApiError.unprocessable('deviceId is required.');
  const device = await Device.findOne({ deviceId: rawDeviceId, archivedAt: null });
  if (!device) throw ApiError.notFound(`Unknown device "${rawDeviceId}".`);

  const normalized = normalizeEnvelope(envelope, device);
  const doc = await buildTelemetryDoc(device, normalized, backfill);
  const telemetry = await Telemetry.create(doc);

  device.lastSeenAt = new Date();
  if (normalized.ts > (device.lastTelemetryAt ?? new Date(0))) {
    device.lastTelemetryAt = normalized.ts;
  }
  if (normalized.metrics.uptime !== undefined) device.lastUptimeSec = normalized.metrics.uptime;
  if (normalized.metrics.battery !== undefined) device.lastBattery = normalized.metrics.battery;
  if (normalized.metrics.rssi !== undefined) device.lastSignal = normalized.metrics.rssi;
  if (normalized.seq !== null && normalized.seq !== undefined) device.lastSeq = normalized.seq;
  device.lastQuality = normalized.quality;
  await device.save();

  const health = await applyHealth(device, { latestTelemetry: telemetry });
  emitTelemetry(device, {
    ...telemetry.toObject(),
    deviceKey: device.deviceId,
  });

  updateRollup(device, telemetry, '1m').catch((error) => {
    logger.warn({ error: error.message, device: device.deviceId }, 'Rollup update failed');
  });

  if (evaluateRules && !backfill) {
    processTelemetryRules(device, telemetry).catch((error) => {
      logger.error({ error: error.message, device: device.deviceId }, 'Rule evaluation failed');
    });
  }

  return { device, telemetry, health };
}

export async function ingestEnvelopeBatch(device, envelopes, { backfill = true } = {}) {
  if (!envelopes.length) throw ApiError.unprocessable('No telemetry points were supplied.');
  const docs = [];
  let skipped = 0;
  for (const envelope of envelopes) {
    try {
      const normalized = normalizeEnvelope({ ...envelope, source: 'simulator' }, device);
      docs.push(await buildTelemetryDoc(device, normalized, backfill));
    } catch {
      skipped += 1;
    }
  }
  if (!docs.length) throw ApiError.unprocessable('No valid telemetry points were supplied.');

  let inserted = 0;
  const chunkSize = 500;
  for (let index = 0; index < docs.length; index += chunkSize) {
    const chunk = docs.slice(index, index + chunkSize);
    const result = await Telemetry.collection.insertMany(chunk, { ordered: false });
    inserted += result.insertedCount;
    for (const doc of chunk) {
      await updateRollup(device, { ts: doc.ts, metrics: doc.metrics }, '1m').catch(() => {});
    }
  }

  const latest = docs[docs.length - 1];
  const latestMetrics = latest.metrics ?? {};
  if (latest.ts > (device.lastTelemetryAt ?? new Date(0))) {
    device.lastTelemetryAt = latest.ts;
  }
  if (latestMetrics.battery !== undefined) device.lastBattery = latestMetrics.battery;
  if (latestMetrics.rssi !== undefined) device.lastSignal = latestMetrics.rssi;
  if (latestMetrics.uptime !== undefined) device.lastUptimeSec = latestMetrics.uptime;
  device.lastQuality = latest.quality ?? {};
  await device.save();

  return { inserted, skipped, total: docs.length };
}

function timeFilter(from, to) {
  const filter = {};
  if (from) filter.$gte = new Date(from);
  if (to) filter.$lte = new Date(to);
  return Object.keys(filter).length ? filter : null;
}

export async function queryTelemetry(query = {}) {
  const devices = await resolveDevices(parseDeviceIdList(query.deviceIds));
  if (!devices.length) {
    return {
      resolution: 'raw',
      from: null,
      to: null,
      points: [],
      meta: { count: 0, truncated: false },
    };
  }
  const now = new Date();
  const to = query.to ? new Date(query.to) : now;
  const defaultHours = query.resolution === '1h' ? 30 * 24 : query.resolution === '1m' ? 72 : 24;
  const from = query.from
    ? new Date(query.from)
    : new Date(to.getTime() - defaultHours * 3_600_000);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
    throw ApiError.badRequest('The date range is invalid.');
  }
  if (from > to) throw ApiError.badRequest('The start date must be before the end date.');
  if (to.getTime() - from.getTime() > 365 * 86_400_000) {
    throw ApiError.badRequest('The maximum query range is 365 days.');
  }

  const requested = query.resolution ?? 'auto';
  const resolution = requested === 'auto' ? rollupResolutionForRange(from, to) : requested;
  const limit = Math.min(5000, Math.max(1, Number(query.limit) || 1000));
  const deviceIds = devices.map((device) => device._id);
  const metricFilter = query.metrics
    ? query.metrics
        .split(',')
        .map((entry) => entry.trim())
        .filter(Boolean)
        .slice(0, 20)
    : [];

  let points = [];
  let truncated = false;

  if (resolution === 'raw') {
    const filter = { 'meta.device': { $in: deviceIds } };
    const ts = timeFilter(from, to);
    if (ts) filter.ts = ts;
    const docs = await Telemetry.find(filter)
      .sort({ ts: -1 })
      .limit(limit + 1)
      .select('ts meta metrics quality seq backfill')
      .lean();
    truncated = docs.length > limit;
    points = docs
      .slice(0, limit)
      .reverse()
      .map((doc) => ({
        ts: doc.ts,
        deviceId: doc.meta.deviceKey,
        metrics: metricFilter.length
          ? Object.fromEntries(
              Object.entries(doc.metrics ?? {}).filter(([key]) => metricFilter.includes(key))
            )
          : (doc.metrics ?? {}),
        quality: doc.quality ?? {},
        seq: doc.seq ?? null,
        backfill: Boolean(doc.backfill),
      }));
  } else {
    const docs = await TelemetryRollup.find({
      device: { $in: deviceIds },
      resolution,
      bucketStart: { $gte: bucketStartFor(from, resolution), $lte: to },
    })
      .sort({ bucketStart: 1 })
      .limit(limit + 1)
      .lean();
    truncated = docs.length > limit;
    const selected = docs.slice(0, limit);
    const names = new Map(devices.map((device) => [String(device._id), device.deviceId]));
    points = selected.map((doc) => {
      const metrics = {};
      for (const [key, value] of Object.entries(doc.metrics ?? {})) {
        if (metricFilter.length && !metricFilter.includes(key)) continue;
        const count = Number(value?.count ?? 0);
        metrics[key] =
          count > 0 ? Number((Number(value.sum) / count).toFixed(4)) : (value?.last ?? null);
      }
      return {
        ts: doc.bucketStart,
        deviceId: names.get(String(doc.device)) ?? doc.deviceKey,
        metrics,
      };
    });
  }

  return {
    resolution,
    from,
    to,
    points,
    meta: {
      count: points.length,
      truncated,
      limit,
      devices: devices.map((device) => ({
        id: String(device._id),
        deviceId: device.deviceId,
        name: device.name,
      })),
    },
  };
}

export async function latestTelemetryForDevices(deviceIds = []) {
  if (!deviceIds.length) return new Map();
  const rows = await Telemetry.aggregate([
    { $match: { 'meta.device': { $in: deviceIds } } },
    { $sort: { 'meta.device': 1, ts: -1 } },
    {
      $group: {
        _id: '$meta.device',
        ts: { $first: '$ts' },
        metrics: { $first: '$metrics' },
        quality: { $first: '$quality' },
        seq: { $first: '$seq' },
      },
    },
  ]);
  return new Map(rows.map((row) => [String(row._id), row]));
}

export async function getDeviceTelemetry(deviceKey, query = {}) {
  const device = await Device.findOne({ deviceId: deviceKey, archivedAt: null });
  if (!device) throw ApiError.notFound('Device not found.');
  const queryWithDevice = { ...query, deviceIds: device.deviceId };
  const result = await queryTelemetry(queryWithDevice);
  return {
    ...result,
    device: { id: String(device._id), deviceId: device.deviceId, name: device.name },
  };
}

export async function telemetryCountBetween(from, to) {
  return Telemetry.countDocuments({ ts: { $gte: from, $lte: to } });
}

export function flattenTelemetryPoints(points = []) {
  const keys = new Set();
  for (const point of points) {
    for (const key of Object.keys(point.metrics ?? {})) keys.add(key);
  }
  const metricKeys = [...keys];
  return {
    headers: ['timestamp', 'device_id', ...metricKeys],
    rows: points.map((point) => ({
      timestamp: new Date(point.ts).toISOString(),
      device_id: point.deviceId,
      ...Object.fromEntries(metricKeys.map((key) => [key, point.metrics?.[key] ?? ''])),
    })),
  };
}
