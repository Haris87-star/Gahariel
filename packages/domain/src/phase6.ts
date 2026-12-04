import { assertSafePaise, mulDivHalfUp } from './money.js';
import { DomainRuleError } from './phase3.js';

export interface ShiftWindowResult {
  durationMinutes: number;
  isCrossMidnight: boolean;
  startLocalDateIst: string;
  endLocalDateIst: string;
  bufferedStartUtc: string;
  bufferedEndUtc: string;
}

function toIstDateString(utcMs: number): string {
  const istMs = utcMs + 330 * 60_000;
  return new Date(istMs).toISOString().slice(0, 10);
}

/**
 * Computes deterministic integer-minute duration, IST cross-midnight flag, and buffered half-open
 * conflict interval [startAtUtc, endAtUtc + restBufferMinutes + travelBufferMinutes) for scheduling.
 */
export function computeShiftWindow(params: {
  startAtUtc: string;
  endAtUtc: string;
  restBufferMinutes?: number;
  travelBufferMinutes?: number;
}): ShiftWindowResult {
  const startMs = Date.parse(params.startAtUtc);
  const endMs = Date.parse(params.endAtUtc);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    throw new DomainRuleError(
      'INVALID_SHIFT_WINDOW',
      'Shift end time must be strictly after start time.',
    );
  }
  const diffMs = endMs - startMs;
  const durationMinutes = Math.round(diffMs / 60_000);
  if (durationMinutes <= 0 || durationMinutes > 24 * 60) {
    throw new DomainRuleError(
      'INVALID_SHIFT_DURATION',
      'Shift duration must be between 1 minute and 24 hours.',
    );
  }
  const restMin = params.restBufferMinutes ?? 0;
  const travelMin = params.travelBufferMinutes ?? 0;
  if (restMin < 0 || travelMin < 0 || !Number.isInteger(restMin) || !Number.isInteger(travelMin)) {
    throw new DomainRuleError(
      'INVALID_SHIFT_BUFFER',
      'Rest and travel buffers must be non-negative integers.',
    );
  }

  const startLocalDateIst = toIstDateString(startMs);
  const endLocalDateIst = toIstDateString(endMs - 1);
  const bufferedEndMs = endMs + (restMin + travelMin) * 60_000;

  return {
    durationMinutes,
    isCrossMidnight: startLocalDateIst !== endLocalDateIst,
    startLocalDateIst,
    endLocalDateIst,
    bufferedStartUtc: new Date(startMs).toISOString(),
    bufferedEndUtc: new Date(bufferedEndMs).toISOString(),
  };
}

/**
 * Checks whether two buffered half-open intervals [start, bufferedEnd) conflict.
 * Adjacent intervals where startB === bufferedEndA do NOT conflict.
 */
export function doBufferedIntervalsConflict(
  a: { bufferedStartUtc: string; bufferedEndUtc: string },
  b: { bufferedStartUtc: string; bufferedEndUtc: string },
): boolean {
  const aStart = Date.parse(a.bufferedStartUtc);
  const aBufEnd = Date.parse(a.bufferedEndUtc);
  const bStart = Date.parse(b.bufferedStartUtc);
  const bBufEnd = Date.parse(b.bufferedEndUtc);
  return aStart < bBufEnd && bStart < aBufEnd;
}

export interface WeeklySettlementCalcInput {
  openingOutstandingPaise: number;
  openingAdvancePaise: number;
  periodEarnedPaise: number;
  periodPaidPaise: number;
  proposedPayoutPaise: number;
}

export interface WeeklySettlementCalcResult {
  openingOutstandingPaise: number;
  openingAdvancePaise: number;
  periodEarnedPaise: number;
  periodPaidPaise: number;
  proposedPayoutPaise: number;
  closingOutstandingPaise: number;
  closingAdvancePaise: number;
}

/**
 * Reconciles per-worker weekly/Saturday wage settlement balances without netting across workers
 * or converting excess advances into fake incurred expenses.
 */
