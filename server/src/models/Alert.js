import mongoose from 'mongoose';

const alertSchema = new mongoose.Schema(
  {
    rule: { type: mongoose.Schema.Types.ObjectId, ref: 'Rule', default: null, index: true },
    ruleName: { type: String, default: '' },
    device: { type: mongoose.Schema.Types.ObjectId, ref: 'Device', required: true, index: true },
    deviceKey: { type: String, required: true },
    deviceName: { type: String, required: true },
    severity: {
      type: String,
      enum: ['info', 'warning', 'critical'],
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: ['open', 'acknowledged', 'resolved'],
      default: 'open',
      index: true,
    },
    active: { type: Boolean, default: true, index: true },
    dedupeKey: { type: String, required: true },
    title: { type: String, required: true, maxlength: 200 },
    message: { type: String, required: true, maxlength: 1000 },
    metrics: { type: mongoose.Schema.Types.Mixed, default: {} },
    occurrenceCount: { type: Number, default: 1 },
    lastObservedAt: { type: Date, default: Date.now },
    lastCountedAt: { type: Date, default: Date.now },
    triggeredAt: { type: Date, default: Date.now },
    readAt: { type: Date, default: null },
    acknowledgedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    acknowledgedAt: { type: Date, default: null },
    resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    resolvedAt: { type: Date, default: null },
    resolutionNote: { type: String, default: '', maxlength: 1000 },
  },
  { timestamps: true }
);

alertSchema.index({ status: 1, severity: 1, triggeredAt: -1 });
alertSchema.index({ device: 1, triggeredAt: -1 });
alertSchema.index({ rule: 1, device: 1, triggeredAt: -1 });
alertSchema.index(
  { dedupeKey: 1 },
  { unique: true, partialFilterExpression: { active: true }, name: 'active_alert_dedupe' }
);

export const Alert = mongoose.model('Alert', alertSchema);
