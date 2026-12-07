import { env } from '../../config/env.js';
import { User } from '../../models/User.js';
import { Session } from '../../models/Session.js';
import { AccountToken } from '../../models/AccountToken.js';
import { ApiError } from '../../utils/apiError.js';
import {
  hashPassword,
  verifyPassword,
  randomToken,
  hashToken,
  randomId,
  signAccessToken,
  refreshExpiry,
  resetExpiry,
  inviteExpiry,
} from '../../utils/security.js';
import { getSettings } from '../settings/settings.service.js';
import { sendInviteEmail, sendPasswordResetEmail } from './email.service.js';
import { recordAudit } from '../audit/audit.service.js';

const avatarColors = ['#FD8549', '#FFC123', '#DDBD72', '#1F8A5B', '#6366F1', '#E11D48'];
const colorFor = (email) =>
  avatarColors[
    email.split('').reduce((sum, char) => sum + char.charCodeAt(0), 0) % avatarColors.length
  ];
const roleRank = { super_admin: 3, admin: 2, operator: 1, viewer: 0 };

const setSessionCookie = (res, token, expiresAt) => {
  res.cookie(env.cookieName, token, {
    httpOnly: true,
    secure: env.isProduction,
    sameSite: 'lax',
    path: '/api/v1/auth',
    expires: expiresAt,
  });
};

const clearSessionCookie = (res) => {
  res.clearCookie(env.cookieName, {
    httpOnly: true,
    secure: env.isProduction,
    sameSite: 'lax',
    path: '/api/v1/auth',
  });
};

async function createSession(user, req, res, { familyId = null } = {}) {
  const refreshToken = randomToken();
  const expiresAt = refreshExpiry();
  const session = await Session.create({
    user: user._id,
    tokenHash: hashToken(refreshToken),
    familyId: familyId ?? randomId(),
    userAgent: req.get('user-agent')?.slice(0, 500) ?? '',
    ip: req.ip,
    expiresAt,
  });
  const accessToken = signAccessToken(user, session._id);
  setSessionCookie(res, refreshToken, expiresAt);
  return { accessToken, refreshToken, session };
}

async function revokeFamily(familyId) {
  await Session.updateMany({ familyId, revokedAt: null }, { $set: { revokedAt: new Date() } });
}

export async function register({ name, email, password }, req, res) {
  const settings = await getSettings();
  if (!settings.registrationEnabled) {
    throw ApiError.forbidden('Public registration is currently disabled.');
  }
  const normalizedEmail = email.toLowerCase().trim();
  const existing = await User.findOne({ email: normalizedEmail });
  if (existing) throw ApiError.conflict('An account with this email already exists.');

  const passwordHash = await hashPassword(password);
  const user = await User.create({
    name: name.trim(),
    email: normalizedEmail,
    passwordHash,
    role: 'viewer',
    status: 'active',
    avatarColor: colorFor(normalizedEmail),
    passwordChangedAt: new Date(),
  });

  await recordAudit({
    user,
    action: 'auth.register',
    category: 'auth',
    description: `${user.email} registered an account`,
    targetType: 'user',
    targetId: user._id,
    req,
  });

  const { accessToken } = await createSession(user, req, res);
  return { user: user.toSafeJSON(), accessToken };
}

