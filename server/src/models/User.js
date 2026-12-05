import mongoose from 'mongoose';
import { ROLES, permissionsForRole, ROLE_LABELS } from '../config/permissions.js';

const notificationPreferencesSchema = new mongoose.Schema(
  {
    alerts: { type: Boolean, default: true },
    deviceStatus: { type: Boolean, default: true },
    ruleExecution: { type: Boolean, default: false },
    system: { type: Boolean, default: true },
    emailAlerts: { type: Boolean, default: false },
    emailSeverity: {
      type: String,
      enum: ['warning', 'critical'],
      default: 'critical',
    },
  },
  { _id: false }
);

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
    },
    passwordHash: { type: String, select: false, default: null },
    role: { type: String, enum: ROLES, default: 'viewer', index: true },
    status: {
      type: String,
      enum: ['active', 'suspended', 'invited'],
      default: 'active',
      index: true,
    },
    avatarColor: { type: String, default: '#FD8549' },
    timezone: { type: String, default: 'UTC', maxlength: 80 },
    preferences: { type: notificationPreferencesSchema, default: () => ({}) },
    lastLoginAt: { type: Date, default: null },
    lastLoginIp: { type: String, default: null },
    failedLoginAttempts: { type: Number, default: 0 },
    lockedUntil: { type: Date, default: null },
    passwordChangedAt: { type: Date, default: null },
    tokenVersion: { type: Number, default: 0 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

userSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: String(this._id),
    name: this.name,
    email: this.email,
    role: this.role,
    roleLabel: ROLE_LABELS[this.role] ?? this.role,
    status: this.status,
    avatarColor: this.avatarColor,
    timezone: this.timezone,
    preferences: this.preferences,
    lastLoginAt: this.lastLoginAt,
    createdAt: this.createdAt,
    permissions: permissionsForRole(this.role),
  };
};

export const User = mongoose.model('User', userSchema);
