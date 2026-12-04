import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const MAX_MILLI = 1_000_000_000;

export const taskStatusSchema = z.enum([
  'pending',
  'blocked',
  'in_progress',
  'awaiting_inspection',
  'completed',
  'cancelled',
]);
export type TaskStatus = z.infer<typeof taskStatusSchema>;

export const dependencyTypeSchema = z.enum(['FS', 'SS', 'FF']);
export type DependencyType = z.infer<typeof dependencyTypeSchema>;

export const inspectionOutcomeSchema = z.enum(['passed', 'failed', 'conditional']);
export type InspectionOutcome = z.infer<typeof inspectionOutcomeSchema>;

export const hiddenWorkCategorySchema = z.enum([
  'concealed_plumbing',
  'concealed_electrical',
  'reinforcement_steel',
  'waterproofing',
  'other',
]);
export type HiddenWorkCategory = z.infer<typeof hiddenWorkCategorySchema>;

export const passportEntryTypeSchema = z.enum([
  'approved_plan',
  'concealed_photo',
  'inspection',
  'warranty',
  'material_spec',
  'handover_doc',
  'maintenance',
]);

export const workTaskCreateSchema = z.object({
  title: z.string().trim().min(2).max(160),
  titleKn: z.string().trim().max(160).optional(),
  nickname: z.string().trim().max(80).optional(),
  nicknameKn: z.string().trim().max(80).optional(),
  tradeType: z.string().trim().max(60).optional(),
  locationLabel: z.string().trim().max(160).optional(),
  isConcealedWork: z.boolean().default(false),
  inspectionRequired: z.boolean().default(false),
  requiredInspectionTypes: z.array(z.string().trim().min(2).max(80)).max(10).default([]),
  plannedStartDate: isoDate.optional(),
  plannedEndDate: isoDate.optional(),
  plannedQtyMilli: z.number().int().min(0).max(MAX_MILLI).default(0),
  qtyUnit: z.string().trim().max(40).optional(),
  assignedUserId: z.string().trim().max(120).optional(),
  assignedWorkerId: z.string().trim().max(120).optional(),
  contractVersionId: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(500).optional(),
  clientMutationId: z.string().trim().min(8).max(128).optional(),
});

export const workTaskPatchSchema = z.object({
  expectedVersion: z.number().int().min(1),
  expectedGraphVersion: z.number().int().min(1).optional(),
  status: taskStatusSchema.optional(),
  reportedQtyMilli: z.number().int().min(0).max(MAX_MILLI).optional(),
  verifiedQtyMilli: z.number().int().min(0).max(MAX_MILLI).optional(),
  notes: z.string().trim().max(500).optional(),
  clientMutationId: z.string().trim().min(8).max(128).optional(),
});

export const taskDependencyCreateSchema = z.object({
  predecessorTaskId: z.string().trim().min(1).max(120),
  successorTaskId: z.string().trim().min(1).max(120),
  dependencyType: dependencyTypeSchema.default('FS'),
  requiresInspectionPass: z.boolean().default(false),
  expectedGraphVersion: z.number().int().min(1),
  clientMutationId: z.string().trim().min(8).max(128).optional(),
});

export const taskOverrideCreateSchema = z.object({
  taskId: z.string().trim().min(1).max(120),
  dependencyId: z.string().trim().max(120).optional(),
  reason: z.string().trim().min(15).max(500),
  expectedGraphVersion: z.number().int().min(1),
  expectedTaskVersion: z.number().int().min(1),
  confirmedByUser: z.literal(true),
  clientMutationId: z.string().trim().min(8).max(128),
});

export const inspectionCreateSchema = z.object({
  taskId: z.string().trim().min(1).max(120),
  inspectionType: z.string().trim().min(2).max(80).default('general'),
  outcome: inspectionOutcomeSchema,
  qualificationNote: z.string().trim().max(200).optional(),
  notes: z.string().trim().min(3).max(600),
  checklist: z
    .array(z.object({ item: z.string().min(1).max(160), ok: z.boolean() }))
    .max(30)
    .default([]),
  defects: z.array(z.string().min(1).max(200)).max(20).default([]),
  inspectedAt: z.string().trim().max(40).optional(),
  supersedesInspectionId: z.string().trim().max(120).optional(),
  hiddenWorkRecordId: z.string().trim().max(120).optional(),
  mediaAssetId: z.string().trim().max(120).optional(),
  confirmedByUser: z.literal(true),
  clientMutationId: z.string().trim().min(8).max(128),
});

