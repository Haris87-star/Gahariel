import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:speech_to_text/speech_to_text.dart';
import 'package:flutter_tts/flutter_tts.dart';

import '../../core/i18n/app_strings.dart';
import '../../core/providers/app_providers.dart';
import '../../core/theme/imperial_noir_theme.dart';
import '../contractor/finance_screens.dart';
import '../contractor/labour_screen.dart';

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

    setState(() {
      _loading = true;
      _error = null;
    });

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
        });
      }
    }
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

    return Scaffold(
      appBar: AppBar(
        title: Text(isKn ? 'ಗಹಾರಿಯೆಲ್ · ಗುತ್ತಿಗೆದಾರ' : 'Gahariel · Contractor'),
        actions: [
          if (_pendingOutboxCount > 0)
            TextButton.icon(
              onPressed: _syncNow,
              icon: const Icon(
                Icons.sync,
                color: ImperialNoirColors.champagneGold,
              ),
              label: Text(
                '$_pendingOutboxCount',
                style: const TextStyle(color: ImperialNoirColors.champagneGold),
              ),
            ),
          Icon(
            isOnline ? Icons.cloud_done_outlined : Icons.cloud_off_outlined,
            color: isOnline
                ? ImperialNoirColors.verifiedGreen
                : ImperialNoirColors.attentionAmber,
          ),
          const SizedBox(width: 8),
          IconButton(
            tooltip: isKn ? 'ಹಬ್' : 'Workspace Hub',
            onPressed: () => context.go('/app'),
            icon: const Icon(Icons.swap_horiz),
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
                      style: const TextStyle(
                        color: ImperialNoirColors.criticalRed,
                      ),
                    ),
                    const SizedBox(height: 12),
                    ElevatedButton(
                      onPressed: _loadData,
                      child: const Text('Retry'),
                    ),
                  ],
                ),
              ),
            )
          : IndexedStack(
              index: _tabIndex,
              children: [
                _OperationsTab(
                  projects: _projects,
                  locale: locale,
                  onRefresh: _loadData,
                ),
                _WorkersTab(
                  workers: _workers,
                  locale: locale,
                  onRefresh: _loadData,
                ),
                FinanceOverviewScreen(projects: _projects),
                _SimpleVoiceTab(locale: locale),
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

class _OperationsTab extends StatelessWidget {
  const _OperationsTab({
    required this.projects,
    required this.locale,
    required this.onRefresh,
  });

  final List<Map<String, dynamic>> projects;
  final AppLocale locale;
  final Future<void> Function() onRefresh;

  @override
  Widget build(BuildContext context) {
    final isKn = locale == AppLocale.kn;
    return RefreshIndicator(
      onRefresh: onRefresh,
      child: projects.isEmpty
          ? ListView(
              padding: const EdgeInsets.all(24),
              children: [
                Text(
                  isKn
                      ? 'ಇನ್ನೂ ಯಾವುದೇ ಸೈಟ್‌ಗಳಿಲ್ಲ.'
                      : 'No construction sites yet.',
                  style: const TextStyle(
                    color: ImperialNoirColors.platinumGrey,
                  ),
                ),
              ],
            )
          : ListView.builder(
              padding: const EdgeInsets.all(16),
              itemCount: projects.length,
              itemBuilder: (context, idx) {
                final p = projects[idx];
                final name = p['name'] as String? ?? 'Site';
                final code = p['code'] as String? ?? '';
                final city = p['city'] as String? ?? '';
                final status = p['status'] as String? ?? 'active';
                return Card(
                  margin: const EdgeInsets.only(bottom: 12),
                  child: ListTile(
                    title: Text(
                      '$code · $name',
                      style: const TextStyle(
                        color: ImperialNoirColors.pearlIvory,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    subtitle: Text(
                      '$city · $status',
                      style: const TextStyle(
                        color: ImperialNoirColors.platinumGrey,
                      ),
                    ),
                    trailing: const Icon(
                      Icons.chevron_right,
                      color: ImperialNoirColors.champagneGold,
                    ),
                    onTap: () =>
                        context.push('/app/contractor/projects/${p['id']}'),
                  ),
                );
              },
            ),
    );
  }
}

class _WorkersTab extends ConsumerWidget {
  const _WorkersTab({
    required this.workers,
    required this.locale,
    required this.onRefresh,
  });

  final List<Map<String, dynamic>> workers;
  final AppLocale locale;
  final Future<void> Function() onRefresh;

  String _tradeLabel(String code) {
    final match = kConstructionTrades.where((t) => t.code == code);
    if (match.isNotEmpty) return match.first.label(locale);
    return code.replaceAll('_', ' ');
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final isKn = locale == AppLocale.kn;
    return RefreshIndicator(
      onRefresh: onRefresh,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Expanded(
                child: Text(
                  isKn
                      ? 'ಎಲ್ಲಾ 27 ನಿರ್ಮಾಣ ವೃತ್ತಿಗಳು (ಬಾರ್ ಬೆಂಡರ್, ಮೈಸ್ತ್ರಿ, ಶಟರಿಂಗ್ ಇತ್ಯಾದಿ)'
                      : '27 Trades (incl. Bar Bender / Steel Fixer, Maistri, Shuttering)',
                  style: const TextStyle(
                    color: ImperialNoirColors.platinumGrey,
                    fontSize: 12,
                  ),
                ),
              ),
              ElevatedButton.icon(
                onPressed: () => showModalBottomSheet<void>(
                  context: context,
                  isScrollControlled: true,
                  builder: (_) => AddWorkerSheet(onCreated: onRefresh),
                ),
                icon: const Icon(Icons.person_add),
                label: Text(isKn ? '+ ಸೇರಿಸಿ' : '+ Add'),
              ),
            ],
          ),
          const SizedBox(height: 12),
          ...workers.map((w) {
            final name = w['displayName'] as String? ?? '';
            final trade = w['tradeType'] as String? ?? 'other';
            final ratePaise = (w['dailyRatePaise'] as num?)?.toInt() ?? 0;
            return Card(
              margin: const EdgeInsets.only(bottom: 10),
              child: ListTile(
                title: Text(
                  name,
                  style: const TextStyle(fontWeight: FontWeight.w700),
                ),
                subtitle: Text(_tradeLabel(trade)),
                trailing: Text(
                  formatInrFromPaise(ratePaise),
                  style: const TextStyle(
                    color: ImperialNoirColors.champagneGold,
                    fontWeight: FontWeight.w700,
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

class _SimpleVoiceTab extends StatefulWidget {
  const _SimpleVoiceTab({required this.locale});

  final AppLocale locale;

  @override
  State<_SimpleVoiceTab> createState() => _SimpleVoiceTabState();
}

class _SimpleVoiceTabState extends State<_SimpleVoiceTab> {
  final SpeechToText _stt = SpeechToText();
  final FlutterTts _tts = FlutterTts();
  bool _listening = false;
  String _transcript = '';

  Future<void> _toggleMic() async {
    if (_listening) {
      await _stt.stop();
      setState(() => _listening = false);
      return;
    }
    final ready = await _stt.initialize();
    if (!ready) return;
    setState(() => _listening = true);
    await _stt.listen(
      listenOptions: SpeechListenOptions(
        localeId: widget.locale == AppLocale.kn ? 'kn_IN' : 'en_IN',
      ),
      onResult: (res) => setState(() => _transcript = res.recognizedWords),
    );
  }

  Future<void> _speakReadback() async {
    await _tts.setLanguage(widget.locale == AppLocale.kn ? 'kn-IN' : 'en-IN');
    final text = _transcript.isNotEmpty
        ? _transcript
        : (widget.locale == AppLocale.kn
              ? 'ಗಹಾರಿಯೆಲ್ ಧ್ವನಿ ಸಹಾಯಕ ಸಿದ್ಧವಾಗಿದೆ'
              : 'Gahariel VoiceOS is ready');
    await _tts.speak(text);
  }

  @override
  Widget build(BuildContext context) {
    final isKn = widget.locale == AppLocale.kn;
    return ListView(
      padding: const EdgeInsets.all(20),
      children: [
        Center(
          child: ElevatedButton.icon(
            style: ElevatedButton.styleFrom(
              minimumSize: const Size(220, 64),
              shape: const StadiumBorder(),
            ),
            onPressed: _toggleMic,
            icon: Icon(_listening ? Icons.stop : Icons.mic, size: 28),
            label: Text(
              _listening
                  ? (isKn ? 'ನಿಲ್ಲಿಸಿ' : 'Stop Listening')
                  : (isKn ? 'ಮಾತನಾಡಿ (ಕನ್ನಡ / EN)' : 'Speak (Kannada / EN)'),
            ),
          ),
        ),
        const SizedBox(height: 16),
        if (_transcript.isNotEmpty)
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Text(_transcript),
            ),
          ),
        const SizedBox(height: 12),
        OutlinedButton.icon(
          onPressed: _speakReadback,
          icon: const Icon(Icons.volume_up),
          label: Text(isKn ? 'ಧ್ವನಿಯಲ್ಲಿ ಕೇಳಿ' : 'Replay Spoken Readback'),
        ),
      ],
    );
  }
}