export async function login({ email, password }, req, res) {
  const user = await User.findOne({ email: email.toLowerCase().trim() }).select('+passwordHash');
  if (!user) {
    await recordAudit({
      action: 'auth.login_failed',
      category: 'auth',
      description: `Failed login for ${email}`,
      actorEmail: email,
      req,
    });
    throw ApiError.unauthorized('Invalid email or password.', 'INVALID_CREDENTIALS');
  }

  if (user.lockedUntil && user.lockedUntil > new Date()) {
    throw ApiError.tooManyRequests('This account is temporarily locked. Try again later.');
  }

  if (user.status === 'suspended') {
    throw ApiError.forbidden('This account has been suspended.');
  }
  if (user.status === 'invited' || !user.passwordHash) {
    throw ApiError.unauthorized(
      'This account has not been activated. Check your invitation email.',
      'ACCOUNT_NOT_ACTIVATED'
    );
  }

  const valid = await verifyPassword(password, user.passwordHash);
  if (!valid) {
    user.failedLoginAttempts += 1;
    if (user.failedLoginAttempts >= 5) {
      user.lockedUntil = new Date(Date.now() + 15 * 60 * 1000);
      user.failedLoginAttempts = 0;
    }
    await user.save();
    await recordAudit({
      user,
      action: 'auth.login_failed',
      category: 'auth',
      description: `Failed login attempt for ${user.email}`,
      targetType: 'user',
      targetId: user._id,
      req,
    });
    throw ApiError.unauthorized('Invalid email or password.', 'INVALID_CREDENTIALS');
  }

  if (user.lockedUntil && user.lockedUntil <= new Date()) user.lockedUntil = null;
  user.failedLoginAttempts = 0;
  user.lastLoginAt = new Date();
  user.lastLoginIp = req.ip;
  await user.save();

  const { accessToken } = await createSession(user, req, res);
  await recordAudit({
    user,
    action: 'auth.login',
    category: 'auth',
    description: `${user.email} signed in`,
    targetType: 'user',
    targetId: user._id,
    req,
  });
  return { user: user.toSafeJSON(), accessToken };
}

export async function refresh(req, res) {
  const token = req.cookies?.[env.cookieName];
  if (!token) throw ApiError.unauthorized('No refresh session found.', 'NO_REFRESH_TOKEN');
  const tokenHash = hashToken(token);
  const session = await Session.findOne({ tokenHash }).populate('user');
  if (!session) {
    clearSessionCookie(res);
    throw ApiError.unauthorized('Refresh session is invalid.', 'INVALID_REFRESH_TOKEN');
  }

  if (session.revokedAt || session.replacedByTokenHash) {
    await revokeFamily(session.familyId);
    clearSessionCookie(res);
    await recordAudit({
      user: session.user,
      action: 'auth.refresh_reuse_detected',
      category: 'security',
      description: 'A rotated refresh token was reused; the session family was revoked',
      targetType: 'user',
      targetId: session.user?._id,
      req,
    });
    throw ApiError.unauthorized('Session reuse detected. Sign in again.', 'REFRESH_REUSE_DETECTED');
  }

  if (session.expiresAt <= new Date()) {
    session.revokedAt = new Date();
    await session.save();
    clearSessionCookie(res);
    throw ApiError.unauthorized('Refresh session has expired.', 'REFRESH_EXPIRED');
  }

  const user = session.user;
  if (!user || user.status !== 'active' || !user) {
    await revokeFamily(session.familyId);
    clearSessionCookie(res);
    throw ApiError.unauthorized('Account is not active.', 'ACCOUNT_INACTIVE');
  }

  const newToken = randomToken();
  const rotated = await Session.findOneAndUpdate(
    { _id: session._id, revokedAt: null, replacedByTokenHash: null },
    { $set: { replacedByTokenHash: hashToken(newToken) } },
    { returnDocument: 'after' }
  );
  if (!rotated) {
    await revokeFamily(session.familyId);
    clearSessionCookie(res);
    throw ApiError.unauthorized('Session was rotated concurrently.', 'REFRESH_REUSE_DETECTED');
  }

  const expiresAt = refreshExpiry();
  const newSession = await Session.create({
    user: user._id,
    tokenHash: hashToken(newToken),
    familyId: session.familyId,
    userAgent: req.get('user-agent')?.slice(0, 500) ?? '',
    ip: req.ip,
    expiresAt,
  });
  const accessToken = signAccessToken(user, newSession._id);
  setSessionCookie(res, newToken, expiresAt);
  return { user: user.toSafeJSON(), accessToken };
}

