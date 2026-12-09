import {
  Device,
  DEVICE_TYPES,
  SENSOR_TYPES,
  SENSOR_UNITS,
  defaultSensorsForType,
  sensorTemplates,
} from '../../models/Device.js';
import { DeviceActivity } from '../../models/DeviceActivity.js';
import { ApiError } from '../../utils/apiError.js';
import { escapeRegex, paginated, parsePagination } from '../../utils/helpers.js';
import { serializeDevice } from '../../utils/serializers.js';
import { recordAudit, recordDeviceActivity } from '../audit/audit.service.js';
import { getSettings } from '../settings/settings.service.js';
import { evaluateHealth, effectiveHealthConfig } from './health.service.js';

const typePrefix = {
  temperature_humidity: 'ENV',
  energy_meter: 'PWR',
  pressure_sensor: 'PRS',
  air_quality: 'AIR',
  custom: 'DEV',
};

function validateSensors(sensors) {
  if (!Array.isArray(sensors) || sensors.length === 0) {
    throw ApiError.unprocessable('At least one sensor is required.');
  }
  const seen = new Set();
  return sensors.map((sensor, index) => {
    const key = String(sensor.key ?? '').trim();
    if (!/^[a-z][a-zA-Z0-9_]{0,39}$/.test(key)) {
      throw ApiError.unprocessable(`Sensor ${index + 1} has an invalid key.`);
    }
    if (seen.has(key)) throw ApiError.unprocessable(`Sensor key "${key}" is duplicated.`);
    seen.add(key);
    if (!sensor.label || !String(sensor.label).trim()) {
      throw ApiError.unprocessable(`Sensor ${key} requires a label.`);
    }
    if (!SENSOR_TYPES.includes(sensor.type)) {
      throw ApiError.unprocessable(`Sensor ${key} has an unsupported type.`);
    }
    const min = Number(sensor.min);
    const max = Number(sensor.max);
    if (!Number.isFinite(min) || !Number.isFinite(max) || min >= max) {
      throw ApiError.unprocessable(`Sensor ${key} must have a numeric range where min < max.`);
    }
    const within = (value) =>
      value === null || value === undefined || (value >= min && value <= max);
    for (const field of ['warnLow', 'warnHigh', 'criticalLow', 'criticalHigh']) {
      if (!within(sensor[field])) {
        throw ApiError.unprocessable(`Sensor ${key} threshold ${field} is outside its range.`);
      }
    }
    const precision = Number.isInteger(Number(sensor.precision)) ? Number(sensor.precision) : 2;
    return {
      key,
      label: String(sensor.label).trim(),
      type: sensor.type,
      unit: sensor.unit ?? SENSOR_UNITS[sensor.type] ?? '',
      min,
      max,
      precision: Math.max(0, Math.min(6, precision)),
      enabled: sensor.enabled !== false,
      warnLow: sensor.warnLow ?? null,
      warnHigh: sensor.warnHigh ?? null,
      criticalLow: sensor.criticalLow ?? null,
      criticalHigh: sensor.criticalHigh ?? null,
      model: {
        type: sensor.model?.type ?? 'random_walk',
        base:
          sensor.model?.base !== null && sensor.model?.base !== undefined
            ? Number(sensor.model.base)
            : null,
        amplitude:
          sensor.model?.amplitude !== null && sensor.model?.amplitude !== undefined
            ? Number(sensor.model.amplitude)
            : null,
        noise:
          sensor.model?.noise !== null && sensor.model?.noise !== undefined
            ? Number(sensor.model.noise)
            : null,
      },
    };
  });
}

async function nextDeviceId(type) {
  const prefix = typePrefix[type] ?? 'DEV';
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const suffix = Math.floor(1000 + Math.random() * 9000);
    const candidate = `NF-${prefix}-${suffix}`;
    if (!(await Device.exists({ deviceId: candidate }))) return candidate;
  }
  return `NF-${prefix}-${Date.now().toString(36).toUpperCase()}`;
}

