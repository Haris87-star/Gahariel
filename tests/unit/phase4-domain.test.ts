import { describe, expect, it } from 'vitest';
import {
  calculatePortfolioProfitGuard,
  calculateProfitGuardMetrics,
  calculateScopeLockSettlement,
  canonicalizeForHash,
  DomainRuleError,
  isScopeLockTerminalState,
  mulDivHalfUp,
  sha256HexCanonical,
  summarizeMaterialRecoveries,
  validateScopeLockTransition,
  type ProfitGuardMetrics,
  type ScopeLockState,
} from '@gahariel/domain';

function createPrng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
}

describe('Phase 4 ScopeLock FSM, Settlement & Material Recovery Domain Engine', () => {
  it('enforces all 11-state transitions, role guards, stale contract blocks & terminal states', () => {
    expect(isScopeLockTerminalState('implemented')).toBe(true);
    expect(isScopeLockTerminalState('rejected')).toBe(true);
    expect(isScopeLockTerminalState('withdrawn')).toBe(true);
    expect(isScopeLockTerminalState('superseded')).toBe(true);
    expect(isScopeLockTerminalState('contractor_approved')).toBe(false);

    // Valid paths
    expect(() =>
      validateScopeLockTransition({
        fromState: 'draft',
        toState: 'submitted',
        actorRole: 'supervisor_engineer',
      }),
    ).not.toThrow();

    expect(() =>
      validateScopeLockTransition({
        fromState: 'submitted',
        toState: 'contractor_approved',
        actorRole: 'contractor_owner',
      }),
    ).not.toThrow();

    expect(() =>
      validateScopeLockTransition({
        fromState: 'contractor_approved',
        toState: 'customer_approved',
        actorRole: 'customer',
        isBaseVersionCurrent: true,
      }),
    ).not.toThrow();

    for (const target of ['clarification_requested', 'disputed', 'rejected'] as const) {
      expect(() =>
        validateScopeLockTransition({
          fromState: 'contractor_approved',
          toState: target,
          actorRole: 'customer',
        }),
      ).not.toThrow();
    }

    expect(() =>
      validateScopeLockTransition({
        fromState: 'customer_approved',
        toState: 'disputed',
        actorRole: 'customer',
      }),
    ).not.toThrow();

    expect(() =>
      validateScopeLockTransition({
        fromState: 'customer_approved',
        toState: 'implemented',
        actorRole: 'contractor_manager',
        isBaseVersionCurrent: true,
      }),
    ).not.toThrow();

    // Terminal state blocks
    const terminals: ScopeLockState[] = ['implemented', 'rejected', 'withdrawn', 'superseded'];
    for (const st of terminals) {
      expect(() =>
        validateScopeLockTransition({
          fromState: st,
          toState: 'draft',
          actorRole: 'contractor_owner',
        }),
      ).toThrowError(DomainRuleError);
    }

    // Invalid jump
    expect(() =>
      validateScopeLockTransition({
        fromState: 'draft',
        toState: 'implemented',
        actorRole: 'contractor_owner',
      }),
    ).toThrowError(/Invalid ScopeLock transition/);

    // Supervisor restrictions
    expect(() =>
      validateScopeLockTransition({
        fromState: 'submitted',
        toState: 'contractor_approved',
        actorRole: 'supervisor_engineer',
      }),
    ).toThrowError(/Supervisors/);

    // Customer cannot submit drafts or trigger implemented
    expect(() =>
      validateScopeLockTransition({
        fromState: 'draft',
        toState: 'submitted',
        actorRole: 'customer',
      }),
    ).toThrowError(/Customers may only/);

    expect(() =>
      validateScopeLockTransition({
        fromState: 'customer_approved',
        toState: 'implemented',
        actorRole: 'customer',
      }),
    ).toThrowError(/Customers may only/);

    // Customer cannot approve stale contract CR
    expect(() =>
      validateScopeLockTransition({
        fromState: 'contractor_approved',
        toState: 'customer_approved',
        actorRole: 'customer',
        isBaseVersionCurrent: false,
      }),
    ).toThrowError(/older contract version/);

    // Contractor cannot impersonate homeowner approval
    expect(() =>
      validateScopeLockTransition({
        fromState: 'contractor_approved',
        toState: 'customer_approved',
        actorRole: 'contractor_owner',
      }),
    ).toThrowError(/on behalf of the homeowner/);

    // Contractor cannot approve or implement stale contract CR
    expect(() =>
      validateScopeLockTransition({
        fromState: 'customer_approved',
        toState: 'implemented',
        actorRole: 'contractor_owner',
        isBaseVersionCurrent: false,
      }),
    ).toThrowError(/Rebase onto the latest version/);
  });

  it('calculates exact ScopeLock settlements across add_work, partial cancellation, and defect_rework', () => {
    // 1. Add work via itemized entries (auto-computes revisedWorkValuePaise when revised === original)
    const addRes = calculateScopeLockSettlement({
      changeType: 'add_work',
      originalWorkValuePaise: 0,
      revisedWorkValuePaise: 0,
      completedWorkValuePaise: 0,
      materialPurchasesPaise: 0,
      recoverableMaterialCreditPaise: 0,
      labourCommitmentsPaise: 0,
      demolitionReworkPaise: 0,
      additionalEligibleExpensesPaise: 0,
      taxDeltaPaise: 0,
      contractorInternalCostDeltaPaise: 0,
      items: [
        {
          action: 'add',
          description: 'Italian Marble Flooring Upgrade',
          unit: 'sqft',
          deltaQuantityMilli: 500_000, // 500 sqft
          unitRatePaise: 30_000, // Rs 300/sqft
          taxBps: 1800,
          estimatedInternalCostDeltaPaise: 11_000_000,
        },
      ],
    });
    // 500 * 300 = 150,000 Rs + 18% GST (27,000 Rs) = 177,000 Rs = 17,700,000 paise
    expect(addRes.netCustomerDeltaPaise).toBe(17_700_000);
    expect(addRes.contractorInternalCostDeltaPaise).toBe(11_000_000);
    expect(addRes.contractorProfitImpactPaise).toBe(6_700_000);

    // 2. Modify spec with explicit revisedWorkValuePaise
    const modRes = calculateScopeLockSettlement({
      changeType: 'modify_spec',
      originalWorkValuePaise: 10_000_000,
      revisedWorkValuePaise: 13_000_000,
      completedWorkValuePaise: 2_000_000,
      materialPurchasesPaise: 1_000_000,
      recoverableMaterialCreditPaise: 600_000,
      labourCommitmentsPaise: 0,
      demolitionReworkPaise: 500_000,
      additionalEligibleExpensesPaise: 200_000,
      taxDeltaPaise: 738_000,
      contractorInternalCostDeltaPaise: 2_800_000,
    });
    // workDelta=3,000,000 + nonRec=400,000 + demo=500,000 + add=200,000 = 4,100,000 + tax 738,000 = 4,838,000
    expect(modRes.netCustomerDeltaPaise).toBe(4_838_000);
    expect(modRes.nonRecoverableMaterialPaise).toBe(400_000);
    expect(modRes.remainingWorkValuePaise).toBe(11_000_000);

    // 3. Cancellation worked example: Rs 1,00,000 unstarted work cancelled, Rs 0 completed, Rs 40,000 bought, Rs 25,000 recoverable -> -Rs 85,000 net delta (zero auto penalty)
    const cancelUnstarted = calculateScopeLockSettlement({
      changeType: 'cancel_unstarted',
      originalWorkValuePaise: 10_000_000,
      revisedWorkValuePaise: 0,
      completedWorkValuePaise: 0,
      materialPurchasesPaise: 4_000_000,
      recoverableMaterialCreditPaise: 2_500_000,
      labourCommitmentsPaise: 0,
      demolitionReworkPaise: 0,
      additionalEligibleExpensesPaise: 0,
      taxDeltaPaise: 0,
      contractorInternalCostDeltaPaise: -8_000_000,
      items: [
        {
          action: 'cancel',
          description: 'Cancel Bathroom Upgrade Wing',
          unit: 'lump_sum',
          deltaQuantityMilli: -1000,
          unitRatePaise: 10_000_000,
          taxBps: 0,
          estimatedInternalCostDeltaPaise: -8_000_000,
        },
      ],
    });
    expect(cancelUnstarted.nonRecoverableMaterialPaise).toBe(1_500_000);
    expect(cancelUnstarted.revisedWorkValuePaise).toBe(1_500_000);
    expect(cancelUnstarted.netCustomerDeltaPaise).toBe(-8_500_000);
    expect(cancelUnstarted.remainingWorkValuePaise).toBe(10_000_000);

    // 4. Cancellation edge when originalWorkValuePaise is 0 (pure demolition settlement)
    const pureDemoCancel = calculateScopeLockSettlement({
      changeType: 'cancel_demolition',
      originalWorkValuePaise: 0,
      revisedWorkValuePaise: 0,
      completedWorkValuePaise: 0,
      materialPurchasesPaise: 0,
      recoverableMaterialCreditPaise: 0,
      labourCommitmentsPaise: 300_000,
      demolitionReworkPaise: 700_000,
      additionalEligibleExpensesPaise: 100_000,
      taxDeltaPaise: 0,
      contractorInternalCostDeltaPaise: 900_000,
    });
    expect(pureDemoCancel.netCustomerDeltaPaise).toBe(1_100_000);

    // 5. Defect rework defaults strictly to Rs 0 customer charge unless mixedScopeApproved
    const defectZero = calculateScopeLockSettlement({
      changeType: 'defect_rework',
      originalWorkValuePaise: 5_000_000,
      revisedWorkValuePaise: 6_000_000,
      completedWorkValuePaise: 5_000_000,
      materialPurchasesPaise: 500_000,
      recoverableMaterialCreditPaise: 0,
      labourCommitmentsPaise: 400_000,
      demolitionReworkPaise: 200_000,
      additionalEligibleExpensesPaise: 0,
      taxDeltaPaise: 180_000,
      contractorInternalCostDeltaPaise: 1_100_000,
    });
    expect(defectZero.netCustomerDeltaPaise).toBe(0);
    expect(defectZero.taxDeltaPaise).toBe(0);
    expect(defectZero.contractorProfitImpactPaise).toBe(-1_100_000);

    // Mixed-scope defect rework approved -> charges only explicit upgrade delta
    const defectMixed = calculateScopeLockSettlement({
      changeType: 'defect_rework',
      mixedScopeApproved: true,
      originalWorkValuePaise: 5_000_000,
      revisedWorkValuePaise: 6_500_000,
      completedWorkValuePaise: 5_000_000,
      materialPurchasesPaise: 0,
      recoverableMaterialCreditPaise: 0,
      labourCommitmentsPaise: 0,
      demolitionReworkPaise: 0,
      additionalEligibleExpensesPaise: 0,
      taxDeltaPaise: 0,
      contractorInternalCostDeltaPaise: 1_000_000,
    });
    expect(defectMixed.netCustomerDeltaPaise).toBe(1_500_000);

    // Error guards
    expect(() =>
      calculateScopeLockSettlement({
        changeType: 'cancel_partial',
        originalWorkValuePaise: 1_000_000,
        revisedWorkValuePaise: 0,
        completedWorkValuePaise: 500_000,
        materialPurchasesPaise: 100_000,
        recoverableMaterialCreditPaise: 200_000,
        labourCommitmentsPaise: 0,
        demolitionReworkPaise: 0,
        additionalEligibleExpensesPaise: 0,
        taxDeltaPaise: 0,
        contractorInternalCostDeltaPaise: 0,
      }),
    ).toThrowError(/exceed documented material purchases/);

    expect(() =>
      calculateScopeLockSettlement({
        changeType: 'cancel_partial',
        originalWorkValuePaise: 1_000_000,
        revisedWorkValuePaise: 0,
        completedWorkValuePaise: 1_500_000,
        materialPurchasesPaise: 0,
        recoverableMaterialCreditPaise: 0,
        labourCommitmentsPaise: 0,
        demolitionReworkPaise: 0,
        additionalEligibleExpensesPaise: 0,
        taxDeltaPaise: 0,
        contractorInternalCostDeltaPaise: 0,
      }),
    ).toThrowError(/cannot exceed original work value/);

    expect(() =>
      calculateScopeLockSettlement({
        changeType: 'cancel_unstarted',
        originalWorkValuePaise: 1_000_000,
        revisedWorkValuePaise: 0,
        completedWorkValuePaise: 0,
        materialPurchasesPaise: 0,
        recoverableMaterialCreditPaise: 0,
        labourCommitmentsPaise: 0,
        demolitionReworkPaise: 0,
        additionalEligibleExpensesPaise: 0,
        taxDeltaPaise: 0,
        contractorInternalCostDeltaPaise: 0,
        items: [
          {
            action: 'cancel',
            description: 'Bad positive cancel qty',
            unit: 'nos',
            deltaQuantityMilli: 2000,
            unitRatePaise: 10_000,
            taxBps: 0,
            estimatedInternalCostDeltaPaise: 0,
          },
        ],
      }),
    ).toThrowError(/positive delta quantity/);
  });

  it('summarizes material recoveries, deducts restocking charges, and produces deterministic canonical SHA-256 digests', async () => {
    const rec = summarizeMaterialRecoveries([
      {
        recoveryType: 'supplier_return',
        originalPurchasePaise: 4_000_000,
        estimatedRecoveryPaise: 3_000_000,
        verifiedRecoveryPaise: 2_800_000,
        restockingChargePaise: 300_000,
        status: 'verified',
      },
      {
        recoveryType: 'same_project_reuse',
        originalPurchasePaise: 1_000_000,
        estimatedRecoveryPaise: 500_000,
        verifiedRecoveryPaise: null,
        restockingChargePaise: 700_000, // net clamped to 0
        status: 'estimated',
      },
      {
        recoveryType: 'non_recoverable',
        originalPurchasePaise: 999_999,
        estimatedRecoveryPaise: 0,
        verifiedRecoveryPaise: null,
        restockingChargePaise: 0,
        status: 'cancelled',
      },
    ]);
    expect(rec.totalOriginalPurchasePaise).toBe(5_000_000);
    expect(rec.effectiveRecoveryCreditPaise).toBe(2_500_000);
    expect(rec.totalRestockingChargePaise).toBe(1_000_000);

    expect(() =>
      summarizeMaterialRecoveries([
        {
          recoveryType: 'supplier_return',
          originalPurchasePaise: 100_000,
          estimatedRecoveryPaise: 150_000,
          verifiedRecoveryPaise: null,
          restockingChargePaise: 0,
          status: 'estimated',
        },
      ]),
    ).toThrowError(/exceed original purchase/);

    const canonA = canonicalizeForHash({
      b: [2, { y: null, x: 1 }],
      a: 'hello',
      skipMe: undefined,
    });
    const canonB = canonicalizeForHash({
      a: 'hello',
      b: [2, { x: 1, y: null }],
    });
    expect(canonA).toBe(canonB);
    expect(await sha256HexCanonical({ b: 2, a: 1 })).toBe(await sha256HexCanonical({ a: 1, b: 2 }));
  });
});

