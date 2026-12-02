import pino from 'pino';
import { env } from './env.js';

const redactPaths = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  'password',
  'passwordHash',
  'newPassword',
  'currentPassword',
  'token',
  'refreshToken',
  'accessToken',
  'SMTP_PASS',
  'MQTT_PASSWORD',
  'JWT_ACCESS_SECRET',
];

const transport =
  env.isDevelopment && !env.isTest
    ? {
        target: 'pino-pretty',
        options: { colorize: true, translateTime: 'SYS:standard', ignore: 'pid,hostname' },
      }
    : undefined;

export const logger = pino({
  level: env.isTest ? 'silent' : env.LOG_LEVEL,
  transport,
  redact: { paths: redactPaths, censor: '[REDACTED]' },
});
