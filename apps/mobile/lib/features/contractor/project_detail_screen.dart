import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../../core/i18n/app_strings.dart';
import '../../core/network/api_client.dart';
import '../../core/providers/app_providers.dart';
import '../../core/theme/gahariel_theme.dart';
import '../../core/ui/lifecycle_timeline_card.dart';
import '../../core/ui/reference_b_dossier.dart';
import '../../core/ui/site_camera_sheet.dart';
import '../../core/ui/site_material_requests_card.dart';
import '../../core/ui/state_views.dart';
import 'quotes_scopelock_screen.dart';

class ProjectDetailScreen extends ConsumerStatefulWidget {
  const ProjectDetailScreen({super.key, required this.projectId});

  final String projectId;

  @override
  ConsumerState<ProjectDetailScreen> createState() =>
      _ProjectDetailScreenState();
}

class _ProjectDetailScreenState extends ConsumerState<ProjectDetailScreen> {
  bool _loading = true;
  bool _hasLoadedOnce = false;
  String? _error;
  Map<String, dynamic>? _summary;
  Map<String, dynamic>? _lifecycle;
  Map<String, dynamic>? _buildingSummary;
  List<Map<String, dynamic>> _tasks = const [];
  List<Map<String, dynamic>> _changeRequests = const [];
  List<Map<String, dynamic>> _updates = const [];
  List<Map<String, dynamic>> _materialVariance = const [];
  List<Map<String, dynamic>> _media = const [];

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
      final sum = await api.get('/api/v1/projects/${widget.projectId}/summary');
      final lc = await api.get(
        '/api/v1/projects/${widget.projectId}/lifecycle',
      );
      Map<String, dynamic>? bSum;
      final bId =
          (lc['project'] as Map<String, dynamic>?)?['buildingId'] as String?;
      if (bId != null && bId.isNotEmpty) {
        bSum = await api.get('/api/v1/buildings/$bId/summary');
      }
      List<Map<String, dynamic>> tasks = const [];
      try {
        final tResp = await api.get(
          '/api/v1/projects/${widget.projectId}/tasks',
        );
        tasks = ((tResp['tasks'] as List<dynamic>?) ?? const [])
            .whereType<Map<String, dynamic>>()
            .toList();
      } catch (_) {}

      List<Map<String, dynamic>> changeRequests = const [];
      try {
        final crResp = await api.get(
          '/api/v1/projects/${widget.projectId}/change-requests',
        );
        changeRequests =
            ((crResp['changeRequests'] as List<dynamic>?) ??
                    (crResp['requests'] as List<dynamic>?) ??
                    const [])
                .whereType<Map<String, dynamic>>()
                .toList();
      } catch (_) {}

      List<Map<String, dynamic>> updates = const [];
      try {
        final uResp = await api.get(
          '/api/v1/projects/${widget.projectId}/updates',
        );
        updates = ((uResp['updates'] as List<dynamic>?) ?? const [])
            .whereType<Map<String, dynamic>>()
            .toList();
      } catch (_) {}

      List<Map<String, dynamic>> variance = const [];
      try {
        final mResp = await api.get(
          '/api/v1/projects/${widget.projectId}/materials/reconciliation',
        );
        variance =
            ((mResp['reconciliation'] as List<dynamic>?) ??
                    (mResp['items'] as List<dynamic>?) ??
                    const [])
                .whereType<Map<String, dynamic>>()
                .toList();
      } catch (_) {}

      List<Map<String, dynamic>> media = const [];
      try {
        final mediaResp = await api.get(
          '/api/v1/projects/${widget.projectId}/media',
        );
        media = ((mediaResp['media'] as List<dynamic>?) ?? const [])
            .whereType<Map<String, dynamic>>()
            .toList();
      } catch (_) {}

