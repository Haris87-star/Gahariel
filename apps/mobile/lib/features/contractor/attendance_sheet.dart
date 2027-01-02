import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/i18n/app_strings.dart';
import '../../core/network/api_client.dart';
import '../../core/providers/app_providers.dart';
import '../../core/ui/state_views.dart';

class AttendanceSheet extends ConsumerStatefulWidget {
  const AttendanceSheet({
    super.key,
    required this.projects,
    required this.workers,
    this.initialWorkerId,
    required this.onSaved,
  });

  final List<Map<String, dynamic>> projects;
  final List<Map<String, dynamic>> workers;
  final String? initialWorkerId;
  final Future<void> Function() onSaved;

  @override
  ConsumerState<AttendanceSheet> createState() => _AttendanceSheetState();
}

class _AttendanceSheetState extends ConsumerState<AttendanceSheet> {
  String? _projectId;
  String? _workerId;
  String _workDate = DateTime.now().toIso8601String().substring(0, 10);
  String _status = 'present';
  int _shiftUnitsMilli = 1000;
  final _notesCtrl = TextEditingController();
  bool _saving = false;
  bool _loadingHistory = true;
  List<Map<String, dynamic>> _history = const [];

  @override
  void initState() {
    super.initState();
    _projectId = widget.projects.length == 1
        ? widget.projects.first['id'] as String?
        : null;
    _workerId =
        widget.initialWorkerId ??
        (widget.workers.isNotEmpty
            ? widget.workers.first['id'] as String?
            : null);
    Future.microtask(_loadHistory);
  }

