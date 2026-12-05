import type { QuotationTaxMode } from '@gahariel/schemas';
import { assertSafePaise, FinancialOverflowError, mulDivHalfUp } from './money.js';

export class DomainRuleError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'DomainRuleError';
    this.code = code;
  }
}

// --- 1. Milestone Progress (Never Fabricated) ---
export interface MilestoneProgressInput {
  status: 'pending' | 'in_progress' | 'completed';
  weightBps: number;
}

export interface ProjectProgressResult {
  hasMilestones: boolean;
  totalCount: number;
  completedCount: number;
  inProgressCount: number;
  progressPercent: number;
}

export function calculateProjectProgress(
  milestones: readonly MilestoneProgressInput[],
): ProjectProgressResult {
  const totalCount = milestones.length;
  if (totalCount === 0) {
    return {
      hasMilestones: false,
      totalCount: 0,
      completedCount: 0,
      inProgressCount: 0,
      progressPercent: 0,
    };
  }

  let completedCount = 0;
  let inProgressCount = 0;
  let totalWeightBps = 0;
  let completedWeightBps = 0;

  for (const ms of milestones) {
    totalWeightBps += ms.weightBps;
    if (ms.status === 'completed') {
      completedCount += 1;
      completedWeightBps += ms.weightBps;
    } else if (ms.status === 'in_progress') {
      inProgressCount += 1;
    }
  }

  const progressPercent =
    totalWeightBps > 0
      ? Math.min(100, mulDivHalfUp(completedWeightBps, 100, totalWeightBps))
      : Math.min(100, mulDivHalfUp(completedCount, 100, totalCount));

  return {
    hasMilestones: true,
    totalCount,
    completedCount,
    inProgressCount,
    progressPercent,
  };
}

// --- 2. Quote Intelligence Exact Paise Calculation ---
export interface QuotationLineInput {
  quantityMilli: number;
  unitRatePaise: number;
  estimatedCostRatePaise: number;
  taxBps: number;
}

export interface CalculatedQuotationLine {
  lineSubtotalPaise: number;
  lineTaxPaise: number;
  lineTotalPaise: number;
  lineEstimatedCostPaise: number;
}

export interface QuotationCalculationInput {
  items: readonly QuotationLineInput[];
  labourChargesPaise: number;
  materialChargesPaise: number;
  subcontractChargesPaise: number;
  discountPaise: number;
  taxMode: QuotationTaxMode;
  taxBps: number;
}

export interface QuotationCalculationResult {
  lines: CalculatedQuotationLine[];
  itemsSubtotalPaise: number;
  additionalChargesPaise: number;
  grossBeforeDiscountPaise: number;
  discountPaise: number;
  subtotalPaise: number;
  taxPaise: number;
  totalPaise: number;
  estimatedInternalCostPaise: number;
}

