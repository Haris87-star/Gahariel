import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/i18n/app_strings.dart';
import '../../core/network/api_client.dart';
import '../../core/providers/app_providers.dart';
import '../../core/theme/imperial_noir_theme.dart';

class AddWorkerSheet extends ConsumerStatefulWidget {
  const AddWorkerSheet({super.key, required this.onCreated});

  final Future<void> Function() onCreated;

  @override
  ConsumerState<AddWorkerSheet> createState() => _AddWorkerSheetState();
}

class _AddWorkerSheetState extends ConsumerState<AddWorkerSheet> {
  final _nameCtrl = TextEditingController();
  final _phoneCtrl = TextEditingController();
  final _rateCtrl = TextEditingController(text: '850');
  final _customEnCtrl = TextEditingController();
  final _customKnCtrl = TextEditingController();
  String _selectedTrade = 'steel_fixer';
  final Set<String> _secondaryTrades = {};
  bool _busy = false;

  @override
  void dispose() {
    _nameCtrl.dispose();
    _phoneCtrl.dispose();
    _rateCtrl.dispose();
    _customEnCtrl.dispose();
    _customKnCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final rupees = int.tryParse(_rateCtrl.text.trim()) ?? 0;
    if (_nameCtrl.text.trim().length < 2 || rupees < 0) return;
    setState(() => _busy = true);
    try {
      await ref
          .read(apiClientProvider)
          .post(
            '/api/v1/workers',
            body: {
              'displayName': _nameCtrl.text.trim(),
              if (_phoneCtrl.text.trim().isNotEmpty)
                'phone': _phoneCtrl.text.trim(),
              'tradeType': _selectedTrade,
              if (_selectedTrade == 'custom' &&
                  _customEnCtrl.text.trim().isNotEmpty)
                'customTradeLabel': _customEnCtrl.text.trim(),
              if (_selectedTrade == 'custom' &&
                  _customKnCtrl.text.trim().isNotEmpty)
                'customTradeLabelKn': _customKnCtrl.text.trim(),
              if (_secondaryTrades.isNotEmpty)
                'secondaryTrades': _secondaryTrades.toList(),
              'dailyRatePaise': rupees * 100,
            },
          );
      if (mounted) Navigator.pop(context);
      await widget.onCreated();
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e is ApiException ? e.message : e.toString())),
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final locale = ref.watch(localeProvider);
    final isKn = locale == AppLocale.kn;

    return SafeArea(
      child: Padding(
        padding: EdgeInsets.only(
          left: 16,
          right: 16,
          top: 16,
          bottom: MediaQuery.of(context).viewInsets.bottom + 16,
        ),
        child: ListView(
          shrinkWrap: true,
          children: [
            Text(
              isKn ? 'ಹೊಸ ಕಾರ್ಮಿಕರನ್ನು ಸೇರಿಸಿ' : 'Add Construction Worker',
              style: const TextStyle(
                color: ImperialNoirColors.champagneGold,
                fontSize: 18,
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _nameCtrl,
              decoration: InputDecoration(
                labelText: isKn ? 'ಹೆಸರು' : 'Worker Name',
              ),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: _phoneCtrl,
              keyboardType: TextInputType.phone,
              decoration: InputDecoration(
                labelText: isKn ? 'ಫೋನ್ (ಐಚ್ಛಿಕ)' : 'Phone (optional)',
              ),
            ),
            const SizedBox(height: 10),
            DropdownButtonFormField<String>(
              initialValue: _selectedTrade,
              isExpanded: true,
              decoration: InputDecoration(
                labelText: isKn ? 'ಪ್ರಮುಖ ವೃತ್ತಿ' : 'Primary Trade',
              ),
              items: kConstructionTrades
                  .map(
                    (t) => DropdownMenuItem(
                      value: t.code,
                      child: Text(t.label(locale)),
                    ),
                  )
                  .toList(),
              onChanged: (v) {
                if (v != null) setState(() => _selectedTrade = v);
              },
            ),
            if (_selectedTrade == 'custom') ...[
              const SizedBox(height: 10),
              TextField(
                controller: _customEnCtrl,
                decoration: InputDecoration(
                  labelText: isKn
                      ? 'ಕಸ್ಟಮ್ ವೃತ್ತಿ (ಇಂಗ್ಲಿಷ್)'
                      : 'Custom Trade (English)',
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _customKnCtrl,
                decoration: InputDecoration(
                  labelText: isKn
                      ? 'ಕಸ್ಟಮ್ ವೃತ್ತಿ (ಕನ್ನಡ)'
                      : 'Custom Trade (Kannada)',
                ),
              ),
            ],
            const SizedBox(height: 10),
            TextField(
              controller: _rateCtrl,
              keyboardType: TextInputType.number,
              decoration: InputDecoration(
                labelText: isKn ? 'ದಿನದ ಕೂಲಿ (₹)' : 'Daily Wage (₹)',
              ),
            ),
            const SizedBox(height: 12),
            Text(
              isKn
                  ? 'ಹೆಚ್ಚುವರಿ ಕೌಶಲ್ಯಗಳು (ಐಚ್ಛಿಕ)'
                  : 'Secondary Skills (optional)',
              style: const TextStyle(
                color: ImperialNoirColors.platinumGrey,
                fontSize: 12,
              ),
            ),
            const SizedBox(height: 6),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: kConstructionTrades
                  .where(
                    (t) =>
                        t.code != _selectedTrade &&
                        t.code != 'custom' &&
                        t.code != 'other',
                  )
                  .take(12)
                  .map((t) {
                    final selected = _secondaryTrades.contains(t.code);
                    return FilterChip(
                      label: Text(
                        t.label(locale),
                        style: const TextStyle(fontSize: 11),
                      ),
                      selected: selected,
                      onSelected: (val) => setState(() {
                        if (val && _secondaryTrades.length < 6) {
                          _secondaryTrades.add(t.code);
                        } else {
                          _secondaryTrades.remove(t.code);
                        }
                      }),
                    );
                  })
                  .toList(),
            ),
            const SizedBox(height: 16),
            ElevatedButton(
              onPressed: _busy ? null : _submit,
              child: Text(isKn ? 'ಕಾರ್ಮಿಕರನ್ನು ಉಳಿಸಿ' : 'Save Worker'),
            ),
          ],
        ),
      ),
    );
  }
}
