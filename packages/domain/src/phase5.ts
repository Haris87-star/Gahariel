import { RESERVED_PUBLIC_SLUGS } from '@nirmaan/schemas';
import { assertSafePaise, mulDivHalfUp } from './money.js';
import {
  calculateQuotationTotals,
  DomainRuleError,
  summarizeProjectPayments,
  type CalculatedQuotationLine,
  type PaymentRecordInput,
  type QuotationLineInput,
} from './phase3.js';

export interface StageInvoiceInput {
  id: string;
  totalPaise: number;
  status: 'draft' | 'issued' | 'partially_paid' | 'paid' | 'void';
}

export interface CustomerFinancialSummaryInput {
  originalContractValuePaise: number;
  revisedContractValuePaise: number;
  payments: readonly PaymentRecordInput[];
  invoices: readonly StageInvoiceInput[];
  proposedScopeLockCreditsPaise?: number;
}

export interface CustomerStageRequestAllocation {
  id: string;
  totalPaise: number;
  allocatedPaidPaise: number;
  remainingDuePaise: number;
  derivedStatus: 'draft' | 'issued' | 'partially_paid' | 'paid' | 'void';
}

export interface CustomerFinancialSummary {
  originalContractValuePaise: number;
  implementedChangesDeltaPaise: number;
  revisedContractValuePaise: number;
  confirmedPaymentsPaise: number;
  pendingReportedPaymentsPaise: number;
  refundsPaise: number;
  netPaymentsReceivedPaise: number;
  outstandingBalancePaise: number;
  customerOverpaymentCreditPaise: number;
  proposedScopeLockCreditsPaise: number;
  stageRequestsIssuedTotalPaise: number;
  stageRequestsRemainingDuePaise: number;
  invoiceAllocations: CustomerStageRequestAllocation[];
}

/**
 * Computes strictly customer-facing PayTrack balances in integer paise.
 * Never includes contractor internal costs, wages, advances, or profit margins.
 * Stage-payment requests allocate portions of the agreed contract rather than increasing total due.
 */
export function buildCustomerFinancialSummary(
  input: CustomerFinancialSummaryInput,
): CustomerFinancialSummary {
  if (input.originalContractValuePaise < 0 || input.revisedContractValuePaise < 0) {
    throw new DomainRuleError(
      'NEGATIVE_CONTRACT_VALUE',
      'Agreed contract values cannot be negative.',
    );
  }

  const original = assertSafePaise(input.originalContractValuePaise, 'original_contract_paise');
  const revised = assertSafePaise(input.revisedContractValuePaise, 'revised_contract_paise');
  const proposedCredits = assertSafePaise(
    input.proposedScopeLockCreditsPaise ?? 0,
    'proposed_credits_paise',
  );
  if (proposedCredits < 0) {
    throw new DomainRuleError(
      'NEGATIVE_PROPOSED_CREDIT',
      'Proposed ScopeLock credits cannot be negative.',
    );
  }

  const paymentSummary = summarizeProjectPayments(revised, input.payments);

  const confirmedByInvoice = new Map<string, number>();
  for (const pay of input.payments) {
    if (pay.status === 'confirmed' && pay.direction === 'customer_payment' && pay.invoiceId) {
      confirmedByInvoice.set(
        pay.invoiceId,
        assertSafePaise(
          (confirmedByInvoice.get(pay.invoiceId) ?? 0) + pay.amountPaise,
          'invoice_allocated_paid_paise',
        ),
      );
    }
  }

  let stageRequestsIssuedTotalPaise = 0;
  let stageRequestsRemainingDuePaise = 0;
  const invoiceAllocations: CustomerStageRequestAllocation[] = input.invoices.map((inv) => {
    const total = assertSafePaise(inv.totalPaise, 'invoice_total_paise');
    if (total < 0) {
      throw new DomainRuleError(
        'NEGATIVE_STAGE_REQUEST',
        'Stage payment request total cannot be negative.',
      );
    }
    const allocatedRaw = confirmedByInvoice.get(inv.id) ?? 0;
    const allocatedPaidPaise = Math.min(total, allocatedRaw);
    const remainingDuePaise = Math.max(0, total - allocatedPaidPaise);

    let derivedStatus: CustomerStageRequestAllocation['derivedStatus'] = inv.status;
    if (inv.status !== 'draft' && inv.status !== 'void') {
      stageRequestsIssuedTotalPaise = assertSafePaise(
        stageRequestsIssuedTotalPaise + total,
        'stage_requests_issued_total_paise',
      );
      stageRequestsRemainingDuePaise = assertSafePaise(
        stageRequestsRemainingDuePaise + remainingDuePaise,
        'stage_requests_remaining_due_paise',
      );
      if (total > 0 && allocatedPaidPaise >= total) {
        derivedStatus = 'paid';
      } else if (allocatedPaidPaise > 0) {
        derivedStatus = 'partially_paid';
      } else {
        derivedStatus = 'issued';
      }
    }

    return {
      id: inv.id,
      totalPaise: total,
      allocatedPaidPaise,
      remainingDuePaise,
      derivedStatus,
    };
  });

  return {
    originalContractValuePaise: original,
    implementedChangesDeltaPaise: assertSafePaise(revised - original, 'implemented_delta_paise'),
    revisedContractValuePaise: revised,
    confirmedPaymentsPaise: paymentSummary.confirmedPaymentsPaise,
    pendingReportedPaymentsPaise: paymentSummary.pendingPaymentsPaise,
    refundsPaise: paymentSummary.refundsPaise,
    netPaymentsReceivedPaise: paymentSummary.paymentsReceivedPaise,
    outstandingBalancePaise: paymentSummary.outstandingCustomerBalancePaise,
    customerOverpaymentCreditPaise: paymentSummary.customerOverpaymentCreditPaise,
    proposedScopeLockCreditsPaise: proposedCredits,
    stageRequestsIssuedTotalPaise,
    stageRequestsRemainingDuePaise,
    invoiceAllocations,
  };
}

