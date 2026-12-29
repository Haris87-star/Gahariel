import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/auth/auth_error_messages.dart';
import '../../core/i18n/app_strings.dart';
import '../../core/network/api_client.dart';
import '../../core/providers/app_providers.dart';
import '../../core/theme/imperial_noir_theme.dart';

enum _AuthMode { password, passkey, recovery }

enum _AuthFeedbackKind {
  networkUnavailable,
  csrfRejected,
  authRejected,
  passkeyUnavailable,
  cancelled,
  serverError,
  success,
}

_AuthFeedbackKind _classifyAuthError(Object error) {
  if (error is PlatformException) {
    final raw = (error.message ?? '').toLowerCase();
    switch (error.code) {
      case 'PASSKEY_CANCELLED':
      case 'PASSKEY_CREATE_CANCELLED':
        return _AuthFeedbackKind.cancelled;
      case 'PASSKEY_GET_FAILED':
      case 'PASSKEY_GET_ERROR':
        if (raw.contains('cancel')) return _AuthFeedbackKind.cancelled;
        return _AuthFeedbackKind.passkeyUnavailable;
      case 'PASSKEY_NOT_FOUND':
      case 'PASSKEY_PROVIDER_UNAVAILABLE':
      case 'PASSKEY_CREATE_FAILED':
      case 'PASSKEY_CREATE_ERROR':
        return _AuthFeedbackKind.passkeyUnavailable;
      case 'PASSKEY_DOMAIN_ERROR':
        return _AuthFeedbackKind.authRejected;
    }
  }
  if (error is ApiException) {
    switch (error.code) {
      case 'NETWORK_ERROR':
      case 'NETWORK_TIMEOUT':
      case 'NETWORK_UNREACHABLE':
      case 'NETWORK_TLS_ERROR':
        return _AuthFeedbackKind.networkUnavailable;
      case 'NETWORK_CANCELLED':
        return _AuthFeedbackKind.cancelled;
      case 'CSRF_TOKEN_MISSING':
      case 'CSRF_TOKEN_INVALID':
      case 'CSRF_ORIGIN_MISMATCH':
        return _AuthFeedbackKind.csrfRejected;
      case 'UNAUTHENTICATED':
      case 'CHALLENGE_UNAVAILABLE':
      case 'INVALID_CREDENTIALS':
      case 'INVALID_CREDENTIALS_OR_CHALLENGE':
      case 'WEBAUTHN_VERIFICATION_FAILED':
      case 'INVALID_RECOVERY_CODE':
      case 'OTP_LOGIN_DISABLED':
      case 'ACCOUNT_CONFLICT':
      case 'ACCOUNT_NOT_FOUND':
        return _AuthFeedbackKind.authRejected;
      default:
        if (error.statusCode >= 500) return _AuthFeedbackKind.serverError;
    }
  }
  return _AuthFeedbackKind.authRejected;
}

class _AuthErrorBanner extends StatelessWidget {
  const _AuthErrorBanner({
    required this.message,
    this.kind = _AuthFeedbackKind.authRejected,
    this.onAction,
    this.actionLabel,
  });

  final String message;
  final _AuthFeedbackKind kind;
  final VoidCallback? onAction;
  final String? actionLabel;

