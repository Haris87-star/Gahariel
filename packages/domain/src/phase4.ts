import type {
  ChangeRequestItemInput,
  ChangeRequestType,
  MaterialRecoveryStatus,
  MaterialRecoveryType,
} from '@nirmaan/schemas';
import { assertSafePaise, mulDivHalfUp } from './money.js';
import { DomainRuleError } from './phase3.js';

export type ScopeLockState =
  | 'draft'
  | 'submitted'
  | 'under_review'
  | 'clarification_requested'
  | 'contractor_approved'
  | 'customer_approved'
  | 'implemented'
  | 'rejected'
  | 'withdrawn'
  | 'disputed'
  | 'superseded';

export type ScopeLockActorRole =
  'contractor_owner' | 'contractor_manager' | 'supervisor_engineer' | 'customer';

export const SCOPELOCK_TERMINAL_STATES: readonly ScopeLockState[] = [
  'implemented',
  'rejected',
  'withdrawn',
  'superseded',
];

export const SCOPELOCK_TRANSITION_MAP: Record<ScopeLockState, readonly ScopeLockState[]> = {
  draft: ['submitted', 'withdrawn', 'superseded'],
  submitted: [
    'under_review',
    'clarification_requested',
    'contractor_approved',
    'withdrawn',
    'superseded',
  ],
  under_review: [
    'clarification_requested',
    'contractor_approved',
    'rejected',
    'withdrawn',
    'superseded',
  ],
  clarification_requested: [
    'submitted',
    'under_review',
    'contractor_approved',
    'withdrawn',
    'superseded',
  ],
  contractor_approved: [
    'customer_approved',
    'clarification_requested',
    'disputed',
    'rejected',
    'withdrawn',
    'superseded',
  ],
  customer_approved: ['implemented', 'disputed', 'superseded'],
  implemented: [],
  rejected: [],
  withdrawn: [],
  disputed: ['under_review', 'contractor_approved', 'rejected', 'withdrawn', 'superseded'],
  superseded: [],
};

export function isScopeLockTerminalState(state: ScopeLockState): boolean {
  return SCOPELOCK_TERMINAL_STATES.includes(state);
}

/**
 * Validates ScopeLock 11-state finite state machine transitions and strict role boundaries.
 * Contractors can never fabricate `customer_approved` directly; customers cannot trigger
 * `implemented` or manipulate internal contractor drafts.
 */
export function validateScopeLockTransition(params: {
  fromState: ScopeLockState;
  toState: ScopeLockState;
  actorRole: ScopeLockActorRole;
  isBaseVersionCurrent?: boolean;
}): void {
  const { fromState, toState, actorRole, isBaseVersionCurrent = true } = params;

  if (isScopeLockTerminalState(fromState)) {
    throw new DomainRuleError(
      'SCOPELOCK_TERMINAL_STATE',
      `Change request in terminal state "${fromState}" cannot transition to "${toState}".`,
    );
  }

  const allowedTargets = SCOPELOCK_TRANSITION_MAP[fromState];
  if (!allowedTargets.includes(toState)) {
    throw new DomainRuleError(
      'SCOPELOCK_INVALID_TRANSITION',
      `Invalid ScopeLock transition from "${fromState}" to "${toState}".`,
    );
  }

  if (actorRole === 'supervisor_engineer') {
    if (fromState === 'draft' && toState === 'submitted') {
      return;
    }
    throw new DomainRuleError(
      'FORBIDDEN_SCOPELOCK_ROLE',
      'Supervisors may submit drafted field requests for review but cannot approve or execute contract changes.',
    );
  }

  if (actorRole === 'customer') {
    const customerAllowedFromContractorApproved =
      fromState === 'contractor_approved' &&
      (toState === 'customer_approved' ||
        toState === 'clarification_requested' ||
        toState === 'disputed' ||
        toState === 'rejected');
    const customerDisputeBeforeImpl = fromState === 'customer_approved' && toState === 'disputed';
    if (!customerAllowedFromContractorApproved && !customerDisputeBeforeImpl) {
      throw new DomainRuleError(
        'FORBIDDEN_SCOPELOCK_ROLE',
        'Customers may only approve, request clarification on, dispute, or decline contractor-approved changes.',
      );
    }
    if (toState === 'customer_approved' && !isBaseVersionCurrent) {
      throw new DomainRuleError(
        'CONTRACT_VERSION_STALE',
        'This change request targets an older contract version and must be rebased before approval.',
      );
    }
    return;
  }

  // Remaining actorRoles (contractor_owner, contractor_manager): NEVER fabricate customer_approved
  if (toState === 'customer_approved') {
    throw new DomainRuleError(
      'FORBIDDEN_CUSTOMER_IMPERSONATION',
      'Contractors cannot approve a change request on behalf of the homeowner.',
    );
  }
  if ((toState === 'contractor_approved' || toState === 'implemented') && !isBaseVersionCurrent) {
    throw new DomainRuleError(
      'CONTRACT_VERSION_STALE',
      'This change request targets an older contract version. Rebase onto the latest version first.',
    );
  }
}

export interface ScopeLockSettlementInput {
  changeType: ChangeRequestType;
  originalWorkValuePaise: number;
  revisedWorkValuePaise: number;
  completedWorkValuePaise: number;
  materialPurchasesPaise: number;
  recoverableMaterialCreditPaise: number;
  labourCommitmentsPaise: number;
  demolitionReworkPaise: number;
  additionalEligibleExpensesPaise: number;
  taxDeltaPaise: number;
  contractorInternalCostDeltaPaise: number;
  mixedScopeApproved?: boolean;
  items?: readonly ChangeRequestItemInput[];
}

export interface ScopeLockCalculatedItem {
  netLineDeltaPaise: number;
  estimatedInternalCostDeltaPaise: number;
}

