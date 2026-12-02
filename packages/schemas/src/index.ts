import { z } from 'zod';

/**
 * Bounded safe-integer constraints for monetary paise and milli-units.
 * Prevents BigInt -> Number precision overflow across JSON API boundaries.
 */
export const MAX_ABS_PAISE = 1_000_000_000_000; // INR 10,000 crore
export const MAX_MILLI_UNITS = 1_000_000_000; // 1,000,000.000 units

export const paiseSchema = z
  .number()
  .int()
  .min(-MAX_ABS_PAISE)
  .max(MAX_ABS_PAISE);

export const nonNegativePaiseSchema = z
  .number()
  .int()
  .min(0)
  .max(MAX_ABS_PAISE);

export const milliUnitsSchema = z
  .number()
  .int()
  .min(0)
  .max(MAX_MILLI_UNITS);

export const bpsSchema = z.number().int().min(0).max(10_000);

export const localeSchema = z.enum(['kn', 'en']);
export type Locale = z.infer<typeof localeSchema>;

export const contrastModeSchema = z.enum(['standard', 'high']);
export type ContrastMode = z.infer<typeof contrastModeSchema>;

export const roleCodeSchema = z.enum([
  'contractor_owner',
  'contractor_manager',
  'supervisor_engineer',
  'worker_subcontractor',
  'customer',
  'supplier',
  'accountant',
  'platform_admin',
]);
export type RoleCode = z.infer<typeof roleCodeSchema>;

export const scopeLockStateSchema = z.enum([
  'draft',
  'submitted',
  'under_review',
  'clarification_requested',
  'contractor_approved',
  'customer_approved',
  'rejected',
  'withdrawn',
  'disputed',
  'superseded',
  'implemented',
]);
export type ScopeLockState = z.infer<typeof scopeLockStateSchema>;

export const apiSuccessEnvelopeSchema = <TOutput>(dataSchema: z.ZodType<TOutput>) =>
  z.object({
    ok: z.literal(true),
    request_id: z.string(),
    data: dataSchema,
  });

export const apiErrorEnvelopeSchema = z.object({
  ok: z.literal(false),
  error: z.object({
    code: z.string(),
    message: z.string(),
    message_kn: z.string().optional(),
    correlation_id: z.string(),
    details: z.record(z.string(), z.unknown()).optional(),
  }),
});

export const healthResponseDataSchema = z.object({
  service: z.literal('nirmaan-nexus-api'),
  status: z.enum(['ok', 'degraded']),
  environment: z.string(),
  timestamp: z.string(),
  storage_mode: z.enum(['deferred', 'r2', 'object_store']),
  database: z.object({
    configured: z.boolean(),
    status: z.enum(['not_configured', 'connected', 'error']),
  }),
});
export type HealthResponseData = z.infer<typeof healthResponseDataSchema>;

export const versionResponseDataSchema = z.object({
  service: z.literal('nirmaan-nexus-api'),
  version: z.string(),
  phase: z.string(),
  runtime: z.literal('cloudflare-workers'),
  environment: z.string(),
});
export type VersionResponseData = z.infer<typeof versionResponseDataSchema>;

export const storageCapabilitiesSchema = z.object({
  mode: z.enum(['deferred', 'r2', 'object_store']),
  cloud_persistence_enabled: z.boolean(),
  note: z.string(),
});
export type StorageCapabilities = z.infer<typeof storageCapabilitiesSchema>;