export function calculateQuotationTotals(
  input: QuotationCalculationInput,
): QuotationCalculationResult {
  if (input.items.length === 0) {
    throw new DomainRuleError('QUOTATION_EMPTY', 'Quotation requires at least one itemized line.');
  }

  let itemsSubtotalPaise = 0;
  let rawItemizedTaxPaise = 0;
  let itemsEstimatedCostPaise = 0;

  const provisionalLines: CalculatedQuotationLine[] = [];

  for (const item of input.items) {
    if (item.quantityMilli < 0 || item.unitRatePaise < 0 || item.estimatedCostRatePaise < 0) {
      throw new FinancialOverflowError('Quotation line quantities and rates must be non-negative.');
    }
    if (item.taxBps < 0 || item.taxBps > 10_000) {
      throw new FinancialOverflowError('Tax basis points must be between 0 and 10000.');
    }

    const lineSubtotalPaise = assertSafePaise(
      mulDivHalfUp(item.quantityMilli, item.unitRatePaise, 1000),
      'line_subtotal_paise',
    );
    const lineEstimatedCostPaise = assertSafePaise(
      mulDivHalfUp(item.quantityMilli, item.estimatedCostRatePaise, 1000),
      'line_estimated_cost_paise',
    );
    const lineTaxPaise =
      input.taxMode === 'exclusive_itemized'
        ? assertSafePaise(mulDivHalfUp(lineSubtotalPaise, item.taxBps, 10_000), 'line_tax_paise')
        : 0;
    const lineTotalPaise = assertSafePaise(lineSubtotalPaise + lineTaxPaise, 'line_total_paise');

    itemsSubtotalPaise = assertSafePaise(itemsSubtotalPaise + lineSubtotalPaise, 'items_subtotal');
    rawItemizedTaxPaise = assertSafePaise(rawItemizedTaxPaise + lineTaxPaise, 'raw_itemized_tax');
    itemsEstimatedCostPaise = assertSafePaise(
      itemsEstimatedCostPaise + lineEstimatedCostPaise,
      'items_internal_cost',
    );

    provisionalLines.push({
      lineSubtotalPaise,
      lineTaxPaise,
      lineTotalPaise,
      lineEstimatedCostPaise,
    });
  }

  const labour = assertSafePaise(input.labourChargesPaise, 'labour_charges_paise');
  const material = assertSafePaise(input.materialChargesPaise, 'material_charges_paise');
  const subcontract = assertSafePaise(input.subcontractChargesPaise, 'subcontract_charges_paise');
  const discount = assertSafePaise(input.discountPaise, 'discount_paise');

  if (labour < 0 || material < 0 || subcontract < 0 || discount < 0) {
    throw new FinancialOverflowError('Charges and discount must be non-negative integers.');
  }

  const additionalChargesPaise = assertSafePaise(
    labour + material + subcontract,
    'additional_charges_paise',
  );
  const grossBeforeDiscountPaise = assertSafePaise(
    itemsSubtotalPaise + additionalChargesPaise,
    'gross_before_discount_paise',
  );

  if (discount > grossBeforeDiscountPaise) {
    throw new DomainRuleError(
      'INVALID_QUOTATION_DISCOUNT',
      'Discount cannot exceed gross quotation value before tax.',
    );
  }

  const subtotalPaise = assertSafePaise(grossBeforeDiscountPaise - discount, 'subtotal_paise');

  let taxPaise = 0;
  if (input.taxMode === 'exclusive_flat') {
    if (input.taxBps < 0 || input.taxBps > 10_000) {
      throw new FinancialOverflowError('Flat tax basis points must be between 0 and 10000.');
    }
    taxPaise = assertSafePaise(mulDivHalfUp(subtotalPaise, input.taxBps, 10_000), 'tax_paise');
  } else if (input.taxMode === 'exclusive_itemized') {
    taxPaise =
      discount === 0 || grossBeforeDiscountPaise === 0
        ? rawItemizedTaxPaise
        : assertSafePaise(
            mulDivHalfUp(rawItemizedTaxPaise, subtotalPaise, grossBeforeDiscountPaise),
            'discounted_itemized_tax_paise',
          );
  }

  const totalPaise = assertSafePaise(subtotalPaise + taxPaise, 'total_paise');
  const estimatedInternalCostPaise = assertSafePaise(
    itemsEstimatedCostPaise + additionalChargesPaise,
    'estimated_internal_cost_paise',
  );

  return {
    lines: provisionalLines,
    itemsSubtotalPaise,
    additionalChargesPaise,
    grossBeforeDiscountPaise,
    discountPaise: discount,
    subtotalPaise,
    taxPaise,
    totalPaise,
    estimatedInternalCostPaise,
  };
}

// --- 3. LabourTrack Attendance & Wage Calculations ---
export type AttendanceStatus = 'present' | 'half_day' | 'absent';
export type ShiftUnitsMilli = 0 | 500 | 1000 | 1500 | 2000;

