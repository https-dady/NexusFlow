import mongoose from 'mongoose';

const systemSettingsSchema = new mongoose.Schema(
  {
    key: { type: String, unique: true, default: 'system' },
    registrationEnabled: { type: Boolean, default: true },
    orgName: { type: String, default: 'NexusFlow', maxlength: 100 },
    timezone: { type: String, default: 'UTC', maxlength: 80 },
    telemetryRetentionDays: { type: Number, min: 1, max: 365, default: 30 },
    simulatorEnabled: { type: Boolean, default: true },
    health: {
      offlineAfterSec: { type: Number, min: 10, max: 86400, default: 90 },
      staleAfterSec: { type: Number, min: 5, max: 86400, default: 45 },
      batteryWarn: { type: Number, min: 0, max: 100, default: 20 },
      batteryCritical: { type: Number, min: 0, max: 100, default: 10 },
      rssiWarn: { type: Number, min: -150, max: 0, default: -85 },
      rssiCritical: { type: Number, min: -150, max: 0, default: -100 },
    },
    simulation: {
      defaultIntervalSec: { type: Number, min: 2, max: 3600, default: 5 },
      autoResume: { type: Boolean, default: true },
    },
    deviceDefaults: {
      type: { type: String, default: 'temperature_humidity' },
      zone: { type: String, default: 'Unassigned' },
    },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

export const SystemSettings = mongoose.model('SystemSettings', systemSettingsSchema);
