import { describe, expect, it } from 'vitest';
import {
  computeBoqDiff,
  computeBoqItemAmounts,
  computeBoqTotals,
  DomainRuleError,
  type BoqItemInput,
} from '@gahariel/domain';

const granite: BoqItemInput = {
  category: 'Flooring',
  description: 'Flamed Sadarahalli granite',
  unit: 'sq.ft',
  quantityMilli: 2500,
  unitRatePaise: 38200,
  taxBps: 1800,
};

describe('Sprint 5 BOQ integer-paise amounts, totals & diffs', () => {
  it('computes subtotal/tax/total in exact integer paise (half-up)', () => {
    const item = computeBoqItemAmounts(granite, 0);
    expect(item.lineSubtotalPaise).toBe(95500); // 2.5 x 38200
    expect(item.lineTaxPaise).toBe(17190); // 18% of 95500
    expect(item.lineTotalPaise).toBe(112690);

    const halfUp = computeBoqItemAmounts(
      { ...granite, quantityMilli: 1500, unitRatePaise: 333, taxBps: 1800 },
      1,
    );
    expect(halfUp.lineSubtotalPaise).toBe(500); // 1.5 x 333 = 499.5 -> 500
    expect(halfUp.lineTaxPaise).toBe(90);
    expect(halfUp.lineTotalPaise).toBe(590);
  });

  it('rejects negative quantities and tax above 100%', () => {
    expect(() => computeBoqItemAmounts({ ...granite, quantityMilli: -1 })).toThrow(DomainRuleError);
    expect(() => computeBoqItemAmounts({ ...granite, taxBps: 10001 })).toThrow(DomainRuleError);
    expect(() => computeBoqItemAmounts({ ...granite, quantityMilli: 1.5 })).toThrow(DomainRuleError);
  });

  it('sums BOQ totals without floating-point drift over many lines', () => {
    const items = Array.from({ length: 1000 }, (_, i) =>
      computeBoqItemAmounts({ ...granite, quantityMilli: 1000, unitRatePaise: 333, taxBps: 0 }, i),
    );
    const totals = computeBoqTotals(items);
    expect(totals.itemCount).toBe(1000);
    expect(totals.subtotalPaise).toBe(333000);
    expect(totals.taxPaise).toBe(0);
    expect(totals.grandTotalPaise).toBe(333000);
  });

  it('diffs base vs revised with added/removed/modified/unchanged entries', () => {
    const base = [
      computeBoqItemAmounts(granite, 0),
      computeBoqItemAmounts(
        {
          category: 'Civil',
          description: 'Vitrified tile skirting',
          unit: 'r.ft',
          quantityMilli: 40000,
          unitRatePaise: 12000,
          taxBps: 1800,
        },
        1,
      ),
      computeBoqItemAmounts(
        {
          category: 'Paint',
          description: 'Emulsion paint',
          unit: 'sq.ft',
          quantityMilli: 10000,
          unitRatePaise: 4500,
          taxBps: 1800,
        },
        2,
      ),
    ];
    const revised = [
      // modified: quantity 2.5 -> 3.0
      computeBoqItemAmounts({ ...granite, quantityMilli: 3000 }, 0),
      // unchanged paint
      computeBoqItemAmounts(
        {
          category: 'Paint',
          description: 'Emulsion paint',
          unit: 'sq.ft',
          quantityMilli: 10000,
          unitRatePaise: 4500,
          taxBps: 1800,
        },
        1,
      ),
      // added: premium door
      computeBoqItemAmounts(
        {
          category: 'Joinery',
          description: 'Teak premium door',
          unit: 'nos',
          quantityMilli: 2000,
          unitRatePaise: 2500000,
          taxBps: 1800,
        },
        2,
      ),
    ];

    const diff = computeBoqDiff(base, revised);
    const byDescription = new Map(diff.entries.map((e) => [e.description, e]));
    expect(byDescription.get('Flamed Sadarahalli granite')?.change).toBe('modified');
    expect(byDescription.get('Flamed Sadarahalli granite')?.deltaQuantityMilli).toBe(500);
    expect(byDescription.get('Vitrified tile skirting')?.change).toBe('removed');
    expect(byDescription.get('Emulsion paint')?.change).toBe('unchanged');
    expect(byDescription.get('Teak premium door')?.change).toBe('added');
    expect(diff.deltaGrandTotalPaise).toBe(
      diff.revisedTotals.grandTotalPaise - diff.baseTotals.grandTotalPaise,
    );
    expect(diff.deltaSubtotalPaise + diff.deltaTaxPaise).toBe(diff.deltaGrandTotalPaise);
  });

  it('keeps ProfitGuard internals out of BOQ diff entries (client-safe shape)', () => {
    const revised = [computeBoqItemAmounts({ ...granite, quantityMilli: 3000 }, 0)];
    const diff = computeBoqDiff([computeBoqItemAmounts(granite, 0)], revised);
    for (const entry of diff.entries) {
      expect(Object.keys(entry)).not.toContain('estimatedInternalCostDeltaPaise');
      expect(Object.keys(entry)).not.toContain('contractorProfitImpactPaise');
      expect(Object.keys(entry)).not.toContain('internalCostPaise');
    }
    const totals = computeBoqTotals(revised);
    expect(Object.keys(totals)).not.toContain('marginPaise');
  });
});
