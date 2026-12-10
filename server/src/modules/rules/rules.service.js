import { Rule } from '../../models/Rule.js';
import { Device } from '../../models/Device.js';
import { ApiError } from '../../utils/apiError.js';
import { escapeRegex, paginated, parsePagination } from '../../utils/helpers.js';
import { recordAudit } from '../audit/audit.service.js';
import { invalidateRuleCache, testRuleAgainstMetrics } from './rule-engine.service.js';
import { latestTelemetryForDevices } from '../telemetry/telemetry.service.js';
import { notifySystem } from '../notifications/notifications.service.js';

const ROLES = ['super_admin', 'admin', 'operator', 'viewer'];

async function devicesForSelector(selector) {
  if (!selector) return [];
  if (selector.mode === 'all') return Device.find({ archivedAt: null }).lean();
  if (selector.mode === 'type') {
    return Device.find({ archivedAt: null, type: { $in: selector.deviceTypes ?? [] } }).lean();
  }
  if (selector.mode === 'device') {
    return Device.find({ archivedAt: null, _id: { $in: selector.deviceIds ?? [] } }).lean();
  }
  return [];
}

function normalizeSelector(selector) {
  if (!selector || !['all', 'device', 'type'].includes(selector.mode)) {
    throw ApiError.unprocessable('A valid device selector is required.');
  }
  if (selector.mode === 'device' && !(selector.deviceIds ?? []).length) {
    throw ApiError.unprocessable('Select at least one device for this rule.');
  }
  if (selector.mode === 'type' && !(selector.deviceTypes ?? []).length) {
    throw ApiError.unprocessable('Select at least one device type for this rule.');
  }
  return {
    mode: selector.mode,
    deviceIds: selector.mode === 'device' ? selector.deviceIds : [],
    deviceTypes: selector.mode === 'type' ? selector.deviceTypes : [],
  };
}

function normalizeConditions(conditions) {
  const items = conditions?.items ?? [];
  if (!Array.isArray(items) || items.length < 1 || items.length > 10) {
    throw ApiError.unprocessable('A rule needs between 1 and 10 conditions.');
  }
  return {
    logic: conditions?.logic === 'OR' ? 'OR' : 'AND',
    items: items.map((item, index) => {
      if (!item.metric) throw ApiError.unprocessable(`Condition ${index + 1} needs a metric.`);
      if (!['gt', 'gte', 'lt', 'lte', 'eq', 'neq', 'between', 'outside'].includes(item.operator)) {
        throw ApiError.unprocessable(`Condition ${index + 1} has an invalid operator.`);
      }
      const value = Number(item.value);
      if (!Number.isFinite(value)) {
        throw ApiError.unprocessable(`Condition ${index + 1} needs a numeric threshold.`);
      }
      let value2 = null;
      if (item.operator === 'between' || item.operator === 'outside') {
        value2 = Number(item.value2);
        if (!Number.isFinite(value2) || value2 <= value) {
          throw ApiError.unprocessable(
            `Condition ${index + 1} needs an upper threshold greater than its lower threshold.`
          );
        }
      }
      return { metric: item.metric, operator: item.operator, value, value2 };
    }),
  };
}

function normalizeActions(actions) {
  if (!Array.isArray(actions) || actions.length === 0) {
    throw ApiError.unprocessable('A rule needs at least one action.');
  }
  return actions.map((action, index) => {
    if (!['alert', 'notify'].includes(action.type)) {
      throw ApiError.unprocessable(`Action ${index + 1} has an invalid type.`);
    }
    const roles = [...new Set(action.roles ?? [])].filter((role) => ROLES.includes(role));
    if (action.type === 'notify' && roles.length === 0) {
      throw ApiError.unprocessable('A notify action must target at least one role.');
    }
    return {
      type: action.type,
      roles,
      message: action.message ?? '',
    };
  });
}

async function assertMetricsExist(selector, conditions) {
  const devices = await devicesForSelector(selector);
  if (!devices.length) return;
  const known = new Set();
  for (const device of devices) {
    for (const sensor of device.sensors ?? []) {
      if (sensor.enabled !== false) known.add(sensor.key);
    }
  }
  for (const condition of conditions.items) {
    if (!known.has(condition.metric)) {
      throw ApiError.unprocessable(
        `Metric "${condition.metric}" is not configured on the selected devices.`,
        { metric: condition.metric }
      );
    }
  }
}

