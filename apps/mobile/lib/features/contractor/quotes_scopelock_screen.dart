import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/i18n/app_strings.dart';
import '../../core/network/api_client.dart';
import '../../core/providers/app_providers.dart';
import '../../core/theme/gahariel_theme.dart';
import '../../core/ui/state_views.dart';

class QuotesScopeLockScreen extends ConsumerStatefulWidget {
  const QuotesScopeLockScreen({super.key, this.projects = const []});

  final List<Map<String, dynamic>> projects;

  @override
  ConsumerState<QuotesScopeLockScreen> createState() =>
      _QuotesScopeLockScreenState();
}

class _QuotesScopeLockScreenState extends ConsumerState<QuotesScopeLockScreen> {
  bool _loading = true;
  Map<String, dynamic>? _portfolio;
  List<Map<String, dynamic>> _projects = const [];
  List<Map<String, dynamic>> _quotations = const [];
  List<Map<String, dynamic>> _bids = const [];
  List<Map<String, dynamic>> _contracts = const [];
  List<Map<String, dynamic>> _changeRequests = const [];
  Map<String, dynamic>? _boqDiff;

  @override
  void initState() {
    super.initState();
    _projects = widget.projects;
    Future.microtask(_load);
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    final api = ref.read(apiClientProvider);
    try {
      final pf = await api.get('/api/v1/profitguard/portfolio');
      final qt = await api.get('/api/v1/quotations');
      final bd = await api.get('/api/v1/competitive-quotes');
      final ct = await api.get('/api/v1/contracts');
      final crs = await api.get('/api/v1/change-requests');
      Map<String, dynamic>? boqDiff;
      final contractList = ((ct['contracts'] as List<dynamic>?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .toList();
      try {
        for (final contract in contractList) {
          final contractId = contract['id'] as String?;
          if (contractId != null && contract['currentVersionId'] != null) {
            boqDiff = await api.get('/api/v1/contracts/$contractId/boq/diff');
            break;
          }
        }
      } catch (_) {
        boqDiff = null;
      }
      var projects = _projects;
      if (projects.isEmpty) {
        final pr = await api.get('/api/v1/projects');
        projects = ((pr['projects'] as List<dynamic>?) ?? const [])
            .whereType<Map<String, dynamic>>()
            .toList();
      }
      if (mounted) {
        setState(() {
          _portfolio = pf;
          _projects = projects;
          _quotations = ((qt['quotations'] as List<dynamic>?) ?? const [])
              .whereType<Map<String, dynamic>>()
              .toList();
          _bids =
              ((bd['quotes'] as List<dynamic>?) ??
                      (bd['bids'] as List<dynamic>?) ??
                      const [])
                  .whereType<Map<String, dynamic>>()
                  .toList();
          _contracts = contractList;
          _changeRequests =
              ((crs['changeRequests'] as List<dynamic>?) ?? const [])
                  .whereType<Map<String, dynamic>>()
                  .toList();
          _boqDiff = boqDiff;
          _loading = false;
        });
      }
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _createQuotation() async {
    final isKn = ref.read(localeProvider) == AppLocale.kn;
    final defaultProj = pickDefaultProject(_projects);
    if (defaultProj == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            isKn ? 'ಮೊದಲು ಕನಿಷ್ಠ ಒಂದು ಸೈಟ್ ರಚಿಸಿ.' : 'Create a site first.',
          ),
        ),
      );
      return;
    }
    String? projectId = _projects.length == 1
        ? _projects.first['id'] as String?
        : null;
    final workCtrl = TextEditingController();
    final itemCtrl = TextEditingController();
    final rateCtrl = TextEditingController();

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDlgState) => AlertDialog(
          title: Text(isKn ? 'ಹೊಸ ಕೊಟೇಶನ್' : 'Create Quotation'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                DropdownButtonFormField<String>(
                  initialValue: projectId,
                  isExpanded: true,
                  decoration: InputDecoration(
                    labelText: isKn ? 'ಸೈಟ್' : 'Site',
                  ),
                  hint: Text(
                    isKn ? 'ಸೈಟ್ ಆಯ್ಕೆಮಾಡಿ...' : 'Select Target Site...',
                  ),
                  items: _projects
                      .map(
                        (p) => DropdownMenuItem(
                          value: p['id'] as String,
                          child: Text(p['name'] as String? ?? 'Site'),
                        ),
                      )
                      .toList(),
                  onChanged: (v) => setDlgState(() => projectId = v),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: workCtrl,
                  decoration: InputDecoration(
                    labelText: isKn ? 'ಕಾಮಗಾರಿ ವಿವರ' : 'Work Description',
                  ),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: itemCtrl,
                  decoration: InputDecoration(
                    labelText: isKn ? 'ಮುಖ್ಯ ಐಟಂ' : 'Primary Line Item',
                  ),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: rateCtrl,
                  keyboardType: TextInputType.number,
                  decoration: InputDecoration(
                    labelText: isKn ? 'ಒಟ್ಟು ದರ (₹)' : 'Total Amount (₹)',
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
      ),
    );
    if (ok != true || projectId == null || projectId!.isEmpty) return;
    final selectedProjectId = projectId!;
    final rupees = int.tryParse(rateCtrl.text.trim()) ?? 0;
    if (rupees <= 0 || workCtrl.text.trim().length < 3) return;

    try {
      await ref
          .read(apiClientProvider)
          .post(
            '/api/v1/projects/$selectedProjectId/quotations',
            body: {
              'workDescription': workCtrl.text.trim(),
              'items': [
                {
                  'category': 'work_item',
                  'description': itemCtrl.text.trim().length >= 2
                      ? itemCtrl.text.trim()
                      : workCtrl.text.trim(),
                  'unit': 'lump_sum',
                  'quantityMilli': 1000,
                  'unitRatePaise': rupees * 100,
                },
              ],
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

  Future<void> _sendQuotation(Map<String, dynamic> q) async {
    try {
      await ref
          .read(apiClientProvider)
          .post(
            '/api/v1/quotations/${q['id']}/send',
            body: {'expectedVersion': (q['version'] as num?)?.toInt() ?? 1},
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

  Future<void> _createSmartContract() async {
    final isKn = ref.read(localeProvider) == AppLocale.kn;
    final defaultProj = pickDefaultProject(_projects);
    if (defaultProj == null) return;
    String? projectId = _projects.length == 1
        ? _projects.first['id'] as String?
        : null;
    final titleCtrl = TextEditingController();
    final scopeCtrl = TextEditingController();
    final amtCtrl = TextEditingController();

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDlgState) => AlertDialog(
          title: Text(isKn ? 'ಹೊಸ SmartContract' : 'Create SmartContract'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                DropdownButtonFormField<String>(
                  initialValue: projectId,
                  isExpanded: true,
                  decoration: InputDecoration(
                    labelText: isKn ? 'ಸೈಟ್' : 'Site',
                  ),
                  hint: Text(
                    isKn ? 'ಸೈಟ್ ಆಯ್ಕೆಮಾಡಿ...' : 'Select Target Site...',
                  ),
                  items: _projects
                      .map(
                        (p) => DropdownMenuItem(
                          value: p['id'] as String,
                          child: Text(p['name'] as String? ?? 'Site'),
                        ),
                      )
                      .toList(),
                  onChanged: (v) => setDlgState(() => projectId = v),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: titleCtrl,
                  decoration: InputDecoration(
                    labelText: isKn ? 'ಒಪ್ಪಂದದ ಶೀರ್ಷಿಕೆ' : 'Contract Title',
                  ),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: scopeCtrl,
                  decoration: InputDecoration(
                    labelText: isKn ? 'ಕೆಲಸದ ವ್ಯಾಪ್ತಿ' : 'Scope Summary',
                  ),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: amtCtrl,
                  keyboardType: TextInputType.number,
                  decoration: InputDecoration(
                    labelText: isKn ? 'ಒಪ್ಪಂದ ಮೊತ್ತ (₹)' : 'Agreed Amount (₹)',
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
      ),
    );
    if (ok != true || projectId == null || projectId!.isEmpty) return;
    final selectedProjectId = projectId!;
    final rupees = int.tryParse(amtCtrl.text.trim()) ?? 0;
    if (titleCtrl.text.trim().length < 3 || scopeCtrl.text.trim().length < 5) {
      return;
    }

    try {
      await ref
          .read(apiClientProvider)
          .post(
            '/api/v1/projects/$selectedProjectId/contracts',
            body: {
              'title': titleCtrl.text.trim(),
              'scopeSummary': scopeCtrl.text.trim(),
              'materialResponsibility': 'Contractor supplied as per BOQ',
              'labourResponsibility': 'Contractor managed',
              if (rupees > 0) 'agreedAmountPaise': rupees * 100,
              'termsText': 'Standard Gahariel ScopeLock milestone terms.',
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

  Future<void> _issueContract(Map<String, dynamic> c) async {
    try {
      await ref
          .read(apiClientProvider)
          .post(
            '/api/v1/contracts/${c['id']}/finalize',
            body: {
              'expectedVersion': (c['version'] as num?)?.toInt() ?? 1,
              'action': 'issue',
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

  @override
  Widget build(BuildContext context) {
    final locale = ref.watch(localeProvider);
    final isKn = locale == AppLocale.kn;
    final totals = _portfolio?['totals'] as Map<String, dynamic>?;
    return Scaffold(
      appBar: AppBar(
        title: Text(
          isKn
              ? 'ProfitGuard, ಒಪ್ಪಂದಗಳು & ಬಿಡ್'
              : 'ProfitGuard, Contracts & Bids',
        ),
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
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView(
                padding: const EdgeInsets.all(16),
                children: [
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.all(16),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            isKn
                                ? 'ಪೋರ್ಟ್‌ಫೋಲಿಯೋ ProfitGuard'
                                : 'Portfolio ProfitGuard',
                            style: TextStyle(
                              color: context.gTokens.accent,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          const SizedBox(height: 8),
                          Text(
                            '${isKn ? 'ಒಪ್ಪಂದ ಮೌಲ್ಯ:' : 'Agreed:'} ${formatOptionalInrFromPaise((totals?['totalAgreedContractPaise'] as num?)?.toInt())}',
                          ),
                          Text(
                            '${isKn ? 'ನಿಜವಾದ ವೆಚ್ಚ:' : 'Actual Cost:'} ${formatOptionalInrFromPaise((totals?['totalActualCostPaise'] as num?)?.toInt())}',
                          ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Expanded(
                        child: ElevatedButton.icon(
                          onPressed: _createQuotation,
                          icon: const Icon(Icons.note_add_outlined, size: 18),
                          label: Text(isKn ? 'ಹೊಸ ಕೊಟೇಶನ್' : 'New Quotation'),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: OutlinedButton.icon(
                          onPressed: _createSmartContract,
                          icon: const Icon(Icons.gavel_outlined, size: 18),
                          label: Text(isKn ? 'ಹೊಸ ಒಪ್ಪಂದ' : 'New Contract'),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 14),
                  Text(
                    '${isKn ? 'ಕೊಟೇಶನ್‌ಗಳು' : 'Quotations'} (${_quotations.length})',
                    style: const TextStyle(fontWeight: FontWeight.w700),
                  ),
                  const SizedBox(height: 6),
                  ..._quotations.map((q) {
                    final status = q['status'] as String? ?? 'draft';
                    return Card(
                      child: ListTile(
                        title: Text(
                          q['workDescription'] as String? ??
                              q['quoteNumber'] as String? ??
                              'Quotation',
                        ),
                        subtitle: Text(
                          '${humanizeStatus(status, locale)} · ${formatOptionalInrFromPaise((q['grandTotalPaise'] as num?)?.toInt())}',
                        ),
                        trailing: status == 'draft'
                            ? TextButton(
                                onPressed: () => _sendQuotation(q),
                                child: Text(isKn ? 'ಕಳುಹಿಸಿ' : 'Send'),
                              )
                            : null,
                      ),
                    );
                  }),
                  const SizedBox(height: 12),
                  Text(
                    '${isKn ? 'ಒಪ್ಪಂದಗಳು (SmartContract)' : 'SmartContracts'} (${_contracts.length})',
                    style: const TextStyle(fontWeight: FontWeight.w700),
                  ),
                  const SizedBox(height: 6),
                  ..._contracts.map((c) {
                    final stage = c['stage'] as String? ?? 'draft';
                    return Card(
                      child: ListTile(
                        title: Text(c['title'] as String? ?? 'SmartContract'),
                        subtitle: Text(
                          '${humanizeStatus(stage, locale)} · ${formatOptionalInrFromPaise((c['agreedAmountPaise'] as num?)?.toInt())}',
                        ),
                        trailing: stage == 'draft'
                            ? TextButton(
                                onPressed: () => _issueContract(c),
                                child: Text(isKn ? 'ನೀಡಿ' : 'Issue'),
                              )
                            : null,
                      ),
                    );
                  }),
                  const SizedBox(height: 12),
                  Text(
                    '${isKn ? 'ScopeLock ಪರಿಷ್ಕರಣೆಗಳು' : 'ScopeLock Revisions'} (${_changeRequests.length})',
                    style: const TextStyle(fontWeight: FontWeight.w700),
                  ),
                  const SizedBox(height: 6),
                  if (_boqDiff != null) ...[
                    Card(
                      child: Padding(
                        padding: const EdgeInsets.all(16),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              isKn ? 'BOQ ವ್ಯತ್ಯಾಸ' : 'BOQ Diff',
                              style: TextStyle(
                                color: context.gTokens.accent,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                            const SizedBox(height: 6),
                            Text(
                              '${isKn ? 'ಮೂಲ ಆವೃತ್ತಿ' : 'Base'} v${_boqDiff!['baseVersionNumber'] ?? '—'} · '
                              '${isKn ? 'ಪರಿಷ್ಕೃತ:' : 'Revised:'} v${_boqDiff!['revisedVersionNumber'] ?? '—'}',
                            ),
                            Text(
                              '${isKn ? 'ವ್ಯತ್ಯಾಸ:' : 'Delta:'} ${formatOptionalInrFromPaise((_boqDiff!['deltaGrandTotalPaise'] as num?)?.toInt())}'
                              ' · +${_boqDiff!['scheduleImpactDays'] ?? 0} ${isKn ? 'ದಿನಗಳು' : 'days'}',
                            ),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(height: 8),
                  ],
                  ..._changeRequests.map((cr) {
                    final state = cr['state'] as String? ?? 'draft';
                    final delta =
                        (cr['netCustomerDeltaPaise'] as num?)?.toInt() ?? 0;
                    return Card(
                      child: ListTile(
                        title: Text(
                          '${cr['crNumber'] as String? ?? 'CR'} · ${cr['title'] as String? ?? ''}',
                        ),
                        subtitle: Text(
                          '${humanizeStatus(state, locale)} · '
                          '${delta >= 0 ? '+' : ''}${formatOptionalInrFromPaise(delta)} · '
                          '+${cr['scheduleImpactDays'] ?? 0} ${isKn ? 'ದಿನಗಳು' : 'days'}',
                        ),
                        trailing: Chip(
                          label: Text(humanizeStatus(state, locale)),
                        ),
                      ),
                    );
                  }),
                  const SizedBox(height: 12),
                  Card(
                    child: ListTile(
                      title: Text(
                        isKn ? 'ಸ್ಪರ್ಧಾತ್ಮಕ ಬಿಡ್‌ಗಳು' : 'Competitive Bids',
                      ),
                      trailing: Text('${_bids.length}'),
                    ),
                  ),
                ],
              ),
            ),
    );
  }
}
