import mongoose from 'mongoose';

const deviceActivitySchema = new mongoose.Schema(
  {
    device: { type: mongoose.Schema.Types.ObjectId, ref: 'Device', required: true, index: true },
    deviceKey: { type: String, required: true },
    action: { type: String, required: true, maxlength: 80 },
    description: { type: String, required: true, maxlength: 500 },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    actorName: { type: String, default: 'System' },
    meta: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true }
);

deviceActivitySchema.index({ device: 1, createdAt: -1 });
deviceActivitySchema.index({ createdAt: 1 }, { expireAfterSeconds: 180 * 24 * 60 * 60 });

export const DeviceActivity = mongoose.model('DeviceActivity', deviceActivitySchema);
