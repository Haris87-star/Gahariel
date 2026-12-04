import { z } from 'zod';

const MAX_ABS_PAISE = 1_000_000_000_000;
const MAX_MILLI_UNITS = 1_000_000_000;

const isoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format.');

const isoTimestampSchema = z.string().trim().min(20).max(40);
const nonNegPaise = z.number().int().min(0).max(MAX_ABS_PAISE);
const posMilli = z.number().int().min(1).max(MAX_MILLI_UNITS);
const nonNegMilli = z.number().int().min(0).max(MAX_MILLI_UNITS);
const idempotencyField = z.string().trim().min(8).max(80);

// --- 1. Canonical Worker Profile & Linking Extensions ---
export const engagementTypeSchema = z.enum([
  'daily_wage',
  'measured_piecework',
  'trade_specialist',
  'subcontractor',
]);

export const workerProfilePhase6PatchSchema = z.object({
  expectedVersion: z.number().int().min(1),
  engagementType: engagementTypeSchema.optional(),
  isHeadWorker: z.boolean().optional(),
  paymentArrangementNote: z.string().trim().max(300).nullable().optional(),
  overtimeRateBps: z.number().int().min(0).max(50_000).optional(),
  nightAllowancePaise: nonNegPaise.optional(),
  hourlyRatePaise: nonNegPaise.nullable().optional(),
});

export const workerLinkAccountSchema = z.object({
  linkedUserId: z.string().trim().min(4).max(80),
  expectedVersion: z.number().int().min(1),
  provenanceNote: z.string().trim().max(240).optional(),
});

// --- 2. Worker Availability & Shift Scheduling ---
export const shiftTypeSchema = z.enum(['morning', 'evening', 'night', 'overnight']);

export const workerAvailabilityCreateSchema = z.object({
  workerId: z.string().trim().min(4).max(80),
  entryKind: z.enum(['weekly_window', 'date_unavailability']),
  weekday: z.number().int().min(0).max(6).nullable().optional(),
  startTimeLocal: z
    .string()
    .trim()
    .regex(/^\d{2}:\d{2}$/)
    .nullable()
    .optional(),
  endTimeLocal: z
    .string()
    .trim()
    .regex(/^\d{2}:\d{2}$/)
    .nullable()
    .optional(),
  startAtUtc: isoTimestampSchema.nullable().optional(),
  endAtUtc: isoTimestampSchema.nullable().optional(),
  status: z.enum(['available', 'unavailable']).default('available'),
  reason: z.string().trim().max(300).nullable().optional(),
});

export const shiftAssignmentCreateSchema = z.object({
  projectId: z.string().trim().min(4).max(80),
  workerId: z.string().trim().min(4).max(80),
  shiftType: shiftTypeSchema,
  scheduledDate: isoDateSchema,
  startAtUtc: isoTimestampSchema,
  endAtUtc: isoTimestampSchema,
  restBufferMinutes: z.number().int().min(0).max(1440).default(0),
  travelBufferMinutes: z.number().int().min(0).max(1440).default(0),
  workDescription: z.string().trim().max(400).optional(),
  repeatDaysCount: z.number().int().min(1).max(14).default(1),
  clientMutationId: idempotencyField.optional(),
});

export const shiftTransferSchema = z.object({
  expectedVersion: z.number().int().min(1),
  targetProjectId: z.string().trim().min(4).max(80),
  startAtUtc: isoTimestampSchema.optional(),
  endAtUtc: isoTimestampSchema.optional(),
  restBufferMinutes: z.number().int().min(0).max(1440).optional(),
  travelBufferMinutes: z.number().int().min(0).max(1440).optional(),
  transferReason: z.string().trim().min(3).max(300),
  clientMutationId: idempotencyField,
});

export const shiftReplaceSchema = z.object({
  expectedVersion: z.number().int().min(1),
  replacementWorkerId: z.string().trim().min(4).max(80),
  reason: z.string().trim().min(3).max(300),
  clientMutationId: idempotencyField,
});

export const shiftAckSchema = z.object({
  expectedVersion: z.number().int().min(1),
  decision: z.enum(['acknowledged', 'declined']),
});

