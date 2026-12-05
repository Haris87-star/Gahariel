import { MAX_ABS_PAISE } from '@gahariel/schemas';

/**
 * Thrown when an exact-integer financial computation exceeds commercial or JS safe bounds.
 */
export class FinancialOverflowError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FinancialOverflowError';
  }
}

/**
 * Validates that an integer monetary value is a safe JS integer within commercial bounds.
 */
export function assertSafePaise(value: number, label = 'amount_paise'): number {
  if (!Number.isSafeInteger(value) || Math.abs(value) > MAX_ABS_PAISE) {
    throw new FinancialOverflowError(
      `${label} (${String(value)}) is outside safe integer paise bounds.`,
    );
  }
  return value;
}

/**
 * Exact BigInt multiplication and division with Half-Up rounding (half away from zero).
 * Guarantees BigInt never leaks across JSON API boundaries by validating safe integer output.
 */
export function mulDivHalfUp(a: number, b: number, divisor: number): number {
  if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || !Number.isSafeInteger(divisor)) {
    throw new FinancialOverflowError('Inputs to mulDivHalfUp must be safe integers.');
  }
  if (divisor <= 0) {
    throw new FinancialOverflowError('Divisor must be a positive safe integer.');
  }

  const numerator = BigInt(a) * BigInt(b);
  const denom = BigInt(divisor);
  const absNum = numerator < 0n ? -numerator : numerator;
  const quotient = absNum / denom;
  const remainder = absNum % denom;
  const rounded = remainder * 2n >= denom ? quotient + 1n : quotient;
  const signed = numerator < 0n ? -rounded : rounded;

  const asNumber = Number(signed);
  if (!Number.isSafeInteger(asNumber)) {
    throw new FinancialOverflowError('Scaled calculation exceeded Number.MAX_SAFE_INTEGER.');
  }
  return asNumber;
}

/**
 * Formats integer paise in Indian Numbering System (en-IN) without floating-point money math.
 * Example: 1250050 -> "₹12,500.50", 350000 -> "₹3,500"
 */
export function formatInrFromPaise(
  paise: number,
  options: { showPaise?: boolean; showSign?: boolean } = {},
): string {
  if (!Number.isSafeInteger(paise)) {
    throw new FinancialOverflowError(`Cannot format non-integer paise: ${String(paise)}`);
  }

  const isNegative = paise < 0;
  const absPaise = Math.abs(paise);
  const wholeRupees = Math.floor(absPaise / 100);
  const remainderPaise = absPaise % 100;

  const formattedRupees = new Intl.NumberFormat('en-IN').format(wholeRupees);
  const shouldShowPaise = options.showPaise ?? remainderPaise !== 0;
  const paiseSuffix = shouldShowPaise ? `.${String(remainderPaise).padStart(2, '0')}` : '';

  const sign = isNegative ? '-' : options.showSign && paise > 0 ? '+' : '';
  return `${sign}₹${formattedRupees}${paiseSuffix}`;
}

/**
 * Formats India-local date safely in Asia/Kolkata timezone.
 */
export function formatIndiaDate(isoDateOrTimestamp: string, locale: 'kn' | 'en'): string {
  const date = new Date(isoDateOrTimestamp);
  if (Number.isNaN(date.getTime())) {
    return isoDateOrTimestamp;
  }
  const intlLocale = locale === 'kn' ? 'kn-IN' : 'en-IN';
  return new Intl.DateTimeFormat(intlLocale, {
    dateStyle: 'medium',
    timeZone: 'Asia/Kolkata',
  }).format(date);
}
