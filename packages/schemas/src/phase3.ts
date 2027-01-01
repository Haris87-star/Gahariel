import { z } from 'zod';

const MAX_ABS_PAISE = 1_000_000_000_000;
const MAX_MILLI_UNITS = 1_000_000_000;

const paiseInt = z.number().int().min(-MAX_ABS_PAISE).max(MAX_ABS_PAISE);
const nonNegPaiseInt = z.number().int().min(0).max(MAX_ABS_PAISE);
const posPaiseInt = z.number().int().min(1).max(MAX_ABS_PAISE);
const milliInt = z.number().int().min(0).max(MAX_MILLI_UNITS);
const bpsInt = z.number().int().min(0).max(10_000);
const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD date format.');
const phoneSchema = z
  .string()
  .trim()
  .regex(/^\+?[0-9\s-]{7,20}$/, 'Enter a valid Indian or international phone number.')
  .max(24);

// --- 1. Customer Directory ---
export const customerStatusSchema = z.enum(['active', 'archived']);
export const customerCreateSchema = z.object({
  displayName: z.string().trim().min(2).max(120),
  phone: phoneSchema.optional(),
  email: z.string().trim().email().max(160).optional(),
  address: z.string().trim().min(2).max(240).optional(),
  city: z.string().trim().min(2).max(80).default('Bengaluru'),
  preferredLanguage: z.enum(['kn', 'en']).default('kn'),
  requirementsNotes: z.string().trim().max(1500).optional(),
});

export const customerUpdateSchema = z.object({
  expectedVersion: z.number().int().min(1),
  displayName: z.string().trim().min(2).max(120).optional(),
  phone: phoneSchema.nullable().optional(),
  email: z.string().trim().email().max(160).nullable().optional(),
  address: z.string().trim().min(2).max(240).nullable().optional(),
  city: z.string().trim().min(2).max(80).optional(),
  preferredLanguage: z.enum(['kn', 'en']).optional(),
  requirementsNotes: z.string().trim().max(1500).nullable().optional(),
  status: customerStatusSchema.optional(),
});

// --- 2. SiteSync Projects & Milestones ---
export const projectStatusSchema = z.enum([
  'planning',
  'active',
  'paused',
  'handover',
  'completed',
  'terminated',
]);

export const constructionCategorySchema = z.enum([
  'residential_new',
  'renovation',
  'interior',
  'commercial',
  'repair',
  'other',
]);

const blankToUndefined = (val: unknown) => {
  if (val === null || val === undefined) return undefined;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return trimmed === '' ? undefined : trimmed;
  }
  return val;
};

const blankToZero = (val: unknown) => {
  if (val === null || val === undefined || val === '') return 0;
  return val;
};

export const projectCreateV3Schema = z.object({
  code: z.preprocess(
    blankToUndefined,
    z.string().trim().min(1, 'Site code must be 1–32 characters.').max(32).optional(),
  ),
  name: z
    .string()
    .trim()
    .min(2, 'Site name must be at least 2 characters.')
    .max(140, 'Site name must be 140 characters or fewer.'),
  nameKn: z.preprocess(blankToUndefined, z.string().trim().min(2).max(140).optional()),
  customerId: z.preprocess(blankToUndefined, z.string().min(4).max(64).optional()),
  siteAddress: z.preprocess(
    blankToUndefined,
    z.string().trim().min(2, 'Site address must be at least 2 characters.').max(240).optional(),
  ),
  city: z
    .preprocess(blankToUndefined, z.string().trim().min(1).max(80).optional())
    .transform((v) => v ?? 'Bengaluru'),
  constructionCategory: z
    .preprocess(blankToUndefined, constructionCategorySchema.optional())
    .transform((v) => v ?? 'residential_new'),
  scopeSummary: z.preprocess(blankToUndefined, z.string().trim().max(1000).optional()),
  startDate: z.preprocess(blankToUndefined, isoDateSchema.optional()),
  targetEndDate: z.preprocess(blankToUndefined, isoDateSchema.optional()),
  supervisorUserId: z.preprocess(blankToUndefined, z.string().min(4).max(64).optional()),
  estimatedCostPaise: z.preprocess(blankToZero, nonNegPaiseInt).default(0),
});

