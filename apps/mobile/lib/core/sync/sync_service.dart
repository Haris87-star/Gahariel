import '../network/api_client.dart';
import '../storage/local_db.dart';

class SyncResult {
  const SyncResult({
    required this.syncedCount,
    required this.failedCount,
    this.errors = const [],
  });

  final int syncedCount;
  final int failedCount;
  final List<String> errors;
}

class SyncService {
  SyncService({required this.api, required this.localDb});

  final ApiClient api;
  final LocalDb localDb;

  Future<SyncResult> syncPending({
    required String tenantId,
    required String userId,
  }) async {
    final items = await localDb.listOutbox(tenantId: tenantId, userId: userId);
    if (items.isEmpty) {
      return const SyncResult(syncedCount: 0, failedCount: 0);
    }

    final payloadItems = items.map((item) {
      final p = Map<String, dynamic>.from(item.payloadMap);
      if (p['category'] == 'material') {
        p['category'] = 'other';
      }
      final projectId = (p['projectId'] as String?) ?? '';
      final businessDate =
          (p['expenseDate'] as String?) ??
          (p['workDate'] as String?) ??
          (p['receivedAt'] as String?) ??
          item.createdAt.substring(0, 10);
      return {
        'clientMutationId': item.clientMutationId,
        'projectId': projectId,
        'operation': item.operationType,
        'schemaVersion': 1,
        'businessDate': businessDate,
        'confirmedByUser': true,
        'payload': p,
      };
    }).toList();

    final resp = await api.post(
      '/api/v1/sync/batch',
      body: {'items': payloadItems},
    );
    final results = (resp['results'] as List<dynamic>?) ?? const [];

    var syncedCount = 0;
    var failedCount = 0;
    final errors = <String>[];

    for (var i = 0; i < items.length; i++) {
      final item = items[i];
      final res = i < results.length
          ? results[i] as Map<String, dynamic>?
          : null;
      final status = res?['status'] as String?;
      if (status == 'synced') {
        await localDb.deleteOutboxItem(item.id);
        syncedCount++;
      } else {
        final errMsg =
            (res?['message'] as String?) ??
            'Sync failed for ${item.operationType} ($status)';
        await localDb.markOutboxFailed(item.id, errMsg);
        failedCount++;
        errors.add(errMsg);
      }
    }

    return SyncResult(
      syncedCount: syncedCount,
      failedCount: failedCount,
      errors: errors,
    );
  }
}
