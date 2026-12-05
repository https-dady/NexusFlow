import mongoose from 'mongoose';

const failureSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    until: { type: Date, required: true },
    reason: { type: String, default: 'Injected sensor failure' },
  },
  { _id: false }
);

const anomalySchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    value: { type: Number, required: true },
    until: { type: Date, required: true },
  },
  { _id: false }
);

const simulationRunSchema = new mongoose.Schema(
  {
    scenario: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SimulationScenario',
      required: true,
    },
    device: { type: mongoose.Schema.Types.ObjectId, ref: 'Device', required: true, index: true },
    deviceKey: { type: String, required: true },
    state: {
      type: String,
      enum: ['running', 'paused', 'stopped', 'completed', 'error'],
      default: 'running',
      index: true,
    },
    active: { type: Boolean, default: true, index: true },
    seed: { type: String, required: true },
    intervalSec: { type: Number, required: true, min: 2, max: 3600 },
    generatedCount: { type: Number, default: 0 },
    startedAt: { type: Date, default: Date.now },
    pausedAt: { type: Date, default: null },
    stoppedAt: { type: Date, default: null },
    lastTickAt: { type: Date, default: null },
    nextTickAt: { type: Date, default: null },
    controls: {
      offline: { type: Boolean, default: false },
      offlineUntil: { type: Date, default: null },
      sensorFailures: { type: [failureSchema], default: [] },
      anomalies: { type: [anomalySchema], default: [] },
      bias: { type: mongoose.Schema.Types.Mixed, default: {} },
    },
    lastError: { type: String, default: '' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

simulationRunSchema.index({ state: 1, createdAt: -1 });
simulationRunSchema.index(
  { device: 1 },
  { unique: true, partialFilterExpression: { active: true }, name: 'one_active_run_per_device' }
);

export const SimulationRun = mongoose.model('SimulationRun', simulationRunSchema);