function selectorLabel(rule) {
  if (rule.deviceSelector.mode === 'all') return 'All devices';
  if (rule.deviceSelector.mode === 'type') {
    return rule.deviceSelector.deviceTypes.map((type) => type.replaceAll('_', ' ')).join(', ');
  }
  return `${rule.deviceSelector.deviceIds.length} selected device(s)`;
}

async function serializeRule(rule) {
  const obj = rule.toObject ? rule.toObject() : { ...rule };
  obj.id = String(obj._id);
  delete obj._id;
  delete obj.__v;
  obj.selectorLabel = selectorLabel(obj);
  const devices = await devicesForSelector(obj.deviceSelector);
  obj.deviceCount = devices.length;
  obj.metrics = [
    ...new Set(devices.flatMap((device) => (device.sensors ?? []).map((sensor) => sensor.key))),
  ];
  obj.conditionCount = obj.conditions?.items?.length ?? 0;
  return obj;
}

export async function listRules(query = {}) {
  const { page, limit, skip, sort } = parsePagination(query, {
    limit: 20,
    allowedSort: ['createdAt', 'name', 'severity', 'triggerCount', 'lastTriggeredAt', 'updatedAt'],
    sort: '-createdAt',
  });
  const filter = { archivedAt: null };
  if (query.enabled === 'true') filter.enabled = true;
  if (query.enabled === 'false') filter.enabled = false;
  if (query.severity) filter.severity = query.severity;
  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search.trim()), 'i');
    filter.$or = [{ name: regex }, { description: regex }];
  }
  const [rules, total] = await Promise.all([
    Rule.find(filter).sort(sort).skip(skip).limit(limit),
    Rule.countDocuments(filter),
  ]);
  const data = [];
  for (const rule of rules) data.push(await serializeRule(rule));
  return paginated(data, total, { page, limit });
}

export async function getRule(ruleId) {
  const rule = await Rule.findOne({ _id: ruleId, archivedAt: null });
  if (!rule) throw ApiError.notFound('Rule not found.');
  return serializeRule(rule);
}

export async function createRule(payload, actor, req) {
  const deviceSelector = normalizeSelector(payload.deviceSelector);
  const conditions = normalizeConditions(payload.conditions);
  const actions = normalizeActions(payload.actions);
  await assertMetricsExist(deviceSelector, conditions);
  const rule = await Rule.create({
    name: payload.name,
    description: payload.description ?? '',
    enabled: payload.enabled !== false,
    severity: payload.severity ?? 'warning',
    deviceSelector,
    conditions,
    actions,
    cooldownSec: payload.cooldownSec ?? 300,
    createdBy: actor._id,
    updatedBy: actor._id,
  });
  invalidateRuleCache();
  await recordAudit({
    user: actor,
    action: 'rule.created',
    category: 'rule',
    description: `Created rule "${rule.name}"`,
    targetType: 'rule',
    targetId: rule._id,
    metadata: { severity: rule.severity },
    req,
  });
  await notifySystem({
    title: 'Rule created',
    message: `${actor.name} created the rule "${rule.name}".`,
    type: 'rule',
    link: '/rules',
    severity: 'info',
    roles: ['super_admin', 'admin'],
    source: { rule: rule._id },
  });
  return serializeRule(rule);
}

export async function updateRule(ruleId, payload, actor, req) {
  const rule = await Rule.findOne({ _id: ruleId, archivedAt: null });
  if (!rule) throw ApiError.notFound('Rule not found.');
  if (payload.deviceSelector) {
    rule.deviceSelector = normalizeSelector(payload.deviceSelector);
  }
  if (payload.conditions) {
    rule.conditions = normalizeConditions(payload.conditions);
  }
  if (payload.actions) {
    rule.actions = normalizeActions(payload.actions);
  }
  if (payload.deviceSelector || payload.conditions) {
    await assertMetricsExist(rule.deviceSelector, rule.conditions);
  }
  if (payload.name !== undefined) rule.name = payload.name;
  if (payload.description !== undefined) rule.description = payload.description;
  if (payload.severity !== undefined) rule.severity = payload.severity;
  if (payload.enabled !== undefined) rule.enabled = payload.enabled;
  if (payload.cooldownSec !== undefined) rule.cooldownSec = payload.cooldownSec;
  rule.updatedBy = actor._id;
  await rule.save();
  invalidateRuleCache();
  await recordAudit({
    user: actor,
    action: 'rule.updated',
    category: 'rule',
    description: `Updated rule "${rule.name}"`,
    targetType: 'rule',
    targetId: rule._id,
    metadata: { fields: Object.keys(payload) },
    req,
  });
  return serializeRule(rule);
}

