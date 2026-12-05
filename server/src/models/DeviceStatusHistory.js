import mongoose from 'mongoose';

const deviceStatusHistorySchema = new mongoose.Schema(
  {
    device: { type: mongoose.Schema.Types.ObjectId, ref: 'Device', required: true, index: true },
    deviceKey: { type: String, required: true },
    state: {
      type: String,
      enum: ['online', 'offline', 'warning', 'critical', 'maintenance'],
      required: true,
    },
    previousState: { type: String, default: null },
    reason: { type: String, default: '', maxlength: 500 },
    changedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

deviceStatusHistorySchema.index({ device: 1, changedAt: -1 });
deviceStatusHistorySchema.index({ changedAt: 1 }, { expireAfterSeconds: 365 * 24 * 60 * 60 });

export const DeviceStatusHistory = mongoose.model('DeviceStatusHistory', deviceStatusHistorySchema);
