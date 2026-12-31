import { z } from 'zod';

const MAX_ABS_PAISE = 1_000_000_000_000;
const MAX_MILLI_UNITS = 1_000_000_000;

const paiseSchema = z.number().int().min(-MAX_ABS_PAISE).max(MAX_ABS_PAISE);
const nonNegativePaiseSchema = z.number().int().min(0).max(MAX_ABS_PAISE);
const milliUnitsSchema = z.number().int().min(0).max(MAX_MILLI_UNITS);
const bpsSchema = z.number().int().min(0).max(10_000);
const scopeLockStateSchema = z.enum([
  'draft',
  'submitted',
  'under_review',
  'clarification_requested',
  'contractor_approved',
  'customer_approved',
  'implemented',
  'rejected',
  'withdrawn',
  'disputed',
  'superseded',
]);

export const changeRequestTypeSchema = z.enum([
  'add_work',
  'modify_spec',
  'modify_dimensions',
  'replace_work',
  'cancel_unstarted',
  'cancel_partial',
  'cancel_demolition',
  'temporary_suspension',
  'project_termination',
  'defect_rework',
]);
export type ChangeRequestType = z.infer<typeof changeRequestTypeSchema>;

export const changeRequestItemActionSchema = z.enum(['add', 'modify', 'replace', 'cancel']);
export type ChangeRequestItemAction = z.infer<typeof changeRequestItemActionSchema>;

export const materialRecoveryTypeSchema = z.enum([
  'supplier_return',
  'same_project_reuse',
  'approved_project_transfer',
  'non_recoverable',
  'partial_recovery',
  'restocking_charge',
]);
export type MaterialRecoveryType = z.infer<typeof materialRecoveryTypeSchema>;

export const materialRecoveryStatusSchema = z.enum([
  'estimated',
  'verified',
  'credited',
  'cancelled',
]);
export type MaterialRecoveryStatus = z.infer<typeof materialRecoveryStatusSchema>;

export const changeRequestItemInputSchema = z.object({
  action: changeRequestItemActionSchema,
  targetContractItemRef: z.string().trim().max(120).optional(),
  description: z.string().trim().min(2).max(300),
  unit: z.string().trim().min(1).max(32),
  deltaQuantityMilli: z.number().int().min(-100_000_000).max(100_000_000),
  unitRatePaise: nonNegativePaiseSchema,
  taxBps: bpsSchema.default(0),
  estimatedInternalCostDeltaPaise: paiseSchema.default(0),
  itemNotes: z.string().trim().max(400).optional(),
});
export type ChangeRequestItemInput = z.infer<typeof changeRequestItemInputSchema>;

export const createChangeRequestSchema = z.object({
  contractId: z.string().trim().min(1).max(128).optional(),
  changeType: changeRequestTypeSchema,
  title: z.string().trim().min(3).max(200),
  titleKn: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().min(5).max(3000),
  originalWorkValuePaise: nonNegativePaiseSchema.default(0),
  revisedWorkValuePaise: nonNegativePaiseSchema.default(0),
  completedWorkValuePaise: nonNegativePaiseSchema.default(0),
  materialPurchasesPaise: nonNegativePaiseSchema.default(0),
  recoverableMaterialCreditPaise: nonNegativePaiseSchema.default(0),
  labourCommitmentsPaise: nonNegativePaiseSchema.default(0),
  demolitionReworkPaise: nonNegativePaiseSchema.default(0),
  additionalEligibleExpensesPaise: nonNegativePaiseSchema.default(0),
  taxDeltaPaise: paiseSchema.default(0),
  contractorInternalCostDeltaPaise: paiseSchema.default(0),
  taxBasisNote: z.string().trim().max(240).optional(),
  mixedScopeApproved: z.boolean().default(false),
  scheduleImpactDays: z.number().int().min(-365).max(1825).default(0),
  affectedWorkersSummary: z.string().trim().max(500).optional(),
  settlementNotes: z.string().trim().max(1500).optional(),
  items: z.array(changeRequestItemInputSchema).max(50).default([]),
  clientMutationId: z.string().trim().min(8).max(120).optional(),
});
export type CreateChangeRequestInput = z.infer<typeof createChangeRequestSchema>;

export const updateChangeRequestSchema = createChangeRequestSchema.partial().extend({
  expectedVersion: z.number().int().min(1),
});
export type UpdateChangeRequestInput = z.infer<typeof updateChangeRequestSchema>;

export const transitionChangeRequestSchema = z.object({
  targetState: scopeLockStateSchema,
  expectedVersion: z.number().int().min(1),
  comment: z.string().trim().max(1000).optional(),
  customerApprovalMode: z.enum(['in_app_customer_approved']).optional(),
  rebalancePaymentAction: z.enum(['none', 'record_credit_adjustment']).default('none'),
  clientMutationId: z.string().trim().min(8).max(120).optional(),
});
export type TransitionChangeRequestInput = z.infer<typeof transitionChangeRequestSchema>;

