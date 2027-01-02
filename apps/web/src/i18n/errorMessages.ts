import type { Locale } from '@gahariel/schemas';
import { ClientApiError } from '../lib/apiClient.js';

const ERROR_CODE_KN: Record<string, string> = {
  UNAUTHENTICATED: 'ಮುಂದುವರಿಯಲು ದಯವಿಟ್ಟು ಸೈನ್ ಇನ್ ಮಾಡಿ.',
  FORBIDDEN: 'ಈ ಕ್ರಿಯೆಗೆ ನಿಮಗೆ ಅನುಮತಿ ಇಲ್ಲ.',
  RECENT_AUTH_REQUIRED: 'ಸುರಕ್ಷತೆಗಾಗಿ ದಯವಿಟ್ಟು ಪಾಸ್‌ಕೀ ಮೂಲಕ ಮತ್ತೊಮ್ಮೆ ದೃಢೀಕರಿಸಿ.',
  RESTRICTED_REGISTRATION: 'ಈ ಪರಿಸರದಲ್ಲಿ ಆಹ್ವಾನ ಲಿಂಕ್ ಅಥವಾ ಪ್ರವೇಶ ಕೋಡ್ ಮೂಲಕ ಮಾತ್ರ ಖಾತೆ ತೆರೆಯಬಹುದು.',
  REGISTRATION_DISABLED: 'ಪ್ರಸ್ತುತ ಹೊಸ ನೋಂದಣಿ ಸ್ಥಗಿತಗೊಳಿಸಲಾಗಿದೆ.',
  BOOTSTRAP_LOCKED: 'ಸ್ಥಾಪಕ ಖಾತೆ ಈಗಾಗಲೇ ಸಿದ್ಧವಾಗಿದೆ ಮತ್ತು ಶಾಶ್ವತವಾಗಿ ಲಾಕ್ ಆಗಿದೆ.',
  VALIDATION_ERROR: 'ದಯವಿಟ್ಟು ನಮೂದಿಸಿದ ವಿವರಗಳನ್ನು ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
  NOT_FOUND: 'ಕೇಳಿದ ದಾಖಲೆ ಕಂಡುಬಂದಿಲ್ಲ.',
  VERSION_CONFLICT: 'ಈ ದಾಖಲೆ ಬೇರೆಯವರಿಂದ ಬದಲಾಗಿದೆ. ದಯವಿಟ್ಟು ಪುಟ ರಿಫ್ರೆಶ್ ಮಾಡಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
  CONTRACT_VERSION_STALE: 'ಒಪ್ಪಂದವು ಈಗಾಗಲೇ ಹೊಸ ಆವೃತ್ತಿಗೆ ಬದಲಾಗಿದೆ. ದಯವಿಟ್ಟು ಪುನಃ ಪರಿಶೀಲಿಸಿ ಉಳಿಸಿ.',
  SCOPELOCK_INVALID_TRANSITION: 'ಪ್ರಸ್ತುತ ಹಂತದಿಂದ ಈ ಬದಲಾವಣೆಯನ್ನು ಮಾಡಲು ಸಾಧ್ಯವಿಲ್ಲ.',
  SCOPELOCK_TERMINAL_STATE: 'ಮುಕ್ತಾಯಗೊಂಡ ಕೆಲಸದ ಬದಲಾವಣೆಯನ್ನು ಇನ್ನು ಬದಲಾಯಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ.',
  QUOTATION_IMMUTABLE: 'ಕಳುಹಿಸಿದ ಅಥವಾ ಒಪ್ಪಿದ ಕೊಟೇಷನ್ ಅನ್ನು ತಿದ್ದುಪಡಿ ಮಾಡಲು ಸಾಧ್ಯವಿಲ್ಲ.',
  CONTRACT_STAGE_IMMUTABLE: 'ಅಂತಿಮಗೊಂಡ ಒಪ್ಪಂದದ ನಿಯಮಗಳನ್ನು ನೇರವಾಗಿ ಬದಲಾಯಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ.',
  ATTENDANCE_DUPLICATE: 'ಈ ಕಾರ್ಮಿಕರಿಗೆ ಇಂದಿನ ಹಾಜರಾತಿ ಈಗಾಗಲೇ ದಾಖಲಾಗಿದೆ.',
  PROJECT_HAS_RECORDS: 'ಈ ಸೈಟ್‌ನಲ್ಲಿ ಈಗಾಗಲೇ ಲೆಕ್ಕಪತ್ರ ಅಥವಾ ಒಪ್ಪಂದಗಳಿರುವುದರಿಂದ ಅಳಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ.',
  SUPPORT_GRANT_REQUIRED: 'ಮಾಲೀಕರ ಅನುಮತಿ ದಾಖಲೆ (Support Grant) ಇಲ್ಲದೆ ವೀಕ್ಷಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ.',
  IDEMPOTENCY_KEY_REQUIRED: 'ದಾಖಲೆ ಸುರಕ್ಷತೆಗಾಗಿ ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
  IDEMPOTENCY_KEY_REUSE_MISMATCH: 'ಬೇರೆ ವಿವರಗಳೊಂದಿಗೆ ಹಳೆಯ ವಿನಂತಿಯನ್ನು ಮರುಬಳಕೆ ಮಾಡಲು ಸಾಧ್ಯವಿಲ್ಲ.',
  RATE_LIMITED: 'ತುಂಬಾ ಬಾರಿ ಪ್ರಯತ್ನಿಸಲಾಗಿದೆ. ದಯವಿಟ್ಟು ಸ್ವಲ್ಪ ಸಮಯದ ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
  CSRF_INVALID: 'ಸುರಕ್ಷತಾ ಟೋಕನ್ ಮುಗಿದಿದೆ. ದಯವಿಟ್ಟು ಪುಟವನ್ನು ರಿಫ್ರೆಶ್ ಮಾಡಿ.',
  ORIGIN_MISMATCH: 'ಅಸುರಕ್ಷಿತ ವಿನಂತಿಯನ್ನು ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ.',
  MEDIA_STORAGE_DEFERRED: 'ಕ್ಲೌಡ್ ಫೋಟೋ/ಆಡಿಯೋ ಸಂಗ್ರಹಣೆ ಇನ್ನೂ ಸಕ್ರಿಯಗೊಂಡಿಲ್ಲ.',
  PAYMENT_ALREADY_CONFIRMED: 'ಈ ಪಾವತಿ ಈಗಾಗಲೇ ದೃಢೀಕರಿಸಲ್ಪಟ್ಟಿದೆ.',
  PAYMENT_ALREADY_REVERSED: 'ಈ ಪಾವತಿ ಈಗಾಗಲೇ ರದ್ದುಪಡಿಸಲ್ಪಟ್ಟಿದೆ.',
  EXPENSE_ALREADY_REVERSED: 'ಈ ಖರ್ಚು ಈಗಾಗಲೇ ರದ್ದುಪಡಿಸಲ್ಪಟ್ಟಿದೆ.',
  OVERPAYMENT_OR_REFUND_EXCEEDS_RECEIPTS: 'ಮರುಪಾವತಿ ಮೊತ್ತವು ಸ್ವೀಕರಿಸಿದ ಹಣಕ್ಕಿಂತ ಹೆಚ್ಚಿರಬಾರದು.',
  SCHEDULE_CONFLICT: 'ಈ ಸಮಯದಲ್ಲಿ ಕಾರ್ಮಿಕರಿಗೆ ಮತ್ತೊಂದು ಶಿಫ್ಟ್ ಅಥವಾ ಅಡ್ಡಿ ಇದೆ.',
  FEATURE_NOT_ENTITLED: 'ಈ ಸೌಲಭ್ಯ ನಿಮ್ಮ ಪ್ರಸ್ತುತ ಯೋಜನೆಯಲ್ಲಿ ಲಭ್ಯವಿಲ್ಲ.',
  DUPLICATE_SITE_CODE: 'ಈ ಸೈಟ್ ಕೋಡ್ ಈಗಾಗಲೇ ಬಳಕೆಯಲ್ಲಿದೆ. ಸ್ವಯಂಚಾಲಿತ ಕೋಡ್‌ಗಾಗಿ ಇದನ್ನು ಖಾಲಿ ಬಿಡಿ.',
  PHONE_ALREADY_REGISTERED:
    'ಈ ಮೊಬೈಲ್ ಸಂಖ್ಯೆಯಿಂದ ಈಗಾಗಲೇ ಖಾತೆ ಇದೆ. ದಯವಿಟ್ಟು ಸೈನ್ ಇನ್ ಮಾಡಿ.',
  INVALID_PHONE: 'ದಯವಿಟ್ಟು ಮಾನ್ಯ 10-ಅಂಕಿಯ ಭಾರತೀಯ ಮೊಬೈಲ್ ಸಂಖ್ಯೆಯನ್ನು ನಮೂದಿಸಿ (+91).',
  RESET_LINK_UNAVAILABLE:
    'ಈ ಪಾಸ್‌ವರ್ಡ್ ಮರುಹೊಂದಿಸುವ ಲಿಂಕ್ ಅಮಾನ್ಯವಾಗಿದೆ, ಅವಧಿ ಮುಗಿದಿದೆ ಅಥವಾ ಈಗಾಗಲೇ ಬಳಸಲಾಗಿದೆ.',
  ROLE_MISMATCH:
    'ಈ ಖಾತೆಗೆ ಆಯ್ಕೆಮಾಡಿದ ಪಾತ್ರಕ್ಕೆ ಪ್ರವೇಶವಿಲ್ಲ. ದಯವಿಟ್ಟು ನಿಮ್ಮ ನಿಯೋಜಿತ ಪಾತ್ರವನ್ನು ಆರಿಸಿ ಸೈನ್ ಇನ್ ಮಾಡಿ.',
};