/**
 * Ensures stage-payment requests remain true allocations of the current agreed contract
 * unless an explicit variance override note documents why the contractor requested more.
 */
export function assertStageInvoiceAllocationWithinContract(params: {
  agreedContractValuePaise: number;
  existingActiveInvoicesTotalPaise: number;
  newInvoiceTotalPaise: number;
  varianceOverrideNote?: string | null;
}): void {
  const agreed = assertSafePaise(params.agreedContractValuePaise, 'agreed_contract_paise');
  const existing = assertSafePaise(
    params.existingActiveInvoicesTotalPaise,
    'existing_stage_requests_paise',
  );
  const next = assertSafePaise(params.newInvoiceTotalPaise, 'new_stage_request_paise');
  const combined = assertSafePaise(existing + next, 'combined_stage_requests_paise');

  if (agreed > 0 && combined > agreed && !params.varianceOverrideNote?.trim()) {
    throw new DomainRuleError(
      'STAGE_REQUEST_EXCEEDS_AGREED_CONTRACT',
      'Combined stage payment requests exceed the current agreed contract value.',
    );
  }
}

/**
 * Computes exact integer-paise stage-payment request total from base amount and optional tax bps.
 */
export function calculateStageInvoiceTotal(
  amountPaise: number,
  taxBps: number,
): {
  amountPaise: number;
  taxPaise: number;
  totalPaise: number;
} {
  if (amountPaise <= 0 || taxBps < 0 || taxBps > 10_000) {
    throw new DomainRuleError(
      'INVALID_STAGE_INVOICE_INPUT',
      'Stage request amount must be positive and tax basis points between 0 and 10000.',
    );
  }
  const safeAmount = assertSafePaise(amountPaise, 'invoice_amount_paise');
  const taxPaise = assertSafePaise(mulDivHalfUp(safeAmount, taxBps, 10_000), 'invoice_tax_paise');
  const totalPaise = assertSafePaise(safeAmount + taxPaise, 'invoice_total_paise');
  return { amountPaise: safeAmount, taxPaise, totalPaise };
}

export type LeadWorkflowStatus =
  | 'new'
  | 'contacted'
  | 'under_discussion'
  | 'quoted'
  | 'converted'
  | 'closed_unsuccessful'
  | 'spam'
  | 'archived';

export interface LeadMetricRecord {
  workflowStatus: LeadWorkflowStatus;
  hasQuotationLink: boolean;
}

