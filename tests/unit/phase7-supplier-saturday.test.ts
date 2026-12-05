import { describe, expect, it } from 'vitest';
import {
  allocateOldestOutstandingFirst,
  buildSaturdayAccountStatement,
  summarizeSupplierLedger,
} from '@gahariel/domain';

describe('Phase 7 Supplier Credit Ledger & Saturday Accounts Domain Math', () => {
  it('Example 1: ₹35,000 purchase -> ₹15,000 initial -> ₹20,000 payable -> ₹10,000 payment -> ₹10,000 remaining', () => {
    const pur = [
      {
        id: 'pur_1',
        supplierId: 'sup_a',
        projectId: 'prj_1',
        purchaseDate: '2026-12-01',
        totalAmountPaise: 3_500_000,
        paidAtPurchasePaise: 1_500_000,
        advanceAppliedPaise: 0,
        creditNotePaise: 0,
        status: 'partially_paid' as const,
      },
    ];

    const step1 = summarizeSupplierLedger('sup_a', pur, [], []);
    expect(step1.incurredMaterialCostPaise).toBe(3_500_000);
    expect(step1.totalCashPaidPaise).toBe(1_500_000);
    expect(step1.outstandingPayablePaise).toBe(2_000_000);

    const step2 = summarizeSupplierLedger(
      'sup_a',
      pur,
      [
        {
          id: 'pay_1',
          supplierId: 'sup_a',
          amountPaise: 1_000_000,
          paymentKind: 'purchase_settlement',
          status: 'confirmed',
        },
      ],
      [{ purchaseId: 'pur_1', allocatedPaise: 1_000_000, allocationType: 'cash_payment' }],
    );
    expect(step2.incurredMaterialCostPaise).toBe(3_500_000);
    expect(step2.totalCashPaidPaise).toBe(2_500_000);
    expect(step2.outstandingPayablePaise).toBe(1_000_000);
  });

  it('Example 2: isolates Supplier A (₹20k -> ₹10k) and Supplier B (₹30k untouched)', () => {
    const purchases = [
      {
        id: 'pa',
        supplierId: 'sup_a',
        projectId: 'prj_1',
        purchaseDate: '2026-12-01',
        totalAmountPaise: 2_000_000,
        paidAtPurchasePaise: 0,
        advanceAppliedPaise: 0,
        creditNotePaise: 0,
        status: 'open' as const,
      },
      {
        id: 'pb',
        supplierId: 'sup_b',
        projectId: 'prj_1',
        purchaseDate: '2026-12-01',
        totalAmountPaise: 3_000_000,
        paidAtPurchasePaise: 0,
        advanceAppliedPaise: 0,
        creditNotePaise: 0,
        status: 'open' as const,
      },
    ];
    const payments = [
      {
        id: 'paya',
        supplierId: 'sup_a',
        amountPaise: 1_000_000,
        paymentKind: 'purchase_settlement' as const,
        status: 'confirmed' as const,
      },
    ];
    const allocs = [
      { purchaseId: 'pa', allocatedPaise: 1_000_000, allocationType: 'cash_payment' as const },
    ];

    expect(
      summarizeSupplierLedger('sup_a', purchases, payments, allocs).outstandingPayablePaise,
    ).toBe(1_000_000);
    expect(
      summarizeSupplierLedger('sup_b', purchases, payments, allocs).outstandingPayablePaise,
    ).toBe(3_000_000);
  });

  it('Example 3: ₹10,000 advance -> ₹0 incurred -> ₹25,000 purchase applying advance -> ₹15,000 payable without duplicate cash', () => {
    const advPayment = [
      {
        id: 'adv_1',
        supplierId: 'sup_a',
        amountPaise: 1_000_000,
        paymentKind: 'advance' as const,
        status: 'confirmed' as const,
      },
    ];

    const beforePurchase = summarizeSupplierLedger('sup_a', [], advPayment, []);
    expect(beforePurchase.incurredMaterialCostPaise).toBe(0);
    expect(beforePurchase.totalCashPaidPaise).toBe(1_000_000);
    expect(beforePurchase.unadjustedAdvancePaise).toBe(1_000_000);

    const afterPurchase = summarizeSupplierLedger(
      'sup_a',
      [
        {
          id: 'pur_25k',
          supplierId: 'sup_a',
          projectId: 'prj_1',
          purchaseDate: '2026-12-03',
          totalAmountPaise: 2_500_000,
          paidAtPurchasePaise: 0,
          advanceAppliedPaise: 1_000_000,
          creditNotePaise: 0,
          status: 'partially_paid',
        },
      ],
      advPayment,
      [{ purchaseId: 'pur_25k', allocatedPaise: 1_000_000, allocationType: 'advance_application' }],
    );
    expect(afterPurchase.incurredMaterialCostPaise).toBe(2_500_000);
    expect(afterPurchase.totalCashPaidPaise).toBe(1_000_000);
    expect(afterPurchase.outstandingPayablePaise).toBe(1_500_000);
    expect(afterPurchase.unadjustedAdvancePaise).toBe(0);
  });

  it('allocates oldest outstanding purchases first and separates owner capital from construction P&L', () => {
    const fifo = allocateOldestOutstandingFirst(
      [
        { purchaseId: 'p2', purchaseDate: '2026-12-03', remainingPayablePaise: 80_000 },
        { purchaseId: 'p1', purchaseDate: '2026-12-01', remainingPayablePaise: 50_000 },
      ],
      90_000,
    );
    expect(fifo.allocations).toEqual([
      { purchaseId: 'p1', allocatedPaise: 50_000 },
      { purchaseId: 'p2', allocatedPaise: 40_000 },
    ]);
    expect(fifo.unallocatedExcessPaise).toBe(0);

    const sat = buildSaturdayAccountStatement({
      periodStartDate: '2026-11-29',
      periodEndDate: '2026-12-05',
      customerInflowPaise: 5_000_000,
      directExpensesIncurredPaise: 300_000,
      directExpensesCashPaidPaise: 300_000,
      supplierIncurredMaterialCostPaise: 2_500_000,
      supplierCashPaidPaise: 1_000_000,
      supplierPayablePaise: 1_500_000,
      supplierAdvancePaise: 0,
      workerEarnedWagesPaise: 800_000,
      workerCashPaidPaise: 600_000,
      workerPayablePaise: 200_000,
      workerAdvancePaise: 0,
      loansInPaise: 1_000_000,
      loanRepaymentsPaise: 0,
      ownerContributionsPaise: 500_000,
      ownerWithdrawalsPaise: 200_000,
    });
    expect(sat.totalIncurredConstructionCostPaise).toBe(3_600_000);
    expect(sat.totalConstructionCashOutflowPaise).toBe(1_900_000);
    expect(sat.netConstructionCashflowPaise).toBe(3_100_000);
    expect(sat.ownerCapitalAndLoans.loansInPaise).toBe(1_000_000);
    expect(sat.ownerCapitalAndLoans.ownerWithdrawalsPaise).toBe(200_000);
  });
});