describe('Phase 4 ProfitGuard Intelligence, All 14 Warnings, Portfolio & 10,000 Property Tests', () => {
  it('triggers every one of the 14 deterministic risk warnings accurately & separates commitments without double counting', () => {
    // Project 1 triggers overrun, negative margin, collections behind, unpaid bills & wages,
    // high commitments, pending CR upside+downside, stale CR, disputed CR, negative cashflow
    const criticalSite = calculateProfitGuardMetrics({
      projectId: 'prj_1',
      projectCode: 'P-1',
      projectName: 'Site Overrun',
      currentContractVersionId: 'cv_2',
      originalContractValuePaise: 10_000_000,
      implementedScopeLockDeltasPaise: [2_000_000],
      originalEstimatedBudgetPaise: 8_000_000,
      implementedScopeLockInternalCostDeltasPaise: [1_000_000],
      manualRemainingUncommittedPaise: null,
      minMarginWarningBps: 1200,
      varianceThresholdBps: 500,
      actualPaidExpensesPaise: 7_000_000,
      actualUnpaidExpensesPaise: 1_500_000,
      actualPaidWagesPaise: 1_000_000,
      actualUnpaidWagesPaise: 500_000,
      commitments: [
        {
          originalCommittedPaise: 8_000_000,
          incurredConsumedPaise: 1_500_000,
          status: 'partially_incurred',
        },
        { originalCommittedPaise: 500_000, incurredConsumedPaise: 500_000, status: 'fulfilled' },
        { originalCommittedPaise: 300_000, incurredConsumedPaise: 0, status: 'cancelled' },
      ],
      customerPaymentsReceivedPaise: 6_000_000,
      customerPendingPaymentsPaise: 1_000_000,
      pendingScopeLockRequests: [
        {
          state: 'contractor_approved',
          netCustomerDeltaPaise: 400_000,
          baseContractVersionId: 'cv_1',
        },
        { state: 'disputed', netCustomerDeltaPaise: -200_000, baseContractVersionId: 'cv_2' },
        {
          state: 'clarification_requested',
          netCustomerDeltaPaise: 0,
          baseContractVersionId: 'cv_2',
        },
        { state: 'implemented', netCustomerDeltaPaise: 999_999, baseContractVersionId: 'cv_1' },
      ],
    });

    // Revised contract = 12,000,000; revised budget = 9,000,000
    // Actual = 7,000,000 + 1,500,000 + 1,000,000 + 500,000 = 10,000,000
    // Open commitment remaining = 8,000,000 - 1,500,000 = 6,500,000
    // Budget residual = max(0, 9M - 10M - 6.5M) = 0 -> Forecast = 16,500,000 -> GP = -4,500,000
    // Budget Variance (revisedBudget - forecast) = 9M - 16.5M = -7.5M (negative = overrun!)
    expect(criticalSite.revisedContractPaise).toBe(12_000_000);
    expect(criticalSite.actualTotalCostPaise).toBe(10_000_000);
    expect(criticalSite.incurredLabourCostPaise).toBe(1_500_000);
    expect(criticalSite.actualCashOutflowPaise).toBe(8_000_000);
    expect(criticalSite.remainingOpenCommitmentsPaise).toBe(6_500_000);
    expect(criticalSite.remainingEstimateBasis).toBe('budget_residual');
    expect(criticalSite.forecastCompleteness).toBe('complete');
    expect(criticalSite.forecastTotalCostPaise).toBe(16_500_000);
    expect(criticalSite.budgetVariancePaise).toBe(-7_500_000);
    expect(criticalSite.projectedGrossProfitPaise).toBe(-4_500_000);
    expect(criticalSite.netOperatingCashMovementPaise).toBe(-2_000_000);
    expect(criticalSite.pendingScopeLockCount).toBe(3);
    expect(criticalSite.pendingScopeLockUpsidePaise).toBe(400_000);
    expect(criticalSite.pendingScopeLockDownsidePaise).toBe(200_000);

    const codes1 = new Set(criticalSite.warnings.map((w) => w.code));
    expect(codes1.has('COST_OVERRUN_ACTUAL')).toBe(true);
    expect(codes1.has('COST_OVERRUN_FORECAST')).toBe(true);
    expect(codes1.has('NEGATIVE_PROJECTED_MARGIN')).toBe(true);
    expect(codes1.has('UNBILLED_WORK_AHEAD_OF_COLLECTIONS')).toBe(true);
    expect(codes1.has('UNPAID_SUPPLIER_LIABILITIES')).toBe(true);
    expect(codes1.has('UNPAID_WORKER_WAGES')).toBe(true);
    expect(codes1.has('HIGH_OPEN_COMMITMENTS')).toBe(true);
    expect(codes1.has('PENDING_SCOPELOCK_APPROVALS')).toBe(true);
    expect(codes1.has('STALE_CONTRACT_CHANGE_REQUEST')).toBe(true);
    expect(codes1.has('DISPUTED_OR_CLARIFICATION_CR')).toBe(true);
    expect(codes1.has('NEGATIVE_OPERATING_CASHFLOW')).toBe(true);

    // Project 2: Absent budget baseline + manual remaining override -> 'partial' forecast, triggers LOW_PROJECTED_MARGIN, CUSTOMER_REFUND_OR_CREDIT_DUE, UNLINKED_BUDGET_BASELINE
    const secondSite = calculateProfitGuardMetrics({
      projectId: 'prj_2',
      projectCode: 'P-2',
      projectName: 'Site Low Margin & Refund',
      currentContractVersionId: null,
      originalContractValuePaise: 10_000_000,
      implementedScopeLockDeltasPaise: [],
      originalEstimatedBudgetPaise: null,
      budgetBaselineSource: 'missing',
      implementedScopeLockInternalCostDeltasPaise: [],
      manualRemainingUncommittedPaise: 4_500_000,
      minMarginWarningBps: 1500,
      varianceThresholdBps: 1000,
      actualPaidExpensesPaise: 5_000_000,
      actualUnpaidExpensesPaise: 0,
      actualPaidWagesPaise: 0,
      actualUnpaidWagesPaise: 0,
      commitments: [],
      customerPaymentsReceivedPaise: 11_000_000,
      customerPendingPaymentsPaise: 0,
      pendingScopeLockRequests: [],
    });
    expect(secondSite.remainingEstimateBasis).toBe('manual_estimate_override');
    expect(secondSite.forecastCompleteness).toBe('partial');
    expect(secondSite.budgetVariancePaise).toBeNull();
    expect(secondSite.projectedGrossProfitPaise).toBe(500_000);
    expect(secondSite.projectedGrossMarginBps).toBe(500); // 5.00% < 15.00%
    expect(secondSite.customerRefundableOverpaymentPaise).toBe(1_000_000);
    const codes2 = new Set(secondSite.warnings.map((w) => w.code));
    expect(codes2.has('LOW_PROJECTED_MARGIN')).toBe(true);
    expect(codes2.has('CUSTOMER_REFUND_OR_CREDIT_DUE')).toBe(true);
    expect(codes2.has('UNLINKED_BUDGET_BASELINE')).toBe(true);

    // Project 3: Absent baseline inferred (`budgetBaselineSource` omitted) -> incomplete forecast!
    const missingBudgetSite = calculateProfitGuardMetrics({
      projectId: 'prj_3',
      projectCode: 'P-3',
      projectName: 'Missing Estimate Site',
      currentContractVersionId: null,
      originalContractValuePaise: 10_000_000,
      implementedScopeLockDeltasPaise: [],
      originalEstimatedBudgetPaise: null,
      implementedScopeLockInternalCostDeltasPaise: [],
      manualRemainingUncommittedPaise: null,
      minMarginWarningBps: 1000,
      varianceThresholdBps: 1000,
      actualPaidExpensesPaise: 1_000_000,
      actualUnpaidExpensesPaise: 0,
      wageEntries: [],
      commitments: [],
      customerPaymentsReceivedPaise: 2_000_000,
      customerPendingPaymentsPaise: 0,
      pendingScopeLockRequests: [],
    });
    expect(missingBudgetSite.budgetBaselineSource).toBe('missing');
    expect(missingBudgetSite.forecastCompleteness).toBe('incomplete');
    expect(missingBudgetSite.forecastTotalCostPaise).toBeNull();
    expect(missingBudgetSite.projectedGrossProfitPaise).toBeNull();
    expect(missingBudgetSite.projectedGrossMarginBps).toBeNull();
    expect(missingBudgetSite.budgetVariancePaise).toBeNull();
    expect(missingBudgetSite.warnings.some((w) => w.code === 'UNLINKED_BUDGET_BASELINE')).toBe(
      true,
    );
    expect(missingBudgetSite.warnings.some((w) => w.code === 'LOW_PROJECTED_MARGIN')).toBe(false);

    // Explicitly confirmed zero-cost baseline (`0` saved by contractor) -> complete forecast!
    const confirmedZeroBudget = calculateProfitGuardMetrics({
      projectId: 'prj_zero',
      projectCode: 'P-Z',
      projectName: 'Confirmed Zero Estimate',
      currentContractVersionId: null,
      originalContractValuePaise: 0,
      implementedScopeLockDeltasPaise: [],
      originalEstimatedBudgetPaise: 0,
      budgetBaselineSource: 'confirmed_budget',
      implementedScopeLockInternalCostDeltasPaise: [],
      manualRemainingUncommittedPaise: null,
      minMarginWarningBps: 1000,
      varianceThresholdBps: 1000,
      actualPaidExpensesPaise: 0,
      actualUnpaidExpensesPaise: 0,
      wageEntries: [],
      commitments: [],
      customerPaymentsReceivedPaise: 0,
      customerPendingPaymentsPaise: 0,
      pendingScopeLockRequests: [],
    });
    expect(confirmedZeroBudget.forecastCompleteness).toBe('complete');
    expect(confirmedZeroBudget.forecastTotalCostPaise).toBe(0);
    expect(confirmedZeroBudget.projectedGrossProfitPaise).toBe(0);
    expect(confirmedZeroBudget.projectedGrossMarginBps).toBeNull(); // 0 contract
    expect(confirmedZeroBudget.warnings.some((w) => w.code === 'UNLINKED_BUDGET_BASELINE')).toBe(
      false,
    );

    // Portfolio rollup excludes incomplete sites from projected profit & weighted margin denominator!
    const portfolio = calculatePortfolioProfitGuard([criticalSite, secondSite, missingBudgetSite]);
    expect(portfolio.projectCount).toBe(3);
    expect(portfolio.completeForecastCount).toBe(1);
    expect(portfolio.partialForecastCount).toBe(1);
    expect(portfolio.incompleteForecastCount).toBe(1);
    expect(portfolio.portfolioForecastCompleteness).toBe('partial');
    expect(portfolio.totalRevisedContractPaise).toBe(32_000_000);
    expect(portfolio.totalForecastedContractPaise).toBe(22_000_000);
    expect(portfolio.totalProjectedGrossProfitPaise).toBe(-4_000_000);
    expect(portfolio.weightedGrossMarginBps).toBe(mulDivHalfUp(-4_000_000, 10000, 22_000_000));

    const onlyIncomplete = calculatePortfolioProfitGuard([missingBudgetSite]);
    expect(onlyIncomplete.portfolioForecastCompleteness).toBe('incomplete');
    expect(onlyIncomplete.totalProjectedGrossProfitPaise).toBeNull();
    expect(onlyIncomplete.totalForecastCostPaise).toBeNull();
    expect(onlyIncomplete.weightedGrossMarginBps).toBeNull();

    const emptyPortfolio = calculatePortfolioProfitGuard([]);
    expect(emptyPortfolio.weightedGrossMarginBps).toBeNull();
  });

  it('keeps worker advances > earned wages strictly out of incurred labour cost, reconciles subsequent accrual, and blocks cross-worker netting & silent clamping', () => {
    // Stage 1: Earned Rs 3,000 (300,000p), Cash Advance Rs 5,000 (500,000p)
    const stage1 = calculateProfitGuardMetrics({
      projectId: 'prj_adv',
      projectCode: 'ADV-1',
      projectName: 'Advance Accounting Site',
      currentContractVersionId: 'cv_1',
      originalContractValuePaise: 5_000_000,
      implementedScopeLockDeltasPaise: [],
      originalEstimatedBudgetPaise: 3_500_000,
      budgetBaselineSource: 'confirmed_budget',
      implementedScopeLockInternalCostDeltasPaise: [],
      manualRemainingUncommittedPaise: null,
      minMarginWarningBps: 1000,
      varianceThresholdBps: 1000,
      actualPaidExpensesPaise: 0,
      actualUnpaidExpensesPaise: 0,
      wageEntries: [
        { workerId: 'wrk_1', entryType: 'accrual', amountPaise: 300_000 },
        { workerId: 'wrk_1', entryType: 'advance', amountPaise: 500_000 },
      ],
      commitments: [],
      customerPaymentsReceivedPaise: 0,
      customerPendingPaymentsPaise: 0,
      pendingScopeLockRequests: [],
    });
    expect(stage1.incurredLabourCostPaise).toBe(300_000); // Rs 3,000
    expect(stage1.actualWagesTotalPaise).toBe(300_000);
    expect(stage1.actualTotalCostPaise).toBe(300_000);
    expect(stage1.actualPaidWagesPaise).toBe(500_000); // Rs 5,000 cash paid
    expect(stage1.actualCashOutflowPaise).toBe(500_000);
    expect(stage1.unadjustedWorkerAdvancesPaise).toBe(200_000); // Rs 2,000 advance
    expect(stage1.actualUnpaidWagesPaise).toBe(0);
    expect(stage1.netOperatingCashMovementPaise).toBe(-500_000);

    // Stage 2: Worker earns another Rs 2,000 (+200,000p) with zero additional cash payment
    const stage2 = calculateProfitGuardMetrics({
      projectId: 'prj_adv',
      projectCode: 'ADV-1',
      projectName: 'Advance Accounting Site',
      currentContractVersionId: 'cv_1',
      originalContractValuePaise: 5_000_000,
      implementedScopeLockDeltasPaise: [],
      originalEstimatedBudgetPaise: 3_500_000,
      budgetBaselineSource: 'confirmed_budget',
      implementedScopeLockInternalCostDeltasPaise: [],
      manualRemainingUncommittedPaise: null,
      minMarginWarningBps: 1000,
      varianceThresholdBps: 1000,
      actualPaidExpensesPaise: 0,
      actualUnpaidExpensesPaise: 0,
      wageEntries: [
        { workerId: 'wrk_1', entryType: 'accrual', amountPaise: 300_000 },
        { workerId: 'wrk_1', entryType: 'advance', amountPaise: 500_000 },
        { workerId: 'wrk_1', entryType: 'accrual', amountPaise: 200_000 },
      ],
      commitments: [],
      customerPaymentsReceivedPaise: 0,
      customerPendingPaymentsPaise: 0,
      pendingScopeLockRequests: [],
    });
    expect(stage2.incurredLabourCostPaise).toBe(500_000); // Rs 5,000
    expect(stage2.actualCashOutflowPaise).toBe(500_000); // No new payment fabricated
    expect(stage2.unadjustedWorkerAdvancesPaise).toBe(0);
    expect(stage2.actualUnpaidWagesPaise).toBe(0);

    // Multi-worker: wrk_A advance Rs 2,000 NEVER nets against wrk_B unpaid wages Rs 3,000
    const multiWorker = calculateProfitGuardMetrics({
      projectId: 'prj_mw',
      projectCode: 'MW-1',
      projectName: 'Multi Worker Site',
      currentContractVersionId: null,
      originalContractValuePaise: 5_000_000,
      implementedScopeLockDeltasPaise: [],
      originalEstimatedBudgetPaise: 3_500_000,
      budgetBaselineSource: 'confirmed_budget',
      implementedScopeLockInternalCostDeltasPaise: [],
      manualRemainingUncommittedPaise: null,
      minMarginWarningBps: 1000,
      varianceThresholdBps: 1000,
      actualPaidExpensesPaise: 0,
      actualUnpaidExpensesPaise: 0,
      wageEntries: [
        { workerId: 'wrk_A', entryType: 'accrual', amountPaise: 300_000 },
        { workerId: 'wrk_A', entryType: 'advance', amountPaise: 500_000 },
        { workerId: 'wrk_B', entryType: 'accrual', amountPaise: 400_000 },
        { workerId: 'wrk_B', entryType: 'payout', amountPaise: 100_000 },
      ],
      commitments: [],
      customerPaymentsReceivedPaise: 0,
      customerPendingPaymentsPaise: 0,
      pendingScopeLockRequests: [],
    });
    expect(multiWorker.incurredLabourCostPaise).toBe(700_000);
    expect(multiWorker.actualPaidWagesPaise).toBe(600_000);
    expect(multiWorker.actualUnpaidWagesPaise).toBe(300_000);
    expect(multiWorker.unadjustedWorkerAdvancesPaise).toBe(200_000);

    // Strict authoritative validation guards (no silent clamping!)
    expect(() =>
      calculateProfitGuardMetrics({
        projectId: 'p',
        projectCode: 'P',
        projectName: 'Bad Negative Contract',
        currentContractVersionId: null,
        originalContractValuePaise: -100,
        implementedScopeLockDeltasPaise: [],
        originalEstimatedBudgetPaise: 0,
        implementedScopeLockInternalCostDeltasPaise: [],
        manualRemainingUncommittedPaise: null,
        minMarginWarningBps: 1000,
        varianceThresholdBps: 1000,
        actualPaidExpensesPaise: 0,
        actualUnpaidExpensesPaise: 0,
        commitments: [],
        customerPaymentsReceivedPaise: 0,
        customerPendingPaymentsPaise: 0,
        pendingScopeLockRequests: [],
      }),
    ).toThrow(DomainRuleError);

    expect(() =>
      calculateProfitGuardMetrics({
        projectId: 'p',
        projectCode: 'P',
        projectName: 'Missing Budget Mismatch',
        currentContractVersionId: null,
        originalContractValuePaise: 0,
        implementedScopeLockDeltasPaise: [],
        originalEstimatedBudgetPaise: null,
        budgetBaselineSource: 'confirmed_budget',
        implementedScopeLockInternalCostDeltasPaise: [],
        manualRemainingUncommittedPaise: null,
        minMarginWarningBps: 1000,
        varianceThresholdBps: 1000,
        actualPaidExpensesPaise: 0,
        actualUnpaidExpensesPaise: 0,
        commitments: [],
        customerPaymentsReceivedPaise: 0,
        customerPendingPaymentsPaise: 0,
        pendingScopeLockRequests: [],
      }),
    ).toThrow(DomainRuleError);

    expect(() =>
      calculateProfitGuardMetrics({
        projectId: 'p',
        projectCode: 'P',
        projectName: 'Ambiguous Missing Baseline',
        currentContractVersionId: null,
        originalContractValuePaise: 0,
        implementedScopeLockDeltasPaise: [],
        originalEstimatedBudgetPaise: 100,
        budgetBaselineSource: 'missing',
        implementedScopeLockInternalCostDeltasPaise: [],
        manualRemainingUncommittedPaise: null,
        minMarginWarningBps: 1000,
        varianceThresholdBps: 1000,
        actualPaidExpensesPaise: 0,
        actualUnpaidExpensesPaise: 0,
        commitments: [],
        customerPaymentsReceivedPaise: 0,
        customerPendingPaymentsPaise: 0,
        pendingScopeLockRequests: [],
      }),
    ).toThrow(DomainRuleError);

    expect(() =>
      calculateProfitGuardMetrics({
        projectId: 'p',
        projectCode: 'P',
        projectName: 'Mismatch Wage Equation',
        currentContractVersionId: null,
        originalContractValuePaise: 0,
        implementedScopeLockDeltasPaise: [],
        originalEstimatedBudgetPaise: 0,
        implementedScopeLockInternalCostDeltasPaise: [],
        manualRemainingUncommittedPaise: null,
        minMarginWarningBps: 1000,
        varianceThresholdBps: 1000,
        actualPaidExpensesPaise: 0,
        actualUnpaidExpensesPaise: 0,
        actualPaidWagesPaise: 500_000,
        actualUnpaidWagesPaise: 100_000,
        unadjustedWorkerAdvancesPaise: 0,
        incurredLabourCostPaise: 200_000,
        commitments: [],
        customerPaymentsReceivedPaise: 0,
        customerPendingPaymentsPaise: 0,
        pendingScopeLockRequests: [],
      }),
    ).toThrow(DomainRuleError);

    expect(() =>
      calculateProfitGuardMetrics({
        projectId: 'p',
        projectCode: 'P',
        projectName: 'Commitment Exceeded',
        currentContractVersionId: null,
        originalContractValuePaise: 0,
        implementedScopeLockDeltasPaise: [],
        originalEstimatedBudgetPaise: 0,
        implementedScopeLockInternalCostDeltasPaise: [],
        manualRemainingUncommittedPaise: null,
        minMarginWarningBps: 1000,
        varianceThresholdBps: 1000,
        actualPaidExpensesPaise: 0,
        actualUnpaidExpensesPaise: 0,
        commitments: [
          { originalCommittedPaise: 100_000, incurredConsumedPaise: 150_000, status: 'open' },
        ],
        customerPaymentsReceivedPaise: 0,
        customerPendingPaymentsPaise: 0,
        pendingScopeLockRequests: [],
      }),
    ).toThrow(DomainRuleError);
  });

  it('satisfies AC-PG-01 & ScopeLock mathematical invariants across 10,000 reproducible randomized scenarios', () => {
    const rand = createPrng(20261203);
    const resultsForRollup: ProfitGuardMetrics[] = [];

    for (let i = 0; i < 10_000; i += 1) {
      const origContract = Math.floor(rand() * 200_000_000) + 20_000_000;
      const crDelta = Math.floor((rand() - 0.35) * 30_000_000);
      const origBudget = Math.floor(rand() * 160_000_000) + 20_000_000;
      const crCostDelta = Math.max(-origBudget, Math.floor(crDelta / 2));
      const paidExp = Math.floor(rand() * 90_000_000);
      const unpaidExp = Math.floor(rand() * 25_000_000);
      const earnedA = Math.floor(rand() * 30_000_000);
      const paidA = Math.floor(rand() * 35_000_000);
      const earnedB = Math.floor(rand() * 20_000_000);
      const paidB = Math.floor(rand() * 15_000_000);
      const commOrig = Math.floor(rand() * 50_000_000) + 1;
      const commConsumed = Math.floor(rand() * commOrig);
      const recv = Math.floor(rand() * 180_000_000);
      const manualRem = rand() > 0.7 ? Math.floor(rand() * 30_000_000) : null;

      const metrics = calculateProfitGuardMetrics({
        projectId: `p_${i}`,
        projectCode: `P-${i}`,
        projectName: `Project ${i}`,
        currentContractVersionId: 'cv_1',
        originalContractValuePaise: origContract,
        implementedScopeLockDeltasPaise: [crDelta],
        originalEstimatedBudgetPaise: origBudget,
        budgetBaselineSource: 'confirmed_budget',
        implementedScopeLockInternalCostDeltasPaise: [crCostDelta],
        manualRemainingUncommittedPaise: manualRem,
        minMarginWarningBps: 1000,
        varianceThresholdBps: 1000,
        actualPaidExpensesPaise: paidExp,
        actualUnpaidExpensesPaise: unpaidExp,
        wageEntries: [
          { workerId: 'wA', entryType: 'accrual', amountPaise: earnedA },
          { workerId: 'wA', entryType: 'advance', amountPaise: paidA },
          { workerId: 'wB', entryType: 'accrual', amountPaise: earnedB },
          { workerId: 'wB', entryType: 'payout', amountPaise: paidB },
        ],
        commitments: [
          {
            originalCommittedPaise: commOrig,
            incurredConsumedPaise: commConsumed,
            status: commConsumed > 0 ? 'partially_incurred' : 'open',
          },
        ],
        customerPaymentsReceivedPaise: recv,
        customerPendingPaymentsPaise: 0,
        pendingScopeLockRequests: [],
      });

      expect(Number.isSafeInteger(metrics.revisedContractPaise)).toBe(true);
      expect(Number.isSafeInteger(metrics.forecastTotalCostPaise)).toBe(true);
      expect(Number.isSafeInteger(metrics.projectedGrossProfitPaise)).toBe(true);
      expect(metrics.incurredLabourCostPaise).toBe(earnedA + earnedB);
      expect(metrics.actualPaidWagesPaise).toBe(paidA + paidB);
      expect(metrics.actualTotalCostPaise).toBe(paidExp + unpaidExp + earnedA + earnedB);
      expect(metrics.actualCashOutflowPaise).toBe(paidExp + paidA + paidB);
      expect(metrics.actualUnpaidWagesPaise - metrics.unadjustedWorkerAdvancesPaise).toBe(
        earnedA + earnedB - (paidA + paidB),
      );
      expect(metrics.remainingOpenCommitmentsPaise).toBe(commOrig - commConsumed);
      expect(metrics.forecastTotalCostPaise).toBe(
        metrics.actualTotalCostPaise +
          metrics.remainingOpenCommitmentsPaise +
          (metrics.remainingUncommittedEstimatePaise ?? 0),
      );
      expect(metrics.budgetVariancePaise).toBe(
        (metrics.revisedEstimatedBudgetPaise ?? 0) - (metrics.forecastTotalCostPaise ?? 0),
      );
      expect(metrics.projectedGrossProfitPaise).toBe(
        metrics.revisedContractPaise - (metrics.forecastTotalCostPaise ?? 0),
      );
      expect(
        metrics.customerOutstandingBalancePaise + metrics.customerRefundableOverpaymentPaise,
      ).toBe(Math.abs(metrics.revisedContractPaise - recv));

      // Randomized ScopeLock cancellation invariant (no auto penalty; recoverable <= purchase)
      const matPurchase = Math.floor(rand() * 10_000_000);
      const matRec = Math.floor(rand() * (matPurchase + 1));
      const origWork = Math.floor(rand() * 20_000_000) + 1;
      const doneWork = Math.floor(rand() * (origWork + 1));
      const settle = calculateScopeLockSettlement({
        changeType: i % 2 === 0 ? 'cancel_partial' : 'add_work',
        originalWorkValuePaise: origWork,
        revisedWorkValuePaise: origWork + Math.floor(rand() * 5_000_000),
        completedWorkValuePaise: doneWork,
        materialPurchasesPaise: matPurchase,
        recoverableMaterialCreditPaise: matRec,
        labourCommitmentsPaise: 100_000,
        demolitionReworkPaise: 50_000,
        additionalEligibleExpensesPaise: 25_000,
        taxDeltaPaise: 0,
        contractorInternalCostDeltaPaise: 200_000,
      });
      expect(Number.isSafeInteger(settle.netCustomerDeltaPaise)).toBe(true);
      expect(settle.nonRecoverableMaterialPaise).toBe(matPurchase - matRec);

      if (i < 50) {
        resultsForRollup.push(metrics);
      }
    }

    const portfolio = calculatePortfolioProfitGuard(resultsForRollup);
    expect(portfolio.projectCount).toBe(50);
    expect(portfolio.completeForecastCount).toBe(50);
    expect(Number.isSafeInteger(portfolio.totalProjectedGrossProfitPaise)).toBe(true);
    expect(portfolio.weightedGrossMarginBps).toBe(
      portfolio.totalRevisedContractPaise > 0 && portfolio.totalProjectedGrossProfitPaise !== null
        ? mulDivHalfUp(
            portfolio.totalProjectedGrossProfitPaise,
            10000,
            portfolio.totalRevisedContractPaise,
          )
        : null,
    );
  });
});
