import mongoose from 'mongoose';

const auditLogSchema = new mongoose.Schema(
  {
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    actorEmail: { type: String, default: 'system' },
    actorRole: { type: String, default: 'system' },
    action: { type: String, required: true, maxlength: 100, index: true },
    category: {
      type: String,
      enum: [
        'auth',
        'device',
        'rule',
        'alert',
        'simulation',
        'settings',
        'user',
        'report',
        'system',
        'security',
      ],
      required: true,
      index: true,
    },
    description: { type: String, required: true, maxlength: 500 },
    targetType: { type: String, default: '', maxlength: 50 },
    targetId: { type: String, default: '', maxlength: 100 },
    ip: { type: String, default: '', maxlength: 100 },
    userAgent: { type: String, default: '', maxlength: 500 },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    requestId: { type: String, default: '', maxlength: 100 },
  },
  { timestamps: true }
);

auditLogSchema.index({ createdAt: -1 });
auditLogSchema.index({ category: 1, createdAt: -1 });
auditLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: 365 * 24 * 60 * 60 });

export const AuditLog = mongoose.model('AuditLog', auditLogSchema);
