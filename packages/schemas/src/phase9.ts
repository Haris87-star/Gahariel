import { z } from 'zod';

export const planCodeSchema = z.enum([
  'individual_contractor',
  'professional_contractor',
  'multi_site_company',
  'custom_solutions',
  'complimentary_premium',
]);
export type PlanCode = z.infer<typeof planCodeSchema>;

export const entitlementStateSchema = z.enum([
  'unentitled',
  'trial',
  'paid',
  'complimentary',
  'grace',
  'expired_readonly',
  'suspended',
]);
export type EntitlementState = z.infer<typeof entitlementStateSchema>;

export const billingChannelSchema = z.enum([
  'none',
  'web_razorpay',
  'google_play',
  'manual_invoice',
  'closed_pilot',
]);
export type BillingChannel = z.infer<typeof billingChannelSchema>;

export const trialActivateSchema = z.object({
  confirmedByUser: z.literal(true),
  clientMutationId: z.string().trim().min(8).max(128).optional(),
});

export const autopayCancelSchema = z.object({
  expectedVersion: z.number().int().positive(),
  reason: z.string().trim().max(300).optional(),
  confirmedByUser: z.literal(true),
  clientMutationId: z.string().trim().min(8).max(128).optional(),
});

export const founderEntitlementUpdateSchema = z.object({
  planCode: planCodeSchema,
  entitlementState: entitlementStateSchema,
  isLifetimeComplimentary: z.boolean().default(false),
  activeProjectLimit: z.number().int().min(0).max(100_000).nullable().optional(),
  periodDays: z.number().int().min(1).max(3650).optional(),
  reason: z.string().trim().min(8).max(500),
  expectedVersion: z.number().int().min(0),
  confirmedByUser: z.literal(true),
  clientMutationId: z.string().trim().min(8).max(128).optional(),
});

export const founderCompUpdateSchema = z.object({
  action: z.enum(['grant', 'revoke']).optional(),
  compTier: z.enum(['lifetime_premium']).nullable().optional(),
  reason: z.string().trim().min(3).max(500),
});

export const billingWebhookPayloadSchema = z.object({
  providerCode: z.enum(['web_razorpay', 'google_play']),
  providerEventId: z.string().trim().min(4).max(160),
  eventType: z.string().trim().min(2).max(80),
  tenantId: z.string().trim().min(1).max(120),
  providerSubscriptionId: z.string().trim().max(160).optional(),
  amountPaise: z.number().int().min(0),
  currency: z.literal('INR'),
  status: z.enum(['captured', 'authorized', 'failed', 'cancelled']),
  periodStart: z.string().datetime(),
  periodEnd: z.string().datetime(),
});

export const offlineSyncOpSchema = z.enum([
  'expense_create',
  'attendance_record',
  'worker_advance_create',
  'customer_receipt_create',
  'site_progress_create',
  'supplier_purchase_create',
  'supplier_payment_create',
]);
export type OfflineSyncOp = z.infer<typeof offlineSyncOpSchema>;

export const offlineSyncItemSchema = z.object({
  clientMutationId: z.string().trim().min(8).max(128),
  projectId: z.string().trim().min(1).max(120),
  operation: offlineSyncOpSchema,
  schemaVersion: z.number().int().min(1).max(10).default(1),
  businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  expectedVersion: z.number().int().min(0).optional(),
  dependsOnMutationId: z.string().trim().min(8).max(128).optional(),
  confirmedByUser: z.literal(true),
  payload: z.record(z.string(), z.unknown()),
});

export const offlineSyncBatchRequestSchema = z.object({
  items: z.array(offlineSyncItemSchema).min(1).max(20),
});

export const otpChannelSchema = z.enum(['email', 'sms', 'whatsapp']);
export type OtpChannel = z.infer<typeof otpChannelSchema>;

export const otpPurposeSchema = z.enum([
  'register_phone',
  'register_email',
  'login_phone',
  'login_email',
  'link_contact',
  'recovery',
]);
export type OtpPurpose = z.infer<typeof otpPurposeSchema>;

export const otpRequestSchema = z.object({
  channel: otpChannelSchema,
  destination: z.string().trim().min(4).max(200),
  purpose: otpPurposeSchema,
});

export const otpVerifySchema = z.object({
  challengeId: z.string().trim().min(8).max(120),
  purpose: otpPurposeSchema,
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/),
  displayName: z.string().trim().min(2).max(120).optional(),
  businessName: z.string().trim().min(2).max(120).optional(),
  businessCity: z.string().trim().min(2).max(120).optional(),
});

export const contactLinkRequestSchema = z.object({
  contactType: z.enum(['email', 'phone']),
  contactValue: z.string().trim().min(4).max(200),
});

export const contactLinkVerifySchema = z.object({
  challengeId: z.string().trim().min(8).max(120),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/),
});

export const consentScopeSchema = z.enum([
  'voice_mic',
  'worker_photo',
  'customer_property_media',
  'marketing_case_study',
  'analytics_optional',
]);
export type ConsentScope = z.infer<typeof consentScopeSchema>;

export const policyAcceptanceCreateSchema = z.object({
  policyKey: z.string().trim().min(2).max(80),
  locale: z.enum(['en', 'kn']),
  policyVersion: z.string().trim().min(1).max(40),
  contentSha256: z.string().trim().length(64),
});

export const consentRecordCreateSchema = z.object({
  subjectType: z.enum(['user', 'worker', 'customer', 'contractor']),
  subjectId: z.string().trim().min(1).max(120),
  consentScope: consentScopeSchema,
  purpose: z.string().trim().min(4).max(300),
  audience: z.string().trim().min(2).max(120).default('internal'),
  locale: z.enum(['en', 'kn']).default('en'),
  policyVersion: z.string().trim().min(1).max(40).default('2026-12-05'),
  policyDigest: z.string().trim().min(8).max(128),
  retentionUntil: z.string().datetime().optional(),
});

export const dataExportRequestSchema = z.object({
  scope: z.enum(['personal', 'tenant', 'project', 'worker']).default('personal'),
  projectId: z.string().trim().max(120).optional(),
  workerId: z.string().trim().max(120).optional(),
});

export const accountDeletionRequestSchema = z.object({
  requestKind: z.enum(['account_deletion', 'tenant_closure']).default('account_deletion'),
  reason: z.string().trim().min(4).max(400),
  confirmedByUser: z.literal(true),
});

export const platformAnnouncementCreateSchema = z.object({
  titleEn: z.string().trim().min(3).max(160),
  titleKn: z.string().trim().min(3).max(160),
  bodyEn: z.string().trim().min(5).max(1000),
  bodyKn: z.string().trim().min(5).max(1000),
  severity: z.enum(['info', 'maintenance', 'security']).default('info'),
  expiresAt: z.string().datetime().optional(),
});

export const tenantFeedbackCreateSchema = z.object({
  category: z.enum(['bug', 'voice', 'offline', 'usability', 'feature']),
  message: z.string().trim().min(5).max(1000),
});

export const impactCaseStudyCreateSchema = z.object({
  tenantId: z.string().trim().min(1).max(120),
  titleEn: z.string().trim().min(4).max(160),
  titleKn: z.string().trim().min(4).max(160),
  summaryEn: z.string().trim().min(10).max(1000),
  summaryKn: z.string().trim().min(10).max(1000),
  purpose: z.string().trim().min(4).max(300),
  audience: z.string().trim().min(2).max(120),
  consentRecordId: z.string().trim().min(1).max(120),
  retentionUntil: z.string().datetime(),
});