export const projectUpdateSchema = z.object({
  expectedVersion: z.number().int().min(1),
  name: z.string().trim().min(2).max(140).optional(),
  nameKn: z.string().trim().min(2).max(140).nullable().optional(),
  customerId: z.string().min(4).max(64).nullable().optional(),
  siteAddress: z.string().trim().min(3).max(240).optional(),
  city: z.string().trim().min(2).max(80).optional(),
  constructionCategory: constructionCategorySchema.optional(),
  scopeSummary: z.string().trim().max(1000).nullable().optional(),
  startDate: isoDateSchema.nullable().optional(),
  targetEndDate: isoDateSchema.nullable().optional(),
  supervisorUserId: z.string().min(4).max(64).nullable().optional(),
  status: projectStatusSchema.optional(),
  estimatedCostPaise: nonNegPaiseInt.optional(),
  archive: z.boolean().optional(),
});

export const milestoneCreateSchema = z.object({
  title: z.string().trim().min(2).max(160),
  titleKn: z.string().trim().min(2).max(160).optional(),
  weightBps: bpsInt.default(0),
  targetDate: isoDateSchema.optional(),
  notes: z.string().trim().max(500).optional(),
});

export const milestoneUpdateSchema = z.object({
  status: z.enum(['pending', 'in_progress', 'completed']).optional(),
  title: z.string().trim().min(2).max(160).optional(),
  weightBps: bpsInt.optional(),
  targetDate: isoDateSchema.nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
});

// --- 3. Quote Intelligence ---
export const measurementUnitSchema = z.enum([
  'sqft',
  'cft',
  'sqm',
  'cum',
  'kg',
  'bags',
  'mtr',
  'nos',
  'days',
  'lump_sum',
]);
export type MeasurementUnit = z.infer<typeof measurementUnitSchema>;

export const quotationTaxModeSchema = z.enum(['none', 'exclusive_flat', 'exclusive_itemized']);
export type QuotationTaxMode = z.infer<typeof quotationTaxModeSchema>;

export const quotationItemInputSchema = z.object({
  category: z.string().trim().min(2).max(60).default('work_item'),
  description: z.string().trim().min(2).max(240),
  descriptionKn: z.string().trim().min(2).max(240).optional(),
  unit: measurementUnitSchema,
  quantityMilli: milliInt,
  unitRatePaise: nonNegPaiseInt,
  estimatedCostRatePaise: nonNegPaiseInt.default(0),
  taxBps: bpsInt.default(0),
});

export const paymentScheduleInstallmentSchema = z.object({
  stage: z.string().trim().min(2).max(100),
  percentBps: bpsInt.optional(),
  amountPaise: nonNegPaiseInt.optional(),
  dueTrigger: z.string().trim().max(160).optional(),
});

export const quotationCreateSchema = z.object({
  customerId: z.string().min(4).max(64).optional(),
  quoteNumber: z.string().trim().min(2).max(40).optional(),
  issueDate: isoDateSchema.optional(),
  validUntil: isoDateSchema.optional(),
  workDescription: z.string().trim().min(3).max(1500),
  items: z.array(quotationItemInputSchema).min(1).max(100),
  labourChargesPaise: nonNegPaiseInt.default(0),
  materialChargesPaise: nonNegPaiseInt.default(0),
  subcontractChargesPaise: nonNegPaiseInt.default(0),
  discountPaise: nonNegPaiseInt.default(0),
  taxMode: quotationTaxModeSchema.default('none'),
  taxBps: bpsInt.default(0),
  termsExclusions: z.string().trim().max(2000).optional(),
  paymentSchedule: z.array(paymentScheduleInstallmentSchema).max(20).default([]),
  notes: z.string().trim().max(1000).optional(),
});

export const quotationUpdateDraftSchema = quotationCreateSchema.partial().extend({
  expectedVersion: z.number().int().min(1),
});

// --- 4. SmartContract v1 ---
export const contractStageSchema = z.enum([
  'draft',
  'issued',
  'accepted_in_app',
  'externally_agreed',
  'superseded',
]);

export const contractProvenanceSchema = z.enum([
  'pending',
  'in_app_customer_approved',
  'externally_agreed_signed_copy',
  'externally_agreed_verbal_confirmation',
]);

