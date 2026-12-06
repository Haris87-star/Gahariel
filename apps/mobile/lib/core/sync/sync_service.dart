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

    final operations = items
        .map(
          (item) => {
            'clientMutationId': item.clientMutationId,
            'operationType': item.operationType,
            'payload': item.payloadMap,
          },
        )
        .toList();

    final resp = await api.post(
      '/api/v1/sync/batch',
      body: {'operations': operations},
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
      final ok = res?['ok'] == true;
      if (ok) {
        await localDb.deleteOutboxItem(item.id);
        syncedCount++;
      } else {
        final errMsg =
            (res?['error'] as Map<String, dynamic>?)?['message'] as String? ??
            'Sync failed for ${item.operationType}';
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
