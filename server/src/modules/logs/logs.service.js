import { AuditLog } from '../../models/AuditLog.js';
import { DeviceActivity } from '../../models/DeviceActivity.js';
import { RuleExecution } from '../../models/RuleExecution.js';
import { Device } from '../../models/Device.js';
import { Alert } from '../../models/Alert.js';
import { Rule } from '../../models/Rule.js';
import { escapeRegex, paginated, parsePagination } from '../../utils/helpers.js';

const mapDoc = (doc) => {
  const obj = { ...doc, id: String(doc._id) };
  delete obj._id;
  delete obj.__v;
  return obj;
};

function rangeFilter(from, to) {
  if (!from && !to) return null;
  const range = {};
  if (from) range.$gte = new Date(from);
  if (to) range.$lte = new Date(to);
  return range;
}

export async function listAuditLogs(query = {}) {
  const { page, limit, skip } = parsePagination(query, {
    limit: 50,
    allowedSort: ['createdAt'],
    sort: '-createdAt',
  });
  const filter = {};
  if (query.category) filter.category = query.category;
  if (query.action) filter.action = query.action;
  if (query.actor) filter.actorEmail = new RegExp(escapeRegex(query.actor), 'i');
  const createdAt = rangeFilter(query.from, query.to);
  if (createdAt) filter.createdAt = createdAt;
  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search.trim()), 'i');
    filter.$or = [
      { description: regex },
      { actorEmail: regex },
      { action: regex },
      { targetId: regex },
    ];
  }
  const [logs, total] = await Promise.all([
    AuditLog.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    AuditLog.countDocuments(filter),
  ]);
  return paginated(logs.map(mapDoc), total, { page, limit });
}

export async function listRuleExecutions(query = {}) {
  const { page, limit, skip } = parsePagination(query, {
    limit: 50,
    allowedSort: ['createdAt'],
    sort: '-createdAt',
  });
  const filter = {};
  if (query.status) filter.status = query.status;
  if (query.ruleId) filter.rule = query.ruleId;
  if (query.deviceId) filter.deviceKey = query.deviceId;
  const createdAt = rangeFilter(query.from, query.to);
  if (createdAt) filter.createdAt = createdAt;
  const [executions, total, summary] = await Promise.all([
    RuleExecution.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    RuleExecution.countDocuments(filter),
    RuleExecution.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
  ]);
  return {
    ...paginated(executions.map(mapDoc), total, { page, limit }),
    summary: Object.fromEntries(summary.map((row) => [row._id, row.count])),
  };
}

export async function listDeviceActivity(query = {}) {
  const { page, limit, skip } = parsePagination(query, {
    limit: 50,
    allowedSort: ['createdAt'],
    sort: '-createdAt',
  });
  const filter = {};
  if (query.action) filter.action = query.action;
  if (query.deviceId) {
    const device = await Device.findOne({ deviceId: query.deviceId }).select('_id').lean();
    filter.device = device?._id ?? null;
  }
  const createdAt = rangeFilter(query.from, query.to);
  if (createdAt) filter.createdAt = createdAt;
  const [activities, total] = await Promise.all([
    DeviceActivity.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    DeviceActivity.countDocuments(filter),
  ]);
  return paginated(activities.map(mapDoc), total, { page, limit });
}

export async function logSummary() {
  const since = new Date(Date.now() - 86_400_000);
  const [audit24h, executions24h, activity24h, openAlerts, enabledRules] = await Promise.all([
    AuditLog.countDocuments({ createdAt: { $gte: since } }),
    RuleExecution.countDocuments({ createdAt: { $gte: since } }),
    DeviceActivity.countDocuments({ createdAt: { $gte: since } }),
    Alert.countDocuments({ active: true }),
    Rule.countDocuments({ archivedAt: null, enabled: true }),
  ]);
  return { audit24h, executions24h, activity24h, openAlerts, enabledRules };
}