export const contractCreateSchema = z.object({
  sourceQuotationId: z.string().min(4).max(64).optional(),
  customerId: z.string().min(4).max(64).optional(),
  title: z.string().trim().min(3).max(180),
  scopeSummary: z.string().trim().min(5).max(3000),
  materialResponsibility: z.string().trim().min(2).max(1000),
  labourResponsibility: z.string().trim().min(2).max(1000),
  exclusions: z.string().trim().max(1500).optional(),
  agreedAmountPaise: posPaiseInt.optional(),
  paymentSchedule: z.array(paymentScheduleInstallmentSchema).max(20).default([]),
  startDate: isoDateSchema.optional(),
  targetEndDate: isoDateSchema.optional(),
  termsText: z.string().trim().min(3).max(4000),
});

export const contractUpdateDraftSchema = contractCreateSchema.partial().extend({
  expectedVersion: z.number().int().min(1),
});

export const contractIssueOrAgreeSchema = z.object({
  expectedVersion: z.number().int().min(1),
  action: z.enum(['issue', 'record_external_agreement']),
  provenance: z
    .enum(['externally_agreed_signed_copy', 'externally_agreed_verbal_confirmation'])
    .optional(),
  externalAcceptedByName: z.string().trim().min(2).max(120).optional(),
  externalAcceptedAt: isoDateSchema.optional(),
  provenanceNote: z.string().trim().max(500).optional(),
});

// --- 5. Daily Expense Management ---
export const constructionExpenseCategorySchema = z.enum([
  'cement',
  'steel',
  'sand',
  'aggregates',
  'bricks_blocks',
  'labour',
  'transport',
  'equipment',
  'electrical_materials',
  'plumbing_materials',
  'centring',
  'subcontractors',
  'site_utilities',
  'other',
  'custom',
]);
export type ConstructionExpenseCategory = z.infer<typeof constructionExpenseCategorySchema>;

export const expensePaymentMethodSchema = z.enum([
  'cash',
  'upi',
  'bank_transfer',
  'cheque',
  'credit',
]);
export const expensePaymentStateSchema = z.enum(['paid', 'unpaid_liability']);

export const expenseCategoryCreateSchema = z.object({
  labelEn: z.string().trim().min(2).max(60),
  labelKn: z.string().trim().min(2).max(60).optional(),
});

export const expenseCreateSchema = z.object({
  expenseScope: z.enum(['project', 'overhead']).default('project'),
  projectId: z.string().min(4).max(64).optional(),
  category: constructionExpenseCategorySchema,
  customCategoryId: z.string().min(4).max(64).optional(),
  description: z.string().trim().min(2).max(300),
  vendorName: z.string().trim().min(2).max(140).optional(),
  paymentMethod: expensePaymentMethodSchema.default('cash'),
  referenceNo: z.string().trim().max(80).optional(),
  amountPaise: posPaiseInt,
  taxPaise: nonNegPaiseInt.default(0),
  expenseDate: isoDateSchema,
  paymentState: expensePaymentStateSchema.default('paid'),
  commitmentId: z.string().min(4).max(64).optional(),
  confirmedByUser: z.literal(true),
  clientMutationId: z.string().min(8).max(80).optional(),
});

export const expenseReverseSchema = z.object({
  reason: z.string().trim().min(5).max(300),
  replacementExpense: expenseCreateSchema.optional(),
});

// --- 6. PayTrack — Customer Payments ---
export const paymentDirectionSchema = z.enum(['customer_payment', 'customer_refund']);
export const paymentKindSchema = z.enum(['advance', 'progress', 'final']);
export const paymentMethodSchema = z.enum(['cash', 'upi', 'bank_transfer', 'cheque']);
export const paymentStatusSchema = z.enum(['pending', 'confirmed', 'reversed']);

export const paymentCreateSchema = z.object({
  customerId: z.string().min(4).max(64).optional(),
  invoiceId: z.string().min(4).max(64).optional(),
  direction: paymentDirectionSchema.default('customer_payment'),
  paymentKind: paymentKindSchema.default('progress'),
  method: paymentMethodSchema,
  referenceNo: z.string().trim().max(80).optional(),
  description: z.string().trim().max(240).optional(),
  amountPaise: posPaiseInt,
  receivedAt: isoDateSchema,
  status: z.enum(['pending', 'confirmed']).default('confirmed'),
  clientMutationId: z.string().min(8).max(80).optional(),
});

