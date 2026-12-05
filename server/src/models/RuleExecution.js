import mongoose from 'mongoose';

const ruleExecutionSchema = new mongoose.Schema(
  {
    rule: { type: mongoose.Schema.Types.ObjectId, ref: 'Rule', required: true },
    ruleName: { type: String, required: true },
    device: { type: mongoose.Schema.Types.ObjectId, ref: 'Device', required: true },
    deviceKey: { type: String, required: true },
    status: {
      type: String,
      enum: ['triggered', 'suppressed', 'error'],
      required: true,
      index: true,
    },
    severity: { type: String, default: 'warning' },
    metrics: { type: mongoose.Schema.Types.Mixed, default: {} },
    conditionResults: { type: mongoose.Schema.Types.Mixed, default: {} },
    message: { type: String, default: '' },
    alert: { type: mongoose.Schema.Types.ObjectId, ref: 'Alert', default: null },
    durationMs: { type: Number, default: 0 },
    error: { type: String, default: '' },
  },
  { timestamps: true }
);

ruleExecutionSchema.index({ rule: 1, createdAt: -1 });
ruleExecutionSchema.index({ device: 1, createdAt: -1 });
ruleExecutionSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });

export const RuleExecution = mongoose.model('RuleExecution', ruleExecutionSchema);
