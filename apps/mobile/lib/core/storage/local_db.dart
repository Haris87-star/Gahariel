import 'dart:convert';

import 'package:path/path.dart' as p;
import 'package:sqflite/sqflite.dart';

class OutboxMutation {
  const OutboxMutation({
    required this.id,
    required this.tenantId,
    required this.userId,
    required this.clientMutationId,
    required this.operationType,
    required this.payloadJson,
    required this.status,
    required this.retryCount,
    this.lastError,
    required this.createdAt,
  });

  final String id;
  final String tenantId;
  final String userId;
  final String clientMutationId;
  final String operationType;
  final String payloadJson;
  final String status; // 'pending' | 'failed'
  final int retryCount;
  final String? lastError;
  final String createdAt;

  Map<String, dynamic> get payloadMap =>
      jsonDecode(payloadJson) as Map<String, dynamic>;

  factory OutboxMutation.fromRow(Map<String, Object?> row) {
    return OutboxMutation(
      id: row['id'] as String,
      tenantId: row['tenant_id'] as String,
      userId: row['user_id'] as String,
      clientMutationId: row['client_mutation_id'] as String,
      operationType: row['operation_type'] as String,
      payloadJson: row['payload_json'] as String,
      status: row['status'] as String,
      retryCount: (row['retry_count'] as int?) ?? 0,
      lastError: row['last_error'] as String?,
      createdAt: row['created_at'] as String,
    );
  }
}

class LocalDb {
  LocalDb({String? customPath}) : _customPath = customPath;

  final String? _customPath;
  Database? _db;

  Future<Database> get database async {
    if (_db != null && _db!.isOpen) return _db!;
    final dbPath =
        _customPath ?? p.join(await getDatabasesPath(), 'gahariel_mobile.db');
    _db = await openDatabase(
      dbPath,
      version: 1,
      onCreate: (db, version) async {
        await db.execute('''
          CREATE TABLE cached_kv (
            cache_key TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL,
            user_id TEXT NOT NULL,
            json_value TEXT NOT NULL,
            updated_at TEXT NOT NULL
          )
        ''');
        await db.execute('''
          CREATE TABLE offline_outbox (
            id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL,
            user_id TEXT NOT NULL,
            client_mutation_id TEXT NOT NULL UNIQUE,
            operation_type TEXT NOT NULL,
            payload_json TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending',
            retry_count INTEGER NOT NULL DEFAULT 0,
            last_error TEXT,
            created_at TEXT NOT NULL
          )
        ''');
        await db.execute('''
          CREATE INDEX idx_outbox_tenant_user_status
          ON offline_outbox(tenant_id, user_id, status, created_at)
        ''');
      },
    );
    return _db!;
  }

  Future<void> putCache({
    required String tenantId,
    required String userId,
    required String key,
    required Map<String, dynamic> value,
  }) async {
    final db = await database;
    final compositeKey = '$userId::$tenantId::$key';
    await db.insert('cached_kv', {
      'cache_key': compositeKey,
      'tenant_id': tenantId,
      'user_id': userId,
      'json_value': jsonEncode(value),
      'updated_at': DateTime.now().toUtc().toIso8601String(),
    }, conflictAlgorithm: ConflictAlgorithm.replace);
  }

  Future<Map<String, dynamic>?> getCache({
    required String tenantId,
    required String userId,
    required String key,
  }) async {
    final db = await database;
    final rows = await db.query(
      'cached_kv',
      where: 'cache_key = ? AND tenant_id = ? AND user_id = ?',
      whereArgs: ['$userId::$tenantId::$key', tenantId, userId],
      limit: 1,
    );
    if (rows.isEmpty) return null;
    return jsonDecode(rows.first['json_value'] as String)
        as Map<String, dynamic>;
  }

  Future<void> enqueueMutation({
    required String id,
    required String tenantId,
    required String userId,
    required String clientMutationId,
    required String operationType,
    required Map<String, dynamic> payload,
  }) async {
    final db = await database;
    await db.insert('offline_outbox', {
      'id': id,
      'tenant_id': tenantId,
      'user_id': userId,
      'client_mutation_id': clientMutationId,
      'operation_type': operationType,
      'payload_json': jsonEncode(payload),
      'status': 'pending',
      'retry_count': 0,
      'last_error': null,
      'created_at': DateTime.now().toUtc().toIso8601String(),
    }, conflictAlgorithm: ConflictAlgorithm.ignore);
  }

  Future<List<OutboxMutation>> listOutbox({
    required String tenantId,
    required String userId,
  }) async {
    final db = await database;
    final rows = await db.query(
      'offline_outbox',
      where: 'tenant_id = ? AND user_id = ?',
      whereArgs: [tenantId, userId],
      orderBy: 'created_at ASC',
    );
    return rows.map(OutboxMutation.fromRow).toList();
  }

  Future<void> deleteOutboxItem(String id) async {
    final db = await database;
    await db.delete('offline_outbox', where: 'id = ?', whereArgs: [id]);
  }

  Future<void> markOutboxFailed(String id, String error) async {
    final db = await database;
    await db.rawUpdate(
      'UPDATE offline_outbox SET status = ?, retry_count = retry_count + 1, last_error = ? WHERE id = ?',
      ['failed', error, id],
    );
  }

  Future<void> purgeUserData({String? userId}) async {
    final db = await database;
    if (userId == null) {
      await db.delete('cached_kv');
      await db.delete('offline_outbox');
    } else {
      await db.delete('cached_kv', where: 'user_id = ?', whereArgs: [userId]);
      await db.delete(
        'offline_outbox',
        where: 'user_id = ?',
        whereArgs: [userId],
      );
    }
  }
}
