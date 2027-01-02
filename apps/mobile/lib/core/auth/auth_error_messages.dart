import 'package:flutter/services.dart';

import '../i18n/app_strings.dart';
import '../network/api_client.dart';

/// Maps native Credential Manager and backend auth errors into 8 distinct,
/// actionable, human-readable English and Kannada messages without leaking
/// secrets or weakening verification semantics.
String formatAuthError(Object error, AppLocale locale) {
  final isKn = locale == AppLocale.kn;

  if (error is PlatformException) {
    switch (error.code) {
      case 'PASSKEY_CANCELLED':
      case 'PASSKEY_CREATE_CANCELLED':
        return isKn
            ? 'ಪಾಸ್‌ಕೀ ಆಯ್ಕೆಯನ್ನು ರದ್ದುಗೊಳಿಸಲಾಗಿದೆ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಲು ಬಟನ್ ಒತ್ತಿರಿ.'
            : 'Passkey prompt was cancelled. Tap the button to try again.';
      case 'PASSKEY_NOT_FOUND':
        return isKn
            ? 'ಈ ಫೋನ್‌ನಲ್ಲಿ ಗಹಾರಿಯೆಲ್‌ಗಾಗಿ ಪಾಸ್‌ಕೀ ಕಂಡುಬಂದಿಲ್ಲ. ನೀವು ಮೊದಲು ನೋಂದಾಯಿಸಿದ್ದರೆ ಕೆಳಗಿನ ಖಾತೆ ಮರುಪಡೆಯುವಿಕೆ ಆಯ್ಕೆ ಬಳಸಿ.'
            : 'No passkey was found on this phone for Gahariel. If you registered earlier, use Recover Account below.';
      case 'PASSKEY_PROVIDER_UNAVAILABLE':
        return isKn
            ? 'ಈ ಫೋನ್‌ನಲ್ಲಿ ಪಾಸ್‌ಕೀ ಸೇವೆ ಲಭ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ಫೋನ್ ಲಾಕ್ ಮತ್ತು Google Password Manager ಸಕ್ರಿಯಗೊಳಿಸಿ.'
            : 'Unsupported or unavailable credential provider. Enable screen lock and Google Password Manager, then try again.';
      case 'PASSKEY_DOMAIN_ERROR':
        return isKn
            ? 'ಆ್ಯಪ್ ಡೊಮೇನ್ ಅಥವಾ ಮೂಲ ಪರಿಶೀಲನೆ ವಿಫಲವಾಗಿದೆ. ಇತ್ತೀಚಿನ ಅಧಿಕೃತ ಗಹಾರಿಯೆಲ್ ಆ್ಯಪ್ ಬಳಸಿ (HTTPS ಅಗತ್ಯವಿದೆ).'
            : 'Invalid origin or relying-party domain verification. Use the latest official Gahariel app over HTTPS.';
      case 'PASSKEY_INTERRUPTED':
      case 'PASSKEY_CREATE_INTERRUPTED':
        return isKn
            ? 'ಪಾಸ್‌ಕೀ ಪ್ರಕ್ರಿಯೆ ಮಧ್ಯದಲ್ಲಿ ನಿಂತಿದೆ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.'
            : 'Passkey prompt was interrupted. Please try again.';
      case 'PASSKEY_CREATE_FAILED':
      case 'PASSKEY_CREATE_ERROR':
        return isKn
            ? 'ಹೊಸ ಪಾಸ್‌ಕೀ ರಚಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ಫೋನ್ ಸ್ಕ್ರೀನ್ ಲಾಕ್ ಮತ್ತು ಪಾಸ್‌ಕೀ ಸೇವೆ ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.'
            : 'Could not create a new passkey on this phone. Check device screen lock and credential provider settings.';
      case 'PASSKEY_GET_FAILED':
      case 'PASSKEY_GET_ERROR':
        final raw = (error.message ?? '').toLowerCase();
        if (raw.contains('cancel')) {
          return isKn
              ? 'ಪಾಸ್‌ಕೀ ಆಯ್ಕೆಯನ್ನು ರದ್ದುಗೊಳಿಸಲಾಗಿದೆ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ ಅಥವಾ ಖಾತೆ ಮರುಪಡೆಯುವಿಕೆ ಬಳಸಿ.'
              : 'Passkey prompt was cancelled. Try again or use Recover Account.';
        }
        return isKn
            ? 'ಫೋನ್ ಪಾಸ್‌ಕೀ ಪರಿಶೀಲಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ಹೊಸ ಪಾಸ್‌ಕೀ ಸೇರಿಸಲು ರಿಕವರಿ ಕೋಡ್ ಬಳಸಿ.'
            : 'Could not verify a passkey on this phone. Use Recover Account below to enroll a passkey for Gahariel.';
    }
  }

  if (error is ApiException) {
    final reason = error.details?['reason'] as String?;

    // Prefer localized server message when Kannada is active.
    if (isKn && error.messageKn != null && error.messageKn!.trim().isNotEmpty) {
      return error.messageKn!;
    }

    switch (error.code) {
      // 1. Registration unavailable
      case 'REGISTRATION_DISABLED':
        return isKn
            ? 'ಹೊಸ ನೋಂದಣಿ ಪ್ರಸ್ತುತ ಲಭ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ಅಧಿಕೃತ ಆಹ್ವಾನ ಲಿಂಕ್ ಬಳಸಿ.'
            : 'New registration is currently unavailable. Please use an authorized invitation link.';
      // 2. Registration policy rejected
      case 'RESTRICTED_REGISTRATION':
        return isKn
            ? 'ಖಾಸಗಿ ಬೀಟಾ ನೋಂದಣಿಗೆ ಅಧಿಕೃತ ಪ್ರವೇಶ ಕೋಡ್ ಅಥವಾ ಆಹ್ವಾನ ಅಗತ್ಯವಿದೆ.'
            : 'Registration policy rejected this request. Enter a valid Private Pilot Access Code or invitation.';
      case 'INVALID_TESTER_CODE':
        return isKn
            ? 'ನಮೂದಿಸಿದ ಪ್ರವೇಶ ಕೋಡ್ ತಪ್ಪಾಗಿದೆ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪರಿಶೀಲಿಸಿ.'
            : 'Invalid Private Pilot Access Code. Verify the code and try again.';
      case 'INVALID_CREDENTIALS':
        return isKn
            ? 'ಮೊಬೈಲ್ ಸಂಖ್ಯೆ, ಇಮೇಲ್ ಅಥವಾ ಪಾಸ್‌ವರ್ಡ್ ತಪ್ಪಾಗಿದೆ.'
            : 'Invalid mobile number, email, or password.';
      case 'ROLE_MISMATCH':
        return isKn
            ? 'ಈ ಖಾತೆಗೆ ಆಯ್ಕೆಮಾಡಿದ ಪಾತ್ರದ ಪ್ರವೇಶವಿಲ್ಲ. ದಯವಿಟ್ಟು ನಿಮ್ಮ ಸರಿಯಾದ ಪಾತ್ರವನ್ನು ಆಯ್ಕೆಮಾಡಿ.'
            : 'This account does not have access to the selected role. Choose your assigned role to sign in.';
      case 'PHONE_ALREADY_REGISTERED':
        return isKn
            ? 'ಈ ಮೊಬೈಲ್ ಸಂಖ್ಯೆಯಿಂದ ಈಗಾಗಲೇ ಖಾತೆ ಇದೆ. ದಯವಿಟ್ಟು ಸೈನ್ ಇನ್ ಮಾಡಿ.'
            : 'An account with this mobile number already exists. Sign in instead.';
      case 'INVALID_PHONE':
        return isKn
            ? 'ದಯವಿಟ್ಟು ಮಾನ್ಯ 10-ಅಂಕಿಯ ಭಾರತೀಯ ಮೊಬೈಲ್ ಸಂಖ್ಯೆಯನ್ನು ನಮೂದಿಸಿ (+91).'
            : 'Enter a valid 10-digit Indian mobile number (+91).';
      case 'INVITATION_UNAVAILABLE':
        return isKn
            ? 'ಈ ಆಹ್ವಾನ ಲಿಂಕ್ ಅಮಾನ್ಯವಾಗಿದೆ, ಅವಧಿ ಮುಗಿದಿದೆ ಅಥವಾ ಈಗಾಗಲೇ ಬಳಸಲಾಗಿದೆ.'
            : 'This invitation link is invalid, expired, or already used.';
      case 'INVITATION_RECIPIENT_MISMATCH':
        return isKn
            ? 'ಈ ಆಹ್ವಾನವು ಬೇರೆ ಮೊಬೈಲ್ ಸಂಖ್ಯೆ ಅಥವಾ ಇಮೇಲ್‌ಗೆ ಸೇರಿದ್ದು.'
            : 'This invitation is bound to a different mobile number or email address.';
      case 'OTP_PROVIDER_DISABLED':
        return isKn
            ? 'ಇಮೇಲ್ ಪರಿಶೀಲನಾ ಸೇವೆ ಸಕ್ರಿಯಗೊಂಡಿಲ್ಲ. ದಯವಿಟ್ಟು WhatsApp ಮರುಹೊಂದಿಸುವ ಲಿಂಕ್ ಅಥವಾ ಪಾಸ್‌ಕೀ ಬಳಸಿ.'
            : 'Email verification is unavailable in this environment. Ask your contractor for a WhatsApp reset link or use a passkey.';
      case 'OTP_LOGIN_DISABLED':
        return isKn
            ? 'ಸಾಮಾನ್ಯ ಲಾಗಿನ್‌ಗೆ ಇಮೇಲ್ ಕೋಡ್ ನಿಷ್ಕ್ರಿಯಗೊಳಿಸಲಾಗಿದೆ. ದಯವಿಟ್ಟು ಮೊಬೈಲ್/ಇಮೇಲ್ ಮತ್ತು ಪಾಸ್‌ವರ್ಡ್ ಅಥವಾ ಪಾಸ್‌ಕೀ ಬಳಸಿ.'
            : 'Verification code sign-in is disabled. Please use your mobile number or email with password or passkey.';
      case 'ACCOUNT_CONFLICT':
        return isKn
            ? 'ಈ ಇಮೇಲ್ ಈಗಾಗಲೇ ಬೇರೆ ಖಾತೆಗೆ ಜೋಡಿಸಲಾಗಿದೆ. ದಯವಿಟ್ಟು ಬೆಂಬಲವನ್ನು ಸಂಪರ್ಕಿಸಿ.'
            : 'This email is already linked to another account. Please contact support.';
      case 'ACCOUNT_NOT_FOUND':
        return isKn
            ? 'ಈ ಇಮೇಲ್ ವಿಳಾಸದೊಂದಿಗೆ ಯಾವುದೇ ಖಾತೆ ಕಂಡುಬಂದಿಲ್ಲ.'
            : 'No account was found for this email address.';
      case 'ACCOUNT_EXISTS':
        return isKn
            ? 'ಈ ಇಮೇಲ್ ಅಥವಾ ಮೊಬೈಲ್‌ನಿಂದ ಈಗಾಗಲೇ ಖಾತೆ ಇದೆ. ಪಾಸ್‌ವರ್ಡ್ ಅಥವಾ ಪಾಸ್‌ಕೀ ಮೂಲಕ ಪ್ರವೇಶಿಸಿ.'
            : 'An account with this mobile number or email already exists. Sign in instead.';
      // 4. Invalid origin or RP ID / CSRF security checks
      case 'CSRF_ORIGIN_MISMATCH':
        return isKn
            ? 'ಸರ್ವರ್ ಮೂಲ ಪರಿಶೀಲನೆ ವಿಫಲವಾಗಿದೆ. ಅಧಿಕೃತ HTTPS ಅಥವಾ ಹೊಂದಿಕೆಯಾಗುವ ಸ್ಥಳೀಯ ಸಂಪರ್ಕ ಬಳಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.'
            : 'Session security check failed: request origin rejected by server policy.';
      case 'CSRF_TOKEN_MISSING':
      case 'CSRF_TOKEN_INVALID':
        return isKn
            ? 'ಸೆಷನ್ ಭದ್ರತಾ ಟೋಕನ್ ಅಮಾನ್ಯವಾಗಿದೆ ಅಥವಾ ಅವಧಿ ಮುಗಿದಿದೆ. ದಯವಿಟ್ಟು ಸೆಷನ್ ನವೀಕರಿಸಿ ಮತ್ತೆ ಲಾಗಿನ್ ಮಾಡಿ.'
            : 'Session security token is invalid or expired. Please refresh your session and sign in again.';
      // 5. Challenge expired or invalid
      case 'CHALLENGE_UNAVAILABLE':
        return isKn
            ? 'ಪಾಸ್‌ಕೀ ಸವಾಲು ಅವಧಿ ಮುಗಿದಿದೆ ಅಥವಾ ಈಗಾಗಲೇ ಬಳಸಲಾಗಿದೆ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.'
            : 'Authentication challenge expired or was already used. Please tap again to start a fresh request.';
      // 6. Credential verification failed (with granular server reason)
      case 'INVALID_CREDENTIALS_OR_CHALLENGE':
      case 'WEBAUTHN_VERIFICATION_FAILED':
        if (reason == 'origin_mismatch' || reason == 'rp_id_mismatch') {
          return isKn
              ? 'ಪಾಸ್‌ಕೀ ಮೂಲ ಅಥವಾ ಡೊಮೇನ್ ಅಧಿಕೃತ ಗಹಾರಿಯೆಲ್‌ಗೆ ಹೊಂದಿಕೆಯಾಗಿಲ್ಲ. ಇತ್ತೀಚಿನ ಆ್ಯಪ್ ಬಳಸಿ.'
              : 'Invalid origin or relying-party ID for this passkey. Update to the official Gahariel HTTPS app.';
        }
        if (reason == 'challenge_mismatch') {
          return isKn
              ? 'ಪಾಸ್‌ಕೀ ಸವಾಲು ಹೊಂದಿಕೆಯಾಗಿಲ್ಲ ಅಥವಾ ಅವಧಿ ಮುಗಿದಿದೆ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.'
              : 'Passkey challenge expired or did not match. Please try again.';
        }
        return isKn
            ? 'ಪಾಸ್‌ಕೀ ಪರಿಶೀಲನೆ ವಿಫಲವಾಗಿದೆ. ಹೊಸ ಪಾಸ್‌ಕೀ ಸೇರಿಸಲು ಖಾತೆ ಮರುಪಡೆಯುವಿಕೆ ಕೋಡ್ ಬಳಸಿ.'
            : 'We could not verify your sign-in. If you changed devices, use your account recovery code.';
      case 'INVALID_RECOVERY_CODE':
        return isKn
            ? 'ಮರುಪಡೆಯುವಿಕೆ ಕೋಡ್ ತಪ್ಪಾಗಿದೆ ಅಥವಾ ಈಗಾಗಲೇ ಬಳಸಲಾಗಿದೆ. ದಯವಿಟ್ಟು ಬಳಸದ ಕೋಡ್ ನಮೂದಿಸಿ.'
            : 'Recovery code is invalid or already used. Enter your email and an unused account recovery code.';
      // Validation error localized properly in Kannada too
      case 'VALIDATION_ERROR':
        if (isKn) {
          final lower = error.message.toLowerCase();
          if (lower.contains('email')) {
            return 'ದಯವಿಟ್ಟು ಸರಿಯಾದ ಇಮೇಲ್ ವಿಳಾಸವನ್ನು ನಮೂದಿಸಿ.';
          }
          if (lower.contains('recovery')) {
            return 'ದಯವಿಟ್ಟು ಸರಿಯಾದ ಖಾತೆ ಮರುಪಡೆಯುವಿಕೆ ಕೋಡ್ ನಮೂದಿಸಿ.';
          }
          return 'ನಮೂದಿಸಿದ ಮಾಹಿತಿಯಲ್ಲಿ ದೋಷವಿದೆ. ದಯವಿಟ್ಟು ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.';
        }
        return error.message;
      // 7. Distinct network / connectivity failures
      case 'NETWORK_TIMEOUT':
        return isKn
            ? 'ಸರ್ವರ್ ಪ್ರತಿಕ್ರಿಯಿಸಲು ಹೆಚ್ಚು ಸಮಯ ತೆಗೆದುಕೊಳ್ಳುತ್ತಿದೆ. ನಿಮ್ಮ ಸಂಪರ್ಕ ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.'
            : 'Connection timed out while reaching Gahariel servers. Check your connection and try again.';
      case 'NETWORK_TLS_ERROR':
        return isKn
            ? 'ಸುರಕ್ಷಿತ HTTPS ಪ್ರಮಾಣಪತ್ರ ಪರಿಶೀಲನೆ ವಿಫಲವಾಗಿದೆ. ಇತ್ತೀಚಿನ ಗಹಾರಿಯೆಲ್ ಆ್ಯಪ್ ಬಳಸಿ.'
            : 'Secure HTTPS certificate verification failed. Ensure you are using the official Gahariel app.';
      case 'NETWORK_CANCELLED':
        return isKn
            ? 'ಸಂಪರ್ಕ ವಿನಂತಿಯನ್ನು ರದ್ದುಗೊಳಿಸಲಾಗಿದೆ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.'
            : 'Sign-in request was cancelled. Tap to try again.';
      case 'NETWORK_UNREACHABLE':
      case 'NETWORK_ERROR':
        return isKn
            ? 'ಇಂಟರ್ನೆಟ್ ಅಥವಾ ಗಹಾರಿಯೆಲ್ ಸರ್ವರ್ ಸಂಪರ್ಕ ಸಿಗುತ್ತಿಲ್ಲ. ನಿಮ್ಮ ವೈ-ಫೈ ಅಥವಾ ಮೊಬೈಲ್ ಡೇಟಾ ಪರಿಶೀಲಿಸಿ.'
            : 'Cannot reach Gahariel servers. Check your Wi-Fi or mobile data connection.';
      case 'RATE_LIMITED':
        return isKn
            ? 'ಹಲವು ಬಾರಿ ಪ್ರಯತ್ನಿಸಲಾಗಿದೆ. ದಯವಿಟ್ಟು ಕೆಲವು ನಿಮಿಷ ಕಾಯಿರಿ.'
            : 'Too many attempts. Please wait a few minutes and try again.';
      case 'UNAUTHENTICATED':
        return isKn
            ? 'ಸೆಷನ್ ಅವಧಿ ಮುಗಿದಿದೆ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಲಾಗಿನ್ ಮಾಡಿ.'
            : 'Your session expired. Please sign in or recover your account again.';
      default:
        if (error.statusCode >= 500) {
          return isKn
              ? 'ಸರ್ವರ್‌ನಲ್ಲಿ ತಾತ್ಕಾಲಿಕ ತೊಂದರೆಯಾಗಿದೆ. ದಯವಿಟ್ಟು ಸ್ವಲ್ಪ ಸಮಯದ ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.'
              : 'Server error occurred. Please try again shortly.';
        }
        if (error.statusCode == 404) {
          return isKn
              ? 'ಸರ್ವರ್ ಸೇವೆ ಕಂಡುಬಂದಿಲ್ಲ (404). ದಯವಿಟ್ಟು ಇತ್ತೀಚಿನ ಗಹಾರಿಯೆಲ್ ಆ್ಯಪ್ ಬಳಸಿ.'
              : 'Service endpoint not found (404). Update to the latest Gahariel app.';
        }
        return error.message;
    }
  }

  return isKn
      ? 'ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.'
      : 'Something went wrong. Please try again.';
}
