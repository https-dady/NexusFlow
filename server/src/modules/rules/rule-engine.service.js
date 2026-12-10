import { Alert } from '../../models/Alert.js';
import { Rule } from '../../models/Rule.js';
import { RuleExecution } from '../../models/RuleExecution.js';
import { logger } from '../../config/logger.js';
import { emitAlert } from '../../sockets/publisher.js';
import { autoResolveAlert } from '../alerts/alerts.service.js';
import { notifyAlert } from '../notifications/notifications.service.js';

const CACHE_MS = 15_000;
let ruleCache = { items: [], loadedAt: 0 };

export function invalidateRuleCache() {
  ruleCache = { items: [], loadedAt: 0 };
}

export async function getActiveRules(force = false) {
  if (!force && Date.now() - ruleCache.loadedAt < CACHE_MS) return ruleCache.items;
  const rules = await Rule.find({ enabled: true, archivedAt: null }).lean();
  ruleCache = { items: rules, loadedAt: Date.now() };
  return rules;
}

export function ruleMatchesDevice(rule, device) {
  const selector = rule.deviceSelector ?? { mode: 'all' };
  if (selector.mode === 'all') return true;
  if (selector.mode === 'type') {
    return (selector.deviceTypes ?? []).includes(device.type);
  }
  if (selector.mode === 'device') {
    return (selector.deviceIds ?? []).some((id) => String(id) === String(device._id));
  }
  return false;
}

export function evaluateCondition(condition, metrics) {
  const actual = metrics?.[condition.metric];
  const hasValue = typeof actual === 'number' && Number.isFinite(actual);
  if (!hasValue) {
    return {
      metric: condition.metric,
      operator: condition.operator,
      value: condition.value,
      value2: condition.value2,
      actual: null,
      passed: false,
    };
  }
  let passed = false;
  switch (condition.operator) {
    case 'gt':
      passed = actual > condition.value;
      break;
    case 'gte':
      passed = actual >= condition.value;
      break;
    case 'lt':
      passed = actual < condition.value;
      break;
    case 'lte':
      passed = actual <= condition.value;
      break;
    case 'eq':
      passed = Math.abs(actual - condition.value) < 1e-9;
      break;
    case 'neq':
      passed = Math.abs(actual - condition.value) >= 1e-9;
      break;
    case 'between':
      passed = actual >= condition.value && actual <= (condition.value2 ?? condition.value);
      break;
    case 'outside':
      passed = actual < condition.value || actual > (condition.value2 ?? condition.value);
      break;
    default:
      passed = false;
  }
  return {
    metric: condition.metric,
    operator: condition.operator,
    value: condition.value,
    value2: condition.value2 ?? null,
    actual,
    passed,
  };
}

export function evaluateRule(rule, metrics) {
  const items = rule.conditions?.items ?? [];
  const logic = rule.conditions?.logic ?? 'AND';
  const results = items.map((condition) => evaluateCondition(condition, metrics));
  const matched =
    logic === 'AND'
      ? results.every((result) => result.passed)
      : results.some((result) => result.passed);
  return { matched, logic, results };
}

const describeOperator = (result) => {
  const value2 =
    result.value2 === null || result.value2 === undefined ? '' : ` and ${result.value2}`;
  switch (result.operator) {
    case 'gt':
      return `> ${result.value}`;
    case 'gte':
      return `>= ${result.value}`;
    case 'lt':
      return `< ${result.value}`;
    case 'lte':
      return `<= ${result.value}`;
    case 'eq':
      return `= ${result.value}`;
    case 'neq':
      return `≠ ${result.value}`;
    case 'between':
      return `between ${result.value}${value2}`;
    case 'outside':
      return `outside ${result.value}${value2}`;
    default:
      return result.operator;
  }
};

