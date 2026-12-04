import { z } from 'zod';

const MAX_ABS_PAISE = 1_000_000_000_000;
const nonNegPaise = z.number().int().min(0).max(MAX_ABS_PAISE);
const posPaise = z.number().int().min(1).max(MAX_ABS_PAISE);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const workerRecognitionPatchSchema = z.object({
  expectedVersion: z.number().int().min(1),
  nickname: z.string().trim().max(80).optional(),
  nicknameKn: z.string().trim().max(80).optional(),
  status: z.enum(['active', 'archived']).optional(),
});

export const supplierCreateSchema = z.object({
  displayName: z.string().trim().min(2).max(140),
  phone: z.string().trim().min(6).max(20).optional(),
  gstin: z.string().trim().min(10).max(20).optional(),
  notes: z.string().trim().max(400).optional(),
  clientMutationId: z.string().trim().min(8).max(128).optional(),
});

export const supplierPurchaseCreateSchema = z.object({
  projectId: z.string().trim().min(1).max(120),
  supplierId: z.string().trim().min(1).max(120),
  purchaseOrderId: z.string().trim().min(1).max(120).optional(),
  purchaseDate: isoDate,
  dueDate: isoDate.optional(),
  totalAmountPaise: posPaise,
  paidAtPurchasePaise: nonNegPaise.default(0),
  applyAdvancePaise: nonNegPaise.default(0),
  paymentMethod: z.enum(['cash', 'upi', 'bank_transfer', 'cheque']).default('cash'),
  referenceNo: z.string().trim().max(80).optional(),
  description: z.string().trim().min(2).max(240),
  clientMutationId: z.string().trim().min(8).max(128),
});

export const supplierPaymentCreateSchema = z.object({
  supplierId: z.string().trim().min(1).max(120),
  projectId: z.string().trim().min(1).max(120).optional(),
  paymentDate: isoDate,
  paymentMethod: z.enum(['cash', 'upi', 'bank_transfer', 'cheque']),
  referenceNo: z.string().trim().max(80).optional(),
  amountPaise: posPaise,
  paymentKind: z.enum(['purchase_settlement', 'advance']).default('purchase_settlement'),
  allocationMode: z.enum(['specific', 'oldest_first', 'advance_only']).default('oldest_first'),
  allocations: z
    .array(
      z.object({
        purchaseId: z.string().trim().min(1).max(120),
        allocatedPaise: posPaise,
      }),
    )
    .max(50)
    .default([]),
  expectedSupplierVersion: z.number().int().min(1),
  notes: z.string().trim().max(300).optional(),
  clientMutationId: z.string().trim().min(8).max(128),
});

export const supplierCreditNoteSchema = z.object({
  creditNotePaise: posPaise,
  reason: z.string().trim().min(2).max(240),
  noteDate: isoDate.optional(),
  expectedVersion: z.number().int().min(1),
  clientMutationId: z.string().trim().min(8).max(128),
});

export const ownerCapitalCreateSchema = z.object({
  entryType: z.enum(['loan_in', 'loan_repayment', 'owner_contribution', 'owner_withdrawal']),
  amountPaise: posPaise,
  entryDate: isoDate,
  notes: z.string().trim().max(240).optional(),
  clientMutationId: z.string().trim().min(8).max(128),
});

export const saturdayReviewCreateSchema = z.object({
  projectId: z.string().trim().min(1).max(120).optional(),
  periodStartDate: isoDate,
  periodEndDate: isoDate,
  reviewDay: z.string().trim().min(3).max(20).default('saturday'),
  supersedesReviewId: z.string().trim().min(1).max(120).optional(),
  clientMutationId: z.string().trim().min(8).max(128),
});