export function resolveShiftUnitsMilli(
  status: AttendanceStatus,
  explicitShiftUnits?: ShiftUnitsMilli,
): ShiftUnitsMilli {
  if (status === 'absent') {
    if (explicitShiftUnits !== undefined && explicitShiftUnits !== 0) {
      throw new DomainRuleError(
        'INVALID_ABSENT_SHIFT',
        'Absent attendance must record 0 shift units.',
      );
    }
    return 0;
  }
  if (status === 'half_day') {
    if (explicitShiftUnits !== undefined && explicitShiftUnits !== 500) {
      throw new DomainRuleError(
        'INVALID_HALF_DAY_SHIFT',
        'Half-day attendance must record 500 milli-shift units (0.5 day).',
      );
    }
    return 500;
  }
  if (explicitShiftUnits !== undefined) {
    if (explicitShiftUnits < 1000) {
      throw new DomainRuleError(
        'INVALID_PRESENT_SHIFT',
        'Present attendance requires at least 1000 milli-shift units (1.0 day).',
      );
    }
    return explicitShiftUnits;
  }
  return 1000;
}

export function calculateWageAccrualPaise(
  dailyRateSnapshotPaise: number,
  shiftUnitsMilli: number,
): number {
  if (!Number.isSafeInteger(dailyRateSnapshotPaise) || dailyRateSnapshotPaise < 0) {
    throw new FinancialOverflowError('Daily rate snapshot must be a non-negative integer.');
  }
  if (![0, 500, 1000, 1500, 2000].includes(shiftUnitsMilli)) {
    throw new DomainRuleError('INVALID_SHIFT_UNITS', 'Unsupported shift unit multiplier.');
  }
  return assertSafePaise(
    mulDivHalfUp(dailyRateSnapshotPaise, shiftUnitsMilli, 1000),
    'wage_accrued_paise',
  );
}

export interface WageLedgerEntryInput {
  workerId?: string;
  entryType: 'accrual' | 'payout' | 'advance' | 'adjustment' | 'reversal';
  amountPaise: number;
}

export interface WorkerWageSummary {
  wagesEarnedPaise: number;
  advancesPaise: number;
  payoutsPaise: number;
  wagesPaidTotalPaise: number;
  outstandingWagesPaise: number;
  advanceCreditBalancePaise: number;
}

export function summarizeWorkerWages(entries: readonly WageLedgerEntryInput[]): WorkerWageSummary {
  const byWorker = new Map<string, { earned: number; advances: number; payouts: number }>();

  for (const entry of entries) {
    assertSafePaise(entry.amountPaise, 'wage_entry_amount_paise');
    const key = entry.workerId ?? '__single__';
    let acc = byWorker.get(key);
    if (!acc) {
      acc = { earned: 0, advances: 0, payouts: 0 };
      byWorker.set(key, acc);
    }
    if (entry.entryType === 'accrual' || entry.entryType === 'adjustment') {
      acc.earned = assertSafePaise(acc.earned + entry.amountPaise, 'wages_earned');
    } else if (entry.entryType === 'advance') {
      acc.advances = assertSafePaise(acc.advances + entry.amountPaise, 'wages_advances');
    } else if (entry.entryType === 'payout' || entry.entryType === 'reversal') {
      acc.payouts = assertSafePaise(acc.payouts + entry.amountPaise, 'wages_payouts');
    }
  }

  let wagesEarnedPaise = 0;
  let advancesPaise = 0;
  let payoutsPaise = 0;
  let wagesPaidTotalPaise = 0;
  let outstandingWagesPaise = 0;
  let advanceCreditBalancePaise = 0;

  for (const acc of byWorker.values()) {
    const paidWorker = assertSafePaise(acc.advances + acc.payouts, 'wages_paid_worker');
    if (acc.earned < 0 || paidWorker < 0 || acc.advances < 0) {
      throw new DomainRuleError(
        'NEGATIVE_WORKER_WAGES',
        'Authoritative worker wage or cash-paid balance cannot be negative.',
      );
    }
    wagesEarnedPaise = assertSafePaise(wagesEarnedPaise + acc.earned, 'wages_earned');
    advancesPaise = assertSafePaise(advancesPaise + acc.advances, 'wages_advances');
    payoutsPaise = assertSafePaise(payoutsPaise + acc.payouts, 'wages_payouts');
    wagesPaidTotalPaise = assertSafePaise(wagesPaidTotalPaise + paidWorker, 'wages_paid_total');
    outstandingWagesPaise = assertSafePaise(
      outstandingWagesPaise + Math.max(0, acc.earned - paidWorker),
      'wages_outstanding',
    );
    advanceCreditBalancePaise = assertSafePaise(
      advanceCreditBalancePaise + Math.max(0, paidWorker - acc.earned),
      'wages_advance_credit',
    );
  }

  return {
    wagesEarnedPaise,
    advancesPaise,
    payoutsPaise,
    wagesPaidTotalPaise,
    outstandingWagesPaise,
    advanceCreditBalancePaise,
  };
}

