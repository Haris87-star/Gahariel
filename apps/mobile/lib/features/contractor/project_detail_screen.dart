import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../../core/i18n/app_strings.dart';
import '../../core/network/api_client.dart';
import '../../core/providers/app_providers.dart';
import '../../core/theme/imperial_noir_theme.dart';

class ProjectDetailScreen extends ConsumerStatefulWidget {
  const ProjectDetailScreen({super.key, required this.projectId});

  final String projectId;

  @override
  ConsumerState<ProjectDetailScreen> createState() =>
      _ProjectDetailScreenState();
}

class _ProjectDetailScreenState extends ConsumerState<ProjectDetailScreen> {
  bool _loading = true;
  String? _error;
  Map<String, dynamic>? _summary;
  Map<String, dynamic>? _lifecycle;
  Map<String, dynamic>? _buildingSummary;
  List<Map<String, dynamic>> _tasks = const [];
  final _picker = ImagePicker();
  String? _localPhotoPath;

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

      if (mounted) {
        setState(() {
          _summary = sum;
          _lifecycle = lc;
          _buildingSummary = bSum;
          _tasks = tasks;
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

  Future<void> _captureSitePhoto() async {
    final file = await _picker.pickImage(
      source: ImageSource.camera,
      imageQuality: 80,
    );
    if (file != null && mounted) {
      setState(() => _localPhotoPath = file.path);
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
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
          ? Center(child: Text(_error!))
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView(
                padding: const EdgeInsets.all(16),
                children: [
                  if (_localPhotoPath != null)
                    Card(
                      child: ListTile(
                        leading: const Icon(
                          Icons.photo,
                          color: ImperialNoirColors.champagneGold,
                        ),
                        title: Text(
                          isKn
                              ? 'ಸ್ಥಳೀಯ ಸೈಟ್ ಫೋಟೋ ಉಳಿಸಲಾಗಿದೆ (ಕ್ಲೌಡ್ ಅಪ್‌ಲೋಡ್ ನಿಷ್ಕ್ರಿಯ)'
                              : 'Site photo saved locally (cloud media deferred)',
                        ),
                        subtitle: Text(_localPhotoPath!),
                      ),
                    ),
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.all(16),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            isKn
                                ? 'ಕಾಮಗಾರಿ, ಹಸ್ತಾಂತರ ಮತ್ತು ಹಣಕಾಸು ಸ್ಥಿತಿ'
                                : 'Construction, Handover & Financial Closure',
                            style: const TextStyle(
                              color: ImperialNoirColors.champagneGold,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          const SizedBox(height: 10),
                          Text(
                            '${isKn ? 'ಕಾಮಗಾರಿ:' : 'Construction:'} ${humanizeStatus((states?['physicalConstruction'] as String?) ?? 'active', locale)}',
                          ),
                          Text(
                            '${isKn ? 'ಹಸ್ತಾಂತರ:' : 'Handover:'} ${humanizeStatus((states?['customerHandover'] as String?) ?? 'not_started', locale)}',
                          ),
                          Text(
                            '${isKn ? 'ಗ್ರಾಹಕ ಬಾಕಿ:' : 'Customer Due:'} ${formatOptionalInrFromPaise((states?['customerOutstandingPaise'] as num?)?.toInt())}',
                          ),
                          const SizedBox(height: 12),
                          if (states?['physicalConstruction'] != 'completed')
                            ElevatedButton.icon(
                              onPressed: _completeConstruction,
                              icon: const Icon(Icons.check_circle_outline),
                              label: Text(
                                isKn
                                    ? 'ಕಾಮಗಾರಿ ಪೂರ್ಣಗೊಳಿಸಿ'
                                    : 'Complete Construction',
                              ),
                            ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.all(16),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            isKn
                                ? 'ಶಾಶ್ವತ ಕಟ್ಟಡ ಗುರುತು (BuildingLife)'
                                : 'Permanent Building Identity (BuildingLife)',
                            style: const TextStyle(
                              color: ImperialNoirColors.champagneGold,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          const SizedBox(height: 8),
                          if (_buildingSummary == null)
                            OutlinedButton(
                              onPressed: _linkBuilding,
                              child: Text(
                                isKn
                                    ? 'ಕಟ್ಟಡ ಗುರುತು ಜೋಡಿಸಿ'
                                    : 'Link Permanent Building Identity',
                              ),
                            )
                          else ...[
                            Text(
                              '${isKn ? 'ಒಟ್ಟು ಒಪ್ಪಂದ:' : 'Lifetime Agreed:'} ${formatInrFromPaise(((_buildingSummary!['totals'] as Map<String, dynamic>)['totalContractedPaise'] as num?)?.toInt() ?? 0)}',
                            ),
                            Text(
                              '${isKn ? 'ಒಟ್ಟು ಬಾಕಿ:' : 'Lifetime Due:'} ${formatInrFromPaise(((_buildingSummary!['totals'] as Map<String, dynamic>)['totalOutstandingPaise'] as num?)?.toInt() ?? 0)}',
                            ),
                            const SizedBox(height: 8),
                            QrImageView(
                              data:
                                  'https://gahariel.gahariel-api.workers.dev/app/contractor/projects/${widget.projectId}/passport',
                              size: 96,
                              backgroundColor: ImperialNoirColors.pearlIvory,
                            ),
                          ],
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.all(16),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Text(
                                isKn
                                    ? 'ವಾರಂಟಿ ಮತ್ತು ದೋಷ ದಾಖಲೆ'
                                    : 'Warranty & Defects',
                                style: const TextStyle(
                                  color: ImperialNoirColors.champagneGold,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                              TextButton(
                                onPressed: _recordWarrantyDefect,
                                child: Text(isKn ? '+ ಸೇರಿಸಿ' : '+ Record'),
                              ),
                            ],
                          ),
                          ...warrantyList.whereType<Map<String, dynamic>>().map(
                            (w) => ListTile(
                              contentPadding: EdgeInsets.zero,
                              title: Text(w['description'] as String? ?? ''),
                              subtitle: Text(
                                '${isKn ? 'ವೆಚ್ಚ' : 'Cost'}: ${formatInrFromPaise((w['contractor_cost_paise'] as num?)?.toInt() ?? 0)} · ${isKn ? 'ಗ್ರಾಹಕ ಶುಲ್ಕ' : 'Charge'}: ${formatInrFromPaise((w['customer_charge_paise'] as num?)?.toInt() ?? 0)}',
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                  if (_tasks.isNotEmpty) ...[
                    const SizedBox(height: 12),
                    Card(
                      child: Padding(
                        padding: const EdgeInsets.all(16),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              isKn
                                  ? 'ಕೆಲಸ ಮತ್ತು ತಪಾಸಣೆಗಳು'
                                  : 'Tasks & Inspections',
                              style: const TextStyle(
                                color: ImperialNoirColors.champagneGold,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                            ..._tasks.map(
                              (t) => ListTile(
                                contentPadding: EdgeInsets.zero,
                                title: Text(t['title'] as String? ?? ''),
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
                    ),
                  ],
                ],
              ),
            ),
    );
  }
}