export async function logout(req, res) {
  const token = req.cookies?.[env.cookieName];
  if (token) {
    const session = await Session.findOne({ tokenHash: hashToken(token) }).populate('user');
    if (session && !session.revokedAt) {
      session.revokedAt = new Date();
      await session.save();
      await recordAudit({
        user: session.user,
        action: 'auth.logout',
        category: 'auth',
        description: `${session.user?.email ?? 'A user'} signed out`,
        targetType: 'user',
        targetId: session.user?._id,
        req,
      });
    }
  }
  clearSessionCookie(res);
}

export async function logoutAll(req, res) {
  await Session.updateMany(
    { user: req.user._id, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );
  clearSessionCookie(res);
  await recordAudit({
    user: req.user,
    action: 'auth.logout_all',
    category: 'auth',
    description: 'All sessions were revoked',
    targetType: 'user',
    targetId: req.user._id,
    req,
  });
}

export async function forgotPassword({ email }, req) {
  const user = await User.findOne({ email: email.toLowerCase().trim() });
  if (user && user.status !== 'suspended') {
    const token = randomToken();
    await AccountToken.create({
      user: user._id,
      type: 'password_reset',
      tokenHash: hashToken(token),
      expiresAt: resetExpiry(),
      requestedIp: req.ip,
    });
    await sendPasswordResetEmail(user, token);
    await recordAudit({
      user,
      action: 'auth.password_reset_requested',
      category: 'auth',
      description: 'A password reset link was requested',
      targetType: 'user',
      targetId: user._id,
      req,
    });
  }
  return { message: 'If an account exists for that email, a reset link has been sent.' };
}

export async function resetPassword({ token, password }, req, res) {
  const record = await AccountToken.findOne({
    tokenHash: hashToken(token),
    type: 'password_reset',
    usedAt: null,
    expiresAt: { $gt: new Date() },
  }).populate('user');
  if (!record || !record.user) {
    throw ApiError.badRequest('This password reset link is invalid or has expired.');
  }
  const user = await User.findById(record.user._id).select('+passwordHash');
  user.passwordHash = await hashPassword(password);
  user.passwordChangedAt = new Date();
  user.tokenVersion += 1;
  user.status = 'active';
  user.failedLoginAttempts = 0;
  user.lockedUntil = null;
  await user.save();
  record.usedAt = new Date();
  await record.save();
  await Session.updateMany(
    { user: user._id, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );
  await recordAudit({
    user,
    action: 'auth.password_reset',
    category: 'auth',
    description: 'Password was reset',
    targetType: 'user',
    targetId: user._id,
    req,
  });
  const { accessToken } = await createSession(user, req, res);
  return { user: user.toSafeJSON(), accessToken };
}

export async function acceptInvite({ token, name, password }, req, res) {
  const record = await AccountToken.findOne({
    tokenHash: hashToken(token),
    type: 'invite',
    usedAt: null,
    expiresAt: { $gt: new Date() },
  }).populate('user');
  if (!record || !record.user) {
    throw ApiError.badRequest('This invitation is invalid or has expired.');
  }
  const user = await User.findById(record.user._id).select('+passwordHash');
  if (name) user.name = name.trim();
  user.passwordHash = await hashPassword(password);
  user.passwordChangedAt = new Date();
  user.status = 'active';
  user.tokenVersion += 1;
  await user.save();
  record.usedAt = new Date();
  await record.save();
  await recordAudit({
    user,
    action: 'auth.invite_accepted',
    category: 'auth',
    description: `${user.email} accepted their invitation`,
    targetType: 'user',
    targetId: user._id,
    req,
  });
  const { accessToken } = await createSession(user, req, res);
  return { user: user.toSafeJSON(), accessToken };
}

export async function changePassword({ currentPassword, newPassword }, req, _res) {
  const user = await User.findById(req.user._id).select('+passwordHash');
  if (!user.passwordHash || !(await verifyPassword(currentPassword, user.passwordHash))) {
    throw ApiError.badRequest('Your current password is incorrect.');
  }
  user.passwordHash = await hashPassword(newPassword);
  user.passwordChangedAt = new Date();
  user.tokenVersion += 1;
  await user.save();
  await Session.updateMany(
    { user: user._id, revokedAt: null, _id: { $ne: req.auth.sid } },
    { $set: { revokedAt: new Date() } }
  );
  const accessToken = signAccessToken(user, req.auth.sid);
  await recordAudit({
    user,
    action: 'auth.password_changed',
    category: 'auth',
    description: 'Password changed; other sessions were revoked',
    targetType: 'user',
    targetId: user._id,
    req,
  });
  return { accessToken };
}

export async function listSessions(req) {
  const sessions = await Session.find({
    user: req.user._id,
    revokedAt: null,
    expiresAt: { $gt: new Date() },
  })
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();
  return sessions.map((session) => ({
    id: String(session._id),
    userAgent: session.userAgent,
    ip: session.ip,
    createdAt: session.createdAt,
    expiresAt: session.expiresAt,
    current: String(session._id) === String(req.auth.sid),
  }));
}

export async function revokeSession(sessionId, req, res) {
  const session = await Session.findOne({
    _id: sessionId,
    user: req.user._id,
    revokedAt: null,
  });
  if (!session) throw ApiError.notFound('Session not found.');
  session.revokedAt = new Date();
  await session.save();
  if (String(session._id) === String(req.auth.sid)) clearSessionCookie(res);
  await recordAudit({
    user: req.user,
    action: 'auth.session_revoked',
    category: 'auth',
    description: 'A session was revoked',
    targetType: 'session',
    targetId: session._id,
    req,
  });
}

export async function inviteUser({ name, email, role }, actor, req) {
  if (actor.role !== 'super_admin' && (roleRank[role] ?? 0) >= roleRank[actor.role]) {
    throw ApiError.forbidden('You cannot invite a user at or above your own role level.');
  }
  const normalizedEmail = email.toLowerCase().trim();
  let user = await User.findOne({ email: normalizedEmail });
  if (user && user.status !== 'invited') {
    throw ApiError.conflict('A user with this email already exists.');
  }
  if (!user) {
    user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      passwordHash: null,
      role,
      status: 'invited',
      avatarColor: colorFor(normalizedEmail),
      createdBy: actor._id,
    });
  } else {
    user.name = name.trim();
    user.role = role;
    user.createdBy = actor._id;
    await user.save();
  }
  await AccountToken.updateMany(
    { user: user._id, type: 'invite', usedAt: null },
    { $set: { usedAt: new Date() } }
  );
  const token = randomToken();
  await AccountToken.create({
    user: user._id,
    type: 'invite',
    tokenHash: hashToken(token),
    expiresAt: inviteExpiry(),
  });
  const mail = await sendInviteEmail(user, token);
  await recordAudit({
    user: actor,
    action: 'user.invited',
    category: 'user',
    description: `Invited ${user.email} as ${user.role}`,
    targetType: 'user',
    targetId: user._id,
    req,
  });
  return { user: user.toSafeJSON(), emailSent: mail.sent, inviteUrl: mail.inviteUrl };
}

export async function resendInvite(userId, actor, req) {
  const user = await User.findById(userId);
  if (!user) throw ApiError.notFound('User not found.');
  if (user.status !== 'invited') throw ApiError.badRequest('This user is already active.');
  return inviteUser({ name: user.name, email: user.email, role: user.role }, actor, req);
}

export async function forcePasswordReset(userId, actor, req) {
  const user = await User.findById(userId);
  if (!user) throw ApiError.notFound('User not found.');
  if (actor.role !== 'super_admin' && (roleRank[user.role] ?? 0) >= roleRank[actor.role]) {
    throw ApiError.forbidden('You cannot manage a user at or above your own role level.');
  }
  const token = randomToken();
  await AccountToken.create({
    user: user._id,
    type: 'password_reset',
    tokenHash: hashToken(token),
    expiresAt: resetExpiry(),
  });
  const mail = await sendPasswordResetEmail(user, token);
  await recordAudit({
    user: actor,
    action: 'auth.password_reset_forced',
    category: 'auth',
    description: `Forced a password reset for ${user.email}`,
    targetType: 'user',
    targetId: user._id,
    req,
  });
  return { emailSent: mail.sent, resetUrl: mail.resetUrl };
}