export function buildAlertMessage(rule, device, evaluation) {
  const summary = evaluation.results
    .map((result) =>
      result.actual === null
        ? `${result.metric} has no reading (expected ${describeOperator(result)})`
        : `${result.metric} is ${result.actual} (expected ${describeOperator(result)})`
    )
    .join('; ');
  const template = (rule.actions ?? []).find((action) => action.type === 'alert')?.message;
  const fallback = `${device.name} (${device.deviceId}) triggered "${rule.name}". ${summary}.`;
  if (!template) return fallback;
  const firstActual = evaluation.results.find((result) => result.actual !== null);
  return template
    .replaceAll('{device}', device.name)
    .replaceAll('{deviceId}', device.deviceId)
    .replaceAll('{rule}', rule.name)
    .replaceAll('{metric}', firstActual?.metric ?? '')
    .replaceAll('{value}', firstActual?.actual ?? '')
    .slice(0, 1000);
}

async function recordExecution(rule, device, status, evaluation, extras = {}) {
  try {
    await RuleExecution.create({
      rule: rule._id,
      ruleName: rule.name,
      device: device._id,
      deviceKey: device.deviceId,
      status,
      severity: rule.severity,
      metrics: Object.fromEntries(
        evaluation.results
          .filter((result) => result.actual !== null)
          .map((result) => [result.metric, result.actual])
      ),
      conditionResults: evaluation.results,
      message: extras.message ?? '',
      alert: extras.alert ?? null,
      durationMs: extras.durationMs ?? 0,
      error: extras.error ?? '',
    });
  } catch (error) {
    logger.error({ error: error.message, rule: rule.name }, 'Failed to record rule execution');
  }
}

async function markRuleTriggered(rule) {
  await Rule.updateOne(
    { _id: rule._id },
    {
      $inc: { triggerCount: 1 },
      $set: { lastTriggeredAt: new Date(), lastEvaluatedAt: new Date() },
    }
  ).catch(() => {});
}

async function markRuleEvaluated(rule) {
  await Rule.updateOne({ _id: rule._id }, { $set: { lastEvaluatedAt: new Date() } }).catch(
    () => {}
  );
}

async function createAlertForRule(rule, device, evaluation, message) {
  const dedupeKey = `rule:${rule._id}:device:${device._id}`;
  try {
    const alert = await Alert.create({
      rule: rule._id,
      ruleName: rule.name,
      device: device._id,
      deviceKey: device.deviceId,
      deviceName: device.name,
      severity: rule.severity,
      status: 'open',
      active: true,
      dedupeKey,
      title: rule.name,
      message,
      metrics: Object.fromEntries(
        evaluation.results
          .filter((result) => result.actual !== null)
          .map((result) => [result.metric, result.actual])
      ),
      occurrenceCount: 1,
      triggeredAt: new Date(),
      lastObservedAt: new Date(),
      lastCountedAt: new Date(),
    });
    return { alert, created: true };
  } catch (error) {
    if (error.code !== 11000) throw error;
    const existing = await Alert.findOne({ dedupeKey, active: true });
    return { alert: existing, created: false };
  }
}

async function notifyRuleAlert(rule, alert) {
  const actions = rule.actions ?? [];
  const notifyActions = actions.filter((action) => action.type === 'notify');
  if (!notifyActions.length) return;
  const roles = [...new Set(notifyActions.flatMap((action) => action.roles ?? []))];
  await notifyAlert(alert, { roles });
}

