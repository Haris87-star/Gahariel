import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/auth/auth_helpers.dart';
import '../../core/i18n/app_strings.dart';
import '../../core/network/api_client.dart';
import '../../core/providers/app_providers.dart';
import '../../core/theme/gahariel_theme.dart';
import '../../core/ui/reference_b_dossier.dart';
import '../../core/ui/site_camera_sheet.dart';
import '../../core/ui/site_material_requests_card.dart';
import '../../core/ui/state_views.dart';
import '../../core/ui/theme_mode_button.dart';
import '../../core/voice/global_mic_assistant.dart';
import '../contractor/attendance_sheet.dart';
import 'role_shell.dart';

List<Widget> _buildWorkspaceAppBarActions(
  BuildContext context,
  WidgetRef ref, {
  required bool isKn,
  required GaharielTokens tokens,
}) {
  return [
    const GaharielThemeModeButton(),
    TextButton(
      onPressed: () =>
          ref.read(localeProvider.notifier).state = isKn
              ? AppLocale.en
              : AppLocale.kn,
      child: Text(
        isKn ? 'EN' : 'ಕನ್ನಡ',
        style: TextStyle(color: tokens.accent, fontWeight: FontWeight.w700),
      ),
    ),
    IconButton(
      tooltip: isKn ? 'ಕಾರ್ಯಕ್ಷೇತ್ರ ಹಬ್' : 'Workspace Hub',
      onPressed: () => context.go('/app'),
      icon: const Icon(Icons.apps_outlined),
    ),
  ];
}

Widget _sectionEyebrow(
  String text,
  GaharielTokens tokens,
  TextTheme tt,
) {
  return Padding(
    padding: const EdgeInsets.only(top: 18, bottom: 8),
    child: Row(
      children: [
        Text(
          text.toUpperCase(),
          style: tt.labelSmall?.copyWith(
            color: tokens.textSecondary,
            letterSpacing: 1.4,
            fontWeight: FontWeight.w800,
          ),
        ),
        const SizedBox(width: 10),
        Expanded(child: Divider(height: 1, color: tokens.hairline)),
      ],
    ),
  );
}

class CustomerWorkspaceScreen extends ConsumerStatefulWidget {
  const CustomerWorkspaceScreen({super.key});

  @override
  ConsumerState<CustomerWorkspaceScreen> createState() =>
      _CustomerWorkspaceScreenState();
}