export interface LeadConnectMetrics {
  totalRecordedCount: number;
  eligibleCount: number;
  newCount: number;
  followUpDueCount: number;
  underDiscussionCount: number;
  quotedCount: number;
  convertedCount: number;
  closedUnsuccessfulCount: number;
  spamOrArchivedCount: number;
  quotationLinkedCount: number;
  conversionRateBps: number | null;
}

/**
 * Genuine LeadConnect funnel metrics from persisted tenant enquiries.
 * Excludes spam & archived rows from eligible conversion-rate denominator.
 */
export function calculateLeadConnectMetrics(
  leads: readonly LeadMetricRecord[],
): LeadConnectMetrics {
  let newCount = 0;
  let followUpDueCount = 0;
  let underDiscussionCount = 0;
  let quotedCount = 0;
  let convertedCount = 0;
  let closedUnsuccessfulCount = 0;
  let spamOrArchivedCount = 0;
  let quotationLinkedCount = 0;

  for (const lead of leads) {
    if (lead.hasQuotationLink && lead.workflowStatus !== 'spam') {
      quotationLinkedCount += 1;
    }
    switch (lead.workflowStatus) {
      case 'new':
        newCount += 1;
        followUpDueCount += 1;
        break;
      case 'contacted':
        followUpDueCount += 1;
        break;
      case 'under_discussion':
        underDiscussionCount += 1;
        break;
      case 'quoted':
        quotedCount += 1;
        break;
      case 'converted':
        convertedCount += 1;
        break;
      case 'closed_unsuccessful':
        closedUnsuccessfulCount += 1;
        break;
      case 'spam':
      case 'archived':
        spamOrArchivedCount += 1;
        break;
    }
  }

  const eligibleCount =
    newCount +
    (followUpDueCount - newCount) +
    underDiscussionCount +
    quotedCount +
    convertedCount +
    closedUnsuccessfulCount;

  const conversionRateBps =
    eligibleCount >= 3 ? mulDivHalfUp(convertedCount, 10_000, eligibleCount) : null;

  return {
    totalRecordedCount: leads.length,
    eligibleCount,
    newCount,
    followUpDueCount,
    underDiscussionCount,
    quotedCount,
    convertedCount,
    closedUnsuccessfulCount,
    spamOrArchivedCount,
    quotationLinkedCount,
    conversionRateBps,
  };
}

/**
 * Normalizes a contractor public slug and rejects reserved platform paths.
 */
export function normalizePublicBusinessSlug(raw: string): string {
  const normalized = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);

  if (normalized.length < 3) {
    throw new DomainRuleError(
      'INVALID_PUBLIC_SLUG',
      'Business URL slug must contain at least 3 alphanumeric characters.',
    );
  }
  if (RESERVED_PUBLIC_SLUGS.has(normalized)) {
    throw new DomainRuleError('RESERVED_PUBLIC_SLUG', 'This public URL slug is reserved.');
  }
  return normalized;
}

export type CompetitiveBidLifecycleStatus =
  | 'draft'
  | 'prepared'
  | 'submitted'
  | 'shortlisted'
  | 'negotiation'
  | 'won'
  | 'unsuccessful'
  | 'withdrawn'
  | 'expired';

export interface CompetitiveBidEconomicsInput {
  items: readonly QuotationLineInput[];
  contingencyPaise?: number;
  discountPaise?: number;
  taxMode: 'none' | 'exclusive_flat' | 'exclusive_itemized';
  flatTaxBps: number;
}

export interface CompetitiveBidEconomicsResult {
  lines: CalculatedQuotationLine[];
  subtotalPaise: number;
  taxPaise: number;
  totalPaise: number;
  estimatedInternalCostPaise: number;
  contingencyPaise: number;
  breakEvenPaise: number;
  estimatedMarginPaise: number;
  estimatedMarginBps: number;
  isBelowCost: boolean;
}

/**
 * Deterministic ProfitGuard-aligned pre-contract economics for standalone competitive bids.
 * Uses integer paise only; never fabricates competitor rates or win probabilities.
 */
