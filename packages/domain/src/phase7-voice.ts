import type {
  VoiceAmbiguityFlag,
  VoiceIntentType,
  VoiceLocale,
  VoiceParsedIntent,
} from '@gahariel/schemas';
import { formatInrFromPaise } from './money.js';

export interface VoiceConfirmationFact {
  labelEn: string;
  labelKn: string;
  valueEn: string;
  valueKn: string;
}

export interface VoiceConfirmationSummary {
  intentType: VoiceIntentType;
  requiresExplicitConfirm: boolean;
  headlineEn: string;
  headlineKn: string;
  spokenReadBackEn: string;
  spokenReadBackKn: string;
  facts: VoiceConfirmationFact[];
}

export interface VoiceParseResult {
  parsedIntent: VoiceParsedIntent;
  ambiguityFlags: VoiceAmbiguityFlag[];
  confirmationSummary: VoiceConfirmationSummary;
}

const KANNADA_DIGITS: Record<string, string> = {
  '೦': '0',
  '೧': '1',
  '೨': '2',
  '೩': '3',
  '೪': '4',
  '೫': '5',
  '೬': '6',
  '೭': '7',
  '೮': '8',
  '೯': '9',
};

const EN_SMALL_NUMS: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

const KN_SMALL_NUMS: Record<string, number> = {
  ಸೊನ್ನೆ: 0,
  ಒಂದು: 1,
  ಎರಡು: 2,
  ಮೂರು: 3,
  ನಾಲ್ಕು: 4,
  ಐದು: 5,
  ಆರು: 6,
  ಏಳು: 7,
  ಎಂಟು: 8,
  ಒಂಬತ್ತು: 9,
  ಹತ್ತು: 10,
  ಇಪ್ಪತ್ತು: 20,
  ಮೂವತ್ತು: 30,
  ನಲವತ್ತು: 40,
  ಐವತ್ತು: 50,
  ಅರವತ್ತು: 60,
  ಎಪ್ಪತ್ತು: 70,
  ಎಂಬತ್ತು: 80,
  ತೊಂಬತ್ತು: 90,
};

const SCALE_WORDS: Record<string, number> = {
  hundred: 100,
  ನೂರು: 100,
  ನೂರ: 100,
  thousand: 1_000,
  ಸಾವಿರ: 1_000,
  lakh: 100_000,
  lakhs: 100_000,
  ಲಕ್ಷ: 100_000,
  crore: 10_000_000,
  crores: 10_000_000,
  ಕೋಟಿ: 10_000_000,
};

function hasUnsupportedScript(text: string): boolean {
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    if (
      (cp >= 0x0900 && cp <= 0x097f) ||
      (cp >= 0x0b80 && cp <= 0x0bff) ||
      (cp >= 0x0c00 && cp <= 0x0c7f) ||
      (cp >= 0x0d00 && cp <= 0x0d7f)
    ) {
      return true;
    }
  }
  return false;
}

function hasKannadaScript(text: string): boolean {
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp >= 0x0c80 && cp <= 0x0cff) return true;
  }
  return false;
}

/**
 * Converts Kannada numerals (೦-೯) to ASCII digits and collapses repeated ASR phrases.
 */
export function normalizeVoiceTranscript(raw: string): string {
  const withAsciiDigits = Array.from(raw, (ch) => KANNADA_DIGITS[ch] ?? ch).join('');
  const collapsedSpaces = withAsciiDigits.replace(/\s+/g, ' ').trim();

  // Deduplicate immediate repeated words or 2-3 word ASR echo loops (e.g., "cement 500 cement 500")
  const tokens = collapsedSpaces.split(' ');
  const deduped: string[] = [];
  let i = 0;
  while (i < tokens.length) {
    if (
      i + 3 < tokens.length &&
      tokens[i]?.toLowerCase() === tokens[i + 2]?.toLowerCase() &&
      tokens[i + 1]?.toLowerCase() === tokens[i + 3]?.toLowerCase()
    ) {
      deduped.push(tokens[i]!, tokens[i + 1]!);
      i += 4;
      continue;
    }
    if (i + 1 < tokens.length && tokens[i]?.toLowerCase() === tokens[i + 1]?.toLowerCase()) {
      deduped.push(tokens[i]!);
      i += 2;
      continue;
    }
    deduped.push(tokens[i]!);
    i += 1;
  }

  return deduped.join(' ');
}

/**
 * Parses a decimal string into exact integer paise (× 100) or milli-units (× 1000) without floats.
 */
export function decimalStringToScaledInt(raw: string, scale: 100 | 1000): number | null {
  const clean = raw.replace(/,/g, '').trim();
  const match = /^(\d+)(?:\.(\d+))?$/.exec(clean);
  if (!match) return null;
  const whole = Number.parseInt(match[1] ?? '0', 10);
  if (!Number.isSafeInteger(whole)) return null;
  const fracDigits = match[2] ?? '';
  const digitsNeeded = scale === 100 ? 2 : 3;
  const padded = (fracDigits + '000').slice(0, digitsNeeded);
  const frac = Number.parseInt(padded, 10);
  const result = whole * scale + frac;
  return Number.isSafeInteger(result) ? result : null;
}

interface ExtractedNumber {
  valueScaled: number; // integer * 1000 (milli) for precision across both rupees and quantities
  rawText: string;
}

/**
 * Extracts numeric expressions (digits, Kannada/English words, scales) in order of appearance,
 * plus whether a mid-sentence correction keyword was detected.
 */