export const rebaseChangeRequestSchema = z.object({
  expectedVersion: z.number().int().min(1),
  comment: z.string().trim().max(600).optional(),
});
export type RebaseChangeRequestInput = z.infer<typeof rebaseChangeRequestSchema>;

export const createMaterialRecoverySchema = z.object({
  materialReferenceKey: z.string().trim().min(2).max(120).optional(),
  materialName: z.string().trim().min(2).max(200),
  unit: z.string().trim().min(1).max(32),
  quantityMilli: milliUnitsSchema.refine((v) => v > 0, 'Quantity must be positive'),
  recoveryType: materialRecoveryTypeSchema,
  originalPurchasePaise: nonNegativePaiseSchema,
  estimatedRecoveryPaise: nonNegativePaiseSchema.default(0),
  restockingChargePaise: nonNegativePaiseSchema.default(0),
  destinationProjectId: z.string().trim().min(1).max(128).optional(),
  notes: z.string().trim().max(600).optional(),
});
export type CreateMaterialRecoveryInput = z.infer<typeof createMaterialRecoverySchema>;

export const verifyMaterialRecoverySchema = z.object({
  status: z.enum(['verified', 'credited', 'cancelled']),
  verifiedRecoveryPaise: nonNegativePaiseSchema.optional(),
  restockingChargePaise: nonNegativePaiseSchema.optional(),
  notes: z.string().trim().max(600).optional(),
});
export type VerifyMaterialRecoveryInput = z.infer<typeof verifyMaterialRecoverySchema>;

export const recordRefundOrCreditSchema = z.object({
  changeRequestId: z.string().trim().min(1).max(128).optional(),
  direction: z.enum(['customer_refund', 'scopelock_credit']),
  method: z.enum(['upi', 'bank_transfer', 'cheque', 'cash', 'credit_adjustment']),
  amountPaise: nonNegativePaiseSchema.refine((v) => v > 0, 'Amount must be positive'),
  referenceNo: z.string().trim().max(120).optional(),
  receivedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  description: z.string().trim().min(3).max(400),
  clientMutationId: z.string().trim().min(8).max(120),
});
export type RecordRefundOrCreditInput = z.infer<typeof recordRefundOrCreditSchema>;

export const upsertProjectBudgetSchema = z.object({
  originalEstimatedCostPaise: nonNegativePaiseSchema,
  manualRemainingUncommittedPaise: nonNegativePaiseSchema.nullable().optional(),
  minMarginWarningBps: bpsSchema.default(1000),
  varianceThresholdBps: bpsSchema.default(1000),
  notes: z.string().trim().max(1000).optional(),
});
export type UpsertProjectBudgetInput = z.infer<typeof upsertProjectBudgetSchema>;

export const createCommitmentSchema = z.object({
  vendorName: z.string().trim().min(2).max(160),
  category: z.string().trim().min(2).max(64),
  description: z.string().trim().min(3).max(400),
  originalCommittedPaise: nonNegativePaiseSchema.refine(
    (v) => v > 0,
    'Committed amount must be positive',
  ),
  expectedDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  notes: z.string().trim().max(600).optional(),
});
export type CreateCommitmentInput = z.infer<typeof createCommitmentSchema>;

export const updateCommitmentSchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: z.enum(['open', 'partially_incurred', 'fulfilled', 'cancelled']).optional(),
  vendorName: z.string().trim().min(2).max(160).optional(),
  description: z.string().trim().min(3).max(400).optional(),
  expectedDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  notes: z.string().trim().max(600).nullable().optional(),
});
export type UpdateCommitmentInput = z.infer<typeof updateCommitmentSchema>;

// --- Sprint 5: BOQ line items (integer paise / milli quantities / bps tax) ---
export const boqItemInputSchema = z.object({
  category: z.string().trim().min(1).max(80),
  description: z.string().trim().min(1).max(400),
  descriptionKn: z.string().trim().max(400).nullable().optional(),
  unit: z.string().trim().min(1).max(32),
  quantityMilli: z.number().int().min(0).max(10_000_000_000),
  unitRatePaise: nonNegativePaiseSchema,
  taxBps: z.number().int().min(0).max(10000).default(0),
});
export type BoqItemInput = z.infer<typeof boqItemInputSchema>;

export const createContractBoqItemsSchema = z.object({
  contractVersionId: z.string().trim().min(8).max(120).optional(),
  items: z.array(boqItemInputSchema).min(1).max(200),
});
export type CreateContractBoqItemsInput = z.infer<typeof createContractBoqItemsSchema>;
