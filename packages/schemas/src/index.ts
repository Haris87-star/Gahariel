import { z } from 'zod';
import { constructionTradeCodeSchema } from './trades.js';

/**
 * Bounded safe-integer constraints for monetary paise and milli-units.
 * Prevents BigInt -> Number precision overflow across JSON API boundaries.
 */
export const MAX_ABS_PAISE = 1_000_000_000_000; // INR 10,000 crore
export const MAX_MILLI_UNITS = 1_000_000_000; // 1,000,000.000 units

export const paiseSchema = z.number().int().min(-MAX_ABS_PAISE).max(MAX_ABS_PAISE);

export const nonNegativePaiseSchema = z.number().int().min(0).max(MAX_ABS_PAISE);

export const milliUnitsSchema = z.number().int().min(0).max(MAX_MILLI_UNITS);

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

export const loginRoleSchema = z.enum([
  'contractor',
  'supervisor_engineer',
  'customer',
  'worker_subcontractor',
  'supplier',
  'founder',
]);
export type LoginRole = z.infer<typeof loginRoleSchema>;

export const tenantRoleSchema = z.enum([
  'contractor_owner',
  'contractor_manager',
  'supervisor_engineer',
  'worker_subcontractor',
  'customer',
  'supplier',
  'accountant',
]);
export type TenantRole = z.infer<typeof tenantRoleSchema>;

export const invitableRoleSchema = z.enum([
  'contractor_manager',
  'supervisor_engineer',
  'worker_subcontractor',
  'customer',
  'supplier',
  'accountant',
]);
export type InvitableRole = z.infer<typeof invitableRoleSchema>;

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
  service: z.literal('gahariel-api'),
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
  service: z.literal('gahariel-api'),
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

// --- Phase 2: Identity, Passkeys, Sessions, Onboarding, RBAC & Founder Command Centre ---

export const membershipSummarySchema = z.object({
  tenantId: z.string(),
  tenantName: z.string(),
  tenantSlug: z.string(),
  tenantStatus: z.enum(['active', 'suspended', 'pending_deletion']),
  roleCode: tenantRoleSchema,
  tradeType: z.string().nullable(),
});
export type MembershipSummary = z.infer<typeof membershipSummarySchema>;

export const userProfileSchema = z.object({
  id: z.string(),
  email: z.string().email().nullable(),
  phoneE164: z.string().nullable(),
  displayName: z.string(),
  preferredLocale: localeSchema,
  highContrastPref: z.boolean(),
  status: z.enum(['active', 'locked', 'disabled', 'suspended']),
  isPlatformAdmin: z.boolean(),
});
export type UserProfile = z.infer<typeof userProfileSchema>;

export const authChannelsSchema = z.object({
  password: z.boolean().optional(),
  passkey: z.boolean(),
  emailOtp: z.boolean(),
  emailRecovery: z.boolean().optional(),
  smsOtp: z.boolean(),
  whatsappOtp: z.boolean(),
});
export type AuthChannels = z.infer<typeof authChannelsSchema>;

export const authMeResponseSchema = z.object({
  authenticated: z.boolean(),
  user: userProfileSchema.nullable(),
  csrfToken: z.string().nullable(),
  session: z
    .object({
      id: z.string(),
      activeTenantId: z.string().nullable(),
      authMethod: z.enum([
        'passkey',
        'password',
        'recovery_code',
        'bootstrap',
        'invite_enroll',
        'otp_email',
        'otp_sms',
        'otp_whatsapp',
      ]),
      recentAuthAt: z.string(),
      idleExpiresAt: z.string(),
      expiresAt: z.string(),
    })
    .nullable(),
  activeMembership: membershipSummarySchema.nullable(),
  memberships: z.array(membershipSummarySchema),
  registrationMode: z.enum(['open', 'restricted', 'disabled']),
  authChannels: authChannelsSchema.optional(),
});
export type AuthMeResponse = z.infer<typeof authMeResponseSchema>;

export const founderBootstrapStatusSchema = z.object({
  available: z.boolean(),
  bootstrapped: z.boolean(),
});
export type FounderBootstrapStatus = z.infer<typeof founderBootstrapStatusSchema>;

