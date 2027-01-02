import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/i18n/app_strings.dart';
import '../../core/network/api_client.dart';
import '../../core/providers/app_providers.dart';
import '../../core/ui/state_views.dart';

class SuppliersSheet extends ConsumerStatefulWidget {
  const SuppliersSheet({
    super.key,
    required this.projects,
    required this.onMutated,
  });

  final List<Map<String, dynamic>> projects;
  final Future<void> Function() onMutated;

  @override
  ConsumerState<SuppliersSheet> createState() => _SuppliersSheetState();
}

class _SuppliersSheetState extends ConsumerState<SuppliersSheet> {
  bool _loading = true;
  String? _error;
  List<Map<String, dynamic>> _suppliers = const [];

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
    try {
      final resp = await ref.read(apiClientProvider).get('/api/v1/suppliers');
      if (mounted) {
        setState(() {
          _suppliers = ((resp['suppliers'] as List<dynamic>?) ?? const [])
              .whereType<Map<String, dynamic>>()
              .toList();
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

  Future<void> _addSupplier() async {
    final isKn = ref.read(localeProvider) == AppLocale.kn;
    final nameCtrl = TextEditingController();
    final phoneCtrl = TextEditingController();
    final notesCtrl = TextEditingController();

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(isKn ? 'ಹೊಸ ಸಪ್ಲೈಯರ್ ಸೇರಿಸಿ' : 'Add Supplier'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: nameCtrl,
              decoration: InputDecoration(
                labelText: isKn ? 'ಸಪ್ಲೈಯರ್ ಹೆಸರು' : 'Supplier Name',
              ),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: phoneCtrl,
              keyboardType: TextInputType.phone,
              decoration: InputDecoration(
                labelText: isKn ? 'ಫೋನ್ (ಐಚ್ಛಿಕ)' : 'Phone (optional)',
              ),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: notesCtrl,
              decoration: InputDecoration(
                labelText: isKn
                    ? 'ಟಿಪ್ಪಣಿ (ಸಿಮೆಂಟ್, ಕಬ್ಬಿಣ ಇತ್ಯಾದಿ)'
                    : 'Notes (Cement, Steel, etc.)',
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
    final name = nameCtrl.text.trim();
    if (name.length < 2) return;

    try {
      await ref
          .read(apiClientProvider)
          .post(
            '/api/v1/suppliers',
            body: {
              'displayName': name,
              if (phoneCtrl.text.trim().length >= 6)
                'phone': phoneCtrl.text.trim(),
              if (notesCtrl.text.trim().isNotEmpty)
                'notes': notesCtrl.text.trim(),
              'clientMutationId':
                  'mob_sup_${DateTime.now().millisecondsSinceEpoch}',
            },
          );
      await _load();
      await widget.onMutated();
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e is ApiException ? e.message : e.toString())),
        );
      }
    }
  }

  Future<void> _recordPurchase(Map<String, dynamic> supplier) async {
    final isKn = ref.read(localeProvider) == AppLocale.kn;
    final defaultProj = pickDefaultProject(widget.projects);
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

    String? projectId = widget.projects.length == 1
        ? widget.projects.first['id'] as String?
        : null;
    final descCtrl = TextEditingController();
    final totalCtrl = TextEditingController();
    final paidCtrl = TextEditingController(text: '0');

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDlgState) => AlertDialog(
          title: Text(
            '${isKn ? 'ಕ್ರೆಡಿಟ್ ಖರೀದಿ:' : 'Credit Purchase:'} ${supplier['displayName']}',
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
                  items: widget.projects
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
                  controller: descCtrl,
                  decoration: InputDecoration(
                    labelText: isKn ? 'ಸಾಮಗ್ರಿ ವಿವರ' : 'Material Description',
                  ),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: totalCtrl,
                  keyboardType: TextInputType.number,
                  decoration: InputDecoration(
                    labelText: isKn ? 'ಒಟ್ಟು ಮೊತ್ತ (₹)' : 'Total Bill (₹)',
                  ),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: paidCtrl,
                  keyboardType: TextInputType.number,
                  decoration: InputDecoration(
                    labelText: isKn
                        ? 'ಈಗ ಪಾವತಿಸಿದ ನಗದು (₹)'
                        : 'Paid Now (₹, 0 for full credit)',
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
              child: Text(isKn ? 'ದಾಖಲಿಸಿ' : 'Record'),
            ),
          ],
        ),
      ),
    );
    if (ok != true || projectId == null || projectId!.isEmpty) return;
    final selectedProjectId = projectId!;
    final totalRupees = int.tryParse(totalCtrl.text.trim()) ?? 0;
    final paidRupees = int.tryParse(paidCtrl.text.trim()) ?? 0;
    if (totalRupees <= 0) return;

