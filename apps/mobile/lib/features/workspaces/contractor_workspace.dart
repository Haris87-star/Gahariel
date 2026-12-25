import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/i18n/app_strings.dart';
import '../../core/network/api_client.dart';
import '../../core/providers/app_providers.dart';
import '../../core/theme/imperial_noir_theme.dart';
import '../../core/ui/state_views.dart';
import '../contractor/attendance_sheet.dart';
import '../contractor/customers_leads_screen.dart';
import '../contractor/finance_screens.dart';
import '../contractor/labour_screen.dart';
import '../contractor/simple_mode_screen.dart';

class ContractorWorkspaceScreen extends ConsumerStatefulWidget {
  const ContractorWorkspaceScreen({super.key});

  @override
  ConsumerState<ContractorWorkspaceScreen> createState() =>
      _ContractorWorkspaceScreenState();
}

class _ContractorWorkspaceScreenState
    extends ConsumerState<ContractorWorkspaceScreen> {
  int _tabIndex = 0;
  bool _loading = true;
  bool _hasLoadedOnce = false;
  String? _error;
  List<Map<String, dynamic>> _projects = const [];
  List<Map<String, dynamic>> _workers = const [];
  int _pendingOutboxCount = 0;

  @override
  void initState() {
    super.initState();
    Future.microtask(_loadData);
  }

  Future<void> _loadData() async {
    final auth = ref.read(authControllerProvider);
    final user = auth.user;
    final active = auth.activeMembership;
    if (user == null || active == null) {
      if (mounted) context.go('/login');
      return;
    }

    if (!_hasLoadedOnce) {
      setState(() {
        _loading = true;
        _error = null;
      });
    }

    final api = ref.read(apiClientProvider);
    final db = ref.read(localDbProvider);

    try {
      final projResp = await api.get('/api/v1/projects');
      final workResp = await api.get('/api/v1/workers');
      final projects = ((projResp['projects'] as List<dynamic>?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .toList();
      final workers = ((workResp['workers'] as List<dynamic>?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .toList();

      await db.putCache(
        tenantId: active.tenantId,
        userId: user.id,
        key: 'projects_list',
        value: {'projects': projects},
      );
      await db.putCache(
        tenantId: active.tenantId,
        userId: user.id,
        key: 'workers_list',
        value: {'workers': workers},
      );

      final outbox = await db.listOutbox(
        tenantId: active.tenantId,
        userId: user.id,
      );
      if (mounted) {
        setState(() {
          _projects = projects;
          _workers = workers;
          _pendingOutboxCount = outbox.length;
          _loading = false;
          _hasLoadedOnce = true;
        });
      }
    } catch (e) {
      // Offline fallback: load previously synchronized SQLite cache
      final cachedProj = await db.getCache(
        tenantId: active.tenantId,
        userId: user.id,
        key: 'projects_list',
      );
      final cachedWork = await db.getCache(
        tenantId: active.tenantId,
        userId: user.id,
        key: 'workers_list',
      );
      final outbox = await db.listOutbox(
        tenantId: active.tenantId,
        userId: user.id,
      );
      if (mounted) {
        setState(() {
          _projects = ((cachedProj?['projects'] as List<dynamic>?) ?? const [])
              .whereType<Map<String, dynamic>>()
              .toList();
          _workers = ((cachedWork?['workers'] as List<dynamic>?) ?? const [])
              .whereType<Map<String, dynamic>>()
              .toList();
          _pendingOutboxCount = outbox.length;
          _error = cachedProj == null ? e.toString() : null;
          _loading = false;
          _hasLoadedOnce = true;
        });
      }
    }
  }

  Future<void> _showOutboxManager() async {
    final auth = ref.read(authControllerProvider);
    final user = auth.user;
    final active = auth.activeMembership;
    if (user == null || active == null) return;
    final db = ref.read(localDbProvider);
    final items = await db.listOutbox(
      tenantId: active.tenantId,
      userId: user.id,
    );
    if (!mounted) return;
    final isKn = ref.read(localeProvider) == AppLocale.kn;
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheetState) => SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        isKn
                            ? 'ಬಾಕಿ ಸಿಂಕ್ ಸರದಿ (${items.length})'
                            : 'Offline Sync Queue (${items.length})',
                        style: const TextStyle(
                          fontWeight: FontWeight.w700,
                          fontSize: 16,
                        ),
                      ),
                    ),
                    ElevatedButton.icon(
                      onPressed: () async {
                        Navigator.pop(ctx);
                        await _syncNow();
                      },
                      icon: const Icon(Icons.sync, size: 18),
                      label: Text(isKn ? 'ಈಗ ಸಿಂಕ್ ಮಾಡಿ' : 'Sync Now'),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                if (items.isEmpty)
                  Text(isKn ? 'ಯಾವುದೇ ಬಾಕಿ ಐಟಂಗಳಿಲ್ಲ.' : 'No pending items.')
                else
                  ConstrainedBox(
                    constraints: const BoxConstraints(maxHeight: 320),
                    child: ListView.separated(
                      shrinkWrap: true,
                      itemCount: items.length,
                      separatorBuilder: (_, _) => const Divider(height: 1),
                      itemBuilder: (_, idx) {
                        final item = items[idx];
                        return ListTile(
                          dense: true,
                          contentPadding: EdgeInsets.zero,
                          title: Text(
                            '${item.operationType} · ${item.status}',
                            style: const TextStyle(fontWeight: FontWeight.w600),
                          ),
                          subtitle: item.lastError != null
                              ? Text(
                                  item.lastError!,
                                  style: const TextStyle(
                                    color: ImperialNoirColors.criticalRed,
                                    fontSize: 12,
                                  ),
                                )
                              : Text(
                                  'Retries: ${item.retryCount}',
                                  style: const TextStyle(fontSize: 12),
                                ),
                          trailing: IconButton(
                            tooltip: isKn ? 'ತೆಗೆದುಹಾಕಿ' : 'Discard',
                            icon: const Icon(
                              Icons.delete_outline,
                              color: ImperialNoirColors.criticalRed,
                            ),
                            onPressed: () async {
                              final confirm = await showDialog<bool>(
                                context: ctx,
                                builder: (dlgCtx) => AlertDialog(
                                  title: Text(
                                    isKn
                                        ? 'ಸಿಂಕ್ ಆಗದ ದಾಖಲೆಯನ್ನು ಅಳಿಸುವುದೇ?'
                                        : 'Discard Pending Transaction?',
                                  ),
                                  content: Text(
                                    isKn
                                        ? '${item.operationType} ಇನ್ನೂ ಸರ್ವರ್‌ಗೆ ಸಿಂಕ್ ಆಗಿಲ್ಲ. ಇದನ್ನು ಅಳಿಸುವುದನ್ನು ದೃಢೀಕರಿಸಿ.'
                                        : '${item.operationType} has not synced to the server. Confirm discard only if you already verified or no longer want this entry.',
                                  ),
                                  actions: [
                                    TextButton(
                                      onPressed: () =>
                                          Navigator.pop(dlgCtx, false),
                                      child: Text(isKn ? 'ರದ್ದು' : 'Cancel'),
                                    ),
                                    ElevatedButton(
                                      onPressed: () =>
                                          Navigator.pop(dlgCtx, true),
                                      child: Text(
                                        isKn
                                            ? 'ದೃಢೀಕರಿಸಿ ಅಳಿಸಿ'
                                            : 'Confirm Discard',
                                      ),
                                    ),
                                  ],
                                ),
                              );
                              if (confirm != true) return;
                              await db.deleteOutboxItem(item.id);
                              setSheetState(() => items.removeAt(idx));
                              await _loadData();
                            },
                          ),
                        );
                      },
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Future<void> _syncNow() async {
    final auth = ref.read(authControllerProvider);
    final user = auth.user;
    final active = auth.activeMembership;
    if (user == null || active == null) return;
    final res = await ref
        .read(syncServiceProvider)
        .syncPending(tenantId: active.tenantId, userId: user.id);
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text('Synced: ${res.syncedCount}, Failed: ${res.failedCount}'),
      ),
    );
    await _loadData();
  }

  @override
  Widget build(BuildContext context) {
    final locale = ref.watch(localeProvider);
    final themeMode = ref.watch(themeModeProvider);
    final isOnline = ref.watch(isOnlineProvider).valueOrNull ?? true;
    final isKn = locale == AppLocale.kn;
    final cs = Theme.of(context).colorScheme;

    return Scaffold(
      appBar: AppBar(
        title: Text(isKn ? 'ಗಹಾರಿಯೆಲ್ · ಗುತ್ತಿಗೆದಾರ' : 'Gahariel · Contractor'),
        actions: [
          if (_pendingOutboxCount > 0)
            TextButton.icon(
              onPressed: _showOutboxManager,
              icon: Icon(Icons.sync, color: cs.primary),
              label: Text(
                '$_pendingOutboxCount',
                style: TextStyle(color: cs.primary),
              ),
            ),
          Icon(
            isOnline ? Icons.cloud_done_outlined : Icons.cloud_off_outlined,
            size: 20,
            color: isOnline
                ? ImperialNoirColors.verifiedGreen
                : ImperialNoirColors.attentionAmber,
          ),
          IconButton(
            tooltip: isKn ? 'ಥೀಮ್ ಬದಲಿಸಿ' : 'Switch Theme',
            onPressed: () => ref.read(themeModeProvider.notifier).state =
                themeMode == ThemeMode.dark ? ThemeMode.light : ThemeMode.dark,
            icon: Icon(
              themeMode == ThemeMode.dark
                  ? Icons.light_mode_outlined
                  : Icons.dark_mode_outlined,
            ),
          ),
          TextButton(
            onPressed: () => ref.read(localeProvider.notifier).state = isKn
                ? AppLocale.en
                : AppLocale.kn,
            child: Text(
              isKn ? 'EN' : 'ಕನ್ನಡ',
              style: TextStyle(color: cs.primary, fontWeight: FontWeight.w700),
            ),
          ),
          IconButton(
            tooltip: isKn ? 'ಹಬ್' : 'Workspace Hub',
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
                SizedBox(height: 12),
                GaharielSkeletonCard(lines: 2),
              ],
            )
          : _error != null
          ? GaharielErrorState(
              message: _error!,
              retryLabel: isKn ? 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ' : 'Retry',
              onRetry: _loadData,
            )
          : IndexedStack(
              index: _tabIndex,
              children: [
                _OperationsTab(
                  projects: _projects,
                  workersCount: _workers.length,
                  pendingOutboxCount: _pendingOutboxCount,
                  locale: locale,
                  onRefresh: _loadData,
                ),
                CustomersLeadsScreen(onProjectCreated: _loadData),
                _WorkersTab(
                  projects: _projects,
                  workers: _workers,
                  locale: locale,
                  onRefresh: _loadData,
                ),
                FinanceOverviewScreen(projects: _projects),
                SimpleModeScreen(
                  projects: _projects,
                  workers: _workers,
                  onMutated: _loadData,
                ),
              ],
            ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tabIndex,
        onDestinationSelected: (idx) => setState(() => _tabIndex = idx),
        destinations: [
          NavigationDestination(
            icon: const Icon(Icons.domain),
            label: isKn ? 'ಸೈಟ್‌ಗಳು' : 'Sites',
          ),
          NavigationDestination(
            icon: const Icon(Icons.people_outline),
            label: isKn ? 'ಗ್ರಾಹಕರು' : 'Clients',
          ),
          NavigationDestination(
            icon: const Icon(Icons.engineering),
            label: isKn ? 'ಕಾರ್ಮಿಕರು' : 'Labour',
          ),
          NavigationDestination(
            icon: const Icon(Icons.currency_rupee),
            label: isKn ? 'ಹಣ-ಲಾಭ' : 'Money',
          ),
          NavigationDestination(
            icon: const Icon(Icons.mic),
            label: isKn ? 'ಸುಲಭ ಮೋಡ್' : 'Simple',
          ),
        ],
      ),
    );
  }
}

class _OperationsTab extends ConsumerWidget {
  const _OperationsTab({
    required this.projects,
    required this.workersCount,
    required this.pendingOutboxCount,
    required this.locale,
    required this.onRefresh,
  });

  final List<Map<String, dynamic>> projects;
  final int workersCount;
  final int pendingOutboxCount;
  final AppLocale locale;
  final Future<void> Function() onRefresh;

  Future<void> _showNewSiteDialog(BuildContext context, WidgetRef ref) async {
    final codeCtrl = TextEditingController();
    final nameCtrl = TextEditingController();
    final addrCtrl = TextEditingController();
    final cityCtrl = TextEditingController(text: 'Bengaluru');
    final isKn = locale == AppLocale.kn;

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(isKn ? 'ಹೊಸ ನಿರ್ಮಾಣ ಸೈಟ್' : 'New Construction Site'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: codeCtrl,
              textCapitalization: TextCapitalization.characters,
              decoration: InputDecoration(
                labelText: isKn
                    ? 'ಸೈಟ್ ಕೋಡ್ (ಉದಾ. BLR-01)'
                    : 'Site Code (e.g. BLR-01)',
              ),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: nameCtrl,
              decoration: InputDecoration(
                labelText: isKn ? 'ಸೈಟ್ ಹೆಸರು' : 'Site / Project Name',
              ),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: addrCtrl,
              decoration: InputDecoration(
                labelText: isKn ? 'ಸೈಟ್ ವಿಳಾಸ' : 'Site Address',
              ),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: cityCtrl,
              decoration: InputDecoration(labelText: isKn ? 'ನಗರ' : 'City'),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: Text(isKn ? 'ರದ್ದು' : 'Cancel'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: Text(isKn ? 'ರಚಿಸಿ' : 'Create Site'),
          ),
        ],
      ),
    );
    if (ok != true) return;
    if (codeCtrl.text.trim().isEmpty || nameCtrl.text.trim().isEmpty) return;

    final city = cityCtrl.text.trim().isEmpty
        ? 'Bengaluru'
        : cityCtrl.text.trim();
    final siteAddress = addrCtrl.text.trim().length >= 3
        ? addrCtrl.text.trim()
        : '${nameCtrl.text.trim()}, $city';

    try {
      await ref
          .read(apiClientProvider)
          .post(
            '/api/v1/projects',
            body: {
              'code': codeCtrl.text.trim(),
              'name': nameCtrl.text.trim(),
              'siteAddress': siteAddress,
              'city': city,
            },
          );
      await onRefresh();
    } catch (e) {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e is ApiException ? e.message : e.toString())),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final isKn = locale == AppLocale.kn;
    final cs = Theme.of(context).colorScheme;
    final activeCount = projects.where((p) {
      final st = (p['status'] as String? ?? 'active').toLowerCase();
      return st == 'active' || st == 'in_progress' || st == 'planning';
    }).length;

    return RefreshIndicator(
      onRefresh: onRefresh,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
        children: [
          Row(
            children: [
              Expanded(
                child: _KpiTile(
                  label: isKn ? 'ಸಕ್ರಿಯ ಸೈಟ್‌ಗಳು' : 'Active Sites',
                  value: '$activeCount / ${projects.length}',
                  icon: Icons.domain_outlined,
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: _KpiTile(
                  label: isKn ? 'ಕಾರ್ಮಿಕರು' : 'Workforce',
                  value: '$workersCount',
                  icon: Icons.engineering_outlined,
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: _KpiTile(
                  label: isKn ? 'ಸಿಂಕ್ ಸ್ಥಿತಿ' : 'Sync',
                  value: pendingOutboxCount == 0
                      ? (isKn ? 'ಪೂರ್ಣ' : 'Synced')
                      : '$pendingOutboxCount',
                  icon: pendingOutboxCount == 0
                      ? Icons.check_circle_outline
                      : Icons.sync,
                  accent: pendingOutboxCount == 0
                      ? ImperialNoirColors.verifiedGreen
                      : ImperialNoirColors.attentionAmber,
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(
                child: Text(
                  isKn ? 'ನಿರ್ಮಾಣ ಸೈಟ್‌ಗಳು' : 'Construction Sites',
                  style: Theme.of(context).textTheme.titleMedium
                      ?.copyWith(fontWeight: FontWeight.w700),
                ),
              ),
              ElevatedButton.icon(
                onPressed: () => _showNewSiteDialog(context, ref),
                icon: const Icon(Icons.add_business_outlined, size: 18),
                label: Text(isKn ? 'ಹೊಸ ಸೈಟ್' : 'New Site'),
              ),
            ],
          ),
          const SizedBox(height: 12),
          if (projects.isEmpty)
            GaharielEmptyState(
              icon: Icons.domain_add_outlined,
              title: isKn
                  ? 'ಇನ್ನೂ ಯಾವುದೇ ಸೈಟ್‌ಗಳಿಲ್ಲ'
                  : 'No construction sites yet',
              subtitle: isKn
                  ? 'ಪ್ರಗತಿ ಮತ್ತು ಹಣಕಾಸು ದಾಖಲಿಸಲು ಮೊದಲ ಸೈಟ್ ಸೇರಿಸಿ.'
                  : 'Add your first site to begin tracking progress and finances.',
              actionLabel: isKn ? 'ಹೊಸ ಸೈಟ್' : 'New Site',
              onAction: () => _showNewSiteDialog(context, ref),
            )
          else ...[
            Builder(
              builder: (context) {
                bool isCompleted(Map<String, dynamic> p) {
                  final s = p['status'] as String? ?? 'active';
                  return s == 'completed' ||
                      s == 'settled' ||
                      s == 'customer_acknowledged';
                }

                final activeSites = projects
                    .where((p) => !isCompleted(p))
                    .toList();
                final completedSites = projects.where(isCompleted).toList();

                Widget buildSiteCard(Map<String, dynamic> p, bool isDone) {
                  final name = p['name'] as String? ?? 'Site';
                  final code = p['code'] as String? ?? '';
                  final city = p['city'] as String? ?? '';
                  final statusRaw = p['status'] as String? ?? 'active';
                  final statusText = humanizeStatus(statusRaw, locale);
                  final statusColor = isDone
                      ? ImperialNoirColors.verifiedGreen
                      : cs.primary;
                  final accentStripe = isDone
                      ? ImperialNoirColors.verifiedGreen
                      : ImperialNoirColors.champagneGold;

                  return Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: Card(
                      clipBehavior: Clip.antiAlias,
                      child: InkWell(
                        onTap: () =>
                            context.push('/app/contractor/projects/${p['id']}'),
                        child: Container(
                          decoration: BoxDecoration(
                            border: Border(
                              left: BorderSide(color: accentStripe, width: 3.5),
                            ),
                          ),
                          padding: const EdgeInsets.symmetric(
                            horizontal: 14,
                            vertical: 14,
                          ),
                          child: Row(
                            children: [
                              Container(
                                width: 44,
                                height: 44,
                                decoration: BoxDecoration(
                                  color: accentStripe.withValues(alpha: 0.14),
                                  borderRadius: BorderRadius.circular(10),
                                  border: Border.all(
                                    color: accentStripe.withValues(alpha: 0.3),
                                  ),
                                ),
                                alignment: Alignment.center,
                                child: Text(
                                  code.isNotEmpty
                                      ? code.substring(
                                          0,
                                          code.length > 3 ? 3 : code.length,
                                        )
                                      : 'GH',
                                  style: TextStyle(
                                    color: statusColor,
                                    fontWeight: FontWeight.w800,
                                    fontSize: 12,
                                    letterSpacing: 0.4,
                                  ),
                                ),
                              ),
                              const SizedBox(width: 12),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      name,
                                      style: const TextStyle(
                                        fontWeight: FontWeight.w700,
                                        fontSize: 15,
                                      ),
                                    ),
                                    const SizedBox(height: 3),
                                    Text(
                                      [
                                        if (code.isNotEmpty) code,
                                        if (city.isNotEmpty) city,
                                      ].join(' · '),
                                      style: TextStyle(
                                        fontSize: 12,
                                        color: cs.onSurface.withValues(
                                          alpha: 0.65,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                              const SizedBox(width: 8),
                              Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 9,
                                  vertical: 4,
                                ),
                                decoration: BoxDecoration(
                                  color: statusColor.withValues(alpha: 0.14),
                                  borderRadius: BorderRadius.circular(6),
                                  border: Border.all(
                                    color: statusColor.withValues(alpha: 0.3),
                                  ),
                                ),
                                child: Text(
                                  statusText,
                                  style: TextStyle(
                                    color: statusColor,
                                    fontSize: 11,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ),
                              const SizedBox(width: 4),
                              Icon(
                                Icons.chevron_right_rounded,
                                color: cs.onSurface.withValues(alpha: 0.55),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                  );
                }

                Widget sectionLabel(String text) => Padding(
                  padding: const EdgeInsets.only(top: 6, bottom: 8),
                  child: Text(
                    text,
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w800,
                      letterSpacing: 1.1,
                      color: cs.onSurface.withValues(alpha: 0.58),
                    ),
                  ),
                );

                return Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (activeSites.isNotEmpty) ...[
                      sectionLabel(
                        isKn
                            ? 'ಸಕ್ರಿಯ ಸೈಟ್‌ಗಳು · ${activeSites.length}'
                            : 'ACTIVE ${activeSites.length == 1 ? 'SITE' : 'SITES'} · ${activeSites.length}',
                      ),
                      ...activeSites.map((p) => buildSiteCard(p, false)),
                    ],
                    if (completedSites.isNotEmpty) ...[
                      sectionLabel(
                        isKn
                            ? 'ಪೂರ್ಣಗೊಂಡ ಸೈಟ್‌ಗಳು · ${completedSites.length}'
                            : 'COMPLETED & HANDED OVER · ${completedSites.length}',
                      ),
                      ...completedSites.map((p) => buildSiteCard(p, true)),
                    ],
                  ],
                );
              },
            ),
          ],
        ],
      ),
    );
  }
}

class _KpiTile extends StatelessWidget {
  const _KpiTile({
    required this.label,
    required this.value,
    required this.icon,
    this.accent,
  });

  final String label;
  final String value;
  final IconData icon;
  final Color? accent;

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final color = accent ?? cs.primary;
    return Card(
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(icon, size: 18, color: color),
            const SizedBox(height: 6),
            Text(
              value,
              style: TextStyle(
                fontWeight: FontWeight.w800,
                fontSize: 16,
                color: cs.onSurface,
              ),
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
            ),
            const SizedBox(height: 2),
            Text(
              label,
              style: TextStyle(
                fontSize: 11,
                color: cs.onSurface.withValues(alpha: 0.65),
              ),
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
            ),
          ],
        ),
      ),
    );
  }
}

class _WorkersTab extends StatefulWidget {
  const _WorkersTab({
    required this.projects,
    required this.workers,
    required this.locale,
    required this.onRefresh,
  });

  final List<Map<String, dynamic>> projects;
  final List<Map<String, dynamic>> workers;
  final AppLocale locale;
  final Future<void> Function() onRefresh;

  @override
  State<_WorkersTab> createState() => _WorkersTabState();
}

class _WorkersTabState extends State<_WorkersTab> {
  String _query = '';

  String _tradeLabel(String code, {String? customEn, String? customKn}) {
    if (code == 'custom') {
      final custom = widget.locale == AppLocale.kn
          ? (customKn ?? customEn)
          : (customEn ?? customKn);
      if (custom != null && custom.trim().isNotEmpty) return custom.trim();
    }
    final match = kConstructionTrades.where((t) => t.code == code);
    if (match.isNotEmpty) return match.first.label(widget.locale);
    return humanizeStatus(code, widget.locale);
  }

  @override
  Widget build(BuildContext context) {
    final isKn = widget.locale == AppLocale.kn;
    final cs = Theme.of(context).colorScheme;
    final filtered = widget.workers.where((w) {
      if (_query.trim().isEmpty) return true;
      final q = _query.trim().toLowerCase();
      final name = (w['displayName'] as String? ?? '').toLowerCase();
      final trade = _tradeLabel(
        w['tradeType'] as String? ?? 'other',
        customEn: w['customTradeLabel'] as String?,
        customKn: w['customTradeLabelKn'] as String?,
      ).toLowerCase();
      return name.contains(q) || trade.contains(q);
    }).toList();

    return RefreshIndicator(
      onRefresh: widget.onRefresh,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
        children: [
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      isKn
                          ? 'ಕಾರ್ಮಿಕರ ತಂಡ (${widget.workers.length})'
                          : 'Workforce (${widget.workers.length})',
                      style: Theme.of(context).textTheme.titleMedium
                          ?.copyWith(fontWeight: FontWeight.w700),
                    ),
                    Text(
                      isKn
                          ? '27 ವೃತ್ತಿಗಳು · ಬಹು-ಕೌಶಲ್ಯ ಬೆಂಬಲ'
                          : '27 Construction Trades · Multi-Skill Support',
                      style: TextStyle(
                        fontSize: 12,
                        color: cs.onSurface.withValues(alpha: 0.65),
                      ),
                    ),
                  ],
                ),
              ),
              ElevatedButton.icon(
                onPressed: () => showModalBottomSheet<void>(
                  context: context,
                  isScrollControlled: true,
                  builder: (_) => AddWorkerSheet(onCreated: widget.onRefresh),
                ),
                icon: const Icon(Icons.person_add_outlined, size: 18),
                label: Text(isKn ? 'ಸೇರಿಸಿ' : 'Add Worker'),
              ),
            ],
          ),
          const SizedBox(height: 10),
          SizedBox(
            width: double.infinity,
            child: OutlinedButton.icon(
              onPressed: () => showModalBottomSheet<void>(
                context: context,
                isScrollControlled: true,
                builder: (_) => AttendanceSheet(
                  projects: widget.projects,
                  workers: widget.workers,
                  onSaved: widget.onRefresh,
                ),
              ),
              icon: const Icon(Icons.how_to_reg_outlined, size: 18),
              label: Text(
                isKn
                    ? 'ಹಾಜರಾತಿ ಮತ್ತು ಕೂಲಿ ದಾಖಲಿಸಿ'
                    : 'Mark Attendance & Daily Wages',
              ),
            ),
          ),
          const SizedBox(height: 12),
          TextField(
            onChanged: (v) => setState(() => _query = v),
            decoration: InputDecoration(
              prefixIcon: const Icon(Icons.search),
              hintText: isKn
                  ? 'ಹೆಸರು ಅಥವಾ ವೃತ್ತಿ ಹುಡುಕಿ...'
                  : 'Search worker name or trade...',
            ),
          ),
          const SizedBox(height: 12),
          if (filtered.isEmpty)
            GaharielEmptyState(
              icon: Icons.engineering_outlined,
              title: isKn
                  ? 'ಯಾವುದೇ ಕಾರ್ಮಿಕರು ಕಂಡುಬಂದಿಲ್ಲ'
                  : 'No matching workers found',
              subtitle: isKn
                  ? 'ಹೆಸರು ಅಥವಾ ವೃತ್ತಿ ಬದಲಿಸಿ ಹುಡುಕಿ ಅಥವಾ ಹೊಸ ಕಾರ್ಮಿಕರನ್ನು ಸೇರಿಸಿ.'
                  : 'Try another name or trade, or add a new worker.',
            )
          else
            ...filtered.map((w) {
              final name = w['displayName'] as String? ?? 'Worker';
              final trade = w['tradeType'] as String? ?? 'other';
              final label = _tradeLabel(
                trade,
                customEn: w['customTradeLabel'] as String?,
                customKn: w['customTradeLabelKn'] as String?,
              );
              final secondary =
                  ((w['secondaryTrades'] as List<dynamic>?) ?? const [])
                      .map((e) => _tradeLabel(e.toString()))
                      .toList();
              final ratePaise = (w['dailyRatePaise'] as num?)?.toInt();
              final initials = name
                  .trim()
                  .split(RegExp(r'\s+'))
                  .take(2)
                  .map((s) => s.isNotEmpty ? s[0].toUpperCase() : '')
                  .join();

              return Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: Card(
                  child: Padding(
                    padding: const EdgeInsets.all(14),
                    child: Row(
                      children: [
                        CircleAvatar(
                          radius: 21,
                          backgroundColor: cs.primary.withValues(alpha: 0.16),
                          child: Text(
                            initials.isEmpty ? 'W' : initials,
                            style: TextStyle(
                              color: cs.primary,
                              fontWeight: FontWeight.w800,
                              fontSize: 13,
                            ),
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                name,
                                style: const TextStyle(
                                  fontWeight: FontWeight.w700,
                                  fontSize: 15,
                                ),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                label,
                                style: TextStyle(
                                  fontSize: 13,
                                  color: cs.onSurface.withValues(alpha: 0.72),
                                ),
                              ),
                              if (secondary.isNotEmpty) ...[
                                const SizedBox(height: 4),
                                Text(
                                  '+ ${secondary.join(', ')}',
                                  style: TextStyle(
                                    fontSize: 11,
                                    color: cs.primary,
                                  ),
                                ),
                              ],
                            ],
                          ),
                        ),
                        Column(
                          crossAxisAlignment: CrossAxisAlignment.end,
                          children: [
                            Text(
                              formatOptionalInrFromPaise(ratePaise),
                              style: TextStyle(
                                color: cs.primary,
                                fontWeight: FontWeight.w800,
                                fontSize: 15,
                              ),
                            ),
                            Text(
                              isKn ? '/ ದಿನ' : '/ day',
                              style: TextStyle(
                                fontSize: 11,
                                color: cs.onSurface.withValues(alpha: 0.6),
                              ),
                            ),
                            IconButton(
                              tooltip: isKn ? 'ಹಾಜರಾತಿ' : 'Attendance',
                              padding: EdgeInsets.zero,
                              constraints: const BoxConstraints(),
                              icon: Icon(
                                Icons.how_to_reg_outlined,
                                size: 18,
                                color: cs.primary,
                              ),
                              onPressed: () => showModalBottomSheet<void>(
                                context: context,
                                isScrollControlled: true,
                                builder: (_) => AttendanceSheet(
                                  projects: widget.projects,
                                  workers: widget.workers,
                                  initialWorkerId: w['id'] as String?,
                                  onSaved: widget.onRefresh,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ),
              );
            }),
        ],
      ),
    );
  }
}