export const founderBootstrapOptionsRequestSchema = z.object({
  bootstrapToken: z.string().min(16).max(256),
  email: z.string().trim().email().max(160),
  displayName: z.string().trim().min(2).max(100),
  preferredLocale: localeSchema.default('en'),
});

export const webauthnVerifyBodySchema = z.object({
  challengeId: z.string().min(10).max(128),
  credential: z.record(z.string(), z.unknown()),
  friendlyName: z.string().trim().min(1).max(80).optional(),
  selectedRole: loginRoleSchema.optional(),
});

export const registerOptionsRequestSchema = z.object({
  email: z.string().trim().email().max(160),
  displayName: z.string().trim().min(2).max(100),
  preferredLocale: localeSchema.default('kn'),
  highContrastPref: z.boolean().default(false),
  businessName: z.string().trim().min(2).max(120).optional(),
  businessCity: z.string().trim().min(2).max(80).optional(),
  testerAccessCode: z.string().trim().min(4).max(128).optional(),
  inviteToken: z.string().trim().min(16).max(256).optional(),
});

export const loginOptionsRequestSchema = z.object({
  email: z.string().trim().email().max(160).optional(),
});

export const recoveryRedeemRequestSchema = z.object({
  email: z.string().trim().email().max(160),
  recoveryCode: z.string().trim().min(10).max(64),
});

export const createBusinessRequestSchema = z.object({
  name: z.string().trim().min(2).max(120),
  city: z.string().trim().min(2).max(80).default('Bengaluru'),
  legalName: z.string().trim().min(2).max(160).optional(),
  clientMutationId: z.string().uuid(),
});

export const switchWorkspaceRequestSchema = z.object({
  tenantId: z.string().min(4).max(64),
});

export const createInvitationRequestSchema = z.object({
  roleCode: invitableRoleSchema,
  projectId: z.string().min(4).max(64).optional(),
  customerId: z.string().min(4).max(64).optional(),
  targetEmail: z.string().trim().email().max(160).optional(),
  targetPhone: z.string().trim().min(7).max(24).optional(),
  targetPhoneE164: z
    .string()
    .trim()
    .regex(/^\+[1-9]\d{6,14}$/)
    .optional(),
  recipientName: z.string().trim().min(2).max(100).optional(),
  tradeCode: constructionTradeCodeSchema.optional(),
  tradeCustomLabel: z.string().trim().max(80).optional(),
  expiresInHours: z.number().int().min(1).max(168).default(72),
});

export const updateMemberTradeSchema = z.object({
  tradeCode: constructionTradeCodeSchema,
  tradeCustomLabel: z.string().trim().max(80).nullable().optional(),
});

export const supportGrantCreateSchema = z.object({
  adminEmail: z.string().trim().email().max(160),
  reason: z.string().trim().min(10).max(500),
  scope: z.enum(['metadata_only', 'diagnostic_read']),
  expiresInHours: z.number().int().min(1).max(24).default(4),
});

export const adminStatusUpdateSchema = z.object({
  status: z.enum(['active', 'suspended']),
  expectedVersion: z.number().int().min(1),
  reason: z.string().trim().min(5).max(300),
});

export const projectCreateSchema = z.object({
  code: z.string().trim().min(2).max(32),
  name: z.string().trim().min(2).max(140),
  nameKn: z.string().trim().min(2).max(140).optional(),
  siteAddress: z.string().trim().min(3).max(240),
  city: z.string().trim().min(2).max(80).default('Bengaluru'),
  estimatedCostPaise: nonNegativePaiseSchema.default(0),
});

export const preferencesUpdateSchema = z.object({
  preferredLocale: localeSchema.optional(),
  highContrastPref: z.boolean().optional(),
});

export * from './brand.js';
export * from './phone.js';
export * from './trades.js';
export * from './phase3.js';
export * from './phase4.js';
export * from './phase5.js';
export * from './phase6.js';
export * from './phase7.js';
export * from './phase7-ledger.js';
export * from './phase8.js';
export * from './phase9.js';
export * from './phase9-bills-exports.js';
export * from './phase11.js';