const ERROR_CODE_EN: Record<string, string> = {
  UNAUTHENTICATED: 'Please sign in to continue.',
  FORBIDDEN: 'You do not have permission to perform this action.',
  RECENT_AUTH_REQUIRED: 'Please verify your passkey again to authorize this sensitive change.',
  VERSION_CONFLICT: 'This record was updated elsewhere. Refresh and try again.',
  CONTRACT_VERSION_STALE:
    'The contract moved to a newer version. Rebase this change onto the latest version first.',
  SCOPELOCK_INVALID_TRANSITION: 'This status step is not allowed from the current change state.',
  SCOPELOCK_TERMINAL_STATE: 'Closed or completed change orders cannot be edited.',
  QUOTATION_IMMUTABLE: 'Issued quotations cannot be modified directly. Create a revision instead.',
  ATTENDANCE_DUPLICATE: 'Attendance is already recorded for this worker and shift.',
  PROJECT_HAS_RECORDS: 'Sites with active agreements, expenses, or wages cannot be deleted.',
  SUPPORT_GRANT_REQUIRED: 'Owner support authorization is required before viewing this summary.',
  RATE_LIMITED: 'Too many requests in a short window. Please wait a moment and try again.',
  DUPLICATE_SITE_CODE:
    'A site with this site code already exists. Leave Site code blank to auto-generate one.',
  PHONE_ALREADY_REGISTERED:
    'An account with this mobile number already exists. Sign in instead.',
  INVALID_PHONE: 'Enter a valid 10-digit Indian mobile number (+91) or international number.',
  RESET_LINK_UNAVAILABLE:
    'This password reset link is invalid, expired, or has already been used.',
  ROLE_MISMATCH:
    'This account does not have access to the selected role. Please choose your assigned role to sign in.',
};