export const hiddenWorkCreateSchema = z.object({
  taskId: z.string().trim().max(120).optional(),
  category: hiddenWorkCategorySchema,
  zoneLabel: z.string().trim().min(2).max(200),
  floorLabel: z.string().trim().max(80).optional(),
  roomLabel: z.string().trim().max(80).optional(),
  surfaceLabel: z.string().trim().max(80).optional(),
  notes: z.string().trim().max(600).optional(),
  inspectionId: z.string().trim().max(120).optional(),
  mediaAssetId: z.string().trim().max(120).optional(),
  supersedesRecordId: z.string().trim().max(120).optional(),
  clientMutationId: z.string().trim().min(8).max(128).optional(),
});

export const passportCreateSchema = z.object({
  propertyName: z.string().trim().min(2).max(160),
  propertyAddress: z.string().trim().min(3).max(240),
  overview: z.string().trim().max(600).optional(),
  clientMutationId: z.string().trim().min(8).max(128).optional(),
});

export const passportEntryCreateSchema = z.object({
  entryType: passportEntryTypeSchema,
  title: z.string().trim().min(2).max(160),
  areaLabel: z.string().trim().max(120).optional(),
  description: z.string().trim().min(2).max(800),
  sourceRecordType: z.string().trim().max(60).optional(),
  sourceRecordId: z.string().trim().max(120).optional(),
  sourceRevision: z.number().int().min(1).default(1),
  provenanceLabel: z.string().trim().max(80).optional(),
  visibility: z
    .enum(['internal_only', 'passport_authorized', 'customer_published'])
    .default('passport_authorized'),
  mediaAssetId: z.string().trim().max(120).optional(),
  supersedesEntryId: z.string().trim().max(120).optional(),
  clientMutationId: z.string().trim().min(8).max(128).optional(),
});

export const passportWarrantyCreateSchema = z.object({
  productName: z.string().trim().min(2).max(160),
  brand: z.string().trim().max(100).optional(),
  modelNo: z.string().trim().max(80).optional(),
  installationDate: isoDate.optional(),
  warrantyStartDate: isoDate.optional(),
  warrantyEndDate: isoDate.optional(),
  providerName: z.string().trim().max(140).optional(),
  providerContact: z.string().trim().max(120).optional(),
  warrantySource: z
    .enum(['manufacturer', 'contractor', 'manually_reported', 'unverified'])
    .default('manually_reported'),
  conditionsText: z.string().trim().max(400).optional(),
  maintenanceIntervalDays: z.number().int().min(1).max(3650).optional(),
  lastMaintenanceDate: isoDate.optional(),
  clientMutationId: z.string().trim().min(8).max(128).optional(),
});

export const passportGrantCreateSchema = z.object({
  granteeEmail: z.string().trim().email().max(160).optional(),
  granteeUserId: z.string().trim().max(120).optional(),
  scope: z.enum(['read_only', 'owner_transferred']).default('read_only'),
  expiresInDays: z.number().int().min(1).max(365).optional(),
  clientMutationId: z.string().trim().min(8).max(128).optional(),
});

export const passportHandoverPatchSchema = z.object({
  expectedVersion: z.number().int().min(1),
  handoverStatus: z.enum(['assembling', 'ready', 'transferred']),
  transferredToUserId: z.string().trim().min(1).max(120).optional(),
  handoverChecklist: z
    .array(z.object({ item: z.string().min(1).max(160), checked: z.boolean() }))
    .max(20)
    .default([]),
  confirmedByUser: z.literal(true),
  clientMutationId: z.string().trim().min(8).max(128),
});

export const mediaRegisterRequestSchema = z.object({
  projectId: z.string().trim().max(120).optional(),
  linkedEntityType: z.enum([
    'hidden_work',
    'inspection',
    'passport_entry',
    'warranty',
    'site_progress',
    'worker_profile',
    'supplier_challan',
    'receipt_ocr',
  ]),
  linkedEntityId: z.string().trim().min(1).max(120),
  mimeType: z.enum([
    'image/jpeg',
    'image/png',
    'image/webp',
    'application/pdf',
    'audio/webm',
    'audio/ogg',
  ]),
  visibility: z
    .enum(['tenant_internal', 'customer_shared', 'passport_authorized'])
    .default('tenant_internal'),
  consentRecorded: z.boolean().default(false),
  consentPurpose: z.string().trim().max(160).optional(),
  contentBase64: z.string().max(14_000_000).optional(),
  clientMutationId: z.string().trim().min(8).max(128).optional(),
});
