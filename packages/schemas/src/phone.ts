/**
 * Shared Indian (+91) & international E.164 phone normalization utilities.
 */

const INDIAN_MOBILE_TEN_DIGIT_RE = /^[6-9]\d{9}$/;
const INTL_E164_RE = /^\+[1-9]\d{7,14}$/;

/**
 * Normalizes Indian mobile formats (`9876543210`, `09876543210`, `919876543210`,
 * `+919876543210`, with spaces/dashes/parentheses) to `+91XXXXXXXXXX`, or validates
 * international E.164 (`+[1-9]\d{7,14}`). Returns `null` when invalid.
 */
export function normalizePhoneToE164(raw: string): string | null {
  const cleaned = raw.trim().replace(/[\s\-().]+/g, '');
  if (!cleaned) return null;

  if (INDIAN_MOBILE_TEN_DIGIT_RE.test(cleaned)) {
    return `+91${cleaned}`;
  }

  if (cleaned.startsWith('0') && INDIAN_MOBILE_TEN_DIGIT_RE.test(cleaned.slice(1))) {
    return `+91${cleaned.slice(1)}`;
  }

  if (cleaned.startsWith('91') && INDIAN_MOBILE_TEN_DIGIT_RE.test(cleaned.slice(2))) {
    return `+91${cleaned.slice(2)}`;
  }

  if (cleaned.startsWith('+91')) {
    const rest = cleaned.slice(3);
    return INDIAN_MOBILE_TEN_DIGIT_RE.test(rest) ? `+91${rest}` : null;
  }

  if (INTL_E164_RE.test(cleaned)) {
    return cleaned;
  }

  return null;
}

/**
 * Formats `+919876543210` cleanly as `+91 98765 43210`.
 */
export function formatIndianPhoneDisplay(e164: string): string {
  const trimmed = e164.trim();
  const match = /^\+91(\d{5})(\d{5})$/.exec(trimmed);
  if (match) {
    return `+91 ${match[1]} ${match[2]}`;
  }
  return trimmed;
}

/**
 * Returns raw numeric digits (without `+`) suitable for `https://wa.me/<digits>`.
 */
export function toWhatsAppDigits(e164: string): string {
  const normalized = normalizePhoneToE164(e164) ?? e164;
  return normalized.replace(/\D/g, '');
}
