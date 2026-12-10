import crypto from 'node:crypto';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { Device } from '../../models/Device.js';
import { SimulationRun } from '../../models/SimulationRun.js';
import { SimulationScenario } from '../../models/SimulationScenario.js';
import { ApiError } from '../../utils/apiError.js';
import { escapeRegex, paginated, parsePagination } from '../../utils/helpers.js';
import { recordAudit } from '../audit/audit.service.js';
import { getSettings } from '../settings/settings.service.js';
import { SimulatorAdapter } from '../../adapters/device/simulator.adapter.js';
import { ingestEnvelopeBatch, ingestTelemetry } from '../telemetry/telemetry.service.js';
import { generateBackfillEnvelopes } from './simulator.generator.js';
import { emitSimulation } from '../../sockets/publisher.js';

const activeAdapters = new Map();

const serializeScenario = (scenario) => {
  const obj = scenario.toObject ? scenario.toObject() : { ...scenario };
  obj.id = String(obj._id);
  delete obj._id;
  delete obj.__v;
  return obj;
};

const serializeRun = (run, adapter = null) => {
  const obj = run.toObject ? run.toObject() : { ...run };
  obj.id = String(obj._id);
  delete obj._id;
  delete obj.__v;
  if (obj.device && typeof obj.device === 'object' && obj.device.deviceId) {
    obj.deviceName = obj.device.name;
    obj.deviceId = obj.device.deviceId;
    obj.deviceRef = String(obj.device._id);
  }
  if (obj.scenario && typeof obj.scenario === 'object' && obj.scenario.name) {
    obj.scenarioName = obj.scenario.name;
    obj.scenarioRef = String(obj.scenario._id);
  }
  if (adapter) obj.runtime = adapter.getStatus();
  return obj;
};

function normalizeScenarioPayload(payload, { partial = false } = {}) {
  const result = {};
  if (!partial || payload.name !== undefined) {
    if (!payload.name || !String(payload.name).trim()) {
      throw ApiError.unprocessable('A scenario name is required.');
    }
    result.name = String(payload.name).trim();
  }
  if (payload.description !== undefined) result.description = payload.description;
  if (!partial || payload.intervalSec !== undefined) {
    const interval = Number(payload.intervalSec ?? 5);
    if (!Number.isFinite(interval) || interval < env.simulatorMinIntervalSec || interval > 3600) {
      throw ApiError.unprocessable(
        `The interval must be between ${env.simulatorMinIntervalSec} and 3600 seconds.`
      );
    }
    result.intervalSec = interval;
  }
  if (payload.seed !== undefined) result.seed = String(payload.seed).slice(0, 100);
  if (payload.behavior !== undefined) {
    result.behavior = {
      anomalyChance: Number(payload.behavior.anomalyChance ?? 0),
      sensorFailureChance: Number(payload.behavior.sensorFailureChance ?? 0),
      offlineChance: Number(payload.behavior.offlineChance ?? 0),
      temperatureBias: Number(payload.behavior.temperatureBias ?? 0),
      humidityBias: Number(payload.behavior.humidityBias ?? 0),
    };
    for (const key of ['anomalyChance', 'sensorFailureChance', 'offlineChance']) {
      const value = result.behavior[key];
      if (!Number.isFinite(value) || value < 0 || value > 1) {
        throw ApiError.unprocessable(`${key} must be between 0 and 1.`);
      }
    }
  }
  if (payload.sensorOverrides !== undefined) {
    result.sensorOverrides = (payload.sensorOverrides ?? []).map((override) => ({
      key: override.key,
      base: override.base === null || override.base === undefined ? null : Number(override.base),
      amplitude:
        override.amplitude === null || override.amplitude === undefined
          ? null
          : Number(override.amplitude),
      noise:
        override.noise === null || override.noise === undefined ? null : Number(override.noise),
    }));
  }
  return result;
}

