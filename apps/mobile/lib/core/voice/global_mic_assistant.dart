import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:speech_to_text/speech_to_text.dart';

import '../i18n/app_strings.dart';
import '../providers/app_providers.dart';
import '../theme/gahariel_theme.dart';
import '../ui/site_camera_sheet.dart';

enum GlobalVoiceIntentKind {
  materialRequest,
  attendance,
  openCamera,
  openExpenses,
  openTeam,
  unknown,
}

class ParsedGlobalVoiceCommand {
  const ParsedGlobalVoiceCommand({
    required this.kind,
    required this.rawTranscript,
    this.projectId,
    this.projectName,
    this.workerId,
    this.workerName,
    this.materialName,
    this.quantity,
    this.unit,
    this.attendanceStatus,
  });

  final GlobalVoiceIntentKind kind;
  final String rawTranscript;
  final String? projectId;
  final String? projectName;
  final String? workerId;
  final String? workerName;
  final String? materialName;
  final double? quantity;
  final String? unit;
  final String? attendanceStatus;
}

Map<String, dynamic>? _matchProjectInText(
  String lower,
  List<Map<String, dynamic>> projects,
) {
  if (projects.isEmpty) return null;
  Map<String, dynamic>? best;
  var bestScore = 0;
  for (final p in projects) {
    final name = (p['name'] as String? ?? '').trim();
    final code = (p['code'] as String? ?? '').trim();
    if (name.isNotEmpty && lower.contains(name.toLowerCase())) {
      if (name.length > bestScore) {
        best = p;
        bestScore = name.length;
      }
      continue;
    }
    if (code.isNotEmpty && lower.contains(code.toLowerCase())) {
      if (code.length > bestScore) {
        best = p;
        bestScore = code.length;
      }
      continue;
    }
    for (final token in name.toLowerCase().split(RegExp(r'[\s\-_,]+'))) {
      if (token.length >= 4 && lower.contains(token) && token.length > bestScore) {
        best = p;
        bestScore = token.length;
      }
    }
  }
  return best ?? (projects.length == 1 ? projects.first : null);
}

Map<String, dynamic>? _matchWorkerInText(
  String lower,
  List<Map<String, dynamic>> workers,
) {
  if (workers.isEmpty) return null;
  Map<String, dynamic>? best;
  var bestScore = 0;
  for (final w in workers) {
    final name = (w['displayName'] ?? w['display_name'] ?? '')
        .toString()
        .trim();
    if (name.isEmpty) continue;
    if (lower.contains(name.toLowerCase()) && name.length > bestScore) {
      best = w;
      bestScore = name.length;
      continue;
    }
    for (final part in name.toLowerCase().split(RegExp(r'\s+'))) {
      if (part.length >= 3 &&
          RegExp(r'\b' + RegExp.escape(part) + r'\b').hasMatch(lower) &&
          part.length > bestScore) {
        best = w;
        bestScore = part.length;
      }
    }
  }
  return best;
}

String _normalizeUnit(String? rawUnit) {
  final u = (rawUnit ?? '').trim().toLowerCase();
  return switch (u) {
    'bag' || 'bags' || 'ಮೂಟೆ' => 'bags',
    'kg' || 'kgs' || 'kilogram' || 'kilograms' || 'ಕೆಜಿ' => 'kg',
    'ton' || 'tons' || 'tonne' || 'tonnes' || 'ಟನ್' => 'tons',
    'sqft' || 'sft' => 'sqft',
    'litre' || 'litres' || 'liter' || 'liters' || 'ltr' => 'litres',
    'no' || 'nos' || 'piece' || 'pieces' || 'unit' || 'units' => 'nos',
    'load' || 'loads' => 'loads',
    _ => 'bags',
  };
}

