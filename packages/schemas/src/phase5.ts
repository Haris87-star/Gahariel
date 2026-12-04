import { z } from 'zod';
import { paymentKindSchema, paymentMethodSchema } from './phase3.js';

const localeEnumSchema = z.enum(['en', 'kn']);
const scopeLockStateEnumSchema = z.enum([
  'draft',
  'submitted',
  'clarification_requested',
  'contractor_approved',
  'customer_approved',
  'rejected',
  'disputed',
  'implemented',
  'superseded',
]);

const MAX_ABS_PAISE = 1_000_000_000_000;
const nonNegPaiseInt = z.number().int().min(0).max(MAX_ABS_PAISE);
const posPaiseInt = z.number().int().min(1).max(MAX_ABS_PAISE);
const bpsInt = z.number().int().min(0).max(10_000);
const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD date format.');

const phoneSchema = z
  .string()
  .trim()
  .regex(/^\+?[0-9\s-]{7,20}$/, 'Enter a valid Indian or international phone number.')
  .max(24);

// --- 1. Customer Quotation Decision & SmartContract v1 Conversion ---
export const customerQuotationDecisionSchema = z.object({
  decision: z.enum(['accept', 'reject', 'clarify']),
  expectedVersion: z.number().int().min(1),
  note: z.string().trim().max(1000).optional(),
  clientMutationId: z.string().min(8).max(80).optional(),
});

export const quotationConvertContractSchema = z.object({
  title: z.string().trim().min(3).max(180).optional(),
  materialResponsibility: z
    .string()
    .trim()
    .min(2)
    .max(1000)
    .default('As specified in the accepted quotation items'),
  labourResponsibility: z
    .string()
    .trim()
    .min(2)
    .max(1000)
    .default('Managed by contractor under agreed scope'),
  termsText: z.string().trim().min(3).max(4000).optional(),
  finalizeImmediately: z.boolean().default(false),
  clientMutationId: z.string().min(8).max(80).optional(),
});

// --- 2. Daily Construction Progress Updates (ClientConnect) ---
export const projectUpdateStatusSchema = z.enum(['draft', 'published', 'corrected', 'withdrawn']);

export const progressClaimKindSchema = z.enum(['contractor_reported', 'supervisor_verified']);

export const projectUpdateCreateSchema = z.object({
  updateDate: isoDateSchema,
  title: z.string().trim().min(3).max(160),
  workCompleted: z.string().trim().min(3).max(2000),
  currentActivity: z.string().trim().min(3).max(1500),
  upcomingWork: z.string().trim().max(1500).optional(),
  delaysOrIssues: z.string().trim().max(1000).optional(),
  decisionsRequired: z.string().trim().max(1000).optional(),
  customerNotes: z.string().trim().max(1500).optional(),
  internalPrivateNotes: z.string().trim().max(1500).optional(),
  milestoneIds: z.array(z.string().min(4).max(64)).max(20).default([]),
  plannedWorkQtyMilli: z.number().int().min(0).max(MAX_ABS_PAISE).nullable().optional(),
  reportedCompletedQtyMilli: z.number().int().min(0).max(MAX_ABS_PAISE).nullable().optional(),
  qtyUnit: z.string().trim().min(1).max(24).nullable().optional(),
  materialShortageNote: z.string().trim().max(600).nullable().optional(),
  equipmentIssueNote: z.string().trim().max(600).nullable().optional(),
  progressClaimKind: progressClaimKindSchema.default('contractor_reported'),
  publishImmediately: z.boolean().default(false),
  clientMutationId: z.string().min(8).max(80).optional(),
});

export const projectUpdateDraftPatchSchema = projectUpdateCreateSchema
  .omit({ publishImmediately: true, clientMutationId: true })
  .partial()
  .extend({
    expectedVersion: z.number().int().min(1),
  });

export const projectUpdateActionSchema = z.object({
  action: z.enum(['publish', 'correct', 'withdraw']),
  expectedVersion: z.number().int().min(1),
  title: z.string().trim().min(3).max(160).optional(),
  workCompleted: z.string().trim().min(3).max(2000).optional(),
  currentActivity: z.string().trim().min(3).max(1500).optional(),
  upcomingWork: z.string().trim().max(1500).nullable().optional(),
  delaysOrIssues: z.string().trim().max(1000).nullable().optional(),
  decisionsRequired: z.string().trim().max(1000).nullable().optional(),
  customerNotes: z.string().trim().max(1500).nullable().optional(),
  reason: z.string().trim().min(4).max(500).optional(),
});

