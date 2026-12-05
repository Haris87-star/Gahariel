import { describe, expect, it } from 'vitest';
import {
  assertSafePaise,
  calculateProjectProgress,
  calculateQuotationTotals,
  calculateWageAccrualPaise,
  DomainRuleError,
  FinancialOverflowError,
  formatIndiaDate,
  formatInrFromPaise,
  mulDivHalfUp,
  resolveShiftUnitsMilli,
  summarizeContractorFinances,
  summarizeProjectPayments,
  summarizeWorkerWages,
} from '@gahariel/domain';
import { MAX_ABS_PAISE } from '@gahariel/schemas';

describe('ProfitGuard exact integer & INR formatting helpers', () => {
  it('formats paise in en-IN Indian numbering conventions without float drift', () => {
    expect(formatInrFromPaise(0)).toBe('₹0');
    expect(formatInrFromPaise(350_000)).toBe('₹3,500');
    expect(formatInrFromPaise(1_250_050)).toBe('₹12,500.50');
    expect(formatInrFromPaise(45_00_00_000)).toBe('₹45,00,000');
    expect(formatInrFromPaise(-32_00_000)).toBe('-₹32,000');
    expect(formatInrFromPaise(48_50_000, { showSign: true })).toBe('+₹48,500');
    expect(formatInrFromPaise(350_000, { showPaise: true })).toBe('₹3,500.00');
  });

  it('computes exact BigInt mulDivHalfUp with half-away-from-zero rounding', () => {
    expect(mulDivHalfUp(10_500, 35_000, 1000)).toBe(367_500);
    expect(mulDivHalfUp(5, 1, 2)).toBe(3);
    expect(mulDivHalfUp(-5, 1, 2)).toBe(-3);
    expect(mulDivHalfUp(10_005, 1800, 10_000)).toBe(1801);
  });

  it('rejects non-integer inputs and overflow bounds safely', () => {
    expect(() => assertSafePaise(MAX_ABS_PAISE + 1)).toThrow(FinancialOverflowError);
    expect(() => formatInrFromPaise(12.34)).toThrow(FinancialOverflowError);
    expect(() => mulDivHalfUp(100, 100, 0)).toThrow(FinancialOverflowError);
  });

  it('formats India-local dates safely', () => {
    const formattedEn = formatIndiaDate('2026-12-25T10:00:00.000Z', 'en');
    const formattedKn = formatIndiaDate('2026-12-25T10:00:00.000Z', 'kn');
    expect(formattedEn).toContain('2026');
    expect(formattedKn).toContain('2026');
  });
});

describe('SiteSync Milestone progress calculation', () => {
  it('returns 0% with hasMilestones=false when a site has no milestones', () => {
    expect(calculateProjectProgress([])).toEqual({
      hasMilestones: false,
      totalCount: 0,
      completedCount: 0,
      inProgressCount: 0,
      progressPercent: 0,
    });
  });

  it('calculates weighted completion percentage and falls back to equal count weights when weights are 0', () => {
    expect(
      calculateProjectProgress([
        { status: 'completed', weightBps: 3000 },
        { status: 'in_progress', weightBps: 5000 },
        { status: 'pending', weightBps: 2000 },
      ]),
    ).toEqual({
      hasMilestones: true,
      totalCount: 3,
      completedCount: 1,
      inProgressCount: 1,
      progressPercent: 30,
    });

    expect(
      calculateProjectProgress([
        { status: 'completed', weightBps: 0 },
        { status: 'completed', weightBps: 0 },
        { status: 'pending', weightBps: 0 },
      ]).progressPercent,
    ).toBe(67);
  });
});