/// Deterministic EN / Kannada / Kanglish parser for Global Mic commands.
ParsedGlobalVoiceCommand parseGlobalVoiceCommand(
  String transcript, {
  List<Map<String, dynamic>> projects = const [],
  List<Map<String, dynamic>> workers = const [],
}) {
  final trimmed = transcript.trim();
  if (trimmed.isEmpty) {
    return ParsedGlobalVoiceCommand(
      kind: GlobalVoiceIntentKind.unknown,
      rawTranscript: trimmed,
    );
  }
  final lower = trimmed.toLowerCase();
  final matchedProject = _matchProjectInText(lower, projects);
  final projectId = matchedProject?['id']?.toString();
  final projectName = matchedProject?['name']?.toString();

  // 1. Camera command
  if (RegExp(
    r'\b(camera|photo|pic|picture|snap|challan)\b|ಫೋಟೋ|ಕ್ಯಾಮೆರಾ',
  ).hasMatch(lower)) {
    return ParsedGlobalVoiceCommand(
      kind: GlobalVoiceIntentKind.openCamera,
      rawTranscript: trimmed,
      projectId: projectId,
      projectName: projectName,
    );
  }

  // 2. Team & Access navigation
  if (RegExp(r'\b(team|invite|worker list|members)\b|ತಂಡ|ಆಹ್ವಾನ')
      .hasMatch(lower)) {
    return ParsedGlobalVoiceCommand(
      kind: GlobalVoiceIntentKind.openTeam,
      rawTranscript: trimmed,
      projectId: projectId,
      projectName: projectName,
    );
  }

  // 3. Attendance / Hazri ("Raju present today", "Kamlesh half day")
  final attendanceMatch = RegExp(
    r'\b(present|absent|half\s*-?\s*day|hazri|hajari|attendance)\b|ಹಾಜರಿ|ಹಾಜರ್|ಗೈರು',
  ).firstMatch(lower);
  if (attendanceMatch != null) {
    final matchedWorker = _matchWorkerInText(lower, workers);
    var status = 'present';
    if (lower.contains('absent') || lower.contains('ಗೈರು')) {
      status = 'absent';
    } else if (lower.contains('half')) {
      status = 'half_day';
    }
    var extractedWorkerName =
        (matchedWorker?['displayName'] ?? matchedWorker?['display_name'])
            ?.toString();
    if (extractedWorkerName == null || extractedWorkerName.isEmpty) {
      final beforeKeyword = trimmed
          .substring(0, attendanceMatch.start)
          .replaceAll(RegExp(r'\b(mark|record|today|site)\b', caseSensitive: false), '')
          .trim();
      if (beforeKeyword.isNotEmpty) {
        extractedWorkerName = beforeKeyword;
      }
    }
    return ParsedGlobalVoiceCommand(
      kind: GlobalVoiceIntentKind.attendance,
      rawTranscript: trimmed,
      projectId: projectId,
      projectName: projectName,
      workerId: matchedWorker?['id']?.toString(),
      workerName: extractedWorkerName,
      attendanceStatus: status,
    );
  }

  // 4. Expenses / Saturday summary navigation
  if (RegExp(
    r'\b(expense|expenses|show money|accounts|saturday|spending|kharchu)\b|ಖರ್ಚು|ಲೆಕ್ಕ',
  ).hasMatch(lower)) {
    return ParsedGlobalVoiceCommand(
      kind: GlobalVoiceIntentKind.openExpenses,
      rawTranscript: trimmed,
      projectId: projectId,
      projectName: projectName,
    );
  }

  // 5. Material Request ("50 bags cement Indiranagar site", "100 kg steel slabs")
  final qtyMatch = RegExp(
    r'(\d+(?:\.\d+)?)\s*(bags?|kgs?|kilograms?|tonnes?|tons?|sqft|sft|litres?|liters?|ltr|nos?|pieces?|loads?|ಮೂಟೆ|ಕೆಜಿ|ಟನ್)?\s+(.+)',
    caseSensitive: false,
  ).firstMatch(trimmed);

  const materialKeywords = [
    'cement',
    'steel',
    'sand',
    'jelly',
    'aggregate',
    'brick',
    'bricks',
    'block',
    'blocks',
    'tile',
    'tiles',
    'paint',
    'pipe',
    'pipes',
    'wire',
    'wires',
    'plywood',
    'wood',
    'gravel',
    'ಸಿಮೆಂಟ್',
    'ಉಕ್ಕು',
    'ಮರಳು',
    'ಇಟ್ಟಿಗೆ',
    'ಟೈಲ್ಸ್',
    'ಪೇಂಟ್',
  ];

  final mentionsMaterialKeyword = materialKeywords.any((kw) => lower.contains(kw));
  if (qtyMatch != null || mentionsMaterialKeyword) {
    final qty = qtyMatch != null ? double.tryParse(qtyMatch.group(1) ?? '') ?? 1.0 : 1.0;
    final unit = _normalizeUnit(qtyMatch?.group(2));
    var rest = (qtyMatch?.group(3) ?? trimmed).trim();

    if (projectName != null && projectName.isNotEmpty) {
      for (final token in projectName.split(RegExp(r'[\s\-_,]+'))) {
        if (token.length >= 3) {
          rest = rest.replaceAll(
            RegExp(r'\b' + RegExp.escape(token) + r'\b', caseSensitive: false),
            '',
          );
        }
      }
    }
    rest = rest
        .replaceAll(
          RegExp(
            r'\b(site|project|for|on|at|need|want|request|send|order|kodi|beku)\b',
            caseSensitive: false,
          ),
          ' ',
        )
        .replaceAll(RegExp(r'\s+'), ' ')
        .trim();

    if (rest.isEmpty) {
      for (final kw in materialKeywords) {
        if (lower.contains(kw)) {
          rest = kw;
          break;
        }
      }
    }
    if (rest.isNotEmpty) {
      return ParsedGlobalVoiceCommand(
        kind: GlobalVoiceIntentKind.materialRequest,
        rawTranscript: trimmed,
        projectId: projectId,
        projectName: projectName,
        materialName: rest[0].toUpperCase() + rest.substring(1),
        quantity: qty,
        unit: unit,
      );
    }
  }

  return ParsedGlobalVoiceCommand(
    kind: GlobalVoiceIntentKind.unknown,
    rawTranscript: trimmed,
    projectId: projectId,
    projectName: projectName,
  );
}