export async function listDevices(query) {
  const { page, limit, skip, sort } = parsePagination(query, {
    limit: 20,
    allowedSort: ['createdAt', 'name', 'status', 'lastSeenAt', 'type', 'updatedAt'],
    sort: '-createdAt',
  });
  const filter = {};
  if (query.includeArchived !== 'true') filter.archivedAt = null;
  if (query.archived === 'true') filter.archivedAt = { $ne: null };
  if (query.status) filter.status = query.status;
  if (query.type) filter.type = query.type;
  if (query.source) filter.source = query.source;
  if (query.zone) filter['location.zone'] = query.zone;
  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search.trim()), 'i');
    filter.$or = [
      { name: regex },
      { deviceId: regex },
      { tags: regex },
      { 'location.label': regex },
    ];
  }
  const [devices, total] = await Promise.all([
    Device.find(filter).sort(sort).skip(skip).limit(limit).lean(),
    Device.countDocuments(filter),
  ]);
  return paginated(devices.map(serializeDevice), total, { page, limit });
}

export async function getDevice(deviceId) {
  const device = await Device.findOne({
    $or: [{ deviceId }, ...(deviceId.match(/^[a-f0-9]{24}$/i) ? [{ _id: deviceId }] : [])],
  });
  if (!device) throw ApiError.notFound('Device not found.');
  return device;
}

export async function getDeviceResponse(deviceId) {
  const device = await getDevice(deviceId);
  return serializeDevice(device);
}

export async function createDevice(payload, actor, req) {
  const settings = await getSettings();
  const type = payload.type ?? settings.deviceDefaults.type;
  if (!DEVICE_TYPES.includes(type)) throw ApiError.unprocessable('Unsupported device type.');
  const sensors = validateSensors(
    payload.sensors?.length ? payload.sensors : defaultSensorsForType(type)
  );
  const deviceId = await nextDeviceId(type);
  const source = payload.source ?? 'simulated';
  if (!['simulated', 'mqtt'].includes(source)) {
    throw ApiError.unprocessable('Device source must be simulated or mqtt.');
  }
  const device = await Device.create({
    deviceId,
    name: payload.name,
    type,
    source,
    description: payload.description ?? '',
    location: {
      zone: payload.location?.zone || settings.deviceDefaults.zone,
      label: payload.location?.label ?? '',
    },
    firmware: payload.firmware ?? (source === 'mqtt' ? 'hardware-1.0.0' : 'sim-1.0.0'),
    tags: payload.tags ?? [],
    sensors,
    status: 'offline',
    health: { state: 'offline', score: 0, reasons: ['No telemetry received yet'] },
    healthOverrides: payload.healthOverrides ?? {},
    connection:
      source === 'mqtt'
        ? {
            clientId: `nf-${deviceId.toLowerCase()}`,
            topicBase: `nexusflow/v1/devices/${deviceId}`,
          }
        : {},
    metadata: payload.metadata ?? {},
    createdBy: actor._id,
  });
  await recordDeviceActivity({
    device,
    action: 'device_created',
    description: `${device.name} (${device.deviceId}) was registered`,
    actor,
    actorName: actor.name,
  });
  await recordAudit({
    user: actor,
    action: 'device.created',
    category: 'device',
    description: `Created device ${device.deviceId}`,
    targetType: 'device',
    targetId: device._id,
    metadata: { source, type },
    req,
  });
  return serializeDevice(device);
}

export async function updateDevice(deviceId, patch, actor, req) {
  const device = await getDevice(deviceId);
  if (device.archivedAt) throw ApiError.conflict('Archived devices cannot be edited.');
  const updatable = [
    'name',
    'description',
    'firmware',
    'location',
    'tags',
    'healthOverrides',
    'metadata',
  ];
  for (const key of updatable) {
    if (patch[key] !== undefined) device[key] = patch[key];
  }
  if (patch.sensors !== undefined) device.sensors = validateSensors(patch.sensors);
  if (patch.type !== undefined) {
    if (!DEVICE_TYPES.includes(patch.type))
      throw ApiError.unprocessable('Unsupported device type.');
    device.type = patch.type;
  }
  device.updatedBy = actor._id;
  await device.save();
  await recordDeviceActivity({
    device,
    action: 'device_updated',
    description: `${device.name} configuration was updated`,
    actor,
    actorName: actor.name,
    meta: { fields: Object.keys(patch) },
  });
  await recordAudit({
    user: actor,
    action: 'device.updated',
    category: 'device',
    description: `Updated device ${device.deviceId}`,
    targetType: 'device',
    targetId: device._id,
    req,
  });
  return serializeDevice(device);
}

