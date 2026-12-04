import { assertSafePaise } from './money.js';
import { DomainRuleError } from './phase3.js';

export interface SupplierPurchaseInput {
  id: string;
  supplierId: string;
  projectId: string;
  purchaseDate: string;
  totalAmountPaise: number;
  paidAtPurchasePaise: number;
  advanceAppliedPaise: number;
  creditNotePaise: number;
  status: 'open' | 'partially_paid' | 'settled' | 'cancelled';
}

export interface SupplierPaymentInput {
  id: string;
  supplierId: string;
  amountPaise: number;
  paymentKind: 'purchase_settlement' | 'advance' | 'refund_reversal';
  status: 'confirmed' | 'reversed';
}

export interface SupplierAllocationInput {
  purchaseId: string;
  allocatedPaise: number;
  allocationType: 'cash_payment' | 'advance_application' | 'credit_note';
}

export interface SupplierLedgerSummary {
  supplierId: string;
  totalPurchasesPaise: number;
  creditNotesPaise: number;
  incurredMaterialCostPaise: number;
  totalCashPaidPaise: number;
  outstandingPayablePaise: number;
  unadjustedAdvancePaise: number;
}

export interface PurchaseOutstandingItem {
  purchaseId: string;
  purchaseDate: string;
  remainingPayablePaise: number;
}

/**
 * Computes exact integer-paise supplier ledger balances without cross-supplier netting
 * or clamping excess advances to zero.
 */
export function summarizeSupplierLedger(
  supplierId: string,
  purchases: readonly SupplierPurchaseInput[],
  payments: readonly SupplierPaymentInput[],
  allocations: readonly SupplierAllocationInput[],
): SupplierLedgerSummary {
  const cashAllocByPurchase = new Map<string, number>();
  let totalAdvanceAppliedFromAlloc = 0;

  for (const alloc of allocations) {
    if (alloc.allocatedPaise < 0) {
      throw new DomainRuleError('NEGATIVE_ALLOCATION', 'Allocation cannot be negative.');
    }
    if (alloc.allocationType === 'cash_payment') {
      cashAllocByPurchase.set(
        alloc.purchaseId,
        (cashAllocByPurchase.get(alloc.purchaseId) ?? 0) + alloc.allocatedPaise,
      );
    } else if (alloc.allocationType === 'advance_application') {
      totalAdvanceAppliedFromAlloc += alloc.allocatedPaise;
    }
  }

  let totalPurchasesPaise = 0;
  let creditNotesPaise = 0;
  let incurredMaterialCostPaise = 0;
  let paidAtPurchaseTotalPaise = 0;
  let advanceAppliedOnPurchaseTotalPaise = 0;
  let outstandingPayablePaise = 0;

  for (const p of purchases) {
    if (p.supplierId !== supplierId || p.status === 'cancelled') continue;
    assertSafePaise(p.totalAmountPaise, 'purchase.totalAmountPaise');
    const netPurchase = Math.max(0, p.totalAmountPaise - p.creditNotePaise);
    const allocCash = cashAllocByPurchase.get(p.id) ?? 0;
    const totalSettled = p.paidAtPurchasePaise + p.advanceAppliedPaise + allocCash;
    const rem = Math.max(0, netPurchase - totalSettled);

    totalPurchasesPaise += p.totalAmountPaise;
    creditNotesPaise += p.creditNotePaise;
    incurredMaterialCostPaise += netPurchase;
    paidAtPurchaseTotalPaise += p.paidAtPurchasePaise;
    advanceAppliedOnPurchaseTotalPaise += p.advanceAppliedPaise;
    outstandingPayablePaise += rem;
  }

  let subsequentCashPaidPaise = 0;
  let advanceCashPaise = 0;
  let totalAllocatedCashFromPayments = 0;

  for (const pay of payments) {
    if (pay.supplierId !== supplierId || pay.status === 'reversed') continue;
    if (pay.paymentKind === 'purchase_settlement') {
      subsequentCashPaidPaise += pay.amountPaise;
    } else if (pay.paymentKind === 'advance') {
      advanceCashPaise += pay.amountPaise;
    } else if (pay.paymentKind === 'refund_reversal') {
      subsequentCashPaidPaise -= pay.amountPaise;
    }
  }

  for (const val of cashAllocByPurchase.values()) {
    totalAllocatedCashFromPayments += val;
  }

  const totalCashPaidPaise = paidAtPurchaseTotalPaise + subsequentCashPaidPaise + advanceCashPaise;
  const unallocatedSettlementCash = Math.max(
    0,
    subsequentCashPaidPaise - totalAllocatedCashFromPayments,
  );
  const advanceAppliedTotal = Math.max(
    advanceAppliedOnPurchaseTotalPaise,
    totalAdvanceAppliedFromAlloc,
  );
  const unadjustedAdvancePaise =
    Math.max(0, advanceCashPaise - advanceAppliedTotal) + unallocatedSettlementCash;

  return {
    supplierId,
    totalPurchasesPaise: assertSafePaise(totalPurchasesPaise, 'totalPurchasesPaise'),
    creditNotesPaise: assertSafePaise(creditNotesPaise, 'creditNotesPaise'),
    incurredMaterialCostPaise: assertSafePaise(
      incurredMaterialCostPaise,
      'incurredMaterialCostPaise',
    ),
    totalCashPaidPaise: assertSafePaise(totalCashPaidPaise, 'totalCashPaidPaise'),
    outstandingPayablePaise: assertSafePaise(outstandingPayablePaise, 'outstandingPayablePaise'),
    unadjustedAdvancePaise: assertSafePaise(unadjustedAdvancePaise, 'unadjustedAdvancePaise'),
  };
}

