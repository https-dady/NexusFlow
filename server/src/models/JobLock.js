import mongoose from 'mongoose';

const jobLockSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, unique: true },
    owner: { type: String, required: true },
    leaseUntil: { type: Date, required: true, index: true },
    heartbeatAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

export const JobLock = mongoose.model('JobLock', jobLockSchema);