export function extractNumbersFromText(normalizedText: string): {
  numbers: ExtractedNumber[];
  correctionDetected: boolean;
} {
  const correctionDetected =
    /\b(?:no|not|actually|sorry|correction|change to)\b|(?:\s|^)(?:ಅಲ್ಲ|ಇಲ್ಲ|ಬದಲು|ಕ್ಷಮಿಸಿ)(?:\s|$)/i.test(
      normalizedText,
    );

  // Split by correction cues if present so we can inspect both, preferring the post-correction segment
  const tokens = normalizedText
    .replace(/[₹,]/g, ' ')
    .replace(/([0-9]+(?:\.[0-9]+)?)/g, ' $1 ')
    .split(/\s+/)
    .filter(Boolean);

  const numbers: ExtractedNumber[] = [];
  let current = 0;
  let total = 0;
  let hasActive = false;
  let activeParts: string[] = [];

  const flush = () => {
    if (!hasActive) return;
    const val = (total + current) * 1000;
    if (Number.isSafeInteger(val) && val > 0) {
      numbers.push({ valueScaled: val, rawText: activeParts.join(' ') });
    }
    current = 0;
    total = 0;
    hasActive = false;
    activeParts = [];
  };

  for (const tok of tokens) {
    const low = tok.toLowerCase();
    if (/^\d+(?:\.\d+)?$/.test(low)) {
      const scaled = decimalStringToScaledInt(low, 1000);
      if (scaled !== null) {
        if (hasActive && current === 0 && total === 0) {
          flush();
        }
        // If followed by a scale word like "lakh" or "thousand", hold in current
        if (!hasActive) {
          const wholeOrFrac = scaled / 1000;
          current = wholeOrFrac;
          hasActive = true;
          activeParts.push(tok);
        } else {
          flush();
          current = scaled / 1000;
          hasActive = true;
          activeParts.push(tok);
        }
        continue;
      }
    }

    if (low in EN_SMALL_NUMS) {
      current += EN_SMALL_NUMS[low]!;
      hasActive = true;
      activeParts.push(tok);
      continue;
    }

    if (tok in KN_SMALL_NUMS) {
      current += KN_SMALL_NUMS[tok]!;
      hasActive = true;
      activeParts.push(tok);
      continue;
    }

    if (tok === 'ಅರ್ಧ' || low === 'half') {
      current += 0.5;
      hasActive = true;
      activeParts.push(tok);
      continue;
    }

    const scale = SCALE_WORDS[low] ?? SCALE_WORDS[tok];
    if (scale !== undefined) {
      if (!hasActive) {
        current = 1;
        hasActive = true;
      }
      if (scale === 100) {
        current = (current === 0 ? 1 : current) * 100;
      } else {
        total += (current === 0 ? 1 : current) * scale;
        current = 0;
      }
      activeParts.push(tok);
      continue;
    }

    if (low === 'and' || tok === 'ಮತ್ತು') {
      if (hasActive) {
        activeParts.push(tok);
        continue;
      }
    }

    flush();
  }
  flush();

  return { numbers, correctionDetected };
}

function hasMatch(
  lowText: string,
  rawText: string,
  enRe: RegExp | null,
  knTerms: string[],
): boolean {
  if (enRe && enRe.test(lowText)) return true;
  return knTerms.some((term) => rawText.includes(term));
}

function detectUnit(text: string): string | undefined {
  const low = text.toLowerCase();
  if (hasMatch(low, text, /\bbags?\b/, ['ಚೀಲ', 'ಬ್ಯಾಗ್'])) return 'bags';
  if (hasMatch(low, text, /\b(?:kg|kilos?|kilograms?)\b/, ['ಕೆಜಿ'])) return 'kg';
  if (hasMatch(low, text, /\b(?:tonnes?|tons?)\b/, ['ಟನ್'])) return 'tonnes';
  if (hasMatch(low, text, /\b(?:sq\s*ft|sqft)\b/, ['ಚದರ ಅಡಿ'])) return 'sq ft';
  if (/\b(?:cu\s*ft|cuft|cft)\b/.test(low)) return 'cu ft';
  if (hasMatch(low, text, /\b(?:litres?|liters?|ltr)\b/, ['ಲೀಟರ್'])) return 'litres';
  if (hasMatch(low, text, /\b(?:meters?|metres?|m)\b/, ['ಮೀಟರ್'])) return 'm';
  if (hasMatch(low, text, /\b(?:pieces?|nos|pcs)\b/, ['ನಂ'])) return 'pieces';
  return undefined;
}

function detectPaymentMethod(
  text: string,
): 'cash' | 'upi' | 'bank_transfer' | 'cheque' | undefined {
  const low = text.toLowerCase();
  if (hasMatch(low, text, /\b(?:upi|gpay|phonepe|paytm)\b/, ['ಯುಪಿಐ'])) return 'upi';
  if (hasMatch(low, text, /\b(?:bank|neft|rtgs|imps|transfer)\b/, ['ಬ್ಯಾಂಕ್']))
    return 'bank_transfer';
  if (hasMatch(low, text, /\b(?:cheque|check)\b/, ['ಚೆಕ್'])) return 'cheque';
  if (hasMatch(low, text, /\bcash\b/, ['ನಗದು'])) return 'cash';
  return undefined;
}

function detectExpenseCategory(
  text: string,
):
  | 'material'
  | 'labour'
  | 'subcontractor'
  | 'equipment'
  | 'transport'
  | 'demolition'
  | 'permit'
  | 'other' {
  const low = text.toLowerCase();
  if (
    hasMatch(low, text, /\b(?:cement|steel|sand|bricks?|aggregate|wood|paint|tile)\b/, [
      'ಸಿಮೆಂಟ್',
      'ಕಬ್ಬಿಣ',
      'ಮರಳು',
      'ಇಟ್ಟಿಗೆ',
    ])
  ) {
    return 'material';
  }
  if (
    hasMatch(low, text, /\b(?:diesel|fuel|transport|auto|lorry|tempo)\b/, [
      'ಟ್ರಾನ್ಸ್‌ಪೋರ್ಟ್',
      'ಡೀಸೆಲ್',
      'ಬಾಡಿಗೆ',
    ])
  ) {
    return 'transport';
  }
  if (hasMatch(low, text, /\b(?:jcb|crane|mixer|equipment|machine)\b/, ['ಯಂತ್ರ']))
    return 'equipment';
  if (
    hasMatch(
      low,
      text,
      /\b(?:labour|coolie|mason|helper|maistri|shuttering|scaffolder|bar bender|steel fixer|concrete worker|waterproofing|granite|gypsum|fabricator|jcb|hvac|borewell|security guard)\b/,
      [
        'ಕೂಲಿ',
        'ಮೇಸ್ತ್ರಿ',
        'ಮೈಸ್ತ್ರಿ',
        'ಬಾರ್ ಬೆಂಡರ್',
        'ಶಟರಿಂಗ್',
        'ಸ್ಕ್ಯಾಫೋಲ್ಡರ್',
        'ಕಾಂಕ್ರೀಟ್',
        'ವಾಟರ್‌ಪ್ರೂಫಿಂಗ್',
        'ಗ್ರಾನೈಟ್',
        'ಜೆಸಿಬಿ',
        'ಬೋರ್‌ವೆಲ್',
      ],
    )
  )
    return 'labour';
  if (/\b(?:subcontract|electrician|plumber)\b/.test(low)) return 'subcontractor';
  if (/\b(?:demolition|breaking)\b/.test(low)) return 'demolition';
  if (hasMatch(low, text, /\b(?:permit|approval|plan)\b/, ['ಪರವಾನಗಿ'])) return 'permit';
  return 'other';
}

