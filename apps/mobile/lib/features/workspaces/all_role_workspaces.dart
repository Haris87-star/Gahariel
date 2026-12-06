import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/i18n/app_strings.dart';
import '../../core/network/api_client.dart';
import '../../core/providers/app_providers.dart';
import '../../core/theme/imperial_noir_theme.dart';

class CustomerWorkspaceScreen extends ConsumerStatefulWidget {
  const CustomerWorkspaceScreen({super.key});

  @override
  ConsumerState<CustomerWorkspaceScreen> createState() =>
      _CustomerWorkspaceScreenState();
}

class _CustomerWorkspaceScreenState
    extends ConsumerState<CustomerWorkspaceScreen> {
  bool _loading = true;
  List<Map<String, dynamic>> _projects = const [];
  Map<String, dynamic>? _lifecycle;

  @override
  void initState() {
    super.initState();
    Future.microtask(_load);
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    final api = ref.read(apiClientProvider);
    try {
      final resp = await api.get('/api/v1/customer/overview');
      final projects = ((resp['projects'] as List<dynamic>?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .toList();
      Map<String, dynamic>? lc;
      if (projects.isNotEmpty) {
        final pid = projects.first['id'] as String;
        lc = await api.get('/api/v1/projects/$pid/lifecycle');
      }
      if (mounted) {
        setState(() {
          _projects = projects;
          _lifecycle = lc;
          _loading = false;
        });
      }
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _acknowledgeHandover(String projectId, int version) async {
    final isKn = ref.read(localeProvider) == AppLocale.kn;
    try {
      await ref
          .read(apiClientProvider)
          .post(
            '/api/v1/projects/$projectId/handover/acknowledge',
            body: {
              'expectedVersion': version,
              'confirmedByUser': true,
              'clientMutationId':
                  'mob_ack_${DateTime.now().millisecondsSinceEpoch}',
            },
          );
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              isKn ? 'ಹಸ್ತಾಂತರ ಒಪ್ಪಿಗೆ ದಾಖಲಾಗಿದೆ' : 'Handover acknowledged',
            ),
          ),
        );
      }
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
    final states = _lifecycle?['states'] as Map<String, dynamic>?;
    final lcProj = _lifecycle?['project'] as Map<String, dynamic>?;

    return Scaffold(
      appBar: AppBar(
        title: Text(isKn ? 'ಮನೆ ಮಾಲೀಕರ ವಿಭಾಗ' : 'Customer Portal'),
        actions: [
          IconButton(
            onPressed: () => context.go('/app'),
            icon: const Icon(Icons.swap_horiz),
          ),
        ],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView(
                padding: const EdgeInsets.all(16),
                children: [
                  if (_projects.isEmpty)
                    Text(
                      isKn
                          ? 'ಯಾವುದೇ ಸೈಟ್‌ಗಳಿಲ್ಲ.'
                          : 'No assigned customer sites.',
                    )
                  else
                    ..._projects.map(
                      (p) => Card(
                        child: ListTile(
                          title: Text(p['name'] as String? ?? ''),
                          subtitle: Text(
                            '${p['status'] ?? ''} · ${states?['customerHandover'] ?? ''}',
                          ),
                        ),
                      ),
                    ),
                  if (states != null &&
                      states['physicalConstruction'] == 'completed' &&
                      states['customerHandover'] != 'customer_acknowledged' &&
                      lcProj != null)
                    Padding(
                      padding: const EdgeInsets.only(top: 12),
                      child: ElevatedButton.icon(
                        onPressed: () => _acknowledgeHandover(
                          lcProj['id'] as String,
                          (lcProj['version'] as num?)?.toInt() ?? 1,
                        ),
                        icon: const Icon(Icons.verified),
                        label: Text(
                          isKn
                              ? 'ಹಸ್ತಾಂತರ ಒಪ್ಪಿಗೆ ಸಲ್ಲಿಸಿ'
                              : 'Acknowledge Handover',
                        ),
                      ),
                    ),
                ],
              ),
            ),
    );
  }
}

class GenericRoleWorkspaceScreen extends ConsumerStatefulWidget {
  const GenericRoleWorkspaceScreen({super.key, required this.roleCode});

  final String roleCode;

  @override
  ConsumerState<GenericRoleWorkspaceScreen> createState() =>
      _GenericRoleWorkspaceScreenState();
}

class _GenericRoleWorkspaceScreenState
    extends ConsumerState<GenericRoleWorkspaceScreen> {
  bool _loading = true;
  String? _error;
  Map<String, dynamic> _data = const {};

  @override
  void initState() {
    super.initState();
    Future.microtask(_load);
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    final api = ref.read(apiClientProvider);
    final endpoint = switch (widget.roleCode) {
      'worker_subcontractor' => '/api/v1/worker/overview',
      'supervisor_engineer' => '/api/v1/projects',
      'contractor_manager' => '/api/v1/projects',
      'supplier' => '/api/v1/suppliers',
      'accountant' => '/api/v1/accounts/saturday-summary',
      'platform_admin' => '/api/v1/admin/overview',
      _ => '/api/v1/auth/me',
    };
    try {
      final resp = await api.get(endpoint);
      if (mounted) {
        setState(() {
          _data = resp;
          _loading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = e is ApiException ? e.message : e.toString();
          _loading = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final locale = ref.watch(localeProvider);
    final isKn = locale == AppLocale.kn;
    final cs = Theme.of(context).colorScheme;
    return Scaffold(
      appBar: AppBar(
        title: Text(
          '${isKn ? 'ಗಹಾರಿಯೆಲ್' : 'Gahariel'} · ${humanizeStatus(widget.roleCode, locale)}',
        ),
        actions: [
          IconButton(
            onPressed: () => context.go('/app'),
            icon: const Icon(Icons.apps_outlined),
          ),
        ],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
          ? Center(
              child: Padding(
                padding: const EdgeInsets.all(20),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      _error!,
                      textAlign: TextAlign.center,
                      style: const TextStyle(
                        color: ImperialNoirColors.criticalRed,
                      ),
                    ),
                    const SizedBox(height: 12),
                    ElevatedButton(
                      onPressed: _load,
                      child: Text(isKn ? 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ' : 'Retry'),
                    ),
                  ],
                ),
              ),
            )
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView(
                padding: const EdgeInsets.all(16),
                children: _data.entries
                    .map(
                      (e) => Padding(
                        padding: const EdgeInsets.only(bottom: 10),
                        child: Card(
                          child: ListTile(
                            title: Text(
                              humanizeStatus(e.key, locale),
                              style: TextStyle(
                                color: cs.primary,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                            subtitle: Text(e.value.toString()),
                          ),
                        ),
                      ),
                    )
                    .toList(),
              ),
            ),
    );
  }
}
