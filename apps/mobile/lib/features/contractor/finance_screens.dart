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
          .get('/api/v1/exports/all?format=json');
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
    final cashInHand =
        (_saturday?['closingCashBalancePaise'] as num?)?.toInt() ?? 0;

    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Row(
            children: [
              Expanded(
                child: ElevatedButton.icon(
                  onPressed: _recordExpenseOfflineSafe,
                  icon: const Icon(Icons.receipt_long),
                  label: Text(isKn ? '+ ಖರ್ಚು' : '+ Expense'),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: _exportAndShareJson,
                  icon: const Icon(Icons.share),
                  label: Text(isKn ? 'ಡೇಟಾ ಹಂಚಿ' : 'Export & Share'),
                ),
              ),
            ],
          ),
          const SizedBox(height: 16),
          if (_loading)
            const Center(child: CircularProgressIndicator())
          else ...[
            Card(
              child: ListTile(
                title: Text(
                  isKn ? 'ಶನಿವಾರ ವಾರದ ಲೆಕ್ಕ' : 'Saturday Weekly Accounts',
                ),
                subtitle: Text(
                  isKn ? 'ಅಂದಾಜು ಮುಕ್ತಾಯ ಬಾಕಿ' : 'Weekly cash closing balance',
                ),
                trailing: Text(
                  formatInrFromPaise(cashInHand),
                  style: const TextStyle(
                    color: ImperialNoirColors.champagneGold,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
            ),
            const SizedBox(height: 10),
            Card(
              child: ListTile(
                title: Text(
                  isKn
                      ? 'ಸಪ್ಲೈಯರ್‌ಗಳು (MaterialPulse)'
                      : 'Suppliers & Credit Ledger',
                ),
                subtitle: Text(
                  '${_suppliers.length} ${isKn ? 'ಸಪ್ಲೈಯರ್‌ಗಳು' : 'suppliers'}',
                ),
              ),
            ),
            const SizedBox(height: 10),
            Card(
              child: ListTile(
                title: Text(
                  isKn
                      ? 'ಕೊಟೇಶನ್ ಮತ್ತು ಒಪ್ಪಂದಗಳು'
                      : 'Quotations & SmartContracts',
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
