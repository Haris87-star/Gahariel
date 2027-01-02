import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../auth/auth_error_messages.dart';
import '../i18n/app_strings.dart';
import '../models/entitlement_models.dart';
import '../providers/app_providers.dart';
import '../theme/gahariel_theme.dart';

/// Native Android parity widget matching the website `TrialOnboardingCard`.
///
/// Always reads authoritative state from `GET /api/v1/billing/entitlements`
/// and activates only on explicit owner tap via
/// `POST /api/v1/billing/trial/activate` with `confirmedByUser: true`.
/// Never silently activates trials or grants entitlements locally.
class TrialOnboardingCard extends ConsumerStatefulWidget {
  const TrialOnboardingCard({super.key, this.onActivated});

  final FutureOr<void> Function()? onActivated;

  @override
  ConsumerState<TrialOnboardingCard> createState() =>
      _TrialOnboardingCardState();
}

class _TrialOnboardingCardState extends ConsumerState<TrialOnboardingCard> {
  Map<String, dynamic>? _status;
  bool _loading = true;
  bool _activating = false;
  bool _justActivated = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    Future.microtask(_loadEntitlement);
  }

  Future<void> _loadEntitlement() async {
    final auth = ref.read(authControllerProvider);
    if (auth.activeMembership == null) {
      if (mounted) setState(() => _loading = false);
      return;
    }
    try {
      final res = await ref
          .read(apiClientProvider)
          .get('/api/v1/billing/entitlements');
      if (mounted) {
        setState(() {
          _status = res;
          _loading = false;
          _error = null;
        });
      }
    } catch (_) {
      // Quietly hide on transient offline/background checks so normal site
      // browsing continues cleanly without false errors.
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _activateTrial() async {
    final locale = ref.read(localeProvider);
    final isKn = locale == AppLocale.kn;
    if (_activating) return;

    setState(() {
      _activating = true;
      _error = null;
    });

    try {
      await ref
          .read(apiClientProvider)
          .post(
            '/api/v1/billing/trial/activate',
            body: {
              'confirmedByUser': true,
              'clientMutationId':
                  'mob_tr_${DateTime.now().microsecondsSinceEpoch}',
            },
          );
      await _loadEntitlement();
      if (!mounted) return;
      setState(() => _justActivated = true);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            isKn
                ? '30-ದಿನಗಳ ಉಚಿತ ಪ್ರಯೋಗ ಸಕ್ರಿಯಗೊಂಡಿದೆ.'
                : '30-day free trial activated.',
          ),
        ),
      );
      final cb = widget.onActivated;
      if (cb != null) await cb();
    } catch (e) {
      if (mounted) {
        setState(() => _error = formatAuthError(e, locale));
      }
    } finally {
      if (mounted) setState(() => _activating = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) return const SizedBox.shrink();

    final locale = ref.watch(localeProvider);
    final isKn = locale == AppLocale.kn;
    final tokens = context.gTokens;
    final tt = Theme.of(context).textTheme;
    final auth = ref.watch(authControllerProvider);
    final isOnline = ref.watch(isOnlineProvider).valueOrNull ?? true;

    if (_justActivated) {
      return Container(
        margin: const EdgeInsets.only(bottom: 16),
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: tokens.success.withValues(alpha: 0.1),
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: tokens.success.withValues(alpha: 0.45)),
        ),
        child: Row(
          children: [
            Icon(Icons.check_circle_outline_rounded,
                color: tokens.success, size: 20),
            const SizedBox(width: 10),
            Expanded(
              child: Text(
                isKn
                    ? 'ನಿಮ್ಮ 30-ದಿನಗಳ ಉಚಿತ ಪ್ರಯೋಗ ಸಕ್ರಿಯವಾಗಿದೆ (5 ಸಕ್ರಿಯ ಸೈಟ್‌ಗಳವರೆಗೆ, ಕಾರ್ಡ್ ಅಗತ್ಯವಿಲ್ಲ).'
                    : 'Your 30-day card-free trial is active (up to 5 active construction sites, no card required).',
                style: tt.bodySmall?.copyWith(color: tokens.textPrimary),
              ),
            ),
          ],
        ),
      );
    }

    final snapshot = EntitlementSnapshot.tryParse(_status);
    if (snapshot == null) return const SizedBox.shrink();

    if (snapshot.canWriteMutations) return const SizedBox.shrink();

    final isOwner = auth.activeMembership?.roleCode == 'contractor_owner';
    final trialAvailable = snapshot.isTrialEligible;

    return Container(
      margin: const EdgeInsets.only(bottom: 16),
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: tokens.surfaceRaised,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: tokens.accent.withValues(alpha: 0.55)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Wrap(
            crossAxisAlignment: WrapCrossAlignment.center,
            spacing: 8,
            runSpacing: 6,
            children: [
              Icon(Icons.auto_awesome_outlined, size: 16, color: tokens.accent),
              Text(
                trialAvailable
                    ? (isKn
                        ? 'ನಿಮ್ಮ ಖಾತೆ ಸಿದ್ಧವಾಗಿದೆ — ಕೊನೆಯ ಹಂತ'
                        : 'ACCOUNT READY — FINAL STEP')
                    : (isKn
                        ? 'ವ್ಯವಹಾರದ ಪ್ರವೇಶ ಸ್ಥಿತಿ'
                        : 'WORKSPACE ACCESS STATUS'),
                style: TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w700,
                  letterSpacing: isKn ? 0.2 : 0.9,
                  color: tokens.accent,
                ),
              ),
              Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: (trialAvailable ? tokens.textSecondary : tokens.warning)
                      .withValues(alpha: 0.14),
                  borderRadius: BorderRadius.circular(6),
                ),
                child: Text(
                  trialAvailable
                      ? (isKn ? 'ಪ್ರಯೋಗ ಸಕ್ರಿಯಗೊಂಡಿಲ್ಲ' : 'Trial Not Started')
                      : (isKn ? 'ಓದಲು ಮತ್ತು ರಫ್ತು ಮಾತ್ರ' : 'Read & Export Only'),
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w600,
                    color: trialAvailable ? tokens.textPrimary : tokens.warning,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          Text(
            trialAvailable
                ? (isKn
                    ? '30-ದಿನಗಳ ಉಚಿತ ಪ್ರಯೋಗವನ್ನು ಪ್ರಾರಂಭಿಸಿ'
                    : 'Start your 30-day card-free trial')
                : (isKn
                    ? 'ಈ ವ್ಯವಹಾರದ ಉಚಿತ ಪ್ರಯೋಗ ಅವಧಿ ಮುಗಿದಿದೆ'
                    : 'Trial period already used for this business'),
            style: tt.titleLarge?.copyWith(color: tokens.textPrimary),
          ),
          const SizedBox(height: 8),
          Text(
            trialAvailable
                ? (isKn
                    ? 'ಖಾತೆ ತೆರೆಯುವುದು ಪೂರ್ಣಗೊಂಡಿದೆ. ಹೊಸ ಸೈಟ್‌ಗಳು, ಗ್ರಾಹಕರು, ಕಾರ್ಮಿಕರು, ಹಾಜರಾತಿ ಮತ್ತು ಖರ್ಚುಗಳನ್ನು ಸೇರಿಸಲು ಕೆಳಗಿನ ಬಟನ್ ಒತ್ತಿ. ಯಾವುದೇ ಪಾವತಿ ಕಾರ್ಡ್ ಅಗತ್ಯವಿಲ್ಲ. 5 ಸಕ್ರಿಯ ನಿರ್ಮಾಣ ಸೈಟ್‌ಗಳವರೆಗೆ ಲಭ್ಯ. ಒಂದು ವ್ಯವಹಾರಕ್ಕೆ ಒಂದು ಬಾರಿ.'
                    : 'Your account and workspace are created. Activate your optional 30-day free trial below to start adding sites, customers, workers, attendance, and expenses. No payment card required. Includes up to 5 active construction sites (one trial per business).')
                : (isKn
                    ? 'ನಿಮ್ಮ ಹಿಂದಿನ ದಾಖಲೆಗಳು ಸುರಕ್ಷಿತವಾಗಿವೆ ಮತ್ತು ಓದಲು ಹಾಗೂ ರಫ್ತು ಮಾಡಲು ಲಭ್ಯವಿವೆ.'
                    : 'Your existing records remain safe and available for reading and export.'),
            style: tt.bodySmall?.copyWith(
              color: tokens.textSecondary,
              height: 1.45,
            ),
          ),
          if (trialAvailable) ...[
            const SizedBox(height: 10),
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Icon(Icons.verified_user_outlined,
                    size: 16, color: tokens.accent),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    isKn
                        ? 'ನೀವು ಕ್ಲಿಕ್ ಮಾಡಿದ ನಂತರ ಮಾತ್ರ ಪ್ರಯೋಗ ಪ್ರಾರಂಭವಾಗುತ್ತದೆ.'
                        : 'Your trial only starts after you explicitly confirm below.',
                    style: tt.bodySmall?.copyWith(color: tokens.textSecondary),
                  ),
                ),
              ],
            ),
          ],
          if (_error != null) ...[
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: tokens.danger.withValues(alpha: 0.1),
                borderRadius: BorderRadius.circular(8),
                border:
                    Border.all(color: tokens.danger.withValues(alpha: 0.5)),
              ),
              child: Text(
                _error!,
                style: tt.bodySmall?.copyWith(color: tokens.textPrimary),
              ),
            ),
          ],
          if (trialAvailable && isOwner) ...[
            const SizedBox(height: 14),
            ElevatedButton(
              onPressed: (_activating || !isOnline || auth.isOfflineUnverified)
                  ? null
                  : _activateTrial,
              style: ElevatedButton.styleFrom(
                minimumSize: const Size.fromHeight(48),
              ),
              child: _activating
                  ? SizedBox(
                      width: 18,
                      height: 18,
                      child: CircularProgressIndicator(
                        strokeWidth: 2,
                        color: tokens.accentForeground,
                      ),
                    )
                  : Text(
                      _error != null
                          ? (isKn ? 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ' : 'Retry Activation')
                          : (isKn
                              ? '30-ದಿನಗಳ ಉಚಿತ ಪ್ರಯೋಗ ಪ್ರಾರಂಭಿಸಿ'
                              : 'Activate 30-Day Free Trial'),
                    ),
            ),
          ] else if (trialAvailable && !isOwner) ...[
            const SizedBox(height: 12),
            Text(
              isKn
                  ? 'ಉಚಿತ ಪ್ರಯೋಗವನ್ನು ಪ್ರಾರಂಭಿಸಲು ವ್ಯಾಪಾರ ಮಾಲೀಕರನ್ನು ಸಂಪರ್ಕಿಸಿ.'
                  : 'Ask your business owner to activate the 30-day free trial.',
              style: tt.bodySmall?.copyWith(
                color: tokens.textSecondary,
                fontStyle: FontStyle.italic,
              ),
            ),
          ],
        ],
      ),
    );
  }
}
