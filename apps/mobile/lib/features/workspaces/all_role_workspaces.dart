import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/i18n/app_strings.dart';
import '../../core/network/api_client.dart';
import '../../core/providers/app_providers.dart';
import '../../core/theme/imperial_noir_theme.dart';
import '../../core/ui/state_views.dart';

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
              child: ListView(
                padding: const EdgeInsets.all(16),
                children: [
                  if (_projects.isEmpty)
                    GaharielEmptyState(
                      icon: Icons.home_work_outlined,
                      title: isKn
                          ? 'ಯಾವುದೇ ಸೈಟ್‌ಗಳಿಲ್ಲ'
                          : 'No assigned customer sites',
                    )
                  else
                    ..._projects.map(
                      (p) => Card(
                        child: ListTile(
                          title: Text(p['name'] as String? ?? ''),
                          subtitle: Text(
                            '${humanizeStatus((p['status'] as String?) ?? '', isKn ? AppLocale.kn : AppLocale.en)} · ${humanizeStatus((states?['customerHandover'] as String?) ?? '', isKn ? AppLocale.kn : AppLocale.en)}',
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

  List<Widget> _buildRoleCards(
    BuildContext context,
    AppLocale locale,
    ColorScheme cs,
  ) {
    final isKn = locale == AppLocale.kn;
    final cards = <Widget>[];

    if (widget.roleCode == 'supervisor_engineer' ||
        widget.roleCode == 'contractor_manager') {
      final projects = ((_data['projects'] as List<dynamic>?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .toList();
      cards.add(
        Card(
          child: ListTile(
            leading: Icon(Icons.engineering, color: cs.primary),
            title: Text(
              isKn
                  ? 'ಪೂರ್ಣ ಸೈಟ್ ಮತ್ತು ಕಾರ್ಮಿಕ ಕಾರ್ಯಸ್ಥಳ ತೆರೆಯಿರಿ'
                  : 'Open Full Operations Workspace',
              style: const TextStyle(fontWeight: FontWeight.w700),
            ),
            subtitle: Text(
              '${projects.length} ${isKn ? 'ಸೈಟ್‌ಗಳು ಲಭ್ಯವಿವೆ' : 'assigned sites available'}',
            ),
            trailing: const Icon(Icons.arrow_forward_ios, size: 16),
            onTap: () => context.go('/app/contractor'),
          ),
        ),
      );
      for (final p in projects) {
        cards.add(
          Card(
            child: ListTile(
              title: Text(p['name'] as String? ?? 'Site'),
              subtitle: Text(
                '${p['code'] ?? ''} · ${humanizeStatus(p['status'] as String? ?? 'active', locale)}',
              ),
              trailing: const Icon(Icons.chevron_right),
              onTap: () => context.go('/app/contractor/projects/${p['id']}'),
            ),
          ),
        );
      }
      return cards;
    }

    if (widget.roleCode == 'accountant') {
      final stmt = _data['statement'] as Map<String, dynamic>?;
      cards.add(
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  isKn
                      ? 'ಲೆಕ್ಕಪರಿಶೋಧಕ ವಾರದ ಸಾರಾಂಶ'
                      : 'Accountant Weekly Summary',
                  style: TextStyle(
                    color: cs.primary,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: 8),
                Text(
                  '${isKn ? 'ಗ್ರಾಹಕ ಹಣ:' : 'Customer Receipts:'} ${formatOptionalInrFromPaise((stmt?['customerInflowPaise'] as num?)?.toInt())}',
                ),
                Text(
                  '${isKn ? 'ನಗದು ವೆಚ್ಚ:' : 'Total Outflow:'} ${formatOptionalInrFromPaise((stmt?['totalConstructionCashOutflowPaise'] as num?)?.toInt())}',
                ),
                Text(
                  '${isKn ? 'ನಿವ್ವಳ ನಗದು ಹರಿವು:' : 'Net Cashflow:'} ${formatOptionalInrFromPaise((stmt?['netConstructionCashflowPaise'] as num?)?.toInt())}',
                ),
              ],
            ),
          ),
        ),
      );
      cards.add(
        Padding(
          padding: const EdgeInsets.only(top: 8),
          child: ElevatedButton.icon(
            onPressed: () => context.go('/app/contractor'),
            icon: const Icon(Icons.account_balance_wallet_outlined),
            label: Text(
              isKn ? 'ಲೆಡ್ಜರ್ ಮತ್ತು ರಫ್ತು ತೆರೆಯಿರಿ' : 'Open Ledgers & Exports',
            ),
          ),
        ),
      );
      return cards;
    }

    if (widget.roleCode == 'worker_subcontractor') {
      final wages = _data['wageSummary'] as Map<String, dynamic>?;
      cards.add(
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  isKn ? 'ಕಾರ್ಮಿಕರ ಕೂಲಿ ಸಾರಾಂಶ' : 'Worker Wage Summary',
                  style: TextStyle(
                    color: cs.primary,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: 8),
                Text(
                  '${isKn ? 'ಬಾಕಿ ಕೂಲಿ:' : 'Net Payable:'} ${formatOptionalInrFromPaise((wages?['netPayablePaise'] as num?)?.toInt())}',
                ),
              ],
            ),
          ),
        ),
      );
      return cards;
    }

    if (widget.roleCode == 'supplier') {
      final suppliers = ((_data['suppliers'] as List<dynamic>?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .toList();
      if (suppliers.isEmpty) {
        cards.add(
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Text(
                isKn
                    ? 'ಯಾವುದೇ ಸಪ್ಲೈಯರ್ ದಾಖಲೆಗಳಿಲ್ಲ.'
                    : 'No supplier records linked yet.',
              ),
            ),
          ),
        );
      } else {
        for (final s in suppliers) {
          cards.add(
            Card(
              child: ListTile(
                title: Text(s['displayName'] as String? ?? 'Supplier'),
                subtitle: Text(
                  '${isKn ? 'ಬಾಕಿ:' : 'Outstanding:'} ${formatOptionalInrFromPaise((s['outstandingBalancePaise'] as num?)?.toInt())}',
                ),
              ),
            ),
          );
        }
      }
      return cards;
    }

    for (final e in _data.entries) {
      if (e.value is Map || e.value is List) {
        final count = e.value is List
            ? (e.value as List).length
            : (e.value as Map).length;
        cards.add(
          Padding(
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
                trailing: Text('$count'),
              ),
            ),
          ),
        );
      } else {
        cards.add(
          Padding(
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
        );
      }
    }
    return cards;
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
          ? ListView(
              padding: const EdgeInsets.all(16),
              children: const [
                GaharielSkeletonCard(lines: 3),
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
              child: ListView(
                padding: const EdgeInsets.all(16),
                children: _buildRoleCards(context, locale, cs),
              ),
            ),
    );
  }
}