export interface ScopeLockSettlementResult {
  originalWorkValuePaise: number;
  revisedWorkValuePaise: number;
  completedWorkValuePaise: number;
  remainingWorkValuePaise: number;
  materialPurchasesPaise: number;
  recoverableMaterialCreditPaise: number;
  nonRecoverableMaterialPaise: number;
  labourCommitmentsPaise: number;
  demolitionReworkPaise: number;
  additionalEligibleExpensesPaise: number;
  taxDeltaPaise: number;
  netCustomerDeltaPaise: number;
  contractorInternalCostDeltaPaise: number;
  contractorProfitImpactPaise: number;
  itemBreakdown: ScopeLockCalculatedItem[];
}

const CANCELLATION_TYPES: ReadonlySet<ChangeRequestType> = new Set([
  'cancel_unstarted',
  'cancel_partial',
  'cancel_demolition',
  'temporary_suspension',
  'project_termination',
]);

/**
 * Computes itemized CR line deltas and overall ScopeLock settlement using integer paise and
 * BigInt half-up rounding. Never injects default percentage penalties.
 */
export function calculateScopeLockSettlement(
  input: ScopeLockSettlementInput,
): ScopeLockSettlementResult {
  const originalWork = assertSafePaise(input.originalWorkValuePaise, 'original_work_value_paise');
  const completedWork = assertSafePaise(
    input.completedWorkValuePaise,
    'completed_work_value_paise',
  );
  const materialPurchases = assertSafePaise(
    input.materialPurchasesPaise,
    'material_purchases_paise',
  );
  const recoverableCredit = assertSafePaise(
    input.recoverableMaterialCreditPaise,
    'recoverable_material_credit_paise',
  );
  const labourCommitments = assertSafePaise(
    input.labourCommitmentsPaise,
    'labour_commitments_paise',
  );
  const demolitionRework = assertSafePaise(input.demolitionReworkPaise, 'demolition_rework_paise');
  const additionalExpenses = assertSafePaise(
    input.additionalEligibleExpensesPaise,
    'additional_eligible_expenses_paise',
  );
  const rawTaxDelta = assertSafePaise(input.taxDeltaPaise, 'tax_delta_paise');
  const internalCostDelta = assertSafePaise(
    input.contractorInternalCostDeltaPaise,
    'contractor_internal_cost_delta_paise',
  );

  if (recoverableCredit > materialPurchases) {
    throw new DomainRuleError(
      'RECOVERY_EXCEEDS_PURCHASES',
      'Recoverable material credit cannot exceed documented material purchases.',
    );
  }

  const itemBreakdown: ScopeLockCalculatedItem[] = (input.items ?? []).map((item, index) => {
    if (item.action === 'cancel' && item.deltaQuantityMilli > 0) {
      throw new DomainRuleError(
        'INVALID_CANCEL_QUANTITY',
        `Cancelled item #${index + 1} must not have positive delta quantity.`,
      );
    }
    const baseLine = mulDivHalfUp(item.deltaQuantityMilli, item.unitRatePaise, 1000);
    const lineTax = mulDivHalfUp(baseLine, item.taxBps, 10000);
    const netLineDeltaPaise = assertSafePaise(baseLine + lineTax, 'net_line_delta_paise');
    return {
      netLineDeltaPaise,
      estimatedInternalCostDeltaPaise: assertSafePaise(
        item.estimatedInternalCostDeltaPaise,
        'item_internal_cost_delta_paise',
      ),
    };
  });

  const itemizedSum = itemBreakdown.reduce(
    (acc, row) => assertSafePaise(acc + row.netLineDeltaPaise, 'itemized_sum'),
    0,
  );
  const itemInternalCostSum = itemBreakdown.reduce(
    (acc, row) => assertSafePaise(acc + row.estimatedInternalCostDeltaPaise, 'item_cost_sum'),
    0,
  );
  const effectiveInternalCostDelta =
    internalCostDelta !== 0 ? internalCostDelta : itemInternalCostSum;

  const nonRecoverableMaterialPaise = assertSafePaise(
    materialPurchases - recoverableCredit,
    'non_recoverable_material_paise',
  );

  // Rule: Defect rework defaults strictly to Rs 0 customer charge unless explicit mixed-scope upgrade approved.
  if (input.changeType === 'defect_rework' && !input.mixedScopeApproved) {
    return {
      originalWorkValuePaise: originalWork,
      revisedWorkValuePaise: originalWork,
      completedWorkValuePaise: completedWork,
      remainingWorkValuePaise: Math.max(0, originalWork - completedWork),
      materialPurchasesPaise: materialPurchases,
      recoverableMaterialCreditPaise: recoverableCredit,
      nonRecoverableMaterialPaise,
      labourCommitmentsPaise: labourCommitments,
      demolitionReworkPaise: demolitionRework,
      additionalEligibleExpensesPaise: additionalExpenses,
      taxDeltaPaise: 0,
      netCustomerDeltaPaise: 0,
      contractorInternalCostDeltaPaise: effectiveInternalCostDelta,
      contractorProfitImpactPaise: assertSafePaise(
        -effectiveInternalCostDelta,
        'contractor_profit_impact_paise',
      ),
      itemBreakdown,
    };
  }

  if (CANCELLATION_TYPES.has(input.changeType)) {
    if (originalWork > 0 && completedWork > originalWork) {
      throw new DomainRuleError(
        'COMPLETED_EXCEEDS_ORIGINAL',
        'Completed work value cannot exceed original work value on a cancellation settlement.',
      );
    }
    const remainingWorkValuePaise = Math.max(0, originalWork - completedWork);
    const fairPreTaxSettledWork = assertSafePaise(
      completedWork +
        nonRecoverableMaterialPaise +
        labourCommitments +
        demolitionRework +
        additionalExpenses,
      'fair_pre_tax_settled_work',
    );
    const netCustomerDeltaPaise = assertSafePaise(
      fairPreTaxSettledWork + rawTaxDelta - originalWork,
      'net_customer_delta_paise',
    );
    const netPreTaxCustomerDelta = assertSafePaise(
      netCustomerDeltaPaise - rawTaxDelta,
      'net_pre_tax_customer_delta',
    );
    return {
      originalWorkValuePaise: originalWork,
      revisedWorkValuePaise: fairPreTaxSettledWork,
      completedWorkValuePaise: completedWork,
      remainingWorkValuePaise,
      materialPurchasesPaise: materialPurchases,
      recoverableMaterialCreditPaise: recoverableCredit,
      nonRecoverableMaterialPaise,
      labourCommitmentsPaise: labourCommitments,
      demolitionReworkPaise: demolitionRework,
      additionalEligibleExpensesPaise: additionalExpenses,
      taxDeltaPaise: rawTaxDelta,
      netCustomerDeltaPaise,
      contractorInternalCostDeltaPaise: effectiveInternalCostDelta,
      contractorProfitImpactPaise: assertSafePaise(
        netPreTaxCustomerDelta - effectiveInternalCostDelta,
        'contractor_profit_impact_paise',
      ),
      itemBreakdown,
    };
  }

  // Standard additive / specification / dimension / replacement / approved-mixed-defect changes
  const inputRevised = assertSafePaise(input.revisedWorkValuePaise, 'revised_work_value_paise');
  const workDelta =
    itemBreakdown.length > 0 && inputRevised === originalWork
      ? itemizedSum
      : assertSafePaise(inputRevised - originalWork, 'work_delta_paise');
  const revisedWorkValuePaise =
    itemBreakdown.length > 0 && inputRevised === originalWork
      ? assertSafePaise(originalWork + itemizedSum, 'revised_work_value_paise')
      : inputRevised;

  const netPreTaxDelta = assertSafePaise(
    workDelta + demolitionRework + additionalExpenses + nonRecoverableMaterialPaise,
    'net_pre_tax_delta',
  );
  const netCustomerDeltaPaise = assertSafePaise(
    netPreTaxDelta + rawTaxDelta,
    'net_customer_delta_paise',
  );

  return {
    originalWorkValuePaise: originalWork,
    revisedWorkValuePaise,
    completedWorkValuePaise: completedWork,
    remainingWorkValuePaise: Math.max(0, revisedWorkValuePaise - completedWork),
    materialPurchasesPaise: materialPurchases,
    recoverableMaterialCreditPaise: recoverableCredit,
    nonRecoverableMaterialPaise,
    labourCommitmentsPaise: labourCommitments,
    demolitionReworkPaise: demolitionRework,
    additionalEligibleExpensesPaise: additionalExpenses,
    taxDeltaPaise: rawTaxDelta,
    netCustomerDeltaPaise,
    contractorInternalCostDeltaPaise: effectiveInternalCostDelta,
    contractorProfitImpactPaise: assertSafePaise(
      netPreTaxDelta - effectiveInternalCostDelta,
      'contractor_profit_impact_paise',
    ),
    itemBreakdown,
  };
}

