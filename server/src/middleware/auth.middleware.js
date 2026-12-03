import { User } from '../models/User.js';
import { ApiError } from '../utils/apiError.js';
import { verifyAccessToken } from '../utils/security.js';
import { hasPermission } from '../config/permissions.js';

export const authenticate = async (req, _res, next) => {
  try {
    const header = req.get('authorization') ?? '';
    if (!header.startsWith('Bearer ')) {
      throw ApiError.unauthorized('An access token is required.', 'MISSING_TOKEN');
    }
    const token = header.slice(7).trim();
    if (!token) throw ApiError.unauthorized('An access token is required.', 'MISSING_TOKEN');
    const payload = verifyAccessToken(token);
    const user = await User.findById(payload.sub);
    if (!user) throw ApiError.unauthorized('Your account no longer exists.', 'ACCOUNT_NOT_FOUND');
    if (user.status !== 'active') {
      throw ApiError.forbidden('This account is not active.');
    }
    if ((user.tokenVersion ?? 0) !== (payload.tv ?? 0)) {
      throw ApiError.unauthorized('Your session is no longer valid.', 'SESSION_REVOKED');
    }
    req.user = user;
    req.auth = payload;
    next();
  } catch (error) {
    next(error);
  }
};

export const authorize = (permission) => (req, _res, next) => {
  if (!req.user) return next(ApiError.unauthorized());
  if (!hasPermission(req.user.role, permission)) {
    return next(ApiError.forbidden(`Your role does not include the ${permission} permission.`));
  }
  return next();
};

export const optionalAuth = async (req, _res, next) => {
  try {
    const header = req.get('authorization') ?? '';
    if (!header.startsWith('Bearer ')) return next();
    const payload = verifyAccessToken(header.slice(7).trim());
    req.user = await User.findById(payload.sub);
    req.auth = payload;
    return next();
  } catch {
    return next();
  }
};
