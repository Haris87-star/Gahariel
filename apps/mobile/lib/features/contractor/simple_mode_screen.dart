import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_tts/flutter_tts.dart';
import 'package:speech_to_text/speech_to_text.dart';

import '../../core/i18n/app_strings.dart';
import '../../core/providers/app_providers.dart';
import '../../core/theme/imperial_noir_theme.dart';

class SimpleModeScreen extends ConsumerStatefulWidget {
  const SimpleModeScreen({
    super.key,
    required this.projects,
    required this.workers,
    required this.onMutated,
  });

  final List<Map<String, dynamic>> projects;
  final List<Map<String, dynamic>> workers;
  final Future<void> Function() onMutated;

  @override
  ConsumerState<SimpleModeScreen> createState() => _SimpleModeScreenState();
}

class _SimpleModeScreenState extends ConsumerState<SimpleModeScreen> {
  final SpeechToText _stt = SpeechToText();
  final FlutterTts _tts = FlutterTts();
  bool _listening = false;
  bool _speechAvailable = true;
  String _transcript = '';

  Future<void> _toggleMic() async {
    if (_listening) {
      await _stt.stop();
      setState(() => _listening = false);
      return;
    }
    final ready = await _stt.initialize();
    if (!ready) {
      setState(() => _speechAvailable = false);
      return;
    }
    final locale = ref.read(localeProvider);
    setState(() => _listening = true);
    await _stt.listen(
      listenOptions: SpeechListenOptions(
        localeId: locale == AppLocale.kn ? 'kn_IN' : 'en_IN',
      ),
      onResult: (res) => setState(() => _transcript = res.recognizedWords),
    );
  }

  Future<void> _speak(String kn, String en) async {
    final isKn = ref.read(localeProvider) == AppLocale.kn;
    await _tts.setLanguage(isKn ? 'kn-IN' : 'en-IN');
    await _tts.speak(isKn ? kn : en);
  }

