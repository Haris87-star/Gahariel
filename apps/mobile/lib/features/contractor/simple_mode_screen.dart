import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_tts/flutter_tts.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:speech_to_text/speech_to_text.dart';

import '../../core/i18n/app_strings.dart';
import '../../core/network/api_client.dart';
import '../../core/providers/app_providers.dart';
import '../../core/theme/imperial_noir_theme.dart';
import '../../core/voice/voice_os_controller.dart';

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
  final TextEditingController _commandCtrl = TextEditingController();
  final TextEditingController _amountFixCtrl = TextEditingController();

  VoiceOsPhase _phase = VoiceOsPhase.idle;
  String _transcript = '';
  String? _statusMessage;
  bool _micPermanentlyDenied = false;
  bool _submittedCurrentListen = false;
  VoiceDraftState? _draft;
  String? _spokenResult;
  String? _selectedProjectId;

  Map<String, dynamic>? _targetProject() {
    if (widget.projects.isEmpty) return null;
    if (_selectedProjectId != null) {
      for (final p in widget.projects) {
        if (p['id']?.toString() == _selectedProjectId) return p;
      }
    }
    if (widget.projects.length == 1) {
      return widget.projects.first;
    }
    return null;
  }

  @override
  void dispose() {
    _stt.cancel();
    _tts.stop();
    _commandCtrl.dispose();
    _amountFixCtrl.dispose();
    super.dispose();
  }

  Future<void> _speak(String kn, String en) async {
    try {
      final isKn = ref.read(localeProvider) == AppLocale.kn;
      await _tts.setLanguage(isKn ? 'kn-IN' : 'en-IN');
      await _tts.speak(isKn ? kn : en);
    } catch (_) {
      // TTS engine optional on headless/test environments
    }
  }

  String _pickBestLocaleId(List<LocaleName> locales, AppLocale desired) {
    final target = desired == AppLocale.kn ? 'kn' : 'en';
    for (final l in locales) {
      if (l.localeId.toLowerCase().startsWith('${target}_in') ||
          l.localeId.toLowerCase().startsWith('$target-in')) {
        return l.localeId;
      }
    }
    for (final l in locales) {
      if (l.localeId.toLowerCase().startsWith(target)) {
        return l.localeId;
      }
    }
    return desired == AppLocale.kn ? 'kn_IN' : 'en_IN';
  }

  Future<void> _toggleMic() async {
    final isKn = ref.read(localeProvider) == AppLocale.kn;

    if (_phase == VoiceOsPhase.listening) {
      await _stt.stop();
      if (!_submittedCurrentListen && _transcript.trim().isNotEmpty) {
        _submittedCurrentListen = true;
        await _interpretTranscript(
          _transcript.trim(),
          inputMode: 'browser_asr',
        );
      } else if (!_submittedCurrentListen) {
        setState(() => _phase = VoiceOsPhase.idle);
      }
      return;
    }

    var perm = await Permission.microphone.status;
    if (!perm.isGranted) {
      perm = await Permission.microphone.request();
    }
    if (!perm.isGranted) {
      setState(() {
        _phase = VoiceOsPhase.error;
        _micPermanentlyDenied = perm.isPermanentlyDenied;
        _statusMessage = isKn
            ? 'ಮೈಕ್ರೊಫೋನ್ ಅನುಮತಿ ನಿರಾಕರಿಸಲಾಗಿದೆ. ದಯವಿಟ್ಟು ಸೆಟ್ಟಿಂಗ್‌ಗಳಲ್ಲಿ ಅನುಮತಿಸಿ ಅಥವಾ ಕೆಳಗಿನ ಟಚ್ ಬಟನ್ ಬಳಸಿ.'
            : 'Microphone permission denied. Allow microphone access in Settings or use the guided buttons below.';
      });
      return;
    }

    final ready = await _stt.initialize(
      onStatus: (status) {
        debugPrint('[VOICEOS] stt status=$status');
        if (!mounted) return;
        if ((status == 'done' || status == 'notListening') &&
            _phase == VoiceOsPhase.listening &&
            !_submittedCurrentListen) {
          if (_transcript.trim().isNotEmpty) {
            _submittedCurrentListen = true;
            _interpretTranscript(_transcript.trim(), inputMode: 'browser_asr');
          } else {
            setState(() {
              _phase = VoiceOsPhase.idle;
              _statusMessage = isKn
                  ? 'ಯಾವುದೇ ಧ್ವನಿ ಕೇಳಿಸಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.'
                  : 'No speech detected. Tap the mic to try again.';
            });
          }
        }
      },
      onError: (err) {
        debugPrint(
          '[VOICEOS] stt error=${err.errorMsg} permanent=${err.permanent}',
        );
        if (!mounted) return;
        if (_submittedCurrentListen) return;
        setState(() {
          _phase = VoiceOsPhase.error;
          _statusMessage = isKn
              ? 'ಧ್ವನಿ ಗುರುತಿಸುವಿಕೆ ಲಭ್ಯವಿಲ್ಲ ಅಥವಾ ತೊಂದರೆಯಾಗಿದೆ (${err.errorMsg}). ಕೆಳಗಿನ ಟೈಪ್ ಅಥವಾ ಟಚ್ ಬಟನ್ ಬಳಸಿ.'
              : 'Speech recognition unavailable or interrupted (${err.errorMsg}). Use text command or touch buttons below.';
        });
      },
    );

    if (!ready) {
      setState(() {
        _phase = VoiceOsPhase.error;
        _statusMessage = isKn
            ? 'ಈ ಫೋನ್‌ನಲ್ಲಿ ಧ್ವನಿ ಗುರುತಿಸುವಿಕೆ ಸೇವೆ ಲಭ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು Google Speech Services ಸಕ್ರಿಯಗೊಳಿಸಿ ಅಥವಾ ಕೆಳಗಿನ ಬಟನ್ ಬಳಸಿ.'
            : 'Speech recognition service is unavailable on this phone. Enable Speech Services by Google or use text/touch actions below.';
      });
      return;
    }

    final locales = await _stt.locales();
    final locale = ref.read(localeProvider);
    final chosenLocaleId = _pickBestLocaleId(locales, locale);
    debugPrint(
      '[VOICEOS] listening locale=$chosenLocaleId available=${locales.length}',
    );

    setState(() {
      _phase = VoiceOsPhase.listening;
      _submittedCurrentListen = false;
      _transcript = '';
      _draft = null;
      _spokenResult = null;
      _micPermanentlyDenied = false;
      _statusMessage = isKn
          ? 'ಕೇಳಿಸಿಕೊಳ್ಳಲಾಗುತ್ತಿದೆ... ಈಗ ಮಾತನಾಡಿ'
          : 'Listening... Speak your command now';
    });

    await _stt.listen(
      listenFor: const Duration(seconds: 15),
      pauseFor: const Duration(seconds: 3),
      listenOptions: SpeechListenOptions(
        localeId: chosenLocaleId,
        listenMode: ListenMode.dictation,
      ),
      onResult: (res) {
        debugPrint(
          '[VOICEOS] result final=${res.finalResult} len=${res.recognizedWords.length}',
        );
        if (!mounted) return;
        setState(() {
          _transcript = res.recognizedWords;
          _commandCtrl.text = res.recognizedWords;
        });
        if (res.finalResult &&
            !_submittedCurrentListen &&
            res.recognizedWords.trim().isNotEmpty) {
          _submittedCurrentListen = true;
          _interpretTranscript(
            res.recognizedWords.trim(),
            inputMode: 'browser_asr',
          );
        }
      },
    );
  }

  Future<void> _interpretTranscript(
    String text, {
    String inputMode = 'manual_text',
  }) async {
    final locale = ref.read(localeProvider);
    final isKn = locale == AppLocale.kn;
    final trimmed = text.trim();
    if (trimmed.isEmpty) return;

    final lower = trimmed.toLowerCase();
    if (RegExp(r'^(hi|hello|hey|namaste|namaskara|ನಮಸ್ಕಾರ|ಹಲೋ)[!.\s]*$')
        .hasMatch(lower)) {
      const replyKn =
          'ನಮಸ್ಕಾರ! ಉದಾಹರಣೆಗೆ ಹೇಳಿ: "ಸಿಮೆಂಟ್ 5000", "ಇವತ್ತಿನ ಖರ್ಚು ಎಷ್ಟು?", ಅಥವಾ "ಕಮಲೇಶ್ ಹಾಜರಾತಿ".';
      const replyEn =
          'Hello! Try saying: "Cement 5000", "Today\'s expenses", or "Kamlesh present".';
      setState(() {
        _phase = VoiceOsPhase.completed;
        _spokenResult = isKn ? replyKn : replyEn;
        _statusMessage = null;
      });
      await _speak(replyKn, replyEn);
      return;
    }

    setState(() {
      _phase = VoiceOsPhase.processing;
      _statusMessage = isKn
          ? 'ಆಜ್ಞೆಯನ್ನು ಅರ್ಥೈಸಲಾಗುತ್ತಿದೆ...'
          : 'Processing command...';
      _spokenResult = null;
    });

    try {
      final service = VoiceOsService(api: ref.read(apiClientProvider));
      final defaultProjectId = _targetProject()?['id'] as String?;
      final draft = await service.interpret(
        transcriptText: text,
        locale: locale,
        projectId: defaultProjectId,
        inputMode: inputMode,
      );
      if (!mounted) return;
      if (draft.intentType == 'unknown_or_clarify') {
        setState(() {
          _draft = draft;
          _phase = VoiceOsPhase.error;
          _statusMessage = isKn
              ? 'ಆಜ್ಞೆ ಸ್ಪಷ್ಟವಾಗಿಲ್ಲ. ಉದಾ: "ಸಿಮೆಂಟ್ ಖರ್ಚು 5000 ರೂಪಾಯಿ ಸೇರಿಸು" ಅಥವಾ "ಇವತ್ತಿನ ಖರ್ಚು ಎಷ್ಟು?".'
              : 'Command not understood. Try e.g. "Add cement expense 5000 rupees" or "Read today\'s expenses".';
        });
        await _speak(
          'ಆಜ್ಞೆ ಸ್ಪಷ್ಟವಾಗಿಲ್ಲ, ದಯವಿಟ್ಟು ಮತ್ತೆ ಹೇಳಿ.',
          'Command not understood. Please try again.',
        );
        return;
      }

      setState(() {
        _draft = draft;
        _phase = draft.hasBlockingAmbiguity
            ? VoiceOsPhase.clarifying
            : VoiceOsPhase.confirming;
        _statusMessage = null;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _phase = VoiceOsPhase.error;
        _statusMessage = e.code == 'NETWORK_ERROR'
            ? (isKn
                  ? 'ಇಂಟರ್ನೆಟ್ ಇಲ್ಲ. ಆಫ್‌ಲೈನ್ ಖರ್ಚು ದಾಖಲಿಸಲು ಕೆಳಗಿನ ಟಚ್ ಬಟನ್ ಬಳಸಿ.'
                  : 'Offline: live voice interpretation requires internet. Use the offline-safe touch buttons below.')
            : (isKn && e.messageKn != null ? e.messageKn! : e.message);
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _phase = VoiceOsPhase.error;
        _statusMessage = e.toString();
      });
    }
  }

  Future<void> _resolveCandidate({
    String? projectId,
    String? workerId,
    int? amountPaise,
  }) async {
    final draft = _draft;
    if (draft == null) return;
    setState(() => _phase = VoiceOsPhase.processing);
    try {
      final service = VoiceOsService(api: ref.read(apiClientProvider));
      final updated = await service.resolveDraft(
        draft: draft,
        projectId: projectId,
        workerId: workerId,
        amountPaise: amountPaise,
      );
      if (!mounted) return;
      setState(() {
        _draft = updated;
        _phase = updated.hasBlockingAmbiguity
            ? VoiceOsPhase.clarifying
            : VoiceOsPhase.confirming;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _phase = VoiceOsPhase.error;
        _statusMessage = e is ApiException ? e.message : e.toString();
      });
    }
  }

  Future<void> _confirmDraft() async {
    final draft = _draft;
    if (draft == null) return;
    final isKn = ref.read(localeProvider) == AppLocale.kn;
    setState(() => _phase = VoiceOsPhase.processing);
    try {
      final service = VoiceOsService(api: ref.read(apiClientProvider));
      final res = await service.confirmDraft(draft);
      final readOnly = res['readOnlyResult'] as Map<String, dynamic>?;
      final summaryText =
          (readOnly?[isKn ? 'summaryKn' : 'summaryEn'] as String?) ??
          (readOnly?['summaryText'] as String?) ??
          (isKn ? 'ಯಶಸ್ವಿಯಾಗಿ ಪೂರ್ಣಗೊಂಡಿದೆ.' : 'Completed and saved.');
      if (!mounted) return;
      setState(() {
        _phase = VoiceOsPhase.completed;
        _spokenResult = summaryText;
        _draft = null;
        _commandCtrl.clear();
      });
      await _speak(summaryText, summaryText);
      await widget.onMutated();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _phase = VoiceOsPhase.error;
        _statusMessage = e is ApiException ? e.message : e.toString();
      });
    }
  }

  Future<void> _discardDraft() async {
    final draft = _draft;
    setState(() {
      _draft = null;
      _phase = VoiceOsPhase.idle;
      _statusMessage = null;
    });
    if (draft != null) {
      try {
        await VoiceOsService(api: ref.read(apiClientProvider))
            .discardDraft(draft.id);
      } catch (_) {}
    }
  }

  Future<void> _openKeypadFlow(String kind) async {
    final isKn = ref.read(localeProvider) == AppLocale.kn;
    final defaultProj = _targetProject();
    if (defaultProj == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            widget.projects.isEmpty
                ? (isKn
                      ? 'ಮೊದಲು ಕನಿಷ್ಠ ಒಂದು ಸೈಟ್ ರಚಿಸಿ.'
                      : 'Please create at least one site first.')
                : (isKn
                      ? 'ದಯವಿಟ್ಟು ಮೇಲ್ಭಾಗದಲ್ಲಿ ಗುರಿ ಸೈಟ್ ಆಯ್ಕೆಮಾಡಿ.'
                      : 'Please select a Target Site above first.'),
          ),
        ),
      );
      return;
    }
    final projectId = defaultProj['id'] as String;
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
                    style: TextStyle(
                      color: Theme.of(ctx).colorScheme.primary,
                      fontWeight: FontWeight.w700,
                      fontSize: 16,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    '${isKn ? 'ಸೈಟ್:' : 'Site:'} ${defaultProj['name'] ?? ''}',
                    style: TextStyle(
                      fontSize: 12.5,
                      color: Theme.of(ctx).colorScheme.onSurface
                          .withValues(alpha: 0.7),
                    ),
                  ),
                  const SizedBox(height: 12),
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(
                      color: Theme.of(ctx).colorScheme.surfaceContainerHighest,
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: Text(
                      digits.isEmpty ? '₹0' : '₹$digits',
                      textAlign: TextAlign.right,
                      style: TextStyle(
                        fontSize: 28,
                        fontWeight: FontWeight.w800,
                        color: Theme.of(ctx).colorScheme.onSurface,
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  GridView.count(
                    shrinkWrap: true,
                    crossAxisCount: 3,
                    childAspectRatio: 2.2,
                    mainAxisSpacing: 8,
                    crossAxisSpacing: 8,
                    children: keys.map((k) {
                      return OutlinedButton(
                        onPressed: () {
                          setSheetState(() {
                            if (k == '⌫') {
                              if (digits.isNotEmpty) {
                                digits = digits.substring(0, digits.length - 1);
                              }
                            } else if (digits.length < 8) {
                              digits += k;
                            }
                          });
                        },
                        child: Text(
                          k,
                          style: const TextStyle(
                            fontSize: 18,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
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
                            'mob_${kind}_${DateTime.now().millisecondsSinceEpoch}';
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
                              'category': 'other',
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
                            } on ApiException catch (e) {
                              if (e.code == 'NETWORK_ERROR' &&
                                  auth.user != null &&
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
                              } else {
                                rethrow;
                              }
                            }
                          }
                          if (ctx.mounted) Navigator.pop(ctx);
                          await widget.onMutated();
                        } catch (e) {
                          if (mounted) {
                            ScaffoldMessenger.of(context).showSnackBar(
                              SnackBar(
                                content: Text(
                                  e is ApiException ? e.message : e.toString(),
                                ),
                              ),
                            );
                          }
                        }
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
    final cs = Theme.of(context).colorScheme;
    final isListening = _phase == VoiceOsPhase.listening;
    final targetProject = _targetProject();
    final hasActiveSite = widget.projects.any(isProjectActive);

    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
      children: [
        if (widget.projects.isEmpty)
          Card(
            color: ImperialNoirColors.attentionAmber.withValues(alpha: 0.12),
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Text(
                isKn
                    ? 'ಯಾವುದೇ ಸೈಟ್‌ಗಳಿಲ್ಲ. ಮೊದಲು ಸೈಟ್‌ಗಳು ಟ್ಯಾಬ್‌ನಲ್ಲಿ ಹೊಸ ಸೈಟ್ ರಚಿಸಿ.'
                    : 'No construction sites yet. Create a site in the Sites tab first.',
                style: const TextStyle(
                  color: ImperialNoirColors.attentionAmber,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
          )
        else ...[
          if (!hasActiveSite)
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: Card(
                color: ImperialNoirColors.attentionAmber.withValues(
                  alpha: 0.12,
                ),
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Row(
                    children: [
                      const Icon(
                        Icons.info_outline,
                        color: ImperialNoirColors.attentionAmber,
                        size: 20,
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text(
                          isKn
                              ? 'ಪ್ರಸ್ತುತ ಸೈಟ್‌ಗಳು ಪೂರ್ಣಗೊಂಡಿವೆ. ಹೊಸ ಕೆಲಸಕ್ಕಾಗಿ ಸೈಟ್‌ಗಳು ಟ್ಯಾಬ್‌ನಲ್ಲಿ ಸಕ್ರಿಯ ಸೈಟ್ ರಚಿಸಿ.'
                              : 'All existing sites are marked Completed. Create an active site in Sites for new work, or confirm below.',
                          style: TextStyle(
                            color: cs.onSurface,
                            fontSize: 12.5,
                            fontWeight: FontWeight.w500,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          if (widget.projects.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: DropdownButtonFormField<String>(
                initialValue: targetProject?['id']?.toString(),
                decoration: InputDecoration(
                  isDense: true,
                  labelText: isKn ? 'ಗುರಿ ಸೈಟ್' : 'Target Site',
                  prefixIcon: const Icon(Icons.domain_outlined, size: 18),
                ),
                hint: Text(isKn ? 'ಗುರಿ ಸೈಟ್ ಆಯ್ಕೆಮಾಡಿ' : 'Select Target Site'),
                items: widget.projects.map((p) {
                  final id = p['id']?.toString() ?? '';
                  final name = p['name'] as String? ?? 'Site';
                  final status = (p['status'] as String? ?? 'active')
                      .toLowerCase();
                  final tag = isProjectActive(p)
                      ? ''
                      : ' (${status == 'completed' ? (isKn ? 'ಪೂರ್ಣ' : 'Completed') : status})';
                  return DropdownMenuItem<String>(
                    value: id,
                    child: Text('$name$tag', overflow: TextOverflow.ellipsis),
                  );
                }).toList(),
                onChanged: (val) => setState(() => _selectedProjectId = val),
              ),
            ),
        ],
        const SizedBox(height: 6),
        Center(
          child: Container(
            width: 196,
            height: 196,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              border: Border.all(
                color:
                    (isListening
                            ? ImperialNoirColors.criticalRed
                            : ImperialNoirColors.champagneGold)
                        .withValues(alpha: 0.16),
                width: 1,
              ),
            ),
            alignment: Alignment.center,
            child: Container(
              width: 152,
              height: 152,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color:
                    (isListening
                            ? ImperialNoirColors.criticalRed
                            : ImperialNoirColors.champagneGold)
                        .withValues(alpha: 0.06),
                border: Border.all(
                  color:
                      (isListening
                              ? ImperialNoirColors.criticalRed
                              : ImperialNoirColors.champagneGold)
                          .withValues(alpha: 0.34),
                  width: 1,
                ),
              ),
              alignment: Alignment.center,
              child: GestureDetector(
                onTap: _phase == VoiceOsPhase.processing ? null : _toggleMic,
                child: AnimatedContainer(
                  duration: const Duration(milliseconds: 220),
                  width: 108,
                  height: 108,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: isListening
                        ? ImperialNoirColors.criticalRed
                        : ImperialNoirColors.champagneGold,
                  ),
                  child: Icon(
                    isListening ? Icons.stop_rounded : Icons.mic_rounded,
                    size: 48,
                    color: ImperialNoirColors.imperialBlack,
                  ),
                ),
              ),
            ),
          ),
        ),
        const SizedBox(height: 14),
        Center(
          child: Text(
            switch (_phase) {
              VoiceOsPhase.listening => isKn ? 'ಕೇಳುತ್ತಿದೆ' : 'LISTENING',
              VoiceOsPhase.processing => isKn ? 'ಪ್ರಕ್ರಿಯೆ' : 'PROCESSING',
              VoiceOsPhase.confirming =>
                isKn ? 'ದೃಢೀಕರಣ' : 'AWAITING CONFIRMATION',
              VoiceOsPhase.clarifying =>
                isKn ? 'ಸ್ಪಷ್ಟೀಕರಣ' : 'NEEDS CLARIFICATION',
              VoiceOsPhase.completed => isKn ? 'ಪೂರ್ಣ' : 'READY',
              VoiceOsPhase.error => isKn ? 'ಗಮನಿಸಿ' : 'CHECK INPUT',
              VoiceOsPhase.idle =>
                isKn ? 'ಸಿದ್ಧವಾಗಿದೆ' : 'VOICE STUDIO · READY',
            },
            style: TextStyle(
              fontSize: 10.5,
              fontWeight: FontWeight.w800,
              letterSpacing: 1.5,
              color: isListening
                  ? ImperialNoirColors.criticalRed
                  : cs.onSurface.withValues(alpha: 0.52),
            ),
          ),
        ),
        const SizedBox(height: 6),
        Center(
          child: Text(
            isListening
                ? (isKn
                      ? 'ಕೇಳಿಸಿಕೊಳ್ಳಲಾಗುತ್ತಿದೆ... ನಿಲ್ಲಿಸಲು ಒತ್ತಿರಿ'
                      : 'Listening... Tap to stop')
                : (isKn
                      ? 'ಮಾತನಾಡಿ (ಕನ್ನಡ / EN)'
                      : 'Tap to Speak (Kannada / EN)'),
            style: TextStyle(
              color: cs.onSurface,
              fontWeight: FontWeight.w700,
              fontSize: 18,
              letterSpacing: -0.2,
            ),
          ),
        ),
        if (_statusMessage != null) ...[
          const SizedBox(height: 10),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Column(
                children: [
                  Text(
                    _statusMessage!,
                    textAlign: TextAlign.center,
                    style: TextStyle(
                      color: _phase == VoiceOsPhase.error
                          ? ImperialNoirColors.attentionAmber
                          : cs.onSurface,
                      fontSize: 13,
                    ),
                  ),
                  if (_micPermanentlyDenied) ...[
                    const SizedBox(height: 8),
                    OutlinedButton.icon(
                      onPressed: openAppSettings,
                      icon: const Icon(Icons.settings_outlined, size: 18),
                      label: Text(
                        isKn
                            ? 'ಆ್ಯಪ್ ಸೆಟ್ಟಿಂಗ್ಸ್ ತೆರೆಯಿರಿ'
                            : 'Open App Settings',
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ],
        if (_transcript.isNotEmpty) ...[
          const SizedBox(height: 8),
          Text(
            '“$_transcript”',
            textAlign: TextAlign.center,
            style: TextStyle(
              fontStyle: FontStyle.italic,
              color: cs.onSurface.withValues(alpha: 0.78),
            ),
          ),
        ],
        const SizedBox(height: 16),
        Container(
          decoration: BoxDecoration(
            color: Theme.of(context).brightness == Brightness.dark
                ? const Color(0xFF0B0C0E)
                : const Color(0xFFECE7DC),
            borderRadius: BorderRadius.circular(14),
            border: Border.all(
              color: ImperialNoirColors.champagneGold.withValues(alpha: 0.25),
            ),
          ),
          padding: const EdgeInsets.fromLTRB(14, 4, 6, 4),
          child: Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _commandCtrl,
                  textInputAction: TextInputAction.send,
                  onSubmitted: (v) =>
                      _interpretTranscript(v, inputMode: 'manual_text'),
                  decoration: InputDecoration(
                    filled: false,
                    border: InputBorder.none,
                    enabledBorder: InputBorder.none,
                    focusedBorder: InputBorder.none,
                    hintText: isKn
                        ? 'ಅಥವಾ ಆಜ್ಞೆ ಟೈಪ್ ಮಾಡಿ (ಉದಾ: ಸಿಮೆಂಟ್ 5000)...'
                        : 'Or type command (e.g. cement expense 5000)...',
                  ),
                ),
              ),
              const SizedBox(width: 6),
              IconButton.filled(
                style: IconButton.styleFrom(
                  backgroundColor: ImperialNoirColors.champagneGold,
                  foregroundColor: ImperialNoirColors.imperialBlack,
                ),
                onPressed: _phase == VoiceOsPhase.processing
                    ? null
                    : () => _interpretTranscript(
                        _commandCtrl.text,
                        inputMode: 'manual_text',
                      ),
                icon: const Icon(Icons.send_rounded, size: 19),
                tooltip: isKn ? 'ಕಳುಹಿಸಿ' : 'Run Command',
              ),
            ],
          ),
        ),
        if (_draft != null && _phase == VoiceOsPhase.clarifying) ...[
          const SizedBox(height: 12),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    isKn ? 'ಹೆಚ್ಚಿನ ಮಾಹಿತಿ ಬೇಕಿದೆ' : 'More Information Needed',
                    style: TextStyle(
                      color: cs.primary,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: 6),
                  ..._draft!.ambiguityFlags.map((flag) {
                    final msg = isKn
                        ? (flag['messageKn'] as String? ?? '')
                        : (flag['messageEn'] as String? ?? '');
                    final field = flag['field'] as String? ?? '';
                    final cands =
                        ((flag['candidates'] as List<dynamic>?) ?? const [])
                            .whereType<Map<String, dynamic>>()
                            .toList();
                    return Padding(
                      padding: const EdgeInsets.only(top: 6),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(msg),
                          if (cands.isNotEmpty) ...[
                            const SizedBox(height: 6),
                            Wrap(
                              spacing: 8,
                              runSpacing: 6,
                              children: cands.map((c) {
                                final id = c['id'] as String? ?? '';
                                final label = c['label'] as String? ?? id;
                                return ActionChip(
                                  label: Text(label),
                                  onPressed: () {
                                    if (field == 'projectId') {
                                      _resolveCandidate(projectId: id);
                                    } else if (field == 'workerId') {
                                      _resolveCandidate(workerId: id);
                                    }
                                  },
                                );
                              }).toList(),
                            ),
                          ],
                          if (field == 'amountPaise') ...[
                            const SizedBox(height: 8),
                            Row(
                              children: [
                                Expanded(
                                  child: TextField(
                                    controller: _amountFixCtrl,
                                    keyboardType: TextInputType.number,
                                    decoration: InputDecoration(
                                      labelText: isKn
                                          ? 'ಮೊತ್ತ (₹)'
                                          : 'Amount (₹)',
                                    ),
                                  ),
                                ),
                                const SizedBox(width: 8),
                                ElevatedButton(
                                  onPressed: () {
                                    final r =
                                        int.tryParse(
                                          _amountFixCtrl.text.trim(),
                                        ) ??
                                        0;
                                    if (r > 0) {
                                      _resolveCandidate(amountPaise: r * 100);
                                    }
                                  },
                                  child: Text(isKn ? 'ಸೇರಿಸಿ' : 'Set'),
                                ),
                              ],
                            ),
                          ],
                        ],
                      ),
                    );
                  }),
                ],
              ),
            ),
          ),
        ],
        if (_draft != null && _phase == VoiceOsPhase.confirming) ...[
          const SizedBox(height: 12),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    (_draft!.confirmationSummary[isKn ? 'titleKn' : 'titleEn']
                            as String?) ??
                        (isKn ? 'ದೃಢೀಕರಣ ಬೇಕಿದೆ' : 'Confirm Action'),
                    style: TextStyle(
                      color: cs.primary,
                      fontWeight: FontWeight.w800,
                      fontSize: 16,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    (_draft!.confirmationSummary[isKn ? 'bodyKn' : 'bodyEn']
                            as String?) ??
                        _draft!.intentType,
                  ),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Expanded(
                        child: OutlinedButton(
                          onPressed: _discardDraft,
                          child: Text(isKn ? 'ರದ್ದು' : 'Cancel'),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: ElevatedButton.icon(
                          onPressed: _confirmDraft,
                          icon: const Icon(Icons.check),
                          label: Text(isKn ? 'ದೃಢೀಕರಿಸಿ' : 'Confirm'),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        ],
        if (_spokenResult != null) ...[
          const SizedBox(height: 12),
          Card(
            child: ListTile(
              leading: const Icon(
                Icons.check_circle,
                color: ImperialNoirColors.verifiedGreen,
              ),
              title: Text(_spokenResult!),
              trailing: IconButton(
                icon: Icon(Icons.volume_up, color: cs.primary),
                onPressed: () => _speak(_spokenResult!, _spokenResult!),
              ),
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