// --- 3. Stage-Wise Construction Payment Requests & Customer Reporting ---
export const stagePaymentRequestCreateSchema = z.object({
  contractVersionId: z.string().min(4).max(64).optional(),
  milestoneId: z.string().min(4).max(64).optional(),
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().max(1000).optional(),
  amountPaise: posPaiseInt,
  taxBps: bpsInt.default(0),
  dueDate: isoDateSchema.optional(),
  notes: z.string().trim().max(800).optional(),
  varianceOverrideNote: z.string().trim().max(400).optional(),
  issueImmediately: z.boolean().default(true),
  clientMutationId: z.string().min(8).max(80).optional(),
});

export const stagePaymentRequestActionSchema = z.object({
  action: z.enum(['issue', 'cancel']),
  expectedVersion: z.number().int().min(1),
  reason: z.string().trim().min(4).max(400).optional(),
});

export const customerPaymentReportSchema = z.object({
  invoiceId: z.string().min(4).max(64).optional(),
  paymentKind: paymentKindSchema.default('progress'),
  method: paymentMethodSchema,
  amountPaise: posPaiseInt,
  receivedAt: isoDateSchema,
  referenceNo: z.string().trim().min(2).max(80).optional(),
  description: z.string().trim().max(240).optional(),
  clientMutationId: z.string().min(8).max(80).optional(),
});

// --- 4. Structured Clarifications ---
export const clarificationCreateSchema = z.object({
  targetType: z
    .enum(['quotation', 'change_request', 'invoice', 'project_update', 'milestone', 'general'])
    .default('general'),
  targetId: z.string().min(4).max(64).optional(),
  messageText: z.string().trim().min(2).max(1500),
  clientMutationId: z.string().min(8).max(80).optional(),
});

// --- 5. LeadConnect Public Profiles & Enquiries ---
export const RESERVED_PUBLIC_SLUGS = new Set([
  'api',
  'app',
  'auth',
  'login',
  'register',
  'recover',
  'founder-setup',
  'admin',
  'about',
  'founder',
  'system-status',
  'preview',
  'invite',
  'b',
  'public',
  'assets',
  'static',
  'access-denied',
  'session-expired',
  'nirmaan',
  'support',
]);

export const publicProfileSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(60)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers, and hyphens only.')
  .refine((slug) => !RESERVED_PUBLIC_SLUGS.has(slug), 'This URL slug is reserved by the platform.');

export const publicProfilePortfolioItemSchema = z.object({
  id: z.string().trim().min(2).max(64).optional(),
  title: z.string().trim().min(2).max(120),
  category: z.string().trim().min(2).max(60),
  city: z.string().trim().min(2).max(80),
  summary: z.string().trim().min(4).max(400),
  completionYear: z.string().trim().max(12).optional(),
  projectStatus: z.enum(['completed', 'ongoing']).default('completed'),
  originType: z
    .enum(['pre_nirmaan_contractor_reported', 'nirmaan_project'])
    .default('pre_nirmaan_contractor_reported'),
  linkedProjectId: z.string().trim().max(64).nullable().optional(),
  verificationLabel: z
    .enum(['contractor_reported', 'nirmaan_recorded'])
    .default('contractor_reported'),
  customerPublishConsent: z.boolean().default(false),
  isVisible: z.boolean().default(false),
});

export const publicProfileTestimonialSchema = z.object({
  id: z.string().trim().min(2).max(64).optional(),
  clientName: z.string().trim().min(2).max(80),
  city: z.string().trim().min(2).max(80),
  quote: z.string().trim().min(5).max(320),
  projectLabel: z.string().trim().max(120).optional(),
  consentConfirmed: z.literal(true),
});

export const publicProfileUpsertSchema = z.object({
  slug: publicProfileSlugSchema,
  businessDisplayName: z.string().trim().min(2).max(140),
  descriptionEn: z.string().trim().min(10).max(2000),
  descriptionKn: z.string().trim().max(2000).nullable().optional(),
  services: z.array(z.string().trim().min(2).max(80)).min(1).max(15),
  serviceAreas: z.array(z.string().trim().min(2).max(80)).min(1).max(15),
  publicPhone: phoneSchema.nullable().optional(),
  publicEmail: z.string().trim().email().max(160).nullable().optional(),
  whatsappNumber: phoneSchema.nullable().optional(),
  languages: z.array(localeEnumSchema).min(1).max(2).default(['kn', 'en']),
  operatingHours: z.string().trim().max(120).nullable().optional(),
  portfolioItems: z.array(publicProfilePortfolioItemSchema).max(12).default([]),
  testimonials: z.array(publicProfileTestimonialSchema).max(6).default([]),
  expectedVersion: z.number().int().min(1).optional(),
});