export function calculateCompetitiveBidEconomics(
  input: CompetitiveBidEconomicsInput,
): CompetitiveBidEconomicsResult {
  const contingencyPaise = assertSafePaise(input.contingencyPaise ?? 0, 'contingency_paise');
  if (contingencyPaise < 0) {
    throw new DomainRuleError('NEGATIVE_CONTINGENCY', 'Contingency allowance cannot be negative.');
  }

  const qt = calculateQuotationTotals({
    items: input.items,
    labourChargesPaise: 0,
    materialChargesPaise: 0,
    subcontractChargesPaise: 0,
    discountPaise: input.discountPaise ?? 0,
    taxMode: input.taxMode,
    taxBps: input.flatTaxBps,
  });

  const breakEvenPaise = assertSafePaise(
    qt.estimatedInternalCostPaise + contingencyPaise,
    'bid_break_even_paise',
  );
  const estimatedMarginPaise = assertSafePaise(
    qt.subtotalPaise - breakEvenPaise,
    'bid_margin_paise',
  );
  const estimatedMarginBps =
    qt.subtotalPaise > 0
      ? mulDivHalfUp(Math.abs(estimatedMarginPaise), 10_000, qt.subtotalPaise) *
        (estimatedMarginPaise < 0 ? -1 : 1)
      : 0;
  const isBelowCost = qt.subtotalPaise < breakEvenPaise;

  return {
    lines: qt.lines,
    subtotalPaise: qt.subtotalPaise,
    taxPaise: qt.taxPaise,
    totalPaise: qt.totalPaise,
    estimatedInternalCostPaise: qt.estimatedInternalCostPaise,
    contingencyPaise,
    breakEvenPaise,
    estimatedMarginPaise,
    estimatedMarginBps,
    isBelowCost,
  };
}

export const ALLOWED_COMPETITIVE_BID_TRANSITIONS: Record<
  CompetitiveBidLifecycleStatus,
  readonly CompetitiveBidLifecycleStatus[]
> = {
  draft: ['prepared', 'withdrawn', 'expired'],
  prepared: ['draft', 'submitted', 'withdrawn', 'expired'],
  submitted: ['shortlisted', 'negotiation', 'won', 'unsuccessful', 'withdrawn', 'expired'],
  shortlisted: ['negotiation', 'won', 'unsuccessful', 'withdrawn', 'expired'],
  negotiation: ['won', 'unsuccessful', 'withdrawn', 'expired'],
  won: [],
  unsuccessful: [],
  withdrawn: [],
  expired: [],
};

/**
 * Validates allowed state transitions across the 9-state competitive bidding pipeline.
 */
export function assertCompetitiveBidTransition(
  current: CompetitiveBidLifecycleStatus,
  target: CompetitiveBidLifecycleStatus,
): void {
  const allowed = ALLOWED_COMPETITIVE_BID_TRANSITIONS[current] ?? [];
  if (!allowed.includes(target)) {
    throw new DomainRuleError(
      'INVALID_BID_TRANSITION',
      `Competitive bid cannot move from ${current} to ${target}.`,
    );
  }
}

export interface DailySiteWorkQuantitiesResult {
  plannedWorkQtyMilli: number | null;
  reportedCompletedQtyMilli: number | null;
  remainingWorkQtyMilli: number | null;
  overReported: boolean;
}

/**
 * Computes non-negative remaining daily site work quantity without fabricating completion metrics.
 */
export function computeDailySiteWorkQuantities(params: {
  plannedWorkQtyMilli?: number | null;
  reportedCompletedQtyMilli?: number | null;
}): DailySiteWorkQuantitiesResult {
  const planned = params.plannedWorkQtyMilli ?? null;
  const completed = params.reportedCompletedQtyMilli ?? null;
  if (planned !== null && planned < 0) {
    throw new DomainRuleError('NEGATIVE_PLANNED_QTY', 'Planned work quantity cannot be negative.');
  }
  if (completed !== null && completed < 0) {
    throw new DomainRuleError(
      'NEGATIVE_COMPLETED_QTY',
      'Reported completed quantity cannot be negative.',
    );
  }
  if (planned === null || completed === null) {
    return {
      plannedWorkQtyMilli: planned,
      reportedCompletedQtyMilli: completed,
      remainingWorkQtyMilli: planned,
      overReported: false,
    };
  }
  return {
    plannedWorkQtyMilli: planned,
    reportedCompletedQtyMilli: completed,
    remainingWorkQtyMilli: Math.max(0, planned - completed),
    overReported: completed > planned,
  };
}