export const paymentReverseOrConfirmSchema = z.object({
  action: z.enum(['confirm', 'reverse']),
  reason: z.string().trim().min(4).max(300).optional(),
});

// --- 7. LabourTrack — Worker Directory, Attendance & Wages ---
export const LEGACY_WORKER_TRADE_TYPES = [
  'mason',
  'helper',
  'carpenter',
  'centring_worker',
  'steel_fixer',
  'electrician',
  'plumber',
  'painter',
  'tile_worker',
  'welder',
  'other',
] as const;

export const workerTradeSchema = z.enum([
  'mason',
  'helper',
  'maistri',
  'carpenter',
  'shuttering_carpenter',
  'centring_worker',
  'scaffolder',
  'steel_fixer',
  'concrete_worker',
  'waterproofing_specialist',
  'granite_flooring_worker',
  'pop_gypsum_worker',
  'fabricator',
  'excavation_jcb_operator',
  'hvac_technician',
  'aluminium_glass_installer',
  'demolition_worker',
  'borewell_worker',
  'equipment_operator',
  'site_security_guard',
  'electrician',
  'plumber',
  'painter',
  'tile_worker',
  'welder',
  'custom',
  'other',
]);
export type WorkerTradeType = z.infer<typeof workerTradeSchema>;

export const workerCreateSchema = z.object({
  displayName: z.string().trim().min(2).max(120),
  phone: phoneSchema.optional(),
  tradeType: workerTradeSchema,
  customTradeLabel: z.string().trim().min(2).max(80).optional(),
  customTradeLabelKn: z.string().trim().min(2).max(80).optional(),
  secondaryTrades: z.array(workerTradeSchema).max(6).default([]),
  assignedProjectId: z.string().min(4).max(64).optional(),
  dailyRatePaise: nonNegPaiseInt,
  notes: z.string().trim().max(500).optional(),
});

export const workerUpdateSchema = z.object({
  expectedVersion: z.number().int().min(1),
  displayName: z.string().trim().min(2).max(120).optional(),
  phone: phoneSchema.nullable().optional(),
  tradeType: workerTradeSchema.optional(),
  customTradeLabel: z.string().trim().min(2).max(80).nullable().optional(),
  customTradeLabelKn: z.string().trim().min(2).max(80).nullable().optional(),
  secondaryTrades: z.array(workerTradeSchema).max(6).optional(),
  assignedProjectId: z.string().min(4).max(64).nullable().optional(),
  dailyRatePaise: nonNegPaiseInt.optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  status: z.enum(['active', 'archived']).optional(),
});

export const attendanceStatusSchema = z.enum(['present', 'half_day', 'absent']);
export const attendanceCreateSchema = z.object({
  workerId: z.string().min(4).max(64),
  workDate: isoDateSchema,
  attendanceStatus: attendanceStatusSchema,
  shiftUnitsMilli: z
    .union([z.literal(0), z.literal(500), z.literal(1000), z.literal(1500), z.literal(2000)])
    .optional(),
  notes: z.string().trim().max(300).optional(),
  clientMutationId: z.string().min(8).max(80).optional(),
});

export const attendanceCorrectSchema = z.object({
  attendanceStatus: attendanceStatusSchema,
  shiftUnitsMilli: z
    .union([z.literal(0), z.literal(500), z.literal(1000), z.literal(1500), z.literal(2000)])
    .optional(),
  reason: z.string().trim().min(5).max(300),
});

export const wageLedgerEntryCreateSchema = z.object({
  workerId: z.string().min(4).max(64),
  projectId: z.string().min(4).max(64).optional(),
  entryType: z.enum(['advance', 'payout', 'adjustment']),
  amountPaise: paiseInt,
  paymentMethod: paymentMethodSchema.optional(),
  referenceNo: z.string().trim().max(80).optional(),
  entryDate: isoDateSchema,
  notes: z.string().trim().max(300).optional(),
  clientMutationId: z.string().min(8).max(80).optional(),
});