export const publicEnquiryCreateSchema = z.object({
  customerName: z.string().trim().min(2).max(120),
  preferredContactMethod: z.enum(['phone', 'email', 'whatsapp']).default('phone'),
  phone: phoneSchema.optional(),
  email: z.string().trim().email().max(160).optional(),
  siteLocation: z.string().trim().min(2).max(160),
  requestedService: z.string().trim().min(2).max(100),
  scopeSummary: z.string().trim().min(5).max(1500),
  budgetRangeLabel: z.string().trim().max(80).optional(),
  preferredStartPeriod: z.string().trim().max(80).optional(),
  consentGranted: z.literal(true),
});

export const leadWorkflowStatusSchema = z.enum([
  'new',
  'contacted',
  'under_discussion',
  'quoted',
  'converted',
  'closed_unsuccessful',
  'spam',
  'archived',
]);

export const leadUpdateSchema = z.object({
  expectedVersion: z.number().int().min(1),
  workflowStatus: leadWorkflowStatusSchema.optional(),
  followUpNotes: z.string().trim().max(1500).nullable().optional(),
  customerId: z.string().min(4).max(64).nullable().optional(),
  quotationId: z.string().min(4).max(64).nullable().optional(),
});

export const leadConvertSchema = z.object({
  expectedVersion: z.number().int().min(1),
  existingCustomerId: z.string().min(4).max(64).optional(),
  createProject: z.boolean().default(true),
  projectName: z.string().trim().min(2).max(140).optional(),
  projectCode: z.string().trim().min(2).max(32).optional(),
  estimatedCostPaise: nonNegPaiseInt.default(0),
  clientMutationId: z.string().min(8).max(80),
});

// --- 6. Founder & Vision Public Attribution Admin Toggle Schema ---
export const founderBrandPublishUpdateSchema = z.object({
  isBioPublished: z.boolean(),
  isPhotoPublished: z.boolean(),
  approvedBiographyEn: z.string().trim().max(3000).nullable().optional(),
  approvedBiographyKn: z.string().trim().max(3000).nullable().optional(),
  approvedPhotoUrl: z.string().trim().url().max(300).nullable().optional(),
  linkedinUrl: z.string().trim().url().max(240).nullable().optional(),
  githubUrl: z.string().trim().url().max(240).nullable().optional(),
});

// --- 7. Explicit Allow-Listed Customer Safe DTO Schemas (Enforced in Runtime & Security Tests) ---
export const customerSafeProjectDtoSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  nameKn: z.string().nullable(),
  businessName: z.string(),
  siteAddress: z.string(),
  city: z.string(),
  constructionCategory: z.string(),
  scopeSummary: z.string().nullable(),
  status: z.string(),
  startDate: z.string().nullable(),
  targetEndDate: z.string().nullable(),
  agreedContractPaise: z.number().nullable(),
  progressPercent: z.number(),
  hasMilestones: z.boolean(),
});

export const customerSafeCrDtoSchema = z.object({
  id: z.string(),
  crNumber: z.string(),
  changeType: z.string(),
  title: z.string(),
  description: z.string(),
  state: scopeLockStateEnumSchema,
  isBaseVersionCurrent: z.boolean(),
  netCustomerDeltaPaise: z.number(),
  completedWorkValuePaise: z.number(),
  recoverableMaterialCreditPaise: z.number(),
  nonRecoverableMaterialPaise: z.number(),
  taxDeltaPaise: z.number(),
  scheduleImpactDays: z.number(),
  version: z.number(),
});

export const customerFinancialSummaryDtoSchema = z.object({
  originalContractValuePaise: z.number(),
  implementedChangesDeltaPaise: z.number(),
  revisedContractValuePaise: z.number(),
  confirmedPaymentsPaise: z.number(),
  pendingReportedPaymentsPaise: z.number(),
  refundsPaise: z.number(),
  netPaymentsReceivedPaise: z.number(),
  outstandingBalancePaise: z.number(),
  customerOverpaymentCreditPaise: z.number(),
  proposedScopeLockCreditsPaise: z.number(),
  stageRequestsIssuedTotalPaise: z.number(),
  stageRequestsRemainingDuePaise: z.number(),
});

// --- 8. Document Studio Reusable Branded Templates (Declarative Only — Zero HTML/JS) ---
export const documentTemplateDocTypeSchema = z.enum([
  'all',
  'quotation',
  'competitive_bid',
  'agreement',
  'payment_request',
]);

export const documentTemplatePresetSchema = z.enum([
  'imperial_noir_paper',
  'classic_ledger',
  'minimal_bilingual',
]);

export const documentTemplateFontPairSchema = z.enum(['editorial_serif', 'clean_sans']);