export interface MaterialRecoveryRecord {
  recoveryType: MaterialRecoveryType;
  originalPurchasePaise: number;
  estimatedRecoveryPaise: number;
  verifiedRecoveryPaise: number | null;
  restockingChargePaise: number;
  status: MaterialRecoveryStatus;
}

/**
 * Computes net customer-credited recovery across material recovery entries while deducting
 * supplier restocking charges and ignoring cancelled entries.
 */
export function summarizeMaterialRecoveries(records: readonly MaterialRecoveryRecord[]): {
  totalOriginalPurchasePaise: number;
  effectiveRecoveryCreditPaise: number;
  totalRestockingChargePaise: number;
} {
  let totalOriginalPurchasePaise = 0;
  let effectiveRecoveryCreditPaise = 0;
  let totalRestockingChargePaise = 0;

  for (const r of records) {
    if (r.status === 'cancelled') continue;
    const purchase = assertSafePaise(r.originalPurchasePaise, 'recovery_purchase_paise');
    const grossRecovery = assertSafePaise(
      r.verifiedRecoveryPaise ?? r.estimatedRecoveryPaise,
      'recovery_gross_paise',
    );
    const restocking = assertSafePaise(r.restockingChargePaise, 'restocking_charge_paise');

    if (grossRecovery > purchase) {
      throw new DomainRuleError(
        'RECOVERY_EXCEEDS_PURCHASE',
        'Material recovery credit cannot exceed original purchase value.',
      );
    }
    const netLineCredit = Math.max(0, grossRecovery - restocking);
    totalOriginalPurchasePaise = assertSafePaise(
      totalOriginalPurchasePaise + purchase,
      'recovery_purchase_sum',
    );
    totalRestockingChargePaise = assertSafePaise(
      totalRestockingChargePaise + restocking,
      'restocking_sum',
    );
    effectiveRecoveryCreditPaise = assertSafePaise(
      effectiveRecoveryCreditPaise + netLineCredit,
      'recovery_credit_sum',
    );
  }

  return {
    totalOriginalPurchasePaise,
    effectiveRecoveryCreditPaise,
    totalRestockingChargePaise,
  };
}

/**
 * Builds deterministic canonical JSON string with sorted object keys for SHA-256 contract snapshots.
 */
