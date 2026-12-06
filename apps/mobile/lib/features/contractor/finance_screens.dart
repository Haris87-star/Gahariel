import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:path_provider/path_provider.dart';
import 'package:share_plus/share_plus.dart';

import '../../core/i18n/app_strings.dart';
import '../../core/network/api_client.dart';
import '../../core/providers/app_providers.dart';
import '../../core/theme/imperial_noir_theme.dart';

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
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    Future.microtask(_load);
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    final api = ref.read(apiClientProvider);
    try {
      final sat = await api.get('/api/v1/accounts/saturday-summary');
      final sup = await api.get('/api/v1/suppliers');
      final qt = await api.get('/api/v1/quotations');
      if (mounted) {
        setState(() {
          _saturday = sat;
          _suppliers = ((sup['suppliers'] as List<dynamic>?) ?? const [])
              .whereType<Map<String, dynamic>>()
              .toList();
          _quotes = ((qt['quotations'] as List<dynamic>?) ?? const [])
              .whereType<Map<String, dynamic>>()
              .toList();
          _loading = false;
        });
      }
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _recordExpenseOfflineSafe() async {
    if (widget.projects.isEmpty) return;
    final projectId = widget.projects.first['id'] as String;
    final descCtrl = TextEditingController();
    final amtCtrl = TextEditingController();
    final isKn = ref.read(localeProvider) == AppLocale.kn;

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(
          isKn
              ? 'ಖರ್ಚು ದಾಖಲಿಸಿ (ಆಫ್‌ಲೈನ್ ಸುರಕ್ಷಿತ)'
              : 'Record Expense (Offline-Safe)',
        ),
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
              controller: amtCtrl,
              keyboardType: TextInputType.number,
              decoration: InputDecoration(
                labelText: isKn ? 'ಮೊತ್ತ (₹)' : 'Amount (₹)',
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
            child: Text(isKn ? 'ದಾಖಲಿಸಿ' : 'Save'),
          ),
        ],
      ),
    );
    if (ok != true) return;

    final rupees = int.tryParse(amtCtrl.text.trim()) ?? 0;
    if (rupees <= 0) return;
    final today = DateTime.now().toIso8601String().substring(0, 10);
    final mutId = 'mob_exp_${DateTime.now().millisecondsSinceEpoch}';
    final payload = {
      'projectId': projectId,
      'expenseScope': 'project',
      'category': 'material',
      'description': descCtrl.text.trim().isEmpty
          ? 'Site Material'
          : descCtrl.text.trim(),
      'paymentMethod': 'cash',
      'amountPaise': rupees * 100,
      'taxPaise': 0,
      'expenseDate': today,
      'confirmedByUser': true,
      'clientMutationId': mutId,
    };

    final auth = ref.read(authControllerProvider);
    try {
      await ref.read(apiClientProvider).post('/api/v1/expenses', body: payload);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(isKn ? 'ಖರ್ಚು ದಾಖಲಾಗಿದೆ' : 'Expense posted')),
        );
      }
    } catch (_) {
      if (auth.user != null && auth.activeMembership != null) {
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
      }
    }
    await _load();
  }

  Future<void> _exportAndShareJson() async {
    final isKn = ref.read(localeProvider) == AppLocale.kn;
    try {
      final data = await ref
          .read(apiClientProvider)
          .post('/api/v1/privacy/export', body: {});
      final dir = await getTemporaryDirectory();
      final file = File(
        '${dir.path}/gahariel-export-${DateTime.now().millisecondsSinceEpoch}.json',
      );
      await file.writeAsString(data.toString());
      await Share.shareXFiles([
        XFile(file.path),
      ], text: 'Gahariel Data Freedom Export');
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
    final cashInHandPaise = (_saturday?['closingCashBalancePaise'] as num?)
        ?.toInt();
    final totalIncomePaise = (_saturday?['totalReceiptsPaise'] as num?)
        ?.toInt();
    final totalExpensePaise = (_saturday?['totalExpensesPaise'] as num?)
        ?.toInt();

    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
        children: [
          Row(
            children: [
              Expanded(
                child: ElevatedButton.icon(
                  onPressed: _recordExpenseOfflineSafe,
                  icon: const Icon(Icons.receipt_long_outlined, size: 18),
                  label: Text(isKn ? 'ಖರ್ಚು ದಾಖಲಿಸಿ' : 'Record Expense'),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: _exportAndShareJson,
                  icon: const Icon(Icons.ios_share, size: 18),
                  label: Text(isKn ? 'ಡೇಟಾ ಹಂಚಿ' : 'Export & Share'),
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          if (_loading)
            const Padding(
              padding: EdgeInsets.all(32),
              child: Center(child: CircularProgressIndicator()),
            )
          else ...[
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      isKn ? 'ಶನಿವಾರ ವಾರದ ಲೆಕ್ಕ' : 'Weekly Accounts (Saturday)',
                      style: TextStyle(
                        color: cs.primary,
                        fontWeight: FontWeight.w700,
                        fontSize: 13,
                      ),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      formatOptionalInrFromPaise(cashInHandPaise),
                      style: TextStyle(
                        fontSize: 26,
                        fontWeight: FontWeight.w800,
                        color: cs.onSurface,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      cashInHandPaise == null
                          ? (isKn
                                ? 'ವಾರದ ಲೆಕ್ಕ ಇನ್ನೂ ಲಭ್ಯವಿಲ್ಲ'
                                : 'Weekly cash closing balance unavailable')
                          : (isKn
                                ? 'ವಾರದ ಮುಕ್ತಾಯ ನಗದು ಬಾಕಿ'
                                : 'Weekly closing cash balance'),
                      style: TextStyle(
                        fontSize: 12,
                        color: cs.onSurface.withValues(alpha: 0.65),
                      ),
                    ),
                    const SizedBox(height: 12),
                    Row(
                      children: [
                        Expanded(
                          child: _FinanceMetric(
                            label: isKn ? 'ಆದಾಯ' : 'Receipts',
                            value: formatOptionalInrFromPaise(totalIncomePaise),
                            color: ImperialNoirColors.verifiedGreen,
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: _FinanceMetric(
                            label: isKn ? 'ವೆಚ್ಚ' : 'Expenses',
                            value: formatOptionalInrFromPaise(
                              totalExpensePaise,
                            ),
                            color: ImperialNoirColors.attentionAmber,
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 10),
            Card(
              child: ListTile(
                leading: Icon(Icons.local_shipping_outlined, color: cs.primary),
                title: Text(
                  isKn
                      ? 'ಸಪ್ಲೈಯರ್‌ಗಳು ಮತ್ತು ಕ್ರೆಡಿಟ್'
                      : 'Suppliers & Credit Ledger',
                  style: const TextStyle(fontWeight: FontWeight.w700),
                ),
                subtitle: Text(
                  '${_suppliers.length} ${isKn ? 'ಸಕ್ರಿಯ ಸಪ್ಲೈಯರ್‌ಗಳು' : 'active suppliers'}',
                ),
              ),
            ),
            const SizedBox(height: 10),
            Card(
              child: ListTile(
                leading: Icon(Icons.description_outlined, color: cs.primary),
                title: Text(
                  isKn ? 'ಕೊಟೇಶನ್ ಮತ್ತು ಒಪ್ಪಂದಗಳು' : 'Quotations & Contracts',
                  style: const TextStyle(fontWeight: FontWeight.w700),
                ),
                subtitle: Text(
                  '${_quotes.length} ${isKn ? 'ಕೊಟೇಶನ್‌ಗಳು' : 'quotations'}',
                ),
              ),
            ),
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
