import { describe, expect, it } from 'vitest';
import {
  assertSafePaise,
  FinancialOverflowError,
  formatIndiaDate,
  formatInrFromPaise,
  mulDivHalfUp,
} from '@nirmaan/domain';
import { MAX_ABS_PAISE } from '@nirmaan/schemas';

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
    // 10.500 bags (10500 milli) * ₹350.00 (35000 paise) / 1000 = 367500 paise
    expect(mulDivHalfUp(10_500, 35_000, 1000)).toBe(367_500);
    // Exact half-up rounding: 5 / 2 = 3, -5 / 2 = -3
    expect(mulDivHalfUp(5, 1, 2)).toBe(3);
    expect(mulDivHalfUp(-5, 1, 2)).toBe(-3);
    // GST 18% (1800 bps) on ₹100.05 (10005 paise) -> 18009000 / 10000 = 1800.9 -> 1801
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
