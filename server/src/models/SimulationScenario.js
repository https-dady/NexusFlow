import mongoose from 'mongoose';

const simulationScenarioSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    description: { type: String, default: '', maxlength: 500 },
    intervalSec: { type: Number, min: 2, max: 3600, default: 5 },
    seed: { type: String, required: true, maxlength: 100 },
    behavior: {
      anomalyChance: { type: Number, min: 0, max: 1, default: 0 },
      sensorFailureChance: { type: Number, min: 0, max: 1, default: 0 },
      offlineChance: { type: Number, min: 0, max: 1, default: 0 },
      temperatureBias: { type: Number, min: -30, max: 30, default: 0 },
      humidityBias: { type: Number, min: -50, max: 50, default: 0 },
    },
    sensorOverrides: [
      {
        key: { type: String, required: true },
        base: { type: Number, default: null },
        amplitude: { type: Number, default: null },
        noise: { type: Number, default: null },
      },
    ],
    isTemplate: { type: Boolean, default: false },
    archivedAt: { type: Date, default: null, index: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

simulationScenarioSchema.index({ name: 1 });
simulationScenarioSchema.index({ isTemplate: 1, archivedAt: 1 });

export const SimulationScenario = mongoose.model('SimulationScenario', simulationScenarioSchema);