function detectShiftSlot(text: string): 'morning' | 'evening' | 'night' | 'overnight' | undefined {
  const low = text.toLowerCase();
  if (hasMatch(low, text, /\bovernight\b/, ['ರಾತ್ರಿ ಪೂರ್ತಿ'])) return 'overnight';
  if (hasMatch(low, text, /\bnight\b/, ['ರಾತ್ರಿ'])) return 'night';
  if (hasMatch(low, text, /\bevening\b/, ['ಸಂಜೆ'])) return 'evening';
  if (hasMatch(low, text, /\bmorning\b/, ['ಬೆಳಿಗ್ಗೆ'])) return 'morning';
  return undefined;
}

function detectLocaleScript(
  normalizedText: string,
  requestedLocale: VoiceLocale,
): 'kn' | 'en' | 'mixed' | 'unsupported' {
  if (hasUnsupportedScript(normalizedText)) {
    return 'unsupported';
  }
  const hasKn = hasKannadaScript(normalizedText);
  const hasEn = /[a-zA-Z]{2,}/.test(normalizedText);
  if (hasKn && hasEn) return 'mixed';
  if (hasKn) return 'kn';
  if (hasEn) return 'en';
  return requestedLocale === 'kn-IN' ? 'kn' : 'en';
}

/**
 * Deterministic VoiceOS intent parser for Kannada & English construction commands.
 * Pure, side-effect free, zero floating-point currency.
 */
