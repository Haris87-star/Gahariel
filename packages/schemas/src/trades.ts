import { z } from 'zod';
import type { Locale } from './index.js';

export const CONSTRUCTION_TRADE_CATALOG = [
  { value: 'mason', en: 'Mason', kn: 'ಗಾರೆ ಮೇಸ್ತ್ರಿ' },
  { value: 'bar_bender', en: 'Bar Bender / Steel Fixer', kn: 'ಬಾರ್ ಬೆಂಡರ್' },
  { value: 'centering', en: 'Centering / Shuttering', kn: 'ಸೆಂಟರಿಂಗ್' },
  { value: 'plasterer', en: 'Plasterer', kn: 'ಪ್ಲಾಸ್ಟರಿಂಗ್' },
  { value: 'painter', en: 'Painter', kn: 'ಪೇಂಟರ್' },
  { value: 'electrician', en: 'Electrician', kn: 'ಎಲೆಕ್ಟ್ರಿಷಿಯನ್' },
  { value: 'plumber', en: 'Plumber', kn: 'ಪ್ಲಂಬರ್' },
  { value: 'carpenter', en: 'Carpenter', kn: 'ಕಾರ್ಪೆಂಟರ್ / ಬಡಗಿ' },
  { value: 'tile_granite', en: 'Tile / Granite Layer', kn: 'ಟೈಲ್ಸ್ / ಗ್ರಾನೈಟ್' },
  { value: 'welder_fabricator', en: 'Welder / Fabricator', kn: 'ವೆಲ್ಡರ್ / ಫ್ಯಾಬ್ರಿಕೇಟರ್' },
  { value: 'helper', en: 'Helper / Site Crew', kn: 'ಹೆಲ್ಪರ್ / ಕೂಲಿ' },
  { value: 'other', en: 'Other Trade', kn: 'ಇತರೆ ಕೆಲಸ' },
] as const;

export const constructionTradeCodeSchema = z.enum([
  'mason',
  'bar_bender',
  'centering',
  'plasterer',
  'painter',
  'electrician',
  'plumber',
  'carpenter',
  'tile_granite',
  'welder_fabricator',
  'helper',
  'other',
]);

export type ConstructionTradeCode = z.infer<typeof constructionTradeCodeSchema>;

const EXTENDED_TRADE_LABELS: Record<string, { en: string; kn: string }> = {
  steel_fixer: { en: 'Bar Bender / Steel Fixer', kn: 'ಬಾರ್ ಬೆಂಡರ್' },
  centring_worker: { en: 'Centering / Shuttering', kn: 'ಸೆಂಟರಿಂಗ್' },
  shuttering_carpenter: { en: 'Centering / Shuttering', kn: 'ಸೆಂಟರಿಂಗ್' },
  tile_worker: { en: 'Tile / Granite Layer', kn: 'ಟೈಲ್ಸ್ / ಗ್ರಾನೈಟ್' },
  granite_flooring_worker: { en: 'Tile / Granite Layer', kn: 'ಟೈಲ್ಸ್ / ಗ್ರಾನೈಟ್' },
  welder: { en: 'Welder / Fabricator', kn: 'ವೆಲ್ಡರ್ / ಫ್ಯಾಬ್ರಿಕೇಟರ್' },
  fabricator: { en: 'Welder / Fabricator', kn: 'ವೆಲ್ಡರ್ / ಫ್ಯಾಬ್ರಿಕೇಟರ್' },
  waterproofing_specialist: { en: 'Waterproofing Specialist', kn: 'ವಾಟರ್‌ಪ್ರೂಫಿಂಗ್ ತಜ್ಞ' },
  pop_gypsum_worker: { en: 'POP / Gypsum Worker', kn: 'ಪಿಒಪಿ / ಜಿಪ್ಸಮ್ ಕೆಲಸಗಾರ' },
  maistri: { en: 'Maistri / Crew Leader', kn: 'ಮೈಸ್ತ್ರಿ / ತಂಡದ ನಾಯಕ' },
  scaffolder: { en: 'Scaffolder', kn: 'ಸ್ಕ್ಯಾಫೋಲ್ಡರ್ / ಅಟ್ಟಣಿಗೆ' },
  concrete_worker: { en: 'Concrete Worker', kn: 'ಕಾಂಕ್ರೀಟ್ ಕೆಲಸಗಾರ' },
  excavation_jcb_operator: { en: 'Excavation / JCB Operator', kn: 'ಅಗೆತ / ಜೆಸಿಬಿ ಆಪರೇಟರ್' },
  hvac_technician: { en: 'HVAC Technician', kn: 'ಎಚ್‌ವಿಎಸಿ ತಂತ್ರಜ್ಞ' },
  aluminium_glass_installer: {
    en: 'Aluminium / Glass Installer',
    kn: 'ಅಲ್ಯೂಮಿನಿಯಂ / ಗಾಜು ಅಳವಡಿಕೆಗಾರ',
  },
  demolition_worker: { en: 'Demolition Worker', kn: 'ಕೆಡವುವ ಕೆಲಸಗಾರ' },
  borewell_worker: { en: 'Borewell Worker', kn: 'ಬೋರ್‌ವೆಲ್ ಕೆಲಸಗಾರ' },
  equipment_operator: { en: 'Equipment Operator', kn: 'ಯಂತ್ರೋಪಕರಣ ಆಪರೇಟರ್' },
  site_security_guard: { en: 'Site Security Guard', kn: 'ಸೈಟ್ ಭದ್ರತಾ ಸಿಬ್ಬಂದಿ' },
  custom: { en: 'Other Trade', kn: 'ಇತರೆ ಕೆಲಸ' },
};

