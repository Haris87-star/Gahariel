import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/i18n/app_strings.dart';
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
  List<Map<String, dynamic>> _passkeys = const [];

  @override
  void initState() {
    super.initState();
    Future.microtask(_load);
  }

  Future<void> _load() async {
    setState(() => _loading = true);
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
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _addPasskey() async {
    final api = ref.read(apiClientProvider);
    final cred = ref.read(credentialManagerProvider);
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
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e is ApiException ? e.message : e.toString())),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final isKn = ref.watch(localeProvider) == AppLocale.kn;
    return Scaffold(
      appBar: AppBar(
        title: Text(isKn ? 'ಭದ್ರತೆ ಮತ್ತು ಪಾಸ್‌ಕೀ' : 'Security & Passkeys'),
      ),
      body: _loading
          ? ListView(
              padding: const EdgeInsets.all(16),
              children: const [
                GaharielSkeletonCard(lines: 2),
                SizedBox(height: 12),
                GaharielSkeletonCard(lines: 2),
              ],
            )
          : ListView(
              padding: const EdgeInsets.all(16),
              children: [
                ElevatedButton.icon(
                  onPressed: _addPasskey,
                  icon: const Icon(Icons.fingerprint),
                  label: Text(
                    isKn ? 'ಹೊಸ ಪಾಸ್‌ಕೀ ಸೇರಿಸಿ' : 'Add Device Passkey',
                  ),
                ),
                const SizedBox(height: 14),
                ..._passkeys.map(
                  (pk) => Card(
                    child: ListTile(
                      leading: const Icon(
                        Icons.key,
                        color: ImperialNoirColors.champagneGold,
                      ),
                      title: Text(
                        pk['deviceLabel'] as String? ?? 'Device Passkey',
                      ),
                      subtitle: Text(pk['createdAt'] as String? ?? ''),
                    ),
                  ),
                ),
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
  List<Map<String, dynamic>> _items = const [];

  @override
  void initState() {
    super.initState();
    Future.microtask(_load);
  }

  Future<void> _load() async {
    setState(() => _loading = true);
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
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isKn = ref.watch(localeProvider) == AppLocale.kn;
    return Scaffold(
      appBar: AppBar(title: Text(isKn ? 'ಸೂಚನೆಗಳು' : 'Notifications')),
      body: _loading
          ? ListView(
              padding: const EdgeInsets.all(16),
              children: const [
                GaharielSkeletonCard(lines: 2),
                SizedBox(height: 12),
                GaharielSkeletonCard(lines: 2),
              ],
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
                        ),
                      ],
                    )
                  : ListView.builder(
                      padding: const EdgeInsets.all(16),
                      itemCount: _items.length,
                      itemBuilder: (_, idx) {
                        final n = _items[idx];
                        return Card(
                          child: ListTile(
                            title: Text(n['title'] as String? ?? ''),
                            subtitle: Text(n['body'] as String? ?? ''),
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
  Map<String, dynamic>? _entitlement;
  List<Map<String, dynamic>> _policies = const [];

  @override
  void initState() {
    super.initState();
    Future.microtask(_load);
  }

  Future<void> _load() async {
    setState(() => _loading = true);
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
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _activateTrial() async {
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
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e is ApiException ? e.message : e.toString())),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final isKn = ref.watch(localeProvider) == AppLocale.kn;
    final sub = _entitlement?['entitlement'] as Map<String, dynamic>?;
    return Scaffold(
      appBar: AppBar(
        title: Text(
          isKn ? 'ಚಂದಾದಾರಿಕೆ ಮತ್ತು ಗೌಪ್ಯತೆ' : 'Subscription & Privacy',
        ),
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : ListView(
              padding: const EdgeInsets.all(16),
              children: [
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          isKn ? 'ಯೋಜನೆ ಸ್ಥಿತಿ' : 'Entitlement Status',
                          style: const TextStyle(
                            color: ImperialNoirColors.champagneGold,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                        const SizedBox(height: 6),
                        Text(
                          '${sub?['planCode'] ?? 'none'} · ${sub?['status'] ?? 'inactive'}',
                        ),
                        if (sub == null || sub['status'] == 'none') ...[
                          const SizedBox(height: 10),
                          ElevatedButton(
                            onPressed: _activateTrial,
                            child: Text(
                              isKn
                                  ? '30-ದಿನದ ಉಚಿತ ಪ್ರಯೋಗ ಆರಂಭಿಸಿ'
                                  : 'Activate 30-Day Free Trial',
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 12),
                Text(
                  isKn
                      ? '12 ಗೌಪ್ಯತಾ ಮತ್ತು ಸಮ್ಮತಿ ನೀತಿಗಳು'
                      : '12 Bilingual Privacy & Consent Policies',
                  style: const TextStyle(
                    color: ImperialNoirColors.champagneGold,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: 8),
                ..._policies.map(
                  (p) => Card(
                    child: ListTile(
                      title: Text(
                        (isKn ? p['titleKn'] : p['titleEn']) as String? ?? '',
                      ),
                      subtitle: Text((p['version'] as String?) ?? ''),
                    ),
                  ),
                ),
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
      setState(() => _error = e is ApiException ? e.message : e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isKn = ref.watch(localeProvider) == AppLocale.kn;
    return Scaffold(
      appBar: AppBar(
        title: Text(isKn ? 'ಆಹ್ವಾನ ಸ್ವೀಕರಿಸಿ' : 'Accept Invitation'),
      ),
      body: Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              isKn
                  ? 'ನೀವು ಗಹಾರಿಯೆಲ್ ನಿರ್ಮಾಣ ತಂಡದ ಆಹ್ವಾನವನ್ನು ಸ್ವೀಕರಿಸಲು ಸಿದ್ಧರಿದ್ದೀರಾ?'
                  : 'Accept invitation to join this Gahariel project workspace.',
            ),
            const SizedBox(height: 16),
            if (_error != null)
              Text(
                _error!,
                style: const TextStyle(color: ImperialNoirColors.criticalRed),
              ),
            const SizedBox(height: 12),
            ElevatedButton(
              onPressed: _busy ? null : _accept,
              child: Text(isKn ? 'ಆಹ್ವಾನ ಸ್ವೀಕರಿಸಿ' : 'Accept Invitation'),
            ),
          ],
        ),
      ),
    );
  }
}