describe('Quote Intelligence exact integer calculations', () => {
  it('calculates none, exclusive_flat, and exclusive_itemized tax modes including proportional discount allocation', () => {
    const baseItems = [
      {
        quantityMilli: 1200_000, // 1200 sqft
        unitRatePaise: 185_000, // ₹1,850/sqft
        estimatedCostRatePaise: 150_000, // ₹1,500/sqft internal cost
        taxBps: 1800,
      },
      {
        quantityMilli: 2_500, // 2.5 units
        unitRatePaise: 10_005, // ₹100.05/unit -> 25012.5 -> 25013 paise
        estimatedCostRatePaise: 8_000,
        taxBps: 500,
      },
    ];

    const noneResult = calculateQuotationTotals({
      items: baseItems,
      labourChargesPaise: 500_000,
      materialChargesPaise: 250_000,
      subcontractChargesPaise: 0,
      discountPaise: 100_000,
      taxMode: 'none',
      taxBps: 1800,
    });
    expect(noneResult.itemsSubtotalPaise).toBe(222_000_000 + 25_013);
    expect(noneResult.additionalChargesPaise).toBe(750_000);
    expect(noneResult.taxPaise).toBe(0);
    expect(noneResult.totalPaise).toBe(222_025_013 + 750_000 - 100_000);
    expect(noneResult.estimatedInternalCostPaise).toBe(180_000_000 + 20_000 + 750_000);

    const flatResult = calculateQuotationTotals({
      items: [baseItems[1]!],
      labourChargesPaise: 0,
      materialChargesPaise: 0,
      subcontractChargesPaise: 0,
      discountPaise: 5_000,
      taxMode: 'exclusive_flat',
      taxBps: 1800,
    });
    // subtotal = 25013 - 5000 = 20013; 18% of 20013 = 3602.34 -> 3602
    expect(flatResult.subtotalPaise).toBe(20_013);
    expect(flatResult.taxPaise).toBe(3_602);
    expect(flatResult.totalPaise).toBe(23_615);

    const itemizedFullDiscount = calculateQuotationTotals({
      items: baseItems,
      labourChargesPaise: 0,
      materialChargesPaise: 0,
      subcontractChargesPaise: 0,
      discountPaise: 222_025_013, // 100% discount
      taxMode: 'exclusive_itemized',
      taxBps: 0,
    });
    expect(itemizedFullDiscount.subtotalPaise).toBe(0);
    expect(itemizedFullDiscount.taxPaise).toBe(0);
    expect(itemizedFullDiscount.totalPaise).toBe(0);

    const itemizedNoDiscount = calculateQuotationTotals({
      items: [baseItems[1]!],
      labourChargesPaise: 0,
      materialChargesPaise: 0,
      subcontractChargesPaise: 0,
      discountPaise: 0,
      taxMode: 'exclusive_itemized',
      taxBps: 0,
    });
    // 5% of 25013 = 1250.65 -> 1251
    expect(itemizedNoDiscount.taxPaise).toBe(1_251);
  });

  it('rejects empty items, negative rates, invalid taxBps, and discounts exceeding gross subtotal', () => {
    expect(() =>
      calculateQuotationTotals({
        items: [],
        labourChargesPaise: 0,
        materialChargesPaise: 0,
        subcontractChargesPaise: 0,
        discountPaise: 0,
        taxMode: 'none',
        taxBps: 0,
      }),
    ).toThrow(DomainRuleError);

    expect(() =>
      calculateQuotationTotals({
        items: [{ quantityMilli: 1000, unitRatePaise: -1, estimatedCostRatePaise: 0, taxBps: 0 }],
        labourChargesPaise: 0,
        materialChargesPaise: 0,
        subcontractChargesPaise: 0,
        discountPaise: 0,
        taxMode: 'none',
        taxBps: 0,
      }),
    ).toThrow(FinancialOverflowError);

    expect(() =>
      calculateQuotationTotals({
        items: [
          { quantityMilli: 1000, unitRatePaise: 10_000, estimatedCostRatePaise: 0, taxBps: 10_001 },
        ],
        labourChargesPaise: 0,
        materialChargesPaise: 0,
        subcontractChargesPaise: 0,
        discountPaise: 0,
        taxMode: 'exclusive_itemized',
        taxBps: 0,
      }),
    ).toThrow(FinancialOverflowError);

    expect(() =>
      calculateQuotationTotals({
        items: [
          { quantityMilli: 1000, unitRatePaise: 10_000, estimatedCostRatePaise: 0, taxBps: 0 },
        ],
        labourChargesPaise: 0,
        materialChargesPaise: 0,
        subcontractChargesPaise: 0,
        discountPaise: 10_001,
        taxMode: 'none',
        taxBps: 0,
      }),
    ).toThrow(DomainRuleError);

    expect(() =>
      calculateQuotationTotals({
        items: [
          { quantityMilli: 1000, unitRatePaise: 10_000, estimatedCostRatePaise: 0, taxBps: 0 },
        ],
        labourChargesPaise: -5,
        materialChargesPaise: 0,
        subcontractChargesPaise: 0,
        discountPaise: 0,
        taxMode: 'exclusive_flat',
        taxBps: 1800,
      }),
    ).toThrow(FinancialOverflowError);

    expect(() =>
      calculateQuotationTotals({
        items: [
          { quantityMilli: 1000, unitRatePaise: 10_000, estimatedCostRatePaise: 0, taxBps: 0 },
        ],
        labourChargesPaise: 0,
        materialChargesPaise: 0,
        subcontractChargesPaise: 0,
        discountPaise: 0,
        taxMode: 'exclusive_flat',
        taxBps: 20_000,
      }),
    ).toThrow(FinancialOverflowError);
  });
});