const FIELD_LABELS: Record<string, { en: string; kn: string }> = {
  code: { en: 'Site code', kn: 'ಸೈಟ್ ಕೋಡ್' },
  name: { en: 'Name', kn: 'ಹೆಸರು' },
  siteAddress: { en: 'Site address', kn: 'ಸೈಟ್ ವಿಳಾಸ' },
  city: { en: 'City', kn: 'ನಗರ' },
  customerId: { en: 'Customer', kn: 'ಗ್ರಾಹಕರು' },
  estimatedCostPaise: { en: 'Estimated budget', kn: 'ಅಂದಾಜು ಬಜೆಟ್' },
  constructionCategory: { en: 'Construction category', kn: 'ನಿರ್ಮಾಣ ವರ್ಗ' },
  displayName: { en: 'Name', kn: 'ಹೆಸರು' },
  phone: { en: 'Mobile number', kn: 'ಮೊಬೈಲ್ ಸಂಖ್ಯೆ' },
  targetPhone: { en: 'Target mobile number', kn: 'ಮೊಬೈಲ್ ಸಂಖ್ಯೆ' },
  identifier: { en: 'Mobile number or email', kn: 'ಮೊಬೈಲ್ ಸಂಖ್ಯೆ ಅಥವಾ ಇಮೇಲ್' },
  email: { en: 'Email address', kn: 'ಇಮೇಲ್ ವಿಳಾಸ' },
  title: { en: 'Title', kn: 'ಶೀರ್ಷಿಕೆ' },
  description: { en: 'Description', kn: 'ವಿವರಣೆ' },
};

