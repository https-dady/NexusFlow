import { User } from '../../models/User.js';
import { Session } from '../../models/Session.js';
import { ROLE_MATRIX, ROLE_LABELS, ROLES } from '../../config/permissions.js';
import { ApiError } from '../../utils/apiError.js';
import { escapeRegex, parsePagination, paginated } from '../../utils/helpers.js';
import { recordAudit } from '../audit/audit.service.js';

const roleRank = { super_admin: 3, admin: 2, operator: 1, viewer: 0 };

export function assertCanManageUser(actor, target, nextRole = null) {
  if (actor.role !== 'super_admin') {
    if (roleRank[target.role] >= roleRank[actor.role]) {
      throw ApiError.forbidden('Administrators cannot manage peers or Super Administrators.');
    }
    if (nextRole && roleRank[nextRole] >= roleRank[actor.role]) {
      throw ApiError.forbidden('You cannot assign a role at or above your own level.');
    }
  }
  if (String(actor._id) === String(target._id)) {
    if (nextRole && nextRole !== actor.role) {
      throw ApiError.forbidden('You cannot change your own role.');
    }
  }
}

async function assertLastSuperAdmin(target, nextRole, nextStatus) {
  if (target.role !== 'super_admin') return;
  const changingRole = nextRole && nextRole !== 'super_admin';
  const suspending = nextStatus && nextStatus !== 'active';
  if (!changingRole && !suspending) return;
  const count = await User.countDocuments({ role: 'super_admin', status: 'active' });
  if (count <= 1) {
    throw ApiError.conflict('The last active Super Administrator cannot be demoted or suspended.');
  }
}

export async function listUsers(query) {
  const { page, limit, skip, sort } = parsePagination(query, {
    limit: 20,
    allowedSort: ['createdAt', 'name', 'email', 'role', 'lastLoginAt'],
    sort: '-createdAt',
  });
  const filter = {};
  if (query.role) filter.role = query.role;
  if (query.status) filter.status = query.status;
  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search.trim()), 'i');
    filter.$or = [{ name: regex }, { email: regex }];
  }
  const [users, total] = await Promise.all([
    User.find(filter).sort(sort).skip(skip).limit(limit).lean(),
    User.countDocuments(filter),
  ]);
  return paginated(
    users.map((user) => ({
      id: String(user._id),
      name: user.name,
      email: user.email,
      role: user.role,
      roleLabel: ROLE_LABELS[user.role],
      status: user.status,
      avatarColor: user.avatarColor,
      timezone: user.timezone,
      lastLoginAt: user.lastLoginAt,
      createdAt: user.createdAt,
    })),
    total,
    { page, limit }
  );
}

export async function getUser(userId) {
  const user = await User.findById(userId);
  if (!user) throw ApiError.notFound('User not found.');
  return user.toSafeJSON();
}

export async function updateUser(userId, patch, actor, req) {
  const target = await User.findById(userId);
  if (!target) throw ApiError.notFound('User not found.');
  assertCanManageUser(actor, target, patch.role);
  await assertLastSuperAdmin(target, patch.role, patch.status);

  if (String(actor._id) === String(target._id) && patch.status && patch.status !== 'active') {
    throw ApiError.forbidden('You cannot suspend your own account.');
  }

  let securityChanged = false;
  if (patch.name !== undefined) target.name = patch.name.trim();
  if (patch.role !== undefined && patch.role !== target.role) {
    target.role = patch.role;
    securityChanged = true;
  }
  if (patch.status !== undefined && patch.status !== target.status) {
    target.status = patch.status;
    securityChanged = true;
  }
  if (patch.timezone !== undefined) target.timezone = patch.timezone;

  if (securityChanged) {
    target.tokenVersion += 1;
  }
  await target.save();

  if (patch.status === 'suspended' || patch.role !== undefined) {
    await Session.updateMany(
      { user: target._id, revokedAt: null },
      { $set: { revokedAt: new Date() } }
    );
  }

  await recordAudit({
    user: actor,
    action: 'user.updated',
    category: 'user',
    description: `Updated ${target.email}`,
    targetType: 'user',
    targetId: target._id,
    metadata: { changed: Object.keys(patch), securityChanged },
    req,
  });
  return target.toSafeJSON();
}

export async function updateProfile(user, patch) {
  const target = await User.findById(user._id);
  if (!target) throw ApiError.notFound('User not found.');
  if (patch.name !== undefined) target.name = patch.name.trim();
  if (patch.timezone !== undefined) target.timezone = patch.timezone;
  if (patch.avatarColor !== undefined) target.avatarColor = patch.avatarColor;
  await target.save();
  return target.toSafeJSON();
}

export async function updatePreferences(user, preferences) {
  const target = await User.findById(user._id);
  if (!target) throw ApiError.notFound('User not found.');
  target.preferences = {
    ...(target.preferences.toObject?.() ?? target.preferences),
    ...preferences,
  };
  await target.save();
  return target.toSafeJSON();
}

export async function revokeUserSessions(userId, actor, req) {
  const target = await User.findById(userId);
  if (!target) throw ApiError.notFound('User not found.');
  assertCanManageUser(actor, target);
  await Session.updateMany(
    { user: target._id, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );
  target.tokenVersion += 1;
  await target.save();
  await recordAudit({
    user: actor,
    action: 'user.sessions_revoked',
    category: 'user',
    description: `Revoked all sessions for ${target.email}`,
    targetType: 'user',
    targetId: target._id,
    req,
  });
}

export async function roleMatrix() {
  const counts = await User.aggregate([{ $group: { _id: '$role', count: { $sum: 1 } } }]);
  const countMap = Object.fromEntries(counts.map((item) => [item._id, item.count]));
  return {
    roles: ROLES.map((role) => ({
      ...ROLE_MATRIX.find((item) => item.role === role),
      users: countMap[role] ?? 0,
    })),
  };
}
