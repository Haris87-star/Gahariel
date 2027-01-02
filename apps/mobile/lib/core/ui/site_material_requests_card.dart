import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../auth/auth_helpers.dart';
import '../i18n/app_strings.dart';
import '../providers/app_providers.dart';
import '../theme/gahariel_theme.dart';

class SiteMaterialRequestsCard extends ConsumerStatefulWidget {
  const SiteMaterialRequestsCard({
    super.key,
    required this.projectId,
    required this.mode,
    this.projectName,
    this.onMutated,
  });

  final String projectId;
  final String mode; // 'contractor' | 'customer' | 'supervisor'
  final String? projectName;
  final Future<void> Function()? onMutated;

  @override
  ConsumerState<SiteMaterialRequestsCard> createState() =>
      _SiteMaterialRequestsCardState();
}

class _SiteMaterialRequestsCardState
    extends ConsumerState<SiteMaterialRequestsCard> {
  bool _loading = true;
  String? _decidingId;
  List<Map<String, dynamic>> _requests = const [];

  @override
  void initState() {
    super.initState();
    Future.microtask(_load);
  }

  @override
  void didUpdateWidget(covariant SiteMaterialRequestsCard oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.projectId != widget.projectId) {
      _load();
    }
  }

  Future<void> _load() async {
    if (!mounted) return;
    setState(() => _loading = true);
    try {
      final resp = await ref
          .read(apiClientProvider)
          .get('/api/v1/material-requests?projectId=${widget.projectId}');
      final list = ((resp['requests'] as List<dynamic>?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .toList();
      if (mounted) {
        setState(() {
          _requests = list;
          _loading = false;
        });
      }
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _decide(Map<String, dynamic> reqRow, String decision) async {
    final id = reqRow['id']?.toString() ?? '';
    final version = (reqRow['version'] as num?)?.toInt() ?? 1;
    final isKn = ref.read(localeProvider) == AppLocale.kn;
    setState(() => _decidingId = id);
    try {
      await ref
          .read(apiClientProvider)
          .post(
            '/api/v1/material-requests/$id/decide',
            body: {'expectedVersion': version, 'decision': decision},
          );
      await _load();
      await widget.onMutated?.call();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              decision == 'approved'
                  ? (isKn
                        ? 'ಸಾಮಗ್ರಿ ವಿನಂತಿ ಅನುಮೋದಿಸಲಾಗಿದೆ'
                        : 'Material request approved')
                  : (isKn
                        ? 'ಸಾಮಗ್ರಿ ವಿನಂತಿ ತಿರಸ್ಕರಿಸಲಾಗಿದೆ'
                        : 'Material request rejected'),
            ),
          ),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString())),
        );
      }
    } finally {
      if (mounted) setState(() => _decidingId = null);
    }
  }

  Future<void> _openCreateSheet() async {
    final created = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (ctx) => _MaterialRequestFormSheet(
        projectId: widget.projectId,
        projectName: widget.projectName,
        mode: widget.mode,
      ),
    );
    if (created == true) {
      await _load();
      await widget.onMutated?.call();
    }
  }

  String _roleLabel(String? roleCode, AppLocale locale) {
    final isKn = locale == AppLocale.kn;
    return switch (roleCode) {
      'contractor_owner' || 'contractor_manager' =>
        isKn ? 'ಗುತ್ತಿಗೆದಾರ' : 'Contractor',
      'supervisor_engineer' => isKn ? 'ಮೇಲ್ವಿಚಾರಕ' : 'Supervisor',
      'worker_subcontractor' => isKn ? 'ಕಾರ್ಮಿಕ' : 'Worker',
      'customer' => isKn ? 'ಗ್ರಾಹಕ' : 'Customer',
      'supplier' => isKn ? 'ಪೂರೈಕೆದಾರ' : 'Supplier',
      _ => roleCode ?? '',
    };
  }

  @override
  Widget build(BuildContext context) {
    final locale = ref.watch(localeProvider);
    final isKn = locale == AppLocale.kn;
    final tokens = context.gTokens;
    final tt = Theme.of(context).textTheme;
    final isContractor = widget.mode == 'contractor';

    return GaharielGlassCard(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      widget.mode == 'customer'
                          ? (isKn
                                ? 'ಸೈಟ್ ಸಾಮಗ್ರಿ ವಿನಂತಿಸಿ'
                                : 'Request Site Material')
                          : (isKn
                                ? 'ಸಾಮಗ್ರಿ ವಿನಂತಿಗಳು'
                                : 'Material Requests'),
                      style: tt.titleMedium?.copyWith(
                        fontWeight: FontWeight.w700,
                        color: tokens.textPrimary,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      widget.mode == 'customer'
                          ? (isKn
                                ? 'ಟೈಲ್ಸ್, ಪೇಂಟ್ ಅಥವಾ ಇತರೆ ವಸ್ತುಗಳ ಆಯ್ಕೆ ಕಳುಹಿಸಿ.'
                                : 'Request tile, paint, or fitting choices for this site.')
                          : (isKn
                                ? 'ಸೂಪರ್‌ವೈಸರ್, ಕಾರ್ಮಿಕರು ಮತ್ತು ಗ್ರಾಹಕರ ಬೇಡಿಕೆಗಳು.'
                                : 'Live requests from crew, supervisors, and homeowners.'),
                      style: tt.bodySmall?.copyWith(
                        color: tokens.textSecondary,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              FilledButton.icon(
                onPressed: _openCreateSheet,
                style: FilledButton.styleFrom(
                  backgroundColor: tokens.accent,
                  foregroundColor: tokens.accentForeground,
                  padding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 10,
                  ),
                ),
                icon: const Icon(Icons.add_box_outlined, size: 17),
                label: Text(
                  isKn ? '+ ಸಾಮಗ್ರಿ ಕೇಳಿ' : '+ Request',
                  style: const TextStyle(fontSize: 12.5),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          if (_loading)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 12),
              child: Center(
                child: SizedBox(
                  width: 20,
                  height: 20,
                  child: CircularProgressIndicator(strokeWidth: 2),
                ),
              ),
            )
          else if (_requests.isEmpty)
            Text(
              isKn
                  ? 'ಈ ಸೈಟ್‌ಗೆ ಇನ್ನೂ ಯಾವುದೇ ಸಾಮಗ್ರಿ ವಿನಂತಿಗಳಿಲ್ಲ.'
                  : 'No material requests yet for this site.',
              style: tt.bodySmall?.copyWith(color: tokens.textSecondary),
            )
          else
            Column(
              children: _requests.map((r) {
                final id = r['id']?.toString() ?? '';
                final materialName = r['material_name']?.toString() ?? '';
                final unit = r['unit']?.toString() ?? 'units';
                final qtyMilli =
                    (r['requested_qty_milli'] as num?)?.toInt() ?? 1000;
                final qtyText = (qtyMilli / 1000).toStringAsFixed(
                  qtyMilli % 1000 == 0 ? 0 : 2,
                );
                final status = r['status']?.toString() ?? 'submitted';
                final urgency = r['urgency']?.toString() ?? 'normal';
                final requesterName =
                    r['requested_by_name']?.toString().trim() ?? '';
                final requesterRole = _roleLabel(
                  r['requested_by_role'] as String?,
                  locale,
                );
                final tradeDisplay = formatWorkerTradeDisplay(
                  r['requested_by_trade'] as String?,
                  r['requested_by_trade_custom_label'] as String?,
                  locale,
                );
                final metaParts = [
                  if (requesterName.isNotEmpty) requesterName,
                  if (requesterRole.isNotEmpty) requesterRole,
                  if (tradeDisplay.isNotEmpty) tradeDisplay,
                ];
                final reason = r['reason']?.toString().trim() ?? '';

                final Color statusColor = switch (status) {
                  'approved' || 'fulfilled' => tokens.success,
                  'rejected' => tokens.danger,
                  _ => tokens.warning,
                };

                return Container(
                  margin: const EdgeInsets.only(bottom: 10),
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: tokens.surfaceMuted,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: tokens.hairline),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: Text(
                              '$materialName · $qtyText $unit',
                              style: TextStyle(
                                fontWeight: FontWeight.w700,
                                fontSize: 14,
                                color: tokens.textPrimary,
                              ),
                            ),
                          ),
                          if (urgency == 'urgent') ...[
                            Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 7,
                                vertical: 3,
                              ),
                              decoration: BoxDecoration(
                                color: tokens.danger.withValues(alpha: 0.12),
                                borderRadius: BorderRadius.circular(6),
                              ),
                              child: Text(
                                isKn ? 'ತುರ್ತು' : 'Urgent',
                                style: TextStyle(
                                  fontSize: 10.5,
                                  fontWeight: FontWeight.w700,
                                  color: tokens.danger,
                                ),
                              ),
                            ),
                            const SizedBox(width: 6),
                          ],
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 8,
                              vertical: 3,
                            ),
                            decoration: BoxDecoration(
                              color: statusColor.withValues(alpha: 0.12),
                              borderRadius: BorderRadius.circular(6),
                            ),
                            child: Text(
                              status,
                              style: TextStyle(
                                fontSize: 11,
                                fontWeight: FontWeight.w700,
                                color: statusColor,
                              ),
                            ),
                          ),
                        ],
                      ),
                      if (metaParts.isNotEmpty) ...[
                        const SizedBox(height: 4),
                        Text(
                          metaParts.join(' · '),
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                            color: tokens.textSecondary,
                          ),
                        ),
                      ],
                      if (reason.isNotEmpty) ...[
                        const SizedBox(height: 4),
                        Text(
                          reason,
                          style: TextStyle(
                            fontSize: 12,
                            color: tokens.textSecondary,
                          ),
                        ),
                      ],
                      if (isContractor && status == 'submitted') ...[
                        const SizedBox(height: 10),
                        Row(
                          children: [
                            Expanded(
                              child: FilledButton.icon(
                                onPressed: _decidingId == id
                                    ? null
                                    : () => _decide(r, 'approved'),
                                style: FilledButton.styleFrom(
                                  backgroundColor: tokens.success,
                                  foregroundColor: Colors.white,
                                ),
                                icon: const Icon(
                                  Icons.check_rounded,
                                  size: 16,
                                ),
                                label: Text(
                                  isKn ? 'ಅನುಮೋದಿಸಿ' : 'Approve',
                                ),
                              ),
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: OutlinedButton.icon(
                                onPressed: _decidingId == id
                                    ? null
                                    : () => _decide(r, 'rejected'),
                                style: OutlinedButton.styleFrom(
                                  foregroundColor: tokens.danger,
                                ),
                                icon: const Icon(Icons.close_rounded, size: 16),
                                label: Text(isKn ? 'ತಿರಸ್ಕರಿಸಿ' : 'Reject'),
                              ),
                            ),
                          ],
                        ),
                      ],
                    ],
                  ),
                );
              }).toList(),
            ),
        ],
      ),
    );
  }
}