// --- 4. PayTrack Customer Payment Summary & Excess/Unallocated Tracking ---
export interface PaymentRecordInput {
  direction: 'customer_payment' | 'customer_refund' | 'scopelock_credit';
  status: 'pending' | 'confirmed' | 'reversed';
  amountPaise: number;
  invoiceId: string | null;
}

export interface ProjectPaymentSummary {
  agreedContractValuePaise: number;
  confirmedPaymentsPaise: number;
  pendingPaymentsPaise: number;
  reversedPaymentsPaise: number;
  refundsPaise: number;
  paymentsReceivedPaise: number;
  allocatedToInvoicesPaise: number;
  unallocatedPaymentsPaise: number;
  outstandingCustomerBalancePaise: number;
  customerOverpaymentCreditPaise: number;
}

export function summarizeProjectPayments(
  agreedContractValuePaise: number,
  payments: readonly PaymentRecordInput[],
): ProjectPaymentSummary {
  const agreed = assertSafePaise(Math.max(0, agreedContractValuePaise), 'agreed_contract_paise');
  let confirmedPaymentsPaise = 0;
  let pendingPaymentsPaise = 0;
  let reversedPaymentsPaise = 0;
  let refundsPaise = 0;
  let allocatedToInvoicesPaise = 0;

  for (const p of payments) {
    assertSafePaise(p.amountPaise, 'payment_amount_paise');
    if (p.amountPaise <= 0) {
      throw new DomainRuleError(
        'INVALID_PAYMENT_AMOUNT',
        'Payment amount must be greater than zero.',
      );
    }

    if (p.status === 'reversed') {
      if (p.direction === 'customer_payment') {
        reversedPaymentsPaise = assertSafePaise(reversedPaymentsPaise + p.amountPaise, 'reversed');
      }
      continue;
    }

    if (p.status === 'pending') {
      if (p.direction === 'customer_payment') {
        pendingPaymentsPaise = assertSafePaise(pendingPaymentsPaise + p.amountPaise, 'pending');
      }
      continue;
    }

    // Confirmed entries only
    if (p.direction === 'customer_payment') {
      confirmedPaymentsPaise = assertSafePaise(confirmedPaymentsPaise + p.amountPaise, 'confirmed');
      if (p.invoiceId) {
        allocatedToInvoicesPaise = assertSafePaise(
          allocatedToInvoicesPaise + p.amountPaise,
          'allocated_to_invoices',
        );
      }
    } else if (p.direction === 'customer_refund') {
      refundsPaise = assertSafePaise(refundsPaise + p.amountPaise, 'refunds');
    }
  }

  const paymentsReceivedPaise = assertSafePaise(
    confirmedPaymentsPaise - refundsPaise,
    'payments_received_paise',
  );
  const netReceivedNonNeg = Math.max(0, paymentsReceivedPaise);
  const unallocatedPaymentsPaise = Math.max(0, netReceivedNonNeg - allocatedToInvoicesPaise);

  return {
    agreedContractValuePaise: agreed,
    confirmedPaymentsPaise,
    pendingPaymentsPaise,
    reversedPaymentsPaise,
    refundsPaise,
    paymentsReceivedPaise,
    allocatedToInvoicesPaise,
    unallocatedPaymentsPaise,
    outstandingCustomerBalancePaise: Math.max(0, agreed - paymentsReceivedPaise),
    customerOverpaymentCreditPaise: Math.max(0, paymentsReceivedPaise - agreed),
  };
}

