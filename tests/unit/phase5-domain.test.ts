import { describe, expect, it } from 'vitest';
import {
  assertCompetitiveBidTransition,
  assertStageInvoiceAllocationWithinContract,
  buildCustomerFinancialSummary,
  calculateCompetitiveBidEconomics,
  calculateLeadConnectMetrics,
  calculateStageInvoiceTotal,
  computeDailySiteWorkQuantities,
  DomainRuleError,
  normalizePublicBusinessSlug,
} from '@gahariel/domain';

describe('Phase 5 ClientConnect & LeadConnect Domain Engine', () => {
  it('computes customer PayTrack summary without blending pending payments, refunds, or inflating contract with stage requests', () => {
    const summary = buildCustomerFinancialSummary({
      originalContractValuePaise: 50_000_000, // ₹5,00,000
      revisedContractValuePaise: 53_000_000, // ₹5,30,000 after +₹30,000 CR
      proposedScopeLockCreditsPaise: 2_500_000, // ₹25,000 proposed CR credit
      invoices: [
        { id: 'inv_1', totalPaise: 10_000_000, status: 'issued' }, // ₹1,00,000
        { id: 'inv_2', totalPaise: 5_000_000, status: 'draft' },
        { id: 'inv_3', totalPaise: 2_000_000, status: 'void' },
      ],
      payments: [
        {
          direction: 'customer_payment',
          status: 'confirmed',
          amountPaise: 20_000_000, // ₹2,00,000 total paid
          invoiceId: null,
        },
        {
          direction: 'customer_payment',
          status: 'confirmed',
          amountPaise: 4_000_000, // Wait let's test allocated ₹40,000 specifically below
          invoiceId: 'inv_1',
        },
        {
          direction: 'customer_payment',
          status: 'pending', // Customer-reported external payment awaiting verification
          amountPaise: 2_500_000, // ₹25,000
          invoiceId: null,
        },
      ],
    });

    expect(summary.originalContractValuePaise).toBe(50_000_000);
    expect(summary.implementedChangesDeltaPaise).toBe(3_000_000);
    expect(summary.revisedContractValuePaise).toBe(53_000_000);
    expect(summary.confirmedPaymentsPaise).toBe(24_000_000);
    expect(summary.pendingReportedPaymentsPaise).toBe(2_500_000);
    expect(summary.netPaymentsReceivedPaise).toBe(24_000_000);
    expect(summary.outstandingBalancePaise).toBe(29_000_000);
    expect(summary.proposedScopeLockCreditsPaise).toBe(2_500_000);
    expect(summary.stageRequestsIssuedTotalPaise).toBe(10_000_000);
    expect(summary.stageRequestsRemainingDuePaise).toBe(6_000_000);

    const inv1 = summary.invoiceAllocations.find((i) => i.id === 'inv_1');
    expect(inv1?.allocatedPaidPaise).toBe(4_000_000);
    expect(inv1?.remainingDuePaise).toBe(6_000_000);
    expect(inv1?.derivedStatus).toBe('partially_paid');
  });

  it('prevents stage payment requests from exceeding current agreed contract value without variance note', () => {
    expect(() =>
      assertStageInvoiceAllocationWithinContract({
        agreedContractValuePaise: 50_000_000,
        existingActiveInvoicesTotalPaise: 40_000_000,
        newInvoiceTotalPaise: 15_000_000,
      }),
    ).toThrow(DomainRuleError);

    expect(() =>
      assertStageInvoiceAllocationWithinContract({
        agreedContractValuePaise: 50_000_000,
        existingActiveInvoicesTotalPaise: 40_000_000,
        newInvoiceTotalPaise: 15_000_000,
        varianceOverrideNote: 'Pending ScopeLock extra floor slab',
      }),
    ).toThrow(DomainRuleError);

    const invTotals = calculateStageInvoiceTotal(10_000_000, 1800);
    expect(invTotals).toEqual({
      amountPaise: 10_000_000,
      taxPaise: 1_800_000,
      totalPaise: 11_800_000,
    });
  });

  it('rejects negative financial inputs cleanly', () => {
    expect(() =>
      buildCustomerFinancialSummary({
        originalContractValuePaise: -100,
        revisedContractValuePaise: 0,
        payments: [],
        invoices: [],
      }),
    ).toThrow(DomainRuleError);

    expect(() => calculateStageInvoiceTotal(0, 0)).toThrow(DomainRuleError);
    expect(() =>
      buildCustomerFinancialSummary({
        originalContractValuePaise: 0,
        revisedContractValuePaise: 0,
        proposedScopeLockCreditsPaise: -1,
        payments: [],
        invoices: [],
      }),
    ).toThrow(DomainRuleError);
    expect(() =>
      buildCustomerFinancialSummary({
        originalContractValuePaise: 0,
        revisedContractValuePaise: 0,
        payments: [],
        invoices: [{ id: 'neg', totalPaise: -10, status: 'issued' }],
      }),
    ).toThrow(DomainRuleError);
  });

  it('derives paid and issued stage invoice statuses cleanly across allocated payments', () => {
    const summary = buildCustomerFinancialSummary({
      originalContractValuePaise: 30_000_000,
      revisedContractValuePaise: 30_000_000,
      invoices: [
        { id: 'inv_paid', totalPaise: 5_000_000, status: 'issued' },
        { id: 'inv_unpaid', totalPaise: 5_000_000, status: 'issued' },
      ],
      payments: [
        {
          direction: 'customer_payment',
          status: 'confirmed',
          amountPaise: 5_000_000,
          invoiceId: 'inv_paid',
        },
      ],
    });
    expect(summary.invoiceAllocations[0]?.derivedStatus).toBe('paid');
    expect(summary.invoiceAllocations[1]?.derivedStatus).toBe('issued');
    expect(summary.stageRequestsRemainingDuePaise).toBe(5_000_000);
  });

  it('computes honest LeadConnect funnel metrics excluding spam & archived rows and guarding small N', () => {
    const smallSample = calculateLeadConnectMetrics([
      { workflowStatus: 'new', hasQuotationLink: false },
      { workflowStatus: 'converted', hasQuotationLink: true },
    ]);
    expect(smallSample.conversionRateBps).toBeNull();

    const meaningful = calculateLeadConnectMetrics([
      { workflowStatus: 'new', hasQuotationLink: false },
      { workflowStatus: 'contacted', hasQuotationLink: false },
      { workflowStatus: 'under_discussion', hasQuotationLink: true },
      { workflowStatus: 'quoted', hasQuotationLink: true },
      { workflowStatus: 'converted', hasQuotationLink: true },
      { workflowStatus: 'closed_unsuccessful', hasQuotationLink: false },
      { workflowStatus: 'spam', hasQuotationLink: true },
      { workflowStatus: 'archived', hasQuotationLink: false },
    ]);
    expect(meaningful.eligibleCount).toBe(6);
    expect(meaningful.followUpDueCount).toBe(2);
    expect(meaningful.quotedCount).toBe(1);
    expect(meaningful.convertedCount).toBe(1);
    expect(meaningful.quotationLinkedCount).toBe(3); // spam excluded!
    expect(meaningful.conversionRateBps).toBe(1667);
  });

  it('normalizes business slugs and rejects reserved platform paths', () => {
    expect(normalizePublicBusinessSlug('  Sahyadri Civil Works! ')).toBe('sahyadri-civil-works');
    expect(() => normalizePublicBusinessSlug('admin')).toThrow(DomainRuleError);
    expect(() => normalizePublicBusinessSlug('about')).toThrow(DomainRuleError);
    expect(() => normalizePublicBusinessSlug('a')).toThrow(DomainRuleError);
  });

  it('computes competitive bid break-even, contingency margins, below-cost warnings, and bid FSM rules', () => {
    const profitableBid = calculateCompetitiveBidEconomics({
      items: [
        {
          quantityMilli: 1_000_000,
          unitRatePaise: 50_000,
          estimatedCostRatePaise: 38_000,
          taxBps: 1800,
        },
      ],
      contingencyPaise: 2_000_000, // ₹20,000
      discountPaise: 0,
      taxMode: 'exclusive_flat',
      flatTaxBps: 1800,
    });
    expect(profitableBid.subtotalPaise).toBe(50_000_000);
    expect(profitableBid.taxPaise).toBe(9_000_000);
    expect(profitableBid.totalPaise).toBe(59_000_000);
    expect(profitableBid.breakEvenPaise).toBe(40_000_000); // 380k + 20k contingency
    expect(profitableBid.estimatedMarginPaise).toBe(10_000_000);
    expect(profitableBid.estimatedMarginBps).toBe(2000);
    expect(profitableBid.isBelowCost).toBe(false);

    const belowCostBid = calculateCompetitiveBidEconomics({
      items: [
        {
          quantityMilli: 1_000_000,
          unitRatePaise: 30_000,
          estimatedCostRatePaise: 32_000,
          taxBps: 0,
        },
      ],
      contingencyPaise: 500_000,
      discountPaise: 0,
      taxMode: 'none',
      flatTaxBps: 0,
    });
    expect(belowCostBid.isBelowCost).toBe(true);
    expect(belowCostBid.estimatedMarginPaise).toBe(-2_500_000);
    expect(belowCostBid.estimatedMarginBps).toBeLessThan(0);

    const zeroSubtotalBid = calculateCompetitiveBidEconomics({
      items: [
        {
          quantityMilli: 1_000_000,
          unitRatePaise: 0,
          estimatedCostRatePaise: 0,
          taxBps: 0,
        },
      ],
      taxMode: 'none',
      flatTaxBps: 0,
    });
    expect(zeroSubtotalBid.estimatedMarginBps).toBe(0);

    expect(() =>
      calculateCompetitiveBidEconomics({
        items: [],
        contingencyPaise: -1,
        taxMode: 'none',
        flatTaxBps: 0,
      }),
    ).toThrow(DomainRuleError);

    expect(() => assertCompetitiveBidTransition('draft', 'submitted')).toThrow(DomainRuleError);
    expect(() => assertCompetitiveBidTransition('draft', 'prepared')).not.toThrow();
    expect(() => assertCompetitiveBidTransition('prepared', 'submitted')).not.toThrow();
    expect(() => assertCompetitiveBidTransition('submitted', 'won')).not.toThrow();
    expect(() => assertCompetitiveBidTransition('won', 'draft')).toThrow(DomainRuleError);
  });

  it('computes non-negative daily monitoring quantities without fabricating missing baselines', () => {
    expect(
      computeDailySiteWorkQuantities({
        plannedWorkQtyMilli: 100_000,
        reportedCompletedQtyMilli: 65_000,
      }),
    ).toEqual({
      plannedWorkQtyMilli: 100_000,
      reportedCompletedQtyMilli: 65_000,
      remainingWorkQtyMilli: 35_000,
      overReported: false,
    });
    expect(
      computeDailySiteWorkQuantities({
        plannedWorkQtyMilli: 100_000,
        reportedCompletedQtyMilli: 120_000,
      }),
    ).toEqual({
      plannedWorkQtyMilli: 100_000,
      reportedCompletedQtyMilli: 120_000,
      remainingWorkQtyMilli: 0,
      overReported: true,
    });
    expect(
      computeDailySiteWorkQuantities({
        plannedWorkQtyMilli: null,
        reportedCompletedQtyMilli: 10_000,
      }),
    ).toEqual({
      plannedWorkQtyMilli: null,
      reportedCompletedQtyMilli: 10_000,
      remainingWorkQtyMilli: null,
      overReported: false,
    });
    expect(() => computeDailySiteWorkQuantities({ plannedWorkQtyMilli: -1 })).toThrow(
      DomainRuleError,
    );
    expect(() => computeDailySiteWorkQuantities({ reportedCompletedQtyMilli: -1 })).toThrow(
      DomainRuleError,
    );
  });
});