  Future<void> _openKeypadFlow(String kind) async {
    if (widget.projects.isEmpty) return;
    final projectId = widget.projects.first['id'] as String;
    final isKn = ref.read(localeProvider) == AppLocale.kn;
    var digits = '';

    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheetState) {
          final keys = [
            '1',
            '2',
            '3',
            '4',
            '5',
            '6',
            '7',
            '8',
            '9',
            '00',
            '0',
            '⌫',
          ];
          return SafeArea(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    kind == 'warranty'
                        ? (isKn
                              ? 'ವಾರಂಟಿ / ದೋಷ ವೆಚ್ಚ (₹)'
                              : 'Warranty / Defect Cost (₹)')
                        : kind == 'payment'
                        ? (isKn ? 'ಬಂದ ಹಣ (₹)' : 'Payment Received (₹)')
                        : (isKn ? 'ಖರ್ಚು ಮೊತ್ತ (₹)' : 'Expense Amount (₹)'),
                    style: const TextStyle(
                      color: ImperialNoirColors.champagneGold,
                      fontSize: 18,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: 12),
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(
                      color: ImperialNoirColors.imperialBlack,
                      borderRadius: BorderRadius.circular(8),
                      border: Border.all(
                        color: ImperialNoirColors.champagneGold,
                        width: 1.5,
                      ),
                    ),
                    child: Text(
                      '₹${digits.isEmpty ? '0' : digits}',
                      textAlign: TextAlign.right,
                      style: const TextStyle(
                        fontSize: 30,
                        fontWeight: FontWeight.w700,
                        color: ImperialNoirColors.pearlIvory,
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  GridView.count(
                    shrinkWrap: true,
                    crossAxisCount: 3,
                    childAspectRatio: 2.0,
                    mainAxisSpacing: 8,
                    crossAxisSpacing: 8,
                    children: keys.map((k) {
                      return ElevatedButton(
                        style: ElevatedButton.styleFrom(
                          backgroundColor: ImperialNoirColors.surfaceDark,
                          foregroundColor: ImperialNoirColors.pearlIvory,
                        ),
                        onPressed: () => setSheetState(() {
                          if (k == '⌫') {
                            if (digits.isNotEmpty) {
                              digits = digits.substring(0, digits.length - 1);
                            }
                          } else if (digits.length < 8) {
                            digits = digits == '0' ? k : '$digits$k';
                          }
                        }),
                        child: Text(k, style: const TextStyle(fontSize: 20)),
                      );
                    }).toList(),
                  ),
                  const SizedBox(height: 12),
                  SizedBox(
                    width: double.infinity,
                    child: ElevatedButton.icon(
                      onPressed: () async {
                        final rupees = int.tryParse(digits) ?? 0;
                        if (rupees <= 0 && kind != 'warranty') return;
                        final mutId =
                            'mob_sim_${DateTime.now().millisecondsSinceEpoch}';
                        final today = DateTime.now()
                            .toIso8601String()
                            .substring(0, 10);
                        final auth = ref.read(authControllerProvider);
                        try {
                          if (kind == 'warranty') {
                            await ref
                                .read(apiClientProvider)
                                .post(
                                  '/api/v1/projects/$projectId/warranty-defects',
                                  body: {
                                    'recordKind':
                                        'contractor_defect_correction',
                                    'description': isKn
                                        ? 'ಸೈಟ್ ದೋಷ ಸರಿಪಡಿಸುವಿಕೆ'
                                        : 'Site defect rectification',
                                    'contractorCostPaise': rupees * 100,
                                    'customerChargePaise': 0,
                                    'recordedDate': today,
                                    'paymentMethod': 'cash',
                                    'confirmedByUser': true,
                                    'clientMutationId': mutId,
                                  },
                                );
                          } else if (kind == 'payment') {
                            await ref
                                .read(apiClientProvider)
                                .post(
                                  '/api/v1/projects/$projectId/payments',
                                  body: {
                                    'direction': 'customer_payment',
                                    'paymentKind': 'progress',
                                    'method': 'cash',
                                    'status': 'confirmed',
                                    'amountPaise': rupees * 100,
                                    'receivedAt': today,
                                    'clientMutationId': mutId,
                                  },
                                );
                          } else {
                            final expPayload = {
                              'projectId': projectId,
                              'expenseScope': 'project',
                              'category': 'material',
                              'description': isKn
                                  ? 'ಸೈಟ್ ಖರ್ಚು'
                                  : 'Site Expense',
                              'paymentMethod': 'cash',
                              'amountPaise': rupees * 100,
                              'taxPaise': 0,
                              'expenseDate': today,
                              'confirmedByUser': true,
                              'clientMutationId': mutId,
                            };
                            try {
                              await ref
                                  .read(apiClientProvider)
                                  .post('/api/v1/expenses', body: expPayload);
                            } catch (_) {
                              if (auth.user != null &&
                                  auth.activeMembership != null) {
                                await ref
                                    .read(localDbProvider)
                                    .enqueueMutation(
                                      id: mutId,
                                      tenantId: auth.activeMembership!.tenantId,
                                      userId: auth.user!.id,
                                      clientMutationId: mutId,
                                      operationType: 'expense_create',
                                      payload: expPayload,
                                    );
                              }
                            }
                          }
                          if (ctx.mounted) Navigator.pop(ctx);
                          await widget.onMutated();
                        } catch (_) {}
                      },
                      icon: const Icon(Icons.check),
                      label: Text(isKn ? 'ದೃಢೀಕರಿಸಿ ಉಳಿಸಿ' : 'Confirm & Save'),
                    ),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final isKn = ref.watch(localeProvider) == AppLocale.kn;

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Center(
          child: ElevatedButton.icon(
            style: ElevatedButton.styleFrom(
              minimumSize: const Size(240, 64),
              shape: const StadiumBorder(),
            ),
            onPressed: _toggleMic,
            icon: Icon(_listening ? Icons.stop : Icons.mic, size: 28),
            label: Text(
              _listening
                  ? (isKn ? 'ನಿಲ್ಲಿಸಿ' : 'Stop Listening')
                  : (isKn ? 'ಮಾತನಾಡಿ (ಕನ್ನಡ / EN)' : 'Speak (Kannada / EN)'),
            ),
          ),
        ),
        if (!_speechAvailable)
          Padding(
            padding: const EdgeInsets.only(top: 10),
            child: Text(
              isKn
                  ? 'ಧ್ವನಿ ಸೇವೆ ಲಭ್ಯವಿಲ್ಲ — ಕೆಳಗಿನ ದೊಡ್ಡ ಟಚ್ ಬಟನ್‌ಗಳನ್ನು ಬಳಸಿ.'
                  : 'Speech service unavailable — use the guided touch actions below.',
              textAlign: TextAlign.center,
              style: const TextStyle(
                color: ImperialNoirColors.attentionAmber,
                fontSize: 12,
              ),
            ),
          ),
        if (_transcript.isNotEmpty) ...[
          const SizedBox(height: 12),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Text(_transcript),
            ),
          ),
        ],
        const SizedBox(height: 16),
        GridView.count(
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          crossAxisCount: 2,
          crossAxisSpacing: 10,
          mainAxisSpacing: 10,
          childAspectRatio: 1.45,
          children: [
            _BigTouchCard(
              icon: Icons.receipt_long,
              label: isKn ? 'ಖರ್ಚು ದಾಖಲಿಸಿ' : 'Record Expense',
              onTap: () => _openKeypadFlow('expense'),
            ),
            _BigTouchCard(
              icon: Icons.currency_rupee,
              label: isKn ? 'ಬಂದ ಹಣ' : 'Money Received',
              onTap: () => _openKeypadFlow('payment'),
            ),
            _BigTouchCard(
              icon: Icons.build_circle_outlined,
              label: isKn ? 'ವಾರಂಟಿ / ದೋಷ (₹0)' : 'Warranty / Defect',
              onTap: () => _openKeypadFlow('warranty'),
            ),
            _BigTouchCard(
              icon: Icons.volume_up,
              label: isKn ? 'ಧ್ವನಿಯಲ್ಲಿ ಕೇಳಿ' : 'Listen Summary',
              onTap: () => _speak(
                'ಒಟ್ಟು ${widget.projects.length} ಸೈಟ್‌ಗಳು ಮತ್ತು ${widget.workers.length} ಕಾರ್ಮಿಕರು ದಾಖಲಾಗಿದ್ದಾರೆ.',
                '${widget.projects.length} sites and ${widget.workers.length} workers recorded.',
              ),
            ),
          ],
        ),
      ],
    );
  }
}

class _BigTouchCard extends StatelessWidget {
  const _BigTouchCard({
    required this.icon,
    required this.label,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(12),
      child: Card(
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(icon, size: 32, color: cs.primary),
              const SizedBox(height: 8),
              Text(
                label,
                textAlign: TextAlign.center,
                style: TextStyle(
                  color: cs.onSurface,
                  fontWeight: FontWeight.w700,
                  fontSize: 13,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