export function canonicalizeForHash(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => canonicalizeForHash(v)).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
    a < b ? -1 : 1,
  );
  return `{${entries
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${JSON.stringify(k)}:${canonicalizeForHash(v)}`)
    .join(',')}}`;
}

export async function sha256HexCanonical(payload: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalizeForHash(payload));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

// --- ProfitGuard Real-Time Financial Intelligence & Warning Engine ---

export interface CommitmentInput {
  originalCommittedPaise: number;
  incurredConsumedPaise: number;
  status: 'open' | 'partially_incurred' | 'fulfilled' | 'cancelled';
}

export interface ProfitGuardProjectInput {
  projectId: string;
  projectCode: string;
  projectName: string;
  currentContractVersionId: string | null;
  originalContractValuePaise: number;
  implementedScopeLockDeltasPaise: readonly number[];
  originalEstimatedBudgetPaise: number;
  implementedScopeLockInternalCostDeltasPaise: readonly number[];
  manualRemainingUncommittedPaise: number | null;
  minMarginWarningBps: number;
  varianceThresholdBps: number;
  actualPaidExpensesPaise: number;
  actualUnpaidExpensesPaise: number;
  actualPaidWagesPaise: number;
  actualUnpaidWagesPaise: number;
  commitments: readonly CommitmentInput[];
  customerPaymentsReceivedPaise: number;
  customerPendingPaymentsPaise: number;
  pendingScopeLockRequests: readonly {
    state: ScopeLockState;
    netCustomerDeltaPaise: number;
    baseContractVersionId: string;
  }[];
}

export type ProfitGuardWarningCode =
  | 'COST_OVERRUN_ACTUAL'
  | 'COST_OVERRUN_FORECAST'
  | 'LOW_PROJECTED_MARGIN'
  | 'NEGATIVE_PROJECTED_MARGIN'
  | 'UNBILLED_WORK_AHEAD_OF_COLLECTIONS'
  | 'UNPAID_SUPPLIER_LIABILITIES'
  | 'UNPAID_WORKER_WAGES'
  | 'HIGH_OPEN_COMMITMENTS'
  | 'PENDING_SCOPELOCK_APPROVALS'
  | 'STALE_CONTRACT_CHANGE_REQUEST'
  | 'DISPUTED_OR_CLARIFICATION_CR'
  | 'CUSTOMER_REFUND_OR_CREDIT_DUE'
  | 'UNLINKED_BUDGET_BASELINE'
  | 'NEGATIVE_OPERATING_CASHFLOW';

export interface ProfitGuardWarning {
  code: ProfitGuardWarningCode;
  severity: 'info' | 'attention' | 'critical';
  titleEn: string;
  titleKn: string;
  detailEn: string;
  detailKn: string;
}

export interface ProfitGuardMetrics {
  projectId: string;
  projectCode: string;
  projectName: string;
  originalContractPaise: number;
  approvedChangeOrdersDeltaPaise: number;
  revisedContractPaise: number;
  originalEstimatedBudgetPaise: number;
  approvedCrCostDeltaPaise: number;
  revisedEstimatedBudgetPaise: number;
  actualPaidExpensesPaise: number;
  actualUnpaidExpensesPaise: number;
  actualExpensesTotalPaise: number;
  actualPaidWagesPaise: number;
  actualUnpaidWagesPaise: number;
  actualWagesTotalPaise: number;
  actualTotalCostPaise: number;
  remainingOpenCommitmentsPaise: number;
  remainingUncommittedEstimatePaise: number;
  remainingEstimateBasis: 'budget_residual' | 'manual_estimate_override';
  forecastTotalCostPaise: number;
  budgetVariancePaise: number;
  projectedGrossProfitPaise: number;
  projectedGrossMarginBps: number | null;
  customerPaymentsReceivedPaise: number;
  customerPendingPaymentsPaise: number;
  customerOutstandingBalancePaise: number;
  customerRefundableOverpaymentPaise: number;
  netOperatingCashMovementPaise: number;
  pendingScopeLockCount: number;
  pendingScopeLockUpsidePaise: number;
  pendingScopeLockDownsidePaise: number;
  warnings: ProfitGuardWarning[];
}

export function calculateProfitGuardMetrics(input: ProfitGuardProjectInput): ProfitGuardMetrics {
  const originalContractPaise = assertSafePaise(
    Math.max(0, input.originalContractValuePaise),
    'pg_original_contract',
  );
  const approvedChangeOrdersDeltaPaise = input.implementedScopeLockDeltasPaise.reduce(
    (sum, d) => assertSafePaise(sum + d, 'pg_cr_deltas'),
    0,
  );
  const revisedContractPaise = Math.max(
    0,
    assertSafePaise(originalContractPaise + approvedChangeOrdersDeltaPaise, 'pg_revised_contract'),
  );

  const originalEstimatedBudgetPaise = assertSafePaise(
    Math.max(0, input.originalEstimatedBudgetPaise),
    'pg_orig_budget',
  );
  const approvedCrCostDeltaPaise = input.implementedScopeLockInternalCostDeltasPaise.reduce(
    (sum, d) => assertSafePaise(sum + d, 'pg_cr_cost_deltas'),
    0,
  );
  const revisedEstimatedBudgetPaise = Math.max(
    0,
    assertSafePaise(originalEstimatedBudgetPaise + approvedCrCostDeltaPaise, 'pg_rev_budget'),
  );

  const actualPaidExpensesPaise = assertSafePaise(
    Math.max(0, input.actualPaidExpensesPaise),
    'pg_paid_exp',
  );
  const actualUnpaidExpensesPaise = assertSafePaise(
    Math.max(0, input.actualUnpaidExpensesPaise),
    'pg_unpaid_exp',
  );
  const actualExpensesTotalPaise = assertSafePaise(
    actualPaidExpensesPaise + actualUnpaidExpensesPaise,
    'pg_exp_total',
  );

  const actualPaidWagesPaise = assertSafePaise(
    Math.max(0, input.actualPaidWagesPaise),
    'pg_paid_wages',
  );
  const actualUnpaidWagesPaise = assertSafePaise(
    Math.max(0, input.actualUnpaidWagesPaise),
    'pg_unpaid_wages',
  );
  const actualWagesTotalPaise = assertSafePaise(
    actualPaidWagesPaise + actualUnpaidWagesPaise,
    'pg_wages_total',
  );

  const actualTotalCostPaise = assertSafePaise(
    actualExpensesTotalPaise + actualWagesTotalPaise,
    'pg_actual_total_cost',
  );

  let remainingOpenCommitmentsPaise = 0;
  for (const c of input.commitments) {
    if (c.status === 'cancelled' || c.status === 'fulfilled') continue;
    const orig = assertSafePaise(c.originalCommittedPaise, 'pg_commit_orig');
    const consumed = assertSafePaise(c.incurredConsumedPaise, 'pg_commit_consumed');
    remainingOpenCommitmentsPaise = assertSafePaise(
      remainingOpenCommitmentsPaise + Math.max(0, orig - consumed),
      'pg_open_commitments',
    );
  }

  const remainingEstimateBasis: 'budget_residual' | 'manual_estimate_override' =
    input.manualRemainingUncommittedPaise !== null ? 'manual_estimate_override' : 'budget_residual';
  const remainingUncommittedEstimatePaise =
    input.manualRemainingUncommittedPaise !== null
      ? assertSafePaise(input.manualRemainingUncommittedPaise, 'pg_manual_rem')
      : Math.max(
          0,
          revisedEstimatedBudgetPaise - actualTotalCostPaise - remainingOpenCommitmentsPaise,
        );

  const forecastTotalCostPaise = assertSafePaise(
    actualTotalCostPaise + remainingOpenCommitmentsPaise + remainingUncommittedEstimatePaise,
    'pg_forecast_total',
  );
  const budgetVariancePaise = assertSafePaise(
    forecastTotalCostPaise - revisedEstimatedBudgetPaise,
    'pg_budget_variance',
  );
  const projectedGrossProfitPaise = assertSafePaise(
    revisedContractPaise - forecastTotalCostPaise,
    'pg_gross_profit',
  );
  const projectedGrossMarginBps =
    revisedContractPaise > 0
      ? mulDivHalfUp(projectedGrossProfitPaise, 10000, revisedContractPaise)
      : null;

  const customerPaymentsReceivedPaise = assertSafePaise(
    input.customerPaymentsReceivedPaise,
    'pg_cust_recv',
  );
  const customerPendingPaymentsPaise = assertSafePaise(
    Math.max(0, input.customerPendingPaymentsPaise),
    'pg_cust_pend',
  );
  const customerOutstandingBalancePaise = Math.max(
    0,
    revisedContractPaise - customerPaymentsReceivedPaise,
  );
  const customerRefundableOverpaymentPaise = Math.max(
    0,
    customerPaymentsReceivedPaise - revisedContractPaise,
  );
  const netOperatingCashMovementPaise = assertSafePaise(
    customerPaymentsReceivedPaise - actualPaidExpensesPaise - actualPaidWagesPaise,
    'pg_net_cash',
  );

  let pendingScopeLockCount = 0;
  let pendingScopeLockUpsidePaise = 0;
  let pendingScopeLockDownsidePaise = 0;
  let staleCrCount = 0;
  let disputedOrClarificationCount = 0;

  for (const cr of input.pendingScopeLockRequests) {
    if (isScopeLockTerminalState(cr.state)) continue;
    pendingScopeLockCount += 1;
    if (cr.netCustomerDeltaPaise > 0) {
      pendingScopeLockUpsidePaise = assertSafePaise(
        pendingScopeLockUpsidePaise + cr.netCustomerDeltaPaise,
        'pg_pend_upside',
      );
    } else if (cr.netCustomerDeltaPaise < 0) {
      pendingScopeLockDownsidePaise = assertSafePaise(
        pendingScopeLockDownsidePaise + Math.abs(cr.netCustomerDeltaPaise),
        'pg_pend_downside',
      );
    }
    if (
      input.currentContractVersionId &&
      cr.baseContractVersionId !== input.currentContractVersionId
    ) {
      staleCrCount += 1;
    }
    if (cr.state === 'disputed' || cr.state === 'clarification_requested') {
      disputedOrClarificationCount += 1;
    }
  }

  const warnings = detectProfitGuardWarnings({
    revisedContractPaise,
    revisedEstimatedBudgetPaise,
    actualTotalCostPaise,
    forecastTotalCostPaise,
    budgetVariancePaise,
    projectedGrossProfitPaise,
    projectedGrossMarginBps,
    minMarginWarningBps: input.minMarginWarningBps,
    varianceThresholdBps: input.varianceThresholdBps,
    actualUnpaidExpensesPaise,
    actualUnpaidWagesPaise,
    remainingOpenCommitmentsPaise,
    customerPaymentsReceivedPaise,
    customerOutstandingBalancePaise,
    customerRefundableOverpaymentPaise,
    netOperatingCashMovementPaise,
    pendingScopeLockCount,
    staleCrCount,
    disputedOrClarificationCount,
  });

  return {
    projectId: input.projectId,
    projectCode: input.projectCode,
    projectName: input.projectName,
    originalContractPaise,
    approvedChangeOrdersDeltaPaise,
    revisedContractPaise,
    originalEstimatedBudgetPaise,
    approvedCrCostDeltaPaise,
    revisedEstimatedBudgetPaise,
    actualPaidExpensesPaise,
    actualUnpaidExpensesPaise,
    actualExpensesTotalPaise,
    actualPaidWagesPaise,
    actualUnpaidWagesPaise,
    actualWagesTotalPaise,
    actualTotalCostPaise,
    remainingOpenCommitmentsPaise,
    remainingUncommittedEstimatePaise,
    remainingEstimateBasis,
    forecastTotalCostPaise,
    budgetVariancePaise,
    projectedGrossProfitPaise,
    projectedGrossMarginBps,
    customerPaymentsReceivedPaise,
    customerPendingPaymentsPaise,
    customerOutstandingBalancePaise,
    customerRefundableOverpaymentPaise,
    netOperatingCashMovementPaise,
    pendingScopeLockCount,
    pendingScopeLockUpsidePaise,
    pendingScopeLockDownsidePaise,
    warnings,
  };
}

export function detectProfitGuardWarnings(ctx: {
  revisedContractPaise: number;
  revisedEstimatedBudgetPaise: number;
  actualTotalCostPaise: number;
  forecastTotalCostPaise: number;
  budgetVariancePaise: number;
  projectedGrossProfitPaise: number;
  projectedGrossMarginBps: number | null;
  minMarginWarningBps: number;
  varianceThresholdBps: number;
  actualUnpaidExpensesPaise: number;
  actualUnpaidWagesPaise: number;
  remainingOpenCommitmentsPaise: number;
  customerPaymentsReceivedPaise: number;
  customerOutstandingBalancePaise: number;
  customerRefundableOverpaymentPaise: number;
  netOperatingCashMovementPaise: number;
  pendingScopeLockCount: number;
  staleCrCount: number;
  disputedOrClarificationCount: number;
}): ProfitGuardWarning[] {
  const out: ProfitGuardWarning[] = [];

  if (
    ctx.revisedEstimatedBudgetPaise > 0 &&
    ctx.actualTotalCostPaise > ctx.revisedEstimatedBudgetPaise
  ) {
    out.push({
      code: 'COST_OVERRUN_ACTUAL',
      severity: 'critical',
      titleEn: 'Actual site cost exceeds revised budget',
      titleKn: 'ವಾಸ್ತವಿಕ ಸೈಟ್ ವೆಚ್ಚವು ಪರಿಷ್ಕೃತ ಬಜೆಟ್ ಮೀರಿದೆ',
      detailEn: 'Posted expenses and accrued wages already exceed the current budget baseline.',
      detailKn: 'ದಾಖಲಾದ ಖರ್ಚು ಮತ್ತು ಕೂಲಿ ಈಗಾಗಲೇ ಬಜೆಟ್ ಮಿತಿಯನ್ನು ಮೀರಿದೆ.',
    });
  }

  const overrunThresholdPaise = mulDivHalfUp(
    ctx.revisedEstimatedBudgetPaise,
    ctx.varianceThresholdBps,
    10000,
  );
  if (
    ctx.revisedEstimatedBudgetPaise > 0 &&
    ctx.forecastTotalCostPaise > ctx.revisedEstimatedBudgetPaise &&
    ctx.budgetVariancePaise >= overrunThresholdPaise
  ) {
    out.push({
      code: 'COST_OVERRUN_FORECAST',
      severity: 'critical',
      titleEn: 'Forecast total cost exceeds budget threshold',
      titleKn: 'ಅಂದಾಜು ಒಟ್ಟು ವೆಚ್ಚವು ಬಜೆಟ್ ಮಿತಿಯನ್ನು ಮೀರಲಿದೆ',
      detailEn: 'Actuals plus open commitments and remaining estimates exceed revised budget.',
      detailKn: 'ವಾಸ್ತವ ವೆಚ್ಚ, ಬಾಕಿ ಬದ್ಧತೆ ಮತ್ತು ಉಳಿದ ಅಂದಾಜು ಬಜೆಟ್ ಮೀರಿದೆ.',
    });
  }

  if (ctx.projectedGrossProfitPaise < 0) {
    out.push({
      code: 'NEGATIVE_PROJECTED_MARGIN',
      severity: 'critical',
      titleEn: 'Site is projecting an operating loss',
      titleKn: 'ಈ ಸೈಟ್‌ನಲ್ಲಿ ನಷ್ಟದ ಮುನ್ಸೂಚನೆ ಇದೆ',
      detailEn: 'Forecast total cost is higher than revised agreed contract value.',
      detailKn: 'ಅಂದಾಜು ಒಟ್ಟು ವೆಚ್ಚವು ಪರಿಷ್ಕೃತ ಒಪ್ಪಂದ ಮೌಲ್ಯಕ್ಕಿಂತ ಹೆಚ್ಚಾಗಿದೆ.',
    });
  } else if (
    ctx.projectedGrossMarginBps !== null &&
    ctx.projectedGrossMarginBps < ctx.minMarginWarningBps
  ) {
    out.push({
      code: 'LOW_PROJECTED_MARGIN',
      severity: 'attention',
      titleEn: 'Projected margin is below your configured target',
      titleKn: 'ಅಂದಾಜು ಲಾಭವು ನಿಮ್ಮ ಗುರಿಗಿಂತ ಕಡಿಮೆಯಿದೆ',
      detailEn: 'Review uncommitted estimates or unapproved ScopeLock work changes.',
      detailKn: 'ಬಾಕಿ ವೆಚ್ಚದ ಅಂದಾಜು ಅಥವಾ ಅನುಮೋದನೆಗೆ ಬಾಕಿ ಇರುವ ಬದಲಾವಣೆಗಳನ್ನು ಪರಿಶೀಲಿಸಿ.',
    });
  }

  if (
    ctx.actualTotalCostPaise > ctx.customerPaymentsReceivedPaise &&
    ctx.customerOutstandingBalancePaise > 0
  ) {
    out.push({
      code: 'UNBILLED_WORK_AHEAD_OF_COLLECTIONS',
      severity: 'attention',
      titleEn: 'Site cost spent is ahead of customer collections',
      titleKn: 'ಗ್ರಾಹಕರಿಂದ ಬಂದ ಹಣಕ್ಕಿಂತ ಸೈಟ್ ವೆಚ್ಚ ಹೆಚ್ಚಾಗಿದೆ',
      detailEn: 'Incurred work costs currently exceed confirmed receipts from the customer.',
      detailKn: 'ಖರ್ಚಾದ ಮೊತ್ತವು ಗ್ರಾಹಕರಿಂದ ಸ್ವೀಕರಿಸಿದ ಹಣಕ್ಕಿಂತ ಮುಂದಿದೆ.',
    });
  }

  if (ctx.actualUnpaidExpensesPaise > 0) {
    out.push({
      code: 'UNPAID_SUPPLIER_LIABILITIES',
      severity: 'attention',
      titleEn: 'Unpaid supplier credit bills pending',
      titleKn: 'ವ್ಯಾಪಾರಿಗಳಿಗೆ ಪಾವತಿಸಬೇಕಾದ ಸಾಲದ ಬಿಲ್‌ಗಳಿವೆ',
      detailEn: 'Settlement is due on posted unpaid material or vendor bills.',
      detailKn: 'ಸಾಲದಲ್ಲಿ ನಮೂದಿಸಿದ ಸಾಮಗ್ರಿ ಬಿಲ್‌ಗಳ ಪಾವತಿ ಬಾಕಿ ಇದೆ.',
    });
  }

  if (ctx.actualUnpaidWagesPaise > 0) {
    out.push({
      code: 'UNPAID_WORKER_WAGES',
      severity: 'attention',
      titleEn: 'Earned worker wages payable',
      titleKn: 'ಕಾರ್ಮಿಕರಿಗೆ ಕೊಡಬೇಕಾದ ಕೂಲಿ ಬಾಕಿ ಇದೆ',
      detailEn: 'Accrued worker attendance wages exceed payouts recorded so far.',
      detailKn: 'ಹಾಜರಾತಿಗೆ ಅನುಗುಣವಾಗಿ ಗಳಿಸಿದ ಕೂಲಿ ಪಾವತಿಗೆ ಬಾಕಿಯಿದೆ.',
    });
  }

  if (
    ctx.remainingOpenCommitmentsPaise > 0 &&
    ctx.revisedContractPaise > 0 &&
    ctx.remainingOpenCommitmentsPaise > mulDivHalfUp(ctx.revisedContractPaise, 5000, 10000)
  ) {
    out.push({
      code: 'HIGH_OPEN_COMMITMENTS',
      severity: 'attention',
      titleEn: 'High open vendor/subcontract commitments',
      titleKn: 'ಹೆಚ್ಚಿನ ತೆರೆದ ವ್ಯಾಪಾರಿ / ಉಪ-ಗುತ್ತಿಗೆ ಬದ್ಧತೆಗಳಿವೆ',
      detailEn: 'Open unincurred commitments exceed 50% of revised contract value.',
      detailKn: 'ಬಾಕಿ ಇರುವ ವ್ಯಾಪಾರಿ ಬದ್ಧತೆಗಳು ಒಪ್ಪಂದ ಮೌಲ್ಯದ ಅರ್ಧಕ್ಕಿಂತ ಹೆಚ್ಚಿವೆ.',
    });
  }

  if (ctx.pendingScopeLockCount > 0) {
    out.push({
      code: 'PENDING_SCOPELOCK_APPROVALS',
      severity: 'info',
      titleEn: 'ScopeLock change requests awaiting completion',
      titleKn: 'ಕೆಲಸದ ಬದಲಾವಣೆ ವಿನಂತಿಗಳು ಅನುಮೋದನೆಗೆ ಬಾಕಿಯಿವೆ',
      detailEn: 'Pending scope changes are excluded from agreed contract value until approved.',
      detailKn: 'ಅನುಮೋದನೆಯಾಗದ ಬದಲಾವಣೆಗಳನ್ನು ಒಪ್ಪಿತ ಒಪ್ಪಂದದ ಮೊತ್ತಕ್ಕೆ ಸೇರಿಸಿಲ್ಲ.',
    });
  }

  if (ctx.staleCrCount > 0) {
    out.push({
      code: 'STALE_CONTRACT_CHANGE_REQUEST',
      severity: 'critical',
      titleEn: 'Change request needs rebase onto latest contract version',
      titleKn: 'ಬದಲಾವಣೆ ವಿನಂತಿಯನ್ನು ಹೊಸ ಒಪ್ಪಂದ ಆವೃತ್ತಿಗೆ ನವೀಕರಿಸಬೇಕು',
      detailEn: 'Another change was finalized first; rebase before customer sign-off.',
      detailKn: 'ಮತ್ತೊಂದು ಬದಲಾವಣೆ ಮೊದಲು ಅಂತಿಮಗೊಂಡಿದೆ; ಮುಂದುವರಿಯಲು ರೀಬೇಸ್ ಮಾಡಿ.',
    });
  }

  if (ctx.disputedOrClarificationCount > 0) {
    out.push({
      code: 'DISPUTED_OR_CLARIFICATION_CR',
      severity: 'critical',
      titleEn: 'Change request requires clarification or dispute resolution',
      titleKn: 'ಬದಲಾವಣೆ ವಿನಂತಿಯಲ್ಲಿ ಸ್ಪಷ್ಟನೆ ಅಥವಾ ಚರ್ಚೆ ಬಾಕಿಯಿದೆ',
      detailEn: 'Homeowner raised a question or dispute on a pending scope change.',
      detailKn: 'ಬಾಕಿ ಇರುವ ಕೆಲಸದ ಬದಲಾವಣೆಗೆ ಮನೆ ಮಾಲೀಕರು ಪ್ರಶ್ನೆ ಎತ್ತಿದ್ದಾರೆ.',
    });
  }

  if (ctx.customerRefundableOverpaymentPaise > 0) {
    out.push({
      code: 'CUSTOMER_REFUND_OR_CREDIT_DUE',
      severity: 'attention',
      titleEn: 'Customer receipts exceed net revised contract value',
      titleKn: 'ಗ್ರಾಹಕರ ಪಾವತಿಯು ಪರಿಷ್ಕೃತ ಒಪ್ಪಂದಕ್ಕಿಂತ ಹೆಚ್ಚಾಗಿದೆ',
      detailEn: 'Scope reduction or excess receipt created a refundable/credit balance.',
      detailKn: 'ಕೆಲಸ ಕಡಿತ ಅಥವಾ ಹೆಚ್ಚುವರಿ ಪಾವತಿಯಿಂದ ಮರುಪಾವತಿ / ಕ್ರೆಡಿಟ್ ಬಾಕಿಯಿದೆ.',
    });
  }

  if (ctx.revisedContractPaise > 0 && ctx.revisedEstimatedBudgetPaise === 0) {
    out.push({
      code: 'UNLINKED_BUDGET_BASELINE',
      severity: 'info',
      titleEn: 'Estimated internal budget baseline is zero',
      titleKn: 'ಆಂತರಿಕ ವೆಚ್ಚದ ಬಜೆಟ್ ಮಿತಿ ಇನ್ನೂ ಹೊಂದಿಸಿಲ್ಲ',
      detailEn: 'Set the project cost budget baseline so margin warnings stay accurate.',
      detailKn: 'ನಿಖರ ಲಾಭದ ಎಚ್ಚರಿಕೆಗಳಿಗಾಗಿ ಸೈಟ್ ಬಜೆಟ್ ಅಂದಾಜನ್ನು ನಮೂದಿಸಿ.',
    });
  }

  if (ctx.netOperatingCashMovementPaise < 0) {
    out.push({
      code: 'NEGATIVE_OPERATING_CASHFLOW',
      severity: 'attention',
      titleEn: 'Negative cash movement on this site',
      titleKn: 'ಈ ಸೈಟ್‌ನಲ್ಲಿ ನಗದು ಒಳಹರಿವು ಕಡಿಮೆಯಿದೆ',
      detailEn: 'Cash paid for expenses and wages exceeds confirmed cash received from customer.',
      detailKn: 'ಬಂದ ಹಣಕ್ಕಿಂತ ಪಾವತಿಸಿದ ಖರ್ಚು ಮತ್ತು ಕೂಲಿ ಹೆಚ್ಚಾಗಿದೆ.',
    });
  }

  return out;
}

export interface PortfolioProfitGuardSummary {
  projectCount: number;
  totalRevisedContractPaise: number;
  totalActualCostPaise: number;
  totalOpenCommitmentsPaise: number;
  totalRemainingUncommittedEstimatePaise: number;
  totalForecastCostPaise: number;
  totalProjectedGrossProfitPaise: number;
  weightedGrossMarginBps: number | null;
  totalCustomerReceivedPaise: number;
  totalCustomerBalancePaise: number;
  totalRefundableCreditPaise: number;
  totalWarningsCount: number;
  criticalWarningsCount: number;
}

export function calculatePortfolioProfitGuard(
  projects: readonly ProfitGuardMetrics[],
): PortfolioProfitGuardSummary {
  let totalRevisedContractPaise = 0;
  let totalActualCostPaise = 0;
  let totalOpenCommitmentsPaise = 0;
  let totalRemainingUncommittedEstimatePaise = 0;
  let totalForecastCostPaise = 0;
  let totalProjectedGrossProfitPaise = 0;
  let totalCustomerReceivedPaise = 0;
  let totalCustomerBalancePaise = 0;
  let totalRefundableCreditPaise = 0;
  let totalWarningsCount = 0;
  let criticalWarningsCount = 0;

  for (const p of projects) {
    totalRevisedContractPaise = assertSafePaise(
      totalRevisedContractPaise + p.revisedContractPaise,
      'port_rev_contract',
    );
    totalActualCostPaise = assertSafePaise(
      totalActualCostPaise + p.actualTotalCostPaise,
      'port_act',
    );
    totalOpenCommitmentsPaise = assertSafePaise(
      totalOpenCommitmentsPaise + p.remainingOpenCommitmentsPaise,
      'port_comm',
    );
    totalRemainingUncommittedEstimatePaise = assertSafePaise(
      totalRemainingUncommittedEstimatePaise + p.remainingUncommittedEstimatePaise,
      'port_rem',
    );
    totalForecastCostPaise = assertSafePaise(
      totalForecastCostPaise + p.forecastTotalCostPaise,
      'port_fcst',
    );
    totalProjectedGrossProfitPaise = assertSafePaise(
      totalProjectedGrossProfitPaise + p.projectedGrossProfitPaise,
      'port_gp',
    );
    totalCustomerReceivedPaise = assertSafePaise(
      totalCustomerReceivedPaise + p.customerPaymentsReceivedPaise,
      'port_recv',
    );
    totalCustomerBalancePaise = assertSafePaise(
      totalCustomerBalancePaise + p.customerOutstandingBalancePaise,
      'port_bal',
    );
    totalRefundableCreditPaise = assertSafePaise(
      totalRefundableCreditPaise + p.customerRefundableOverpaymentPaise,
      'port_ref',
    );
    totalWarningsCount += p.warnings.length;
    criticalWarningsCount += p.warnings.filter((w) => w.severity === 'critical').length;
  }

  return {
    projectCount: projects.length,
    totalRevisedContractPaise,
    totalActualCostPaise,
    totalOpenCommitmentsPaise,
    totalRemainingUncommittedEstimatePaise,
    totalForecastCostPaise,
    totalProjectedGrossProfitPaise,
    weightedGrossMarginBps:
      totalRevisedContractPaise > 0
        ? mulDivHalfUp(totalProjectedGrossProfitPaise, 10000, totalRevisedContractPaise)
        : null,
    totalCustomerReceivedPaise,
    totalCustomerBalancePaise,
    totalRefundableCreditPaise,
    totalWarningsCount,
    criticalWarningsCount,
  };
}