Future<void> showGlobalVoiceAssistantSheet(
  BuildContext context, {
  required List<Map<String, dynamic>> projects,
  List<Map<String, dynamic>> workers = const [],
  Future<void> Function()? onMutated,
  VoidCallback? onOpenExpenses,
  VoidCallback? onOpenTeam,
}) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    builder: (_) => _GlobalVoiceAssistantSheet(
      projects: projects,
      workers: workers,
      onMutated: onMutated,
      onOpenExpenses: onOpenExpenses,
      onOpenTeam: onOpenTeam,
    ),
  );
}

class _GlobalVoiceAssistantSheet extends ConsumerStatefulWidget {
  const _GlobalVoiceAssistantSheet({
    required this.projects,
    required this.workers,
    this.onMutated,
    this.onOpenExpenses,
    this.onOpenTeam,
  });

  final List<Map<String, dynamic>> projects;
  final List<Map<String, dynamic>> workers;
  final Future<void> Function()? onMutated;
  final VoidCallback? onOpenExpenses;
  final VoidCallback? onOpenTeam;

  @override
  ConsumerState<_GlobalVoiceAssistantSheet> createState() =>
      _GlobalVoiceAssistantSheetState();
}

class _GlobalVoiceAssistantSheetState
    extends ConsumerState<_GlobalVoiceAssistantSheet> {
  final TextEditingController _inputCtrl = TextEditingController();
  final SpeechToText _stt = SpeechToText();

  bool _listening = false;
  bool _executing = false;
  late AppLocale _voiceLocale;
  ParsedGlobalVoiceCommand? _parsed;
  String? _selectedProjectId;
  String? _error;

  @override
  void initState() {
    super.initState();
    _voiceLocale = ref.read(localeProvider);
    if (widget.projects.isNotEmpty) {
      _selectedProjectId = widget.projects.first['id']?.toString();
    }
  }

  @override
  void dispose() {
    _stt.cancel();
    _inputCtrl.dispose();
    super.dispose();
  }

  void _parseCurrent() {
    final parsed = parseGlobalVoiceCommand(
      _inputCtrl.text,
      projects: widget.projects,
      workers: widget.workers,
    );
    setState(() {
      _parsed = parsed;
      _error = null;
      if (parsed.projectId != null) {
        _selectedProjectId = parsed.projectId;
      }
    });
  }

  Future<void> _toggleMic() async {
    final isKn = ref.read(localeProvider) == AppLocale.kn;
    if (_listening) {
      await _stt.stop();
      if (mounted) {
        setState(() => _listening = false);
        _parseCurrent();
      }
      return;
    }

    var perm = await Permission.microphone.status;
    if (!perm.isGranted) {
      perm = await Permission.microphone.request();
    }
    if (!perm.isGranted) {
      setState(() {
        _error = isKn
            ? 'ಮೈಕ್ರೊಫೋನ್ ಅನುಮತಿ ನಿರಾಕರಿಸಲಾಗಿದೆ. ಕೆಳಗೆ ಟೈಪ್ ಮಾಡಿ.'
            : 'Microphone permission denied. Type a command below.';
      });
      return;
    }

    final ready = await _stt.initialize(
      onStatus: (status) {
        if (!mounted) return;
        if (status == 'done' || status == 'notListening') {
          setState(() => _listening = false);
          _parseCurrent();
        }
      },
      onError: (_) {
        if (mounted) setState(() => _listening = false);
      },
    );
    if (!ready) {
      setState(() {
        _error = isKn
            ? 'ಧ್ವನಿ ಗುರುತಿಸುವಿಕೆ ಲಭ್ಯವಿಲ್ಲ.'
            : 'Speech recognition is unavailable on this device.';
      });
      return;
    }

    setState(() {
      _listening = true;
      _error = null;
    });

    await _stt.listen(
      listenOptions: SpeechListenOptions(
        localeId: _voiceLocale == AppLocale.kn ? 'kn_IN' : 'en_IN',
        listenMode: ListenMode.dictation,
        partialResults: true,
        listenFor: const Duration(seconds: 20),
        pauseFor: const Duration(seconds: 3),
      ),
      onResult: (result) {
        if (!mounted) return;
        _inputCtrl.text = result.recognizedWords;
        _inputCtrl.selection = TextSelection.fromPosition(
          TextPosition(offset: _inputCtrl.text.length),
        );
        if (result.finalResult) {
          _parseCurrent();
        }
      },
    );
  }

  Future<void> _executeParsed() async {
    final parsed = _parsed;
    if (parsed == null || _executing) return;
    final isKn = ref.read(localeProvider) == AppLocale.kn;
    final projectId = _selectedProjectId ?? parsed.projectId;
    final projectName = widget.projects
        .where((p) => p['id']?.toString() == projectId)
        .map((p) => p['name']?.toString() ?? 'Site')
        .firstOrNull;

    switch (parsed.kind) {
      case GlobalVoiceIntentKind.openCamera:
        if (projectId == null) {
          setState(
            () => _error = isKn ? 'ದಯವಿಟ್ಟು ಸೈಟ್ ಆಯ್ಕೆಮಾಡಿ.' : 'Select a site first.',
          );
          return;
        }
        Navigator.pop(context);
        await showSiteCameraSheet(
          context,
          projectId: projectId,
          projectName: projectName ?? 'Site',
        );
        await widget.onMutated?.call();
        return;

      case GlobalVoiceIntentKind.openExpenses:
        Navigator.pop(context);
        widget.onOpenExpenses?.call();
        return;

      case GlobalVoiceIntentKind.openTeam:
        Navigator.pop(context);
        widget.onOpenTeam?.call();
        return;

      case GlobalVoiceIntentKind.materialRequest:
        if (projectId == null) {
          setState(
            () => _error = isKn ? 'ದಯವಿಟ್ಟು ಸೈಟ್ ಆಯ್ಕೆಮಾಡಿ.' : 'Select a site first.',
          );
          return;
        }
        setState(() {
          _executing = true;
          _error = null;
        });
        try {
          final qty = parsed.quantity ?? 1.0;
          await ref
              .read(apiClientProvider)
              .post(
                '/api/v1/material-requests',
                body: {
                  'projectId': projectId,
                  'materialName': parsed.materialName ?? parsed.rawTranscript,
                  'unit': parsed.unit ?? 'bags',
                  'requestedQtyMilli': (qty * 1000).round().clamp(1, 100000000),
                  'urgency': 'normal',
                  'reason': 'Voice request: ${parsed.rawTranscript}',
                  'clientMutationId':
                      'mob-voice-mreq-${DateTime.now().microsecondsSinceEpoch}',
                },
              );
          await widget.onMutated?.call();
          if (mounted) {
            Navigator.pop(context);
            ScaffoldMessenger.of(context).showSnackBar(
              SnackBar(
                content: Text(
                  isKn
                      ? 'ಸಾಮಗ್ರಿ ವಿನಂತಿ ಕಳುಹಿಸಲಾಗಿದೆ'
                      : 'Material request submitted',
                ),
              ),
            );
          }
        } catch (e) {
          if (mounted) {
            setState(() {
              _executing = false;
              _error = e.toString();
            });
          }
        }
        return;

      case GlobalVoiceIntentKind.attendance:
        if (projectId == null || parsed.workerId == null) {
          setState(
            () => _error = isKn
                ? 'ಕಾರ್ಮಿಕರು ಅಥವಾ ಸೈಟ್ ಹೊಂದಾಣಿಕೆಯಾಗಲಿಲ್ಲ.'
                : 'Select the matching site & worker in Labour tab.',
          );
          return;
        }
        setState(() {
          _executing = true;
          _error = null;
        });
        try {
          final today = DateTime.now().toIso8601String().substring(0, 10);
          await ref
              .read(apiClientProvider)
              .post(
                '/api/v1/attendance',
                body: {
                  'projectId': projectId,
                  'workerId': parsed.workerId,
                  'workDate': today,
                  'attendanceStatus': parsed.attendanceStatus ?? 'present',
                  'confirmedByUser': true,
                  'clientMutationId':
                      'mob-voice-att-${DateTime.now().microsecondsSinceEpoch}',
                },
              );
          await widget.onMutated?.call();
          if (mounted) {
            Navigator.pop(context);
            ScaffoldMessenger.of(context).showSnackBar(
              SnackBar(
                content: Text(
                  isKn ? 'ಹಾಜರಾತಿ ದಾಖಲಾಗಿದೆ' : 'Attendance recorded',
                ),
              ),
            );
          }
        } catch (e) {
          if (mounted) {
            setState(() {
              _executing = false;
              _error = e.toString();
            });
          }
        }
        return;

      case GlobalVoiceIntentKind.unknown:
        setState(
          () => _error = isKn
              ? 'ಉದಾ: "50 bags cement" ಅಥವಾ "open camera"'
              : 'Try "50 bags cement", "Raju present today", or "open camera".',
        );
        return;
    }
  }

  @override
  Widget build(BuildContext context) {
    final isKn = ref.watch(localeProvider) == AppLocale.kn;
    final tokens = context.gTokens;
    final bottomInset = MediaQuery.viewInsetsOf(context).bottom;

    return Padding(
      padding: EdgeInsets.fromLTRB(20, 16, 20, 20 + bottomInset),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    isKn
                        ? 'ಧ್ವನಿ ಸಹಾಯಕ (EN / ಕನ್ನಡ)'
                        : 'Global Voice Assistant (EN / ಕನ್ನಡ)',
                    style: TextStyle(
                      fontSize: 17,
                      fontWeight: FontWeight.w800,
                      color: tokens.textPrimary,
                    ),
                  ),
                ),
                SegmentedButton<AppLocale>(
                  style: const ButtonStyle(
                    visualDensity: VisualDensity.compact,
                    tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                  ),
                  segments: const [
                    ButtonSegment(value: AppLocale.en, label: Text('EN')),
                    ButtonSegment(value: AppLocale.kn, label: Text('ಕನ್ನಡ')),
                  ],
                  selected: {_voiceLocale},
                  onSelectionChanged: (sel) {
                    if (sel.isNotEmpty) {
                      setState(() => _voiceLocale = sel.first);
                    }
                  },
                ),
              ],
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _inputCtrl,
              decoration: InputDecoration(
                labelText: isKn
                    ? 'ಆಜ್ಞೆ ಹೇಳಿ ಅಥವಾ ಟೈಪ್ ಮಾಡಿ'
                    : 'Speak or type a Kanglish / EN command',
                hintText: '50 bags cement · open camera · Raju present today',
                border: const OutlineInputBorder(),
                suffixIcon: IconButton(
                  onPressed: _parseCurrent,
                  icon: const Icon(Icons.arrow_forward_rounded),
                ),
              ),
              onSubmitted: (_) => _parseCurrent(),
            ),
            const SizedBox(height: 10),
            Row(
              children: [
                Expanded(
                  child: FilledButton.icon(
                    onPressed: _toggleMic,
                    style: FilledButton.styleFrom(
                      backgroundColor: _listening
                          ? tokens.danger
                          : tokens.accent,
                      foregroundColor: tokens.accentForeground,
                      minimumSize: const Size.fromHeight(48),
                    ),
                    icon: Icon(
                      _listening ? Icons.stop_rounded : Icons.mic_rounded,
                    ),
                    label: Text(
                      _listening
                          ? (isKn ? 'ನಿಲ್ಲಿಸಿ' : 'Listening... Tap to Stop')
                          : (isKn ? 'ಮಾತನಾಡಿ' : 'Tap to Speak'),
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 10),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: [
                for (final sample in const [
                  '50 bags cement',
                  'open camera',
                  'show expenses',
                ])
                  ActionChip(
                    label: Text(sample, style: const TextStyle(fontSize: 11.5)),
                    onPressed: () {
                      _inputCtrl.text = sample;
                      _parseCurrent();
                    },
                  ),
              ],
            ),
            if (_parsed != null && _parsed!.kind != GlobalVoiceIntentKind.unknown) ...[
              const SizedBox(height: 14),
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: tokens.surfaceMuted,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: tokens.accent.withValues(alpha: 0.4)),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      switch (_parsed!.kind) {
                        GlobalVoiceIntentKind.materialRequest =>
                          '${isKn ? 'ಸಾಮಗ್ರಿ ವಿನಂತಿ' : 'Material Request'}: ${_parsed!.quantity?.toStringAsFixed(0)} ${_parsed!.unit} ${_parsed!.materialName}',
                        GlobalVoiceIntentKind.attendance =>
                          '${isKn ? 'ಹಾಜರಾತಿ' : 'Attendance'}: ${_parsed!.workerName ?? 'Worker'} (${_parsed!.attendanceStatus})',
                        GlobalVoiceIntentKind.openCamera =>
                          isKn ? 'ಸೈಟ್ ಕ್ಯಾಮೆರಾ ತೆರೆಯಿರಿ' : 'Open Site Camera',
                        GlobalVoiceIntentKind.openExpenses =>
                          isKn ? 'ಖರ್ಚು ಮತ್ತು ಹಣ ತೆರೆಯಿರಿ' : 'Show Expenses & Accounts',
                        GlobalVoiceIntentKind.openTeam =>
                          isKn ? 'ತಂಡ ಮತ್ತು ಪ್ರವೇಶ ತೆರೆಯಿರಿ' : 'Open Team & Access',
                        GlobalVoiceIntentKind.unknown => '',
                      },
                      style: TextStyle(
                        fontWeight: FontWeight.w700,
                        color: tokens.textPrimary,
                      ),
                    ),
                    if (widget.projects.isNotEmpty &&
                        (_parsed!.kind ==
                                GlobalVoiceIntentKind.materialRequest ||
                            _parsed!.kind ==
                                GlobalVoiceIntentKind.attendance ||
                            _parsed!.kind ==
                                GlobalVoiceIntentKind.openCamera)) ...[
                      const SizedBox(height: 10),
                      DropdownButtonFormField<String>(
                        initialValue: _selectedProjectId,
                        decoration: InputDecoration(
                          labelText: isKn ? 'ಸೈಟ್' : 'Site',
                          border: const OutlineInputBorder(),
                        ),
                        items: widget.projects
                            .map(
                              (p) => DropdownMenuItem(
                                value: p['id'].toString(),
                                child: Text(p['name']?.toString() ?? 'Site'),
                              ),
                            )
                            .toList(),
                        onChanged: (v) => setState(() => _selectedProjectId = v),
                      ),
                    ],
                    const SizedBox(height: 10),
                    FilledButton.icon(
                      onPressed: _executing ? null : _executeParsed,
                      style: FilledButton.styleFrom(
                        backgroundColor: tokens.accent,
                        foregroundColor: tokens.accentForeground,
                        minimumSize: const Size.fromHeight(46),
                      ),
                      icon: const Icon(Icons.check_rounded, size: 18),
                      label: Text(
                        _executing
                            ? (isKn ? 'ಕಾರ್ಯಗತಗೊಳಿಸಲಾಗುತ್ತಿದೆ...' : 'Working...')
                            : (isKn ? 'ದೃಢೀಕರಿಸಿ ಮುಂದುವರಿಯಿರಿ' : 'Confirm Action'),
                      ),
                    ),
                  ],
                ),
              ),
            ],
            if (_error != null) ...[
              const SizedBox(height: 10),
              Text(
                _error!,
                style: TextStyle(color: tokens.danger, fontSize: 12.5),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
