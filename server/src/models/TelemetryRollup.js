import mongoose from 'mongoose';
import { env } from '../config/env.js';

const telemetryRollupSchema = new mongoose.Schema(
  {
    device: { type: mongoose.Schema.Types.ObjectId, ref: 'Device', required: true },
    deviceKey: { type: String, required: true },
    resolution: { type: String, enum: ['1m', '1h'], required: true },
    bucketStart: { type: Date, required: true },
    metrics: { type: mongoose.Schema.Types.Mixed, default: {} },
    sampleCount: { type: Number, default: 0 },
    expireAt: { type: Date, required: true },
  },
  { timestamps: true }
);

telemetryRollupSchema.index({ device: 1, resolution: 1, bucketStart: 1 }, { unique: true });
telemetryRollupSchema.index({ expireAt: 1 }, { expireAfterSeconds: 0 });
telemetryRollupSchema.index({ resolution: 1, bucketStart: -1 });
telemetryRollupSchema.index({ device: 1, resolution: 1, bucketStart: -1 });

export const ROLLUP_RETENTION = {
  '1m': env.ROLLUP_1M_RETENTION_DAYS,
  '1h': env.ROLLUP_1H_RETENTION_DAYS,
};

export const TelemetryRollup = mongoose.model('TelemetryRollup', telemetryRollupSchema);