/**
 * Deterministic FIFO allocator (oldest outstanding purchase first).
 */
export function allocateOldestOutstandingFirst(
  openPurchases: readonly PurchaseOutstandingItem[],
  amountPaise: number,
): {
  allocations: Array<{ purchaseId: string; allocatedPaise: number }>;
  unallocatedExcessPaise: number;
} {
  if (amountPaise <= 0) {
    throw new DomainRuleError('INVALID_AMOUNT', 'Payment amount must be positive.');
  }
  const sorted = [...openPurchases].sort((a, b) => a.purchaseDate.localeCompare(b.purchaseDate));
  let remaining = amountPaise;
  const allocations: Array<{ purchaseId: string; allocatedPaise: number }> = [];

  for (const item of sorted) {
    if (remaining <= 0) break;
    if (item.remainingPayablePaise <= 0) continue;
    const take = Math.min(remaining, item.remainingPayablePaise);
    allocations.push({ purchaseId: item.purchaseId, allocatedPaise: take });
    remaining -= take;
  }

  return { allocations, unallocatedExcessPaise: remaining };
}

export interface SaturdayStatementInput {
  periodStartDate: string;
  periodEndDate: string;
  customerInflowPaise: number;
  directExpensesIncurredPaise: number;
  directExpensesCashPaidPaise: number;
  supplierIncurredMaterialCostPaise: number;
  supplierCashPaidPaise: number;
  supplierPayablePaise: number;
  supplierAdvancePaise: number;
  workerEarnedWagesPaise: number;
  workerCashPaidPaise: number;
  workerPayablePaise: number;
  workerAdvancePaise: number;
  loansInPaise: number;
  loanRepaymentsPaise: number;
  ownerContributionsPaise: number;
  ownerWithdrawalsPaise: number;
}

export interface SaturdayStatementResult {
  periodStartDate: string;
  periodEndDate: string;
  customerInflowPaise: number;
  totalIncurredConstructionCostPaise: number;
  totalConstructionCashOutflowPaise: number;
  totalPayablesPaise: number;
  totalAdvancesPaidPaise: number;
  netConstructionCashflowPaise: number;
  ownerCapitalAndLoans: {
    loansInPaise: number;
    loanRepaymentsPaise: number;
    ownerContributionsPaise: number;
    ownerWithdrawalsPaise: number;
  };
}

/**
 * Generates an authoritative Saturday Business Accounts statement from underlying ledgers,
 * keeping owner contributions, withdrawals, and loans strictly separate from construction P&L.
 */
export function buildSaturdayAccountStatement(
  input: SaturdayStatementInput,
): SaturdayStatementResult {
  const totalIncurredConstructionCostPaise = assertSafePaise(
    input.directExpensesIncurredPaise +
      input.supplierIncurredMaterialCostPaise +
      input.workerEarnedWagesPaise,
    'totalIncurredConstructionCostPaise',
  );
  const totalConstructionCashOutflowPaise = assertSafePaise(
    input.directExpensesCashPaidPaise + input.supplierCashPaidPaise + input.workerCashPaidPaise,
    'totalConstructionCashOutflowPaise',
  );
  const totalPayablesPaise = assertSafePaise(
    input.supplierPayablePaise + input.workerPayablePaise,
    'totalPayablesPaise',
  );
  const totalAdvancesPaidPaise = assertSafePaise(
    input.supplierAdvancePaise + input.workerAdvancePaise,
    'totalAdvancesPaidPaise',
  );
  const netConstructionCashflowPaise = assertSafePaise(
    input.customerInflowPaise - totalConstructionCashOutflowPaise,
    'netConstructionCashflowPaise',
  );

  return {
    periodStartDate: input.periodStartDate,
    periodEndDate: input.periodEndDate,
    customerInflowPaise: input.customerInflowPaise,
    totalIncurredConstructionCostPaise,
    totalConstructionCashOutflowPaise,
    totalPayablesPaise,
    totalAdvancesPaidPaise,
    netConstructionCashflowPaise,
    ownerCapitalAndLoans: {
      loansInPaise: input.loansInPaise,
      loanRepaymentsPaise: input.loanRepaymentsPaise,
      ownerContributionsPaise: input.ownerContributionsPaise,
      ownerWithdrawalsPaise: input.ownerWithdrawalsPaise,
    },
  };
}
