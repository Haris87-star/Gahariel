import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:path_provider/path_provider.dart';
import 'package:share_plus/share_plus.dart';

import '../../core/i18n/app_strings.dart';
import '../../core/network/api_client.dart';
import '../../core/providers/app_providers.dart';
import '../../core/theme/imperial_noir_theme.dart';
import '../../core/ui/financial_flow_card.dart';
import '../../core/ui/state_views.dart';
import 'quotes_scopelock_screen.dart';
import 'suppliers_sheet.dart';

class FinanceOverviewScreen extends ConsumerStatefulWidget {
  const FinanceOverviewScreen({super.key, required this.projects});

  final List<Map<String, dynamic>> projects;

  @override
  ConsumerState<FinanceOverviewScreen> createState() =>
      _FinanceOverviewScreenState();
}

class _FinanceOverviewScreenState extends ConsumerState<FinanceOverviewScreen> {
  Map<String, dynamic>? _saturday;
  List<Map<String, dynamic>> _suppliers = const [];
  List<Map<String, dynamic>> _quotes = const [];
  List<Map<String, dynamic>> _expenses = const [];
  List<Map<String, dynamic>> _payments = const [];
  bool _loading = true;
  String? _loadError;

  @override
  void initState() {
    super.initState();
    Future.microtask(_load);
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _loadError = null;
    });
    final api = ref.read(apiClientProvider);
    final now = DateTime.now();
    final endDate = now.toIso8601String().substring(0, 10);
    final startDate = now
        .subtract(const Duration(days: 6))
        .toIso8601String()
        .substring(0, 10);

    try {
      final sat = await api.get(
        '/api/v1/accounts/saturday-summary?startDate=$startDate&endDate=$endDate',
      );
      final sup = await api.get('/api/v1/suppliers');
      final qt = await api.get('/api/v1/quotations');
      List<Map<String, dynamic>> expList = const [];
      List<Map<String, dynamic>> payList = const [];
      try {
        final exp = await api.get('/api/v1/expenses?limit=10');
        expList = ((exp['expenses'] as List<dynamic>?) ?? const [])
            .whereType<Map<String, dynamic>>()
            .toList();
      } catch (_) {}
      try {
        final pay = await api.get('/api/v1/payments?limit=10');
        payList = ((pay['payments'] as List<dynamic>?) ?? const [])
            .whereType<Map<String, dynamic>>()
            .toList();
      } catch (_) {}

      if (mounted) {
        setState(() {
          _saturday = sat;
          _suppliers = ((sup['suppliers'] as List<dynamic>?) ?? const [])
              .whereType<Map<String, dynamic>>()
              .toList();
          _quotes = ((qt['quotations'] as List<dynamic>?) ?? const [])
              .whereType<Map<String, dynamic>>()
              .toList();
          _expenses = expList;
          _payments = payList;
          _loading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _loadError = e is ApiException ? e.message : e.toString();
          _loading = false;
        });
      }
    }
  }

  Future<void> _recordExpenseOfflineSafe() async {
    final isKn = ref.read(localeProvider) == AppLocale.kn;
    final defaultProj = pickDefaultProject(widget.projects);
    if (defaultProj == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            isKn
                ? 'ಖರ್ಚು ದಾಖಲಿಸಲು ಮೊದಲು ಕನಿಷ್ಠ ಒಂದು ಸೈಟ್ ರಚಿಸಿ.'
                : 'Create at least one site before recording an expense.',
          ),
        ),
      );
      return;
    }

    String? selectedProjectId = widget.projects.length == 1
        ? widget.projects.first['id'] as String?
        : null;
    final descCtrl = TextEditingController();
    final amtCtrl = TextEditingController();
    String selectedCategory = 'cement';
    const categories = [
      ('cement', 'Cement', 'ಸಿಮೆಂಟ್'),
      ('steel', 'Steel', 'ಕಬ್ಬಿಣ'),
      ('sand', 'Sand', 'ಮರಳು'),
      ('aggregates', 'Aggregates / Jelly', 'ಜಲ್ಲಿ'),
      ('bricks_blocks', 'Bricks / Blocks', 'ಇಟ್ಟಿಗೆ / ಬ್ಲಾಕ್'),
      ('labour', 'Labour', 'ಕಾರ್ಮಿಕ ವೆಚ್ಚ'),
      ('transport', 'Transport', 'ಸಾಗಾಣಿಕೆ'),
      ('equipment', 'Equipment', 'ಯಂತ್ರೋಪಕರಣ'),
      ('electrical_materials', 'Electrical', 'ವಿದ್ಯುತ್ ಸಾಮಗ್ರಿ'),
      ('plumbing_materials', 'Plumbing', 'ಪ್ಲಂಬಿಂಗ್ ಸಾಮಗ್ರಿ'),
      ('centring', 'Centring', 'ಸೆಂಟರಿಂಗ್'),
      ('subcontractors', 'Subcontractors', 'ಉಪ-ಗುತ್ತಿಗೆದಾರರು'),
      ('site_utilities', 'Site Utilities', 'ಸೈಟ್ ಸೌಲಭ್ಯ'),
      ('other', 'Other', 'ಇತರ'),
    ];

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDlgState) => AlertDialog(
          title: Text(
            isKn
                ? 'ಖರ್ಚು ದಾಖಲಿಸಿ (ಆಫ್‌ಲೈನ್ ಸುರಕ್ಷಿತ)'
                : 'Record Expense (Offline-Safe)',
          ),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                DropdownButtonFormField<String>(
                  initialValue: selectedProjectId,
                  isExpanded: true,
                  decoration: InputDecoration(
                    labelText: isKn ? 'ಸೈಟ್ ಆಯ್ಕೆಮಾಡಿ' : 'Target Site',
                  ),
                  hint: Text(
                    isKn ? 'ಸೈಟ್ ಆಯ್ಕೆಮಾಡಿ...' : 'Select Target Site...',
                  ),
                  items: widget.projects.map((p) {
                    final st = (p['status'] as String? ?? 'active')
                        .toLowerCase();
                    final tag = isProjectActive(p)
                        ? ''
                        : ' (${humanizeStatus(st, ref.read(localeProvider))})';
                    return DropdownMenuItem(
                      value: p['id'] as String,
                      child: Text('${p['name'] as String? ?? 'Site'}$tag'),
                    );
                  }).toList(),
                  onChanged: (v) => setDlgState(() => selectedProjectId = v),
                ),
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  initialValue: selectedCategory,
                  isExpanded: true,
                  decoration: InputDecoration(
                    labelText: isKn ? 'ವರ್ಗ' : 'Category',
                  ),
                  items: categories
                      .map(
                        (c) => DropdownMenuItem(
                          value: c.$1,
                          child: Text(isKn ? c.$3 : c.$2),
                        ),
                      )
                      .toList(),
                  onChanged: (v) {
                    if (v != null) setDlgState(() => selectedCategory = v);
                  },
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: descCtrl,
                  decoration: InputDecoration(
                    labelText: isKn
                        ? 'ವಿವರ (ಕನಿಷ್ಠ 2 ಅಕ್ಷರ)'
                        : 'Description (min 2 chars)',
                  ),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: amtCtrl,
                  keyboardType: TextInputType.number,
                  decoration: InputDecoration(
                    labelText: isKn ? 'ಮೊತ್ತ (₹)' : 'Amount (₹)',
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
              child: Text(isKn ? 'ದಾಖಲಿಸಿ' : 'Save'),
            ),
          ],
        ),
      ),
    );
    if (ok != true) return;
    if (selectedProjectId == null || selectedProjectId!.isEmpty) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              isKn
                  ? 'ದಯವಿಟ್ಟು ಸೈಟ್ ಆಯ್ಕೆಮಾಡಿ.'
                  : 'Please select a target site before saving.',
            ),
          ),
        );
      }
      return;
    }

    final projectId = selectedProjectId!;
    final rupees = int.tryParse(amtCtrl.text.trim()) ?? 0;
    if (rupees <= 0) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              isKn
                  ? 'ದಯವಿಟ್ಟು ಸರಿಯಾದ ಮೊತ್ತವನ್ನು ನಮೂದಿಸಿ.'
                  : 'Please enter a positive amount.',
            ),
          ),
        );
      }
      return;
    }
    final rawDesc = descCtrl.text.trim();
    final description = rawDesc.length >= 2 ? rawDesc : 'Site Expense';
    final today = DateTime.now().toIso8601String().substring(0, 10);
    final mutId = 'mob_exp_${DateTime.now().millisecondsSinceEpoch}';
    final payload = {
      'projectId': projectId,
      'expenseScope': 'project',
      'category': selectedCategory,
      'description': description,
      'paymentMethod': 'cash',
      'amountPaise': rupees * 100,
      'taxPaise': 0,
      'expenseDate': today,
      'paymentState': 'paid',
      'confirmedByUser': true,
      'clientMutationId': mutId,
    };

    final auth = ref.read(authControllerProvider);
    try {
      await ref.read(apiClientProvider).post('/api/v1/expenses', body: payload);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(isKn ? 'ಖರ್ಚು ದಾಖಲಾಗಿದೆ' : 'Expense recorded'),
          ),
        );
      }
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
              operationType: 'expense_create',
              payload: payload,
            );
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text(
                isKn
                    ? 'ಆಫ್‌ಲೈನ್‌ನಲ್ಲಿ ಉಳಿಸಲಾಗಿದೆ — ನೆಟ್‌ವರ್ಕ್ ಬಂದಾಗ ಸಿಂಕ್ ಆಗುತ್ತದೆ'
                    : 'Queued offline in SQLite — will sync when online',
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
    }
    await _load();
  }

  Future<void> _recordCustomerPaymentOfflineSafe() async {
    final isKn = ref.read(localeProvider) == AppLocale.kn;
    final defaultProj = pickDefaultProject(widget.projects);
    if (defaultProj == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            isKn
                ? 'ಪಾವತಿ ದಾಖಲಿಸಲು ಮೊದಲು ಕನಿಷ್ಠ ಒಂದು ಸೈಟ್ ರಚಿಸಿ.'
                : 'Create at least one site before recording a payment.',
          ),
        ),
      );
      return;
    }

    String? projectId = widget.projects.length == 1
        ? widget.projects.first['id'] as String?
        : null;
    final amtCtrl = TextEditingController();
    final refCtrl = TextEditingController();
    String method = 'upi';

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDlgState) => AlertDialog(
          title: Text(
            isKn ? 'ಗ್ರಾಹಕರ ಪಾವತಿ ದಾಖಲಿಸಿ' : 'Record Customer Payment',
          ),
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
                  items: widget.projects.map((p) {
                    final st = (p['status'] as String? ?? 'active')
                        .toLowerCase();
                    final tag = isProjectActive(p)
                        ? ''
                        : ' (${humanizeStatus(st, ref.read(localeProvider))})';
                    return DropdownMenuItem(
                      value: p['id'] as String,
                      child: Text('${p['name'] as String? ?? 'Site'}$tag'),
                    );
                  }).toList(),
                  onChanged: (v) => setDlgState(() => projectId = v),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: amtCtrl,
                  keyboardType: TextInputType.number,
                  decoration: InputDecoration(
                    labelText: isKn ? 'ಮೊತ್ತ (₹)' : 'Amount Received (₹)',
                  ),
                ),
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  initialValue: method,
                  decoration: InputDecoration(
                    labelText: isKn ? 'ಪಾವತಿ ವಿಧಾನ' : 'Payment Method',
                  ),
                  items: const [
                    DropdownMenuItem(value: 'upi', child: Text('UPI')),
                    DropdownMenuItem(value: 'cash', child: Text('Cash')),
                    DropdownMenuItem(
                      value: 'bank_transfer',
                      child: Text('Bank Transfer'),
                    ),
                    DropdownMenuItem(value: 'cheque', child: Text('Cheque')),
                  ],
                  onChanged: (v) {
                    if (v != null) setDlgState(() => method = v);
                  },
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: refCtrl,
                  decoration: InputDecoration(
                    labelText: isKn
                        ? 'ಟಿಪ್ಪಣಿ / ಉಲ್ಲೇಖ (ಐಚ್ಛಿಕ)'
                        : 'Reference / Notes (optional)',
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
              child: Text(isKn ? 'ದಾಖಲಿಸಿ' : 'Save'),
            ),
          ],
        ),
      ),
    );
    if (ok != true) return;
    if (projectId == null || projectId!.isEmpty) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              isKn
                  ? 'ದಯವಿಟ್ಟು ಸೈಟ್ ಆಯ್ಕೆಮಾಡಿ.'
                  : 'Please select a target site.',
            ),
          ),
        );
      }
      return;
    }
    final selectedProjId = projectId!;
    final rupees = int.tryParse(amtCtrl.text.trim()) ?? 0;
    if (rupees <= 0) return;

    final today = DateTime.now().toIso8601String().substring(0, 10);
    final mutId = 'mob_pay_${DateTime.now().millisecondsSinceEpoch}';
    final payload = {
      'projectId': selectedProjId,
      'direction': 'customer_payment',
      'paymentKind': 'progress',
      'method': method,
      'status': 'confirmed',
      'amountPaise': rupees * 100,
      'receivedAt': today,
      if (refCtrl.text.trim().isNotEmpty) 'referenceNo': refCtrl.text.trim(),
      'confirmedByUser': true,
      'clientMutationId': mutId,
    };

    final auth = ref.read(authControllerProvider);
    try {
      await ref
          .read(apiClientProvider)
          .post('/api/v1/projects/$selectedProjId/payments', body: payload);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              isKn ? 'ಗ್ರಾಹಕರ ಪಾವತಿ ದಾಖಲಾಗಿದೆ' : 'Customer payment recorded',
            ),
          ),
        );
      }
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
              operationType: 'customer_receipt_create',
              payload: payload,
            );
      } else if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('${e.message} (${e.statusCode})')),
        );
      }
    }
    await _load();
  }

  Future<void> _exportAndShareReport() async {
    final locale = ref.read(localeProvider);
    final isKn = locale == AppLocale.kn;

    final format = await showModalBottomSheet<String>(
      context: context,
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const Icon(Icons.table_chart_outlined),
              title: Text(isKn ? 'CSV ವರದಿ ಹಂಚಿ' : 'Export & Share CSV'),
              onTap: () => Navigator.pop(ctx, 'csv'),
            ),
            ListTile(
              leading: const Icon(Icons.grid_on_outlined),
              title: Text(
                isKn
                    ? 'Excel (.xlsx) ವರದಿ ಹಂಚಿ'
                    : 'Export & Share Excel (.xlsx)',
              ),
              onTap: () => Navigator.pop(ctx, 'xlsx'),
            ),
            ListTile(
              leading: const Icon(Icons.data_object),
              title: Text(isKn ? 'JSON ಡೇಟಾ ಹಂಚಿ' : 'Export & Share JSON'),
              onTap: () => Navigator.pop(ctx, 'json'),
            ),
          ],
        ),
      ),
    );
    if (format == null) return;

    try {
      final bytes = await ref
          .read(apiClientProvider)
          .postBytes(
            '/api/v1/exports/generate',
            body: {
              'category': 'saturday_accounts',
              'format': format,
              'locale': isKn ? 'kn' : 'en',
              'period': 'weekly',
              'limit': 200,
              'offset': 0,
            },
          );
      if (bytes.isEmpty) {
        throw ApiException(
          statusCode: 500,
          code: 'EMPTY_EXPORT',
          message: 'Server returned an empty export file.',
        );
      }
      final mime = switch (format) {
        'xlsx' =>
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'csv' => 'text/csv',
        _ => 'application/json',
      };
      final dir = await getTemporaryDirectory();
      final file = File(
        '${dir.path}/gahariel-saturday-accounts-${DateTime.now().millisecondsSinceEpoch}.$format',
      );
      await file.writeAsBytes(bytes, flush: true);
      await Share.shareXFiles([
        XFile(file.path, mimeType: mime),
      ], text: 'Gahariel Weekly Accounts Export ($format)');
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              e is ApiException
                  ? e.message
                  : (isKn ? 'ರಫ್ತು ವಿಫಲವಾಗಿದೆ' : 'Export failed'),
            ),
          ),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final locale = ref.watch(localeProvider);
    final isKn = locale == AppLocale.kn;
    final cs = Theme.of(context).colorScheme;
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final hairline = cs.onSurface.withValues(alpha: 0.09);
    final surfaceBento = isDark
        ? const Color(0xFF17191D)
        : ImperialNoirColors.warmCard;
    final statement = _saturday?['statement'] as Map<String, dynamic>?;
    final netCashflowPaise =
        (statement?['netConstructionCashflowPaise'] as num?)?.toInt();
    final totalIncomePaise = (statement?['customerInflowPaise'] as num?)
        ?.toInt();
    final totalExpensePaise =
        (statement?['totalConstructionCashOutflowPaise'] as num?)?.toInt();
    final totalPayablesPaise = (statement?['totalPayablesPaise'] as num?)
        ?.toInt();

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
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(20, 14, 20, 28),
        children: [
          // Editorial Masthead (no enclosing card)
          Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      isKn ? 'ಖಜಾನೆ · ಗಹಾರಿಯೆಲ್' : 'TREASURY · GAHARIEL',
                      style: TextStyle(
                        fontSize: 10,
                        fontWeight: FontWeight.w800,
                        letterSpacing: 1.6,
                        color: cs.primary,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      isKn ? 'ಹಣಕಾಸು & ಲೆಕ್ಕ' : 'Accounts & Ledger',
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
              IconButton.outlined(
                onPressed: _exportAndShareReport,
                tooltip: isKn ? 'ರಫ್ತು' : 'Export',
                icon: const Icon(Icons.ios_share_rounded, size: 19),
              ),
            ],
          ),
          const SizedBox(height: 16),
          // Primary cashflow action strip
          Row(
            children: [
              Expanded(
                child: FilledButton.icon(
                  onPressed: _recordExpenseOfflineSafe,
                  style: FilledButton.styleFrom(
                    backgroundColor: context.gTokens.accent,
                    foregroundColor: context.gTokens.accentForeground,
                    minimumSize: const Size(48, 48),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(8),
                    ),
                  ),
                  icon: const Icon(Icons.receipt_long_outlined, size: 18),
                  label: Text(
                    isKn ? 'ಖರ್ಚು ದಾಖಲಿಸಿ' : 'Expense',
                    style: const TextStyle(fontWeight: FontWeight.w700),
                  ),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: _recordCustomerPaymentOfflineSafe,
                  style: OutlinedButton.styleFrom(
                    minimumSize: const Size(48, 48),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(8),
                    ),
                  ),
                  icon: const Icon(Icons.payments_outlined, size: 18),
                  label: Text(
                    isKn ? 'ಪಾವತಿ ಸ್ವೀಕಾರ' : 'Payment',
                    style: const TextStyle(fontWeight: FontWeight.w700),
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 18),
          if (_loading)
            const Column(
              children: [
                GaharielSkeletonCard(lines: 3),
                SizedBox(height: 12),
                GaharielSkeletonCard(lines: 2),
                SizedBox(height: 12),
                GaharielSkeletonCard(lines: 2),
              ],
            )
          else if (_loadError != null)
            GaharielErrorState(
              message: _loadError!,
              retryLabel: isKn ? 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ' : 'Retry',
              onRetry: _load,
            )
          else ...[
            if (statement != null) ...[
              FinancialFlowCard(
                locale: locale,
                agreedContractPaise: totalIncomePaise ?? 0,
                paymentsReceivedPaise: totalIncomePaise ?? 0,
                expensesIncurredPaise: totalExpensePaise ?? 0,
                wagesEarnedPaise: totalPayablesPaise ?? 0,
              ),
              const SizedBox(height: 14),
            ],
            // Anchor Weekly Cashflow Bento Block
            Container(
              decoration: BoxDecoration(
                color: surfaceBento,
                borderRadius: BorderRadius.circular(18),
                border: Border.all(
                  color: context.gTokens.accent.withValues(
                    alpha: isDark ? 0.3 : 0.38,
                  ),
                ),
              ),
              padding: const EdgeInsets.all(20),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text(
                        isKn ? 'ಶನಿವಾರ ವಾರದ ಲೆಕ್ಕ' : 'WEEKLY ACCOUNTS · 7-DAY',
                        style: TextStyle(
                          color: cs.primary,
                          fontWeight: FontWeight.w800,
                          fontSize: 10.5,
                          letterSpacing: 1.4,
                        ),
                      ),
                      Icon(
                        Icons.account_balance_wallet_outlined,
                        size: 18,
                        color: cs.primary.withValues(alpha: 0.85),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  Text(
                    formatOptionalInrFromPaise(netCashflowPaise),
                    style: TextStyle(
                      fontSize: 36,
                      fontWeight: FontWeight.w700,
                      letterSpacing: -1.0,
                      height: 1.05,
                      color: cs.onSurface,
                      fontFeatures: const [FontFeature.tabularFigures()],
                    ),
                  ),
                  const SizedBox(height: 5),
                  Text(
                    netCashflowPaise == null
                        ? (isKn
                              ? 'ವಾರದ ಲೆಕ್ಕ ಇನ್ನೂ ಲಭ್ಯವಿಲ್ಲ'
                              : 'Weekly net cashflow unavailable')
                        : (isKn
                              ? 'ನಿವ್ವಳ ನಿರ್ಮಾಣ ನಗದು ಹರಿವು'
                              : 'Net construction cashflow (7-day)'),
                    style: TextStyle(
                      fontSize: 12,
                      color: cs.onSurface.withValues(alpha: 0.6),
                    ),
                  ),
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 16),
                    child: Divider(height: 1, color: context.gTokens.hairline),
                  ),
                  Row(
                    children: [
                      Expanded(
                        child: _FinanceMetric(
                          label: isKn ? 'ಗ್ರಾಹಕ ಹಣ' : 'Receipts (In)',
                          value: formatOptionalInrFromPaise(totalIncomePaise),
                          color: context.gTokens.success,
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: _FinanceMetric(
                          label: isKn ? 'ನಗದು ವೆಚ್ಚ' : 'Outflow (Out)',
                          value: formatOptionalInrFromPaise(totalExpensePaise),
                          color: ImperialNoirColors.attentionAmber,
                        ),
                      ),
                    ],
                  ),
                  if (totalPayablesPaise != null) ...[
                    const SizedBox(height: 12),
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 9,
                      ),
                      decoration: BoxDecoration(
                        color: isDark
                            ? const Color(0xFF0B0C0E)
                            : const Color(0xFFECE7DC),
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(
                            isKn ? 'ಬಾಕಿ ಪಾವತಿಗಳು' : 'Outstanding Payables',
                            style: TextStyle(
                              fontSize: 12,
                              color: cs.onSurface.withValues(alpha: 0.7),
                            ),
                          ),
                          Text(
                            formatOptionalInrFromPaise(totalPayablesPaise),
                            style: TextStyle(
                              fontSize: 13,
                              fontWeight: FontWeight.w700,
                              color: cs.onSurface,
                              fontFeatures: const [
                                FontFeature.tabularFigures(),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ],
              ),
            ),

            sectionEyebrow(
              isKn ? 'ಲೆಡ್ಜರ್ & ಒಪ್ಪಂದಗಳು' : 'LEDGERS & CONTRACTS',
            ),

            InkWell(
              onTap: () {
                showModalBottomSheet<void>(
                  context: context,
                  isScrollControlled: true,
                  builder: (_) => SuppliersSheet(
                    projects: widget.projects,
                    onMutated: _load,
                  ),
                );
              },
              child: Padding(
                padding: const EdgeInsets.symmetric(
                  vertical: 15,
                  horizontal: 4,
                ),
                child: Row(
                  children: [
                    SizedBox(
                      width: 34,
                      child: Text(
                        '01',
                        style: TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w500,
                          color: cs.primary.withValues(alpha: 0.85),
                          fontFeatures: const [FontFeature.tabularFigures()],
                        ),
                      ),
                    ),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            isKn
                                ? 'ಸಪ್ಲೈಯರ್‌ಗಳು ಮತ್ತು ಕ್ರೆಡಿಟ್'
                                : 'Suppliers & Credit Ledger',
                            style: const TextStyle(
                              fontWeight: FontWeight.w600,
                              fontSize: 16,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            isKn
                                ? '${_suppliers.length} ಸಕ್ರಿಯ ಸಪ್ಲೈಯರ್‌ಗಳು'
                                : '${_suppliers.length} active ${_suppliers.length == 1 ? 'supplier' : 'suppliers'}',
                            style: TextStyle(
                              fontSize: 12,
                              color: cs.onSurface.withValues(alpha: 0.6),
                            ),
                          ),
                        ],
                      ),
                    ),
                    Icon(
                      Icons.arrow_forward_ios_rounded,
                      size: 13,
                      color: cs.onSurface.withValues(alpha: 0.35),
                    ),
                  ],
                ),
              ),
            ),
            Divider(height: 1, thickness: 1, color: hairline),
            InkWell(
              onTap: () async {
                await Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    builder: (_) =>
                        QuotesScopeLockScreen(projects: widget.projects),
                  ),
                );
                await _load();
              },
              child: Padding(
                padding: const EdgeInsets.symmetric(
                  vertical: 15,
                  horizontal: 4,
                ),
                child: Row(
                  children: [
                    SizedBox(
                      width: 34,
                      child: Text(
                        '02',
                        style: TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w500,
                          color: cs.primary.withValues(alpha: 0.85),
                          fontFeatures: const [FontFeature.tabularFigures()],
                        ),
                      ),
                    ),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            isKn
                                ? 'ಕೊಟೇಶನ್ ಮತ್ತು ಒಪ್ಪಂದಗಳು'
                                : 'Quotations & Contracts',
                            style: const TextStyle(
                              fontWeight: FontWeight.w600,
                              fontSize: 16,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            isKn
                                ? '${_quotes.length} ಕೊಟೇಶನ್‌ಗಳು'
                                : '${_quotes.length} ${_quotes.length == 1 ? 'quotation' : 'quotations'}',
                            style: TextStyle(
                              fontSize: 12,
                              color: cs.onSurface.withValues(alpha: 0.6),
                            ),
                          ),
                        ],
                      ),
                    ),
                    Icon(
                      Icons.arrow_forward_ios_rounded,
                      size: 13,
                      color: cs.onSurface.withValues(alpha: 0.35),
                    ),
                  ],
                ),
              ),
            ),
            Divider(height: 1, thickness: 1, color: hairline),

            if (_expenses.isNotEmpty) ...[
              sectionEyebrow(
                isKn ? 'ಇತ್ತೀಚಿನ ಖರ್ಚುಗಳು' : 'RECENT EXPENSES · OUTFLOW',
              ),
              ..._expenses.take(5).map((e) {
                final desc = e['description'] as String? ?? 'Expense';
                final date = e['expenseDate'] as String? ?? '';
                final amt =
                    (e['totalPaise'] as num?)?.toInt() ??
                    (e['amountPaise'] as num?)?.toInt();
                return Column(
                  children: [
                    Padding(
                      padding: const EdgeInsets.symmetric(
                        vertical: 13,
                        horizontal: 4,
                      ),
                      child: Row(
                        children: [
                          Container(
                            width: 7,
                            height: 7,
                            decoration: const BoxDecoration(
                              shape: BoxShape.circle,
                              color: ImperialNoirColors.attentionAmber,
                            ),
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  desc,
                                  style: const TextStyle(
                                    fontWeight: FontWeight.w600,
                                    fontSize: 14.5,
                                  ),
                                ),
                                if (date.isNotEmpty)
                                  Text(
                                    date,
                                    style: TextStyle(
                                      fontSize: 12,
                                      color: cs.onSurface.withValues(
                                        alpha: 0.56,
                                      ),
                                    ),
                                  ),
                              ],
                            ),
                          ),
                          Text(
                            '− ${formatOptionalInrFromPaise(amt)}',
                            style: const TextStyle(
                              color: ImperialNoirColors.attentionAmber,
                              fontWeight: FontWeight.w700,
                              fontSize: 14.5,
                              fontFeatures: [FontFeature.tabularFigures()],
                            ),
                          ),
                        ],
                      ),
                    ),
                    Divider(height: 1, thickness: 1, color: hairline),
                  ],
                );
              }),
            ],
            if (_payments.isNotEmpty) ...[
              sectionEyebrow(
                isKn ? 'ಇತ್ತೀಚಿನ ಗ್ರಾಹಕ ಪಾವತಿಗಳು' : 'RECENT RECEIPTS · INFLOW',
              ),
              ..._payments.take(5).map((p) {
                final date = p['receivedAt'] as String? ?? '';
                final method = p['method'] as String? ?? '';
                final amt = (p['amountPaise'] as num?)?.toInt();
                return Column(
                  children: [
                    Padding(
                      padding: const EdgeInsets.symmetric(
                        vertical: 13,
                        horizontal: 4,
                      ),
                      child: Row(
                        children: [
                          Container(
                            width: 7,
                            height: 7,
                            decoration: BoxDecoration(
                              shape: BoxShape.circle,
                              color: context.gTokens.success,
                            ),
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  humanizeStatus(method, locale),
                                  style: const TextStyle(
                                    fontWeight: FontWeight.w600,
                                    fontSize: 14.5,
                                  ),
                                ),
                                if (date.isNotEmpty)
                                  Text(
                                    date,
                                    style: TextStyle(
                                      fontSize: 12,
                                      color: cs.onSurface.withValues(
                                        alpha: 0.56,
                                      ),
                                    ),
                                  ),
                              ],
                            ),
                          ),
                          Text(
                            '+ ${formatOptionalInrFromPaise(amt)}',
                            style: TextStyle(
                              color: context.gTokens.success,
                              fontWeight: FontWeight.w700,
                              fontSize: 14.5,
                              fontFeatures: const [
                                FontFeature.tabularFigures(),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                    Divider(height: 1, thickness: 1, color: hairline),
                  ],
                );
              }),
            ],
          ],
        ],
      ),
    );
  }
}

class _FinanceMetric extends StatelessWidget {
  const _FinanceMetric({
    required this.label,
    required this.value,
    required this.color,
  });

  final String label;
  final String value;
  final Color color;

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return Container(
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: cs.surfaceContainerHighest.withValues(alpha: 0.5),
        borderRadius: BorderRadius.circular(8),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            label,
            style: TextStyle(
              fontSize: 11,
              color: cs.onSurface.withValues(alpha: 0.65),
            ),
          ),
          const SizedBox(height: 2),
          Text(
            value,
            style: TextStyle(
              fontSize: 15,
              fontWeight: FontWeight.w800,
              color: color,
            ),
          ),
        ],
      ),
    );
  }
}
