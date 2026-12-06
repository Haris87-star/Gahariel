import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/auth/auth_error_messages.dart';
import '../../core/i18n/app_strings.dart';
import '../../core/providers/app_providers.dart';
import '../../core/theme/imperial_noir_theme.dart';

class LoginScreen extends ConsumerStatefulWidget {
  const LoginScreen({super.key});

  @override
  ConsumerState<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends ConsumerState<LoginScreen> {
  final _emailCtrl = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _emailCtrl.dispose();
    super.dispose();
  }

  Future<void> _handlePasskeyLogin() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref
          .read(authControllerProvider.notifier)
          .signInWithPasskey(email: _emailCtrl.text);
      if (mounted) context.go('/app');
    } catch (e) {
      setState(() {
        _error = formatAuthError(e, ref.read(localeProvider));
      });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final locale = ref.watch(localeProvider);
    final highContrast = ref.watch(highContrastProvider);
    final isKn = locale == AppLocale.kn;

    return Scaffold(
      appBar: AppBar(
        title: Text(isKn ? 'ಗಹಾರಿಯೆಲ್' : 'Gahariel'),
        actions: [
          IconButton(
            tooltip: isKn ? 'ಹೆಚ್ಚು ಕಾಂಟ್ರಾಸ್ಟ್' : 'High Contrast',
            onPressed: () =>
                ref.read(highContrastProvider.notifier).state = !highContrast,
            icon: Icon(
              highContrast ? Icons.contrast : Icons.contrast_outlined,
              color: ImperialNoirColors.champagneGold,
            ),
          ),
          TextButton(
            onPressed: () => ref.read(localeProvider.notifier).state = isKn
                ? AppLocale.en
                : AppLocale.kn,
            child: Text(
              isKn ? 'EN' : 'ಕನ್ನಡ',
              style: const TextStyle(
                color: ImperialNoirColors.champagneGold,
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
        ],
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            const SizedBox(height: 12),
            Row(
              children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(14),
                  child: Image.asset(
                    'assets/branding/gahariel_gh_master.png',
                    width: 60,
                    height: 60,
                    fit: BoxFit.cover,
                    semanticLabel: isKn
                        ? 'ಗಹಾರಿಯೆಲ್ ಲಾಂಛನ'
                        : 'Gahariel GH Emblem',
                  ),
                ),
                const SizedBox(width: 14),
                Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      isKn ? 'ಗಹಾರಿಯೆಲ್' : 'GAHARIEL',
                      style: const TextStyle(
                        color: ImperialNoirColors.champagneGold,
                        fontSize: 15,
                        fontWeight: FontWeight.w700,
                        letterSpacing: 2.2,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      isKn
                          ? 'ನಿರ್ಮಾಣ ಆಪರೇಟಿಂಗ್ ಸಿಸ್ಟಮ್'
                          : 'Construction Operating System',
                      style: const TextStyle(
                        color: ImperialNoirColors.platinumGrey,
                        fontSize: 12,
                      ),
                    ),
                  ],
                ),
              ],
            ),
            const SizedBox(height: 16),
            Text(
              isKn
                  ? 'ಫೋನ್ ಬೆರಳಚ್ಚು ಅಥವಾ ಸ್ಕ್ರೀನ್ ಲಾಕ್ ಮೂಲಕ ಪ್ರವೇಶಿಸಿ'
                  : 'Sign in with Phone Fingerprint or Lock',
              style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                color: ImperialNoirColors.pearlIvory,
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(height: 8),
            Text(
              isKn
                  ? 'ನಿಮ್ಮ ಫೋನ್‌ನ ಬೆರಳಚ್ಚು ಅಥವಾ ಪಿನ್ ಬಳಸಿ ಸುರಕ್ಷಿತವಾಗಿ ಲಾಗಿನ್ ಆಗಿ.'
                  : 'Sign in securely with your phone fingerprint, face, or screen lock.',
              style: const TextStyle(
                color: ImperialNoirColors.platinumGrey,
                fontSize: 14,
              ),
            ),
            const SizedBox(height: 24),
            TextField(
              controller: _emailCtrl,
              keyboardType: TextInputType.emailAddress,
              decoration: InputDecoration(
                labelText: isKn
                    ? 'ಇಮೇಲ್ (ಐಚ್ಛಿಕ)'
                    : 'Email Address (optional for passkey)',
              ),
            ),
            const SizedBox(height: 16),
            if (_error != null)
              Container(
                margin: const EdgeInsets.only(bottom: 16),
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: ImperialNoirColors.criticalRed.withValues(alpha: 0.14),
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(color: ImperialNoirColors.criticalRed),
                ),
                child: Text(
                  _error!,
                  style: const TextStyle(color: ImperialNoirColors.pearlIvory),
                ),
              ),
            ElevatedButton.icon(
              onPressed: _busy ? null : _handlePasskeyLogin,
              icon: _busy
                  ? const SizedBox(
                      width: 18,
                      height: 18,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : const Icon(Icons.fingerprint),
              label: Text(
                isKn ? 'ಪಾಸ್‌ಕೀ ಮೂಲಕ ಲಾಗಿನ್ ಮಾಡಿ' : 'Sign in with Passkey',
              ),
            ),
            const SizedBox(height: 16),
            OutlinedButton(
              onPressed: _busy ? null : () => context.push('/register'),
              child: Text(
                isKn ? 'ಹೊಸ ಖಾತೆ ತೆರೆಯಿರಿ' : 'Create Account & Enroll Passkey',
              ),
            ),
            const SizedBox(height: 12),
            TextButton(
              onPressed: _busy ? null : () => context.push('/recover'),
              child: Text(
                isKn
                    ? 'ರಿಕವರಿ ಕೋಡ್ ಬಳಸಿ ಪ್ರವೇಶಿಸಿ'
                    : 'Recover Account with 128-bit Code',
                style: const TextStyle(color: ImperialNoirColors.champagneGold),
              ),
            ),
          ],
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
  final _bizCtrl = TextEditingController();
  final _cityCtrl = TextEditingController(text: 'Bengaluru');
  final _codeCtrl = TextEditingController();
  bool _busy = false;
  String? _error;
  List<String>? _recoveryCodes;

  @override
  void dispose() {
    _nameCtrl.dispose();
    _emailCtrl.dispose();
    _bizCtrl.dispose();
    _cityCtrl.dispose();
    _codeCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final codes = await ref
          .read(authControllerProvider.notifier)
          .registerWithPasskey(
            email: _emailCtrl.text,
            displayName: _nameCtrl.text,
            businessName: _bizCtrl.text,
            businessCity: _cityCtrl.text,
            accessCode: _codeCtrl.text,
          );
      setState(() => _recoveryCodes = codes);
    } catch (e) {
      setState(() {
        _error = formatAuthError(e, ref.read(localeProvider));
      });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isKn = ref.watch(localeProvider) == AppLocale.kn;

    if (_recoveryCodes != null) {
      return Scaffold(
        appBar: AppBar(
          title: Text(isKn ? 'ರಿಕವರಿ ಕೋಡ್‌ಗಳು' : 'Save Recovery Codes'),
        ),
        body: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            Text(
              isKn
                  ? 'ಈ ಕೋಡ್‌ಗಳನ್ನು ಸುರಕ್ಷಿತವಾಗಿ ಬರೆದಿಟ್ಟುಕೊಳ್ಳಿ. ಇವು ಒಮ್ಮೆ ಮಾತ್ರ ಬಳಸಲು ಸಾಧ್ಯ.'
                  : 'Save these single-use 128-bit recovery codes offline. They will not be shown again.',
              style: const TextStyle(color: ImperialNoirColors.pearlIvory),
            ),
            const SizedBox(height: 16),
            ..._recoveryCodes!.map(
              (c) => Card(
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: SelectableText(
                    c,
                    style: const TextStyle(
                      fontFamily: 'monospace',
                      fontSize: 15,
                      color: ImperialNoirColors.champagneGold,
                    ),
                  ),
                ),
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
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          TextField(
            controller: _nameCtrl,
            decoration: InputDecoration(
              labelText: isKn ? 'ಪೂರ್ಣ ಹೆಸರು' : 'Full Name',
            ),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _emailCtrl,
            keyboardType: TextInputType.emailAddress,
            decoration: InputDecoration(
              labelText: isKn ? 'ಇಮೇಲ್' : 'Email Address',
            ),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _bizCtrl,
            decoration: InputDecoration(
              labelText: isKn ? 'ವ್ಯಾಪಾರದ ಹೆಸರು' : 'Business Name',
            ),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _cityCtrl,
            decoration: InputDecoration(labelText: isKn ? 'ನಗರ' : 'City'),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _codeCtrl,
            decoration: InputDecoration(
              labelText: isKn
                  ? 'ಖಾಸಗಿ ಪೈಲಟ್ ಪ್ರವೇಶ ಕೋಡ್'
                  : 'Private Pilot Access Code',
            ),
          ),
          const SizedBox(height: 16),
          if (_error != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: Text(
                _error!,
                style: const TextStyle(color: ImperialNoirColors.criticalRed),
              ),
            ),
          ElevatedButton.icon(
            onPressed: _busy ? null : _submit,
            icon: const Icon(Icons.fingerprint),
            label: Text(
              isKn
                  ? 'ಖಾತೆ ರಚಿಸಿ ಮತ್ತು ಪಾಸ್‌ಕೀ ಸೇರಿಸಿ'
                  : 'Create Account & Enroll Passkey',
            ),
          ),
        ],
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
      if (mounted) {
        setState(() => _recoveredSessionReady = true);
      }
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
    return Scaffold(
      appBar: AppBar(title: Text(isKn ? 'ಖಾತೆ ಮರುಪಡೆಯಿರಿ' : 'Recover Account')),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          if (!_recoveredSessionReady) ...[
            Text(
              isKn
                  ? 'ನಿಮ್ಮ ಇಮೇಲ್ ಮತ್ತು ಉಳಿಸಿರುವ 128-ಬಿಟ್ ರಿಕವರಿ ಕೋಡ್ ನಮೂದಿಸಿ. ನಂತರ ಈ ಫೋನ್‌ಗೆ ಹೊಸ ಪಾಸ್‌ಕೀ ಸೇರಿಸಲಾಗುತ್ತದೆ.'
                  : 'Enter your email and one unused 128-bit recovery code. Next, you will create a new passkey on this phone.',
              style: const TextStyle(color: ImperialNoirColors.platinumGrey),
            ),
            const SizedBox(height: 16),
            TextField(
              controller: _emailCtrl,
              keyboardType: TextInputType.emailAddress,
              decoration: InputDecoration(
                labelText: isKn ? 'ಇಮೇಲ್' : 'Email Address',
              ),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _codeCtrl,
              decoration: InputDecoration(
                labelText: isKn
                    ? '128-ಬಿಟ್ ರಿಕವರಿ ಕೋಡ್'
                    : '128-bit Recovery Code',
              ),
            ),
            const SizedBox(height: 16),
            if (_error != null)
              Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: Text(
                  _error!,
                  style: const TextStyle(color: ImperialNoirColors.criticalRed),
                ),
              ),
            ElevatedButton(
              onPressed: _busy ? null : _redeem,
              child: Text(
                isKn ? 'ರಿಕವರಿ ಕೋಡ್ ದೃಢೀಕರಿಸಿ' : 'Verify Recovery Code',
              ),
            ),
          ] else ...[
            Icon(
              Icons.verified_user_outlined,
              size: 48,
              color: ImperialNoirColors.champagneGold,
            ),
            const SizedBox(height: 12),
            Text(
              isKn
                  ? 'ಖಾತೆ ದೃಢೀಕರಿಸಲಾಗಿದೆ! ಈ ಫೋನ್‌ಗೆ ಹೊಸ ಪಾಸ್‌ಕೀ ಸೇರಿಸಿ'
                  : 'Account Verified! Create New Passkey on This Phone',
              style: Theme.of(context).textTheme.titleLarge?.copyWith(
                color: ImperialNoirColors.pearlIvory,
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(height: 8),
            Text(
              isKn
                  ? 'ನಿಮ್ಮ ಖಾತೆ ಸುರಕ್ಷಿತವಾಗಿದೆ. ಮುಂದೆ ಬೆರಳಚ್ಚು ಅಥವಾ ಫೋನ್ ಲಾಕ್ ಮೂಲಕ ಲಾಗಿನ್ ಆಗಲು ಹೊಸ ಪಾಸ್‌ಕೀ ರಚಿಸಿ. ರದ್ದು ಮಾಡಿದರೂ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಬಹುದು.'
                  : 'Your account session is active. Create a new passkey for Gahariel so you can sign in with your fingerprint or screen lock. You can retry safely without using another recovery code.',
              style: const TextStyle(color: ImperialNoirColors.platinumGrey),
            ),
            const SizedBox(height: 16),
            if (_error != null)
              Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: Text(
                  _error!,
                  style: const TextStyle(color: ImperialNoirColors.criticalRed),
                ),
              ),
            ElevatedButton.icon(
              onPressed: _busy ? null : _enrollNewPasskey,
              icon: _busy
                  ? const SizedBox(
                      width: 18,
                      height: 18,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : const Icon(Icons.fingerprint),
              label: Text(
                isKn
                    ? 'ಈ ಫೋನ್‌ನಲ್ಲಿ ಹೊಸ ಪಾಸ್‌ಕೀ ರಚಿಸಿ'
                    : 'Create New Passkey on This Phone',
              ),
            ),
            const SizedBox(height: 12),
            TextButton(
              onPressed: _busy ? null : () => context.go('/app'),
              child: Text(
                isKn
                    ? 'ನಂತರ ಸೇರಿಸಿ, ಕಾರ್ಯಕ್ಷೇತ್ರ ತೆರೆಯಿರಿ'
                    : 'Skip for Now & Open Workspace',
                style: const TextStyle(color: ImperialNoirColors.champagneGold),
              ),
            ),
          ],
        ],
      ),
    );
  }
}
