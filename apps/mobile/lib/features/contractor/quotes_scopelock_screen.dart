import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/i18n/app_strings.dart';
import '../../core/providers/app_providers.dart';
import '../../core/theme/imperial_noir_theme.dart';

class QuotesScopeLockScreen extends ConsumerStatefulWidget {
  const QuotesScopeLockScreen({super.key});

  @override
  ConsumerState<QuotesScopeLockScreen> createState() =>
      _QuotesScopeLockScreenState();
}

class _QuotesScopeLockScreenState extends ConsumerState<QuotesScopeLockScreen> {
  bool _loading = true;
  Map<String, dynamic>? _portfolio;
  List<Map<String, dynamic>> _bids = const [];
  List<Map<String, dynamic>> _contracts = const [];

  @override
  void initState() {
    super.initState();
    Future.microtask(_load);
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    final api = ref.read(apiClientProvider);
    try {
      final pf = await api.get('/api/v1/profitguard/portfolio');
      final bd = await api.get('/api/v1/competitive-quotes');
      final ct = await api.get('/api/v1/contracts');
      if (mounted) {
        setState(() {
          _portfolio = pf;
          _bids =
              ((bd['quotes'] as List<dynamic>?) ??
                      (bd['bids'] as List<dynamic>?) ??
                      const [])
                  .whereType<Map<String, dynamic>>()
                  .toList();
          _contracts = ((ct['contracts'] as List<dynamic>?) ?? const [])
              .whereType<Map<String, dynamic>>()
              .toList();
          _loading = false;
        });
      }
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isKn = ref.watch(localeProvider) == AppLocale.kn;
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
          ? const Center(child: CircularProgressIndicator())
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
                            style: const TextStyle(
                              color: ImperialNoirColors.champagneGold,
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
                  Card(
                    child: ListTile(
                      title: Text(
                        isKn ? 'ಒಪ್ಪಂದಗಳು (SmartContract)' : 'SmartContracts',
                      ),
                      trailing: Text('${_contracts.length}'),
                    ),
                  ),
                  const SizedBox(height: 8),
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
