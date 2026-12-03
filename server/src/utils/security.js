import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { ApiError } from './apiError.js';

const BCRYPT_ROUNDS = env.isTest ? 4 : 12;

export const hashPassword = (password) => bcrypt.hash(password, BCRYPT_ROUNDS);
export const verifyPassword = (password, hash) => bcrypt.compare(password, hash);

export const randomToken = (bytes = 48) => crypto.randomBytes(bytes).toString('base64url');
export const randomId = () => crypto.randomUUID();
export const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

export const signAccessToken = (user, sessionId) =>
  jwt.sign(
    {
      sub: String(user._id),
      role: user.role,
      tv: user.tokenVersion ?? 0,
      sid: sessionId,
    },
    env.jwtAccessSecret,
    {
      expiresIn: env.accessTokenTtlSeconds,
      issuer: 'nexusflow',
      audience: 'nexusflow-web',
    }
  );

export const verifyAccessToken = (token) => {
  try {
    return jwt.verify(token, env.jwtAccessSecret, {
      issuer: 'nexusflow',
      audience: 'nexusflow-web',
    });
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      throw ApiError.unauthorized('Your session has expired.', 'TOKEN_EXPIRED');
    }
    throw ApiError.unauthorized('Invalid access token.', 'INVALID_TOKEN');
  }
};

export const refreshExpiry = () =>
  new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);

export const resetExpiry = () => new Date(Date.now() + 30 * 60 * 1000);
export const inviteExpiry = () => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
