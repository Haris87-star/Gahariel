import { z } from 'zod';

export const engagementCategorySchema = z.enum([
  'new_construction',
  'additional_construction',
  'expansion_floor',
  'renovation',
  'repairs',
  'maintenance',
  'warranty_work',
  'defect_correction',
]);
export type EngagementCategory = z.infer<typeof engagementCategorySchema>;

export const handoverStatusSchema = z.enum([
  'not_started',
  'contractor_reported',
  'customer_acknowledged',
]);
export type HandoverStatus = z.infer<typeof handoverStatusSchema>;

export const financialClosureStatusSchema = z.enum(['open', 'partially_settled', 'closed']);
export type FinancialClosureStatus = z.infer<typeof financialClosureStatusSchema>;

export const projectCompleteSchema = z.object({
  expectedVersion: z.number().int().positive(),
  completionNotes: z.string().trim().max(1000).optional(),
  reportHandoverNow: z.boolean().default(false),
  confirmedByUser: z.literal(true),
  clientMutationId: z.string().trim().min(8).max(128).optional(),
});

export const projectHandoverSchema = z.object({
  expectedVersion: z.number().int().positive(),
  notes: z.string().trim().max(1000).optional(),
  confirmedByUser: z.literal(true),
  clientMutationId: z.string().trim().min(8).max(128).optional(),
});

export const buildingCreateSchema = z.object({
  customerId: z.string().trim().min(1).max(120).optional(),
  buildingName: z.string().trim().min(2).max(160),
  buildingNameKn: z.string().trim().max(160).optional(),
  addressText: z.string().trim().min(2).max(300),
  city: z.string().trim().min(2).max(100).default('Bengaluru'),
  initialProjectId: z.string().trim().min(1).max(120).optional(),
  clientMutationId: z.string().trim().min(8).max(128).optional(),
});

export const buildingEngagementCreateSchema = z.object({
  code: z.string().trim().min(2).max(40),
  name: z.string().trim().min(2).max(160),
  nameKn: z.string().trim().max(160).optional(),
  engagementCategory: engagementCategorySchema,
  parentProjectId: z.string().trim().min(1).max(120).optional(),
  startDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  targetEndDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  estimatedCostPaise: z.number().int().min(0).default(0),
  clientMutationId: z.string().trim().min(8).max(128).optional(),
});

export const warrantyDefectKindSchema = z.enum([
  'warranty_obligation',
  'contractor_defect_correction',
  'partially_chargeable_repair',
]);
export type WarrantyDefectKind = z.infer<typeof warrantyDefectKindSchema>;

export const warrantyDefectCreateSchema = z.object({
  recordKind: warrantyDefectKindSchema,
  description: z.string().trim().min(3).max(400),
  customerChargePaise: z.number().int().min(0).default(0),
  contractorCostPaise: z.number().int().min(0),
  recordedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  paymentMethod: z.enum(['cash', 'upi', 'bank_transfer', 'cheque', 'credit']).default('cash'),
  notes: z.string().trim().max(500).optional(),
  confirmedByUser: z.literal(true),
  clientMutationId: z.string().trim().min(8).max(128).optional(),
});
