import { z } from 'zod';

export const purchaseRecordingPathwaySchema = z.enum([
  'manual',
  'contractor_voice',
  'shopkeeper_assisted_voice',
  'future_bill_scan',
]);
export type PurchaseRecordingPathway = z.infer<typeof purchaseRecordingPathwaySchema>;

export const billLineItemInputSchema = z.object({
  materialName: z.string().trim().min(1).max(160),
  specification: z.string().trim().max(160).optional(),
  unit: z.string().trim().min(1).max(40),
  quantityMilli: z.number().int().positive(),
  unitRatePaise: z.number().int().min(0),
});

export const billIntelligenceDuplicateCheckSchema = z.object({
  supplierId: z.string().trim().min(1).max(120),
  purchaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  totalAmountPaise: z.number().int().positive(),
  billNumber: z.string().trim().max(80).optional(),
  billContentSha256: z.string().trim().length(64).optional(),
});

export const billIntelligenceRecordSchema = z.object({
  projectId: z.string().trim().min(1).max(120),
  supplierId: z.string().trim().min(1).max(120),
  recordingPathway: purchaseRecordingPathwaySchema,
  purchaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dueDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  billNumber: z.string().trim().max(80).optional(),
  description: z.string().trim().min(2).max(240),
  items: z.array(billLineItemInputSchema).max(50).default([]),
  isTotalOnlyBreakdown: z.boolean().default(false),
  discountPaise: z.number().int().min(0).default(0),
  transportPaise: z.number().int().min(0).default(0),
  taxPaise: z.number().int().min(0).default(0),
  totalAmountPaise: z.number().int().positive(),
  paidAtPurchasePaise: z.number().int().min(0).default(0),
  paymentMethod: z.enum(['cash', 'upi', 'bank_transfer', 'cheque']).default('cash'),
  billContentSha256: z.string().trim().length(64).optional(),
  billMediaAssetId: z.string().trim().max(120).optional(),
  shopkeeperConsentRecorded: z.boolean().default(false),
  confirmedByUser: z.literal(true),
  acknowledgePossibleDuplicate: z.boolean().default(false),
  clientMutationId: z.string().trim().min(8).max(128).optional(),
});

export const exportCategorySchema = z.enum([
  'saturday_accounts',
  'supplier_statement',
  'purchase_bill',
  'worker_settlements',
  'customer_receipts',
  'quotations_contracts',
  'scopelock',
  'profitguard',
  'building_passport',
  'full_business_bundle',
]);
export type ExportCategory = z.infer<typeof exportCategorySchema>;

export const exportFormatSchema = z.enum(['json', 'csv', 'xlsx', 'zip', 'print_html']);
export type ExportFormat = z.infer<typeof exportFormatSchema>;

export const exportPeriodSchema = z.enum([
  'daily',
  'weekly',
  'saturday',
  'monthly',
  'quarterly',
  'yearly',
  'all_time',
  'custom',
]);

export const universalExportRequestSchema = z.object({
  category: exportCategorySchema,
  format: exportFormatSchema,
  locale: z.enum(['en', 'kn']).default('en'),
  period: exportPeriodSchema.default('all_time'),
  startDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  endDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  projectId: z.string().trim().max(120).optional(),
  supplierId: z.string().trim().max(120).optional(),
  workerId: z.string().trim().max(120).optional(),
  customerId: z.string().trim().max(120).optional(),
  purchaseId: z.string().trim().max(120).optional(),
  limit: z.number().int().min(1).max(500).default(200),
  offset: z.number().int().min(0).default(0),
});