describe('LabourTrack shift multipliers, wage snapshots, & contractor financial reconciliation', () => {
  it('enforces absent/half-day/present shift constraints and exact OT wage accrual', () => {
    expect(resolveShiftUnitsMilli('absent')).toBe(0);
    expect(resolveShiftUnitsMilli('half_day')).toBe(500);
    expect(resolveShiftUnitsMilli('present')).toBe(1000);
    expect(resolveShiftUnitsMilli('present', 1500)).toBe(1500);
    expect(() => resolveShiftUnitsMilli('absent', 500)).toThrow(DomainRuleError);
    expect(() => resolveShiftUnitsMilli('half_day', 1000)).toThrow(DomainRuleError);
    expect(() => resolveShiftUnitsMilli('present', 500)).toThrow(DomainRuleError);

    // ₹855/day at 1.5x OT -> 1282.5 -> 128250 paise
    expect(calculateWageAccrualPaise(85_500, 1500)).toBe(128_250);
    expect(() => calculateWageAccrualPaise(-1, 1000)).toThrow(FinancialOverflowError);
    expect(() => calculateWageAccrualPaise(50_000, 750)).toThrow(DomainRuleError);
  });

  it('tracks worker accruals, adjustments, advances, payouts, and advance credits cleanly without cross-worker netting', () => {
    const summary = summarizeWorkerWages([
      { entryType: 'accrual', amountPaise: 90_000 },
      { entryType: 'adjustment', amountPaise: -45_000 }, // corrected full->half day
      { entryType: 'advance', amountPaise: 30_000 },
      { entryType: 'payout', amountPaise: 25_000 },
    ]);
    expect(summary).toEqual({
      wagesEarnedPaise: 45_000,
      advancesPaise: 30_000,
      payoutsPaise: 25_000,
      wagesPaidTotalPaise: 55_000,
      outstandingWagesPaise: 0,
      advanceCreditBalancePaise: 10_000,
    });

    // Multi-worker: Worker A advance overpayment (₹2,000) MUST NOT offset Worker B unpaid wages (₹3,000)
    const multiWorker = summarizeWorkerWages([
      { workerId: 'wrk_A', entryType: 'accrual', amountPaise: 300_000 },
      { workerId: 'wrk_A', entryType: 'advance', amountPaise: 500_000 },
      { workerId: 'wrk_B', entryType: 'accrual', amountPaise: 400_000 },
      { workerId: 'wrk_B', entryType: 'payout', amountPaise: 100_000 },
    ]);
    expect(multiWorker).toEqual({
      wagesEarnedPaise: 700_000,
      advancesPaise: 500_000,
      payoutsPaise: 100_000,
      wagesPaidTotalPaise: 600_000,
      outstandingWagesPaise: 300_000,
      advanceCreditBalancePaise: 200_000,
    });

    expect(() =>
      summarizeWorkerWages([
        { workerId: 'wrk_bad', entryType: 'adjustment', amountPaise: -10_000 },
      ]),
    ).toThrow(DomainRuleError);
  });

  it('excludes pending and reversed customer payments and surfaces excess overpayment & unallocated credit', () => {
    const summary = summarizeProjectPayments(100_000, [
      { direction: 'customer_payment', status: 'pending', amountPaise: 50_000, invoiceId: null },
      { direction: 'customer_payment', status: 'reversed', amountPaise: 40_000, invoiceId: null },
      {
        direction: 'customer_payment',
        status: 'confirmed',
        amountPaise: 130_000,
        invoiceId: 'inv_1',
      },
      { direction: 'customer_payment', status: 'confirmed', amountPaise: 20_000, invoiceId: null },
      { direction: 'customer_refund', status: 'confirmed', amountPaise: 10_000, invoiceId: null },
    ]);
    expect(summary.confirmedPaymentsPaise).toBe(150_000);
    expect(summary.pendingPaymentsPaise).toBe(50_000);
    expect(summary.reversedPaymentsPaise).toBe(40_000);
    expect(summary.refundsPaise).toBe(10_000);
    expect(summary.paymentsReceivedPaise).toBe(140_000);
    expect(summary.allocatedToInvoicesPaise).toBe(130_000);
    expect(summary.unallocatedPaymentsPaise).toBe(10_000);
    expect(summary.outstandingCustomerBalancePaise).toBe(0);
    expect(summary.customerOverpaymentCreditPaise).toBe(40_000);

    expect(() =>
      summarizeProjectPayments(100_000, [
        { direction: 'customer_payment', status: 'confirmed', amountPaise: 0, invoiceId: null },
      ]),
    ).toThrow(DomainRuleError);
  });

  it('reconciles expenses and worker payouts cleanly without double-counting labour outflow', () => {
    const fin = summarizeContractorFinances({
      quotedAmountPaise: 500_000,
      agreedContractValuePaise: 450_000,
      payments: [
        {
          direction: 'customer_payment',
          status: 'confirmed',
          amountPaise: 300_000,
          invoiceId: null,
        },
      ],
      expenses: [
        { totalPaise: 100_000, paymentState: 'paid', approvalStatus: 'confirmed' },
        { totalPaise: 40_000, paymentState: 'unpaid_liability', approvalStatus: 'confirmed' },
        { totalPaise: 99_999, paymentState: 'paid', approvalStatus: 'reversed' },
      ],
      wageEntries: [
        { entryType: 'accrual', amountPaise: 80_000 },
        { entryType: 'payout', amountPaise: 50_000 },
      ],
    });
    expect(fin.expensesIncurredPaise).toBe(140_000);
    expect(fin.expensesPaidPaise).toBe(100_000);
    expect(fin.expensesUnpaidPaise).toBe(40_000);
    expect(fin.wagesEarnedPaise).toBe(80_000);
    expect(fin.wagesPaidPaise).toBe(50_000);
    expect(fin.outstandingWagesPaise).toBe(30_000);
    expect(fin.cashInflowPaise).toBe(300_000);
    expect(fin.cashOutflowPaise).toBe(150_000); // 100,000 paid expenses + 50,000 wage payouts
    expect(fin.netOperatingCashMovementPaise).toBe(150_000);
  });

  it('covers remaining boundary branches in money, itemized discount tax, overtime, reversals & invalid dates', () => {
    // Non-safe-integer args & overflow result in mulDivHalfUp + invalid date fallback
    expect(() => mulDivHalfUp(1.5, 2, 1)).toThrow(FinancialOverflowError);
    expect(() => mulDivHalfUp(Number.MAX_SAFE_INTEGER, 2, 1)).toThrow(FinancialOverflowError);
    expect(formatIndiaDate('not-a-valid-date', 'en')).toBe('not-a-valid-date');

    // Partial discount with exclusive_itemized proportional tax allocation
    const partialDiscountTax = calculateQuotationTotals({
      items: [
        {
          quantityMilli: 1000,
          unitRatePaise: 100_000,
          estimatedCostRatePaise: 70_000,
          taxBps: 1800,
        },
        {
          quantityMilli: 1000,
          unitRatePaise: 100_000,
          estimatedCostRatePaise: 70_000,
          taxBps: 500,
        },
      ],
      labourChargesPaise: 0,
      materialChargesPaise: 0,
      subcontractChargesPaise: 0,
      discountPaise: 50_000, // 25% discount across ₹2,000 subtotal
      taxMode: 'exclusive_itemized',
      taxBps: 0,
    });
    // raw itemized tax = 18,000 + 5,000 = 23,000; 75% net -> 17,250 paise
    expect(partialDiscountTax.subtotalPaise).toBe(150_000);
    expect(partialDiscountTax.taxPaise).toBe(17_250);
    expect(partialDiscountTax.totalPaise).toBe(167_250);

    // 2x OT and worker wage reversal entry + invalid payment negative amount + refund handling
    expect(resolveShiftUnitsMilli('present', 2000)).toBe(2000);
    expect(calculateWageAccrualPaise(80_000, 2000)).toBe(160_000);

    const wageWithReversal = summarizeWorkerWages([
      { entryType: 'accrual', amountPaise: 80_000 },
      { entryType: 'payout', amountPaise: 50_000 },
      { entryType: 'reversal', amountPaise: -50_000 },
    ]);
    expect(wageWithReversal.wagesPaidTotalPaise).toBe(0);
    expect(wageWithReversal.outstandingWagesPaise).toBe(80_000);

    expect(() =>
      summarizeProjectPayments(100_000, [
        { direction: 'customer_payment', status: 'confirmed', amountPaise: -100, invoiceId: null },
      ]),
    ).toThrow(DomainRuleError);

    const pendingRefundIgnored = summarizeProjectPayments(100_000, [
      { direction: 'customer_refund', status: 'pending', amountPaise: 50_000, invoiceId: null },
      { direction: 'customer_refund', status: 'reversed', amountPaise: 50_000, invoiceId: null },
      { direction: 'customer_refund', status: 'confirmed', amountPaise: 20_000, invoiceId: null },
    ]);
    expect(pendingRefundIgnored.paymentsReceivedPaise).toBe(-20_000);
    expect(pendingRefundIgnored.unallocatedPaymentsPaise).toBe(0);

    // Draft expenses must never be included in contractor financial totals
    const draftExcluded = summarizeContractorFinances({
      quotedAmountPaise: 0,
      agreedContractValuePaise: 0,
      payments: [],
      expenses: [{ totalPaise: 50_000, paymentState: 'paid', approvalStatus: 'draft' }],
      wageEntries: [],
    });
    expect(draftExcluded.expensesIncurredPaise).toBe(0);
  });

  it('matches deterministic worked Phase 3 financial reconciliation example identically', () => {
    // Agreed contract value: ₹5,00,000 (50,000,000 paise)
    // Confirmed payment: ₹1,00,000 (10,000,000 paise)
    // Paid non-wage expenses: ₹25,000 (2,500,000 paise)
    // Worker attendance: 5 full days @ ₹800/day (80,000 paise) = ₹4,000 (400,000 paise)
    // Wage payment: ₹2,000 (200,000 paise)
    const fiveDaysAccruals = Array.from({ length: 5 }, () => ({
      entryType: 'accrual' as const,
      amountPaise: calculateWageAccrualPaise(80_000, resolveShiftUnitsMilli('present')),
    }));

    const result = summarizeContractorFinances({
      quotedAmountPaise: 50_000_000,
      agreedContractValuePaise: 50_000_000,
      payments: [
        {
          direction: 'customer_payment',
          status: 'confirmed',
          amountPaise: 10_000_000,
          invoiceId: null,
        },
      ],
      expenses: [
        {
          totalPaise: 2_500_000,
          paymentState: 'paid',
          approvalStatus: 'confirmed',
        },
      ],
      wageEntries: [...fiveDaysAccruals, { entryType: 'payout', amountPaise: 200_000 }],
    });

    expect(result.agreedContractValuePaise).toBe(50_000_000); // ₹5,00,000
    expect(result.paymentsReceivedPaise).toBe(10_000_000); // ₹1,00,000
    expect(result.outstandingCustomerBalancePaise).toBe(40_000_000); // ₹4,00,000
    expect(result.expensesPaidPaise).toBe(2_500_000); // ₹25,000
    expect(result.wagesEarnedPaise).toBe(400_000); // ₹4,000
    expect(result.wagesPaidPaise).toBe(200_000); // ₹2,000
    expect(result.outstandingWagesPaise).toBe(200_000); // ₹2,000
    expect(result.cashOutflowPaise).toBe(2_700_000); // ₹27,000
    expect(result.netOperatingCashMovementPaise).toBe(7_300_000); // ₹73,000
    expect(Object.keys(result).some((k) => k.toLowerCase().includes('profit'))).toBe(false);
  });
});
