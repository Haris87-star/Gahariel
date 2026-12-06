import 'package:flutter/services.dart';

import '../i18n/app_strings.dart';
import '../network/api_client.dart';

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
            ? 'ಈ ಫೋನ್‌ನಲ್ಲಿ ಗಹಾರಿಯೆಲ್‌ಗಾಗಿ ಪಾಸ್‌ಕೀ ಕಂಡುಬಂದಿಲ್ಲ. ನೀವು ಮೊದಲು ನೋಂದಾಯಿಸಿದ್ದರೆ ಕೆಳಗಿನ ರಿಕವರಿ ಕೋಡ್ ಬಳಸಿ.'
            : 'No passkey was found on this phone for Gahariel. If you registered earlier, use Recover Account with your 128-bit code below.';
      case 'PASSKEY_PROVIDER_UNAVAILABLE':
        return isKn
            ? 'ಈ ಫೋನ್‌ನಲ್ಲಿ ಪಾಸ್‌ಕೀ ಸೇವೆ ಲಭ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ಫೋನ್ ಲಾಕ್ ಮತ್ತು Google Password Manager ಸಕ್ರಿಯಗೊಳಿಸಿ.'
            : 'Passkey service is unavailable on this phone. Please enable screen lock and Google Password Manager.';
      case 'PASSKEY_DOMAIN_ERROR':
        return isKn
            ? 'ಆ್ಯಪ್ ಡೊಮೇನ್ ಪರಿಶೀಲನೆ ವಿಫಲವಾಗಿದೆ. ದಯವಿಟ್ಟು ಇತ್ತೀಚಿನ ಗಹಾರಿಯೆಲ್ ಆ್ಯಪ್ ಸ್ಥಾಪಿಸಿ.'
            : 'App domain verification failed. Please install the latest official Gahariel app.';
      case 'PASSKEY_INTERRUPTED':
      case 'PASSKEY_CREATE_INTERRUPTED':
        return isKn
            ? 'ಪಾಸ್‌ಕೀ ಪ್ರಕ್ರಿಯೆ ಮಧ್ಯದಲ್ಲಿ ನಿಂತಿದೆ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.'
            : 'Passkey prompt was interrupted. Please try again.';
      case 'PASSKEY_CREATE_FAILED':
      case 'PASSKEY_CREATE_ERROR':
        return isKn
            ? 'ಹೊಸ ಪಾಸ್‌ಕೀ ರಚಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಫೋನ್ ಸ್ಕ್ರೀನ್ ಲಾಕ್ ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.'
            : 'Could not create a new passkey on this phone. Please check your device lock and try again.';
      case 'PASSKEY_GET_FAILED':
      case 'PASSKEY_GET_ERROR':
        final raw = (error.message ?? '').toLowerCase();
        if (raw.contains('cancel')) {
          return isKn
              ? 'ಪಾಸ್‌ಕೀ ಆಯ್ಕೆಯನ್ನು ರದ್ದುಗೊಳಿಸಲಾಗಿದೆ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ ಅಥವಾ ರಿಕವರಿ ಕೋಡ್ ಬಳಸಿ.'
              : 'Passkey prompt was cancelled. Try again or use Recover Account with your 128-bit code.';
        }
        return isKn
            ? 'ಫೋನ್ ಪಾಸ್‌ಕೀ ಪರಿಶೀಲಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ಹೊಸ ಪಾಸ್‌ಕೀ ಸೇರಿಸಲು ರಿಕವರಿ ಕೋಡ್ ಬಳಸಿ.'
            : 'Could not verify a passkey on this phone. Use Recover Account below to enroll a passkey for Gahariel.';
    }
  }

  if (error is ApiException) {
    if (isKn && error.messageKn != null && error.messageKn!.trim().isNotEmpty) {
      return error.messageKn!;
    }
    switch (error.code) {
      case 'NETWORK_ERROR':
        return isKn
            ? 'ಇಂಟರ್ನೆಟ್ ಸಂಪರ್ಕ ಸಿಗುತ್ತಿಲ್ಲ. ನಿಮ್ಮ ಮೊಬೈಲ್ ಡೇಟಾ ಅಥವಾ ವೈ-ಫೈ ಪರಿಶೀಲಿಸಿ.'
            : 'Cannot reach Gahariel servers. Please check your mobile data or Wi-Fi connection.';
      case 'INVALID_RECOVERY_CODE':
        return isKn
            ? 'ರಿಕವರಿ ಕೋಡ್ ತಪ್ಪಾಗಿದೆ ಅಥವಾ ಈಗಾಗಲೇ ಬಳಸಲಾಗಿದೆ. ದಯವಿಟ್ಟು ಬಳಸದ 128-ಬಿಟ್ ಕೋಡ್ ನಮೂದಿಸಿ.'
            : 'Recovery code is invalid or already used. Please check your email and enter an unused 128-bit code.';
      case 'INVALID_CREDENTIALS_OR_CHALLENGE':
      case 'WEBAUTHN_VERIFICATION_FAILED':
        return isKn
            ? 'ಪಾಸ್‌ಕೀ ಪರಿಶೀಲನೆ ವಿಫಲವಾಗಿದೆ. ನಿಮ್ಮ ಖಾತೆಗೆ ಹೊಸ ಪಾಸ್‌ಕೀ ಸೇರಿಸಲು ರಿಕವರಿ ಕೋಡ್ ಬಳಸಿ.'
            : 'Passkey verification failed. If you migrated from an older version, recover your account with a 128-bit code to enroll a new passkey.';
      case 'RATE_LIMITED':
        return isKn
            ? 'ಹಲವು ಬಾರಿ ಪ್ರಯತ್ನಿಸಲಾಗಿದೆ. ದಯವಿಟ್ಟು ಕೆಲವು ನಿಮಿಷ ಕಾಯಿರಿ.'
            : 'Too many attempts. Please wait a few minutes and try again.';
      case 'UNAUTHENTICATED':
        return isKn
            ? 'ಸೆಷನ್ ಅವಧಿ ಮುಗಿದಿದೆ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಲಾಗಿನ್ ಮಾಡಿ.'
            : 'Your session expired. Please sign in or recover your account again.';
      default:
        if (error.statusCode == 404) {
          return isKn
              ? 'ಸರ್ವರ್ ಸೇವೆ ಕಂಡುಬಂದಿಲ್ಲ (404). ದಯವಿಟ್ಟು ಇತ್ತೀಚಿನ ಗಹಾರಿಯೆಲ್ ಆ್ಯಪ್ ಬಳಸಿ.'
              : 'Service endpoint not found (404). Please update to the latest Gahariel app.';
        }
        return error.message;
    }
  }

  return isKn
      ? 'ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.'
      : 'Something went wrong. Please try again.';
}
