import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/i18n/app_strings.dart';
import '../../core/network/api_client.dart';
import '../../core/providers/app_providers.dart';
import '../../core/theme/imperial_noir_theme.dart';

class CustomersLeadsScreen extends ConsumerStatefulWidget {
  const CustomersLeadsScreen({super.key, required this.onProjectCreated});

  final Future<void> Function() onProjectCreated;

  @override
  ConsumerState<CustomersLeadsScreen> createState() =>
      _CustomersLeadsScreenState();
}

class _CustomersLeadsScreenState extends ConsumerState<CustomersLeadsScreen> {
  bool _loading = true;
  List<Map<String, dynamic>> _customers = const [];
  List<Map<String, dynamic>> _enquiries = const [];

  @override
  void initState() {
    super.initState();
    Future.microtask(_load);
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    final api = ref.read(apiClientProvider);
    try {
      final cust = await api.get('/api/v1/customers');
      List<Map<String, dynamic>> enqList = const [];
      try {
        final enq = await api.get('/api/v1/leadconnect/enquiries');
        enqList = ((enq['enquiries'] as List<dynamic>?) ?? const [])
            .whereType<Map<String, dynamic>>()
            .toList();
      } catch (_) {}
      if (mounted) {
        setState(() {
          _customers = ((cust['customers'] as List<dynamic>?) ?? const [])
              .whereType<Map<String, dynamic>>()
              .toList();
          _enquiries = enqList;
          _loading = false;
        });
      }
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _addCustomer() async {
    final nameCtrl = TextEditingController();
    final phoneCtrl = TextEditingController();
    final isKn = ref.read(localeProvider) == AppLocale.kn;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(isKn ? 'ಹೊಸ ಗ್ರಾಹಕ' : 'Add Customer'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: nameCtrl,
              decoration: InputDecoration(
                labelText: isKn ? 'ಹೆಸರು' : 'Display Name',
              ),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: phoneCtrl,
              keyboardType: TextInputType.phone,
              decoration: InputDecoration(
                labelText: isKn ? 'ಫೋನ್ (+91...)' : 'Phone (+91...)',
              ),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Cancel'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Save'),
          ),
        ],
      ),
    );
    if (ok != true) return;
    try {
      await ref
          .read(apiClientProvider)
          .post(
            '/api/v1/customers',
            body: {
              'displayName': nameCtrl.text.trim(),
              if (phoneCtrl.text.trim().isNotEmpty)
                'phone': phoneCtrl.text.trim(),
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

  Future<void> _createSite() async {
    final codeCtrl = TextEditingController();
    final nameCtrl = TextEditingController();
    final addrCtrl = TextEditingController();
    final cityCtrl = TextEditingController(text: 'Bengaluru');
    final isKn = ref.read(localeProvider) == AppLocale.kn;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(isKn ? 'ಹೊಸ ಸೈಟ್ ರಚಿಸಿ' : 'Create Construction Site'),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: codeCtrl,
                decoration: const InputDecoration(labelText: 'Code'),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: nameCtrl,
                decoration: const InputDecoration(labelText: 'Site Name'),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: addrCtrl,
                decoration: const InputDecoration(labelText: 'Address'),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: cityCtrl,
                decoration: const InputDecoration(labelText: 'City'),
              ),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Cancel'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Create'),
          ),
        ],
      ),
    );
    if (ok != true) return;
    try {
      await ref
          .read(apiClientProvider)
          .post(
            '/api/v1/projects',
            body: {
              'code': codeCtrl.text.trim(),
              'name': nameCtrl.text.trim(),
              'siteAddress': addrCtrl.text.trim(),
              'city': cityCtrl.text.trim(),
            },
          );
      await widget.onProjectCreated();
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
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Row(
            children: [
              Expanded(
                child: ElevatedButton.icon(
                  onPressed: _createSite,
                  icon: const Icon(Icons.add_business),
                  label: Text(isKn ? '+ ಹೊಸ ಸೈಟ್' : '+ New Site'),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: _addCustomer,
                  icon: const Icon(Icons.person_add),
                  label: Text(isKn ? '+ ಗ್ರಾಹಕ' : '+ Customer'),
                ),
              ),
            ],
          ),
          const SizedBox(height: 16),
          if (_loading)
            const Center(child: CircularProgressIndicator())
          else ...[
            Text(
              isKn ? 'ಗ್ರಾಹಕರು' : 'Customers',
              style: const TextStyle(
                color: ImperialNoirColors.champagneGold,
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(height: 8),
            ..._customers.map(
              (c) => Card(
                child: ListTile(
                  title: Text(c['displayName'] as String? ?? ''),
                  subtitle: Text(c['phone'] as String? ?? ''),
                ),
              ),
            ),
            const SizedBox(height: 14),
            Text(
              isKn ? 'LeadConnect ವಿಚಾರಣೆಗಳು' : 'LeadConnect Enquiries',
              style: const TextStyle(
                color: ImperialNoirColors.champagneGold,
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(height: 8),
            if (_enquiries.isEmpty)
              Text(
                isKn ? 'ಯಾವುದೇ ವಿಚಾರಣೆಗಳಿಲ್ಲ.' : 'No enquiries yet.',
                style: const TextStyle(color: ImperialNoirColors.platinumGrey),
              )
            else
              ..._enquiries.map(
                (e) => Card(
                  child: ListTile(
                    title: Text(e['inquirerName'] as String? ?? ''),
                    subtitle: Text(e['projectSummary'] as String? ?? ''),
                  ),
                ),
              ),
          ],
        ],
      ),
    );
  }
}