class _CustomerWorkspaceScreenState
    extends ConsumerState<CustomerWorkspaceScreen> {
  bool _loading = true;
  String? _error;
  List<Map<String, dynamic>> _projects = const [];
  Map<String, dynamic>? _lifecycle;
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
      final resp = await api.get('/api/v1/customer/overview');
      final projects = ((resp['projects'] as List<dynamic>?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .toList();
      Map<String, dynamic>? lc;
      List<Map<String, dynamic>> media = const [];
      if (projects.isNotEmpty) {
        final pid = projects.first['id'] as String;
        lc = await api.get('/api/v1/projects/$pid/lifecycle');
        try {
          final mResp = await api.get('/api/v1/projects/$pid/media');
          media = ((mResp['media'] as List<dynamic>?) ?? const [])
              .whereType<Map<String, dynamic>>()
              .toList();
        } catch (_) {}
      }
      if (mounted) {
        setState(() {
          _projects = projects;
          _lifecycle = lc;
          _media = media;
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
    final locale = ref.watch(localeProvider);
    final isKn = locale == AppLocale.kn;
    final tokens = context.gTokens;
    final tt = Theme.of(context).textTheme;
    final states = _lifecycle?['states'] as Map<String, dynamic>?;
    final lcProj = _lifecycle?['project'] as Map<String, dynamic>?;

    return Scaffold(
      appBar: AppBar(
        title: Text(isKn ? 'ಮನೆ ಮಾಲೀಕರ ವಿಭಾಗ' : 'Customer Portal'),
        actions: _buildWorkspaceAppBarActions(
          context,
          ref,
          isKn: isKn,
          tokens: tokens,
        ),
      ),
      body: SafeArea(
        child: _loading
            ? ListView(
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 32),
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
                child: ListView(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 32),
                  children: [
                    Builder(
                      builder: (_) {
                        final firstProj = _projects.isNotEmpty
                            ? _projects.first
                            : null;
                        String? coverUrl =
                            (firstProj?['coverPhotoUrl'] ??
                                    firstProj?['cover_photo_url'])
                                as String?;
                        if (coverUrl == null || coverUrl.isEmpty) {
                          for (final m in _media) {
                            if (m['category'] == 'site_cover') {
                              coverUrl = m['url']?.toString();
                              break;
                            }
                          }
                        }
                        return ReferenceBProjectBanner(
                          showDefaultPhoto: false,
                          backgroundWidget:
                              (coverUrl != null && coverUrl.isNotEmpty)
                              ? AuthenticatedSitePhoto(mediaUrl: coverUrl)
                              : null,
                          code: isKn
                              ? 'ಮನೆ ಮಾಲೀಕರ ಪೋರ್ಟಲ್'
                              : 'CUSTOMER PORTAL',
                          title: firstProj != null
                              ? (firstProj['name'] as String? ?? 'Gahariel')
                              : (isKn ? 'ಗಹಾರಿಯೆಲ್ ಸೈಟ್' : 'Gahariel Site'),
                          subtitle: isKn
                              ? 'ಪ್ರಗತಿ, ಹಂತಗಳು ಮತ್ತು ಹಸ್ತಾಂತರ'
                              : 'Site progress, milestones & handover',
                          actionLabel: isKn ? 'ರಿಫ್ರೆಶ್' : 'Refresh',
                          onTap: _load,
                        );
                      },
                    ),
                    _sectionEyebrow(
                      isKn ? 'ನಿಮ್ಮ ಸೈಟ್‌ಗಳು' : 'Assigned Sites',
                      tokens,
                      tt,
                    ),
                    if (_projects.isEmpty)
                      GaharielEmptyState(
                        icon: Icons.home_work_outlined,
                        title: isKn
                            ? 'ಯಾವುದೇ ಸೈಟ್‌ಗಳಿಲ್ಲ'
                            : 'No assigned customer sites',
                      )
                    else
                      ..._projects.asMap().entries.map((entry) {
                        final idx = entry.key;
                        final p = entry.value;
                        final status = p['status'] as String? ?? '';
                        final handover =
                            states?['customerHandover'] as String? ?? '';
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
                                    width: 30,
                                    child: Text(
                                      (idx + 1).toString().padLeft(2, '0'),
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
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          p['name'] as String? ?? '',
                                          style: tt.titleMedium?.copyWith(
                                            color: tokens.textPrimary,
                                          ),
                                        ),
                                        const SizedBox(height: 3),
                                        Text(
                                          [
                                            if (status.isNotEmpty)
                                              humanizeStatus(status, locale),
                                            if (handover.isNotEmpty)
                                              humanizeStatus(handover, locale),
                                          ].join(' · '),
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
                            Divider(height: 1, color: tokens.hairline),
                          ],
                        );
                      }),
                    if (states != null &&
                        states['physicalConstruction'] == 'completed' &&
                        states['customerHandover'] != 'customer_acknowledged' &&
                        lcProj != null)
                      Padding(
                        padding: const EdgeInsets.only(top: 16),
                        child: ElevatedButton.icon(
                          style: ElevatedButton.styleFrom(
                            minimumSize: const Size.fromHeight(50),
                          ),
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
                    if (_projects.isNotEmpty) ...[
                      _sectionEyebrow(
                        isKn
                            ? 'ಸೈಟ್ ಪ್ರಗತಿ ಫೋಟೋಗಳು (${_media.length})'
                            : 'Site Progress Photos (${_media.length})',
                        tokens,
                        tt,
                      ),
                      if (_media.isEmpty)
                        Text(
                          isKn
                              ? 'ಗುತ್ತಿಗೆದಾರರು ಸೈಟ್ ಫೋಟೋಗಳನ್ನು ಅಪ್‌ಲೋಡ್ ಮಾಡಿದಾಗ ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತವೆ.'
                              : 'Progress photos uploaded by your contractor will appear here.',
                          style: tt.bodySmall?.copyWith(
                            color: tokens.textSecondary,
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
                              onTap: () => showSitePhotoLightbox(
                                context,
                                media: item,
                                canDelete: false,
                              ),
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
                        projectId: _projects.first['id'].toString(),
                        projectName: _projects.first['name'] as String?,
                        mode: 'customer',
                        onMutated: _load,
                      ),
                    ],
                  ],
                ),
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
  List<Map<String, dynamic>> _supervisorWorkers = const [];
  List<Map<String, dynamic>> _supplierPos = const [];
  String? _busyShiftId;

  bool get _isSupervisorOrManager =>
      widget.roleCode == 'supervisor_engineer' ||
      widget.roleCode == 'contractor_manager';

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
      List<Map<String, dynamic>> workers = const [];
      List<Map<String, dynamic>> supplierPos = const [];
      if (_isSupervisorOrManager) {
        try {
          final wResp = await api.get('/api/v1/workers');
          workers = ((wResp['workers'] as List<dynamic>?) ?? const [])
              .whereType<Map<String, dynamic>>()
              .toList();
        } catch (_) {
          // Workers endpoint is optional here; supervisor can still browse sites.
        }
      }
      if (widget.roleCode == 'supplier') {
        try {
          final poResp = await api.get('/api/v1/purchase-orders');
          supplierPos =
              ((poResp['purchaseOrders'] as List<dynamic>?) ?? const [])
                  .whereType<Map<String, dynamic>>()
                  .toList();
        } catch (_) {}
      }
      if (mounted) {
        setState(() {
          _data = resp;
          _supervisorWorkers = workers;
          _supplierPos = supplierPos;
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

  Future<void> _acknowledgeShift(
    Map<String, dynamic> shift,
    String decision,
  ) async {
    final shiftId = shift['id'] as String?;
    final version = (shift['version'] as num?)?.toInt();
    if (shiftId == null || version == null) return;
    final isKn = ref.read(localeProvider) == AppLocale.kn;

    setState(() => _busyShiftId = shiftId);
    try {
      await ref
          .read(apiClientProvider)
          .post(
            '/api/v1/shifts/$shiftId/acknowledge',
            body: {'expectedVersion': version, 'decision': decision},
          );
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            decision == 'acknowledged'
                ? (isKn ? 'ಪಾಳಿಯನ್ನು ಒಪ್ಪಲಾಗಿದೆ' : 'Shift acknowledged')
                : (isKn ? 'ಪಾಳಿಯನ್ನು ತಿರಸ್ಕರಿಸಲಾಗಿದೆ' : 'Shift declined'),
          ),
        ),
      );
      await _load();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e is ApiException ? e.message : e.toString())),
      );
    } finally {
      if (mounted) setState(() => _busyShiftId = null);
    }
  }

  Future<void> _openQuickAttendance(List<Map<String, dynamic>> projects) async {
    if (projects.isEmpty || _supervisorWorkers.isEmpty) {
      context.go('/app/contractor');
      return;
    }
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (_) => AttendanceSheet(
        projects: projects,
        workers: _supervisorWorkers,
        onSaved: _load,
      ),
    );
  }

  List<Widget> _buildRoleCards(
    BuildContext context,
    AppLocale locale,
    GaharielTokens tokens,
    TextTheme tt,
  ) {
    final isKn = locale == AppLocale.kn;
    final cards = <Widget>[];

    if (_isSupervisorOrManager) {
      final projects = ((_data['projects'] as List<dynamic>?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .toList();
      final activeSites = projects.where(isProjectActive).toList();
      final completedSites = projects
          .where((p) => !isProjectActive(p))
          .toList();

      cards.add(
        Row(
          children: [
            Expanded(
              child: ElevatedButton.icon(
                style: ElevatedButton.styleFrom(
                  minimumSize: const Size.fromHeight(50),
                ),
                onPressed: () => _openQuickAttendance(projects),
                icon: const Icon(Icons.fact_check_outlined, size: 19),
                label: Text(
                  isKn ? 'ಹಾಜರಾತಿ ದಾಖಲಿಸಿ' : 'Mark Attendance',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: OutlinedButton.icon(
                style: OutlinedButton.styleFrom(
                  minimumSize: const Size.fromHeight(50),
                ),
                onPressed: () => context.go('/app/contractor'),
                icon: const Icon(Icons.engineering_outlined, size: 19),
                label: Text(
                  isKn ? 'ಪೂರ್ಣ ಕಾರ್ಯಸ್ಥಳ' : 'Operations',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
              ),
            ),
          ],
        ),
      );

      cards.add(const SizedBox(height: 14));
      cards.add(
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
          decoration: BoxDecoration(
            color: tokens.surfaceRaised,
            borderRadius: BorderRadius.circular(10),
            border: Border.all(color: tokens.hairline),
          ),
          child: Row(
            children: [
              _MetricColumn(
                label: isKn ? 'ಸಕ್ರಿಯ ಸೈಟ್‌ಗಳು' : 'Active Sites',
                value: '${activeSites.length}',
                valueColor: tokens.accent,
                tokens: tokens,
                tt: tt,
              ),
              Container(width: 1, height: 28, color: tokens.hairline),
              _MetricColumn(
                label: isKn ? 'ಪೂರ್ಣಗೊಂಡ ಸೈಟ್‌ಗಳು' : 'Completed',
                value: '${completedSites.length}',
                valueColor: tokens.success,
                tokens: tokens,
                tt: tt,
              ),
            ],
          ),
        ),
      );

      if (projects.isEmpty) {
        cards.add(
          Padding(
            padding: const EdgeInsets.only(top: 12),
            child: GaharielEmptyState(
              icon: Icons.domain_disabled_outlined,
              title: isKn ? 'ಯಾವುದೇ ಸೈಟ್‌ಗಳು ನಿಯೋಜನೆಯಾಗಿಲ್ಲ' : 'No assigned sites',
              subtitle: isKn
                  ? 'ಸೈಟ್ ನಿಯೋಜನೆಗಾಗಿ ಗುತ್ತಿಗೆದಾರರನ್ನು ಸಂಪರ್ಕಿಸಿ.'
                  : 'Ask your contractor owner to assign you to an active site.',
            ),
          ),
        );
        return cards;
      }

      void addSiteSection(String title, List<Map<String, dynamic>> list) {
        if (list.isEmpty) return;
        cards.add(_sectionEyebrow(title, tokens, tt));
        for (var i = 0; i < list.length; i++) {
          final p = list[i];
          final isActive = isProjectActive(p);
          final statusColor = isActive ? tokens.accent : tokens.success;
          final code = p['code'] as String? ?? '';
          final city = p['city'] as String? ?? '';
          cards.add(
            Column(
              children: [
                InkWell(
                  onTap: () =>
                      context.push('/app/contractor/projects/${p['id']}'),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(
                      vertical: 14,
                      horizontal: 4,
                    ),
                    child: Row(
                      children: [
                        SizedBox(
                          width: 30,
                          child: Text(
                            (i + 1).toString().padLeft(2, '0'),
                            style: tt.bodySmall?.copyWith(
                              color: statusColor,
                              fontWeight: FontWeight.w700,
                              fontFeatures: const [FontFeature.tabularFigures()],
                            ),
                          ),
                        ),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                p['name'] as String? ?? 'Site',
                                style: tt.titleMedium?.copyWith(
                                  color: tokens.textPrimary,
                                ),
                              ),
                              const SizedBox(height: 3),
                              Text(
                                [
                                  if (code.isNotEmpty) code,
                                  if (city.isNotEmpty) city,
                                  humanizeStatus(
                                    p['status'] as String? ?? 'active',
                                    locale,
                                  ),
                                ].join(' · '),
                                style: tt.bodySmall?.copyWith(
                                  color: tokens.textSecondary,
                                ),
                              ),
                            ],
                          ),
                        ),
                        if (isActive)
                          IconButton(
                            tooltip: isKn
                                ? 'ಸೈಟ್ ಫೋಟೋ ತೆಗೆಯಿರಿ'
                                : 'Take Site Photo',
                            onPressed: () async {
                              final res = await showSiteCameraSheet(
                                context,
                                projectId: p['id'].toString(),
                                projectName: p['name'] as String? ?? 'Site',
                              );
                              if (res != null && mounted) {
                                await _load();
                              }
                            },
                            icon: Icon(
                              Icons.camera_alt_outlined,
                              color: tokens.accent,
                            ),
                          ),
                        Icon(
                          Icons.chevron_right_rounded,
                          color: tokens.textSecondary,
                        ),
                      ],
                    ),
                  ),
                ),
                Divider(height: 1, color: tokens.hairline),
              ],
            ),
          );
        }
      }

      addSiteSection(isKn ? 'ಸಕ್ರಿಯ ಸೈಟ್‌ಗಳು' : 'Active Sites', activeSites);
      addSiteSection(
        isKn ? 'ಪೂರ್ಣಗೊಂಡ ಸೈಟ್‌ಗಳು' : 'Completed Sites',
        completedSites,
      );
      if (activeSites.isNotEmpty) {
        cards.add(const SizedBox(height: 16));
        cards.add(
          SiteMaterialRequestsCard(
            projectId: activeSites.first['id'].toString(),
            projectName: activeSites.first['name'] as String?,
            mode: 'supervisor',
            onMutated: _load,
          ),
        );
      }
      return cards;
    }

    if (widget.roleCode == 'worker_subcontractor') {
      final profile = _data['linkedProfile'] as Map<String, dynamic>?;
      final wages = _data['wageSummary'] as Map<String, dynamic>?;
      final shifts = ((_data['shifts'] as List<dynamic>?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .toList();
      final attendance = ((_data['attendance'] as List<dynamic>?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .toList();
      final settlements =
          ((_data['settlements'] as List<dynamic>?) ?? const [])
              .whereType<Map<String, dynamic>>()
              .toList();

      final outstandingPaise =
          (wages?['outstandingWagesPaise'] as num?)?.toInt() ??
          (wages?['netPayablePaise'] as num?)?.toInt();
      final earnedPaise = (wages?['earnedWagesPaise'] as num?)?.toInt();
      final paidPaise = (wages?['paidTotalPaise'] as num?)?.toInt();
      final advancePaise = (wages?['unadjustedAdvancePaise'] as num?)?.toInt();
      final dailyRatePaise = (profile?['dailyRatePaise'] as num?)?.toInt();

      cards.add(
        Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: tokens.surfaceRaised,
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: tokens.accent.withValues(alpha: 0.45)),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      (isKn ? 'ಬಾಕಿ ಕೂಲಿ' : 'BALANCE DUE').toUpperCase(),
                      style: tt.labelSmall?.copyWith(
                        color: tokens.accent,
                        letterSpacing: 1.3,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                  ),
                  if (dailyRatePaise != null)
                    Text(
                      '${formatInrFromPaise(dailyRatePaise)} / ${isKn ? 'ದಿನ' : 'day'}',
                      style: tt.bodySmall?.copyWith(
                        color: tokens.textSecondary,
                        fontWeight: FontWeight.w600,
                        fontFeatures: const [FontFeature.tabularFigures()],
                      ),
                    ),
                ],
              ),
              const SizedBox(height: 6),
              Text(
                formatOptionalInrFromPaise(outstandingPaise),
                style: tt.headlineMedium?.copyWith(
                  color: tokens.textPrimary,
                  fontWeight: FontWeight.w700,
                  fontFeatures: const [FontFeature.tabularFigures()],
                ),
              ),
              if (profile != null) ...[
                const SizedBox(height: 6),
                Wrap(
                  spacing: 8,
                  runSpacing: 6,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    Text(
                      profile['displayName']?.toString() ?? '',
                      style: tt.bodySmall?.copyWith(
                        color: tokens.textSecondary,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    Builder(
                      builder: (_) {
                        final tradeLabel = formatWorkerTradeDisplay(
                          (profile['tradeCode'] ??
                                  profile['trade_code'] ??
                                  profile['tradeType'])
                              as String?,
                          (profile['customTradeLabel'] ??
                                  profile['custom_trade_label'])
                              as String?,
                          locale,
                        );
                        if (tradeLabel.isEmpty) return const SizedBox.shrink();
                        return Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 8,
                            vertical: 3,
                          ),
                          decoration: BoxDecoration(
                            color: tokens.accentMuted,
                            borderRadius: BorderRadius.circular(6),
                          ),
                          child: Text(
                            tradeLabel,
                            style: TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w700,
                              color: tokens.accent,
                            ),
                          ),
                        );
                      },
                    ),
                  ],
                ),
              ],
              const SizedBox(height: 14),
              Divider(height: 1, color: tokens.hairline),
              const SizedBox(height: 12),
              Row(
                children: [
                  _MetricColumn(
                    label: isKn ? 'ಗಳಿಸಿದ್ದು' : 'Earned',
                    value: formatOptionalInrFromPaise(earnedPaise),
                    valueColor: tokens.textPrimary,
                    tokens: tokens,
                    tt: tt,
                  ),
                  _MetricColumn(
                    label: isKn ? 'ಪಾವತಿ' : 'Paid',
                    value: formatOptionalInrFromPaise(paidPaise),
                    valueColor: tokens.success,
                    tokens: tokens,
                    tt: tt,
                  ),
                  _MetricColumn(
                    label: isKn ? 'ಮುಂಗಡ' : 'Advance',
                    value: formatOptionalInrFromPaise(advancePaise),
                    valueColor: tokens.warning,
                    tokens: tokens,
                    tt: tt,
                  ),
                ],
              ),
            ],
          ),
        ),
      );

      if (profile == null && shifts.isEmpty && attendance.isEmpty) {
        cards.add(
          Padding(
            padding: const EdgeInsets.only(top: 12),
            child: GaharielEmptyState(
              icon: Icons.badge_outlined,
              title: isKn
                  ? 'ಕಾರ್ಮಿಕರ ಪ್ರೊಫೈಲ್ ಲಿಂಕ್ ಆಗಿಲ್ಲ'
                  : 'Worker profile not linked yet',
              subtitle: isKn
                  ? 'ನಿಮ್ಮ ಫೋನ್/ಖಾತೆಯನ್ನು ಲಿಂಕ್ ಮಾಡಲು ಗುತ್ತಿಗೆದಾರರನ್ನು ಸಂಪರ್ಕಿಸಿ.'
                  : 'Ask your contractor to link your worker profile to see shifts and daily attendance.',
            ),
          ),
        );
        return cards;
      }

      if (shifts.isNotEmpty) {
        cards.add(
          _sectionEyebrow(isKn ? 'ನಿಯೋಜಿತ ಪಾಳಿಗಳು' : 'Assigned Shifts', tokens, tt),
        );
        for (final s in shifts) {
          final ackStatus = s['worker_ack_status'] as String? ?? 'pending';
          final isPending = ackStatus == 'pending';
          final isBusy = _busyShiftId == s['id'];
          cards.add(
            Container(
              margin: const EdgeInsets.only(bottom: 10),
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: tokens.surfaceRaised,
                borderRadius: BorderRadius.circular(10),
                border: Border.all(
                  color: isPending ? tokens.accent : tokens.hairline,
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          s['project_name'] as String? ?? 'Site',
                          style: tt.titleMedium?.copyWith(
                            color: tokens.textPrimary,
                          ),
                        ),
                      ),
                      Text(
                        humanizeStatus(ackStatus, locale),
                        style: tt.labelSmall?.copyWith(
                          color: isPending ? tokens.warning : tokens.success,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 4),
                  Text(
                    '${s['scheduled_date'] ?? ''} · ${humanizeStatus(s['shift_type'] as String? ?? '', locale)}',
                    style: tt.bodySmall?.copyWith(color: tokens.textSecondary),
                  ),
                  if ((s['work_description'] as String? ?? '').isNotEmpty) ...[
                    const SizedBox(height: 4),
                    Text(
                      s['work_description'] as String,
                      style: tt.bodySmall?.copyWith(color: tokens.textPrimary),
                    ),
                  ],
                  if (isPending) ...[
                    const SizedBox(height: 12),
                    Row(
                      children: [
                        Expanded(
                          child: ElevatedButton.icon(
                            style: ElevatedButton.styleFrom(
                              minimumSize: const Size.fromHeight(48),
                            ),
                            onPressed: isBusy
                                ? null
                                : () => _acknowledgeShift(s, 'acknowledged'),
                            icon: const Icon(Icons.check_rounded, size: 18),
                            label: Text(isKn ? 'ಒಪ್ಪಿ' : 'Accept'),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: OutlinedButton.icon(
                            style: OutlinedButton.styleFrom(
                              minimumSize: const Size.fromHeight(48),
                            ),
                            onPressed: isBusy
                                ? null
                                : () => _acknowledgeShift(s, 'declined'),
                            icon: const Icon(Icons.close_rounded, size: 18),
                            label: Text(isKn ? 'ತಿರಸ್ಕರಿಸಿ' : 'Decline'),
                          ),
                        ),
                      ],
                    ),
                  ],
                ],
              ),
            ),
          );
        }
      }

      if (attendance.isNotEmpty) {
        cards.add(
          _sectionEyebrow(
            isKn ? 'ಇತ್ತೀಚಿನ ಹಾಜರಾತಿ' : 'Recent Attendance',
            tokens,
            tt,
          ),
        );
        for (final a in attendance.take(8)) {
          final accrued = (a['wage_accrued_paise'] as num?)?.toInt();
          cards.add(
            Column(
              children: [
                Padding(
                  padding: const EdgeInsets.symmetric(
                    vertical: 12,
                    horizontal: 4,
                  ),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              a['project_name'] as String? ?? 'Site',
                              style: tt.titleSmall?.copyWith(
                                color: tokens.textPrimary,
                              ),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              '${a['work_date'] ?? ''} · ${humanizeStatus(a['attendance_status'] as String? ?? '', locale)}',
                              style: tt.bodySmall?.copyWith(
                                color: tokens.textSecondary,
                              ),
                            ),
                          ],
                        ),
                      ),
                      Text(
                        formatOptionalInrFromPaise(accrued),
                        style: tt.titleSmall?.copyWith(
                          color: tokens.accent,
                          fontFeatures: const [FontFeature.tabularFigures()],
                        ),
                      ),
                    ],
                  ),
                ),
                Divider(height: 1, color: tokens.hairline),
              ],
            ),
          );
        }
      }

      if (settlements.isNotEmpty) {
        cards.add(
          _sectionEyebrow(
            isKn ? 'ವಾರದ ಇತ್ಯರ್ಥಗಳು' : 'Weekly Settlements',
            tokens,
            tt,
          ),
        );
        for (final st in settlements.take(5)) {
          final payout = (st['payout_paise'] as num?)?.toInt();
          cards.add(
            Column(
              children: [
                Padding(
                  padding: const EdgeInsets.symmetric(
                    vertical: 12,
                    horizontal: 4,
                  ),
                  child: Row(
                    children: [
                      Expanded(
                        child: Text(
                          '${st['period_start_date'] ?? ''} → ${st['period_end_date'] ?? ''}',
                          style: tt.bodyMedium?.copyWith(
                            color: tokens.textPrimary,
                          ),
                        ),
                      ),
                      Text(
                        formatOptionalInrFromPaise(payout),
                        style: tt.titleSmall?.copyWith(
                          color: tokens.success,
                          fontFeatures: const [FontFeature.tabularFigures()],
                        ),
                      ),
                    ],
                  ),
                ),
                Divider(height: 1, color: tokens.hairline),
              ],
            ),
          );
        }
      }

      return cards;
    }

    if (widget.roleCode == 'accountant') {
      final stmt = _data['statement'] as Map<String, dynamic>?;
      cards.add(
        Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: tokens.surfaceRaised,
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: tokens.hairline),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                (isKn ? 'ಲೆಕ್ಕಪರಿಶೋಧಕ ವಾರದ ಸಾರಾಂಶ' : 'ACCOUNTANT WEEKLY SUMMARY')
                    .toUpperCase(),
                style: tt.labelSmall?.copyWith(
                  color: tokens.accent,
                  fontWeight: FontWeight.w800,
                  letterSpacing: 1.2,
                ),
              ),
              const SizedBox(height: 12),
              _LedgerKeyValueRow(
                label: isKn ? 'ಗ್ರಾಹಕ ಹಣ' : 'Customer Receipts',
                value: formatOptionalInrFromPaise(
                  (stmt?['customerInflowPaise'] as num?)?.toInt(),
                ),
                valueColor: tokens.success,
                tokens: tokens,
                tt: tt,
              ),
              _LedgerKeyValueRow(
                label: isKn ? 'ನಗದು ವೆಚ್ಚ' : 'Total Outflow',
                value: formatOptionalInrFromPaise(
                  (stmt?['totalConstructionCashOutflowPaise'] as num?)?.toInt(),
                ),
                valueColor: tokens.textPrimary,
                tokens: tokens,
                tt: tt,
              ),
              _LedgerKeyValueRow(
                label: isKn ? 'ನಿವ್ವಳ ನಗದು ಹರಿವು' : 'Net Cashflow',
                value: formatOptionalInrFromPaise(
                  (stmt?['netConstructionCashflowPaise'] as num?)?.toInt(),
                ),
                valueColor: tokens.accent,
                tokens: tokens,
                tt: tt,
              ),
            ],
          ),
        ),
      );
      cards.add(
        Padding(
          padding: const EdgeInsets.only(top: 14),
          child: ElevatedButton.icon(
            style: ElevatedButton.styleFrom(
              minimumSize: const Size.fromHeight(50),
            ),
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

    if (widget.roleCode == 'supplier') {
      final suppliers = ((_data['suppliers'] as List<dynamic>?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .toList();
      if (_supplierPos.isNotEmpty) {
        cards.add(
          _sectionEyebrow(
            isKn
                ? 'ನಿಯೋಜಿತ ಖರೀದಿ ಆದೇಶಗಳು (${_supplierPos.length})'
                : 'Assigned Purchase Orders (${_supplierPos.length})',
            tokens,
            tt,
          ),
        );
        for (final po in _supplierPos) {
          final poNumber =
              (po['po_number'] ?? po['poNumber'] ?? 'PO').toString();
          final siteName =
              (po['project_name'] ?? po['projectName'] ?? 'Site').toString();
          final projectId =
              (po['project_id'] ?? po['projectId'] ?? '').toString();
          final poId = (po['id'] ?? '').toString();
          final poStatus = (po['status'] ?? 'issued').toString();

          cards.add(
            Container(
              margin: const EdgeInsets.only(bottom: 10),
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: tokens.surfaceRaised,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: tokens.hairline),
              ),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          poNumber,
                          style: tt.titleSmall?.copyWith(
                            fontWeight: FontWeight.w700,
                            color: tokens.textPrimary,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          '$siteName · ${humanizeStatus(poStatus, locale)}',
                          style: tt.bodySmall?.copyWith(
                            color: tokens.textSecondary,
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 8),
                  if (projectId.isNotEmpty)
                    FilledButton.icon(
                      onPressed: () async {
                        final res = await showSiteCameraSheet(
                          context,
                          projectId: projectId,
                          projectName: siteName,
                          allowedCategories: const [
                            SiteMediaCategory.deliveryChallan,
                          ],
                          initialCategory: SiteMediaCategory.deliveryChallan,
                          entityId: poId.isNotEmpty ? poId : null,
                        );
                        if (res != null && mounted) {
                          await _load();
                        }
                      },
                      style: FilledButton.styleFrom(
                        backgroundColor: tokens.accent,
                        foregroundColor: tokens.accentForeground,
                      ),
                      icon: const Icon(Icons.camera_alt_rounded, size: 16),
                      label: Text(isKn ? 'ಚಲನ್ ಫೋಟೋ' : 'Snap Challan'),
                    ),
                ],
              ),
            ),
          );
        }
      }
      if (suppliers.isEmpty && _supplierPos.isEmpty) {
        cards.add(
          GaharielEmptyState(
            icon: Icons.local_shipping_outlined,
            title: isKn
                ? 'ಯಾವುದೇ ಸಪ್ಲೈಯರ್ ದಾಖಲೆಗಳಿಲ್ಲ'
                : 'No supplier records linked yet',
          ),
        );
      } else if (suppliers.isNotEmpty) {
        cards.add(
          _sectionEyebrow(
            isKn ? 'ಸಪ್ಲೈಯರ್ ಖಾತೆಗಳು' : 'Supplier Accounts',
            tokens,
            tt,
          ),
        );
        for (final s in suppliers) {
          cards.add(
            Column(
              children: [
                Padding(
                  padding: const EdgeInsets.symmetric(
                    vertical: 14,
                    horizontal: 4,
                  ),
                  child: Row(
                    children: [
                      Expanded(
                        child: Text(
                          s['displayName'] as String? ?? 'Supplier',
                          style: tt.titleMedium?.copyWith(
                            color: tokens.textPrimary,
                          ),
                        ),
                      ),
                      Text(
                        formatOptionalInrFromPaise(
                          (s['outstandingBalancePaise'] as num?)?.toInt(),
                        ),
                        style: tt.titleSmall?.copyWith(
                          color: tokens.accent,
                          fontFeatures: const [FontFeature.tabularFigures()],
                        ),
                      ),
                    ],
                  ),
                ),
                Divider(height: 1, color: tokens.hairline),
              ],
            ),
          );
        }
      }
      return cards;
    }

    for (final e in _data.entries) {
      final valueText = e.value is Map || e.value is List
          ? '${e.value is List ? (e.value as List).length : (e.value as Map).length}'
          : e.value.toString();
      cards.add(
        Column(
          children: [
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 14, horizontal: 4),
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      humanizeStatus(e.key, locale),
                      style: tt.titleSmall?.copyWith(color: tokens.textPrimary),
                    ),
                  ),
                  Text(
                    valueText,
                    style: tt.bodyMedium?.copyWith(
                      color: tokens.accent,
                      fontWeight: FontWeight.w600,
                      fontFeatures: const [FontFeature.tabularFigures()],
                    ),
                  ),
                ],
              ),
            ),
            Divider(height: 1, color: tokens.hairline),
          ],
        ),
      );
    }
    return cards;
  }

  @override
  Widget build(BuildContext context) {
    final locale = ref.watch(localeProvider);
    final isKn = locale == AppLocale.kn;
    final tokens = context.gTokens;
    final tt = Theme.of(context).textTheme;
    return Scaffold(
      appBar: AppBar(
        title: Text(
          '${isKn ? 'ಗಹಾರಿಯೆಲ್' : 'Gahariel'} · ${humanizeStatus(widget.roleCode, locale)}',
        ),
        actions: _buildWorkspaceAppBarActions(
          context,
          ref,
          isKn: isKn,
          tokens: tokens,
        ),
      ),
      body: SafeArea(
        child: _loading
            ? ListView(
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 32),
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
            : RoleShell(
                roleCode: widget.roleCode,
                micLabel: isKn ? 'ಧ್ವನಿ' : 'Voice',
                onMicPressed: _isSupervisorOrManager
                    ? () => showGlobalVoiceAssistantSheet(
                        context,
                        projects: ((_data['projects'] as List<dynamic>?) ??
                                const [])
                            .whereType<Map<String, dynamic>>()
                            .toList(),
                        workers: _supervisorWorkers,
                        onMutated: _load,
                        onOpenExpenses: () => context.go('/app/contractor'),
                        onOpenTeam: () => context.push('/app/contractor/team'),
                      )
                    : null,
                child: RefreshIndicator(
                  onRefresh: _load,
                  child: ListView(
                    padding: const EdgeInsets.fromLTRB(16, 12, 16, 32),
                    children: [
                      ReferenceBProjectBanner(
                        showDefaultPhoto: false,
                        code: isKn
                            ? 'ಗಹಾರಿಯೆಲ್ ಪರಿಸರ ವ್ಯವಸ್ಥೆ'
                            : 'GAHARIEL ECOSYSTEM',
                        title: humanizeStatus(widget.roleCode, locale),
                        subtitle: isKn
                            ? 'ಪಾತ್ರ-ಆಧಾರಿತ ನೇರ ಕಾರ್ಯಕ್ಷೇತ್ರ'
                            : 'Live role-scoped operations & records',
                        actionLabel: isKn ? 'ಹಬ್' : 'Hub',
                        onTap: () => context.go('/app'),
                      ),
                      const SizedBox(height: 14),
                      ..._buildRoleCards(context, locale, tokens, tt),
                    ],
                  ),
                ),
              ),
      ),
    );
  }
}