export function calculateWeeklySettlementSnapshot(
  input: WeeklySettlementCalcInput,
): WeeklySettlementCalcResult {
  const openOut = assertSafePaise(input.openingOutstandingPaise, 'opening_outstanding_paise');
  const openAdv = assertSafePaise(input.openingAdvancePaise, 'opening_advance_paise');
  const earned = assertSafePaise(input.periodEarnedPaise, 'period_earned_paise');
  const paid = assertSafePaise(input.periodPaidPaise, 'period_paid_paise');
  const payout = assertSafePaise(input.proposedPayoutPaise, 'proposed_payout_paise');
  if (openOut < 0 || openAdv < 0 || earned < 0 || paid < 0 || payout < 0) {
    throw new DomainRuleError(
      'NEGATIVE_SETTLEMENT_INPUT',
      'Settlement inputs must be non-negative integers.',
    );
  }
  const netPosition = assertSafePaise(
    openOut - openAdv + earned - paid - payout,
    'net_settlement_position_paise',
  );
  return {
    openingOutstandingPaise: openOut,
    openingAdvancePaise: openAdv,
    periodEarnedPaise: earned,
    periodPaidPaise: paid,
    proposedPayoutPaise: payout,
    closingOutstandingPaise: Math.max(0, netPosition),
    closingAdvancePaise: Math.max(0, -netPosition),
  };
}

/**
 * Computes exact ledger delta for an attendance correction using the historical daily rate snapshot.
 */
export function calculateAttendanceCorrectionDelta(params: {
  dailyRateSnapshotPaise: number;
  originalShiftUnitsMilli: number;
  requestedShiftUnitsMilli: number;
}): { oldWagePaise: number; newWagePaise: number; deltaPaise: number } {
  if (
    params.dailyRateSnapshotPaise < 0 ||
    params.originalShiftUnitsMilli < 0 ||
    params.requestedShiftUnitsMilli < 0
  ) {
    throw new DomainRuleError(
      'NEGATIVE_ATTENDANCE_VALUE',
      'Attendance values must be non-negative.',
    );
  }
  const oldWagePaise = mulDivHalfUp(
    params.dailyRateSnapshotPaise,
    params.originalShiftUnitsMilli,
    1000,
  );
  const newWagePaise = mulDivHalfUp(
    params.dailyRateSnapshotPaise,
    params.requestedShiftUnitsMilli,
    1000,
  );
  return {
    oldWagePaise,
    newWagePaise,
    deltaPaise: assertSafePaise(newWagePaise - oldWagePaise, 'attendance_delta_paise'),
  };
}

/**
 * Computes updated material stock after a validated receipt/issue/return/wastage movement,
 * forbidding negative balances.
 */
export function applyMaterialMovementDelta(params: {
  currentStockMilli: number;
  movementType: 'receipt' | 'issue' | 'return' | 'wastage_adjustment';
  quantityMilli: number;
}): number {
  if (params.quantityMilli <= 0 || !Number.isInteger(params.quantityMilli)) {
    throw new DomainRuleError(
      'INVALID_MATERIAL_QTY',
      'Movement quantity must be a positive integer.',
    );
  }
  const isInbound = params.movementType === 'receipt' || params.movementType === 'return';
  const next = isInbound
    ? params.currentStockMilli + params.quantityMilli
    : params.currentStockMilli - params.quantityMilli;
  if (next < 0) {
    throw new DomainRuleError(
      'NEGATIVE_MATERIAL_STOCK',
      'Insufficient site material stock for this operation.',
    );
  }
  return next;
}

/**
 * Validates PO partial delivery acceptance against ordered minus already delivered quantities.
 */
export function validatePoDeliveryItem(params: {
  orderedQtyMilli: number;
  alreadyDeliveredQtyMilli: number;
  acceptedQtyMilli: number;
  unitRatePaise: number;
  taxBps: number;
}): {
  nextDeliveredQtyMilli: number;
  remainingQtyMilli: number;
  acceptedLineTotalPaise: number;
} {
  if (
    params.acceptedQtyMilli < 0 ||
    params.orderedQtyMilli <= 0 ||
    params.alreadyDeliveredQtyMilli < 0
  ) {
    throw new DomainRuleError(
      'INVALID_DELIVERY_QTY',
      'Delivery quantities must be valid non-negative integers.',
    );
  }
  const remainingBefore = params.orderedQtyMilli - params.alreadyDeliveredQtyMilli;
  if (params.acceptedQtyMilli > remainingBefore) {
    throw new DomainRuleError(
      'DELIVERY_EXCEEDS_ORDERED',
      'Accepted delivery quantity exceeds remaining ordered PO quantity.',
    );
  }
  const nextDeliveredQtyMilli = params.alreadyDeliveredQtyMilli + params.acceptedQtyMilli;
  const remainingQtyMilli = params.orderedQtyMilli - nextDeliveredQtyMilli;
  const subtotal = mulDivHalfUp(params.acceptedQtyMilli, params.unitRatePaise, 1000);
  const tax = mulDivHalfUp(subtotal, params.taxBps, 10_000);
  return {
    nextDeliveredQtyMilli,
    remainingQtyMilli,
    acceptedLineTotalPaise: assertSafePaise(subtotal + tax, 'accepted_delivery_total_paise'),
  };
}
