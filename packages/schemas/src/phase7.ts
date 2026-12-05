import { z } from 'zod';

const MAX_ABS_PAISE = 1_000_000_000_000;
const MAX_MILLI_UNITS = 1_000_000_000;

const p7NonNegPaise = z.number().int().min(0).max(MAX_ABS_PAISE);
const p7Milli = z.number().int().min(0).max(MAX_MILLI_UNITS);

export const voiceLocaleSchema = z.enum(['kn-IN', 'en-IN']);
export type VoiceLocale = z.infer<typeof voiceLocaleSchema>;

export const voiceInputModeSchema = z.enum([
  'browser_asr',
  'audio_note_fallback',
  'keypad_assisted',
  'manual_text',
]);
export type VoiceInputMode = z.infer<typeof voiceInputModeSchema>;

export const voiceIntentTypeSchema = z.enum([
  'record_expense',
  'mark_attendance',
  'assign_shift',
  'request_leave',
  'record_worker_advance',
  'weekly_settlement',
  'query_financial_summary',
  'material_stock_action',
  'create_quotation_draft',
  'revise_quotation_rate',
  'create_scopelock_draft',
  'record_customer_payment',
  'create_daily_site_report',
  'evening_briefing',
  'post_client_update',
  'navigate_workspace',
  'record_supplier_purchase',
  'record_supplier_payment',
  'query_supplier_balance',
  'query_saturday_accounts',
  'request_urgent_worker_hire',
  'query_task_readiness',
  'query_task_blockers',
  'report_task_completed',
  'create_hidden_work_draft',
  'query_inspection_status',
  'query_building_passport',
  'query_project_lifecycle',
  'record_warranty_defect',
  'unknown_or_clarify',
]);
export type VoiceIntentType = z.infer<typeof voiceIntentTypeSchema>;

export const voiceAmbiguityFlagSchema = z.object({
  field: z.string().min(1).max(80),
  reasonCode: z.enum([
    'missing_required',
    'multiple_candidates',
    'number_correction_detected',
    'low_confidence',
    'unsupported_language',
    'currency_or_unit_ambiguous',
  ]),
  messageEn: z.string().min(1).max(240),
  messageKn: z.string().min(1).max(240),
  candidates: z
    .array(
      z.object({
        id: z.string().min(1).max(120),
        label: z.string().min(1).max(160),
        sublabel: z.string().max(160).optional(),
      }),
    )
    .max(10)
    .default([]),
});
export type VoiceAmbiguityFlag = z.infer<typeof voiceAmbiguityFlagSchema>;

export const voiceParsedIntentSchema = z.object({
  intentType: voiceIntentTypeSchema,
  detectedLocale: z.enum(['kn', 'en', 'mixed', 'unsupported']),
  confidenceBps: z.number().int().min(0).max(10_000),
  normalizedTranscript: z.string().max(2000),
  projectId: z.string().max(120).optional(),
  projectNameHint: z.string().max(160).optional(),
  targetProjectId: z.string().max(120).optional(),
  targetProjectNameHint: z.string().max(160).optional(),
  workerId: z.string().max(120).optional(),
  workerNameHints: z.array(z.string().max(120)).max(20).optional(),
  supplierId: z.string().max(120).optional(),
  supplierName: z.string().max(160).optional(),
  amountPaise: p7NonNegPaise.optional(),
  paidAtPurchasePaise: p7NonNegPaise.optional(),
  applyAdvancePaise: p7NonNegPaise.optional(),
  unitRatePaise: p7NonNegPaise.optional(),
  quantityMilli: p7Milli.optional(),
  unit: z.string().max(40).optional(),
  category: z
    .enum([
      'material',
      'labour',
      'subcontractor',
      'equipment',
      'transport',
      'demolition',
      'permit',
      'other',
    ])
    .optional(),
  paymentMethod: z.enum(['cash', 'upi', 'bank_transfer', 'cheque', 'credit_adjustment']).optional(),
  shiftSlot: z.enum(['morning', 'evening', 'night', 'overnight']).optional(),
  attendanceStatus: z.enum(['present', 'half_day', 'absent']).optional(),
  leaveType: z.enum(['paid', 'unpaid', 'emergency', 'weekly_off', 'holiday']).optional(),
  materialAction: z
    .enum(['receive_po', 'consume_stock', 'check_stock', 'transfer_stock'])
    .optional(),
  materialName: z.string().max(160).optional(),
  scopeRequestType: z.enum(['add_work', 'reduce_work', 'cancel_scope', 'defect_rework']).optional(),
  financialQueryType: z
    .enum(['profit_margin', 'cash_inflow', 'outstanding_payables', 'project_summary'])
    .optional(),
  navigationTarget: z
    .enum(['home', 'projects', 'workers', 'money', 'customers', 'materials', 'voice'])
    .optional(),
  targetDocumentLanguage: z.enum(['en', 'kn']).optional(),
  workDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  endDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  title: z.string().max(200).optional(),
  description: z.string().max(600).optional(),
  taskId: z.string().max(120).optional(),
  taskTitleHint: z.string().max(160).optional(),
  hiddenWorkCategory: z
    .enum([
      'concealed_plumbing',
      'concealed_electrical',
      'reinforcement_steel',
      'waterproofing',
      'other',
    ])
    .optional(),
  quotationItems: z
    .array(
      z.object({
        description: z.string().min(1).max(200),
        unit: z.string().min(1).max(40),
        quantityMilli: p7Milli,
        unitRatePaise: p7NonNegPaise,
      }),
    )
    .max(20)
    .optional(),
});
export type VoiceParsedIntent = z.infer<typeof voiceParsedIntentSchema>;

export const voiceInterpretRequestSchema = z.object({
  locale: voiceLocaleSchema,
  inputMode: voiceInputModeSchema.default('browser_asr'),
  transcriptText: z.string().trim().min(1).max(2000),
  projectId: z.string().trim().min(1).max(120).optional(),
  referenceDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  clientMutationId: z.string().trim().min(8).max(128).optional(),
});
export type VoiceInterpretRequest = z.infer<typeof voiceInterpretRequestSchema>;

export const voiceDraftUpdateSchema = z.object({
  expectedVersion: z.number().int().min(1),
  projectId: z.string().trim().min(1).max(120).optional(),
  parsedIntent: voiceParsedIntentSchema,
});
export type VoiceDraftUpdate = z.infer<typeof voiceDraftUpdateSchema>;

export const voiceDraftConfirmSchema = z.object({
  expectedVersion: z.number().int().min(1),
  confirmedByUser: z.literal(true),
  clientMutationId: z.string().trim().min(8).max(128),
});
export type VoiceDraftConfirm = z.infer<typeof voiceDraftConfirmSchema>;
