import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/i18n/app_strings.dart';
import '../../core/network/api_client.dart';
import '../../core/providers/app_providers.dart';

class CustomersLeadsScreen extends ConsumerStatefulWidget {
  const CustomersLeadsScreen({super.key, required this.onProjectCreated});

  final Future<void> Function() onProjectCreated;

  @override
  ConsumerState<CustomersLeadsScreen> createState() =>
      _CustomersLeadsScreenState();
}

class _CustomersLeadsScreenState extends ConsumerState<CustomersLeadsScreen> {
  bool _loading = true;
  String _query = '';
  int _segment = 0; // 0 = Clients, 1 = Enquiries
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
        final enq = await api.get('/api/v1/leads');
        enqList = ((enq['leads'] as List<dynamic>?) ?? const [])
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
    final displayName = nameCtrl.text.trim();
    if (displayName.length < 2) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              isKn
                  ? 'ದಯವಿಟ್ಟು ಕನಿಷ್ಠ 2 ಅಕ್ಷರಗಳ ಹೆಸರನ್ನು ನಮೂದಿಸಿ.'
                  : 'Please enter a customer name (at least 2 characters).',
            ),
          ),
        );
      }
      return;
    }
    try {
      await ref
          .read(apiClientProvider)
          .post(
            '/api/v1/customers',
            body: {
              'displayName': displayName,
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
    final code = codeCtrl.text.trim();
    final name = nameCtrl.text.trim();
    if (code.length < 2 || name.length < 2) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              isKn
                  ? 'ದಯವಿಟ್ಟು ಸೈಟ್ ಕೋಡ್ ಮತ್ತು ಹೆಸರನ್ನು ನಮೂದಿಸಿ.'
                  : 'Please enter both a Site Code and Site Name.',
            ),
          ),
        );
      }
      return;
    }
    final city = cityCtrl.text.trim().isEmpty
        ? 'Bengaluru'
        : cityCtrl.text.trim();
    final siteAddress = addrCtrl.text.trim().length >= 3
        ? addrCtrl.text.trim()
        : '$name, $city';
    try {
      await ref
          .read(apiClientProvider)
          .post(
            '/api/v1/projects',
            body: {
              'code': code,
              'name': name,
              'siteAddress': siteAddress,
              'city': city,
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
    final locale = ref.watch(localeProvider);
    final isKn = locale == AppLocale.kn;
    final cs = Theme.of(context).colorScheme;
    final filteredCustomers = _customers.where((c) {
      if (_query.trim().isEmpty) return true;
      final q = _query.trim().toLowerCase();
      final name = (c['displayName'] as String? ?? '').toLowerCase();
      final phone = (c['phone'] as String? ?? '').toLowerCase();
      return name.contains(q) || phone.contains(q);
    }).toList();

    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
        children: [
          Row(
            children: [
              Expanded(
                child: ElevatedButton.icon(
                  onPressed: _createSite,
                  icon: const Icon(Icons.add_business_outlined, size: 18),
                  label: Text(isKn ? 'ಹೊಸ ಸೈಟ್' : 'New Site'),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: _addCustomer,
                  icon: const Icon(Icons.person_add_outlined, size: 18),
                  label: Text(isKn ? 'ಹೊಸ ಗ್ರಾಹಕ' : 'Add Client'),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          TextField(
            onChanged: (v) => setState(() => _query = v),
            decoration: InputDecoration(
              prefixIcon: const Icon(Icons.search),
              hintText: isKn
                  ? 'ಗ್ರಾಹಕರ ಹೆಸರು ಅಥವಾ ಫೋನ್ ಹುಡುಕಿ...'
                  : 'Search client name or phone...',
            ),
          ),
          const SizedBox(height: 12),
          SegmentedButton<int>(
            segments: [
              ButtonSegment<int>(
                value: 0,
                label: Text(
                  isKn
                      ? 'ಗ್ರಾಹಕರು (${_customers.length})'
                      : 'Clients (${_customers.length})',
                ),
              ),
              ButtonSegment<int>(
                value: 1,
                label: Text(
                  isKn
                      ? 'ವಿಚಾರಣೆಗಳು (${_enquiries.length})'
                      : 'Enquiries (${_enquiries.length})',
                ),
              ),
            ],
            selected: {_segment},
            onSelectionChanged: (sel) => setState(() => _segment = sel.first),
          ),
          const SizedBox(height: 14),
          if (_loading)
            const Padding(
              padding: EdgeInsets.all(32),
              child: Center(child: CircularProgressIndicator()),
            )
          else if (_segment == 0) ...[
            if (filteredCustomers.isEmpty)
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(20),
                  child: Column(
                    children: [
                      Icon(Icons.people_outline, size: 36, color: cs.primary),
                      const SizedBox(height: 8),
                      Text(
                        isKn
                            ? 'ಯಾವುದೇ ಗ್ರಾಹಕರು ಕಂಡುಬಂದಿಲ್ಲ. ಹೊಸ ಗ್ರಾಹಕರನ್ನು ಸೇರಿಸಿ.'
                            : 'No clients found. Add a client to link sites, contracts, and payments.',
                        textAlign: TextAlign.center,
                        style: TextStyle(
                          color: cs.onSurface.withValues(alpha: 0.72),
                        ),
                      ),
                    ],
                  ),
                ),
              )
            else
              ...filteredCustomers.map((c) {
                final name = c['displayName'] as String? ?? 'Client';
                final phone = c['phone'] as String? ?? '';
                final initials = name
                    .trim()
                    .split(RegExp(r'\s+'))
                    .take(2)
                    .map((s) => s.isNotEmpty ? s[0].toUpperCase() : '')
                    .join();
                return Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: Card(
                    child: ListTile(
                      leading: CircleAvatar(
                        backgroundColor: cs.primary.withValues(alpha: 0.16),
                        child: Text(
                          initials.isEmpty ? 'C' : initials,
                          style: TextStyle(
                            color: cs.primary,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                      ),
                      title: Text(
                        name,
                        style: const TextStyle(fontWeight: FontWeight.w700),
                      ),
                      subtitle: Text(
                        phone.isNotEmpty
                            ? phone
                            : (isKn ? 'ಫೋನ್ ಸಂಖ್ಯೆ ಇಲ್ಲ' : 'No phone recorded'),
                      ),
                    ),
                  ),
                );
              }),
          ] else ...[
            if (_enquiries.isEmpty)
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(20),
                  child: Column(
                    children: [
                      Icon(Icons.inbox_outlined, size: 36, color: cs.primary),
                      const SizedBox(height: 8),
                      Text(
                        isKn ? 'ಇನ್ನೂ ಯಾವುದೇ ವಿಚಾರಣೆಗಳಿಲ್ಲ.' : 'No client enquiries yet. Share your public profile to receive new work leads.',
                        textAlign: TextAlign.center,
                        style: TextStyle(
                          color: cs.onSurface.withValues(alpha: 0.72),
                        ),
                      ),
                    ],
                  ),
                ),
              )
            else
              ..._enquiries.map(
                (e) => Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: Card(
                    child: ListTile(
                      leading: Icon(
                        Icons.mark_email_unread_outlined,
                        color: cs.primary,
                      ),
                      title: Text(
                        e['inquirerName'] as String? ?? '',
                        style: const TextStyle(fontWeight: FontWeight.w700),
                      ),
                      subtitle: Text(e['projectSummary'] as String? ?? ''),
                    ),
                  ),
                ),
              ),
          ],
        ],
      ),
    );
  }
}