const TRADE_LOOKUP = new Map<string, { en: string; kn: string }>([
  ...CONSTRUCTION_TRADE_CATALOG.map((item) => [item.value, { en: item.en, kn: item.kn }] as const),
  ...Object.entries(EXTENDED_TRADE_LABELS),
]);

const LEGACY_CHECK_TRADES = new Set([
  'mason',
  'helper',
  'carpenter',
  'centring_worker',
  'steel_fixer',
  'electrician',
  'plumber',
  'painter',
  'tile_worker',
  'welder',
  'other',
] as const);

const LEGACY_TRADE_MAP: Record<string, string> = {
  bar_bender: 'steel_fixer',
  steel_fixer: 'steel_fixer',
  centering: 'centring_worker',
  centring_worker: 'centring_worker',
  shuttering_carpenter: 'centring_worker',
  tile_granite: 'tile_worker',
  tile_worker: 'tile_worker',
  granite_flooring_worker: 'tile_worker',
  welder_fabricator: 'welder',
  welder: 'welder',
  fabricator: 'welder',
  plasterer: 'mason',
  mason: 'mason',
  painter: 'painter',
  electrician: 'electrician',
  plumber: 'plumber',
  carpenter: 'carpenter',
  helper: 'helper',
};

const STANDARD_ALIAS_MAP: Record<string, ConstructionTradeCode> = {
  steel_fixer: 'bar_bender',
  centring_worker: 'centering',
  shuttering_carpenter: 'centering',
  tile_worker: 'tile_granite',
  granite_flooring_worker: 'tile_granite',
  welder: 'welder_fabricator',
  fabricator: 'welder_fabricator',
  custom: 'other',
};

/**
 * Formats a construction trade code + optional custom trade label for EN/KN UI surfaces.
 */
export function formatTradeLabel(
  tradeCode: string | null | undefined,
  customLabel?: string | null | undefined,
  lang: Locale = 'en',
): string {
  const code = tradeCode?.trim();
  if (!code) return '';
  const trimmedCustom = customLabel?.trim() || '';
  if ((code === 'other' || code === 'custom') && trimmedCustom.length > 0) {
    return trimmedCustom;
  }
  const entry = TRADE_LOOKUP.get(code);
  if (entry) {
    return lang === 'kn' ? entry.kn : entry.en;
  }
  return code.replace(/_/g, ' ');
}

/**
 * Maps any Sprint 7.14 or extended trade code to a legacy 0003 `workers.trade_type` CHECK value.
 */
export function toLegacyWorkerTradeType(tradeCode: string | null | undefined): string {
  const code = tradeCode?.trim();
  if (!code) return 'helper';
  if (LEGACY_TRADE_MAP[code]) return LEGACY_TRADE_MAP[code]!;
  if (LEGACY_CHECK_TRADES.has(code as 'other')) return code;
  return 'other';
}

/**
 * Normalizes legacy worker codes (`steel_fixer`, `centring_worker`, etc.) into the 12-trade picker enum.
 */
export function normalizeStandardTradeCode(
  tradeCode: string | null | undefined,
): ConstructionTradeCode | null {
  const code = tradeCode?.trim();
  if (!code) return null;
  const direct = constructionTradeCodeSchema.safeParse(code);
  if (direct.success) return direct.data;
  if (STANDARD_ALIAS_MAP[code]) return STANDARD_ALIAS_MAP[code]!;
  return 'other';
}
