import { SystemSettings } from '../../models/SystemSettings.js';
import { syncTelemetryRetention } from '../../db/bootstrap.js';

let cache = null;
let cacheAt = 0;
const CACHE_MS = 10_000;

export async function getSettings(force = false) {
  if (!force && cache && Date.now() - cacheAt < CACHE_MS) return cache;
  let settings = await SystemSettings.findOne({ key: 'system' });
  if (!settings) {
    settings = await SystemSettings.create({ key: 'system' });
  }
  cache = settings;
  cacheAt = Date.now();
  return settings;
}

export function invalidateSettingsCache() {
  cache = null;
  cacheAt = 0;
}

export function serializeSettings(settings) {
  const obj = settings.toObject ? settings.toObject() : settings;
  return {
    id: String(obj._id ?? 'system'),
    orgName: obj.orgName,
    timezone: obj.timezone,
    registrationEnabled: obj.registrationEnabled,
    telemetryRetentionDays: obj.telemetryRetentionDays,
    simulatorEnabled: obj.simulatorEnabled,
    health: obj.health,
    simulation: obj.simulation,
    deviceDefaults: obj.deviceDefaults,
    updatedAt: obj.updatedAt,
  };
}

export async function updateSettings(patch, actorId) {
  const settings = await getSettings(true);
  if (patch.orgName !== undefined) settings.orgName = patch.orgName;
  if (patch.timezone !== undefined) settings.timezone = patch.timezone;
  if (patch.registrationEnabled !== undefined) {
    settings.registrationEnabled = patch.registrationEnabled;
  }
  if (patch.simulatorEnabled !== undefined) settings.simulatorEnabled = patch.simulatorEnabled;
  if (patch.telemetryRetentionDays !== undefined) {
    settings.telemetryRetentionDays = patch.telemetryRetentionDays;
  }
  if (patch.health)
    settings.health = { ...(settings.health.toObject?.() ?? settings.health), ...patch.health };
  if (patch.simulation) {
    settings.simulation = {
      ...(settings.simulation.toObject?.() ?? settings.simulation),
      ...patch.simulation,
    };
  }
  if (patch.deviceDefaults) {
    settings.deviceDefaults = {
      ...(settings.deviceDefaults.toObject?.() ?? settings.deviceDefaults),
      ...patch.deviceDefaults,
    };
  }
  settings.updatedBy = actorId;
  await settings.save();
  invalidateSettingsCache();
  if (patch.telemetryRetentionDays !== undefined) {
    await syncTelemetryRetention(settings.telemetryRetentionDays);
  }
  return settings;
}
