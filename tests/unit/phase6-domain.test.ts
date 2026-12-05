import { describe, expect, it } from 'vitest';
import {
  applyMaterialMovementDelta,
  calculateAttendanceCorrectionDelta,
  calculateWeeklySettlementSnapshot,
  computeShiftWindow,
  doBufferedIntervalsConflict,
  DomainRuleError,
  validatePoDeliveryItem,
} from '@gahariel/domain';

describe('Phase 6 Workforce Scheduling, Settlements & MaterialPulse Domain Math', () => {
  it('computes cross-midnight overnight duration (8 PM Dec 10 -> 4 AM Dec 11 = 480 min) & rest/travel buffer conflicts', () => {
    // 20:00 IST = 14:30 UTC; 04:00 IST next day = 22:30 UTC
    const night = computeShiftWindow({
      startAtUtc: '2026-12-10T14:30:00.000Z',
      endAtUtc: '2026-12-10T22:30:00.000Z',
      restBufferMinutes: 240,
      travelBufferMinutes: 120, // 6 hours total
    });
    expect(night.durationMinutes).toBe(480);
    expect(night.isCrossMidnight).toBe(true);
    expect(night.startLocalDateIst).toBe('2026-12-10');
    expect(night.endLocalDateIst).toBe('2026-12-11');

    // Second shift 8:00 AM IST Dec 11 = 02:30 UTC (only 4h gap < 6h buffer)
    const morningConflict = computeShiftWindow({
      startAtUtc: '2026-12-11T02:30:00.000Z',
      endAtUtc: '2026-12-11T06:30:00.000Z',
    });
    expect(doBufferedIntervalsConflict(night, morningConflict)).toBe(true);

    // Adjacent after 6h buffer (10:00 AM IST Dec 11 = 04:30 UTC) -> allowed
    const morningAllowed = computeShiftWindow({
      startAtUtc: '2026-12-11T04:30:00.000Z',
      endAtUtc: '2026-12-11T08:30:00.000Z',
    });
    expect(doBufferedIntervalsConflict(night, morningAllowed)).toBe(false);

    expect(() =>
      computeShiftWindow({
        startAtUtc: '2026-12-10T14:30:00.000Z',
        endAtUtc: '2026-12-10T14:30:00.000Z',
      }),
    ).toThrow(DomainRuleError);
  });

  it('reconciles the worked Saturday settlement example (₹4,400 earned, ₹1,500 advance, ₹2,000 paid -> ₹900 due)', () => {
    const res = calculateWeeklySettlementSnapshot({
      openingOutstandingPaise: 0,
      openingAdvancePaise: 150_000,
      periodEarnedPaise: 440_000,
      periodPaidPaise: 0,
      proposedPayoutPaise: 200_000,
    });
    expect(res.closingOutstandingPaise).toBe(90_000);
    expect(res.closingAdvancePaise).toBe(0);

    // Excess advance scenario (₹3,000 earned, ₹5,000 advance)
    const excess = calculateWeeklySettlementSnapshot({
      openingOutstandingPaise: 0,
      openingAdvancePaise: 0,
      periodEarnedPaise: 300_000,
      periodPaidPaise: 500_000,
      proposedPayoutPaise: 0,
    });
    expect(excess.closingOutstandingPaise).toBe(0);
    expect(excess.closingAdvancePaise).toBe(200_000);
  });

  it('computes exact attendance correction delta using historical rate snapshot & validates material stock/PO limits', () => {
    const delta = calculateAttendanceCorrectionDelta({
      dailyRateSnapshotPaise: 80_000,
      originalShiftUnitsMilli: 1000,
      requestedShiftUnitsMilli: 500,
    });
    expect(delta).toEqual({ oldWagePaise: 80_000, newWagePaise: 40_000, deltaPaise: -40_000 });

    expect(
      applyMaterialMovementDelta({
        currentStockMilli: 20_000,
        movementType: 'issue',
        quantityMilli: 15_000,
      }),
    ).toBe(5_000);
    expect(() =>
      applyMaterialMovementDelta({
        currentStockMilli: 20_000,
        movementType: 'issue',
        quantityMilli: 25_000,
      }),
    ).toThrow(DomainRuleError);

    const p1 = validatePoDeliveryItem({
      orderedQtyMilli: 100_000,
      alreadyDeliveredQtyMilli: 0,
      acceptedQtyMilli: 60_000,
      unitRatePaise: 35_000,
      taxBps: 0,
    });
    expect(p1).toEqual({
      nextDeliveredQtyMilli: 60_000,
      remainingQtyMilli: 40_000,
      acceptedLineTotalPaise: 2_100_000,
    });
    expect(() =>
      validatePoDeliveryItem({
        orderedQtyMilli: 100_000,
        alreadyDeliveredQtyMilli: 60_000,
        acceptedQtyMilli: 45_000,
        unitRatePaise: 35_000,
        taxBps: 0,
      }),
    ).toThrow(DomainRuleError);
  });

  it('satisfies scheduling, settlement & stock conservation invariants across 10,000 randomized scenarios', () => {
    let seed = 602026;
    const nextInt = (max: number) => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed % max;
    };

    for (let i = 0; i < 10_000; i += 1) {
      const startHour = nextInt(24);
      const durMin = (nextInt(12) + 1) * 60;
      const bufMin = nextInt(6) * 60;
      const baseMs = Date.UTC(2026, 11, 10, startHour, 0, 0);
      const w1 = computeShiftWindow({
        startAtUtc: new Date(baseMs).toISOString(),
        endAtUtc: new Date(baseMs + durMin * 60_000).toISOString(),
        restBufferMinutes: bufMin,
      });
      expect(w1.durationMinutes).toBe(durMin);

      // Next shift starting right at bufferedEndUtc must NOT conflict
      const w2 = computeShiftWindow({
        startAtUtc: w1.bufferedEndUtc,
        endAtUtc: new Date(Date.parse(w1.bufferedEndUtc) + 120 * 60_000).toISOString(),
      });
      expect(doBufferedIntervalsConflict(w1, w2)).toBe(false);

      // Settlement non-negativity + conservation
      const openOut = nextInt(500_000);
      const openAdv = openOut === 0 ? nextInt(300_000) : 0;
      const earned = nextInt(600_000);
      const paid = nextInt(400_000);
      const payout = nextInt(300_000);
      const s = calculateWeeklySettlementSnapshot({
        openingOutstandingPaise: openOut,
        openingAdvancePaise: openAdv,
        periodEarnedPaise: earned,
        periodPaidPaise: paid,
        proposedPayoutPaise: payout,
      });
      expect(s.closingOutstandingPaise >= 0 && s.closingAdvancePaise >= 0).toBe(true);
      expect(s.closingOutstandingPaise === 0 || s.closingAdvancePaise === 0).toBe(true);
      expect(s.closingOutstandingPaise - s.closingAdvancePaise).toBe(
        openOut - openAdv + earned - paid - payout,
      );

      // Material conservation: receipt then partial issue/transfer
      const stock0 = nextInt(100_000) + 10_000;
      const issueQty = nextInt(stock0);
      if (issueQty > 0) {
        const afterIssue = applyMaterialMovementDelta({
          currentStockMilli: stock0,
          movementType: 'issue',
          quantityMilli: issueQty,
        });
        expect(afterIssue + issueQty).toBe(stock0);
      }
    }
  });
});
