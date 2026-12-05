import type { Locale } from '@gahariel/schemas';

/** Exact string-to-paise parser supporting optional 2 decimal digits without floating-point arithmetic. */
export function parseRupeesToPaise(raw: string): number | null {
  const cleaned = raw.trim().replace(/,/g, '');
  if (!cleaned) return 0;
  const match = /^(\d{1,10})(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!match) return null;
  const rupees = BigInt(match[1] ?? '0');
  const paiseStr = (match[2] ?? '').padEnd(2, '0');
  const paise = rupees * 100n + BigInt(paiseStr);
  if (paise > 1_000_000_000_000n) return null;
  return Number(paise);
}

/** Exact signed rupee string-to-paise parser (supports leading +/- sign without floats). */
export function parseSignedRupeesToPaise(raw: string): number | null {
  const trimmed = raw.trim().replace(/,/g, '');
  if (!trimmed) return 0;
  const sign = trimmed.startsWith('-') ? -1 : 1;
  const unsigned = trimmed.replace(/^[+-]/, '');
  const abs = parseRupeesToPaise(unsigned);
  if (abs === null) return null;
  return abs === 0 ? 0 : sign * abs;
}

/** Exact string-to-milli-units parser supporting up to 3 decimal digits without floats. */
export function parseDecimalToMilli(raw: string): number | null {
  const cleaned = raw.trim().replace(/,/g, '');
  if (!cleaned) return null;
  const match = /^(\d{1,6})(?:\.(\d{1,3}))?$/.exec(cleaned);
  if (!match) return null;
  const whole = BigInt(match[1] ?? '0');
  const fracStr = (match[2] ?? '').padEnd(3, '0');
  const milli = whole * 1000n + BigInt(fracStr);
  if (milli > 1_000_000_000n) return null;
  return Number(milli);
}

/** Exact percent string (e.g. "18" or "18.00") to integer basis points without floats. */
export function parsePercentToBps(raw: string): number | null {
  const cleaned = raw.trim();
  if (!cleaned) return 0;
  const match = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!match) return null;
  const whole = Number.parseInt(match[1] ?? '0', 10);
  const frac = Number.parseInt((match[2] ?? '').padEnd(2, '0'), 10);
  const bps = whole * 100 + frac;
  if (bps < 0 || bps > 10_000) return null;
  return bps;
}

export function formatMilliUnits(milli: number): string {
  const whole = Math.floor(milli / 1000);
  const rem = milli % 1000;
  if (rem === 0) return String(whole);
  return `${whole}.${String(rem).padStart(3, '0').replace(/0+$/, '')}`;
}