class _MaterialRequestFormSheet extends ConsumerStatefulWidget {
  const _MaterialRequestFormSheet({
    required this.projectId,
    required this.mode,
    this.projectName,
  });

  final String projectId;
  final String mode;
  final String? projectName;

  @override
  ConsumerState<_MaterialRequestFormSheet> createState() =>
      _MaterialRequestFormSheetState();
}

class _MaterialRequestFormSheetState
    extends ConsumerState<_MaterialRequestFormSheet> {
  final TextEditingController _nameCtrl = TextEditingController();
  final TextEditingController _qtyCtrl = TextEditingController(text: '10');
  final TextEditingController _reasonCtrl = TextEditingController();

  String _unit = 'bags';
  String _urgency = 'normal';
  bool _submitting = false;
  String? _error;

  @override
  void dispose() {
    _nameCtrl.dispose();
    _qtyCtrl.dispose();
    _reasonCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final isKn = ref.read(localeProvider) == AppLocale.kn;
    final name = _nameCtrl.text.trim();
    final qty = double.tryParse(_qtyCtrl.text.trim());
    if (name.length < 2) {
      setState(
        () => _error = isKn
            ? 'ದಯವಿಟ್ಟು ಸಾಮಗ್ರಿ ಹೆಸರು ನಮೂದಿಸಿ.'
            : 'Enter a valid material name.',
      );
      return;
    }
    if (qty == null || qty <= 0) {
      setState(
        () => _error = isKn
            ? 'ಮಾನ್ಯ ಪ್ರಮಾಣ ನಮೂದಿಸಿ.'
            : 'Enter a valid positive quantity.',
      );
      return;
    }

    setState(() {
      _submitting = true;
      _error = null;
    });

    try {
      await ref
          .read(apiClientProvider)
          .post(
            '/api/v1/material-requests',
            body: {
              'projectId': widget.projectId,
              'materialName': name,
              'unit': _unit,
              'requestedQtyMilli': (qty * 1000).round().clamp(1, 100000000),
              'urgency': _urgency,
              if (_reasonCtrl.text.trim().isNotEmpty)
                'reason': _reasonCtrl.text.trim(),
              'clientMutationId':
                  'mob-mreq-${DateTime.now().microsecondsSinceEpoch}',
            },
          );
      if (!mounted) return;
      Navigator.pop(context, true);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _submitting = false;
        _error = e.toString();
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final isKn = ref.watch(localeProvider) == AppLocale.kn;
    final tokens = context.gTokens;
    final bottomInset = MediaQuery.viewInsetsOf(context).bottom;

    return Padding(
      padding: EdgeInsets.fromLTRB(20, 16, 20, 20 + bottomInset),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              isKn ? 'ಸೈಟ್ ಸಾಮಗ್ರಿ ವಿನಂತಿಸಿ' : 'Request Site Material',
              style: TextStyle(
                fontSize: 18,
                fontWeight: FontWeight.w800,
                color: tokens.textPrimary,
              ),
            ),
            if (widget.projectName != null) ...[
              const SizedBox(height: 2),
              Text(
                widget.projectName!,
                style: TextStyle(fontSize: 12.5, color: tokens.textSecondary),
              ),
            ],
            const SizedBox(height: 14),
            TextField(
              controller: _nameCtrl,
              decoration: InputDecoration(
                labelText: isKn ? 'ಸಾಮಗ್ರಿ ಹೆಸರು' : 'Material Name',
                hintText: isKn ? 'ಉದಾ: ಸಿಮೆಂಟ್, ಉಕ್ಕು' : 'e.g. Cement OPC 53',
                border: const OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _qtyCtrl,
                    keyboardType: const TextInputType.numberWithOptions(
                      decimal: true,
                    ),
                    decoration: InputDecoration(
                      labelText: isKn ? 'ಪ್ರಮಾಣ' : 'Quantity',
                      border: const OutlineInputBorder(),
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: DropdownButtonFormField<String>(
                    initialValue: _unit,
                    decoration: InputDecoration(
                      labelText: isKn ? 'ಘಟಕ' : 'Unit',
                      border: const OutlineInputBorder(),
                    ),
                    items: const [
                      DropdownMenuItem(value: 'bags', child: Text('bags')),
                      DropdownMenuItem(value: 'kg', child: Text('kg')),
                      DropdownMenuItem(value: 'tons', child: Text('tons')),
                      DropdownMenuItem(value: 'sqft', child: Text('sqft')),
                      DropdownMenuItem(value: 'nos', child: Text('nos')),
                      DropdownMenuItem(value: 'litres', child: Text('litres')),
                    ],
                    onChanged: (v) {
                      if (v != null) setState(() => _unit = v);
                    },
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            SegmentedButton<String>(
              segments: [
                ButtonSegment(
                  value: 'normal',
                  label: Text(isKn ? 'ಸಾಮಾನ್ಯ' : 'Normal'),
                ),
                ButtonSegment(
                  value: 'urgent',
                  label: Text(isKn ? 'ತುರ್ತು' : 'Urgent'),
                ),
              ],
              selected: {_urgency},
              onSelectionChanged: (sel) {
                if (sel.isNotEmpty) setState(() => _urgency = sel.first);
              },
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _reasonCtrl,
              maxLines: 2,
              decoration: InputDecoration(
                labelText: isKn
                    ? 'ಟಿಪ್ಪಣಿ / ಬ್ರ್ಯಾಂಡ್ (ಐಚ್ಛಿಕ)'
                    : 'Notes / Brand Preference (Optional)',
                border: const OutlineInputBorder(),
              ),
            ),
            if (_error != null) ...[
              const SizedBox(height: 10),
              Text(
                _error!,
                style: TextStyle(color: tokens.danger, fontSize: 12.5),
              ),
            ],
            const SizedBox(height: 14),
            FilledButton.icon(
              onPressed: _submitting ? null : _submit,
              style: FilledButton.styleFrom(
                backgroundColor: tokens.accent,
                foregroundColor: tokens.accentForeground,
                minimumSize: const Size.fromHeight(48),
              ),
              icon: const Icon(Icons.send_rounded, size: 18),
              label: Text(
                _submitting
                    ? (isKn ? 'ಕಳುಹಿಸಲಾಗುತ್ತಿದೆ...' : 'Submitting...')
                    : (isKn ? 'ವಿನಂತಿ ಕಳುಹಿಸಿ' : 'Submit Request'),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
