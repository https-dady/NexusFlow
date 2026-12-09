import { z } from 'zod';

export const envelopeSchema = z.object({
  schemaVersion: z.number().int().min(1).max(10).optional().default(1),
  deviceId: z.string().trim().min(3).max(80),
  source: z.enum(['simulator', 'mqtt']).optional(),
  ts: z.union([z.string().datetime({ offset: true }), z.string().datetime(), z.date()]).optional(),
  readings: z
    .record(z.string().max(50), z.number().finite())
    .refine((readings) => Object.keys(readings).length > 0 && Object.keys(readings).length <= 50, {
      message: 'Readings must contain between 1 and 50 metrics.',
    }),
  quality: z
    .record(z.string().max(50), z.enum(['good', 'fault', 'invalid', 'missing', 'unmapped']))
    .optional(),
  seq: z.number().int().min(0).optional().nullable(),
  meta: z.record(z.string(), z.unknown()).optional(),
});

export const telemetryQuerySchema = z.object({
  deviceIds: z.string().trim().optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  resolution: z.enum(['auto', 'raw', '1m', '1h']).optional().default('auto'),
  metrics: z.string().trim().optional(),
  limit: z.coerce.number().int().min(1).max(5000).optional().default(1000),
});

export function parseDeviceIdList(value) {
  if (!value) return [];
  return value
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .slice(0, 20);
}