class _MetricColumn extends StatelessWidget {
  const _MetricColumn({
    required this.label,
    required this.value,
    required this.valueColor,
    required this.tokens,
    required this.tt,
  });

  final String label;
  final String value;
  final Color valueColor;
  final GaharielTokens tokens;
  final TextTheme tt;

  @override
  Widget build(BuildContext context) {
    return Expanded(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            label,
            style: tt.labelSmall?.copyWith(color: tokens.textSecondary),
          ),
          const SizedBox(height: 3),
          Text(
            value,
            style: tt.titleMedium?.copyWith(
              color: valueColor,
              fontWeight: FontWeight.w700,
              fontFeatures: const [FontFeature.tabularFigures()],
            ),
          ),
        ],
      ),
    );
  }
}

class _LedgerKeyValueRow extends StatelessWidget {
  const _LedgerKeyValueRow({
    required this.label,
    required this.value,
    required this.valueColor,
    required this.tokens,
    required this.tt,
  });

  final String label;
  final String value;
  final Color valueColor;
  final GaharielTokens tokens;
  final TextTheme tt;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(
        children: [
          Expanded(
            child: Text(
              label,
              style: tt.bodyMedium?.copyWith(color: tokens.textSecondary),
            ),
          ),
          Text(
            value,
            style: tt.titleSmall?.copyWith(
              color: valueColor,
              fontWeight: FontWeight.w700,
              fontFeatures: const [FontFeature.tabularFigures()],
            ),
          ),
        ],
      ),
    );
  }
}