async function handleMatchedRule(rule, device, telemetry, evaluation) {
  const startedAt = Date.now();
  const message = buildAlertMessage(rule, device, evaluation);
  const dedupeKey = `rule:${rule._id}:device:${device._id}`;
  const now = new Date();
  const cooldownMs = Math.max(0, Number(rule.cooldownSec ?? 300)) * 1000;

  let activeAlert = await Alert.findOne({ dedupeKey, active: true });
  if (!activeAlert) {
    const recent = await Alert.findOne({ dedupeKey }).sort({ triggeredAt: -1 });
    if (recent && now.getTime() - new Date(recent.triggeredAt).getTime() < cooldownMs) {
      await recordExecution(rule, device, 'suppressed', evaluation, {
        message: `Cooldown active after a recent alert. ${message}`,
        durationMs: Date.now() - startedAt,
      });
      await markRuleEvaluated(rule);
      return;
    }
    const { alert, created } = await createAlertForRule(rule, device, evaluation, message);
    if (!alert) return;
    activeAlert = alert;
    if (created) {
      emitAlert(alert, 'new');
      await notifyRuleAlert(rule, alert);
      await markRuleTriggered(rule);
      await recordExecution(rule, device, 'triggered', evaluation, {
        message,
        alert: alert._id,
        durationMs: Date.now() - startedAt,
      });
      return;
    }
  }

  const lastCounted = new Date(activeAlert.lastCountedAt ?? activeAlert.triggeredAt).getTime();
  const withinCooldown = now.getTime() - lastCounted < cooldownMs;
  if (withinCooldown) {
    await Alert.updateOne(
      { _id: activeAlert._id },
      {
        $set: {
          lastObservedAt: now,
          message,
          metrics: Object.fromEntries(
            evaluation.results
              .filter((result) => result.actual !== null)
              .map((result) => [result.metric, result.actual])
          ),
        },
      }
    );
    await recordExecution(rule, device, 'suppressed', evaluation, {
      message: `Occurrence suppressed by the ${rule.cooldownSec}s cooldown. ${message}`,
      alert: activeAlert._id,
      durationMs: Date.now() - startedAt,
    });
    await markRuleEvaluated(rule);
    return;
  }

  const updated = await Alert.findOneAndUpdate(
    { _id: activeAlert._id, active: true },
    {
      $inc: { occurrenceCount: 1 },
      $set: {
        lastObservedAt: now,
        lastCountedAt: now,
        message,
        metrics: Object.fromEntries(
          evaluation.results
            .filter((result) => result.actual !== null)
            .map((result) => [result.metric, result.actual])
        ),
      },
    },
    { returnDocument: 'after' }
  );
  if (updated) {
    emitAlert(updated, 'updated');
    await notifyRuleAlert(rule, updated);
    await markRuleTriggered(rule);
    await recordExecution(rule, device, 'triggered', evaluation, {
      message,
      alert: updated._id,
      durationMs: Date.now() - startedAt,
    });
  }
}

export async function processTelemetryRules(device, telemetry) {
  const rules = await getActiveRules();
  if (!rules.length) return { evaluated: 0, triggered: 0 };
  let evaluated = 0;

  for (const rule of rules) {
    if (!ruleMatchesDevice(rule, device)) continue;
    evaluated += 1;
    const evaluation = evaluateRule(rule, telemetry.metrics ?? {});
    try {
      if (evaluation.matched) {
        await handleMatchedRule(rule, device, telemetry, evaluation);
      } else {
        const dedupeKey = `rule:${rule._id}:device:${device._id}`;
        const active = await Alert.findOne({ dedupeKey, active: true });
        if (active) {
          await autoResolveAlert(active, 'Auto-resolved: the rule condition is no longer true.');
        }
      }
    } catch (error) {
      logger.error(
        { error: error.message, rule: rule.name, device: device.deviceId },
        'Rule processing error'
      );
      await recordExecution(rule, device, 'error', evaluation, {
        message: 'Rule evaluation failed.',
        error: error.message,
      });
    }
  }
  return { evaluated };
}

export async function testRuleAgainstMetrics(rule, device, metrics) {
  const matches = ruleMatchesDevice(rule, device);
  const evaluation = evaluateRule(rule, metrics ?? {});
  return {
    device: { id: String(device._id), deviceId: device.deviceId, name: device.name },
    selected: matches,
    matched: matches && evaluation.matched,
    results: evaluation.results,
  };
}
