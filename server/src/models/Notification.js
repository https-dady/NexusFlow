import mongoose from 'mongoose';

const notificationSchema = new mongoose.Schema(
  {
    recipient: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    type: {
      type: String,
      enum: ['alert', 'device', 'rule', 'system', 'simulation'],
      default: 'system',
    },
    title: { type: String, required: true, maxlength: 200 },
    message: { type: String, required: true, maxlength: 1000 },
    severity: {
      type: String,
      enum: ['info', 'warning', 'critical'],
      default: 'info',
    },
    readAt: { type: Date, default: null },
    link: { type: String, default: '', maxlength: 300 },
    source: {
      device: { type: mongoose.Schema.Types.ObjectId, ref: 'Device', default: null },
      rule: { type: mongoose.Schema.Types.ObjectId, ref: 'Rule', default: null },
      alert: { type: mongoose.Schema.Types.ObjectId, ref: 'Alert', default: null },
    },
  },
  { timestamps: true }
);

notificationSchema.index({ recipient: 1, readAt: 1, createdAt: -1 });
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });

export const Notification = mongoose.model('Notification', notificationSchema);
