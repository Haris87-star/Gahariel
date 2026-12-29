export type RegistrationModeState = 'open' | 'restricted' | 'disabled';

/**
 * Returns accurate, user-facing EN/KN registration availability copy driven
 * strictly by the server-reported `registrationMode` from `GET /api/v1/auth/me`.
 *
 * Never hardcodes production mode, never exposes internal configuration,
 * and never implies the 30-day card-free trial auto-activates on signup.
 */
export function resolvePublicRegistrationNote(
  registrationMode: RegistrationModeState,
  locale: 'en' | 'kn',
): string {
  const isKn = locale === 'kn';
  if (registrationMode === 'open') {
    return isKn
      ? 'ನಿಮ್ಮ ಯೋಜನೆಗಳು, ತಂಡ ಮತ್ತು ಕಾರ್ಯಾಚರಣೆಗಳನ್ನು ಒಂದೇ ಕಡೆ ತರಲು ಗಹಾರಿಯೆಲ್ ಖಾತೆ ತೆರೆಯಿರಿ.'
      : 'Create your Gahariel account to bring your projects, people, and operations together.';
  }
  if (registrationMode === 'disabled') {
    return isKn
      ? 'ಹೊಸ ಖಾತೆ ನೋಂದಣಿ ಪ್ರಸ್ತುತ ವಿರಾಮದಲ್ಲಿದೆ. ಈಗಿರುವ ತಂಡಗಳು ನೇರವಾಗಿ ಸೈನ್ ಇನ್ ಮಾಡಬಹುದು.'
      : 'New account registration is currently paused. Existing teams can sign in directly.';
  }
  return isKn
    ? 'ಸೀಮಿತ ಪ್ರವೇಶ — ಹೊಸ ವ್ಯಾಪಾರ ಖಾತೆಗಳಿಗೆ ಪ್ರಸ್ತುತ ಆಹ್ವಾನ ಲಿಂಕ್ ಅಥವಾ ಅಧಿಕೃತ ಪ್ರವೇಶ ಅಗತ್ಯವಿದೆ.'
    : 'Restricted access — new business accounts currently require an invitation link or authorized access.';
}