export async function toggleRule(ruleId, enabled, actor, req) {
  const rule = await Rule.findOne({ _id: ruleId, archivedAt: null });
  if (!rule) throw ApiError.notFound('Rule not found.');
  rule.enabled = Boolean(enabled);
  rule.updatedBy = actor._id;
  await rule.save();
  invalidateRuleCache();
  await recordAudit({
    user: actor,
    action: rule.enabled ? 'rule.enabled' : 'rule.disabled',
    category: 'rule',
    description: `${rule.enabled ? 'Enabled' : 'Disabled'} rule "${rule.name}"`,
    targetType: 'rule',
    targetId: rule._id,
    req,
  });
  return serializeRule(rule);
}

export async function archiveRule(ruleId, actor, req) {
  const rule = await Rule.findOne({ _id: ruleId, archivedAt: null });
  if (!rule) throw ApiError.notFound('Rule not found.');
  rule.archivedAt = new Date();
  rule.enabled = false;
  rule.updatedBy = actor._id;
  await rule.save();
  invalidateRuleCache();
  await recordAudit({
    user: actor,
    action: 'rule.archived',
    category: 'rule',
    description: `Archived rule "${rule.name}"`,
    targetType: 'rule',
    targetId: rule._id,
    req,
  });
  return { archived: true, id: String(rule._id) };
}

export async function duplicateRule(ruleId, actor, req) {
  const rule = await Rule.findOne({ _id: ruleId, archivedAt: null });
  if (!rule) throw ApiError.notFound('Rule not found.');
  const copy = await Rule.create({
    name: `${rule.name} (copy)`,
    description: rule.description,
    enabled: false,
    severity: rule.severity,
    deviceSelector: rule.deviceSelector,
    conditions: rule.conditions,
    actions: rule.actions,
    cooldownSec: rule.cooldownSec,
    createdBy: actor._id,
    updatedBy: actor._id,
  });
  invalidateRuleCache();
  await recordAudit({
    user: actor,
    action: 'rule.duplicated',
    category: 'rule',
    description: `Duplicated rule "${rule.name}"`,
    targetType: 'rule',
    targetId: copy._id,
    req,
  });
  return serializeRule(copy);
}

export async function testRule(ruleId) {
  const rule = await Rule.findOne({ _id: ruleId, archivedAt: null }).lean();
  if (!rule) throw ApiError.notFound('Rule not found.');
  const devices = await devicesForSelector(rule.deviceSelector);
  const latest = await latestTelemetryForDevices(devices.map((device) => device._id));
  const results = devices.slice(0, 50).map((device) => {
    const telemetry = latest.get(String(device._id));
    const evaluated = testRuleAgainstMetrics(rule, device, telemetry?.metrics ?? {});
    return { ...evaluated, ts: telemetry?.ts ?? null };
  });
  return { rule: { id: String(rule._id), name: rule.name }, results };
}

export async function ruleOptions() {
  const devices = await Device.find({ archivedAt: null })
    .select('deviceId name type sensors.key sensors.label sensors.unit')
    .lean();
  const metricMap = new Map();
  for (const device of devices) {
    for (const sensor of device.sensors ?? []) {
      if (!metricMap.has(sensor.key)) {
        metricMap.set(sensor.key, { key: sensor.key, label: sensor.label, unit: sensor.unit });
      }
    }
  }
  return {
    metrics: [...metricMap.values()],
    deviceTypes: [...new Set(devices.map((device) => device.type))],
    operators: [
      { value: 'gt', label: 'Greater than' },
      { value: 'gte', label: 'Greater than or equal' },
      { value: 'lt', label: 'Less than' },
      { value: 'lte', label: 'Less than or equal' },
      { value: 'eq', label: 'Equal to' },
      { value: 'neq', label: 'Not equal to' },
      { value: 'between', label: 'Between' },
      { value: 'outside', label: 'Outside range' },
    ],
    severities: ['info', 'warning', 'critical'],
    roles: ROLES,
    devices: devices.map((device) => ({
      id: String(device._id),
      deviceId: device.deviceId,
      name: device.name,
      type: device.type,
    })),
  };
}