export async function updateSensors(deviceId, sensors, actor, req) {
  return updateDevice(deviceId, { sensors }, actor, req);
}

export async function archiveDevice(deviceId, confirmation, actor, req) {
  const device = await getDevice(deviceId);
  if (device.deviceId !== confirmation) {
    throw ApiError.badRequest('Type the exact device ID to confirm archival.');
  }
  if (device.archivedAt) throw ApiError.conflict('Device is already archived.');
  device.archivedAt = new Date();
  device.status = 'offline';
  device.health = {
    state: 'offline',
    score: 0,
    reasons: ['Device archived'],
    lastEvaluatedAt: new Date(),
  };
  device.updatedBy = actor._id;
  await device.save();
  await recordDeviceActivity({
    device,
    action: 'device_archived',
    description: `${device.name} was archived`,
    actor,
    actorName: actor.name,
  });
  await recordAudit({
    user: actor,
    action: 'device.archived',
    category: 'device',
    description: `Archived device ${device.deviceId}`,
    targetType: 'device',
    targetId: device._id,
    req,
  });
  return serializeDevice(device);
}

export async function restoreDevice(deviceId, actor, req) {
  const device = await getDevice(deviceId);
  if (!device.archivedAt) throw ApiError.conflict('Device is not archived.');
  device.archivedAt = null;
  device.updatedBy = actor._id;
  await device.save();
  await recordDeviceActivity({
    device,
    action: 'device_restored',
    description: `${device.name} was restored`,
    actor,
    actorName: actor.name,
  });
  await recordAudit({
    user: actor,
    action: 'device.restored',
    category: 'device',
    description: `Restored device ${device.deviceId}`,
    targetType: 'device',
    targetId: device._id,
    req,
  });
  return serializeDevice(device);
}

export async function listDeviceActivity(deviceId, query) {
  const device = await getDevice(deviceId);
  const { page, limit, skip } = parsePagination(query, {
    limit: 20,
    allowedSort: ['createdAt'],
    sort: '-createdAt',
  });
  const [activities, total] = await Promise.all([
    DeviceActivity.find({ device: device._id })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    DeviceActivity.countDocuments({ device: device._id }),
  ]);
  return paginated(
    activities.map((activity) => ({ ...activity, id: String(activity._id), _id: undefined })),
    total,
    { page, limit }
  );
}

export async function getDeviceHealth(deviceId) {
  const device = await getDevice(deviceId);
  const settings = await getSettings();
  const config = effectiveHealthConfig(device, settings);
  const evaluation = evaluateHealth(device, settings);
  return {
    deviceId: device.deviceId,
    status: device.status,
    health: device.health,
    evaluation,
    config,
    lastSeenAt: device.lastSeenAt,
    lastTelemetryAt: device.lastTelemetryAt,
    lastBattery: device.lastBattery,
    lastSignal: device.lastSignal,
    lastUptimeSec: device.lastUptimeSec,
    telemetryFreshnessSec: device.lastTelemetryAt
      ? Math.max(0, Math.round((Date.now() - new Date(device.lastTelemetryAt).getTime()) / 1000))
      : null,
  };
}

export function getTemplates() {
  return {
    types: DEVICE_TYPES.map((type) => ({
      value: type,
      label: type.replaceAll('_', ' ').replace(/\b\w/g, (char) => char.toUpperCase()),
      sensors: sensorTemplates[type],
    })),
  };
}

export async function getDeviceOptions(query) {
  const filter = { archivedAt: null };
  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search.trim()), 'i');
    filter.$or = [{ name: regex }, { deviceId: regex }];
  }
  const devices = await Device.find(filter)
    .select('deviceId name type source status sensors')
    .sort({ name: 1 })
    .limit(100)
    .lean();
  return devices.map((device) => ({
    id: String(device._id),
    deviceId: device.deviceId,
    name: device.name,
    type: device.type,
    source: device.source,
    status: device.status,
    sensors: (device.sensors ?? []).map((sensor) => ({
      key: sensor.key,
      label: sensor.label,
      unit: sensor.unit,
      min: sensor.min,
      max: sensor.max,
      warnLow: sensor.warnLow,
      warnHigh: sensor.warnHigh,
      criticalLow: sensor.criticalLow,
      criticalHigh: sensor.criticalHigh,
    })),
  }));
}