// --- 3. Leave Management & Holidays ---
export const leaveRequestCreateSchema = z.object({
  workerId: z.string().trim().min(4).max(80),
  projectId: z.string().trim().min(4).max(80).nullable().optional(),
  leaveKind: z.enum(['full_day', 'half_day', 'emergency_absence']),
  payMode: z.enum(['unpaid', 'paid_configured']).default('unpaid'),
  startDate: isoDateSchema,
  endDate: isoDateSchema,
  startAtUtc: isoTimestampSchema,
  endAtUtc: isoTimestampSchema,
  reason: z.string().trim().max(400).optional(),
  clientMutationId: idempotencyField.optional(),
});

export const leaveDecisionSchema = z.object({
  expectedVersion: z.number().int().min(1),
  decision: z.enum(['approved', 'rejected', 'cancelled']),
  payMode: z.enum(['unpaid', 'paid_configured']).optional(),
  decisionNote: z.string().trim().max(300).optional(),
});

export const siteHolidayCreateSchema = z.object({
  projectId: z.string().trim().min(4).max(80).nullable().optional(),
  holidayKind: z.enum(['weekly_rest', 'declared_holiday', 'site_closure']),
  weekday: z.number().int().min(0).max(6).nullable().optional(),
  holidayDate: isoDateSchema.nullable().optional(),
  title: z.string().trim().min(2).max(140),
  titleKn: z.string().trim().max(140).nullable().optional(),
  isPaidConfigured: z.boolean().default(false),
});

// --- 4. Multi-Shift Attendance, Correction Requests & Saturday Weekly Settlements ---
export const multiShiftAttendanceCreateSchema = z.object({
  workerId: z.string().trim().min(4).max(80),
  workDate: isoDateSchema,
  shiftAssignmentId: z.string().trim().min(4).max(80).nullable().optional(),
  shiftSlot: z
    .enum(['morning', 'evening', 'night', 'overnight', 'unscheduled'])
    .default('unscheduled'),
  attendanceStatus: z.enum(['present', 'half_day', 'absent']),
  shiftUnitsMilli: z.union([
    z.literal(0),
    z.literal(500),
    z.literal(1000),
    z.literal(1500),
    z.literal(2000),
  ]),
  overtimePaise: nonNegPaise.default(0),
  nightAllowancePaise: nonNegPaise.default(0),
  overrideArrangement: z.boolean().default(false),
  overrideAllowance: z.boolean().default(false),
  overrideReason: z.string().trim().min(3).max(300).optional(),
  notes: z.string().trim().max(400).optional(),
  source: z.enum(['manual', 'voice_confirmed', 'offline_sync']).default('manual'),
  clientMutationId: idempotencyField,
});

export const attendanceCorrectionRequestCreateSchema = z.object({
  attendanceId: z.string().trim().min(4).max(80),
  requestedStatus: z.enum(['present', 'half_day', 'absent']),
  requestedShiftUnitsMilli: z.union([
    z.literal(0),
    z.literal(500),
    z.literal(1000),
    z.literal(1500),
    z.literal(2000),
  ]),
  reason: z.string().trim().min(3).max(400),
  clientMutationId: idempotencyField.optional(),
});

export const attendanceCorrectionDecisionSchema = z.object({
  expectedVersion: z.number().int().min(1),
  decision: z.enum(['approved', 'rejected']),
  decisionNote: z.string().trim().max(300).optional(),
});

export const weeklySettlementCreateSchema = z.object({
  projectId: z.string().trim().min(4).max(80).nullable().optional(),
  periodStartDate: isoDateSchema,
  periodEndDate: isoDateSchema,
  settlementDate: isoDateSchema,
  items: z
    .array(
      z.object({
        workerId: z.string().trim().min(4).max(80),
        payoutPaise: nonNegPaise,
        allowExcessAdvance: z.boolean().default(false),
        excessAdvanceReason: z.string().trim().min(3).max(300).optional(),
        paymentMethod: z.enum(['cash', 'upi', 'bank_transfer', 'cheque']).nullable().optional(),
        referenceNo: z.string().trim().max(120).optional(),
        notes: z.string().trim().max(300).optional(),
      }),
    )
    .min(1)
    .max(100),
  clientMutationId: idempotencyField,
});

