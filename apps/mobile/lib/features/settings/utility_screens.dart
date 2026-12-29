import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/auth/auth_error_messages.dart';
import '../../core/i18n/app_strings.dart';
import '../../core/models/entitlement_models.dart';
import '../../core/network/api_client.dart';
import '../../core/providers/app_providers.dart';
import '../../core/theme/imperial_noir_theme.dart';
import '../../core/ui/state_views.dart';

class SecuritySettingsScreen extends ConsumerStatefulWidget {
  const SecuritySettingsScreen({super.key});

  @override
  ConsumerState<SecuritySettingsScreen> createState() =>
      _SecuritySettingsScreenState();
}

class _SecuritySettingsScreenState
    extends ConsumerState<SecuritySettingsScreen> {
  bool _loading = true;
  String? _error;
  List<Map<String, dynamic>> _passkeys = const [];

  @override
  void initState() {
    super.initState();
    Future.microtask(_load);
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final resp = await ref
          .read(apiClientProvider)
          .get('/api/v1/auth/passkeys');
      if (mounted) {
        setState(() {
          _passkeys = ((resp['passkeys'] as List<dynamic>?) ?? const [])
              .whereType<Map<String, dynamic>>()
              .toList();
          _loading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = formatAuthError(e, ref.read(localeProvider));
          _loading = false;
        });
      }
    }
  }

  Future<void> _addPasskey() async {
    final api = ref.read(apiClientProvider);
    final cred = ref.read(credentialManagerProvider);
    final locale = ref.read(localeProvider);
    try {
      final opt = await api.post('/api/v1/auth/passkeys/add/options', body: {});
      final att = await cred.createPasskey(
        opt['options'] as Map<String, dynamic>,
      );
      await api.post(
        '/api/v1/auth/passkeys/add/verify',
        body: {'challengeId': opt['challengeId'], 'credential': att},
      );
      await _load();
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(formatAuthError(e, locale))));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final isKn = ref.watch(localeProvider) == AppLocale.kn;
    final themeMode = ref.watch(themeModeProvider);
    final highContrast = ref.watch(highContrastProvider);
    final tokens = context.gTokens;
    final tt = Theme.of(context).textTheme;

    return Scaffold(
      appBar: AppBar(
        title: Text(isKn ? 'ಭದ್ರತೆ ಮತ್ತು ಪಾಸ್‌ಕೀ' : 'Security & Passkeys'),
      ),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(20, 12, 20, 28),
        children: [
          Text(
            isKn ? 'ಗೋಚರತೆ' : 'APPEARANCE',
            style: tt.labelSmall?.copyWith(color: tokens.accent),
          ),
          const SizedBox(height: 10),
          SegmentedButton<ThemeMode>(
            segments: [
              ButtonSegment(
                value: ThemeMode.dark,
                label: Text(isKn ? 'ಡಾರ್ಕ್' : 'Dark'),
                icon: const Icon(Icons.dark_mode_outlined, size: 17),
              ),
              ButtonSegment(
                value: ThemeMode.light,
                label: Text(isKn ? 'ಲೈಟ್' : 'Light'),
                icon: const Icon(Icons.light_mode_outlined, size: 17),
              ),
              ButtonSegment(
                value: ThemeMode.system,
                label: Text(isKn ? 'ಫೋನ್' : 'System'),
                icon: const Icon(Icons.brightness_auto_outlined, size: 17),
              ),
            ],
            selected: {themeMode},
            onSelectionChanged: (sel) {
              if (sel.isNotEmpty) {
                ref.read(themeModeProvider.notifier).setMode(sel.first);
              }
            },
          ),
          const SizedBox(height: 10),
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            title: Text(
              isKn ? 'ಹೆಚ್ಚು ಕಾಂಟ್ರಾಸ್ಟ್ ಮೋಡ್' : 'High-Contrast Mode',
              style: tt.titleSmall?.copyWith(color: tokens.textPrimary),
            ),
            subtitle: Text(
              isKn
                  ? 'ಸ್ಪಷ್ಟ ಗಡಿಗಳು ಮತ್ತು ಹೆಚ್ಚಿನ ಪಠ್ಯ ಕಾಂಟ್ರಾಸ್ಟ್'
                  : 'Stronger borders and legible contrast in bright sunlight',
              style: tt.bodySmall?.copyWith(color: tokens.textSecondary),
            ),
            value: highContrast,
            onChanged: (v) => ref.read(highContrastProvider.notifier).state = v,
          ),
          const SizedBox(height: 14),
          Divider(color: tokens.hairline),
          const SizedBox(height: 18),
          Text(
            isKn ? 'ಸಾಧನ ಪಾಸ್‌ಕೀಗಳು' : 'REGISTERED PASSKEYS',
            style: tt.labelSmall?.copyWith(color: tokens.accent),
          ),
          const SizedBox(height: 12),
          ElevatedButton.icon(
            onPressed: _addPasskey,
            icon: const Icon(Icons.fingerprint, size: 20),
            label: Text(isKn ? 'ಹೊಸ ಪಾಸ್‌ಕೀ ಸೇರಿಸಿ' : 'Add Device Passkey'),
          ),
          const SizedBox(height: 16),
          if (_loading) ...const [
            GaharielSkeletonCard(lines: 2),
            SizedBox(height: 10),
            GaharielSkeletonCard(lines: 2),
          ] else if (_error != null) ...[
            GaharielErrorState(
              message: _error!,
              retryLabel: isKn ? 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ' : 'Retry',
              onRetry: _load,
            ),
          ] else if (_passkeys.isEmpty) ...[
            GaharielEmptyState(
              icon: Icons.key_off_outlined,
              title: isKn ? 'ಪಾಸ್‌ಕೀಗಳಿಲ್ಲ' : 'No passkeys enrolled yet',
              subtitle: isKn
                  ? 'ಸುರಕ್ಷಿತ ಪ್ರವೇಶಕ್ಕಾಗಿ ಈ ಫೋನ್ ಪಾಸ್‌ಕೀ ಸೇರಿಸಿ.'
                  : 'Enroll a device passkey over HTTPS for biometric sign-in.',
            ),
          ] else ...[
            Container(
              decoration: BoxDecoration(
                color: tokens.surfaceRaised,
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: tokens.hairline),
              ),
              child: Column(
                children: [
                  for (var i = 0; i < _passkeys.length; i++) ...[
                    ListTile(
                      leading: Icon(Icons.key_outlined, color: tokens.accent),
                      title: Text(
                        _passkeys[i]['friendlyName'] as String? ??
                            _passkeys[i]['deviceLabel'] as String? ??
                            'Device Passkey',
                        style: tt.titleSmall?.copyWith(
                          color: tokens.textPrimary,
                        ),
                      ),
                      subtitle: Text(
                        _passkeys[i]['createdAt'] as String? ?? '',
                        style: tt.bodySmall?.copyWith(
                          color: tokens.textSecondary,
                        ),
                      ),
                    ),
                    if (i != _passkeys.length - 1)
                      Divider(color: tokens.hairline),
                  ],
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class NotificationsScreen extends ConsumerStatefulWidget {
  const NotificationsScreen({super.key});

  @override
  ConsumerState<NotificationsScreen> createState() =>
      _NotificationsScreenState();
}

class _NotificationsScreenState extends ConsumerState<NotificationsScreen> {
  bool _loading = true;
  String? _error;
  List<Map<String, dynamic>> _items = const [];

  @override
  void initState() {
    super.initState();
    Future.microtask(_load);
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final resp = await ref
          .read(apiClientProvider)
          .get('/api/v1/notifications');
      if (mounted) {
        setState(() {
          _items = ((resp['notifications'] as List<dynamic>?) ?? const [])
              .whereType<Map<String, dynamic>>()
              .toList();
          _loading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = formatAuthError(e, ref.read(localeProvider));
          _loading = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final isKn = ref.watch(localeProvider) == AppLocale.kn;
    final tokens = context.gTokens;
    final tt = Theme.of(context).textTheme;

    return Scaffold(
      appBar: AppBar(title: Text(isKn ? 'ಸೂಚನೆಗಳು' : 'Notifications')),
      body: _loading
          ? ListView(
              padding: const EdgeInsets.all(20),
              children: const [
                GaharielSkeletonCard(lines: 2),
                SizedBox(height: 12),
                GaharielSkeletonCard(lines: 2),
              ],
            )
          : _error != null
          ? GaharielErrorState(
              message: _error!,
              retryLabel: isKn ? 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ' : 'Retry',
              onRetry: _load,
            )
          : RefreshIndicator(
              onRefresh: _load,
              child: _items.isEmpty
                  ? ListView(
                      padding: const EdgeInsets.all(24),
                      children: [
                        GaharielEmptyState(
                          icon: Icons.notifications_none_rounded,
                          title: isKn
                              ? 'ಯಾವುದೇ ಸೂಚನೆಗಳಿಲ್ಲ'
                              : 'No notifications',
                          subtitle: isKn
                              ? 'ಸೈಟ್ ಚಟುವಟಿಕೆ ಮತ್ತು ಅನುಮೋದನೆಗಳು ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತವೆ.'
                              : 'Site updates, approvals, and alerts appear here.',
                        ),
                      ],
                    )
                  : ListView.separated(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 20,
                        vertical: 12,
                      ),
                      itemCount: _items.length,
                      separatorBuilder: (_, _) =>
                          Divider(color: tokens.hairline),
                      itemBuilder: (_, idx) {
                        final n = _items[idx];
                        return Padding(
                          padding: const EdgeInsets.symmetric(vertical: 12),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                n['title'] as String? ?? '',
                                style: tt.titleSmall?.copyWith(
                                  color: tokens.textPrimary,
                                ),
                              ),
                              const SizedBox(height: 4),
                              Text(
                                n['body'] as String? ?? '',
                                style: tt.bodySmall?.copyWith(
                                  color: tokens.textSecondary,
                                ),
                              ),
                            ],
                          ),
                        );
                      },
                    ),
            ),
    );
  }
}

class CommercialPrivacyScreen extends ConsumerStatefulWidget {
  const CommercialPrivacyScreen({super.key});

  @override
  ConsumerState<CommercialPrivacyScreen> createState() =>
      _CommercialPrivacyScreenState();
}

class _CommercialPrivacyScreenState
    extends ConsumerState<CommercialPrivacyScreen> {
  bool _loading = true;
  String? _error;
  Map<String, dynamic>? _entitlement;
  List<Map<String, dynamic>> _policies = const [];

  @override
  void initState() {
    super.initState();
    Future.microtask(_load);
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    final api = ref.read(apiClientProvider);
    try {
      final ent = await api.get('/api/v1/billing/entitlements');
      final pol = await api.get('/api/v1/privacy/policies');
      if (mounted) {
        setState(() {
          _entitlement = ent;
          _policies = ((pol['policies'] as List<dynamic>?) ?? const [])
              .whereType<Map<String, dynamic>>()
              .toList();
          _loading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = formatAuthError(e, ref.read(localeProvider));
          _loading = false;
        });
      }
    }
  }

  Future<void> _activateTrial() async {
    final locale = ref.read(localeProvider);
    try {
      await ref
          .read(apiClientProvider)
          .post(
            '/api/v1/billing/trial/activate',
            body: {
              'confirmedByUser': true,
              'clientMutationId':
                  'mob_tr_${DateTime.now().millisecondsSinceEpoch}',
            },
          );
      await _load();
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(formatAuthError(e, locale))));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final locale = ref.watch(localeProvider);
    final isKn = locale == AppLocale.kn;
    final tokens = context.gTokens;
    final tt = Theme.of(context).textTheme;
    final auth = ref.watch(authControllerProvider);
    final isOnline = ref.watch(isOnlineProvider).valueOrNull ?? true;
    final isOwner = auth.activeMembership?.roleCode == 'contractor_owner';
    final snapshot = EntitlementSnapshot.tryParse(_entitlement);
    final limitLabel = snapshot?.activeProjectLimit?.toString() ??
        (isKn ? 'ಅನಿಯಮಿತ' : 'Unlimited');

    return Scaffold(
      appBar: AppBar(
        title: Text(isKn ? 'ಚಂದಾದಾರಿಕೆ ಮತ್ತು ಗೌಪ್ಯತೆ' : 'Plan & Privacy'),
      ),
      body: _loading
          ? ListView(
              padding: const EdgeInsets.all(20),
              children: const [
                GaharielSkeletonCard(lines: 3),
                SizedBox(height: 12),
                GaharielSkeletonCard(lines: 4),
              ],
            )
          : _error != null
          ? GaharielErrorState(
              message: _error!,
              retryLabel: isKn ? 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ' : 'Retry',
              onRetry: _load,
            )
          : ListView(
              padding: const EdgeInsets.fromLTRB(20, 12, 20, 28),
              children: [
                Container(
                  padding: const EdgeInsets.all(18),
                  decoration: BoxDecoration(
                    color: tokens.surfaceRaised,
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(
                      color: tokens.accent.withValues(alpha: 0.4),
                    ),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        isKn ? 'ಯೋಜನೆ ಸ್ಥಿತಿ' : 'WORKSPACE PLAN',
                        style: tt.labelSmall?.copyWith(color: tokens.accent),
                      ),
                      const SizedBox(height: 8),
                      Text(
                        snapshot == null
                            ? (isKn
                                ? 'ಯೋಜನೆ ಸ್ಥಿತಿ ಲಭ್ಯವಿಲ್ಲ'
                                : 'Plan status unavailable')
                            : '${snapshot.localizedPlanLabel(locale)} · ${snapshot.localizedStateLabel(locale)}',
                        style: tt.titleLarge?.copyWith(
                          color: tokens.textPrimary,
                        ),
                      ),
                      if (snapshot != null) ...[
                        const SizedBox(height: 6),
                        Text(
                          isKn
                              ? 'ಸಕ್ರಿಯ ಸೈಟ್‌ಗಳು: ${snapshot.activeProjectCount} / $limitLabel'
                              : 'Active sites: ${snapshot.activeProjectCount} / $limitLabel',
                          style: tt.bodySmall?.copyWith(
                            color: tokens.textSecondary,
                          ),
                        ),
                      ],
                      if (snapshot != null &&
                          snapshot.isTrialEligible &&
                          isOwner) ...[
                        const SizedBox(height: 14),
                        ElevatedButton(
                          onPressed: (!isOnline || auth.isOfflineUnverified)
                              ? null
                              : _activateTrial,
                          child: Text(
                            isKn
                                ? '30-ದಿನದ ಉಚಿತ ಪ್ರಯೋಗ ಆರಂಭಿಸಿ'
                                : 'Activate 30-Day Free Trial',
                          ),
                        ),
                      ] else if (snapshot != null &&
                          snapshot.isTrialEligible &&
                          !isOwner) ...[
                        const SizedBox(height: 10),
                        Text(
                          isKn
                              ? 'ಉಚಿತ ಪ್ರಯೋಗವನ್ನು ಪ್ರಾರಂಭಿಸಲು ವ್ಯಾಪಾರ ಮಾಲೀಕರನ್ನು ಸಂಪರ್ಕಿಸಿ.'
                              : 'Ask your business owner to activate the 30-day free trial.',
                          style: tt.bodySmall?.copyWith(
                            color: tokens.textSecondary,
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
                const SizedBox(height: 24),
                Text(
                  isKn
                      ? 'ಗೌಪ್ಯತಾ ಮತ್ತು ಸಮ್ಮತಿ ನೀತಿಗಳು (${_policies.length})'
                      : 'PRIVACY & CONSENT POLICIES (${_policies.length})',
                  style: tt.labelSmall?.copyWith(color: tokens.accent),
                ),
                const SizedBox(height: 8),
                Divider(color: tokens.hairline),
                for (var i = 0; i < _policies.length; i++) ...[
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 12),
                    child: Row(
                      children: [
                        SizedBox(
                          width: 28,
                          child: Text(
                            '${i + 1}'.padLeft(2, '0'),
                            style: tt.bodySmall?.copyWith(
                              color: tokens.accent,
                              fontWeight: FontWeight.w700,
                              fontFeatures: const [
                                FontFeature.tabularFigures(),
                              ],
                            ),
                          ),
                        ),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                (isKn
                                            ? _policies[i]['titleKn']
                                            : _policies[i]['titleEn'])
                                        as String? ??
                                    '',
                                style: tt.titleSmall?.copyWith(
                                  color: tokens.textPrimary,
                                ),
                              ),
                              if ((_policies[i]['version'] as String?)
                                      ?.isNotEmpty ==
                                  true)
                                Text(
                                  'v${_policies[i]['version']}',
                                  style: tt.bodySmall?.copyWith(
                                    color: tokens.textSecondary,
                                  ),
                                ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                  Divider(color: tokens.hairline),
                ],
              ],
            ),
    );
  }
}

class InviteAcceptScreen extends ConsumerStatefulWidget {
  const InviteAcceptScreen({super.key, required this.token});

  final String token;

  @override
  ConsumerState<InviteAcceptScreen> createState() => _InviteAcceptScreenState();
}

class _InviteAcceptScreenState extends ConsumerState<InviteAcceptScreen> {
  bool _busy = false;
  String? _error;

  Future<void> _accept() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref
          .read(apiClientProvider)
          .post('/api/v1/invitations/${widget.token}/accept', body: {});
      await ref.read(authControllerProvider.notifier).refreshSession();
      if (mounted) context.go('/app');
    } catch (e) {
      if (mounted) {
        setState(
          () => _error = e is ApiException
              ? formatAuthError(e, ref.read(localeProvider))
              : formatAuthError(e, ref.read(localeProvider)),
        );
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
      appBar: AppBar(
        title: Text(isKn ? 'ಆಹ್ವಾನ ಸ್ವೀಕರಿಸಿ' : 'Accept Invitation'),
      ),
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(22),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                isKn
                    ? 'ನೀವು ಗಹಾರಿಯೆಲ್ ನಿರ್ಮಾಣ ತಂಡದ ಆಹ್ವಾನವನ್ನು ಸ್ವೀಕರಿಸಲು ಸಿದ್ಧರಿದ್ದೀರಾ?'
                    : 'Join this authorized Gahariel construction workspace.',
                style: tt.bodyLarge?.copyWith(color: tokens.textPrimary),
              ),
              const SizedBox(height: 18),
              if (_error != null)
                Padding(
                  padding: const EdgeInsets.only(bottom: 12),
                  child: Text(
                    _error!,
                    style: tt.bodyMedium?.copyWith(color: tokens.danger),
                  ),
                ),
              ElevatedButton(
                onPressed: _busy ? null : _accept,
                child: Text(isKn ? 'ಆಹ್ವಾನ ಸ್ವೀಕರಿಸಿ' : 'Accept Invitation'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