export function createMutationId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `mut-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

export function todayIsoIst(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

export const CONSTRUCTION_CATEGORIES = [
  { value: 'residential_new', en: 'New Residential Home', kn: 'ಹೊಸ ಮನೆ ನಿರ್ಮಾಣ' },
  { value: 'renovation', en: 'Home Renovation', kn: 'ಮನೆ ನವೀಕರಣ' },
  { value: 'interior', en: 'Interior Fit-Out', kn: 'ಒಳಾಂಗಣ ಕೆಲಸ' },
  { value: 'commercial', en: 'Commercial Building', kn: 'ವಾಣಿಜ್ಯ ಕಟ್ಟಡ' },
  { value: 'repair', en: 'Structural Repair', kn: 'ದುರಸ್ತಿ ಕೆಲಸ' },
  { value: 'other', en: 'Other Construction', kn: 'ಇತರ ನಿರ್ಮಾಣ' },
] as const;

export const MEASUREMENT_UNITS = [
  { value: 'sqft', en: 'Sq. Ft', kn: 'ಚದರ ಅಡಿ' },
  { value: 'cft', en: 'Cu. Ft', kn: 'ಘನ ಅಡಿ' },
  { value: 'sqm', en: 'Sq. Metre', kn: 'ಚದರ ಮೀಟರ್' },
  { value: 'cum', en: 'Cu. Metre', kn: 'ಘನ ಮೀಟರ್' },
  { value: 'kg', en: 'Kilogram', kn: 'ಕೆ.ಜಿ.' },
  { value: 'bags', en: 'Bags', kn: 'ಚೀಲ' },
  { value: 'mtr', en: 'Metre', kn: 'ಮೀಟರ್' },
  { value: 'nos', en: 'Numbers', kn: 'ಸಂಖ್ಯೆ' },
  { value: 'days', en: 'Days', kn: 'ದಿನಗಳು' },
  { value: 'lump_sum', en: 'Lump Sum', kn: 'ಒಟ್ಟು ಮೊತ್ತ' },
] as const;

export const EXPENSE_CATEGORIES = [
  { value: 'cement', en: 'Cement', kn: 'ಸಿಮೆಂಟ್' },
  { value: 'steel', en: 'Steel', kn: 'ಕಬ್ಬಿಣ / ಸ್ಟೀಲ್' },
  { value: 'sand', en: 'Sand', kn: 'ಮರಳು' },
  { value: 'aggregates', en: 'Aggregates / Jelly', kn: 'ಜಲ್ಲಿ' },
  { value: 'bricks_blocks', en: 'Bricks & Blocks', kn: 'ಇಟ್ಟಿಗೆ / ಬ್ಲಾಕ್' },
  { value: 'labour', en: 'Casual Labour', kn: 'ದಿನಗೂಲಿ' },
  { value: 'transport', en: 'Transport / Auto', kn: 'ಸಾಗಣೆ' },
  { value: 'equipment', en: 'Equipment Hire', kn: 'ಯಂತ್ರೋಪಕರಣ' },
  { value: 'electrical_materials', en: 'Electrical Materials', kn: 'ವಿದ್ಯುತ್ ಸಾಮಗ್ರಿ' },
  { value: 'plumbing_materials', en: 'Plumbing Materials', kn: 'ಪ್ಲಂಬಿಂಗ್ ಸಾಮಗ್ರಿ' },
  { value: 'centring', en: 'Centring', kn: 'ಸೆಂಟರಿಂಗ್' },
  { value: 'subcontractors', en: 'Subcontractors', kn: 'ಉಪ-ಗುತ್ತಿಗೆ' },
  { value: 'site_utilities', en: 'Site Utilities (Water / Power)', kn: 'ನೀರು ಮತ್ತು ವಿದ್ಯುತ್' },
  { value: 'other', en: 'Other Expenses', kn: 'ಇತರ ಖರ್ಚು' },
] as const;

export const WORKER_TRADES = [
  { value: 'mason', en: 'Mason', kn: 'ಮೇಸ್ತ್ರಿ / ಗಾರೆ ಕೆಲಸಗಾರ' },
  { value: 'helper', en: 'Helper', kn: 'ಸಹಾಯಕ' },
  { value: 'maistri', en: 'Maistri / Crew Leader', kn: 'ಮೈಸ್ತ್ರಿ / ತಂಡದ ನಾಯಕ' },
  { value: 'carpenter', en: 'Carpenter', kn: 'ಬಡಗಿ' },
  { value: 'shuttering_carpenter', en: 'Shuttering Carpenter', kn: 'ಶಟರಿಂಗ್ ಬಡಗಿ' },
  { value: 'centring_worker', en: 'Centring Worker', kn: 'ಸೆಂಟರಿಂಗ್ ಕೆಲಸಗಾರ' },
  { value: 'scaffolder', en: 'Scaffolder', kn: 'ಸ್ಕ್ಯಾಫೋಲ್ಡರ್ / ಅಟ್ಟಣಿಗೆ ಕೆಲಸಗಾರ' },
  { value: 'steel_fixer', en: 'Bar Bender / Steel Fixer', kn: 'ಕಬ್ಬಿಣದ ಕೆಲಸಗಾರ / ಬಾರ್ ಬೆಂಡರ್' },
  { value: 'concrete_worker', en: 'Concrete Worker', kn: 'ಕಾಂಕ್ರೀಟ್ ಕೆಲಸಗಾರ' },
  { value: 'waterproofing_specialist', en: 'Waterproofing Specialist', kn: 'ವಾಟರ್‌ಪ್ರೂಫಿಂಗ್ ತಜ್ಞ' },
  {
    value: 'granite_flooring_worker',
    en: 'Granite / Flooring Worker',
    kn: 'ಗ್ರಾನೈಟ್ / ನೆಲಹಾಸು ಕೆಲಸಗಾರ',
  },
  { value: 'pop_gypsum_worker', en: 'POP / Gypsum Worker', kn: 'ಪಿಒಪಿ / ಜಿಪ್ಸಮ್ ಕೆಲಸಗಾರ' },
  { value: 'fabricator', en: 'Fabricator', kn: 'ಫ್ಯಾಬ್ರಿಕೇಟರ್ / ಲೋಹ ರಚನೆಗಾರ' },
  { value: 'excavation_jcb_operator', en: 'Excavation / JCB Operator', kn: 'ಅಗೆತ / ಜೆಸಿಬಿ ಆಪರೇಟರ್' },
  { value: 'hvac_technician', en: 'HVAC Technician', kn: 'ಎಚ್‌ವಿಎಸಿ / ಎಸಿ ತಂತ್ರಜ್ಞ' },
  {
    value: 'aluminium_glass_installer',
    en: 'Aluminium / Glass Installer',
    kn: 'ಅಲ್ಯೂಮಿನಿಯಂ / ಗಾಜು ಅಳವಡಿಕೆಗಾರ',
  },
  { value: 'demolition_worker', en: 'Demolition Worker', kn: 'ಕೆಡವುವ ಕೆಲಸಗಾರ' },
  { value: 'borewell_worker', en: 'Borewell Worker', kn: 'ಬೋರ್‌ವೆಲ್ ಕೆಲಸಗಾರ' },
  { value: 'equipment_operator', en: 'Equipment Operator', kn: 'ಯಂತ್ರೋಪಕರಣ ಆಪರೇಟರ್' },
  { value: 'site_security_guard', en: 'Site Security Guard', kn: 'ಸೈಟ್ ಭದ್ರತಾ ಸಿಬ್ಬಂದಿ' },
  { value: 'electrician', en: 'Electrician', kn: 'ಎಲೆಕ್ಟ್ರಿಷಿಯನ್' },
  { value: 'plumber', en: 'Plumber', kn: 'ಪ್ಲಂಬರ್' },
  { value: 'painter', en: 'Painter', kn: 'ಪೇಂಟರ್' },
  { value: 'tile_worker', en: 'Tile Worker', kn: 'ಟೈಲ್ಸ್ ಕೆಲಸಗಾರ' },
  { value: 'welder', en: 'Welder', kn: 'ವೆಲ್ಡರ್' },
  { value: 'custom', en: 'Custom Trade (Contractor-Defined)', kn: 'ವಿಶೇಷ / ಕಸ್ಟಮ್ ಕೆಲಸ' },
  { value: 'other', en: 'Other Trade', kn: 'ಇತರ ಕೆಲಸ' },
] as const;

export function formatWorkerTradeLabel(
  worker: {
    tradeType: string;
    customTradeLabel?: string | null | undefined;
    customTradeLabelKn?: string | null | undefined;
    secondaryTrades?: string[] | undefined;
  },
  locale: Locale,
): string {
  const base =
    worker.tradeType === 'custom' && (worker.customTradeLabel || worker.customTradeLabelKn)
      ? locale === 'kn'
        ? worker.customTradeLabelKn || worker.customTradeLabel || 'ವಿಶೇಷ ಕೆಲಸ'
        : worker.customTradeLabel || worker.customTradeLabelKn || 'Custom Trade'
      : labelFromCatalog(WORKER_TRADES, worker.tradeType, locale);
  const secondary = (worker.secondaryTrades ?? [])
    .filter((s) => s !== worker.tradeType)
    .map((s) => labelFromCatalog(WORKER_TRADES, s, locale));
  return secondary.length > 0 ? `${base} (+${secondary.join(', ')})` : base;
}

export const PAYMENT_METHODS = [
  { value: 'cash', en: 'Cash', kn: 'ನಗದು' },
  { value: 'upi', en: 'UPI', kn: 'ಯುಪಿಐ (UPI)' },
  { value: 'bank_transfer', en: 'Bank Transfer', kn: 'ಬ್ಯಾಂಕ್ ವರ್ಗಾವಣೆ' },
  { value: 'cheque', en: 'Cheque', kn: 'ಚೆಕ್' },
] as const;

export function labelFromCatalog<T extends readonly { value: string; en: string; kn: string }[]>(
  list: T,
  value: string,
  locale: Locale,
): string {
  const found = list.find((item) => item.value === value);
  return found ? found[locale] : value.replace(/_/g, ' ');
}