function formatValidationIssues(
  err: ClientApiError,
  locale: Locale,
): string | null {
  if (err.code !== 'VALIDATION_ERROR') return null;
  if (err.issues.length === 0) {
    return locale === 'kn'
      ? 'ದಯವಿಟ್ಟು ನಮೂದಿಸಿದ ವಿವರಗಳನ್ನು ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.'
      : 'Please check the highlighted fields and try again.';
  }
  const parts = err.issues.slice(0, 3).map((issue) => {
    const fieldKey = issue.path.split('.')[0] ?? '';
    const label = FIELD_LABELS[fieldKey]?.[locale];
    if (locale === 'kn') {
      return label
        ? `${label}: ಸರಿಯಾದ ಮಾಹಿತಿಯನ್ನು ನಮೂದಿಸಿ`
        : 'ಸರಿಯಾದ ಮಾಹಿತಿಯನ್ನು ನಮೂದಿಸಿ';
    }
    return label ? `${label}: ${issue.message}` : issue.message;
  });
  return parts.join(' · ');
}

/**
 * Resolves a human-friendly localized error message without leaking raw technical codes in Kannada mode.
 */
export function localizeApiError(
  err: unknown,
  locale: Locale,
  fallbackEn: string,
  fallbackKn: string,
): string {
  if (err instanceof ClientApiError) {
    const validationDetail = formatValidationIssues(err, locale);
    if (validationDetail) return validationDetail;
    if (locale === 'kn') {
      if (err.messageKn) return err.messageKn;
      return ERROR_CODE_KN[err.code] ?? fallbackKn;
    }
    return ERROR_CODE_EN[err.code] ?? err.message ?? fallbackEn;
  }
  return locale === 'kn' ? fallbackKn : fallbackEn;
}

/**
 * Returns bilingual title fields so visible toast notifications re-render immediately on EN <-> KN toggles.
 */
export function localizeApiErrorToast(
  err: unknown,
  fallbackEn: string,
  fallbackKn: string,
): { title: string; titleKn: string } {
  return {
    title: localizeApiError(err, 'en', fallbackEn, fallbackKn),
    titleKn: localizeApiError(err, 'kn', fallbackEn, fallbackKn),
  };
}
