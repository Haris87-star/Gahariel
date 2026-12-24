import '../network/api_client.dart';
import '../storage/local_db.dart';

class SyncResult {
  const SyncResult({
    required this.syncedCount,
    this.reconciledCount = 0,
    required this.failedCount,
    this.errors = const [],
  });

  final int syncedCount;
  final int reconciledCount;
  final int failedCount;
  final List<String> errors;
}

class SyncService {
  SyncService({required this.api, required this.localDb});

  final ApiClient api;
  final LocalDb localDb;

  Future<Set<String>> _fetchExistingMutationIds(
    List<String> candidateIds,
  ) async {
    final ids = <String>{};
    if (candidateIds.isEmpty) return ids;
    try {
      final resp = await api.post(
        '/api/v1/sync/reconcile',
        body: {'clientMutationIds': candidateIds.take(100).toList()},
      );
      final rec = resp['reconciledIds'];
      if (rec is List) {
        for (final r in rec) {
          if (r != null) ids.add(r.toString());
        }
      }
      return ids;
    } catch (_) {
      // Fallback for older API builds before /sync/reconcile
    }
    for (final endpoint in const [
      '/api/v1/expenses?limit=50',
      '/api/v1/payments?limit=50',
      '/api/v1/attendance?limit=50',
    ]) {
      try {
        final resp = await api.get(endpoint);
        for (final key in const ['expenses', 'payments', 'attendance']) {
          final rows = resp[key];
          if (rows is List) {
            for (final row in rows) {
              if (row is Map) {
                final cmid =
                    (row['clientMutationId'] ?? row['client_mutation_id'])
                        ?.toString();
                if (cmid != null && cmid.isNotEmpty) {
                  ids.add(cmid);
                }
              }
            }
          }
        }
      } catch (_) {
        // Best-effort reconciliation; /api/v1/sync/batch still enforces server idempotency.
      }
    }
    return ids;
  }

  Future<SyncResult> syncPending({
    required String tenantId,
    required String userId,
  }) async {
    final allItems = await localDb.listOutbox(
      tenantId: tenantId,
      userId: userId,
    );
    if (allItems.isEmpty) {
      return const SyncResult(syncedCount: 0, failedCount: 0);
    }

    // 1. Reconcile pending outbox items against live server records first.
    final serverMutationIds = await _fetchExistingMutationIds(
      allItems.map((e) => e.clientMutationId).toList(),
    );
    var reconciledCount = 0;
    var failedCount = 0;
    final errors = <String>[];
    final itemsToReplay = <OutboxMutation>[];

    for (final item in allItems) {
      if (serverMutationIds.contains(item.clientMutationId)) {
        await localDb.deleteOutboxItem(item.id);
        reconciledCount++;
        continue;
      }
      final pid = item.payloadMap['projectId']?.toString() ?? '';
      if (pid.isEmpty) {
        // Never silently reassign a transaction to another project.
        const msg =
            'Missing site selection (projectId). Re-record on the intended site or confirm discard.';
        await localDb.markOutboxFailed(item.id, msg);
        failedCount++;
        errors.add(msg);
        continue;
      }
      itemsToReplay.add(item);
    }

    if (itemsToReplay.isEmpty) {
      return SyncResult(
        syncedCount: 0,
        reconciledCount: reconciledCount,
        failedCount: failedCount,
        errors: errors,
      );
    }

    // 2. Normalize legacy v0.12.4 payloads safely without altering target projectId.
    final payloadItems = itemsToReplay.map((item) {
      final p = Map<String, dynamic>.from(item.payloadMap);
      if (p['category'] == 'material') {
        p['category'] = 'other';
      }
      if (item.operationType == 'expense_create') {
        p['expenseScope'] ??= 'project';
        p['paymentMethod'] ??= 'cash';
        p['paymentState'] ??= 'paid';
      }
      final projectId = p['projectId'] as String;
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
    for (var i = 0; i < itemsToReplay.length; i++) {
      final item = itemsToReplay[i];
      final res = i < results.length
          ? results[i] as Map<String, dynamic>?
          : null;
      final status = res?['status'] as String?;
      if (status == 'synced' || status == 'already_synced') {
        await localDb.deleteOutboxItem(item.id);
        syncedCount++;
      } else {
        final errMsg =
            (res?['message'] as String?) ??
            'Sync ${status ?? 'failed'} for ${item.operationType}';
        await localDb.markOutboxFailed(item.id, errMsg);
        failedCount++;
        errors.add(errMsg);
      }
    }

    return SyncResult(
      syncedCount: syncedCount,
      reconciledCount: reconciledCount,
      failedCount: failedCount,
      errors: errors,
    );
  }
}
