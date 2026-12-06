import '../i18n/app_strings.dart';
import '../network/api_client.dart';

enum VoiceOsPhase {
  idle,
  listening,
  processing,
  clarifying,
  confirming,
  completed,
  error,
}

class VoiceDraftState {
  const VoiceDraftState({
    required this.id,
    required this.version,
    required this.intentType,
    required this.parsedIntent,
    required this.ambiguityFlags,
    required this.confirmationSummary,
  });

  factory VoiceDraftState.fromJson(Map<String, dynamic> json) {
    final parsed =
        (json['parsedIntent'] as Map<String, dynamic>?) ?? <String, dynamic>{};
    final flags = ((json['ambiguityFlags'] as List<dynamic>?) ?? const [])
        .whereType<Map<String, dynamic>>()
        .toList();
    final summary =
        (json['confirmationSummary'] as Map<String, dynamic>?) ??
        <String, dynamic>{};
    return VoiceDraftState(
      id: json['id'] as String? ?? '',
      version: (json['version'] as num?)?.toInt() ?? 1,
      intentType: parsed['intentType'] as String? ?? 'unknown_or_clarify',
      parsedIntent: parsed,
      ambiguityFlags: flags,
      confirmationSummary: summary,
    );
  }

  final String id;
  final int version;
  final String intentType;
  final Map<String, dynamic> parsedIntent;
  final List<Map<String, dynamic>> ambiguityFlags;
  final Map<String, dynamic> confirmationSummary;

  bool get hasBlockingAmbiguity => ambiguityFlags.any(
    (f) => f['reasonCode'] != 'number_correction_detected',
  );
}

class VoiceOsService {
  VoiceOsService({required ApiClient api})
    : _api = api; // ignore: prefer_initializing_formals

  final ApiClient _api;

  Future<VoiceDraftState> interpret({
    required String transcriptText,
    required AppLocale locale,
    String? projectId,
    String inputMode = 'browser_asr',
  }) async {
    final mutId = 'mob_voi_${DateTime.now().millisecondsSinceEpoch}';
    final resp = await _api.post(
      '/api/v1/voice/interpret',
      body: {
        'locale': locale == AppLocale.kn ? 'kn-IN' : 'en-IN',
        'inputMode': inputMode,
        'transcriptText': transcriptText.trim(),
        'projectId': ?(projectId != null && projectId.isNotEmpty
            ? projectId
            : null),
        'referenceDate': DateTime.now().toIso8601String().substring(0, 10),
        'clientMutationId': mutId,
      },
    );
    final draft = (resp['draft'] as Map<String, dynamic>?) ?? resp;
    return VoiceDraftState.fromJson(draft);
  }

  Future<VoiceDraftState> resolveDraft({
    required VoiceDraftState draft,
    String? projectId,
    String? workerId,
    int? amountPaise,
  }) async {
    final updatedIntent = Map<String, dynamic>.from(draft.parsedIntent);
    if (projectId != null) updatedIntent['projectId'] = projectId;
    if (workerId != null) updatedIntent['workerId'] = workerId;
    if (amountPaise != null && amountPaise > 0) {
      updatedIntent['amountPaise'] = amountPaise;
    }
    final resp = await _api.patch(
      '/api/v1/voice/drafts/${draft.id}',
      body: {
        'expectedVersion': draft.version,
        if (projectId != null) 'projectId': projectId,
        'parsedIntent': updatedIntent,
      },
    );
    final updated = (resp['draft'] as Map<String, dynamic>?) ?? resp;
    return VoiceDraftState.fromJson(updated);
  }

  Future<Map<String, dynamic>> confirmDraft(VoiceDraftState draft) async {
    final mutId = 'mob_vcf_${DateTime.now().millisecondsSinceEpoch}';
    return _api.post(
      '/api/v1/voice/drafts/${draft.id}/confirm',
      body: {
        'expectedVersion': draft.version,
        'confirmedByUser': true,
        'clientMutationId': mutId,
      },
    );
  }

  Future<void> discardDraft(String draftId) async {
    await _api.delete('/api/v1/voice/drafts/$draftId');
  }
}
