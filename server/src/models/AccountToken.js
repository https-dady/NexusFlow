import mongoose from 'mongoose';

const accountTokenSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    type: { type: String, enum: ['password_reset', 'invite'], required: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
    requestedIp: { type: String, default: '' },
  },
  { timestamps: true }
);

accountTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
accountTokenSchema.index({ user: 1, type: 1, createdAt: -1 });

export const AccountToken = mongoose.model('AccountToken', accountTokenSchema);
