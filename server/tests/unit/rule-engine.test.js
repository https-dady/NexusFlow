import { describe, expect, it } from 'vitest';
import {
  evaluateCondition,
  evaluateRule,
  ruleMatchesDevice,
} from '../../src/modules/rules/rule-engine.service.js';

const rule = {
  conditions: {
    logic: 'AND',
    items: [
      { metric: 'temperature', operator: 'gt', value: 40 },
      { metric: 'humidity', operator: 'lt', value: 70 },
    ],
  },
  deviceSelector: { mode: 'type', deviceTypes: ['temperature_humidity'] },
};

describe('rule engine evaluation', () => {
  it('evaluates every comparison operator', () => {
    expect(evaluateCondition({ metric: 't', operator: 'gt', value: 5 }, { t: 6 }).passed).toBe(
      true
    );
    expect(evaluateCondition({ metric: 't', operator: 'gte', value: 5 }, { t: 5 }).passed).toBe(
      true
    );
    expect(evaluateCondition({ metric: 't', operator: 'lt', value: 5 }, { t: 4 }).passed).toBe(
      true
    );
    expect(evaluateCondition({ metric: 't', operator: 'lte', value: 5 }, { t: 5 }).passed).toBe(
      true
    );
    expect(evaluateCondition({ metric: 't', operator: 'eq', value: 5 }, { t: 5 }).passed).toBe(
      true
    );
    expect(evaluateCondition({ metric: 't', operator: 'neq', value: 5 }, { t: 6 }).passed).toBe(
      true
    );
    expect(
      evaluateCondition({ metric: 't', operator: 'between', value: 5, value2: 10 }, { t: 7 }).passed
    ).toBe(true);
    expect(
      evaluateCondition({ metric: 't', operator: 'outside', value: 5, value2: 10 }, { t: 11 })
        .passed
    ).toBe(true);
  });

  it('treats missing metrics as a failed condition', () => {
    const result = evaluateCondition({ metric: 'missing', operator: 'gt', value: 1 }, {});
    expect(result.passed).toBe(false);
    expect(result.actual).toBeNull();
  });

  it('applies AND and OR logic', () => {
    expect(evaluateRule(rule, { temperature: 45, humidity: 50 }).matched).toBe(true);
    expect(evaluateRule(rule, { temperature: 45, humidity: 80 }).matched).toBe(false);
    const orRule = { ...rule, conditions: { ...rule.conditions, logic: 'OR' } };
    expect(evaluateRule(orRule, { temperature: 45, humidity: 80 }).matched).toBe(true);
  });

  it('matches the configured device selector', () => {
    expect(ruleMatchesDevice(rule, { _id: 'a', type: 'temperature_humidity' })).toBe(true);
    expect(ruleMatchesDevice(rule, { _id: 'b', type: 'energy_meter' })).toBe(false);
    expect(
      ruleMatchesDevice(
        { deviceSelector: { mode: 'device', deviceIds: ['507f1f77bcf86cd799439011'] } },
        { _id: '507f1f77bcf86cd799439011', type: 'custom' }
      )
    ).toBe(true);
    expect(
      ruleMatchesDevice({ deviceSelector: { mode: 'all' } }, { _id: 'x', type: 'custom' })
    ).toBe(true);
  });
});