export async function listScenarios(query = {}) {
  const { page, limit, skip } = parsePagination(query, {
    limit: 50,
    allowedSort: ['createdAt', 'name'],
    sort: '-createdAt',
  });
  const filter = { archivedAt: null };
  if (query.templatesOnly === 'true') filter.isTemplate = true;
  if (query.search) filter.name = new RegExp(escapeRegex(query.search.trim()), 'i');
  const [scenarios, total] = await Promise.all([
    SimulationScenario.find(filter)
      .sort({ isTemplate: -1, name: 1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    SimulationScenario.countDocuments(filter),
  ]);
  const activeCounts = await SimulationRun.aggregate([
    { $match: { active: true } },
    { $group: { _id: '$scenario', count: { $sum: 1 } } },
  ]);
  const countMap = new Map(activeCounts.map((row) => [String(row._id), row.count]));
  return paginated(
    scenarios.map((scenario) => ({
      ...scenario,
      id: String(scenario._id),
      _id: undefined,
      activeRuns: countMap.get(String(scenario._id)) ?? 0,
    })),
    total,
    { page, limit }
  );
}

export async function getScenario(scenarioId) {
  const scenario = await SimulationScenario.findOne({ _id: scenarioId, archivedAt: null });
  if (!scenario) throw ApiError.notFound('Scenario not found.');
  return serializeScenario(scenario);
}

export async function createScenario(payload, actor, req) {
  const normalized = normalizeScenarioPayload(payload);
  const scenario = await SimulationScenario.create({
    ...normalized,
    seed: normalized.seed ?? crypto.randomBytes(6).toString('hex'),
    isTemplate: false,
    createdBy: actor._id,
    updatedBy: actor._id,
  });
  await recordAudit({
    user: actor,
    action: 'simulation.scenario_created',
    category: 'simulation',
    description: `Created simulation scenario "${scenario.name}"`,
    targetType: 'scenario',
    targetId: scenario._id,
    req,
  });
  return serializeScenario(scenario);
}

export async function updateScenario(scenarioId, payload, actor, req) {
  const scenario = await SimulationScenario.findOne({ _id: scenarioId, archivedAt: null });
  if (!scenario) throw ApiError.notFound('Scenario not found.');
  if (scenario.isTemplate)
    throw ApiError.forbidden(
      'Template scenarios are read-only. Duplicate this template to edit it.'
    );
  const normalized = normalizeScenarioPayload(payload, { partial: true });
  Object.assign(scenario, normalized);
  scenario.updatedBy = actor._id;
  await scenario.save();
  await recordAudit({
    user: actor,
    action: 'simulation.scenario_updated',
    category: 'simulation',
    description: `Updated simulation scenario "${scenario.name}"`,
    targetType: 'scenario',
    targetId: scenario._id,
    req,
  });
  return serializeScenario(scenario);
}

export async function duplicateScenario(scenarioId, actor, req) {
  const scenario = await SimulationScenario.findOne({ _id: scenarioId, archivedAt: null });
  if (!scenario) throw ApiError.notFound('Scenario not found.');
  const copy = await SimulationScenario.create({
    name: `${scenario.name} (copy)`,
    description: scenario.description,
    intervalSec: scenario.intervalSec,
    seed: crypto.randomBytes(6).toString('hex'),
    behavior: scenario.behavior,
    sensorOverrides: scenario.sensorOverrides,
    isTemplate: false,
    createdBy: actor._id,
    updatedBy: actor._id,
  });
  await recordAudit({
    user: actor,
    action: 'simulation.scenario_duplicated',
    category: 'simulation',
    description: `Duplicated scenario "${scenario.name}"`,
    targetType: 'scenario',
    targetId: copy._id,
    req,
  });
  return serializeScenario(copy);
}

export async function archiveScenario(scenarioId, actor, req) {
  const scenario = await SimulationScenario.findOne({ _id: scenarioId, archivedAt: null });
  if (!scenario) throw ApiError.notFound('Scenario not found.');
  if (scenario.isTemplate) throw ApiError.forbidden('Template scenarios cannot be archived.');
  const active = await SimulationRun.exists({ scenario: scenario._id, active: true });
  if (active)
    throw ApiError.conflict('Stop all active runs for this scenario before archiving it.');
  scenario.archivedAt = new Date();
  scenario.updatedBy = actor._id;
  await scenario.save();
  await recordAudit({
    user: actor,
    action: 'simulation.scenario_archived',
    category: 'simulation',
    description: `Archived simulation scenario "${scenario.name}"`,
    targetType: 'scenario',
    targetId: scenario._id,
    req,
  });
  return { archived: true };
}

export async function listRuns(query = {}) {
  const { page, limit, skip } = parsePagination(query, {
    limit: 20,
    allowedSort: ['createdAt', 'startedAt', 'generatedCount'],
    sort: '-createdAt',
  });
  const filter = {};
  if (query.state) filter.state = query.state;
  if (query.active === 'true') filter.active = true;
  if (query.deviceId) filter.deviceKey = query.deviceId;
  const [runs, total] = await Promise.all([
    SimulationRun.find(filter)
      .populate('device', 'name deviceId')
      .populate('scenario', 'name intervalSec')
      .sort({ active: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit),
    SimulationRun.countDocuments(filter),
  ]);
  return paginated(
    runs.map((run) => serializeRun(run, activeAdapters.get(run.deviceKey)?.adapter)),
    total,
    { page, limit }
  );
}

async function resolveSimulationDevice(deviceId) {
  const device = await Device.findOne({
    archivedAt: null,
    $or: [{ deviceId }, ...(/^[a-f0-9]{24}$/i.test(deviceId) ? [{ _id: deviceId }] : [])],
  });
  if (!device) throw ApiError.notFound('Device not found.');
  if (device.source !== 'simulated') {
    throw ApiError.unprocessable('Only simulated devices can run the built-in simulator.');
  }
  return device;
}

async function resolveScenario(scenarioId, actor) {
  if (scenarioId) {
    const scenario = await SimulationScenario.findOne({ _id: scenarioId, archivedAt: null });
    if (!scenario) throw ApiError.notFound('Scenario not found.');
    return scenario;
  }
  let scenario = await SimulationScenario.findOne({
    archivedAt: null,
    isTemplate: true,
    name: 'Standard telemetry stream',
  });
  if (!scenario) {
    scenario = await SimulationScenario.create({
      name: 'Standard telemetry stream',
      description: 'Balanced steady-state telemetry with occasional small fluctuations.',
      intervalSec: 5,
      seed: 'nexusflow-standard',
      behavior: {
        anomalyChance: 0.01,
        sensorFailureChance: 0.002,
        offlineChance: 0.003,
        temperatureBias: 0,
        humidityBias: 0,
      },
      isTemplate: true,
      createdBy: actor._id,
      updatedBy: actor._id,
    });
  }
  return scenario;
}

function wireAdapter(run, device, scenario, controls = {}) {
  const adapter = new SimulatorAdapter({ device, scenario, run, controls });
  activeAdapters.set(device.deviceId, { adapter, runId: String(run._id) });

  adapter.on('telemetry', async ({ envelope }) => {
    try {
      await ingestTelemetry(envelope, { evaluateRules: true });
      await SimulationRun.updateOne(
        { _id: run._id },
        {
          $inc: { generatedCount: 1 },
          $set: { lastTickAt: new Date(), lastError: '' },
        }
      ).catch(() => {});
    } catch (error) {
      logger.error(
        { error: error.message, device: device.deviceId },
        'Simulator telemetry ingestion failed'
      );
      await SimulationRun.updateOne(
        { _id: run._id },
        { $set: { lastError: error.message.slice(0, 500) } }
      ).catch(() => {});
    }
  });

  adapter.on('tick', ({ lastTickAt }) => {
    SimulationRun.updateOne(
      { _id: run._id },
      {
        $set: {
          lastTickAt,
          nextTickAt: adapter.nextTickAt,
        },
      }
    ).catch(() => {});
    emitSimulation({
      ...run.toObject(),
      deviceKey: device.deviceId,
      generatedCount: adapter.count,
      state: adapter.state,
    });
  });

  adapter.on('status', ({ state, reason }) => {
    logger.info({ device: device.deviceId, state, reason }, 'Simulator adapter status changed');
  });

  adapter.on('error', async (error) => {
    logger.error({ error: error.message, device: device.deviceId }, 'Simulator adapter error');
    await SimulationRun.updateOne(
      { _id: run._id },
      { $set: { lastError: error.message.slice(0, 500) } }
    ).catch(() => {});
  });

  return adapter;
}

export async function startSimulation(payload, actor, req) {
  const settings = await getSettings();
  if (!settings.simulatorEnabled) {
    throw ApiError.forbidden('The simulator is disabled in system settings.');
  }
  const device = await resolveSimulationDevice(payload.deviceId);
  if (device.archivedAt) throw ApiError.unprocessable('Archived devices cannot be simulated.');
  const existing = await SimulationRun.findOne({ device: device._id, active: true });
  if (existing) {
    throw ApiError.conflict(
      `This device already has an active simulation run (${existing.state}).`
    );
  }
  const scenario = await resolveScenario(payload.scenarioId, actor);
  const intervalSec = Number(
    payload.intervalSec ?? scenario.intervalSec ?? settings.simulation.defaultIntervalSec
  );
  if (
    !Number.isFinite(intervalSec) ||
    intervalSec < env.simulatorMinIntervalSec ||
    intervalSec > 3600
  ) {
    throw ApiError.unprocessable(
      `The simulation interval must be between ${env.simulatorMinIntervalSec} and 3600 seconds.`
    );
  }

  let run;
  try {
    run = await SimulationRun.create({
      scenario: scenario._id,
      device: device._id,
      deviceKey: device.deviceId,
      state: 'running',
      active: true,
      seed: payload.seed
        ? String(payload.seed).slice(0, 100)
        : crypto.randomBytes(6).toString('hex'),
      intervalSec,
      startedAt: new Date(),
      createdBy: actor._id,
    });
  } catch (error) {
    if (error.code === 11000) {
      throw ApiError.conflict('This device already has an active simulation run.');
    }
    throw error;
  }

  const adapter = wireAdapter(run, device, scenario);
  await adapter.start();
  emitSimulation({ ...run.toObject(), deviceKey: device.deviceId });

  await recordAudit({
    user: actor,
    action: 'simulation.started',
    category: 'simulation',
    description: `Started simulation for ${device.deviceId} using "${scenario.name}"`,
    targetType: 'simulation',
    targetId: run._id,
    metadata: { intervalSec, scenario: scenario.name },
    req,
  });

  return serializeRun(
    await SimulationRun.findById(run._id)
      .populate('device', 'name deviceId')
      .populate('scenario', 'name intervalSec'),
    adapter
  );
}

async function getRun(runId) {
  const run = await SimulationRun.findById(runId)
    .populate('device', 'name deviceId sensors source archivedAt')
    .populate('scenario', 'name intervalSec behavior sensorOverrides seed');
  if (!run) throw ApiError.notFound('Simulation run not found.');
  return run;
}

export async function pauseSimulation(runId, actor, req) {
  const run = await getRun(runId);
  if (!run.active || run.state !== 'running') {
    throw ApiError.conflict('Only running simulations can be paused.');
  }
  const entry = activeAdapters.get(run.deviceKey);
  entry?.adapter.pause();
  run.state = 'paused';
  run.pausedAt = new Date();
  await run.save();
  emitSimulation({ ...run.toObject(), deviceKey: run.deviceKey });
  await recordAudit({
    user: actor,
    action: 'simulation.paused',
    category: 'simulation',
    description: `Paused simulation for ${run.deviceKey}`,
    targetType: 'simulation',
    targetId: run._id,
    req,
  });
  return serializeRun(run, entry?.adapter);
}

export async function resumeSimulation(runId, actor, req) {
  const run = await getRun(runId);
  if (!run.active || run.state !== 'paused') {
    throw ApiError.conflict('Only paused simulations can be resumed.');
  }
  if (!run.device || run.device.archivedAt) {
    throw ApiError.unprocessable('The device for this run is unavailable or archived.');
  }
  let entry = activeAdapters.get(run.deviceKey);
  if (!entry) {
    const adapter = wireAdapter(run, run.device, run.scenario, run.controls);
    await adapter.start();
    await adapter.pause();
    entry = { adapter, runId: String(run._id) };
  }
  entry.adapter.resume();
  run.state = 'running';
  run.pausedAt = null;
  await run.save();
  emitSimulation({ ...run.toObject(), deviceKey: run.deviceKey });
  await recordAudit({
    user: actor,
    action: 'simulation.resumed',
    category: 'simulation',
    description: `Resumed simulation for ${run.deviceKey}`,
    targetType: 'simulation',
    targetId: run._id,
    req,
  });
  return serializeRun(run, entry.adapter);
}

export async function stopSimulation(runId, actor, req) {
  const run = await getRun(runId);
  if (!run.active) throw ApiError.conflict('This simulation has already stopped.');
  const entry = activeAdapters.get(run.deviceKey);
  entry?.adapter.stop();
  activeAdapters.delete(run.deviceKey);
  run.state = 'stopped';
  run.active = false;
  run.stoppedAt = new Date();
  await run.save();
  emitSimulation({ ...run.toObject(), deviceKey: run.deviceKey });
  await recordAudit({
    user: actor,
    action: 'simulation.stopped',
    category: 'simulation',
    description: `Stopped simulation for ${run.deviceKey}`,
    targetType: 'simulation',
    targetId: run._id,
    req,
  });
  return serializeRun(run);
}

export async function updateSimulationControls(runId, controls, actor, req) {
  const run = await getRun(runId);
  if (!run.active) throw ApiError.conflict('This simulation is not active.');
  const now = Date.now();
  const patch = { ...(run.controls?.toObject?.() ?? run.controls ?? {}) };

  if (controls.offline !== undefined) {
    patch.offline = Boolean(controls.offline);
    patch.offlineUntil = controls.offline
      ? new Date(now + Math.min(3600, Number(controls.durationSec ?? 60)) * 1000)
      : null;
  }
  if (controls.sensorFailure) {
    const durationSec = Math.min(
      3600,
      Math.max(5, Number(controls.sensorFailure.durationSec ?? 60))
    );
    patch.sensorFailures = [
      ...(patch.sensorFailures ?? []).filter(
        (failure) => failure.key !== controls.sensorFailure.key
      ),
      {
        key: controls.sensorFailure.key,
        until: new Date(now + durationSec * 1000),
        reason: controls.sensorFailure.reason ?? 'Injected sensor failure',
      },
    ];
  }
  if (controls.clearSensorFailures) {
    patch.sensorFailures = [];
  }
  if (controls.anomaly) {
    const durationSec = Math.min(3600, Math.max(5, Number(controls.anomaly.durationSec ?? 60)));
    patch.anomalies = [
      ...(patch.anomalies ?? []).filter((entry) => entry.key !== controls.anomaly.key),
      {
        key: controls.anomaly.key,
        value: Number(controls.anomaly.value),
        until: new Date(now + durationSec * 1000),
      },
    ];
  }
  if (controls.clearAnomalies) patch.anomalies = [];
  if (controls.bias) {
    patch.bias = { ...(patch.bias ?? {}), ...controls.bias };
  }

  run.controls = patch;
  await run.save();
  const entry = activeAdapters.get(run.deviceKey);
  entry?.adapter.updateControls(patch);
  emitSimulation({
    ...run.toObject(),
    deviceKey: run.deviceKey,
    generatedCount: entry?.adapter.count ?? run.generatedCount,
  });
  await recordAudit({
    user: actor,
    action: 'simulation.controls_updated',
    category: 'simulation',
    description: `Updated simulation controls for ${run.deviceKey}`,
    targetType: 'simulation',
    targetId: run._id,
    metadata: controls,
    req,
  });
  return serializeRun(run, entry?.adapter);
}

export async function runBackfill(payload, actor, req) {
  const device = await resolveSimulationDevice(payload.deviceId);
  const scenario = await resolveScenario(payload.scenarioId, actor);
  const intervalSec = Number(payload.intervalSec ?? scenario.intervalSec ?? 60);
  if (intervalSec < env.simulatorMinIntervalSec) {
    throw ApiError.unprocessable(
      `The interval cannot be below ${env.simulatorMinIntervalSec} seconds.`
    );
  }
  const to = payload.to ? new Date(payload.to) : new Date();
  const from = payload.from
    ? new Date(payload.from)
    : new Date(to.getTime() - Math.min(env.maxBackfillPoints * intervalSec * 1000, 7 * 86_400_000));
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from >= to) {
    throw ApiError.badRequest('A valid backfill range is required.');
  }
  if (from.getTime() < Date.now() - env.telemetryRetentionDays * 86_400_000) {
    throw ApiError.badRequest('The backfill start is outside the telemetry retention window.');
  }

  const envelopes = generateBackfillEnvelopes({
    device,
    scenario,
    seed: payload.seed ? String(payload.seed).slice(0, 100) : crypto.randomBytes(6).toString('hex'),
    intervalSec,
    from,
    to,
    maxPoints: env.maxBackfillPoints,
  });
  const result = await ingestEnvelopeBatch(device, envelopes, { backfill: true });
  await recordAudit({
    user: actor,
    action: 'simulation.backfilled',
    category: 'simulation',
    description: `Backfilled ${result.inserted} points for ${device.deviceId}`,
    targetType: 'device',
    targetId: device._id,
    metadata: { from, to, intervalSec, skipped: result.skipped },
    req,
  });
  return { ...result, deviceId: device.deviceId, from, to, intervalSec };
}

export async function recoverSimulations() {
  if (activeAdapters.size) return;
  const settings = await getSettings();
  const runs = await SimulationRun.find({ active: true }).populate('device').populate('scenario');
  for (const run of runs) {
    if (!run.device || run.device.archivedAt) {
      run.state = 'stopped';
      run.active = false;
      run.stoppedAt = new Date();
      await run.save();
      continue;
    }
    if (!settings.simulation.autoResume) continue;
    try {
      if (run.state === 'running') {
        const adapter = wireAdapter(run, run.device, run.scenario, run.controls);
        await adapter.start();
        logger.info({ device: run.deviceKey }, 'Simulation resumed after restart');
      }
    } catch (error) {
      logger.error({ error: error.message, device: run.deviceKey }, 'Simulation recovery failed');
      run.lastError = error.message.slice(0, 500);
      await run.save();
    }
  }
}

export async function shutdownSimulations() {
  for (const [deviceKey, entry] of activeAdapters.entries()) {
    try {
      await entry.adapter.shutdown();
    } catch (error) {
      logger.warn({ error: error.message, device: deviceKey }, 'Simulator shutdown failed');
    }
  }
  activeAdapters.clear();
}

export function simulationRuntime() {
  return [...activeAdapters.entries()].map(([deviceKey, entry]) => ({
    deviceId: deviceKey,
    runId: entry.runId,
    ...entry.adapter.getStatus(),
  }));
}

export async function simulationSummary() {
  const [active, byState, totalGenerated] = await Promise.all([
    SimulationRun.countDocuments({ active: true }),
    SimulationRun.aggregate([
      { $match: { active: true } },
      { $group: { _id: '$state', count: { $sum: 1 } } },
    ]),
    SimulationRun.aggregate([
      { $match: { active: true } },
      { $group: { _id: null, total: { $sum: '$generatedCount' } } },
    ]),
  ]);
  return {
    active,
    states: Object.fromEntries(byState.map((row) => [row._id, row.count])),
    generatedThisSession: totalGenerated[0]?.total ?? 0,
    runtime: simulationRuntime(),
    minIntervalSec: env.simulatorMinIntervalSec,
    maxBackfillPoints: env.maxBackfillPoints,
  };
}