  @override
  Widget build(BuildContext context) {
    final tokens = context.gTokens;
    final (Color accent, IconData icon) = switch (kind) {
      _AuthFeedbackKind.networkUnavailable => (
        tokens.warning,
        Icons.wifi_off_rounded,
      ),
      _AuthFeedbackKind.csrfRejected => (
        tokens.warning,
        Icons.shield_outlined,
      ),
      _AuthFeedbackKind.passkeyUnavailable => (
        tokens.accent,
        Icons.fingerprint_rounded,
      ),
      _AuthFeedbackKind.cancelled => (
        tokens.textSecondary,
        Icons.info_outline_rounded,
      ),
      _AuthFeedbackKind.serverError => (
        tokens.danger,
        Icons.cloud_off_rounded,
      ),
      _AuthFeedbackKind.success => (
        tokens.success,
        Icons.check_circle_outline_rounded,
      ),
      _AuthFeedbackKind.authRejected => (
        tokens.danger,
        Icons.error_outline_rounded,
      ),
    };

    return Container(
      margin: const EdgeInsets.only(bottom: 16),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: accent.withValues(alpha: 0.09),
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: accent.withValues(alpha: 0.5)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Icon(icon, size: 19, color: accent),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  message,
                  style: Theme.of(context).textTheme.bodyMedium
                      ?.copyWith(color: tokens.textPrimary, height: 1.4),
                ),
              ),
            ],
          ),
          if (onAction != null && actionLabel != null) ...[
            const SizedBox(height: 10),
            Align(
              alignment: Alignment.centerRight,
              child: TextButton(
                onPressed: onAction,
                style: TextButton.styleFrom(
                  foregroundColor: accent,
                  minimumSize: const Size(48, 36),
                  padding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 6,
                  ),
                ),
                child: Text(
                  actionLabel!,
                  style: const TextStyle(fontWeight: FontWeight.w700),
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _ThemeModeChip extends ConsumerWidget {
  const _ThemeModeChip({required this.isKn});

  final bool isKn;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final mode = ref.watch(themeModeProvider);
    final tokens = context.gTokens;
    final (IconData icon, String label) = switch (mode) {
      ThemeMode.dark => (Icons.dark_mode_outlined, isKn ? 'ಕಪ್ಪು' : 'Dark'),
      ThemeMode.light => (Icons.light_mode_outlined, isKn ? 'ಬೆಳಕು' : 'Light'),
      ThemeMode.system => (
        Icons.brightness_auto_outlined,
        isKn ? 'ಸಿಸ್ಟಮ್' : 'System',
      ),
    };

    return PopupMenuButton<ThemeMode>(
      tooltip: isKn ? 'ಥೀಮ್ ಆಯ್ಕೆ' : 'Choose theme',
      initialValue: mode,
      onSelected: (next) =>
          ref.read(themeModeProvider.notifier).setMode(next),
      itemBuilder: (_) => [
        PopupMenuItem(
          value: ThemeMode.dark,
          child: Text(isKn ? 'ಡಾರ್ಕ್ (Imperial Noir)' : 'Dark (Imperial Noir)'),
        ),
        PopupMenuItem(
          value: ThemeMode.light,
          child: Text(isKn ? 'ಲೈಟ್ (Ivory)' : 'Light (Ivory)'),
        ),
        PopupMenuItem(
          value: ThemeMode.system,
          child: Text(isKn ? 'ಸಿಸ್ಟಮ್ ಡಿಫಾಲ್ಟ್' : 'System Default'),
        ),
      ],
      child: Container(
        constraints: const BoxConstraints(minHeight: 40),
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
        decoration: BoxDecoration(
          color: tokens.surfaceRaised,
          borderRadius: BorderRadius.circular(20),
          border: Border.all(color: tokens.hairline),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 16, color: tokens.accent),
            const SizedBox(width: 6),
            Text(
              label,
              style: TextStyle(
                fontSize: 12.5,
                fontWeight: FontWeight.w600,
                color: tokens.textPrimary,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class LoginScreen extends ConsumerStatefulWidget {
  const LoginScreen({super.key});

  @override
  ConsumerState<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends ConsumerState<LoginScreen> {
  final _emailCtrl = TextEditingController();
  final _passwordCtrl = TextEditingController();
  final _otpCtrl = TextEditingController();
  final _newPasswordCtrl = TextEditingController();
  final _confirmPasswordCtrl = TextEditingController();
  _AuthMode _mode = _AuthMode.password;
  bool _obscurePassword = true;
  bool _obscureNewPassword = true;
  String? _challengeId;
  int _resendSeconds = 0;
  Timer? _resendTimer;
  bool _busy = false;
  bool _authenticatedSuccess = false;
  String? _feedback;
  _AuthFeedbackKind _feedbackKind = _AuthFeedbackKind.authRejected;

  @override
  void dispose() {
    _resendTimer?.cancel();
    _emailCtrl.dispose();
    _passwordCtrl.dispose();
    _otpCtrl.dispose();
    _newPasswordCtrl.dispose();
    _confirmPasswordCtrl.dispose();
    super.dispose();
  }

  void _selectMode(_AuthMode next) {
    _resendTimer?.cancel();
    setState(() {
      _mode = next;
      _challengeId = null;
      _otpCtrl.clear();
      _newPasswordCtrl.clear();
      _confirmPasswordCtrl.clear();
      _resendSeconds = 0;
      _feedback = null;
      _authenticatedSuccess = false;
    });
  }

  void _startResendTimer(int seconds) {
    _resendTimer?.cancel();
    setState(() => _resendSeconds = seconds);
    _resendTimer = Timer.periodic(const Duration(seconds: 1), (timer) {
      if (!mounted) {
        timer.cancel();
        return;
      }
      if (_resendSeconds <= 1) {
        timer.cancel();
        setState(() => _resendSeconds = 0);
      } else {
        setState(() => _resendSeconds -= 1);
      }
    });
  }

  Future<void> _handlePasswordLogin() async {
    final isKn = ref.read(localeProvider) == AppLocale.kn;
    final email = _emailCtrl.text.trim();
    final password = _passwordCtrl.text;

    if (email.isEmpty || !email.contains('@')) {
      setState(() {
        _feedbackKind = _AuthFeedbackKind.authRejected;
        _feedback = isKn
            ? 'ದಯವಿಟ್ಟು ಮಾನ್ಯ ಇಮೇಲ್ ವಿಳಾಸವನ್ನು ನಮೂದಿಸಿ.'
            : 'Please enter a valid email address.';
      });
      return;
    }

    if (password.isEmpty) {
      setState(() {
        _feedbackKind = _AuthFeedbackKind.authRejected;
        _feedback = isKn
            ? 'ದಯವಿಟ್ಟು ನಿಮ್ಮ ಪಾಸ್‌ವರ್ಡ್ ನಮೂದಿಸಿ.'
            : 'Please enter your password.';
      });
      return;
    }

    setState(() {
      _busy = true;
      _feedback = null;
      _authenticatedSuccess = false;
    });
    try {
      await ref
          .read(authControllerProvider.notifier)
          .signInWithPassword(email: email, password: password);
      if (!mounted) return;
      setState(() {
        _authenticatedSuccess = true;
        _feedbackKind = _AuthFeedbackKind.success;
        _feedback = isKn
            ? 'ಯಶಸ್ವಿಯಾಗಿ ಲಾಗಿನ್ ಆಗಿದೆ. ಕಾರ್ಯಕ್ಷೇತ್ರ ತೆರೆಯುತ್ತಿದೆ…'
            : 'Signed in successfully. Opening workspace…';
      });
      context.go('/app');
    } catch (e) {
      if (mounted) {
        setState(() {
          _feedbackKind = _classifyAuthError(e);
          _feedback = formatAuthError(e, ref.read(localeProvider));
        });
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _handleRequestRecoveryOtp() async {
    final isKn = ref.read(localeProvider) == AppLocale.kn;
    final email = _emailCtrl.text.trim();
    if (email.isEmpty || !email.contains('@')) {
      setState(() {
        _feedbackKind = _AuthFeedbackKind.authRejected;
        _feedback = isKn
            ? 'ದಯವಿಟ್ಟು ಮಾನ್ಯ ಇಮೇಲ್ ವಿಳಾಸವನ್ನು ನಮೂದಿಸಿ.'
            : 'Please enter a valid email address.';
      });
      return;
    }

    setState(() {
      _busy = true;
      _feedback = null;
    });
    try {
      final res = await ref
          .read(authControllerProvider.notifier)
          .requestPasswordReset(email: email);
      if (!mounted) return;
      final cid = res['challenge_id'] as String?;
      final cooldown = (res['resend_cooldown_seconds'] as num?)?.toInt() ?? 60;
      setState(() {
        _challengeId = cid;
        _feedbackKind = _AuthFeedbackKind.success;
        _feedback = isKn
            ? 'ಈ ಇಮೇಲ್‌ಗೆ ಖಾತೆ ಇದ್ದರೆ, 6-ಅಂಕಿಯ ಪರಿಶೀಲನಾ ಕೋಡ್ ಕಳುಹಿಸಲಾಗಿದೆ.'
            : 'If an account exists for this email, a 6-digit verification code has been sent.';
      });
      _startResendTimer(cooldown);
    } catch (e) {
      if (mounted) {
        setState(() {
          _feedbackKind = _classifyAuthError(e);
          _feedback = formatAuthError(e, ref.read(localeProvider));
        });
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _handleConfirmRecoveryReset() async {
    final isKn = ref.read(localeProvider) == AppLocale.kn;
    final cid = _challengeId;
    final code = _otpCtrl.text.trim();
    final newPassword = _newPasswordCtrl.text;
    final confirmPassword = _confirmPasswordCtrl.text;
    if (cid == null || code.length != 6) {
      setState(() {
        _feedbackKind = _AuthFeedbackKind.authRejected;
        _feedback = isKn
            ? 'ದಯವಿಟ್ಟು 6-ಅಂಕಿಯ ಕೋಡ್ ನಮೂದಿಸಿ.'
            : 'Please enter the 6-digit verification code.';
      });
      return;
    }
    if (newPassword.length < 8) {
      setState(() {
        _feedbackKind = _AuthFeedbackKind.authRejected;
        _feedback = isKn
            ? 'ಹೊಸ ಪಾಸ್‌ವರ್ಡ್ ಕನಿಷ್ಠ 8 ಅಕ್ಷರಗಳಿರಬೇಕು.'
            : 'Password must be at least 8 characters long.';
      });
      return;
    }
    if (newPassword != confirmPassword) {
      setState(() {
        _feedbackKind = _AuthFeedbackKind.authRejected;
        _feedback = isKn
            ? 'ಪಾಸ್‌ವರ್ಡ್‌ಗಳು ಹೊಂದಿಕೆಯಾಗುತ್ತಿಲ್ಲ.'
            : 'Passwords do not match.';
      });
      return;
    }

    setState(() {
      _busy = true;
      _feedback = null;
    });
    try {
      await ref
          .read(authControllerProvider.notifier)
          .confirmPasswordReset(
            challengeId: cid,
            code: code,
            newPassword: newPassword,
          );
      if (!mounted) return;
      setState(() {
        _authenticatedSuccess = true;
        _feedbackKind = _AuthFeedbackKind.success;
        _feedback = isKn
            ? 'ಪಾಸ್‌ವರ್ಡ್ ಉಳಿಸಲಾಗಿದೆ. ಕಾರ್ಯಕ್ಷೇತ್ರ ತೆರೆಯುತ್ತಿದೆ…'
            : 'Password saved. Opening workspace…';
      });
      context.go('/app');
    } catch (e) {
      if (mounted) {
        setState(() {
          _feedbackKind = _classifyAuthError(e);
          _feedback = formatAuthError(e, ref.read(localeProvider));
        });
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _handlePasskeyLogin() async {
    setState(() {
      _busy = true;
      _feedback = null;
      _authenticatedSuccess = false;
    });
    try {
      await ref
          .read(authControllerProvider.notifier)
          .signInWithPasskey(email: _emailCtrl.text);
      if (!mounted) return;
      setState(() {
        _authenticatedSuccess = true;
        _feedbackKind = _AuthFeedbackKind.success;
        _feedback = ref.read(localeProvider) == AppLocale.kn
            ? 'ಯಶಸ್ವಿಯಾಗಿ ಲಾಗಿನ್ ಆಗಿದೆ. ಕಾರ್ಯಕ್ಷೇತ್ರ ತೆರೆಯುತ್ತಿದೆ…'
            : 'Signed in successfully. Opening workspace…';
      });
      context.go('/app');
    } catch (e) {
      if (mounted) {
        setState(() {
          _feedbackKind = _classifyAuthError(e);
          _feedback = formatAuthError(e, ref.read(localeProvider));
        });
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _handleRefreshSession() async {
    setState(() {
      _busy = true;
      _feedback = null;
    });
    try {
      await ref.read(authControllerProvider.notifier).refreshSession();
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final locale = ref.watch(localeProvider);
    final highContrast = ref.watch(highContrastProvider);
    final sessionState = ref.watch(authControllerProvider);
    final isKn = locale == AppLocale.kn;
    final tokens = context.gTokens;
    final tt = Theme.of(context).textTheme;

    final String? actionLabel = switch (_feedbackKind) {
      _AuthFeedbackKind.networkUnavailable => isKn ? 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ' : 'Retry',
      _AuthFeedbackKind.csrfRejected =>
        isKn ? 'ಸೆಷನ್ ನವೀಕರಿಸಿ' : 'Refresh Session',
      _AuthFeedbackKind.passkeyUnavailable =>
        isKn ? 'ರಿಕವರಿ ಕೋಡ್' : 'Recover',
      _ => null,
    };
    final VoidCallback? onFeedbackAction = switch (_feedbackKind) {
      _AuthFeedbackKind.networkUnavailable =>
        _busy
            ? null
            : (_mode == _AuthMode.passkey
                  ? _handlePasskeyLogin
                  : _mode == _AuthMode.recovery
                  ? (_challengeId == null
                        ? _handleRequestRecoveryOtp
                        : _handleConfirmRecoveryReset)
                  : _handlePasswordLogin),
      _AuthFeedbackKind.csrfRejected => _busy ? null : _handleRefreshSession,
      _AuthFeedbackKind.passkeyUnavailable =>
        _busy ? null : () => context.push('/recover'),
      _ => null,
    };

    return Scaffold(
      body: SafeArea(
        child: LayoutBuilder(
          builder: (context, constraints) {
            return SingleChildScrollView(
              padding: const EdgeInsets.fromLTRB(22, 12, 22, 24),
              child: ConstrainedBox(
                constraints: BoxConstraints(
                  minHeight: (constraints.maxHeight - 36).clamp(0, double.infinity),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        // Top utility controls — zero duplicate brand header
                        Wrap(
                          alignment: WrapAlignment.spaceBetween,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          spacing: 8,
                          runSpacing: 8,
                          children: [
                            _ThemeModeChip(isKn: isKn),
                            Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Tooltip(
                                  message: isKn
                                      ? 'ಹೆಚ್ಚು ಕಾಂಟ್ರಾಸ್ಟ್'
                                      : 'High Contrast',
                                  child: InkWell(
                                    borderRadius: BorderRadius.circular(20),
                                    onTap: () =>
                                        ref
                                                .read(
                                                  highContrastProvider.notifier,
                                                )
                                                .state =
                                            !highContrast,
                                    child: Container(
                                      constraints: const BoxConstraints(
                                        minWidth: 40,
                                        minHeight: 40,
                                      ),
                                      alignment: Alignment.center,
                                      decoration: BoxDecoration(
                                        color: highContrast
                                            ? tokens.accent
                                            : tokens.surfaceRaised,
                                        borderRadius: BorderRadius.circular(20),
                                        border: Border.all(
                                          color: highContrast
                                              ? tokens.accent
                                              : tokens.hairline,
                                        ),
                                      ),
                                      child: Icon(
                                        highContrast
                                            ? Icons.contrast
                                            : Icons.contrast_outlined,
                                        size: 18,
                                        color: highContrast
                                            ? tokens.accentForeground
                                            : tokens.accent,
                                      ),
                                    ),
                                  ),
                                ),
                                const SizedBox(width: 8),
                                Semantics(
                                  button: true,
                                  label: isKn
                                      ? 'ಇಂಗ್ಲಿಷ್ ಭಾಷೆಗೆ ಬದಲಿಸಿ'
                                      : 'Switch language to Kannada',
                                  child: InkWell(
                                    borderRadius: BorderRadius.circular(20),
                                    onTap: () =>
                                        ref
                                                .read(localeProvider.notifier)
                                                .state =
                                            isKn ? AppLocale.en : AppLocale.kn,
                                    child: Container(
                                      constraints: const BoxConstraints(
                                        minHeight: 40,
                                        minWidth: 68,
                                      ),
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: 12,
                                        vertical: 8,
                                      ),
                                      alignment: Alignment.center,
                                      decoration: BoxDecoration(
                                        color: tokens.surfaceRaised,
                                        borderRadius: BorderRadius.circular(20),
                                        border: Border.all(
                                          color: tokens.accent.withValues(
                                            alpha: 0.45,
                                          ),
                                        ),
                                      ),
                                      child: Text(
                                        isKn ? 'EN' : 'ಕನ್ನಡ',
                                        style: TextStyle(
                                          color: tokens.accent,
                                          fontWeight: FontWeight.w700,
                                          fontSize: 13,
                                        ),
                                      ),
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ],
                        ),
                        const SizedBox(height: 28),
                        // Architectural GH Brand Hero
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 18,
                            vertical: 20,
                          ),
                          decoration: BoxDecoration(
                            color: tokens.surfaceRaised,
                            borderRadius: BorderRadius.circular(14),
                            border: Border.all(
                              color: tokens.accent.withValues(alpha: 0.35),
                            ),
                          ),
                          child: Row(
                            children: [
                              Container(
                                width: 64,
                                height: 64,
                                decoration: BoxDecoration(
                                  borderRadius: BorderRadius.circular(14),
                                  border: Border.all(
                                    color: tokens.accent.withValues(alpha: 0.6),
                                  ),
                                ),
                                child: ClipRRect(
                                  borderRadius: BorderRadius.circular(13),
                                  child: Image.asset(
                                    'assets/branding/gahariel_gh_master.png',
                                    fit: BoxFit.cover,
                                    semanticLabel: isKn
                                        ? 'ಗಹಾರಿಯೆಲ್ GH ಲಾಂಛನ'
                                        : 'Gahariel GH Emblem',
                                  ),
                                ),
                              ),
                              const SizedBox(width: 16),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      isKn ? 'ಗಹಾರಿಯೆಲ್' : 'GAHARIEL',
                                      style: tt.headlineSmall?.copyWith(
                                        color: tokens.accent,
                                        letterSpacing: isKn ? 0.5 : 2.6,
                                        fontWeight: FontWeight.w700,
                                      ),
                                    ),
                                    const SizedBox(height: 4),
                                    Text(
                                      isKn
                                          ? 'ನಿರ್ಮಾಣ ಆಪರೇಟಿಂಗ್ ಸಿಸ್ಟಮ್'
                                          : 'Construction Operating System',
                                      style: tt.bodyMedium?.copyWith(
                                        color: tokens.textSecondary,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 28),
                        // Auth Content Header
                        Text(
                          _mode == _AuthMode.recovery
                              ? (isKn
                                    ? 'ಪಾಸ್‌ವರ್ಡ್ ಮರುಹೊಂದಿಸಿ / ಹೊಂದಿಸಿ'
                                    : 'Set or reset password')
                              : (isKn
                                    ? 'ನಿಮ್ಮ ಖಾತೆಗೆ ಸೈನ್ ಇನ್ ಮಾಡಿ'
                                    : 'Sign in to Gahariel'),
                          style: tt.headlineMedium?.copyWith(
                            color: tokens.textPrimary,
                            height: 1.2,
                          ),
                        ),
                        const SizedBox(height: 10),
                        Text(
                          _mode == _AuthMode.recovery
                              ? (isKn
                                    ? 'ನಿಮ್ಮ ಇಮೇಲ್‌ಗೆ ಬರುವ 6-ಅಂಕಿಯ ಕೋಡ್ ಬಳಸಿ ಹೊಸ ಪಾಸ್‌ವರ್ಡ್ ಹೊಂದಿಸಿ. ಹಿಂದಿನ ಖಾತೆಗಳೂ ಇಲ್ಲಿಂದ ಪಾಸ್‌ವರ್ಡ್ ರಚಿಸಬಹುದು.'
                                    : 'Verify your email with a one-time code to set or reset your password.')
                              : (isKn
                                    ? 'ನಿಮ್ಮ ಇಮೇಲ್ ಮತ್ತು ಪಾಸ್‌ವರ್ಡ್ ಅಥವಾ ಪಾಸ್‌ಕೀ ಮೂಲಕ ಸುರಕ್ಷಿತವಾಗಿ ಲಾಗಿನ್ ಆಗಿ.'
                                    : 'Sign in securely with your email and password or device passkey.'),
                          style: tt.bodyMedium?.copyWith(
                            color: tokens.textSecondary,
                            height: 1.45,
                          ),
                        ),
                        const SizedBox(height: 22),
                        // Initial session-check indicator
                        if (sessionState.isLoading)
                          Padding(
                            padding: const EdgeInsets.only(bottom: 14),
                            child: Row(
                              children: [
                                SizedBox(
                                  width: 14,
                                  height: 14,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2,
                                    color: tokens.accent,
                                  ),
                                ),
                                const SizedBox(width: 10),
                                Expanded(
                                  child: Text(
                                    isKn
                                        ? 'ನಿಮ್ಮ ಸೆಷನ್ ಪರಿಶೀಲಿಸುತ್ತಿದೆ…'
                                        : 'Checking existing session…',
                                    style: tt.bodySmall?.copyWith(
                                      color: tokens.textSecondary,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        // Server-driven mode selector: Email & Password (primary) + Passkey (alternative).
                        if (_mode != _AuthMode.recovery) ...[
                          Wrap(
                            spacing: 8,
                            runSpacing: 8,
                            children: [
                              ChoiceChip(
                                selected: _mode == _AuthMode.password,
                                onSelected: _busy
                                    ? null
                                    : (_) => _selectMode(_AuthMode.password),
                                avatar: Icon(
                                  Icons.mail_outline_rounded,
                                  size: 16,
                                  color: _mode == _AuthMode.password
                                      ? tokens.accentForeground
                                      : tokens.accent,
                                ),
                                label: Text(
                                  isKn ? 'ಇಮೇಲ್' : 'Email & Password',
                                ),
                              ),
                              ChoiceChip(
                                selected: _mode == _AuthMode.passkey,
                                onSelected: _busy
                                    ? null
                                    : (_) => _selectMode(_AuthMode.passkey),
                                avatar: Icon(
                                  Icons.fingerprint_rounded,
                                  size: 16,
                                  color: _mode == _AuthMode.passkey
                                      ? tokens.accentForeground
                                      : tokens.accent,
                                ),
                                label: Text(isKn ? 'ಪಾಸ್‌ಕೀ' : 'Passkey'),
                              ),
                            ],
                          ),
                          const SizedBox(height: 16),
                        ],
                        if (_mode == _AuthMode.password) ...[
                          TextField(
                            controller: _emailCtrl,
                            keyboardType: TextInputType.emailAddress,
                            textInputAction: TextInputAction.next,
                            autofillHints: const [AutofillHints.email],
                            style: TextStyle(color: tokens.textPrimary),
                            decoration: InputDecoration(
                              labelText: isKn
                                  ? 'ಇಮೇಲ್ ವಿಳಾಸ'
                                  : 'Email Address',
                              prefixIcon: Icon(
                                Icons.mail_outline_rounded,
                                size: 19,
                                color: tokens.textSecondary,
                              ),
                            ),
                          ),
                          const SizedBox(height: 12),
                          TextField(
                            controller: _passwordCtrl,
                            obscureText: _obscurePassword,
                            textInputAction: TextInputAction.done,
                            autofillHints: const [AutofillHints.password],
                            onSubmitted: (_) {
                              if (!_busy) _handlePasswordLogin();
                            },
                            style: TextStyle(color: tokens.textPrimary),
                            decoration: InputDecoration(
                              labelText: isKn ? 'ಪಾಸ್‌ವರ್ಡ್' : 'Password',
                              prefixIcon: Icon(
                                Icons.lock_outline_rounded,
                                size: 19,
                                color: tokens.textSecondary,
                              ),
                              suffixIcon: IconButton(
                                tooltip: _obscurePassword
                                    ? (isKn
                                          ? 'ಪಾಸ್‌ವರ್ಡ್ ತೋರಿಸಿ'
                                          : 'Show password')
                                    : (isKn
                                          ? 'ಪಾಸ್‌ವರ್ಡ್ ಮರೆಮಾಡಿ'
                                          : 'Hide password'),
                                icon: Icon(
                                  _obscurePassword
                                      ? Icons.visibility_outlined
                                      : Icons.visibility_off_outlined,
                                  size: 20,
                                  color: tokens.textSecondary,
                                ),
                                onPressed: () => setState(
                                  () => _obscurePassword = !_obscurePassword,
                                ),
                              ),
                            ),
                          ),
                          Align(
                            alignment: Alignment.centerRight,
                            child: TextButton(
                              onPressed: _busy
                                  ? null
                                  : () => _selectMode(_AuthMode.recovery),
                              child: Text(
                                isKn
                                    ? 'ಪಾಸ್‌ವರ್ಡ್ ಮರೆತಿದ್ದೀರಾ / ಹೊಂದಿಸಿ?'
                                    : 'Forgot or need to set a password?',
                                style: TextStyle(color: tokens.accent),
                              ),
                            ),
                          ),
                          const SizedBox(height: 8),
                          if (_feedback != null)
                            _AuthErrorBanner(
                              message: _feedback!,
                              kind: _feedbackKind,
                              actionLabel: actionLabel,
                              onAction: onFeedbackAction,
                            ),
                          ElevatedButton.icon(
                            onPressed: _busy ? null : _handlePasswordLogin,
                            style: ElevatedButton.styleFrom(
                              minimumSize: const Size.fromHeight(52),
                            ),
                            icon: _busy
                                ? SizedBox(
                                    width: 18,
                                    height: 18,
                                    child: CircularProgressIndicator(
                                      strokeWidth: 2,
                                      color: tokens.accentForeground,
                                    ),
                                  )
                                : Icon(
                                    _authenticatedSuccess
                                        ? Icons.check_rounded
                                        : Icons.login_rounded,
                                    size: 20,
                                  ),
                            label: Text(
                              _busy
                                  ? (isKn ? 'ಪರಿಶೀಲಿಸುತ್ತಿದೆ…' : 'Signing in…')
                                  : (isKn ? 'ಸೈನ್ ಇನ್ ಮಾಡಿ' : 'Sign in'),
                            ),
                          ),
                        ] else if (_mode == _AuthMode.passkey) ...[
                          // Optional Email Field with explicit helper copy
                          TextField(
                            controller: _emailCtrl,
                            keyboardType: TextInputType.emailAddress,
                            textInputAction: TextInputAction.done,
                            onSubmitted: (_) {
                              if (!_busy) _handlePasskeyLogin();
                            },
                            style: TextStyle(color: tokens.textPrimary),
                            decoration: InputDecoration(
                              labelText: isKn
                                  ? 'ಇಮೇಲ್ ವಿಳಾಸ (ಐಚ್ಛಿಕ)'
                                  : 'Email Address (optional)',
                              helperText: isKn
                                  ? 'ಫೋನ್‌ನಲ್ಲಿ ಹಲವು ಖಾತೆಗಳಿದ್ದರೆ ಮಾತ್ರ ಇಮೇಲ್ ನಮೂದಿಸಿ.'
                                  : 'Only needed if this device holds multiple accounts.',
                              helperMaxLines: 2,
                              prefixIcon: Icon(
                                Icons.mail_outline_rounded,
                                size: 19,
                                color: tokens.textSecondary,
                              ),
                            ),
                          ),
                          const SizedBox(height: 18),
                          if (_feedback != null)
                            _AuthErrorBanner(
                              message: _feedback!,
                              kind: _feedbackKind,
                              actionLabel: actionLabel,
                              onAction: onFeedbackAction,
                            ),
                          // Primary Action
                          ElevatedButton.icon(
                            onPressed: _busy ? null : _handlePasskeyLogin,
                            style: ElevatedButton.styleFrom(
                              minimumSize: const Size.fromHeight(52),
                            ),
                            icon: _busy
                                ? SizedBox(
                                    width: 18,
                                    height: 18,
                                    child: CircularProgressIndicator(
                                      strokeWidth: 2,
                                      color: tokens.accentForeground,
                                    ),
                                  )
                                : Icon(
                                    _authenticatedSuccess
                                        ? Icons.check_rounded
                                        : Icons.fingerprint_rounded,
                                    size: 21,
                                  ),
                            label: Text(
                              _busy
                                  ? (isKn
                                        ? 'ಪರಿಶೀಲಿಸುತ್ತಿದೆ…'
                                        : 'Signing in with Passkey…')
                                  : (isKn
                                        ? 'ಪಾಸ್‌ಕೀ ಮೂಲಕ ಲಾಗಿನ್ ಮಾಡಿ'
                                        : 'Sign in with Passkey'),
                            ),
                          ),
                        ] else ...[
                          TextField(
                            controller: _emailCtrl,
                            enabled: _challengeId == null,
                            keyboardType: TextInputType.emailAddress,
                            style: TextStyle(color: tokens.textPrimary),
                            decoration: InputDecoration(
                              labelText: isKn ? 'ಇಮೇಲ್ ವಿಳಾಸ' : 'Email Address',
                              prefixIcon: Icon(
                                Icons.mail_outline_rounded,
                                size: 19,
                                color: tokens.textSecondary,
                              ),
                            ),
                          ),
                          if (_challengeId != null) ...[
                            const SizedBox(height: 12),
                            TextField(
                              controller: _otpCtrl,
                              keyboardType: TextInputType.number,
                              maxLength: 6,
                              autofillHints: const [AutofillHints.oneTimeCode],
                              style: TextStyle(
                                color: tokens.textPrimary,
                                letterSpacing: 6,
                                fontWeight: FontWeight.w700,
                              ),
                              decoration: InputDecoration(
                                labelText: isKn
                                    ? '6-ಅಂಕಿಯ ಪರಿಶೀಲನಾ ಕೋಡ್'
                                    : '6-digit Verification Code',
                                counterText: '',
                              ),
                            ),
                            const SizedBox(height: 12),
                            TextField(
                              controller: _newPasswordCtrl,
                              obscureText: _obscureNewPassword,
                              autofillHints: const [AutofillHints.newPassword],
                              style: TextStyle(color: tokens.textPrimary),
                              decoration: InputDecoration(
                                labelText: isKn
                                    ? 'ಹೊಸ ಪಾಸ್‌ವರ್ಡ್'
                                    : 'New Password',
                                hintText: isKn
                                    ? 'ಕನಿಷ್ಠ 8 ಅಕ್ಷರಗಳು'
                                    : 'At least 8 characters',
                                prefixIcon: Icon(
                                  Icons.lock_outline_rounded,
                                  size: 19,
                                  color: tokens.textSecondary,
                                ),
                                suffixIcon: IconButton(
                                  icon: Icon(
                                    _obscureNewPassword
                                        ? Icons.visibility_outlined
                                        : Icons.visibility_off_outlined,
                                    size: 20,
                                    color: tokens.textSecondary,
                                  ),
                                  onPressed: () => setState(
                                    () => _obscureNewPassword =
                                        !_obscureNewPassword,
                                  ),
                                ),
                              ),
                            ),
                            const SizedBox(height: 12),
                            TextField(
                              controller: _confirmPasswordCtrl,
                              obscureText: _obscureNewPassword,
                              autofillHints: const [AutofillHints.newPassword],
                              style: TextStyle(color: tokens.textPrimary),
                              decoration: InputDecoration(
                                labelText: isKn
                                    ? 'ಹೊಸ ಪಾಸ್‌ವರ್ಡ್ ದೃಢೀಕರಿಸಿ'
                                    : 'Confirm New Password',
                                prefixIcon: Icon(
                                  Icons.lock_outline_rounded,
                                  size: 19,
                                  color: tokens.textSecondary,
                                ),
                              ),
                            ),
                          ],
                          const SizedBox(height: 16),
                          if (_feedback != null)
                            _AuthErrorBanner(
                              message: _feedback!,
                              kind: _feedbackKind,
                              actionLabel: actionLabel,
                              onAction: onFeedbackAction,
                            ),
                          ElevatedButton.icon(
                            onPressed: _busy
                                ? null
                                : (_challengeId == null
                                      ? _handleRequestRecoveryOtp
                                      : _handleConfirmRecoveryReset),
                            style: ElevatedButton.styleFrom(
                              minimumSize: const Size.fromHeight(52),
                            ),
                            icon: _busy
                                ? SizedBox(
                                    width: 18,
                                    height: 18,
                                    child: CircularProgressIndicator(
                                      strokeWidth: 2,
                                      color: tokens.accentForeground,
                                    ),
                                  )
                                : Icon(
                                    _challengeId == null
                                        ? Icons.send_rounded
                                        : Icons.verified_outlined,
                                    size: 20,
                                  ),
                            label: Text(
                              _challengeId != null
                                  ? (isKn
                                        ? 'ಪಾಸ್‌ವರ್ಡ್ ಉಳಿಸಿ ಮತ್ತು ಸೈನ್ ಇನ್ ಮಾಡಿ'
                                        : 'Save Password & Sign In')
                                  : (isKn
                                        ? 'ಪರಿಶೀಲನಾ ಕೋಡ್ ಕಳುಹಿಸಿ'
                                        : 'Send Verification Code'),
                            ),
                          ),
                          const SizedBox(height: 8),
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              TextButton(
                                onPressed: _busy
                                    ? null
                                    : () => _selectMode(_AuthMode.password),
                                child: Text(
                                  isKn
                                      ? 'ಲಾಗಿನ್‌ಗೆ ಹಿಂತಿರುಗಿ'
                                      : 'Back to sign in',
                                ),
                              ),
                              if (_challengeId != null)
                                TextButton(
                                  onPressed: (_busy || _resendSeconds > 0)
                                      ? null
                                      : _handleRequestRecoveryOtp,
                                  child: Text(
                                    _resendSeconds > 0
                                        ? (isKn
                                              ? '$_resendSeconds ಸೆ.'
                                              : 'Resend in ${_resendSeconds}s')
                                        : (isKn ? 'ಮರುಕಳುಹಿಸಿ' : 'Resend code'),
                                  ),
                                ),
                            ],
                          ),
                        ],
                        const SizedBox(height: 12),
                        // Secondary Action
                        OutlinedButton.icon(
                          onPressed: _busy
                              ? null
                              : () => context.push('/register'),
                          style: OutlinedButton.styleFrom(
                            minimumSize: const Size.fromHeight(48),
                          ),
                          icon: const Icon(Icons.person_add_outlined, size: 19),
                          label: Text(
                            isKn
                                ? 'ಹೊಸ ಖಾತೆ ತೆರೆಯಿರಿ'
                                : 'Create Account & Enroll Passkey',
                          ),
                        ),
                        const SizedBox(height: 10),

                      ],
                    ),
                    // Grounded footer
                    Padding(
                      padding: const EdgeInsets.only(top: 18),
                      child: Column(
                        children: [
                          Divider(color: tokens.hairline),
                          const SizedBox(height: 10),
                          Row(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              Icon(
                                Icons.verified_user_outlined,
                                size: 14,
                                color: tokens.accent,
                              ),
                              const SizedBox(width: 6),
                              Flexible(
                                child: Text(
                                  isKn
                                      ? 'ಸುರಕ್ಷಿತ ಲಾಗಿನ್ · ಆಫ್‌ಲೈನ್ ಬೆಂಬಲಿತ'
                                      : 'Secure sign-in · Offline-ready workspace',
                                  textAlign: TextAlign.center,
                                  style: tt.bodySmall?.copyWith(
                                    color: tokens.textSecondary,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            );
          },
        ),
      ),
    );
  }
}

class RegisterScreen extends ConsumerStatefulWidget {
  const RegisterScreen({super.key});

  @override
  ConsumerState<RegisterScreen> createState() => _RegisterScreenState();
}

class _RegisterScreenState extends ConsumerState<RegisterScreen> {
  final _nameCtrl = TextEditingController();
  final _emailCtrl = TextEditingController();
  final _passwordCtrl = TextEditingController();
  final _confirmPasswordCtrl = TextEditingController();
  final _bizCtrl = TextEditingController();
  final _cityCtrl = TextEditingController(text: 'Bengaluru');
  _AuthMode _mode = _AuthMode.password;
  bool _obscurePassword = true;
  bool _busy = false;
  String? _error;
  List<String>? _recoveryCodes;

  @override
  void dispose() {
    _nameCtrl.dispose();
    _emailCtrl.dispose();
    _passwordCtrl.dispose();
    _confirmPasswordCtrl.dispose();
    _bizCtrl.dispose();
    _cityCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final isKn = ref.read(localeProvider) == AppLocale.kn;
    if (_mode == _AuthMode.password) {
      if (_passwordCtrl.text.length < 8) {
        setState(
          () => _error = isKn
              ? 'ಪಾಸ್‌ವರ್ಡ್ ಕನಿಷ್ಠ 8 ಅಕ್ಷರಗಳಿರಬೇಕು.'
              : 'Password must be at least 8 characters long.',
        );
        return;
      }
      if (_passwordCtrl.text != _confirmPasswordCtrl.text) {
        setState(
          () => _error = isKn
              ? 'ಪಾಸ್‌ವರ್ಡ್‌ಗಳು ಹೊಂದಿಕೆಯಾಗುತ್ತಿಲ್ಲ.'
              : 'Passwords do not match.',
        );
        return;
      }
    }

    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      if (_mode == _AuthMode.password) {
        await ref
            .read(authControllerProvider.notifier)
            .registerWithPassword(
              email: _emailCtrl.text,
              password: _passwordCtrl.text,
              displayName: _nameCtrl.text,
              businessName: _bizCtrl.text,
              businessCity: _cityCtrl.text,
            );
        if (mounted) context.go('/app');
        return;
      }

      final codes = await ref
          .read(authControllerProvider.notifier)
          .registerWithPasskey(
            email: _emailCtrl.text,
            displayName: _nameCtrl.text,
            businessName: _bizCtrl.text,
            businessCity: _cityCtrl.text,
          );
      if (mounted) setState(() => _recoveryCodes = codes);
    } catch (e) {
      if (mounted) {
        setState(() => _error = formatAuthError(e, ref.read(localeProvider)));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isKn = ref.watch(localeProvider) == AppLocale.kn;
    final tokens = context.gTokens;
    final tt = Theme.of(context).textTheme;

    if (_recoveryCodes != null) {
      return Scaffold(
        appBar: AppBar(
          title: Text(isKn ? 'ರಿಕವರಿ ಕೋಡ್‌ಗಳು' : 'Save Recovery Codes'),
        ),
        body: ListView(
          padding: const EdgeInsets.all(22),
          children: [
            Text(
              isKn
                  ? 'ಈ ಕೋಡ್‌ಗಳನ್ನು ಸುರಕ್ಷಿತವಾಗಿ ಬರೆದಿಟ್ಟುಕೊಳ್ಳಿ. ಇವು ಒಮ್ಮೆ ಮಾತ್ರ ಬಳಸಲು ಸಾಧ್ಯ.'
                  : 'Store these single-use account recovery codes in a safe place offline. They will not be shown again.',
              style: tt.bodyMedium?.copyWith(color: tokens.textPrimary),
            ),
            const SizedBox(height: 16),
            Container(
              decoration: BoxDecoration(
                color: tokens.surfaceRaised,
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: tokens.hairline),
              ),
              child: Column(
                children: [
                  for (var i = 0; i < _recoveryCodes!.length; i++) ...[
                    Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 14,
                        vertical: 12,
                      ),
                      child: Row(
                        children: [
                          Text(
                            '0${i + 1}',
                            style: tt.bodySmall?.copyWith(
                              color: tokens.textSecondary,
                              fontFeatures: const [
                                FontFeature.tabularFigures(),
                              ],
                            ),
                          ),
                          const SizedBox(width: 14),
                          Expanded(
                            child: SelectableText(
                              _recoveryCodes![i],
                              style: TextStyle(
                                fontFamily: 'monospace',
                                fontSize: 13.5,
                                fontWeight: FontWeight.w600,
                                color: tokens.accent,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                    if (i != _recoveryCodes!.length - 1)
                      Divider(color: tokens.hairline),
                  ],
                ],
              ),
            ),
            const SizedBox(height: 20),
            ElevatedButton(
              onPressed: () => context.go('/app'),
              child: Text(isKn ? 'ಕಾರ್ಯಕ್ಷೇತ್ರ ತೆರೆಯಿರಿ' : 'Open Workspace'),
            ),
          ],
        ),
      );
    }

    return Scaffold(
      appBar: AppBar(title: Text(isKn ? 'ಹೊಸ ನೋಂದಣಿ' : 'Register Business')),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(22, 12, 22, 28),
          children: [
            Text(
              isKn
                  ? 'ನಿಮ್ಮ ವ್ಯಾಪಾರ. ಇನ್ನಷ್ಟು ಸುಗಮ ಸಂಪರ್ಕ.'
                  : 'Your business. Better connected.',
              style: tt.headlineSmall?.copyWith(color: tokens.textPrimary),
            ),
            const SizedBox(height: 6),
            Text(
              isKn
                  ? 'ನಿಮ್ಮ ಯೋಜನೆಗಳು, ತಂಡ ಮತ್ತು ಕಾರ್ಯಾಚರಣೆಗಳನ್ನು ಒಂದೇ ಕಡೆ ತರಲು ನಿಮ್ಮ ಗಹರಿಯಲ್ ಖಾತೆಯನ್ನು ರಚಿಸಿ.'
                  : 'Create your Gahariel account to bring your projects, people, and operations together.',
              style: tt.bodySmall?.copyWith(color: tokens.textSecondary),
            ),
            const SizedBox(height: 14),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                ChoiceChip(
                  selected: _mode == _AuthMode.password,
                  onSelected: _busy
                      ? null
                      : (_) => setState(() {
                          _mode = _AuthMode.password;
                          _error = null;
                        }),
                  label: Text(
                    isKn ? 'ಇಮೇಲ್ & ಪಾಸ್‌ವರ್ಡ್' : 'Email & Password',
                  ),
                ),
                ChoiceChip(
                  selected: _mode == _AuthMode.passkey,
                  onSelected: _busy
                      ? null
                      : (_) => setState(() {
                          _mode = _AuthMode.passkey;
                          _error = null;
                        }),
                  label: Text(isKn ? 'ಪಾಸ್‌ಕೀ' : 'Passkey'),
                ),
              ],
            ),
            const SizedBox(height: 16),
            TextField(
              controller: _nameCtrl,
              style: TextStyle(color: tokens.textPrimary),
              decoration: InputDecoration(
                labelText: isKn ? 'ಪೂರ್ಣ ಹೆಸರು' : 'Full Name',
              ),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _emailCtrl,
              keyboardType: TextInputType.emailAddress,
              style: TextStyle(color: tokens.textPrimary),
              decoration: InputDecoration(
                labelText: isKn ? 'ಇಮೇಲ್' : 'Email Address',
              ),
            ),
            if (_mode == _AuthMode.password) ...[
              const SizedBox(height: 12),
              TextField(
                controller: _passwordCtrl,
                obscureText: _obscurePassword,
                autofillHints: const [AutofillHints.newPassword],
                style: TextStyle(color: tokens.textPrimary),
                decoration: InputDecoration(
                  labelText: isKn ? 'ಪಾಸ್‌ವರ್ಡ್' : 'Password',
                  hintText: isKn ? 'ಕನಿಷ್ಠ 8 ಅಕ್ಷರಗಳು' : 'At least 8 characters',
                  suffixIcon: IconButton(
                    icon: Icon(
                      _obscurePassword
                          ? Icons.visibility_outlined
                          : Icons.visibility_off_outlined,
                      size: 20,
                      color: tokens.textSecondary,
                    ),
                    onPressed: () =>
                        setState(() => _obscurePassword = !_obscurePassword),
                  ),
                ),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _confirmPasswordCtrl,
                obscureText: _obscurePassword,
                autofillHints: const [AutofillHints.newPassword],
                style: TextStyle(color: tokens.textPrimary),
                decoration: InputDecoration(
                  labelText: isKn ? 'ಪಾಸ್‌ವರ್ಡ್ ದೃಢೀಕರಿಸಿ' : 'Confirm Password',
                ),
              ),
            ],
            const SizedBox(height: 12),
            TextField(
              controller: _bizCtrl,
              style: TextStyle(color: tokens.textPrimary),
              decoration: InputDecoration(
                labelText: isKn ? 'ವ್ಯಾಪಾರದ ಹೆಸರು' : 'Business Name',
              ),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _cityCtrl,
              style: TextStyle(color: tokens.textPrimary),
              decoration: InputDecoration(labelText: isKn ? 'ನಗರ' : 'City'),
            ),
            const SizedBox(height: 18),
            if (_error != null) _AuthErrorBanner(message: _error!),
            ElevatedButton.icon(
              onPressed: _busy ? null : _submit,
              icon: _busy
                  ? SizedBox(
                      width: 18,
                      height: 18,
                      child: CircularProgressIndicator(
                        strokeWidth: 2,
                        color: tokens.accentForeground,
                      ),
                    )
                  : Icon(
                      _mode == _AuthMode.password
                          ? Icons.lock_outline_rounded
                          : Icons.fingerprint,
                      size: 20,
                    ),
              label: Text(
                _mode == _AuthMode.password
                    ? (isKn ? 'ಖಾತೆ ರಚಿಸಿ' : 'Create Account')
                    : (isKn
                          ? 'ಖಾತೆ ರಚಿಸಿ ಮತ್ತು ಪಾಸ್‌ಕೀ ಸೇರಿಸಿ'
                          : 'Create Account & Enroll Passkey'),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class RecoverScreen extends ConsumerStatefulWidget {
  const RecoverScreen({super.key});

  @override
  ConsumerState<RecoverScreen> createState() => _RecoverScreenState();
}

class _RecoverScreenState extends ConsumerState<RecoverScreen> {
  final _emailCtrl = TextEditingController();
  final _codeCtrl = TextEditingController();
  bool _busy = false;
  bool _recoveredSessionReady = false;
  String? _error;

  @override
  void dispose() {
    _emailCtrl.dispose();
    _codeCtrl.dispose();
    super.dispose();
  }

  Future<void> _redeem() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref
          .read(authControllerProvider.notifier)
          .redeemRecoveryCode(
            email: _emailCtrl.text,
            recoveryCode: _codeCtrl.text,
          );
      if (mounted) setState(() => _recoveredSessionReady = true);
      await _enrollNewPasskey();
    } catch (e) {
      if (mounted) {
        setState(() => _error = formatAuthError(e, ref.read(localeProvider)));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _enrollNewPasskey() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref
          .read(authControllerProvider.notifier)
          .enrollPasskeyAfterRecovery();
      if (mounted) context.go('/app');
    } catch (e) {
      if (mounted) {
        setState(() => _error = formatAuthError(e, ref.read(localeProvider)));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isKn = ref.watch(localeProvider) == AppLocale.kn;
    final tokens = context.gTokens;
    final tt = Theme.of(context).textTheme;

    return Scaffold(
      appBar: AppBar(title: Text(isKn ? 'ಖಾತೆ ಮರುಪಡೆಯಿರಿ' : 'Recover Account')),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(22, 12, 22, 28),
          children: [
            if (!_recoveredSessionReady) ...[
              Text(
                isKn
                    ? 'ನಿಮ್ಮ ಇಮೇಲ್ ಮತ್ತು ಉಳಿಸಿರುವ 128-ಬಿಟ್ ರಿಕವರಿ ಕೋಡ್ ನಮೂದಿಸಿ. ನಂತರ ಈ ಫೋನ್‌ಗೆ ಹೊಸ ಪಾಸ್‌ಕೀ ಸೇರಿಸಲಾಗುತ್ತದೆ.'
                    : 'Enter your email and one unused account recovery code. Next, you can set up a passkey on this phone.',
                style: tt.bodyMedium?.copyWith(color: tokens.textSecondary),
              ),
              const SizedBox(height: 20),
              TextField(
                controller: _emailCtrl,
                keyboardType: TextInputType.emailAddress,
                style: TextStyle(color: tokens.textPrimary),
                decoration: InputDecoration(
                  labelText: isKn ? 'ಇಮೇಲ್' : 'Email Address',
                ),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _codeCtrl,
                style: TextStyle(
                  color: tokens.textPrimary,
                  fontFamily: 'monospace',
                ),
                decoration: InputDecoration(
                  labelText: isKn
                      ? 'ಖಾತೆ ಮರುಪಡೆಯುವಿಕೆ ಕೋಡ್'
                      : 'Account Recovery Code',
                ),
              ),
              const SizedBox(height: 18),
              if (_error != null) _AuthErrorBanner(message: _error!),
              ElevatedButton(
                onPressed: _busy ? null : _redeem,
                child: _busy
                    ? SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: tokens.accentForeground,
                        ),
                      )
                    : Text(
                        isKn ? 'ರಿಕವರಿ ಕೋಡ್ ದೃಢೀಕರಿಸಿ' : 'Verify Recovery Code',
                      ),
              ),
            ] else ...[
              Icon(
                Icons.verified_user_outlined,
                size: 44,
                color: tokens.accent,
              ),
              const SizedBox(height: 14),
              Text(
                isKn
                    ? 'ಖಾತೆ ದೃಢೀಕರಿಸಲಾಗಿದೆ! ಈ ಫೋನ್‌ಗೆ ಹೊಸ ಪಾಸ್‌ಕೀ ಸೇರಿಸಿ'
                    : 'Account Verified — Enroll New Passkey',
                style: tt.titleLarge?.copyWith(color: tokens.textPrimary),
              ),
              const SizedBox(height: 8),
              Text(
                isKn
                    ? 'ನಿಮ್ಮ ಸೆಷನ್ ಸಕ್ರಿಯವಾಗಿದೆ. ರದ್ದು ಮಾಡಿದರೂ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಬಹುದು.'
                    : 'Your session is active. Create a passkey now, or skip to your workspace and enroll later over HTTPS.',
                style: tt.bodyMedium?.copyWith(color: tokens.textSecondary),
              ),
              const SizedBox(height: 18),
              if (_error != null) _AuthErrorBanner(message: _error!),
              ElevatedButton.icon(
                onPressed: _busy ? null : _enrollNewPasskey,
                icon: _busy
                    ? SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: tokens.accentForeground,
                        ),
                      )
                    : const Icon(Icons.fingerprint, size: 20),
                label: Text(
                  isKn
                      ? 'ಈ ಫೋನ್‌ನಲ್ಲಿ ಹೊಸ ಪಾಸ್‌ಕೀ ರಚಿಸಿ'
                      : 'Create New Passkey on This Phone',
                ),
              ),
              const SizedBox(height: 10),
              TextButton(
                onPressed: _busy ? null : () => context.go('/app'),
                child: Text(
                  isKn
                      ? 'ನಂತರ ಸೇರಿಸಿ, ಕಾರ್ಯಕ್ಷೇತ್ರ ತೆರೆಯಿರಿ'
                      : 'Skip for Now & Open Workspace',
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