  @override
  void dispose() {
    _notesCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadHistory() async {
    setState(() => _loadingHistory = true);
    try {
      final qs = _projectId != null
          ? '?projectId=$_projectId&limit=20'
          : '?limit=20';
      final resp = await ref
          .read(apiClientProvider)
          .get('/api/v1/attendance$qs');
      if (mounted) {
        setState(() {
          _history = ((resp['attendance'] as List<dynamic>?) ?? const [])
              .whereType<Map<String, dynamic>>()
              .toList();
          _loadingHistory = false;
        });
      }
    } catch (_) {
      if (mounted) setState(() => _loadingHistory = false);
    }
  }

  Future<void> _submit() async {
    final isKn = ref.read(localeProvider) == AppLocale.kn;
    if (_projectId == null || _workerId == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            isKn
                ? 'ಸೈಟ್ ಮತ್ತು ಕಾರ್ಮಿಕರನ್ನು ಆಯ್ಕೆಮಾಡಿ.'
                : 'Select a site and worker first.',
          ),
        ),
      );
      return;
    }

    setState(() => _saving = true);
    final mutId = 'mob_att_${DateTime.now().millisecondsSinceEpoch}';
    final payload = {
      'workerId': _workerId,
      'workDate': _workDate,
      'attendanceStatus': _status,
      'shiftUnitsMilli': _shiftUnitsMilli,
      if (_notesCtrl.text.trim().isNotEmpty) 'notes': _notesCtrl.text.trim(),
      'clientMutationId': mutId,
    };

    final auth = ref.read(authControllerProvider);
    try {
      await ref
          .read(apiClientProvider)
          .post('/api/v1/projects/$_projectId/attendance', body: payload);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(isKn ? 'ಹಾಜರಾತಿ ದಾಖಲಾಗಿದೆ' : 'Attendance recorded'),
        ),
      );
      await _loadHistory();
      await widget.onSaved();
    } on ApiException catch (e) {
      final isTrueOffline = e.code == 'NETWORK_ERROR' && e.statusCode == 0;
      if (isTrueOffline && auth.user != null && auth.activeMembership != null) {
        await ref
            .read(localDbProvider)
            .enqueueMutation(
              id: mutId,
              tenantId: auth.activeMembership!.tenantId,
              userId: auth.user!.id,
              clientMutationId: mutId,
              operationType: 'attendance_record',
              payload: {...payload, 'projectId': _projectId},
            );
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text(
                isKn
                    ? 'ಆಫ್‌ಲೈನ್‌ನಲ್ಲಿ ಉಳಿಸಲಾಗಿದೆ — ಸಿಂಕ್ ಆಗುತ್ತದೆ'
                    : 'Queued offline — will sync when online',
              ),
            ),
          );
        }
      } else if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              isKn && e.messageKn != null
                  ? e.messageKn!
                  : '${e.message} (${e.statusCode})',
            ),
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _correctEntry(Map<String, dynamic> row) async {
    final isKn = ref.read(localeProvider) == AppLocale.kn;
    final id = row['id'] as String? ?? '';
    if (id.isEmpty) return;
    final reasonCtrl = TextEditingController();
    String nextStatus = (row['attendanceStatus'] as String?) ?? 'present';
    int nextShift = (row['shiftUnitsMilli'] as num?)?.toInt() ?? 1000;

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDlg) => AlertDialog(
          title: Text(isKn ? 'ಹಾಜರಾತಿ ತಿದ್ದುಪಡಿ' : 'Correct Attendance'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              DropdownButtonFormField<String>(
                initialValue: nextStatus,
                decoration: InputDecoration(
                  labelText: isKn ? 'ಸ್ಥಿತಿ' : 'Status',
                ),
                items: [
                  DropdownMenuItem(
                    value: 'present',
                    child: Text(isKn ? 'ಹಾಜರು (1.0x)' : 'Present (1.0x)'),
                  ),
                  DropdownMenuItem(
                    value: 'overtime',
                    child: Text(isKn ? 'ಓವರ್‌ಟೈಮ್ (1.5x)' : 'Overtime (1.5x)'),
                  ),
                  DropdownMenuItem(
                    value: 'double_shift',
                    child: Text(
                      isKn ? 'ಡಬಲ್ ಶಿಫ್ಟ್ (2.0x)' : 'Double Shift (2.0x)',
                    ),
                  ),
                  DropdownMenuItem(
                    value: 'half_day',
                    child: Text(isKn ? 'ಅರ್ಧ ದಿನ (0.5x)' : 'Half Day (0.5x)'),
                  ),
                  DropdownMenuItem(
                    value: 'absent',
                    child: Text(isKn ? 'ಗೈರು (0x)' : 'Absent (0x)'),
                  ),
                ],
                onChanged: (v) {
                  if (v == null) return;
                  setDlg(() {
                    if (v == 'overtime') {
                      nextStatus = 'present';
                      nextShift = 1500;
                    } else if (v == 'double_shift') {
                      nextStatus = 'present';
                      nextShift = 2000;
                    } else {
                      nextStatus = v;
                      nextShift = v == 'absent'
                          ? 0
                          : v == 'half_day'
                          ? 500
                          : 1000;
                    }
                  });
                },
              ),
              const SizedBox(height: 10),
              TextField(
                controller: reasonCtrl,
                decoration: InputDecoration(
                  labelText: isKn
                      ? 'ಕಾರಣ (ಕನಿಷ್ಠ 5 ಅಕ್ಷರ)'
                      : 'Correction Reason (min 5 chars)',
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
              child: Text(isKn ? 'ಉಳಿಸಿ' : 'Save Correction'),
            ),
          ],
        ),
      ),
    );
    if (ok != true || reasonCtrl.text.trim().length < 5) return;

    try {
      await ref
          .read(apiClientProvider)
          .post(
            '/api/v1/attendance/$id/correct',
            body: {
              'attendanceStatus': nextStatus,
              'shiftUnitsMilli': nextShift,
              'reason': reasonCtrl.text.trim(),
            },
          );
      await _loadHistory();
      await widget.onSaved();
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
    final cs = Theme.of(context).colorScheme;
    final selectedWorker = widget.workers.where((w) => w['id'] == _workerId);
    final dailyRatePaise = selectedWorker.isNotEmpty
        ? ((selectedWorker.first['dailyRatePaise'] as num?)?.toInt() ?? 0)
        : 0;
    final accruedPaise = (dailyRatePaise * _shiftUnitsMilli + 500) ~/ 1000;

    return SafeArea(
      child: DraggableScrollableSheet(
        expand: false,
        initialChildSize: 0.88,
        minChildSize: 0.55,
        maxChildSize: 0.95,
        builder: (_, scrollCtrl) => ListView(
          controller: scrollCtrl,
          padding: const EdgeInsets.all(16),
          children: [
            Text(
              isKn
                  ? 'ಕಾರ್ಮಿಕರ ಹಾಜರಾತಿ ಮತ್ತು ಕೂಲಿ'
                  : 'Worker Attendance & Daily Wages',
              style: TextStyle(
                color: cs.primary,
                fontSize: 18,
                fontWeight: FontWeight.w800,
              ),
            ),
            const SizedBox(height: 12),
            if (widget.projects.isEmpty || widget.workers.isEmpty)
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Text(
                    isKn
                        ? 'ಹಾಜರಾತಿ ದಾಖಲಿಸಲು ಕನಿಷ್ಠ ಒಂದು ಸೈಟ್ ಮತ್ತು ಒಬ್ಬ ಕಾರ್ಮಿಕರ ಅಗತ್ಯವಿದೆ.'
                        : 'At least one site and one worker are required to record attendance.',
                  ),
                ),
              )
            else ...[
              DropdownButtonFormField<String>(
                initialValue: _projectId,
                isExpanded: true,
                decoration: InputDecoration(
                  labelText: isKn ? 'ಸೈಟ್ ಆಯ್ಕೆಮಾಡಿ' : 'Select Site',
                ),
                hint: Text(
                  isKn ? 'ಸೈಟ್ ಆಯ್ಕೆಮಾಡಿ...' : 'Select Target Site...',
                ),
                items: widget.projects.map((p) {
                  final name = p['name'] as String? ?? 'Site';
                  final st = (p['status'] as String? ?? '');
                  final suffix = isProjectActive(p)
                      ? ''
                      : ' (${humanizeStatus(st, locale)})';
                  return DropdownMenuItem(
                    value: p['id'] as String,
                    child: Text('$name$suffix'),
                  );
                }).toList(),
                onChanged: (v) {
                  setState(() => _projectId = v);
                  _loadHistory();
                },
              ),
              const SizedBox(height: 10),
              DropdownButtonFormField<String>(
                initialValue: _workerId,
                isExpanded: true,
                decoration: InputDecoration(
                  labelText: isKn ? 'ಕಾರ್ಮಿಕರನ್ನು ಆಯ್ಕೆಮಾಡಿ' : 'Select Worker',
                ),
                items: widget.workers
                    .map(
                      (w) => DropdownMenuItem(
                        value: w['id'] as String,
                        child: Text(w['displayName'] as String? ?? 'Worker'),
                      ),
                    )
                    .toList(),
                onChanged: (v) => setState(() => _workerId = v),
              ),
              const SizedBox(height: 10),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  ChoiceChip(
                    label: Text(isKn ? 'ಹಾಜರು (1.0x)' : 'Present (1.0x)'),
                    selected: _status == 'present' && _shiftUnitsMilli == 1000,
                    onSelected: (_) => setState(() {
                      _status = 'present';
                      _shiftUnitsMilli = 1000;
                    }),
                  ),
                  ChoiceChip(
                    label: Text(isKn ? 'ಅರ್ಧ ದಿನ (0.5x)' : 'Half Day (0.5x)'),
                    selected: _status == 'half_day',
                    onSelected: (_) => setState(() {
                      _status = 'half_day';
                      _shiftUnitsMilli = 500;
                    }),
                  ),
                  ChoiceChip(
                    label: Text(isKn ? 'ಓವರ್‌ಟೈಮ್ (1.5x)' : 'Overtime (1.5x)'),
                    selected: _status == 'present' && _shiftUnitsMilli == 1500,
                    onSelected: (_) => setState(() {
                      _status = 'present';
                      _shiftUnitsMilli = 1500;
                    }),
                  ),
                  ChoiceChip(
                    label: Text(isKn ? 'ಡಬಲ್ ಶಿಫ್ಟ್ (2.0x)' : 'Double (2.0x)'),
                    selected: _status == 'present' && _shiftUnitsMilli == 2000,
                    onSelected: (_) => setState(() {
                      _status = 'present';
                      _shiftUnitsMilli = 2000;
                    }),
                  ),
                  ChoiceChip(
                    label: Text(isKn ? 'ಗೈರು (0x)' : 'Absent (0x)'),
                    selected: _status == 'absent',
                    onSelected: (_) => setState(() {
                      _status = 'absent';
                      _shiftUnitsMilli = 0;
                    }),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton.icon(
                      onPressed: () async {
                        final picked = await showDatePicker(
                          context: context,
                          initialDate:
                              DateTime.tryParse(_workDate) ?? DateTime.now(),
                          firstDate: DateTime(2024),
                          lastDate: DateTime.now().add(const Duration(days: 7)),
                        );
                        if (picked != null) {
                          setState(
                            () => _workDate = picked
                                .toIso8601String()
                                .substring(0, 10),
                          );
                        }
                      },
                      icon: const Icon(Icons.calendar_today, size: 16),
                      label: Text(_workDate),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Text(
                    '${isKn ? 'ಕೂಲಿ:' : 'Wage:'} ${formatInrFromPaise(accruedPaise)}',
                    style: TextStyle(
                      color: cs.primary,
                      fontWeight: FontWeight.w800,
                      fontSize: 15,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _notesCtrl,
                decoration: InputDecoration(
                  labelText: isKn ? 'ಟಿಪ್ಪಣಿ (ಐಚ್ಛಿಕ)' : 'Notes (optional)',
                ),
              ),
              const SizedBox(height: 12),
              ElevatedButton.icon(
                onPressed: _saving ? null : _submit,
                icon: const Icon(Icons.how_to_reg),
                label: Text(
                  _saving
                      ? (isKn ? 'ಉಳಿಸಲಾಗುತ್ತಿದೆ...' : 'Saving...')
                      : (isKn ? 'ಹಾಜರಾತಿ ದಾಖಲಿಸಿ' : 'Record Attendance'),
                ),
              ),
            ],
            const SizedBox(height: 18),
            Text(
              isKn ? 'ಇತ್ತೀಚಿನ ಹಾಜರಾತಿ' : 'Recent Attendance Logs',
              style: Theme.of(context).textTheme.titleSmall
                  ?.copyWith(fontWeight: FontWeight.w700),
            ),
            const SizedBox(height: 8),
            if (_loadingHistory)
              const GaharielSkeletonCard(lines: 2)
            else if (_history.isEmpty)
              GaharielEmptyState(
                icon: Icons.fact_check_outlined,
                title: isKn
                    ? 'ಇನ್ನೂ ಹಾಜರಾತಿ ದಾಖಲಾಗಿಲ್ಲ'
                    : 'No attendance records yet',
              )
            else
              ..._history.map((row) {
                final wName = row['workerName'] as String? ?? 'Worker';
                final wDate = row['workDate'] as String? ?? '';
                final st = row['attendanceStatus'] as String? ?? 'present';
                final wage = (row['wageAccruedPaise'] as num?)?.toInt();
                return Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Card(
                    child: ListTile(
                      title: Text(
                        wName,
                        style: const TextStyle(fontWeight: FontWeight.w700),
                      ),
                      subtitle: Text('$wDate · ${humanizeStatus(st, locale)}'),
                      trailing: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(
                            formatOptionalInrFromPaise(wage),
                            style: TextStyle(
                              color: cs.primary,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          IconButton(
                            tooltip: isKn ? 'ತಿದ್ದುಪಡಿ' : 'Correct',
                            icon: const Icon(Icons.edit_outlined, size: 18),
                            onPressed: () => _correctEntry(row),
                          ),
                        ],
                      ),
                    ),
                  ),
                );
              }),
          ],
        ),
      ),
    );
  }
}