// --- 5. MaterialPulse Schemas ---
export const materialCreateSchema = z.object({
  projectId: z.string().trim().min(4).max(80),
  name: z.string().trim().min(2).max(140),
  nameKn: z.string().trim().max(140).nullable().optional(),
  category: z.string().trim().min(2).max(60).default('other'),
  unit: z.string().trim().min(1).max(32),
  estimatedQtyMilli: nonNegMilli.default(0),
  openingStockMilli: nonNegMilli.default(0),
  standardUnitCostPaise: nonNegPaise.default(0),
  lowStockThresholdMilli: nonNegMilli.default(0),
  clientMutationId: idempotencyField.optional(),
});

export const materialMovementCreateSchema = z.object({
  projectId: z.string().trim().min(4).max(80),
  materialId: z.string().trim().min(4).max(80),
  movementType: z.enum(['receipt', 'issue', 'return', 'wastage_adjustment']),
  quantityMilli: posMilli,
  unitCostPaise: nonNegPaise.default(0),
  notes: z.string().trim().max(400).optional(),
  clientMutationId: idempotencyField,
});

export const materialRequestCreateSchema = z.object({
  projectId: z.string().trim().min(4).max(80),
  materialId: z.string().trim().min(4).max(80).nullable().optional(),
  materialName: z.string().trim().min(2).max(140),
  unit: z.string().trim().min(1).max(32),
  requestedQtyMilli: posMilli,
  requiredByDate: isoDateSchema.nullable().optional(),
  taskId: z.string().trim().min(4).max(80).nullable().optional(),
  urgency: z.enum(['normal', 'urgent']).default('normal'),
  reason: z.string().trim().max(400).optional(),
  clientMutationId: idempotencyField.optional(),
});

export const materialRequestDecisionSchema = z.object({
  expectedVersion: z.number().int().min(1),
  decision: z.enum(['approved', 'rejected', 'cancelled']),
  rejectionReason: z.string().trim().max(300).optional(),
});

export const purchaseOrderCreateSchema = z.object({
  projectId: z.string().trim().min(4).max(80),
  supplierUserId: z.string().trim().min(4).max(80).nullable().optional(),
  supplierName: z.string().trim().min(2).max(140).optional(),
  supplierPhone: z.string().trim().max(24).optional(),
  expectedDeliveryDate: isoDateSchema.nullable().optional(),
  termsText: z.string().trim().max(1000).optional(),
  materialRequestId: z.string().trim().min(4).max(80).nullable().optional(),
  issueImmediately: z.boolean().default(true),
  items: z
    .array(
      z.object({
        materialId: z.string().trim().min(4).max(80).nullable().optional(),
        description: z.string().trim().min(2).max(200),
        unit: z.string().trim().min(1).max(32),
        orderedQtyMilli: posMilli,
        unitRatePaise: nonNegPaise,
        taxBps: z.number().int().min(0).max(10_000).default(0),
      }),
    )
    .min(1)
    .max(50),
  clientMutationId: idempotencyField,
});

export const materialDeliveryCreateSchema = z.object({
  deliveryDate: isoDateSchema,
  supplierDeliveryId: z.string().trim().min(4).max(80).optional(),
  supplierChallanRef: z.string().trim().max(120).optional(),
  supplierInvoiceRef: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(400).optional(),
  items: z
    .array(
      z.object({
        poItemId: z.string().trim().min(4).max(80),
        acceptedQtyMilli: nonNegMilli,
        rejectedQtyMilli: nonNegMilli.default(0),
      }),
    )
    .min(1)
    .max(50),
  clientMutationId: idempotencyField,
});

export const materialTransferCreateSchema = z.object({
  fromProjectId: z.string().trim().min(4).max(80),
  toProjectId: z.string().trim().min(4).max(80),
  fromMaterialId: z.string().trim().min(4).max(80),
  quantityMilli: posMilli,
  notes: z.string().trim().max(400).optional(),
  clientMutationId: idempotencyField,
});
