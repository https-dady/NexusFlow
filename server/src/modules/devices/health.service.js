import { DeviceStatusHistory } from '../../models/DeviceStatusHistory.js';
import { getSettings } from '../settings/settings.service.js';
import { emitDeviceStatus } from '../../sockets/publisher.js';
import { recordDeviceActivity } from '../audit/audit.service.js';
import { notifySystem } from '../notifications/notifications.service.js';

const clampScore = (value) => Math.max(0, Math.min(100, Math.round(value)));

export function effectiveHealthConfig(device, settings) {
  const overrides = device.healthOverrides ?? {};
  return {
    offlineAfterSec: overrides.offlineAfterSec ?? settings.health.offlineAfterSec,
    staleAfterSec: overrides.staleAfterSec ?? settings.health.staleAfterSec,
    batteryWarn: overrides.batteryWarn ?? settings.health.batteryWarn,
    batteryCritical: overrides.batteryCritical ?? settings.health.batteryCritical,
    rssiWarn: overrides.rssiWarn ?? settings.health.rssiWarn,
    rssiCritical: overrides.rssiCritical ?? settings.health.rssiCritical,
  };
}

export function evaluateHealth(device, settings, now = new Date(), latestTelemetry = null) {
  const config = effectiveHealthConfig(device, settings);
  const reasons = [];
  let score = 100;

  if (device.status === 'maintenance') {
    return {
      state: 'maintenance',
      score: 50,
      reasons: ['Device is under maintenance'],
      evaluatedAt: now,
    };
  }

  const lastTelemetry = latestTelemetry?.ts ?? device.lastTelemetryAt;
  if (!lastTelemetry) {
    return { state: 'offline', score: 0, reasons: ['No telemetry received yet'], evaluatedAt: now };
  }

  const ageSec = Math.max(0, (now.getTime() - new Date(lastTelemetry).getTime()) / 1000);
  if (ageSec > config.offlineAfterSec) {
    return {
      state: 'offline',
      score: 0,
      reasons: [`No communication for ${Math.round(ageSec)} seconds`],
      evaluatedAt: now,
    };
  }

  let state = 'online';
  if (ageSec > config.staleAfterSec) {
    score -= 30;
    state = 'warning';
    reasons.push(`Telemetry is ${Math.round(ageSec)} seconds old`);
  }

  const battery = device.lastBattery;
  if (battery !== null && battery !== undefined) {
    if (battery <= config.batteryCritical) {
      score -= 40;
      state = 'critical';
      reasons.push(`Battery is critical (${battery}%)`);
    } else if (battery <= config.batteryWarn) {
      score -= 18;
      if (state !== 'critical') state = 'warning';
      reasons.push(`Battery is low (${battery}%)`);
    }
  }

  const signal = device.lastSignal;
  if (signal !== null && signal !== undefined) {
    if (signal <= config.rssiCritical) {
      score -= 25;
      state = 'critical';
      reasons.push(`Signal strength is critical (${signal} dBm)`);
    } else if (signal <= config.rssiWarn) {
      score -= 10;
      if (state !== 'critical') state = 'warning';
      reasons.push(`Signal strength is weak (${signal} dBm)`);
    }
  }

  const quality = latestTelemetry?.quality ?? device.lastQuality ?? {};
  const faults = Object.entries(quality)
    .filter(([, value]) => value === 'fault' || value === 'invalid')
    .map(([key]) => key);
  if (faults.length) {
    score -= 20;
    if (state !== 'critical') state = 'warning';
    reasons.push(`Sensor issue: ${faults.join(', ')}`);
  }

  const finalScore = clampScore(score);
  if (finalScore <= 40) state = 'critical';
  else if (finalScore <= 70 && state === 'online') state = 'warning';

  if (!reasons.length) reasons.push('All health checks passed');
  return { state, score: finalScore, reasons, evaluatedAt: now };
}

export async function applyHealth(device, { latestTelemetry = null, reason = '' } = {}) {
  const settings = await getSettings();
  const previousStatus = device.status;
  const evaluation = evaluateHealth(device, settings, new Date(), latestTelemetry);

  device.status = evaluation.state;
  device.health = {
    state: evaluation.state,
    score: evaluation.score,
    reasons: evaluation.reasons,
    lastEvaluatedAt: evaluation.evaluatedAt,
  };
  if (latestTelemetry?.quality) device.lastQuality = latestTelemetry.quality;
  await device.save();

  if (previousStatus !== evaluation.state) {
    await DeviceStatusHistory.create({
      device: device._id,
      deviceKey: device.deviceId,
      state: evaluation.state,
      previousState: previousStatus,
      reason: reason || evaluation.reasons.join('; '),
    });
    await recordDeviceActivity({
      device,
      action: 'status_changed',
      description: `Status changed from ${previousStatus} to ${evaluation.state}`,
      actorName: 'System',
      meta: { previousStatus, status: evaluation.state, reasons: evaluation.reasons },
    });
    emitDeviceStatus(device, evaluation.reasons.join('; '));
    if (['offline', 'critical'].includes(evaluation.state)) {
      notifySystem({
        title: `${device.name} is ${evaluation.state}`,
        message: evaluation.reasons.join('; '),
        severity: evaluation.state === 'critical' ? 'critical' : 'warning',
        type: 'device',
        link: `/devices/${device.deviceId}`,
        roles: ['super_admin', 'admin', 'operator'],
        source: { device: device._id },
      }).catch(() => {});
    }
  }

  return evaluation;
}