export const documentTemplateCreateSchema = z.object({
  name: z.string().trim().min(2).max(100),
  docType: documentTemplateDocTypeSchema.default('all'),
  presetKey: documentTemplatePresetSchema.default('imperial_noir_paper'),
  accentHex: z
    .string()
    .trim()
    .regex(/^#[0-9A-Fa-f]{6}$/, 'Provide a 6-digit hex colour such as #6E522B.')
    .default('#6E522B'),
  fontPair: documentTemplateFontPairSchema.default('editorial_serif'),
  businessDisplayName: z.string().trim().min(2).max(140).nullable().optional(),
  headerTaglineEn: z.string().trim().max(180).nullable().optional(),
  headerTaglineKn: z.string().trim().max(180).nullable().optional(),
  gstinLabel: z.string().trim().max(40).nullable().optional(),
  registrationNo: z.string().trim().max(60).nullable().optional(),
  contactLine: z.string().trim().max(180).nullable().optional(),
  numberPrefix: z.string().trim().max(24).nullable().optional(),
  footerTermsEn: z.string().trim().max(1200).nullable().optional(),
  footerTermsKn: z.string().trim().max(1200).nullable().optional(),
  paymentTermsText: z.string().trim().max(800).nullable().optional(),
  showSignatureBlock: z.boolean().default(true),
  isDefault: z.boolean().default(false),
});

export const documentTemplatePatchSchema = documentTemplateCreateSchema.partial().extend({
  expectedVersion: z.number().int().min(1),
});

// --- 9. Standalone Competitive Quotations, BOQ Bids & Tender Preparation ---
export const competitiveBidTypeSchema = z.enum([
  'labour_only',
  'material_inclusive',
  'item_rate',
  'lump_sum',
  'budgetary_estimate',
  'boq_tender',
]);

export const competitiveBidLifecycleSchema = z.enum([
  'draft',
  'prepared',
  'submitted',
  'shortlisted',
  'negotiation',
  'won',
  'unsuccessful',
  'withdrawn',
  'expired',
]);

export const competitiveQuoteLineItemSchema = z.object({
  category: z.string().trim().min(2).max(48).default('civil'),
  description: z.string().trim().min(2).max(240),
  descriptionKn: z.string().trim().max(240).optional(),
  unit: z.string().trim().min(1).max(24).default('sqft'),
  quantityMilli: z.number().int().min(1).max(MAX_ABS_PAISE),
  unitRatePaise: nonNegPaiseInt,
  estimatedCostRatePaise: nonNegPaiseInt.default(0),
  taxBps: bpsInt.default(0),
});

export const competitiveQuoteCreateSchema = z.object({
  leadId: z.string().min(4).max(64).optional(),
  customerId: z.string().min(4).max(64).optional(),
  templateId: z.string().min(4).max(64).optional(),
  opportunityTitle: z.string().trim().min(3).max(160),
  prospectName: z.string().trim().min(2).max(140),
  prospectContact: z.string().trim().max(120).optional(),
  siteLocation: z.string().trim().max(180).optional(),
  externalTenderRef: z.string().trim().max(100).optional(),
  bidType: competitiveBidTypeSchema.default('item_rate'),
  documentLanguage: localeEnumSchema.default('en'),
  submissionDeadline: isoDateSchema.optional(),
  validUntil: isoDateSchema.optional(),
  workDescription: z.string().trim().min(3).max(2000),
  contingencyPaise: nonNegPaiseInt.default(0),
  discountPaise: nonNegPaiseInt.default(0),
  taxMode: z.enum(['none', 'exclusive_flat', 'exclusive_itemized']).default('none'),
  taxBps: bpsInt.default(0),
  termsExclusions: z.string().trim().max(2000).optional(),
  notes: z.string().trim().max(1500).optional(),
  items: z.array(competitiveQuoteLineItemSchema).min(1).max(60),
  clientMutationId: z.string().min(8).max(80).optional(),
});

export const competitiveQuotePatchSchema = competitiveQuoteCreateSchema
  .omit({ leadId: true, clientMutationId: true })
  .partial()
  .extend({
    expectedVersion: z.number().int().min(1),
  });

export const competitiveBidTransitionSchema = z.object({
  targetStatus: competitiveBidLifecycleSchema,
  expectedVersion: z.number().int().min(1),
  outcomeReason: z.string().trim().max(600).optional(),
  clientMutationId: z.string().min(8).max(80).optional(),
});

export const competitiveBidWinConvertSchema = z.object({
  expectedVersion: z.number().int().min(1),
  projectName: z.string().trim().min(2).max(140),
  projectCode: z.string().trim().min(2).max(32).optional(),
  siteAddress: z.string().trim().min(2).max(200),
  city: z.string().trim().min(2).max(80).default('Bengaluru'),
  createCustomerIfMissing: z.boolean().default(true),
  clientMutationId: z.string().min(8).max(80),
});