      if (mounted) {
        setState(() {
          _summary = sum;
          _lifecycle = lc;
          _buildingSummary = bSum;
          _tasks = tasks;
          _changeRequests = changeRequests;
          _updates = updates;
          _materialVariance = variance;
          _media = media;
          _loading = false;
          _hasLoadedOnce = true;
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

  Future<void> _completeConstruction() async {
    final lcProj = _lifecycle?['project'] as Map<String, dynamic>?;
    final version = (lcProj?['version'] as num?)?.toInt() ?? 1;
    final isKn = ref.read(localeProvider) == AppLocale.kn;
    final api = ref.read(apiClientProvider);
    try {
      await api.post(
        '/api/v1/projects/${widget.projectId}/complete',
        body: {
          'expectedVersion': version,
          'reportHandoverNow': true,
          'confirmedByUser': true,
          'clientMutationId':
              'mob_cmp_${DateTime.now().millisecondsSinceEpoch}',
        },
      );
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              isKn ? 'ಕಾಮಗಾರಿ ಪೂರ್ಣಗೊಂಡಿದೆ' : 'Construction marked completed',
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

  Future<void> _linkBuilding() async {
    final proj = _summary?['project'] as Map<String, dynamic>?;
    final api = ref.read(apiClientProvider);
    try {
      await api.post(
        '/api/v1/buildings',
        body: {
          'buildingName': proj?['name'] ?? 'Building',
          'addressText': proj?['siteAddress'] ?? 'Site Address',
          'city': proj?['city'] ?? 'Bengaluru',
          'initialProjectId': widget.projectId,
          'clientMutationId':
              'mob_bld_${DateTime.now().millisecondsSinceEpoch}',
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

  Future<void> _recordWarrantyDefect() async {
    final descCtrl = TextEditingController();
    final costCtrl = TextEditingController();
    final isKn = ref.read(localeProvider) == AppLocale.kn;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(isKn ? 'ವಾರಂಟಿ / ದೋಷ ದಾಖಲಿಸಿ' : 'Record Warranty / Defect'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: descCtrl,
              decoration: InputDecoration(
                labelText: isKn ? 'ವಿವರ' : 'Description',
              ),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: costCtrl,
              keyboardType: TextInputType.number,
              decoration: InputDecoration(
                labelText: isKn
                    ? 'ಗುತ್ತಿಗೆದಾರರ ವೆಚ್ಚ (₹)'
                    : 'Contractor Cost (₹)',
              ),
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
            child: Text(isKn ? 'ಉಳಿಸಿ' : 'Save'),
          ),
        ],
      ),
    );
    if (ok != true) return;

    final rupees = int.tryParse(costCtrl.text.trim()) ?? 0;
    final today = DateTime.now().toIso8601String().substring(0, 10);
    try {
      await ref
          .read(apiClientProvider)
          .post(
            '/api/v1/projects/${widget.projectId}/warranty-defects',
            body: {
              'recordKind': 'contractor_defect_correction',
              'description': descCtrl.text.trim().isEmpty
                  ? 'Site defect rectification'
                  : descCtrl.text.trim(),
              'contractorCostPaise': rupees * 100,
              'customerChargePaise': 0,
              'recordedDate': today,
              'paymentMethod': 'cash',
              'confirmedByUser': true,
              'clientMutationId':
                  'mob_wdf_${DateTime.now().millisecondsSinceEpoch}',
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

  Future<void> _addDailyUpdate() async {
    final isKn = ref.read(localeProvider) == AppLocale.kn;
    final titleCtrl = TextEditingController();
    final completedCtrl = TextEditingController();
    final activityCtrl = TextEditingController();

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(isKn ? 'ದೈನಂದಿನ ಸೈಟ್ ಲಾಗ್' : 'Add Daily Site Log'),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: titleCtrl,
                decoration: InputDecoration(
                  labelText: isKn ? 'ಶೀರ್ಷಿಕೆ' : 'Title (min 3 chars)',
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: completedCtrl,
                decoration: InputDecoration(
                  labelText: isKn ? 'ಪೂರ್ಣಗೊಂಡ ಕೆಲಸ' : 'Work Completed',
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: activityCtrl,
                decoration: InputDecoration(
                  labelText: isKn ? 'ಪ್ರಸ್ತುತ ಚಟುವಟಿಕೆ' : 'Current Activity',
                ),
              ),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: Text(isKn ? 'ರದ್ದು' : 'Cancel'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: Text(isKn ? 'ಉಳಿಸಿ' : 'Save'),
          ),
        ],
      ),
    );
    if (ok != true) return;
    if (titleCtrl.text.trim().length < 3 ||
        completedCtrl.text.trim().length < 3 ||
        activityCtrl.text.trim().length < 3) {
      return;
    }

    final today = DateTime.now().toIso8601String().substring(0, 10);
    try {
      await ref
          .read(apiClientProvider)
          .post(
            '/api/v1/projects/${widget.projectId}/updates',
            body: {
              'updateDate': today,
              'title': titleCtrl.text.trim(),
              'workCompleted': completedCtrl.text.trim(),
              'currentActivity': activityCtrl.text.trim(),
              'clientMutationId':
                  'mob_upd_${DateTime.now().millisecondsSinceEpoch}',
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

  Future<void> _addChangeRequest() async {
    final isKn = ref.read(localeProvider) == AppLocale.kn;
    final titleCtrl = TextEditingController();
    final descCtrl = TextEditingController();
    final amtCtrl = TextEditingController();

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(
          isKn ? 'ಹೆಚ್ಚುವರಿ ಕೆಲಸ (ScopeLock)' : 'New ScopeLock Change Request',
        ),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: titleCtrl,
                decoration: InputDecoration(
                  labelText: isKn ? 'ಶೀರ್ಷಿಕೆ' : 'Change Title (min 3 chars)',
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: descCtrl,
                decoration: InputDecoration(
                  labelText: isKn ? 'ವಿವರ' : 'Description (min 5 chars)',
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: amtCtrl,
                keyboardType: TextInputType.number,
                decoration: InputDecoration(
                  labelText: isKn ? 'ಅಂದಾಜು ಮೊತ್ತ (₹)' : 'Estimated Value (₹)',
                ),
              ),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: Text(isKn ? 'ರದ್ದು' : 'Cancel'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: Text(isKn ? 'ರಚಿಸಿ' : 'Create'),
          ),
        ],
      ),
    );
    if (ok != true) return;
    if (titleCtrl.text.trim().length < 3 || descCtrl.text.trim().length < 5) {
      return;
    }
    final rupees = int.tryParse(amtCtrl.text.trim()) ?? 0;

    try {
      await ref
          .read(apiClientProvider)
          .post(
            '/api/v1/projects/${widget.projectId}/change-requests',
            body: {
              'changeType': 'add_work',
              'title': titleCtrl.text.trim(),
              'description': descCtrl.text.trim(),
              'revisedWorkValuePaise': rupees > 0 ? rupees * 100 : 0,
              'clientMutationId':
                  'mob_scr_${DateTime.now().millisecondsSinceEpoch}',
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

  Future<void> _addTask() async {
    final isKn = ref.read(localeProvider) == AppLocale.kn;
    final titleCtrl = TextEditingController();

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(isKn ? 'ಹೊಸ ಕೆಲಸ ಸೇರಿಸಿ' : 'Add Site Task'),
        content: TextField(
          controller: titleCtrl,
          decoration: InputDecoration(
            labelText: isKn ? 'ಕೆಲಸದ ಹೆಸರು' : 'Task Title (min 2 chars)',
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: Text(isKn ? 'ರದ್ದು' : 'Cancel'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: Text(isKn ? 'ಸೇರಿಸಿ' : 'Add'),
          ),
        ],
      ),
    );
    if (ok != true || titleCtrl.text.trim().length < 2) return;

    try {
      await ref
          .read(apiClientProvider)
          .post(
            '/api/v1/projects/${widget.projectId}/tasks',
            body: {
              'title': titleCtrl.text.trim(),
              'clientMutationId':
                  'mob_tsk_${DateTime.now().millisecondsSinceEpoch}',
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

  Future<void> _captureSitePhoto() async {
    final proj = _summary?['project'] as Map<String, dynamic>?;
    final name =
        proj?['name'] as String? ?? (ref.read(localeProvider) == AppLocale.kn ? 'ಸೈಟ್' : 'Site');
    final res = await showSiteCameraSheet(
      context,
      projectId: widget.projectId,
      projectName: name,
    );
    if (res != null && mounted) {
      await _load();
    }
  }

  @override
  Widget build(BuildContext context) {
    final locale = ref.watch(localeProvider);
    final isKn = locale == AppLocale.kn;
    final proj = _summary?['project'] as Map<String, dynamic>?;
    final states = _lifecycle?['states'] as Map<String, dynamic>?;
    final warrantyList =
        (_lifecycle?['warrantyDefectRecords'] as List<dynamic>?) ?? const [];

    final cs = Theme.of(context).colorScheme;
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final hairline = cs.onSurface.withValues(alpha: 0.09);
    final surfaceBento = isDark
        ? const Color(0xFF17191D)
        : ImperialNoirColors.warmCard;
    final physState = (states?['physicalConstruction'] as String?) ?? 'active';
    final isPhysDone = physState == 'completed';

    Widget editorialSectionHeader(
      String number,
      String title, {
      Widget? trailing,
    }) {
      return Padding(
        padding: const EdgeInsets.only(top: 24, bottom: 8),
        child: Column(
          children: [
            Row(
              children: [
                Text(
                  number,
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w600,
                    letterSpacing: 1.1,
                    color: cs.primary,
                    fontFeatures: const [FontFeature.tabularFigures()],
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    title.toUpperCase(),
                    style: TextStyle(
                      fontSize: 10.5,
                      fontWeight: FontWeight.w800,
                      letterSpacing: 1.4,
                      color: cs.onSurface.withValues(alpha: 0.65),
                    ),
                  ),
                ),
                ?trailing,
              ],
            ),
            const SizedBox(height: 4),
            Divider(height: 1, thickness: 1, color: hairline),
          ],
        ),
      );
    }

    return Scaffold(
      appBar: AppBar(
        title: Text(
          proj?['name'] as String? ?? (isKn ? 'ಸೈಟ್ ವಿವರ' : 'Project Detail'),
        ),
        actions: [
          IconButton(
            tooltip: isKn ? 'ಫೋಟೋ' : 'Site Photo',
            onPressed: _captureSitePhoto,
            icon: const Icon(Icons.camera_alt_outlined),
          ),
        ],
      ),
      body: _loading && !_hasLoadedOnce
          ? ListView(
              padding: const EdgeInsets.all(20),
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
              onRetry: _load,
            )
          : Stack(
              children: [
                RefreshIndicator(
                  onRefresh: _load,
                  child: ListView(
                    padding: const EdgeInsets.fromLTRB(20, 12, 20, 32),
                    children: [
                      // Editorial Project Masthead
                      Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  [
                                    if ((proj?['code'] as String?)
                                            ?.isNotEmpty ==
                                        true)
                                      proj!['code'] as String,
                                    if ((proj?['city'] as String?)
                                            ?.isNotEmpty ==
                                        true)
                                      proj!['city'] as String,
                                  ].join(' · '),
                                  style: TextStyle(
                                    fontSize: 10.5,
                                    fontWeight: FontWeight.w800,
                                    letterSpacing: 1.5,
                                    color: cs.primary,
                                  ),
                                ),
                                const SizedBox(height: 4),
                                Text(
                                  proj?['name'] as String? ??
                                      (isKn ? 'ಸೈಟ್ ವಿವರ' : 'Project Detail'),
                                  style: TextStyle(
                                    fontSize: 26,
                                    fontWeight: FontWeight.w700,
                                    letterSpacing: -0.5,
                                    height: 1.15,
                                    color: cs.onSurface,
                                  ),
                                ),
                              ],
                            ),
                          ),
                          const SizedBox(width: 10),
                          DossierProgressRing(
                            percent:
                                (_summary?['progress']
                                        as Map<
                                          String,
                                          dynamic
                                        >?)?['progressPercent']
                                    as int? ??
                                0,
                            size: 56,
                          ),
                        ],
                      ),
                      const SizedBox(height: 16),
                      LifecycleTimelineCard(
                        locale: locale,
                        projectStatus:
                            (proj?['status'] as String?) ?? physState,
                        progressPercent:
                            ((_summary?['progress']
                                        as Map<
                                          String,
                                          dynamic
                                        >?)?['progressPercent']
                                    as num?)
                                ?.toInt() ??
                            0,
                        hasMilestones:
                            ((_summary?['progress']
                                    as Map<String, dynamic>?)?['hasMilestones']
                                as bool?) ??
                            false,
                      ),
                      const SizedBox(height: 14),
                      Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        children: [
                          FilledButton.icon(
                            onPressed: _captureSitePhoto,
                            style: FilledButton.styleFrom(
                              backgroundColor: context.gTokens.accent,
                              foregroundColor: context.gTokens.accentForeground,
                            ),
                            icon: const Icon(
                              Icons.camera_alt_rounded,
                              size: 16,
                            ),
                            label: Text(
                              isKn ? 'ಸೈಟ್ ಫೋಟೋ ತೆಗೆಯಿರಿ' : 'Snap Site Photo',
                            ),
                          ),
                          OutlinedButton.icon(
                            onPressed: () => context.push(
                              '/app/contractor/team?projectId=${widget.projectId}',
                            ),
                            icon: const Icon(Icons.groups_outlined, size: 16),
                            label: Text(
                              isKn ? 'ತಂಡ ಮತ್ತು ಆಹ್ವಾನ' : 'Team & Invites',
                            ),
                          ),
                          OutlinedButton.icon(
                            onPressed: () {
                              if (proj == null) return;
                              Navigator.of(context).push(
                                MaterialPageRoute<void>(
                                  builder: (_) =>
                                      QuotesScopeLockScreen(projects: [proj]),
                                ),
                              );
                            },
                            icon: const Icon(
                              Icons.description_outlined,
                              size: 16,
                            ),
                            label: Text(
                              isKn ? 'ಕೊಟೇಶನ್ / ಒಪ್ಪಂದ' : 'Quotes & Contracts',
                            ),
                          ),
                          OutlinedButton.icon(
                            onPressed: _addChangeRequest,
                            icon: const Icon(
                              Icons.rule_folder_outlined,
                              size: 16,
                            ),
                            label: Text(
                              isKn ? '+ ScopeLock' : '+ Change Order',
                            ),
                          ),
                          OutlinedButton.icon(
                            onPressed: _addDailyUpdate,
                            icon: const Icon(Icons.edit_note, size: 16),
                            label: Text(
                              isKn ? '+ ದೈನಂದಿನ ಲಾಗ್' : '+ Daily Log',
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 18),
                      // Anchor Lifecycle & Financial Closure Surface
                      Container(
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
                          children: [
                            Text(
                              isKn
                                  ? 'ಕಾಮಗಾರಿ, ಹಸ್ತಾಂತರ ಮತ್ತು ಹಣಕಾಸು ಸ್ಥಿತಿ'
                                  : 'LIFECYCLE & CLOSURE',
                              style: TextStyle(
                                color: cs.primary,
                                fontWeight: FontWeight.w800,
                                fontSize: 10.5,
                                letterSpacing: 1.4,
                              ),
                            ),
                            const SizedBox(height: 12),
                            Text(
                              formatOptionalInrFromPaise(
                                (states?['customerOutstandingPaise'] as num?)
                                    ?.toInt(),
                              ),
                              style: TextStyle(
                                fontSize: 28,
                                fontWeight: FontWeight.w700,
                                letterSpacing: -0.7,
                                color: cs.onSurface,
                                fontFeatures: const [
                                  FontFeature.tabularFigures(),
                                ],
                              ),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              isKn ? 'ಗ್ರಾಹಕ ಬಾಕಿ ಮೊತ್ತ' : 'Customer Due',
                              style: TextStyle(
                                fontSize: 12,
                                color: cs.onSurface.withValues(alpha: 0.6),
                              ),
                            ),
                            Padding(
                              padding: const EdgeInsets.symmetric(vertical: 12),
                              child: Divider(height: 1, color: hairline),
                            ),
                            Row(
                              children: [
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        isKn ? 'ಕಾಮಗಾರಿ' : 'Construction',
                                        style: TextStyle(
                                          fontSize: 11,
                                          color: cs.onSurface.withValues(
                                            alpha: 0.55,
                                          ),
                                        ),
                                      ),
                                      const SizedBox(height: 2),
                                      Text(
                                        humanizeStatus(physState, locale),
                                        style: const TextStyle(
                                          fontWeight: FontWeight.w700,
                                          fontSize: 13.5,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        isKn ? 'ಹಸ್ತಾಂತರ' : 'Handover',
                                        style: TextStyle(
                                          fontSize: 11,
                                          color: cs.onSurface.withValues(
                                            alpha: 0.55,
                                          ),
                                        ),
                                      ),
                                      const SizedBox(height: 2),
                                      Text(
                                        humanizeStatus(
                                          (states?['customerHandover']
                                                  as String?) ??
                                              'not_started',
                                          locale,
                                        ),
                                        style: const TextStyle(
                                          fontWeight: FontWeight.w700,
                                          fontSize: 13.5,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                              ],
                            ),
                            if (!isPhysDone) ...[
                              const SizedBox(height: 14),
                              FilledButton.icon(
                                onPressed: _completeConstruction,
                                style: FilledButton.styleFrom(
                                  backgroundColor: context.gTokens.accent,
                                  foregroundColor:
                                      context.gTokens.accentForeground,
                                  minimumSize: const Size(double.infinity, 48),
                                  shape: RoundedRectangleBorder(
                                    borderRadius: BorderRadius.circular(8),
                                  ),
                                ),
                                icon: const Icon(
                                  Icons.check_circle_outline,
                                  size: 18,
                                ),
                                label: Text(
                                  isKn
                                      ? 'ಕಾಮಗಾರಿ ಪೂರ್ಣಗೊಳಿಸಿ'
                                      : 'Complete Construction',
                                  style: const TextStyle(
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ),
                            ],
                          ],
                        ),
                      ),

                      editorialSectionHeader(
                        '01',
                        isKn
                            ? 'ScopeLock ಬದಲಾವಣೆಗಳು (${_changeRequests.length})'
                            : 'ScopeLock Change Requests (${_changeRequests.length})',
                        trailing: TextButton(
                          onPressed: _addChangeRequest,
                          child: Text(isKn ? '+ ಸೇರಿಸಿ' : '+ Add'),
                        ),
                      ),
                      if (_changeRequests.isEmpty)
                        Padding(
                          padding: const EdgeInsets.symmetric(vertical: 8),
                          child: Text(
                            isKn
                                ? 'ಯಾವುದೇ ಹೆಚ್ಚುವರಿ ಕೆಲಸದ ವಿನಂತಿಗಳಿಲ್ಲ.'
                                : 'No change requests yet.',
                            style: TextStyle(
                              fontSize: 13,
                              color: cs.onSurface.withValues(alpha: 0.6),
                            ),
                          ),
                        )
                      else
                        ..._changeRequests.map(
                          (cr) => ListTile(
                            contentPadding: EdgeInsets.zero,
                            title: Text(
                              cr['title'] as String? ?? 'Change Request',
                              style: const TextStyle(
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                            subtitle: Text(
                              humanizeStatus(
                                (cr['state'] as String?) ??
                                    (cr['status'] as String?) ??
                                    'draft',
                                locale,
                              ),
                            ),
                          ),
                        ),

                      editorialSectionHeader(
                        '02',
                        isKn
                            ? 'ದೈನಂದಿನ ಸೈಟ್ ಲಾಗ್‌ಗಳು (${_updates.length})'
                            : 'Daily Site Logs (${_updates.length})',
                        trailing: TextButton(
                          onPressed: _addDailyUpdate,
                          child: Text(isKn ? '+ ಸೇರಿಸಿ' : '+ Add'),
                        ),
                      ),
                      if (_updates.isEmpty)
                        Padding(
                          padding: const EdgeInsets.symmetric(vertical: 8),
                          child: Text(
                            isKn
                                ? 'ಇನ್ನೂ ದೈನಂದಿನ ಲಾಗ್ ದಾಖಲಾಗಿಲ್ಲ.'
                                : 'No daily site logs yet.',
                            style: TextStyle(
                              fontSize: 13,
                              color: cs.onSurface.withValues(alpha: 0.6),
                            ),
                          ),
                        )
                      else
                        ..._updates
                            .take(5)
                            .map(
                              (u) => ListTile(
                                contentPadding: EdgeInsets.zero,
                                title: Text(
                                  u['title'] as String? ?? 'Update',
                                  style: const TextStyle(
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                                subtitle: Text(
                                  u['updateDate'] as String? ??
                                      u['workCompleted'] as String? ??
                                      '',
                                ),
                              ),
                            ),

                      editorialSectionHeader(
                        '02B',
                        isKn
                            ? 'ಸೈಟ್ ಫೋಟೋ ಲಾಗ್ (${_media.length})'
                            : 'Site Photo Log (${_media.length})',
                        trailing: TextButton.icon(
                          onPressed: _captureSitePhoto,
                          icon: const Icon(Icons.add_a_photo_outlined, size: 16),
                          label: Text(isKn ? '+ ಫೋಟೋ' : '+ Snap'),
                        ),
                      ),
                      if (_media.isEmpty)
                        Padding(
                          padding: const EdgeInsets.symmetric(vertical: 8),
                          child: Text(
                            isKn
                                ? 'ಇನ್ನೂ ಯಾವುದೇ ಸೈಟ್ ಫೋಟೋಗಳನ್ನು ಅಪ್‌ಲೋಡ್ ಮಾಡಿಲ್ಲ.'
                                : 'No geo-tagged site photos uploaded yet.',
                            style: TextStyle(
                              fontSize: 13,
                              color: cs.onSurface.withValues(alpha: 0.7),
                            ),
                          ),
                        )
                      else
                        GridView.builder(
                          shrinkWrap: true,
                          physics: const NeverScrollableScrollPhysics(),
                          itemCount: _media.length,
                          gridDelegate:
                              const SliverGridDelegateWithFixedCrossAxisCount(
                                crossAxisCount: 3,
                                crossAxisSpacing: 8,
                                mainAxisSpacing: 8,
                              ),
                          itemBuilder: (_, idx) {
                            final item = _media[idx];
                            final url =
                                item['url']?.toString() ??
                                '/api/v1/media/${item['id']}';
                            final hasGeo =
                                item['latitude'] != null &&
                                item['longitude'] != null;
                            return InkWell(
                              onTap: () async {
                                final deleted = await showSitePhotoLightbox(
                                  context,
                                  media: item,
                                  canDelete: true,
                                );
                                if (deleted == true && mounted) {
                                  await _load();
                                }
                              },
                              borderRadius: BorderRadius.circular(10),
                              child: Stack(
                                fit: StackFit.expand,
                                children: [
                                  AuthenticatedSitePhoto(
                                    mediaUrl: url,
                                    borderRadius: BorderRadius.circular(10),
                                  ),
                                  if (hasGeo)
                                    Positioned(
                                      right: 5,
                                      bottom: 5,
                                      child: Container(
                                        padding: const EdgeInsets.all(3),
                                        decoration: const BoxDecoration(
                                          color: Color(0xCC101113),
                                          shape: BoxShape.circle,
                                        ),
                                        child: const Icon(
                                          Icons.location_on_rounded,
                                          size: 13,
                                          color: Color(0xFF6EE7B7),
                                        ),
                                      ),
                                    ),
                                ],
                              ),
                            );
                          },
                        ),
                      const SizedBox(height: 16),
                      SiteMaterialRequestsCard(
                        projectId: widget.projectId,
                        projectName: proj?['name'] as String?,
                        mode: 'contractor',
                        onMutated: _load,
                      ),
                      editorialSectionHeader(
                        '03',
                        isKn
                            ? 'ಸಾಮಗ್ರಿ ವ್ಯತ್ಯಾಸ (Material Variance)'
                            : 'Material Reconciliation & Variance',
                      ),
                      Padding(
                        padding: const EdgeInsets.symmetric(vertical: 8),
                        child: Text(
                          _materialVariance.isEmpty
                              ? (isKn
                                    ? 'ಯಾವುದೇ ಸಾಮಗ್ರಿ ವ್ಯತ್ಯಾಸ ದಾಖಲೆಗಳಿಲ್ಲ.'
                                    : 'No material variance entries yet.')
                              : '${_materialVariance.length} ${isKn ? 'ಸಾಮಗ್ರಿ ದಾಖಲೆಗಳು' : 'material records tracked'}',
                          style: TextStyle(
                            fontSize: 13,
                            color: cs.onSurface.withValues(alpha: 0.72),
                          ),
                        ),
                      ),

                      editorialSectionHeader(
                        '04',
                        isKn
                            ? 'ಶಾಶ್ವತ ಕಟ್ಟಡ ಗುರುತು (BuildingLife)'
                            : 'Permanent Building Identity (BuildingLife)',
                      ),
                      if (_buildingSummary == null)
                        Align(
                          alignment: Alignment.centerLeft,
                          child: OutlinedButton(
                            onPressed: _linkBuilding,
                            child: Text(
                              isKn
                                  ? 'ಕಟ್ಟಡ ಗುರುತು ಜೋಡಿಸಿ'
                                  : 'Link Permanent Building Identity',
                            ),
                          ),
                        )
                      else
                        Padding(
                          padding: const EdgeInsets.symmetric(vertical: 6),
                          child: Row(
                            children: [
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      '${isKn ? 'ಒಟ್ಟು ಒಪ್ಪಂದ:' : 'Lifetime Agreed:'} ${formatInrFromPaise(((_buildingSummary!['totals'] as Map<String, dynamic>)['totalContractedPaise'] as num?)?.toInt() ?? 0)}',
                                      style: const TextStyle(
                                        fontWeight: FontWeight.w600,
                                        fontFeatures: [
                                          FontFeature.tabularFigures(),
                                        ],
                                      ),
                                    ),
                                    const SizedBox(height: 4),
                                    Text(
                                      '${isKn ? 'ಒಟ್ಟು ಬಾಕಿ:' : 'Lifetime Due:'} ${formatInrFromPaise(((_buildingSummary!['totals'] as Map<String, dynamic>)['totalOutstandingPaise'] as num?)?.toInt() ?? 0)}',
                                      style: TextStyle(
                                        color: cs.onSurface.withValues(
                                          alpha: 0.72,
                                        ),
                                        fontFeatures: const [
                                          FontFeature.tabularFigures(),
                                        ],
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                              QrImageView(
                                data:
                                    'https://gahariel.gahariel-api.workers.dev/app/contractor/projects/${widget.projectId}/passport',
                                size: 80,
                                backgroundColor: SunlitColors.alabaster,
                              ),
                            ],
                          ),
                        ),

                      editorialSectionHeader(
                        '05',
                        isKn ? 'ವಾರಂಟಿ ಮತ್ತು ದೋಷ ದಾಖಲೆ' : 'Warranty & Defects',
                        trailing: TextButton(
                          onPressed: _recordWarrantyDefect,
                          child: Text(isKn ? '+ ಸೇರಿಸಿ' : '+ Record'),
                        ),
                      ),
                      ...warrantyList.whereType<Map<String, dynamic>>().map(
                        (w) => ListTile(
                          contentPadding: EdgeInsets.zero,
                          title: Text(
                            w['description'] as String? ?? '',
                            style: const TextStyle(fontWeight: FontWeight.w600),
                          ),
                          subtitle: Text(
                            '${isKn ? 'ವೆಚ್ಚ' : 'Cost'}: ${formatInrFromPaise((w['contractor_cost_paise'] as num?)?.toInt() ?? 0)} · ${isKn ? 'ಗ್ರಾಹಕ ಶುಲ್ಕ' : 'Charge'}: ${formatInrFromPaise((w['customer_charge_paise'] as num?)?.toInt() ?? 0)}',
                          ),
                        ),
                      ),

                      editorialSectionHeader(
                        '06',
                        isKn
                            ? 'ಕೆಲಸ ಮತ್ತು ತಪಾಸಣೆಗಳು (${_tasks.length})'
                            : 'Tasks & Inspections (${_tasks.length})',
                        trailing: TextButton(
                          onPressed: _addTask,
                          child: Text(isKn ? '+ ಸೇರಿಸಿ' : '+ Add'),
                        ),
                      ),
                      if (_tasks.isEmpty)
                        Padding(
                          padding: const EdgeInsets.symmetric(vertical: 8),
                          child: Text(
                            isKn
                                ? 'ಇನ್ನೂ ಯಾವುದೇ ಕೆಲಸಗಳನ್ನು ಸೇರಿಸಲಾಗಿಲ್ಲ.'
                                : 'No site tasks added yet.',
                            style: TextStyle(
                              fontSize: 13,
                              color: cs.onSurface.withValues(alpha: 0.6),
                            ),
                          ),
                        )
                      else
                        ..._tasks.map(
                          (t) => ListTile(
                            contentPadding: EdgeInsets.zero,
                            title: Text(
                              t['title'] as String? ?? '',
                              style: const TextStyle(
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                            subtitle: Text(
                              humanizeStatus(
                                (t['status'] as String?) ?? '',
                                locale,
                              ),
                            ),
                          ),
                        ),
                    ],
                  ),
                ),
                if (_loading && _hasLoadedOnce)
                  const Positioned(
                    top: 0,
                    left: 0,
                    right: 0,
                    child: LinearProgressIndicator(minHeight: 2),
                  ),
              ],
            ),
    );
  }
}
