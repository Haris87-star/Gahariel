import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/i18n/app_strings.dart';
import '../../core/network/api_client.dart';
import '../../core/providers/app_providers.dart';
import '../../core/theme/gahariel_theme.dart';
import '../../core/ui/reference_b_dossier.dart';
import '../../core/ui/site_camera_sheet.dart';
import '../../core/ui/state_views.dart';
import '../../core/ui/theme_mode_button.dart';
import '../../core/ui/trial_onboarding_card.dart';
import '../../core/voice/global_mic_assistant.dart';
import '../contractor/attendance_sheet.dart';
import '../contractor/customers_leads_screen.dart';
import '../contractor/finance_screens.dart';
import '../contractor/labour_screen.dart';
import '../contractor/simple_mode_screen.dart';
import 'role_shell.dart';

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
                            : 'Pending updates (${items.length})',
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
            size: 19,
            color: isOnline ? context.gTokens.success : context.gTokens.warning,
          ),
          const GaharielThemeModeButton(),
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
          : RoleShell(
              roleCode: 'contractor_owner',
              micLabel: isKn ? 'ಧ್ವನಿ' : 'Voice',
              onMicPressed: () => showGlobalVoiceAssistantSheet(
                context,
                projects: _projects,
                workers: _workers,
                onMutated: _loadData,
                onOpenExpenses: () => setState(() => _tabIndex = 3),
                onOpenTeam: () => context.push('/app/contractor/team'),
              ),
              child: IndexedStack(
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
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final surfaceBento = isDark
        ? const Color(0xFF17191D)
        : ImperialNoirColors.warmCard;
    final hairline = cs.onSurface.withValues(alpha: 0.09);

    bool isCompleted(Map<String, dynamic> p) {
      final s = (p['status'] as String? ?? 'active').toLowerCase();
      return s == 'completed' || s == 'settled' || s == 'customer_acknowledged';
    }

    final activeSites = projects.where((p) => !isCompleted(p)).toList();
    final completedSites = projects.where(isCompleted).toList();
    final activeCount = activeSites.length;
    final completedCount = completedSites.length;
    final totalCount = projects.length;
    final activeFraction = totalCount == 0 ? 0.0 : activeCount / totalCount;

    Widget buildLedgerRow(Map<String, dynamic> p, int idx, bool isDone) {
      final name = p['name'] as String? ?? 'Site';
      final code = p['code'] as String? ?? '';
      final city = p['city'] as String? ?? '';
      final statusRaw = p['status'] as String? ?? 'active';
      final statusText = humanizeStatus(statusRaw, locale);
      final statusColor = isDone
          ? ImperialNoirColors.verifiedGreen
          : context.gTokens.accent;
      final numLabel = (idx + 1).toString().padLeft(2, '0');

      return Column(
        children: [
          InkWell(
            onTap: () => context.push('/app/contractor/projects/${p['id']}'),
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 16, horizontal: 4),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.center,
                children: [
                  SizedBox(
                    width: 34,
                    child: Text(
                      numLabel,
                      style: TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w500,
                        letterSpacing: 0.8,
                        color: statusColor.withValues(alpha: 0.85),
                        fontFeatures: const [FontFeature.tabularFigures()],
                      ),
                    ),
                  ),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          name,
                          style: TextStyle(
                            fontWeight: FontWeight.w600,
                            fontSize: 16,
                            letterSpacing: -0.2,
                            color: cs.onSurface,
                          ),
                        ),
                        const SizedBox(height: 3),
                        Text(
                          [
                            if (code.isNotEmpty) code,
                            if (city.isNotEmpty) city,
                          ].join('  ·  '),
                          style: TextStyle(
                            fontSize: 12,
                            color: cs.onSurface.withValues(alpha: 0.58),
                            letterSpacing: 0.2,
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 6),
                  if (!isDone)
                    IconButton(
                      tooltip: isKn ? 'ಸೈಟ್ ಫೋಟೋ ತೆಗೆಯಿರಿ' : 'Snap Site Photo',
                      visualDensity: VisualDensity.compact,
                      onPressed: () async {
                        final res = await showSiteCameraSheet(
                          context,
                          projectId: p['id'].toString(),
                          projectName: name,
                        );
                        if (res != null) {
                          await onRefresh();
                        }
                      },
                      icon: Icon(
                        Icons.camera_alt_outlined,
                        size: 19,
                        color: context.gTokens.accent,
                      ),
                    ),
                  Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Container(
                        width: 6,
                        height: 6,
                        decoration: BoxDecoration(
                          color: statusColor,
                          shape: BoxShape.circle,
                        ),
                      ),
                      const SizedBox(width: 6),
                      Text(
                        statusText,
                        style: TextStyle(
                          fontSize: 11.5,
                          fontWeight: FontWeight.w600,
                          color: cs.onSurface.withValues(alpha: 0.78),
                        ),
                      ),
                      const SizedBox(width: 6),
                      Icon(
                        Icons.arrow_forward_ios_rounded,
                        size: 13,
                        color: cs.onSurface.withValues(alpha: 0.35),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
          Divider(height: 1, thickness: 1, color: hairline),
        ],
      );
    }

    Widget sectionEyebrow(String text) => Padding(
      padding: const EdgeInsets.only(top: 22, bottom: 6),
      child: Row(
        children: [
          Text(
            text,
            style: TextStyle(
              fontSize: 10.5,
              fontWeight: FontWeight.w800,
              letterSpacing: 1.5,
              color: cs.onSurface.withValues(alpha: 0.52),
            ),
          ),
          const SizedBox(width: 10),
          Expanded(child: Divider(height: 1, color: hairline)),
        ],
      ),
    );

    return RefreshIndicator(
      onRefresh: onRefresh,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(20, 14, 20, 28),
        children: [
          // Editorial Masthead (directly on open canvas — no enclosing card)
          if (activeSites.isNotEmpty) ...[
            Builder(
              builder: (_) {
                final firstSite = activeSites.first;
                final coverUrl =
                    (firstSite['coverPhotoUrl'] ??
                            firstSite['cover_photo_url'])
                        as String?;
                return ReferenceBProjectBanner(
                  code: firstSite['code'] as String? ?? '',
                  title: firstSite['name'] as String? ?? 'Site',
                  subtitle: firstSite['city'] as String? ?? '',
                  actionLabel: isKn ? 'ತೆರೆಯಿರಿ' : 'Open Dossier',
                  showDefaultPhoto: false,
                  backgroundWidget: (coverUrl != null && coverUrl.isNotEmpty)
                      ? AuthenticatedSitePhoto(mediaUrl: coverUrl)
                      : null,
                  onTap: () =>
                      context.push('/app/contractor/projects/${firstSite['id']}'),
                );
              },
            ),
            const SizedBox(height: 18),
          ],
          Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      isKn
                          ? 'ಪೋರ್ಟ್‌ಫೋಲಿಯೋ · ಗಹಾರಿಯೆಲ್'
                          : 'PORTFOLIO · GAHARIEL',
                      style: TextStyle(
                        fontSize: 10,
                        fontWeight: FontWeight.w800,
                        letterSpacing: 1.6,
                        color: cs.primary,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      isKn ? 'ನಿರ್ಮಾಣ ಸೈಟ್‌ಗಳು' : 'Project Studio',
                      style: TextStyle(
                        fontSize: 28,
                        fontWeight: FontWeight.w700,
                        letterSpacing: -0.6,
                        height: 1.1,
                        color: cs.onSurface,
                      ),
                    ),
                  ],
                ),
              ),
              FilledButton.icon(
                onPressed: () => _showNewSiteDialog(context, ref),
                style: FilledButton.styleFrom(
                  backgroundColor: context.gTokens.accent,
                  foregroundColor: context.gTokens.accentForeground,
                  padding: const EdgeInsets.symmetric(
                    horizontal: 14,
                    vertical: 11,
                  ),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(10),
                  ),
                ),
                icon: const Icon(Icons.add_rounded, size: 18),
                label: Text(
                  isKn ? 'ಹೊಸ ಸೈಟ್' : 'New Site',
                  style: const TextStyle(
                    fontWeight: FontWeight.w700,
                    fontSize: 13,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              OutlinedButton.icon(
                onPressed: () => context.push('/app/contractor/team'),
                icon: const Icon(Icons.groups_outlined, size: 17),
                label: Text(isKn ? 'ತಂಡ ಮತ್ತು ಆಹ್ವಾನ' : 'Team & Access'),
              ),
              if (activeSites.isNotEmpty)
                OutlinedButton.icon(
                  onPressed: () async {
                    final site = activeSites.first;
                    final res = await showSiteCameraSheet(
                      context,
                      projectId: site['id'].toString(),
                      projectName: site['name']?.toString() ?? 'Site',
                    );
                    if (res != null) {
                      await onRefresh();
                    }
                  },
                  icon: const Icon(Icons.camera_alt_outlined, size: 17),
                  label: Text(
                    isKn ? 'ಸೈಟ್ ಫೋಟೋ ತೆಗೆಯಿರಿ' : 'Snap Site Photo',
                  ),
                ),
            ],
          ),
          const SizedBox(height: 14),

          TrialOnboardingCard(onActivated: onRefresh),

          // Asymmetric Architectural Bento Grid (Real data only)
          IntrinsicHeight(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Expanded(
                  flex: 3,
                  child: Container(
                    padding: const EdgeInsets.all(18),
                    decoration: BoxDecoration(
                      color: surfaceBento,
                      borderRadius: BorderRadius.circular(18),
                      border: Border.all(
                        color: context.gTokens.accent.withValues(
                          alpha: isDark ? 0.28 : 0.35,
                        ),
                      ),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Text(
                              isKn ? 'ಸಕ್ರಿಯ' : 'ACTIVE',
                              style: TextStyle(
                                fontSize: 10.5,
                                fontWeight: FontWeight.w800,
                                letterSpacing: 1.3,
                                color: cs.primary,
                              ),
                            ),
                            Icon(
                              Icons.architecture_rounded,
                              size: 18,
                              color: cs.primary.withValues(alpha: 0.8),
                            ),
                          ],
                        ),
                        const SizedBox(height: 12),
                        Row(
                          crossAxisAlignment: CrossAxisAlignment.baseline,
                          textBaseline: TextBaseline.alphabetic,
                          children: [
                            Text(
                              '$activeCount',
                              style: TextStyle(
                                fontSize: 44,
                                fontWeight: FontWeight.w700,
                                height: 1.0,
                                letterSpacing: -1.5,
                                color: cs.onSurface,
                                fontFeatures: const [
                                  FontFeature.tabularFigures(),
                                ],
                              ),
                            ),
                            const SizedBox(width: 8),
                            Flexible(
                              child: Text(
                                isKn
                                    ? 'ಒಟ್ಟು $totalCount'
                                    : 'of $totalCount total',
                                style: TextStyle(
                                  fontSize: 12,
                                  color: cs.onSurface.withValues(alpha: 0.56),
                                ),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 14),
                        ClipRRect(
                          borderRadius: BorderRadius.circular(4),
                          child: SizedBox(
                            height: 5,
                            child: Row(
                              children: [
                                if (activeCount > 0)
                                  Expanded(
                                    flex: activeCount,
                                    child: Container(
                                      color: context.gTokens.accent,
                                    ),
                                  ),
                                if (completedCount > 0)
                                  Expanded(
                                    flex: completedCount,
                                    child: Container(
                                      color: context.gTokens.success,
                                    ),
                                  ),
                                if (totalCount == 0)
                                  Expanded(child: Container(color: hairline)),
                              ],
                            ),
                          ),
                        ),
                        const SizedBox(height: 8),
                        Text(
                          totalCount == 0
                              ? (isKn ? 'ಸೈಟ್ ಸೇರಿಸಿ' : 'Ready for first site')
                              : (isKn
                                    ? '$completedCount ಪೂರ್ಣ'
                                    : '$completedCount completed · ${(activeFraction * 100).round()}% active'),
                          style: TextStyle(
                            fontSize: 11,
                            color: cs.onSurface.withValues(alpha: 0.6),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  flex: 2,
                  child: Column(
                    children: [
                      Expanded(
                        child: Container(
                          width: double.infinity,
                          padding: const EdgeInsets.all(14),
                          decoration: BoxDecoration(
                            color: surfaceBento,
                            borderRadius: BorderRadius.circular(18),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Text(
                                isKn ? 'ಕಾರ್ಮಿಕರು' : 'TEAM',
                                style: TextStyle(
                                  fontSize: 10,
                                  fontWeight: FontWeight.w800,
                                  letterSpacing: 1.2,
                                  color: cs.onSurface.withValues(alpha: 0.55),
                                ),
                              ),
                              Text(
                                '$workersCount',
                                style: TextStyle(
                                  fontSize: 28,
                                  fontWeight: FontWeight.w700,
                                  letterSpacing: -0.8,
                                  color: cs.onSurface,
                                  fontFeatures: const [
                                    FontFeature.tabularFigures(),
                                  ],
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                      const SizedBox(height: 12),
                      Expanded(
                        child: Container(
                          width: double.infinity,
                          padding: const EdgeInsets.all(14),
                          decoration: BoxDecoration(
                            color: surfaceBento,
                            borderRadius: BorderRadius.circular(18),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Text(
                                isKn ? 'ಸಿಂಕ್' : 'SYNC',
                                style: TextStyle(
                                  fontSize: 10,
                                  fontWeight: FontWeight.w800,
                                  letterSpacing: 1.2,
                                  color: cs.onSurface.withValues(alpha: 0.55),
                                ),
                              ),
                              Row(
                                children: [
                                  Container(
                                    width: 8,
                                    height: 8,
                                    decoration: BoxDecoration(
                                      shape: BoxShape.circle,
                                      color: pendingOutboxCount == 0
                                          ? ImperialNoirColors.verifiedGreen
                                          : ImperialNoirColors.attentionAmber,
                                    ),
                                  ),
                                  const SizedBox(width: 7),
                                  Expanded(
                                    child: Text(
                                      pendingOutboxCount == 0
                                          ? (isKn ? 'ಪೂರ್ಣ' : 'Live')
                                          : '$pendingOutboxCount',
                                      style: TextStyle(
                                        fontSize: 15,
                                        fontWeight: FontWeight.w700,
                                        color: pendingOutboxCount == 0
                                            ? ImperialNoirColors.verifiedGreen
                                            : ImperialNoirColors.attentionAmber,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                            ],
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),

          const SizedBox(height: 6),

          if (projects.isEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 16),
              child: GaharielEmptyState(
                icon: Icons.domain_add_outlined,
                title: isKn
                    ? 'ಇನ್ನೂ ಯಾವುದೇ ಸೈಟ್‌ಗಳಿಲ್ಲ'
                    : 'No construction sites yet',
                subtitle: isKn
                    ? 'ಪ್ರಗತಿ ಮತ್ತು ಹಣಕಾಸು ದಾಖಲಿಸಲು ಮೊದಲ ಸೈಟ್ ಸೇರಿಸಿ.'
                    : 'Add your first site to begin tracking progress and finances.',
                actionLabel: isKn ? 'ಹೊಸ ಸೈಟ್' : 'New Site',
                onAction: () => _showNewSiteDialog(context, ref),
              ),
            )
          else ...[
            if (activeSites.isNotEmpty) ...[
              sectionEyebrow(
                isKn
                    ? 'ಸಕ್ರಿಯ ಸೈಟ್‌ಗಳು · ${activeSites.length}'
                    : 'ACTIVE ${activeSites.length == 1 ? 'SITE' : 'SITES'} · ${activeSites.length}',
              ),
              ...activeSites.asMap().entries.map(
                (e) => buildLedgerRow(e.value, e.key, false),
              ),
            ],
            if (completedSites.isNotEmpty) ...[
              sectionEyebrow(
                isKn
                    ? 'ಪೂರ್ಣಗೊಂಡ ಸೈಟ್‌ಗಳು · ${completedSites.length}'
                    : 'COMPLETED & HANDED OVER · ${completedSites.length}',
              ),
              ...completedSites.asMap().entries.map(
                (e) => buildLedgerRow(e.value, e.key, true),
              ),
            ],
          ],
        ],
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
                          ? 'ಕಾರ್ಮಿಕರ ತಂಡ · ಗಹಾರಿಯೆಲ್'
                          : 'WORKFORCE · GAHARIEL',
                      style: TextStyle(
                        fontSize: 10,
                        fontWeight: FontWeight.w800,
                        letterSpacing: 1.6,
                        color: cs.primary,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      isKn
                          ? 'ತಂಡ (${widget.workers.length})'
                          : 'Team & Trades (${widget.workers.length})',
                      style: TextStyle(
                        fontSize: 26,
                        fontWeight: FontWeight.w700,
                        letterSpacing: -0.5,
                        height: 1.1,
                        color: cs.onSurface,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      isKn
                          ? '27 ವೃತ್ತಿಗಳು · ಬಹು-ಕೌಶಲ್ಯ ಬೆಂಬಲ'
                          : '27 Construction Trades · Multi-Skill Support',
                      style: TextStyle(
                        fontSize: 12,
                        color: cs.onSurface.withValues(alpha: 0.6),
                      ),
                    ),
                  ],
                ),
              ),
              FilledButton.icon(
                onPressed: () => showModalBottomSheet<void>(
                  context: context,
                  isScrollControlled: true,
                  builder: (_) => AddWorkerSheet(onCreated: widget.onRefresh),
                ),
                style: FilledButton.styleFrom(
                  backgroundColor: context.gTokens.accent,
                  foregroundColor: context.gTokens.accentForeground,
                  padding: const EdgeInsets.symmetric(
                    horizontal: 14,
                    vertical: 11,
                  ),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(10),
                  ),
                ),
                icon: const Icon(Icons.person_add_outlined, size: 17),
                label: Text(
                  isKn ? 'ಸೇರಿಸಿ' : 'Add Worker',
                  style: const TextStyle(
                    fontWeight: FontWeight.w700,
                    fontSize: 13,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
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
          const SizedBox(height: 8),
          SizedBox(
            width: double.infinity,
            child: OutlinedButton.icon(
              onPressed: () => context.push('/app/contractor/team'),
              icon: const Icon(Icons.person_add_alt_1_outlined, size: 18),
              label: Text(
                isKn
                    ? 'ತಂಡ ಆಹ್ವಾನ ಮತ್ತು WhatsApp ಲಿಂಕ್'
                    : 'Team Invites & WhatsApp Access',
              ),
            ),
          ),
          const SizedBox(height: 12),
          Container(
            decoration: BoxDecoration(
              color: context.gTokens.surfaceMuted,
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: context.gTokens.hairline),
            ),
            child: TextField(
              onChanged: (v) => setState(() => _query = v),
              decoration: InputDecoration(
                filled: false,
                border: InputBorder.none,
                enabledBorder: InputBorder.none,
                focusedBorder: InputBorder.none,
                prefixIcon: const Icon(Icons.search_rounded, size: 20),
                hintText: isKn
                    ? 'ಹೆಸರು ಅಥವಾ ವೃತ್ತಿ ಹುಡುಕಿ...'
                    : 'Search worker name or trade...',
              ),
            ),
          ),
          const SizedBox(height: 14),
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
            ...filtered.asMap().entries.map((entry) {
              final idx = entry.key;
              final w = entry.value;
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
              final numLabel = (idx + 1).toString().padLeft(2, '0');

              return Column(
                children: [
                  Padding(
                    padding: const EdgeInsets.symmetric(
                      vertical: 14,
                      horizontal: 4,
                    ),
                    child: Row(
                      children: [
                        SizedBox(
                          width: 34,
                          child: Text(
                            numLabel,
                            style: TextStyle(
                              fontSize: 13,
                              fontWeight: FontWeight.w500,
                              color: cs.primary.withValues(alpha: 0.85),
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
                                name,
                                style: const TextStyle(
                                  fontWeight: FontWeight.w600,
                                  fontSize: 16,
                                  letterSpacing: -0.2,
                                ),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                label,
                                style: TextStyle(
                                  fontSize: 12.5,
                                  color: cs.onSurface.withValues(alpha: 0.65),
                                ),
                              ),
                              if (secondary.isNotEmpty) ...[
                                const SizedBox(height: 3),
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
                                fontWeight: FontWeight.w700,
                                fontSize: 15,
                                fontFeatures: const [
                                  FontFeature.tabularFigures(),
                                ],
                              ),
                            ),
                            Text(
                              isKn ? '/ ದಿನ' : '/ day',
                              style: TextStyle(
                                fontSize: 11,
                                color: cs.onSurface.withValues(alpha: 0.55),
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
                  Divider(
                    height: 1,
                    thickness: 1,
                    color: cs.onSurface.withValues(alpha: 0.09),
                  ),
                ],
              );
            }),
        ],
      ),
    );
  }
}