export function parseVoiceUtterance(input: {
  transcriptText: string;
  locale: VoiceLocale;
  projectId?: string;
  referenceDate: string;
}): VoiceParseResult {
  const normalizedTranscript = normalizeVoiceTranscript(input.transcriptText);
  const detectedLocale = detectLocaleScript(normalizedTranscript, input.locale);
  const ambiguityFlags: VoiceAmbiguityFlag[] = [];

  if (detectedLocale === 'unsupported') {
    const parsedIntent: VoiceParsedIntent = {
      intentType: 'unknown_or_clarify',
      detectedLocale: 'unsupported',
      confidenceBps: 0,
      normalizedTranscript,
      ...(input.projectId ? { projectId: input.projectId } : {}),
    };
    ambiguityFlags.push({
      field: 'locale',
      reasonCode: 'unsupported_language',
      messageEn: 'Kannada and English only. Please speak in Kannada or English.',
      messageKn: 'ಕನ್ನಡ ಮತ್ತು ಇಂಗ್ಲಿಷ್ ಮಾತ್ರ ಬೆಂಬಲಿತವಾಗಿದೆ. ದಯವಿಟ್ಟು ಕನ್ನಡ ಅಥವಾ ಇಂಗ್ಲಿಷ್‌ನಲ್ಲಿ ಮಾತನಾಡಿ.',
      candidates: [],
    });
    return {
      parsedIntent,
      ambiguityFlags,
      confirmationSummary: buildVoiceConfirmationSummary(parsedIntent, ambiguityFlags),
    };
  }

  const { numbers, correctionDetected } = extractNumbersFromText(normalizedTranscript);
  const lastNumber = numbers.length > 0 ? numbers[numbers.length - 1]! : undefined;
  const firstNumber = numbers.length > 0 ? numbers[0]! : undefined;

  if (correctionDetected && numbers.length >= 2 && lastNumber) {
    ambiguityFlags.push({
      field: 'amountPaise',
      reasonCode: 'number_correction_detected',
      messageEn: `Detected self-correction; using ${Math.round(lastNumber.valueScaled / 1000)}.`,
      messageKn: `ತಿದ್ದುಪಡಿ ಗುರುತಿಸಲಾಗಿದೆ; ${Math.round(lastNumber.valueScaled / 1000)} ಬಳಸಲಾಗುತ್ತಿದೆ.`,
      candidates: [],
    });
  }

  const low = normalizedTranscript.toLowerCase();
  const unit = detectUnit(normalizedTranscript);
  const paymentMethod = detectPaymentMethod(normalizedTranscript) ?? 'cash';
  const shiftSlot = detectShiftSlot(normalizedTranscript) ?? 'morning';

  // Choose intent deterministically by explicit domain keywords
  let intentType: VoiceIntentType;
  let confidenceBps: number;

  if (
    hasMatch(
      low,
      normalizedTranscript,
      /\b(?:saturday accounts?|this week(?:'s)? accounts?|last week(?:'s)? accounts?|weekly accounts?)\b/,
      ['ಶನಿವಾರ ಲೆಕ್ಕ', 'ಶನಿವಾರದ ಲೆಕ್ಕ', 'ವಾರದ ಲೆಕ್ಕ', 'ವಾರದ ಹಣಕಾಸು'],
    )
  ) {
    intentType = 'query_saturday_accounts';
    confidenceBps = 9200;
  } else if (
    hasMatch(
      low,
      normalizedTranscript,
      /\b(?:supplier balance|owe suppliers?|supplier payable|supplier advance)\b/,
      ['ಪೂರೈಕೆದಾರರ ಬಾಕಿ', 'ಸಪ್ಲೈಯರ್ ಬಾಕಿ'],
    )
  ) {
    intentType = 'query_supplier_balance';
    confidenceBps = 9100;
  } else if (
    hasMatch(low, normalizedTranscript, /\b(?:paid supplier|pay supplier|supplier payment)\b/, [
      'ಸಪ್ಲೈಯರ್ ಪಾವತಿ',
      'ಪೂರೈಕೆದಾರರಿಗೆ ಪಾವತಿ',
    ])
  ) {
    intentType = 'record_supplier_payment';
    confidenceBps = 9000;
  } else if (
    hasMatch(
      low,
      normalizedTranscript,
      /\b(?:credit purchase|purchased .* from|supplier purchase)\b/,
      ['ಸಾಲದ ಖರೀದಿ', 'ಸಪ್ಲೈಯರ್ ಖರೀದಿ'],
    )
  ) {
    intentType = 'record_supplier_purchase';
    confidenceBps = 9000;
  } else if (
    hasMatch(
      low,
      normalizedTranscript,
      /\b(?:what work can start|ready tasks?|can start today|next task)\b/,
      ['ಯಾವ ಕೆಲಸ ಶುರು', 'ಶುರು ಮಾಡಬಹುದು'],
    )
  ) {
    intentType = 'query_task_readiness';
    confidenceBps = 9100;
  } else if (
    hasMatch(
      low,
      normalizedTranscript,
      /\b(?:what is blocked|blocked tasks?|why blocked|task blockers?)\b/,
      ['ಯಾವ ಕೆಲಸ ತಡೆಯಾಗಿದೆ', 'ತಡೆಯಾದ ಕೆಲಸ'],
    )
  ) {
    intentType = 'query_task_blockers';
    confidenceBps = 9100;
  } else if (
    hasMatch(
      low,
      normalizedTranscript,
      /\b(?:hidden work|concealed|waterproofing|conduit|plumbing line|rebar)\b/,
      ['ಅಡಗಿದ ಕೆಲಸ', 'ಕನ್ಸೀಲ್ಡ್', 'ವಾಟರ್‌ಪ್ರೂಫಿಂಗ್'],
    )
  ) {
    intentType = 'create_hidden_work_draft';
    confidenceBps = 9000;
  } else if (
    hasMatch(
      low,
      normalizedTranscript,
      /\b(?:task completed|work completed|mark task done|work finished)\b/,
      ['ಕೆಲಸ ಮುಗಿದಿದೆ', 'ಕೆಲಸ ಪೂರ್ಣ'],
    )
  ) {
    intentType = 'report_task_completed';
    confidenceBps = 9000;
  } else if (
    hasMatch(
      low,
      normalizedTranscript,
      /\b(?:inspection status|check inspection|pending inspection)\b/,
      ['ತಪಾಸಣೆ ಸ್ಥಿತಿ', 'ತಪಾಸಣೆ ಬಾಕಿ'],
    )
  ) {
    intentType = 'query_inspection_status';
    confidenceBps = 9000;
  } else if (
    hasMatch(
      low,
      normalizedTranscript,
      /\b(?:warranty|defect repair|defect correction|rectification)\b/,
      ['ವಾರಂಟಿ', 'ದೋಷ ಸರಿಪಡಿಸಿ', 'ದುರಸ್ತಿ ವೆಚ್ಚ'],
    )
  ) {
    intentType = 'record_warranty_defect';
    confidenceBps = 8800;
  } else if (
    hasMatch(
      low,
      normalizedTranscript,
      /\b(?:lifecycle|completion status|handover status|outstanding payment|building summary)\b/,
      ['ಕಾಮಗಾರಿ ಸ್ಥಿತಿ', 'ಹಸ್ತಾಂತರ ಸ್ಥಿತಿ', 'ಬಾಕಿ ಹಣ ಎಷ್ಟು'],
    )
  ) {
    intentType = 'query_project_lifecycle';
    confidenceBps = 9000;
  } else if (
    hasMatch(
      low,
      normalizedTranscript,
      /\b(?:building passport|handover passport|warranty status)\b/,
      ['ಕಟ್ಟಡ ಪಾಸ್‌ಪೋರ್ಟ್', 'ಹಸ್ತಾಂತರ'],
    )
  ) {
    intentType = 'query_building_passport';
    confidenceBps = 9000;
  } else if (
    hasMatch(
      low,
      normalizedTranscript,
      /\b(?:hire workers?|urgent workers?|need masons?|need helpers?|need bar benders?|need scaffolders?|need shuttering|need maistri)\b/,
      ['ಕೆಲಸಗಾರರು ಬೇಕು', 'ತುರ್ತು ಕೆಲಸಗಾರರು', 'ಮೈಸ್ತ್ರಿ ಬೇಕು', 'ಬಾರ್ ಬೆಂಡರ್ ಬೇಕು', 'ಶಟರಿಂಗ್ ಬೇಕು'],
    )
  ) {
    intentType = 'request_urgent_worker_hire';
    confidenceBps = 8800;
  } else if (
    hasMatch(low, normalizedTranscript, /\b(?:evening briefing|daily summary|end of day)\b/, [
      'ಸಂಜೆ ವರದಿ',
      'ದಿನದ ಸಾರಾಂಶ',
    ])
  ) {
    intentType = 'evening_briefing';
    confidenceBps = 9500;
  } else if (
    hasMatch(
      low,
      normalizedTranscript,
      /\b(?:profit|margin|cash inflow|outstanding|how much.*(?:left|expense|spent)|today'?s?\s+expenses?|daily\s+expenses?|total\s+expenses?|read\s+(?:today'?s?\s+)?expenses?|show\s+(?:today'?s?\s+)?expenses?|summary)\b/,
      [
        'ಲಾಭ',
        'ಬಾಕಿ',
        'ಆದಾಯ',
        'ಲೆಕ್ಕ',
        'ಖರ್ಚು ಎಷ್ಟು',
        'ಇವತ್ತಿನ ಖರ್ಚು',
        'ಒಟ್ಟು ಖರ್ಚು',
        'ಖರ್ಚು ತೋರಿಸು',
        'ಖರ್ಚು ಓದು',
      ],
    )
  ) {
    intentType = 'query_financial_summary';
    confidenceBps = 9100;
  } else if (
    hasMatch(low, normalizedTranscript, /\b(?:open|go to|navigate|show)\b/, [
      'ತೆರೆ',
      'ತೋರಿಸು',
      'ಹೋಗು',
      'ಓಪನ್',
    ]) &&
    hasMatch(
      low,
      normalizedTranscript,
      /\b(?:projects?|sites?|workers?|labour|labor|money|finance|clients?|customers?|materials?|home)\b/,
      ['ಪ್ರಾಜೆಕ್ಟ್', 'ಸೈಟ್', 'ಕೆಲಸಗಾರ', 'ಹಣ', 'ಗ್ರಾಹಕ', 'ಸಾಮಗ್ರಿ', 'ಹೋಮ್', 'ಮನೆ'],
    )
  ) {
    intentType = 'navigate_workspace';
    confidenceBps = 9200;
  } else if (
    hasMatch(low, normalizedTranscript, /\b(?:quotation|quote|estimate)\b/, ['ಕೊಟೇಶನ್', 'ಅಂದಾಜು']) &&
    hasMatch(low, normalizedTranscript, /\b(?:revise|update|change rate)\b/, ['ರೇಟ್ ಬದಲಾಯಿಸಿ'])
  ) {
    intentType = 'revise_quotation_rate';
    confidenceBps = 8800;
  } else if (
    hasMatch(low, normalizedTranscript, /\b(?:quotation|quote|estimate)\b/, ['ಕೊಟೇಶನ್', 'ಅಂದಾಜು'])
  ) {
    intentType = 'create_quotation_draft';
    confidenceBps = 8800;
  } else if (
    hasMatch(
      low,
      normalizedTranscript,
      /\b(?:scope\s*lock|change request|extra work|add work|cancel scope|rework)\b/,
      ['ಹೆಚ್ಚುವರಿ ಕೆಲಸ', 'ಬದಲಾವಣೆ'],
    )
  ) {
    intentType = 'create_scopelock_draft';
    confidenceBps = 8800;
  } else if (
    hasMatch(
      low,
      normalizedTranscript,
      /\b(?:customer paid|received from|client payment|payment received)\b/,
      ['ಗ್ರಾಹಕ ಪಾವತಿ', 'ಹಣ ಬಂದಿದೆ'],
    ) ||
    (lastNumber !== undefined && /\breceived\b/.test(low) && !/\bbags?\b|\bstock\b/.test(low))
  ) {
    intentType = 'record_customer_payment';
    confidenceBps = 9000;
  } else if (
    hasMatch(low, normalizedTranscript, /\b(?:client update|post update|clientconnect)\b/, [
      'ಗ್ರಾಹಕರಿಗೆ ಮಾಹಿತಿ',
    ])
  ) {
    intentType = 'post_client_update';
    confidenceBps = 8800;
  } else if (
    hasMatch(low, normalizedTranscript, /\b(?:site report|daily report|dpr)\b/, ['ದಿನದ ವರದಿ'])
  ) {
    intentType = 'create_daily_site_report';
    confidenceBps = 8800;
  } else if (
    hasMatch(
      low,
      normalizedTranscript,
      /\b(?:weekly settlement|saturday settlement|settle wage)\b/,
      ['ವಾರದ ಪಾವತಿ', 'ಸೆಟಲ್'],
    )
  ) {
    intentType = 'weekly_settlement';
    confidenceBps = 9000;
  } else if (hasMatch(low, normalizedTranscript, /\badvance\b/, ['ಮುಂಗಡ'])) {
    intentType = 'record_worker_advance';
    confidenceBps = 9000;
  } else if (hasMatch(low, normalizedTranscript, /\b(?:leave|holiday|absent request)\b/, ['ರಜೆ'])) {
    intentType = 'request_leave';
    confidenceBps = 8800;
  } else if (
    hasMatch(low, normalizedTranscript, /\b(?:assign shift|schedule shift)\b/, ['ಪಾಳಿ', 'ಶಿಫ್ಟ್'])
  ) {
    intentType = 'assign_shift';
    confidenceBps = 8800;
  } else if (
    hasMatch(low, normalizedTranscript, /\b(?:attendance|present|half day|absent)\b/, [
      'ಹಾಜರಾತಿ',
      'ಬಂದಿದ್ದಾರೆ',
      'ಬಂದಿದ್ದಾನೆ',
      'ಬಂದಿದ್ದಾಳೆ',
      'ಬಂದಿಲ್ಲ',
      'ಅರ್ಧ ದಿನ',
      'ಗೈರು',
    ])
  ) {
    intentType = 'mark_attendance';
    confidenceBps = 9100;
  } else if (
    hasMatch(
      low,
      normalizedTranscript,
      /\b(?:stock|po delivery|received bags|consume|transfer material)\b/,
      ['ಸಾಮಗ್ರಿ', 'ಸ್ಟಾಕ್'],
    ) ||
    (unit !== undefined && /\b(?:receive|received|used|transfer|check)\b/.test(low))
  ) {
    intentType = 'material_stock_action';
    confidenceBps = 8800;
  } else if (
    hasMatch(low, normalizedTranscript, /\b(?:expense|spent|bought|paid for)\b/, [
      'ಖರ್ಚು',
      'ಕೊಂಡೆ',
      'ಕೊಟ್ಟೆ',
    ]) ||
    (lastNumber !== undefined &&
      hasMatch(
        low,
        normalizedTranscript,
        /\b(?:cement|steel|sand|diesel|transport|bricks|glass|tiles|tile|paint|wood|plywood|timber|pipe|pipes|wire|wiring|plumbing|electrical|hardware|granite|marble|aggregates|jelly|gravel|stone|blocks|labour|labor|rent|water|centring|shuttering)\b/,
        [
          'ಸಿಮೆಂಟ್',
          'ಕಬ್ಬಿಣ',
          'ಮರಳು',
          'ಡೀಸೆಲ್',
          'ಗಾಜು',
          'ಟೈಲ್ಸ್',
          'ಬಣ್ಣ',
          'ಮರ',
          'ಪೈಪ್',
          'ಕಲ್ಲು',
          'ಜಲ್ಲಿ',
          'ಇಟ್ಟಿಗೆ',
          'ಬಾಡಿಗೆ',
          'ನೀರು',
        ],
      ))
  ) {
    intentType = 'record_expense';
    confidenceBps = 8900;
  } else {
    intentType = 'unknown_or_clarify';
    confidenceBps = 2500;
  }

  // Convert scaled number to paise (rupees * 100) for monetary intents, or milli-units for quantities
  const activeNumber = correctionDetected && lastNumber ? lastNumber : (lastNumber ?? firstNumber);
  const monetaryPaise =
    activeNumber !== undefined ? Math.round((activeNumber.valueScaled / 1000) * 100) : undefined;
  const qtyMilli = firstNumber !== undefined ? Math.round(firstNumber.valueScaled) : undefined;

  const parsedIntent: VoiceParsedIntent = {
    intentType,
    detectedLocale,
    confidenceBps,
    normalizedTranscript,
    ...(input.projectId ? { projectId: input.projectId } : {}),
    workDate: input.referenceDate,
  };

  if (intentType === 'record_expense') {
    parsedIntent.category = detectExpenseCategory(normalizedTranscript);
    parsedIntent.paymentMethod = paymentMethod;
    parsedIntent.description = normalizedTranscript.slice(0, 180);
    if (monetaryPaise !== undefined) parsedIntent.amountPaise = monetaryPaise;
    else {
      ambiguityFlags.push({
        field: 'amountPaise',
        reasonCode: 'missing_required',
        messageEn: 'Please enter or speak the expense amount.',
        messageKn: 'ದಯವಿಟ್ಟು ಖರ್ಚಿನ ಮೊತ್ತವನ್ನು ನಮೂದಿಸಿ ಅಥವಾ ಹೇಳಿ.',
        candidates: [],
      });
    }
  } else if (
    intentType === 'record_worker_advance' ||
    intentType === 'weekly_settlement' ||
    intentType === 'record_customer_payment' ||
    intentType === 'record_supplier_purchase' ||
    intentType === 'record_supplier_payment' ||
    intentType === 'create_scopelock_draft' ||
    intentType === 'record_warranty_defect'
  ) {
    parsedIntent.paymentMethod = paymentMethod;
    if (monetaryPaise !== undefined) parsedIntent.amountPaise = monetaryPaise;
    else {
      ambiguityFlags.push({
        field: 'amountPaise',
        reasonCode: 'missing_required',
        messageEn: 'Please specify the amount in rupees.',
        messageKn: 'ದಯವಿಟ್ಟು ಮೊತ್ತವನ್ನು ರೂಪಾಯಿಗಳಲ್ಲಿ ತಿಳಿಸಿ.',
        candidates: [],
      });
    }
    if (intentType === 'create_scopelock_draft') {
      parsedIntent.scopeRequestType = /\bcancel|ರದ್ದು\b/.test(low)
        ? 'cancel_scope'
        : /\breduce|ಕಡಿಮೆ\b/.test(low)
          ? 'reduce_work'
          : /\brework|defect|ದೋಷ\b/.test(low)
            ? 'defect_rework'
            : 'add_work';
      parsedIntent.title = normalizedTranscript.slice(0, 120);
    }
  } else if (intentType === 'mark_attendance') {
    parsedIntent.shiftSlot = shiftSlot;
    parsedIntent.attendanceStatus =
      /\b(?:half|ಅರ್ಧ)\b/.test(low) || normalizedTranscript.includes('ಅರ್ಧ')
        ? 'half_day'
        : /\b(?:absent|ಗೈರು)\b/.test(low) ||
            normalizedTranscript.includes('ಬಂದಿಲ್ಲ') ||
            normalizedTranscript.includes('ಗೈರು')
          ? 'absent'
          : 'present';
  } else if (intentType === 'assign_shift') {
    parsedIntent.shiftSlot = shiftSlot;
  } else if (intentType === 'request_leave') {
    parsedIntent.leaveType = /\b(?:unpaid|ಸಂಬಳ ರಹಿತ)\b/.test(low)
      ? 'unpaid'
      : /\b(?:emergency|ತುರ್ತು)\b/.test(low)
        ? 'emergency'
        : 'paid';
  } else if (intentType === 'material_stock_action') {
    parsedIntent.materialAction = /\b(?:transfer|ವರ್ಗಾವಣೆ)\b/.test(low)
      ? 'transfer_stock'
      : /\b(?:consume|used|ಬಳಕೆ)\b/.test(low)
        ? 'consume_stock'
        : /\b(?:check|balance|ಎಷ್ಟಿದೆ)\b/.test(low)
          ? 'check_stock'
          : 'receive_po';
    if (qtyMilli !== undefined) parsedIntent.quantityMilli = qtyMilli;
    if (unit) parsedIntent.unit = unit;
  } else if (intentType === 'query_financial_summary') {
    parsedIntent.financialQueryType = /\b(?:profit|margin|ಲಾಭ)\b/.test(low)
      ? 'profit_margin'
      : /\b(?:inflow|received|ಆದಾಯ)\b/.test(low)
        ? 'cash_inflow'
        : /\b(?:outstanding|payable|ಬಾಕಿ)\b/.test(low)
          ? 'outstanding_payables'
          : 'project_summary';
  } else if (intentType === 'navigate_workspace') {
    parsedIntent.navigationTarget =
      /\bworkers?\b|\blabou?r\b/.test(low) || normalizedTranscript.includes('ಕೆಲಸಗಾರ')
        ? 'workers'
        : /\bmoney\b|\bfinance\b/.test(low) ||
            normalizedTranscript.includes('ಹಣ') ||
            normalizedTranscript.includes('ಲೆಕ್ಕ')
          ? 'money'
          : /\b(?:customers?|clients?)\b/.test(low) || normalizedTranscript.includes('ಗ್ರಾಹಕ')
            ? 'customers'
            : /\bmaterials?\b/.test(low) || normalizedTranscript.includes('ಸಾಮಗ್ರಿ')
              ? 'materials'
              : /\b(?:projects?|sites?)\b/.test(low) ||
                  normalizedTranscript.includes('ಸೈಟ್') ||
                  normalizedTranscript.includes('ಪ್ರಾಜೆಕ್ಟ್')
                ? 'projects'
                : 'home';
  } else if (intentType === 'create_quotation_draft') {
    parsedIntent.title = normalizedTranscript.slice(0, 120);
    parsedIntent.targetDocumentLanguage = /\b(?:in kannada|ಕನ್ನಡದಲ್ಲಿ)\b/.test(low) ? 'kn' : 'en';
    if (monetaryPaise !== undefined) parsedIntent.amountPaise = monetaryPaise;
  } else if (intentType === 'revise_quotation_rate') {
    if (monetaryPaise !== undefined) parsedIntent.unitRatePaise = monetaryPaise;
  } else if (intentType === 'create_daily_site_report' || intentType === 'post_client_update') {
    parsedIntent.title = normalizedTranscript.slice(0, 100);
    parsedIntent.description = normalizedTranscript.slice(0, 500);
  } else if (intentType === 'create_hidden_work_draft') {
    parsedIntent.title = normalizedTranscript.slice(0, 120);
    parsedIntent.description = normalizedTranscript.slice(0, 500);
    parsedIntent.hiddenWorkCategory = /\b(?:conduit|electrical|ವಿದ್ಯುತ್)\b/.test(low)
      ? 'concealed_electrical'
      : /\b(?:plumbing|pipe|ಪೈಪ್)\b/.test(low)
        ? 'concealed_plumbing'
        : /\b(?:waterproof|ವಾಟರ್‌ಪ್ರೂಫಿಂಗ್)\b/.test(low)
          ? 'waterproofing'
          : /\b(?:rebar|steel|ಕಬ್ಬಿಣ)\b/.test(low)
            ? 'reinforcement_steel'
            : 'other';
  } else if (intentType === 'report_task_completed') {
    parsedIntent.taskTitleHint = normalizedTranscript.slice(0, 140);
  }

  return {
    parsedIntent,
    ambiguityFlags,
    confirmationSummary: buildVoiceConfirmationSummary(parsedIntent, ambiguityFlags),
  };
}

/**
 * Builds an explicit bilingual (English + Kannada) visual & spoken confirmation summary.
 */
export function buildVoiceConfirmationSummary(
  intent: VoiceParsedIntent,
  ambiguityFlags: VoiceAmbiguityFlag[],
): VoiceConfirmationSummary {
  const requiresExplicitConfirm =
    intent.intentType !== 'query_financial_summary' &&
    intent.intentType !== 'evening_briefing' &&
    intent.intentType !== 'navigate_workspace' &&
    intent.intentType !== 'query_supplier_balance' &&
    intent.intentType !== 'query_saturday_accounts' &&
    intent.intentType !== 'query_task_readiness' &&
    intent.intentType !== 'query_task_blockers' &&
    intent.intentType !== 'query_inspection_status' &&
    intent.intentType !== 'query_building_passport' &&
    intent.intentType !== 'query_project_lifecycle' &&
    intent.intentType !== 'unknown_or_clarify' &&
    !(intent.intentType === 'material_stock_action' && intent.materialAction === 'check_stock');

  const facts: VoiceConfirmationFact[] = [];

  if (intent.supplierName) {
    facts.push({
      labelEn: 'Supplier',
      labelKn: 'ಸಪ್ಲೈಯರ್',
      valueEn: intent.supplierName,
      valueKn: intent.supplierName,
    });
  }
  if (intent.amountPaise !== undefined) {
    const formatted = formatInrFromPaise(intent.amountPaise);
    facts.push({
      labelEn: 'Amount',
      labelKn: 'ಮೊತ್ತ',
      valueEn: formatted,
      valueKn: formatted,
    });
  }
  if (intent.paidAtPurchasePaise !== undefined && intent.paidAtPurchasePaise > 0) {
    const paidFmt = formatInrFromPaise(intent.paidAtPurchasePaise);
    facts.push({
      labelEn: 'Initial Payment',
      labelKn: 'ಆರಂಭಿಕ ಪಾವತಿ',
      valueEn: paidFmt,
      valueKn: paidFmt,
    });
  }
  if (intent.quantityMilli !== undefined) {
    const qtyLabel = `${(intent.quantityMilli / 1000).toString()} ${intent.unit ?? 'units'}`;
    facts.push({
      labelEn: 'Quantity',
      labelKn: 'ಪ್ರಮಾಣ',
      valueEn: qtyLabel,
      valueKn: qtyLabel,
    });
  }
  if (intent.category) {
    facts.push({
      labelEn: 'Category',
      labelKn: 'ವಿಭಾಗ',
      valueEn: intent.category,
      valueKn: intent.category,
    });
  }
  if (intent.shiftSlot) {
    facts.push({
      labelEn: 'Shift',
      labelKn: 'ಪಾಳಿ',
      valueEn: intent.shiftSlot,
      valueKn: intent.shiftSlot,
    });
  }
  if (intent.workDate) {
    facts.push({
      labelEn: 'Date',
      labelKn: 'ದಿನಾಂಕ',
      valueEn: intent.workDate,
      valueKn: intent.workDate,
    });
  }

  const headlines: Record<VoiceIntentType, { en: string; kn: string }> = {
    record_expense: { en: 'Record Expense', kn: 'ಖರ್ಚು ದಾಖಲಿಸಿ' },
    mark_attendance: { en: 'Mark Worker Attendance', kn: 'ಕೆಲಸಗಾರರ ಹಾಜರಾತಿ ದಾಖಲಿಸಿ' },
    assign_shift: { en: 'Assign Shift', kn: 'ಪಾಳಿ ನಿಗದಿಪಡಿಸಿ' },
    request_leave: { en: 'Record Leave Request', kn: 'ರಜೆ ವಿನಂತಿ ದಾಖಲಿಸಿ' },
    record_worker_advance: { en: 'Record Worker Advance', kn: 'ಕೆಲಸಗಾರರ ಮುಂಗಡ ದಾಖಲಿಸಿ' },
    weekly_settlement: { en: 'Weekly Wage Settlement', kn: 'ವಾರದ ಕೂಲಿ ಸೆಟಲ್‌ಮೆಂಟ್' },
    query_financial_summary: { en: 'Financial Summary', kn: 'ಆರ್ಥಿಕ ಸಾರಾಂಶ' },
    material_stock_action: { en: 'Material Stock Action', kn: 'ಸಾಮಗ್ರಿ ಸ್ಟಾಕ್ ಕ್ರಮ' },
    create_quotation_draft: { en: 'Create Quotation Draft', kn: 'ಕೊಟೇಶನ್ ಕರಡು ರಚಿಸಿ' },
    revise_quotation_rate: { en: 'Revise Quotation Rate', kn: 'ಕೊಟೇಶನ್ ದರ ಪರಿಷ್ಕರಿಸಿ' },
    create_scopelock_draft: { en: 'Create Change Request Draft', kn: 'ಬದಲಾವಣೆ ವಿನಂತಿ ಕರಡು' },
    record_customer_payment: { en: 'Record Customer Payment', kn: 'ಗ್ರಾಹಕ ಪಾವತಿ ದಾಖಲಿಸಿ' },
    create_daily_site_report: { en: 'Save Daily Site Report', kn: 'ದಿನದ ಸೈಟ್ ವರದಿ ಉಳಿಸಿ' },
    evening_briefing: { en: 'Evening Business Briefing', kn: 'ಸಂಜೆ ವ್ಯಾಪಾರ ವರದಿ' },
    post_client_update: { en: 'Post Client Update', kn: 'ಗ್ರಾಹಕ ಮಾಹಿತಿ ಪ್ರಕಟಿಸಿ' },
    navigate_workspace: { en: 'Open Workspace', kn: 'ವಿಭಾಗ ತೆರೆಯಿರಿ' },
    record_supplier_purchase: { en: 'Record Supplier Credit Purchase', kn: 'ಸಪ್ಲೈಯರ್ ಖರೀದಿ ದಾಖಲಿಸಿ' },
    record_supplier_payment: { en: 'Record Supplier Payment', kn: 'ಸಪ್ಲೈಯರ್ ಪಾವತಿ ದಾಖಲಿಸಿ' },
    query_supplier_balance: { en: 'Supplier Balance Summary', kn: 'ಸಪ್ಲೈಯರ್ ಬಾಕಿ ವಿವರ' },
    query_saturday_accounts: { en: 'Saturday Weekly Accounts', kn: 'ಶನಿವಾರ ವಾರದ ಲೆಕ್ಕ' },
    request_urgent_worker_hire: { en: 'Draft Urgent Worker Request', kn: 'ತುರ್ತು ಕೆಲಸಗಾರರ ವಿನಂತಿ' },
    query_task_readiness: { en: 'Ready Tasks Summary', kn: 'ಶುರು ಮಾಡಬಹುದಾದ ಕೆಲಸಗಳು' },
    query_task_blockers: { en: 'Blocked Tasks & Reasons', kn: 'ತಡೆಯಾದ ಕೆಲಸಗಳು' },
    report_task_completed: { en: 'Mark Task Completed', kn: 'ಕೆಲಸ ಪೂರ್ಣಗೊಂಡಿದೆ ಎಂದು ದಾಖಲಿಸಿ' },
    create_hidden_work_draft: { en: 'Save Hidden Work Draft', kn: 'ಅಡಗಿದ ಕೆಲಸದ ಕರಡು ಉಳಿಸಿ' },
    query_inspection_status: { en: 'Inspection Status', kn: 'ತಪಾಸಣೆ ಸ್ಥಿತಿ' },
    query_building_passport: { en: 'Building Passport Summary', kn: 'ಕಟ್ಟಡ ಪಾಸ್‌ಪೋರ್ಟ್ ಸಾರಾಂಶ' },
    query_project_lifecycle: {
      en: 'Construction, Handover & Closure Status',
      kn: 'ಕಾಮಗಾರಿ, ಹಸ್ತಾಂತರ ಮತ್ತು ಹಣಕಾಸು ಸ್ಥಿತಿ',
    },
    record_warranty_defect: {
      en: 'Record Warranty / Defect Rectification',
      kn: 'ವಾರಂಟಿ / ದೋಷ ದುರಸ್ತಿ ದಾಖಲಿಸಿ',
    },
    unknown_or_clarify: { en: 'Needs Clarification', kn: 'ಸ್ಪಷ್ಟನೆ ಅಗತ್ಯವಿದೆ' },
  };

  const headline = headlines[intent.intentType];
  const supplierEn = intent.supplierName ? ` for ${intent.supplierName}` : '';
  const supplierKn = intent.supplierName ? ` (${intent.supplierName})` : '';
  const amountText =
    intent.amountPaise !== undefined ? ` ${formatInrFromPaise(intent.amountPaise)}` : '';
  const warnEn = ambiguityFlags.length > 0 ? ` (${ambiguityFlags[0]!.messageEn})` : '';
  const warnKn = ambiguityFlags.length > 0 ? ` (${ambiguityFlags[0]!.messageKn})` : '';

  return {
    intentType: intent.intentType,
    requiresExplicitConfirm,
    headlineEn: headline.en,
    headlineKn: headline.kn,
    spokenReadBackEn: `${headline.en}${supplierEn}${amountText}.${warnEn} Please confirm or fix.`,
    spokenReadBackKn: `${headline.kn}${supplierKn}${amountText}.${warnKn} ದಯವಿಟ್ಟು ಖಚಿತಪಡಿಸಿ ಅಥವಾ ಸರಿಪಡಿಸಿ.`,
    facts,
  };
}
