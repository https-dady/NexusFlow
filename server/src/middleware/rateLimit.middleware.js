import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';

const handler = (req, res) => {
  res.status(429).json({
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many requests. Please slow down and try again later.',
      requestId: req.id,
    },
  });
};

const build = ({ windowMs, limit }) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: () => env.isTest || !env.RATE_LIMIT_ENABLED,
    handler,
  });

export const apiLimiter = build({ windowMs: 60_000, limit: 600 });
export const loginLimiter = build({ windowMs: 15 * 60_000, limit: 12 });
export const registerLimiter = build({ windowMs: 60 * 60_000, limit: 10 });
export const passwordResetLimiter = build({ windowMs: 60 * 60_000, limit: 6 });
export const ingestLimiter = build({ windowMs: 60_000, limit: 3000 });
