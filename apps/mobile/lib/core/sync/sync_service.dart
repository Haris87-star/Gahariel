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

  Future<Set<String>> _fetchExistingMutationIds() async {
    final ids = <String>{};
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

  Future<String?> _resolveFallbackProjectId() async {
    try {
      final resp = await api.get('/api/v1/projects');
      final projects = ((resp['projects'] as List<dynamic>?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .toList();
      if (projects.isEmpty) return null;
      for (final p in projects) {
        final st = (p['status'] as String? ?? 'active').toLowerCase();
        if (st != 'completed' && st != 'archived' && st != 'cancelled') {
          return p['id']?.toString();
        }
      }
      return projects.first['id']?.toString();
    } catch (_) {
      return null;
    }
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

    // 1. Reconcile legacy/pending outbox items against live server records first.
    final serverMutationIds = await _fetchExistingMutationIds();
    var reconciledCount = 0;
    final itemsToReplay = <OutboxMutation>[];
    for (final item in allItems) {
      if (serverMutationIds.contains(item.clientMutationId)) {
        await localDb.deleteOutboxItem(item.id);
        reconciledCount++;
      } else {
        itemsToReplay.add(item);
      }
    }

    if (itemsToReplay.isEmpty) {
      return SyncResult(
        syncedCount: 0,
        reconciledCount: reconciledCount,
        failedCount: 0,
      );
    }

    String? fallbackProjectId;
    final needsFallbackProject = itemsToReplay.any((item) {
      final pid = item.payloadMap['projectId']?.toString() ?? '';
      return pid.isEmpty;
    });
    if (needsFallbackProject) {
      fallbackProjectId = await _resolveFallbackProjectId();
    }

    // 2. Normalize legacy v0.12.4 payloads safely before batch replay.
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
      final rawProjectId = (p['projectId'] as String?) ?? '';
      final projectId = rawProjectId.isNotEmpty
          ? rawProjectId
          : (fallbackProjectId ?? '');
      if (projectId.isNotEmpty) {
        p['projectId'] = projectId;
      }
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
