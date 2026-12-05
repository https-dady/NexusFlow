import mongoose from 'mongoose';

const telemetrySchema = new mongoose.Schema(
  {
    ts: { type: Date, required: true },
    meta: {
      device: { type: mongoose.Schema.Types.ObjectId, ref: 'Device', required: true },
      deviceKey: { type: String, required: true },
      source: { type: String, enum: ['simulator', 'mqtt'], required: true },
      deviceType: { type: String, default: '' },
    },
    metrics: { type: mongoose.Schema.Types.Mixed, required: true, default: {} },
    quality: { type: mongoose.Schema.Types.Mixed, default: {} },
    seq: { type: Number, default: null },
    backfill: { type: Boolean, default: false },
  },
  {
    timestamps: false,
    collection: 'telemetry',
    autoCreate: false,
    autoIndex: false,
    timeseries: {
      timeField: 'ts',
      metaField: 'meta',
      granularity: 'seconds',
    },
  }
);

telemetrySchema.index({ 'meta.device': 1, ts: -1 });

export const Telemetry = mongoose.model('Telemetry', telemetrySchema);