    final today = DateTime.now().toIso8601String().substring(0, 10);
    try {
      await ref
          .read(apiClientProvider)
          .post(
            '/api/v1/suppliers/purchases',
            body: {
              'projectId': selectedProjectId,
              'supplierId': supplier['id'],
              'purchaseDate': today,
              'totalAmountPaise': totalRupees * 100,
              'paidAtPurchasePaise': paidRupees * 100,
              'paymentMethod': 'cash',
              'description': descCtrl.text.trim().length >= 2
                  ? descCtrl.text.trim()
                  : 'Material Purchase',
              'clientMutationId':
                  'mob_spu_${DateTime.now().millisecondsSinceEpoch}',
            },
          );
      await _load();
      await widget.onMutated();
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e is ApiException ? e.message : e.toString())),
        );
      }
    }
  }

  Future<void> _recordSupplierPayment(Map<String, dynamic> supplier) async {
    final isKn = ref.read(localeProvider) == AppLocale.kn;
    final amtCtrl = TextEditingController();
    String method = 'cash';

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDlgState) => AlertDialog(
          title: Text(
            '${isKn ? 'ಸಪ್ಲೈಯರ್ ಪಾವತಿ:' : 'Pay Supplier:'} ${supplier['displayName']}',
          ),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: amtCtrl,
                keyboardType: TextInputType.number,
                decoration: InputDecoration(
                  labelText: isKn ? 'ಮೊತ್ತ (₹)' : 'Amount (₹)',
                ),
              ),
              const SizedBox(height: 10),
              DropdownButtonFormField<String>(
                initialValue: method,
                decoration: InputDecoration(
                  labelText: isKn ? 'ಪಾವತಿ ವಿಧಾನ' : 'Method',
                ),
                items: const [
                  DropdownMenuItem(value: 'cash', child: Text('Cash')),
                  DropdownMenuItem(value: 'upi', child: Text('UPI')),
                  DropdownMenuItem(
                    value: 'bank_transfer',
                    child: Text('Bank Transfer'),
                  ),
                ],
                onChanged: (v) {
                  if (v != null) setDlgState(() => method = v);
                },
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
              child: Text(isKn ? 'ಪಾವತಿಸಿ' : 'Pay'),
            ),
          ],
        ),
      ),
    );
    if (ok != true) return;
    final rupees = int.tryParse(amtCtrl.text.trim()) ?? 0;
    if (rupees <= 0) return;

    final today = DateTime.now().toIso8601String().substring(0, 10);
    final version = (supplier['version'] as num?)?.toInt() ?? 1;
    try {
      await ref
          .read(apiClientProvider)
          .post(
            '/api/v1/suppliers/payments',
            body: {
              'supplierId': supplier['id'],
              'paymentDate': today,
              'paymentMethod': method,
              'amountPaise': rupees * 100,
              'paymentKind': 'purchase_settlement',
              'allocationMode': 'oldest_first',
              'expectedSupplierVersion': version,
              'clientMutationId':
                  'mob_spy_${DateTime.now().millisecondsSinceEpoch}',
            },
          );
      await _load();
      await widget.onMutated();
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
    final isKn = ref.watch(localeProvider) == AppLocale.kn;
    final cs = Theme.of(context).colorScheme;
    return SafeArea(
      child: DraggableScrollableSheet(
        expand: false,
        initialChildSize: 0.85,
        minChildSize: 0.5,
        maxChildSize: 0.95,
        builder: (_, ctrl) => ListView(
          controller: ctrl,
          padding: const EdgeInsets.all(16),
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    isKn
                        ? 'ಸಪ್ಲೈಯರ್‌ಗಳು & ಕ್ರೆಡಿಟ್ ಲೆಡ್ಜರ್'
                        : 'Suppliers & Credit Ledger',
                    style: TextStyle(
                      color: cs.primary,
                      fontWeight: FontWeight.w800,
                      fontSize: 17,
                    ),
                  ),
                ),
                ElevatedButton.icon(
                  onPressed: _addSupplier,
                  icon: const Icon(Icons.add, size: 18),
                  label: Text(isKn ? 'ಸೇರಿಸಿ' : 'Add'),
                ),
              ],
            ),
            const SizedBox(height: 12),
            if (_loading)
              const Column(
                children: [
                  GaharielSkeletonCard(lines: 2),
                  SizedBox(height: 10),
                  GaharielSkeletonCard(lines: 2),
                ],
              )
            else if (_error != null)
              GaharielErrorState(
                message: _error!,
                retryLabel: isKn ? 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ' : 'Retry',
                onRetry: _load,
              )
            else if (_suppliers.isEmpty)
              GaharielEmptyState(
                icon: Icons.local_shipping_outlined,
                title: isKn ? 'ಯಾವುದೇ ಸಪ್ಲೈಯರ್‌ಗಳಿಲ್ಲ' : 'No suppliers yet',
                subtitle: isKn
                    ? 'ಸಾಲದ ಖರೀದಿ ಮತ್ತು ಪಾವತಿಗಳನ್ನು ದಾಖಲಿಸಲು ಹೊಸ ಸಪ್ಲೈಯರ್ ಸೇರಿಸಿ.'
                    : 'Add a supplier to track credit purchases and payments.',
              )
            else
              ..._suppliers.map((s) {
                final name = s['displayName'] as String? ?? 'Supplier';
                final payable = (s['outstandingBalancePaise'] as num?)?.toInt();
                return Card(
                  margin: const EdgeInsets.only(bottom: 10),
                  child: Padding(
                    padding: const EdgeInsets.all(12),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Expanded(
                              child: Text(
                                name,
                                style: const TextStyle(
                                  fontWeight: FontWeight.w700,
                                  fontSize: 15,
                                ),
                              ),
                            ),
                            if (payable != null)
                              Text(
                                '${isKn ? 'ಬಾಕಿ:' : 'Due:'} ${formatInrFromPaise(payable)}',
                                style: TextStyle(
                                  color: cs.primary,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                          ],
                        ),
                        const SizedBox(height: 8),
                        Row(
                          children: [
                            Expanded(
                              child: OutlinedButton(
                                onPressed: () => _recordPurchase(s),
                                child: Text(
                                  isKn ? 'ಖರೀದಿ ದಾಖಲಿಸಿ' : 'Record Purchase',
                                ),
                              ),
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: ElevatedButton(
                                onPressed: () => _recordSupplierPayment(s),
                                child: Text(isKn ? 'ಪಾವತಿಸಿ' : 'Pay'),
                              ),
                            ),
                          ],
                        ),
                      ],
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
