import mongoose from 'mongoose';
import { ROLES } from '../config/permissions.js';

export const RULE_OPERATORS = ['gt', 'gte', 'lt', 'lte', 'eq', 'neq', 'between', 'outside'];
export const RULE_SEVERITIES = ['info', 'warning', 'critical'];

const conditionSchema = new mongoose.Schema(
  {
    metric: { type: String, required: true, trim: true, maxlength: 50 },
    operator: { type: String, enum: RULE_OPERATORS, required: true },
    value: { type: Number, required: true },
    value2: { type: Number, default: null },
  },
  { _id: false }
);

const actionSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ['alert', 'notify'], required: true },
    roles: [{ type: String, enum: ROLES }],
    message: { type: String, default: '', maxlength: 500 },
  },
  { _id: false }
);

const ruleSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    description: { type: String, default: '', maxlength: 500 },
    enabled: { type: Boolean, default: true, index: true },
    severity: { type: String, enum: RULE_SEVERITIES, default: 'warning' },
    deviceSelector: {
      mode: { type: String, enum: ['all', 'device', 'type'], required: true },
      deviceIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Device' }],
      deviceTypes: [{ type: String }],
    },
    conditions: {
      logic: { type: String, enum: ['AND', 'OR'], default: 'AND' },
      items: {
        type: [conditionSchema],
        validate: {
          validator: (items) => Array.isArray(items) && items.length > 0 && items.length <= 10,
          message: 'A rule must contain between 1 and 10 conditions.',
        },
      },
    },
    actions: {
      type: [actionSchema],
      validate: {
        validator: (actions) => Array.isArray(actions) && actions.length > 0,
        message: 'A rule must define at least one action.',
      },
    },
    cooldownSec: { type: Number, min: 0, max: 86400, default: 300 },
    triggerCount: { type: Number, default: 0 },
    lastTriggeredAt: { type: Date, default: null },
    lastEvaluatedAt: { type: Date, default: null },
    archivedAt: { type: Date, default: null, index: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

ruleSchema.index({ severity: 1, enabled: 1 });
ruleSchema.index({ 'deviceSelector.mode': 1 });

export const Rule = mongoose.model('Rule', ruleSchema);