// --- 5. Authoritative Phase 3 Contractor Financial Summary (Strictly Separated Concepts) ---
export interface ExpenseLedgerInput {
  totalPaise: number;
  paymentState: 'paid' | 'unpaid_liability';
  approvalStatus: 'draft' | 'confirmed' | 'reversed';
}

export interface ContractorFinancialSummary {
  quotedAmountPaise: number;
  agreedContractValuePaise: number;
  paymentsReceivedPaise: number;
  pendingPaymentsPaise: number;
  outstandingCustomerBalancePaise: number;
  customerOverpaymentCreditPaise: number;
  unallocatedPaymentsPaise: number;
  expensesIncurredPaise: number;
  expensesPaidPaise: number;
  expensesUnpaidPaise: number;
  wagesEarnedPaise: number;
  wagesPaidPaise: number;
  outstandingWagesPaise: number;
  workerAdvanceCreditPaise: number;
  cashInflowPaise: number;
  cashOutflowPaise: number;
  netOperatingCashMovementPaise: number;
}

export function summarizeContractorFinances(params: {
  quotedAmountPaise: number;
  agreedContractValuePaise: number;
  payments: readonly PaymentRecordInput[];
  expenses: readonly ExpenseLedgerInput[];
  wageEntries: readonly WageLedgerEntryInput[];
}): ContractorFinancialSummary {
  const quoted = assertSafePaise(Math.max(0, params.quotedAmountPaise), 'quoted_amount_paise');
  const paymentSummary = summarizeProjectPayments(params.agreedContractValuePaise, params.payments);
  const wageSummary = summarizeWorkerWages(params.wageEntries);

  let expensesIncurredPaise = 0;
  let expensesPaidPaise = 0;
  let expensesUnpaidPaise = 0;

  for (const exp of params.expenses) {
    assertSafePaise(exp.totalPaise, 'expense_total_paise');
    if (exp.approvalStatus !== 'confirmed') {
      continue;
    }
    expensesIncurredPaise = assertSafePaise(
      expensesIncurredPaise + exp.totalPaise,
      'expenses_incurred_paise',
    );
    if (exp.paymentState === 'paid') {
      expensesPaidPaise = assertSafePaise(
        expensesPaidPaise + exp.totalPaise,
        'expenses_paid_paise',
      );
    } else {
      expensesUnpaidPaise = assertSafePaise(
        expensesUnpaidPaise + exp.totalPaise,
        'expenses_unpaid_paise',
      );
    }
  }

  const cashInflowPaise = paymentSummary.paymentsReceivedPaise;
  // Strictly separate expenses from LabourTrack wage payouts (zero double counting)
  const cashOutflowPaise = assertSafePaise(
    expensesPaidPaise + wageSummary.wagesPaidTotalPaise,
    'cash_outflow_paise',
  );
  const netOperatingCashMovementPaise = assertSafePaise(
    cashInflowPaise - cashOutflowPaise,
    'net_operating_cash_movement_paise',
  );

  return {
    quotedAmountPaise: quoted,
    agreedContractValuePaise: paymentSummary.agreedContractValuePaise,
    paymentsReceivedPaise: paymentSummary.paymentsReceivedPaise,
    pendingPaymentsPaise: paymentSummary.pendingPaymentsPaise,
    outstandingCustomerBalancePaise: paymentSummary.outstandingCustomerBalancePaise,
    customerOverpaymentCreditPaise: paymentSummary.customerOverpaymentCreditPaise,
    unallocatedPaymentsPaise: paymentSummary.unallocatedPaymentsPaise,
    expensesIncurredPaise,
    expensesPaidPaise,
    expensesUnpaidPaise,
    wagesEarnedPaise: wageSummary.wagesEarnedPaise,
    wagesPaidPaise: wageSummary.wagesPaidTotalPaise,
    outstandingWagesPaise: wageSummary.outstandingWagesPaise,
    workerAdvanceCreditPaise: wageSummary.advanceCreditBalancePaise,
    cashInflowPaise,
    cashOutflowPaise,
    netOperatingCashMovementPaise,
  };
}
