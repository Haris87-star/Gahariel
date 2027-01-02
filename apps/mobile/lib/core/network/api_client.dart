import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

class AppEnvironment {
  static const String stagingOrigin =
      'https://gahariel-staging.gahariel-api.workers.dev';
  static const String productionOrigin =
      'https://gahariel.gahariel-api.workers.dev';
  static const String brandedOrigin = productionOrigin;

  static const String _apiBaseUrlDefine = String.fromEnvironment(
    'API_BASE_URL',
  );
  static const String _legacyOriginDefine = String.fromEnvironment(
    'GAHARIEL_API_ORIGIN',
  );

  static const String defaultBaseUrl = _apiBaseUrlDefine != ''
      ? _apiBaseUrlDefine
      : (_legacyOriginDefine != '' ? _legacyOriginDefine : productionOrigin);
}

class ApiException implements Exception {
  ApiException({
    required this.statusCode,
    required this.code,
    required this.message,
    this.messageKn,
    this.details,
  });

  final int statusCode;
  final String code;
  final String message;
  final String? messageKn;
  final Map<String, dynamic>? details;

  @override
  String toString() => 'ApiException($statusCode, $code): $message';
}

class ApiClient {
  ApiClient({required FlutterSecureStorage secureStorage, String? baseUrl})
    : _storage = secureStorage,
      baseUrl = baseUrl ?? AppEnvironment.defaultBaseUrl {
    _dio = Dio(
      BaseOptions(
        baseUrl: this.baseUrl,
        connectTimeout: const Duration(seconds: 15),
        receiveTimeout: const Duration(seconds: 25),
        headers: {'Origin': this.baseUrl, 'Accept': 'application/json'},
        validateStatus: (status) => status != null && status < 600,
      ),
    );
  }

  final FlutterSecureStorage _storage;
  final String baseUrl;
  late final Dio _dio;
  Future<String?>? _csrfRefreshInFlight;

  static const _sessionCookieKey = 'gahariel_nn_session';
  static const _sessionCookieNameKey = 'gahariel_nn_session_name';
  static const _csrfCookieKey = 'gahariel_nn_csrf';
  static const _csrfHeaderKey = 'gahariel_csrf_token';
  static const _lastUserIdKey = 'gahariel_last_user_id';
  static const _lastTenantIdKey = 'gahariel_last_tenant_id';

  String get _defaultSessionCookieName =>
      baseUrl.startsWith('https://') ? '__Host-nn_session' : 'nn_session';

  Future<bool> hasSessionCookie() async {
    final session = await _storage.read(key: _sessionCookieKey);
    return session != null && session.isNotEmpty;
  }

  Future<void> setLastActiveScope({
    required String userId,
    required String tenantId,
  }) async {
    await _storage.write(key: _lastUserIdKey, value: userId);
    await _storage.write(key: _lastTenantIdKey, value: tenantId);
  }

  Future<({String userId, String tenantId})?> getLastActiveScope() async {
    final userId = await _storage.read(key: _lastUserIdKey);
    final tenantId = await _storage.read(key: _lastTenantIdKey);
    if (userId == null ||
        userId.isEmpty ||
        tenantId == null ||
        tenantId.isEmpty) {
      return null;
    }
    return (userId: userId, tenantId: tenantId);
  }

  Future<void> setCsrfToken(String token) async {
    await _storage.write(key: _csrfHeaderKey, value: token);
  }

  Future<void> clearAuthStorage() async {
    await _storage.delete(key: _sessionCookieKey);
    await _storage.delete(key: _sessionCookieNameKey);
    await _storage.delete(key: _csrfCookieKey);
    await _storage.delete(key: _csrfHeaderKey);
    await _storage.delete(key: _lastUserIdKey);
    await _storage.delete(key: _lastTenantIdKey);
  }

  Future<String?> _buildCookieHeader() async {
    final session = await _storage.read(key: _sessionCookieKey);
    final sessionName =
        await _storage.read(key: _sessionCookieNameKey) ??
        _defaultSessionCookieName;
    final csrf = await _storage.read(key: _csrfCookieKey);
    final parts = <String>[];
    if (session != null && session.isNotEmpty) {
      parts.add('$sessionName=$session');
    }
    if (csrf != null && csrf.isNotEmpty) parts.add('nn_csrf=$csrf');
    return parts.isEmpty ? null : parts.join('; ');
  }

  Future<void> _captureSetCookie(Headers headers) async {
    final rawList = headers.map['set-cookie'];
    if (rawList == null) return;
    for (final raw in rawList) {
      final sessionMatch = RegExp(r'(?:^|,\s*)((?:__Host-)?nn_session)=([^;]*)')
          .firstMatch(raw);
      if (sessionMatch != null) {
        final name = sessionMatch.group(1) ?? _defaultSessionCookieName;
        final val = sessionMatch.group(2) ?? '';
        final prevVal = await _storage.read(key: _sessionCookieKey);
        if (val.isEmpty) {
          await _storage.delete(key: _sessionCookieKey);
          await _storage.delete(key: _sessionCookieNameKey);
          await _storage.delete(key: _csrfHeaderKey);
        } else {
          if (prevVal != val) {
            // Invalidate any CSRF token belonging to a previous session so
            // stale tokens can never be replayed after session rotation/login.
            await _storage.delete(key: _csrfHeaderKey);
          }
          await _storage.write(key: _sessionCookieNameKey, value: name);
          await _storage.write(key: _sessionCookieKey, value: val);
        }
      }
      final csrfMatch = RegExp(r'(?:^|,\s*)nn_csrf=([^;]*)').firstMatch(raw);
      if (csrfMatch != null) {
        final val = csrfMatch.group(1) ?? '';
        if (val.isEmpty) {
          await _storage.delete(key: _csrfCookieKey);
        } else {
          await _storage.write(key: _csrfCookieKey, value: val);
        }
      }
    }
  }

  ApiException _mapDioException(DioException e) {
    final code = switch (e.type) {
      DioExceptionType.connectionTimeout ||
      DioExceptionType.sendTimeout ||
      DioExceptionType.receiveTimeout => 'NETWORK_TIMEOUT',
      DioExceptionType.badCertificate => 'NETWORK_TLS_ERROR',
      DioExceptionType.cancel => 'NETWORK_CANCELLED',
      DioExceptionType.connectionError => 'NETWORK_UNREACHABLE',
      _ => 'NETWORK_ERROR',
    };
    return ApiException(
      statusCode: e.response?.statusCode ?? 0,
      code: code,
      message: e.message ?? 'Network request failed.',
    );
  }

  Future<String?> _refreshCsrfToken() {
    final existing = _csrfRefreshInFlight;
    if (existing != null) return existing;

    final future = () async {
      try {
        final data = await request(
          'GET',
          '/api/v1/auth/me',
          allowCsrfRetry: false,
        );
        final token = data['csrfToken'] as String?;
        if (token != null && token.isNotEmpty) {
          await setCsrfToken(token);
          return token;
        }
        await _storage.delete(key: _csrfHeaderKey);
        return null;
      } catch (_) {
        return null;
      } finally {
        _csrfRefreshInFlight = null;
      }
    }();
    _csrfRefreshInFlight = future;
    return future;
  }

  Future<Map<String, dynamic>> request(
    String method,
    String path, {
    Map<String, dynamic>? body,
    Map<String, String>? extraHeaders,
    bool allowCsrfRetry = true,
  }) async {
    final cookieHeader = await _buildCookieHeader();
    final csrfToken = await _storage.read(key: _csrfHeaderKey);
    final headers = <String, dynamic>{
      'Origin': baseUrl,
      'Cookie': ?cookieHeader,
      if (method != 'GET' && csrfToken != null && csrfToken.isNotEmpty)
        'X-CSRF-Token': csrfToken,
      if (body != null) 'Content-Type': 'application/json',
      ...?extraHeaders,
    };

    final Response<dynamic> response;
    try {
      response = await _dio.request<dynamic>(
        path,
        data: body != null ? jsonEncode(body) : null,
        options: Options(method: method, headers: headers),
      );
    } on DioException catch (e) {
      throw _mapDioException(e);
    }

    await _captureSetCookie(response.headers);

    final status = response.statusCode ?? 500;
    final rawData = response.data;
    final map = rawData is Map<String, dynamic>
        ? rawData
        : rawData is String && rawData.isNotEmpty
        ? (jsonDecode(rawData) as Map<String, dynamic>)
        : <String, dynamic>{};

    if (status >= 200 && status < 300) {
      final data = map['data'];
      if (data is Map<String, dynamic>) {
        final maybeCsrf = data['csrfToken'] as String?;
        if (maybeCsrf != null && maybeCsrf.isNotEmpty) {
          await setCsrfToken(maybeCsrf);
        } else if (path == '/api/v1/auth/me' && data['user'] == null) {
          await _storage.delete(key: _csrfHeaderKey);
        }
        return data;
      }
      return map;
    }

    final errObj = map['error'] as Map<String, dynamic>?;
    final errCode = errObj?['code'] as String? ?? 'HTTP_$status';

    // Single-flight CSRF recovery: if a protected mutation fails due to a
    // missing/stale token while holding a session cookie, refresh /auth/me
    // once and retry with the active session's token. Never retries origin
    // mismatch (CSRF_ORIGIN_MISMATCH) or unauthenticated requests.
    if (allowCsrfRetry &&
        method != 'GET' &&
        status == 403 &&
        (errCode == 'CSRF_TOKEN_INVALID' || errCode == 'CSRF_TOKEN_MISSING') &&
        path != '/api/v1/auth/me') {
      final sessionCookie = await _storage.read(key: _sessionCookieKey);
      if (sessionCookie != null && sessionCookie.isNotEmpty) {
        final refreshed = await _refreshCsrfToken();
        if (refreshed != null && refreshed.isNotEmpty) {
          return request(
            method,
            path,
            body: body,
            extraHeaders: extraHeaders,
            allowCsrfRetry: false,
          );
        }
      }
    }

    final details = errObj?['details'] as Map<String, dynamic>?;
    var msg = errObj?['message'] as String? ?? 'Request failed ($status)';
    final issues = details?['issues'];
    if (issues is List && issues.isNotEmpty) {
      final first = issues.first;
      if (first is Map<String, dynamic>) {
        final pathStr = (first['path'] is List)
            ? (first['path'] as List).join('.')
            : '';
        final issueMsg = first['message'] as String? ?? '';
        if (issueMsg.isNotEmpty) {
          msg = pathStr.isNotEmpty
              ? '$msg ($pathStr: $issueMsg)'
              : '$msg ($issueMsg)';
        }
      }
    }
    throw ApiException(
      statusCode: status,
      code: errCode,
      message: msg,
      messageKn:
          (errObj?['message_kn'] as String?) ??
          (details?['messageKn'] as String?),
      details: details,
    );
  }

  Future<Map<String, dynamic>> get(String path) => request('GET', path);

  Future<List<int>> getBytes(String path) async {
    final cookieHeader = await _buildCookieHeader();
    final headers = <String, dynamic>{
      'Origin': baseUrl,
      'Cookie': ?cookieHeader,
    };

    final Response<List<int>> response;
    try {
      response = await _dio.get<List<int>>(
        path,
        options: Options(headers: headers, responseType: ResponseType.bytes),
      );
    } on DioException catch (e) {
      throw _mapDioException(e);
    }

    await _captureSetCookie(response.headers);
    final status = response.statusCode ?? 500;
    final bytes = response.data ?? const <int>[];
    if (status >= 200 && status < 300) {
      return bytes;
    }

    throw ApiException(
      statusCode: status,
      code: 'HTTP_$status',
      message: 'Failed to load binary media ($status)',
      messageKn: 'ಮಾಧ್ಯಮ ಫೈಲ್ ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ ($status)',
    );
  }

  Future<Map<String, dynamic>> post(
    String path, {
    Map<String, dynamic>? body,
    Map<String, String>? extraHeaders,
  }) => request('POST', path, body: body, extraHeaders: extraHeaders);

  Future<List<int>> postBytes(String path, {Map<String, dynamic>? body}) async {
    final cookieHeader = await _buildCookieHeader();
    final csrfToken = await _storage.read(key: _csrfHeaderKey);
    final headers = <String, dynamic>{
      'Origin': baseUrl,
      'Cookie': ?cookieHeader,
      if (csrfToken != null && csrfToken.isNotEmpty) 'X-CSRF-Token': csrfToken,
      if (body != null) 'Content-Type': 'application/json',
    };

    final Response<List<int>> response;
    try {
      response = await _dio.post<List<int>>(
        path,
        data: body != null ? jsonEncode(body) : null,
        options: Options(headers: headers, responseType: ResponseType.bytes),
      );
    } on DioException catch (e) {
      throw _mapDioException(e);
    }

    await _captureSetCookie(response.headers);
    final status = response.statusCode ?? 500;
    final bytes = response.data ?? const <int>[];
    if (status >= 200 && status < 300) {
      return bytes;
    }

    String msg = 'Request failed ($status)';
    String code = 'HTTP_$status';
    String? msgKn;
    try {
      final decoded = jsonDecode(utf8.decode(bytes));
      if (decoded is Map<String, dynamic>) {
        final errObj = decoded['error'] as Map<String, dynamic>?;
        code = errObj?['code'] as String? ?? code;
        msg = errObj?['message'] as String? ?? msg;
        msgKn = errObj?['message_kn'] as String?;
      }
    } catch (_) {}
    throw ApiException(
      statusCode: status,
      code: code,
      message: msg,
      messageKn: msgKn,
    );
  }

  Future<Map<String, dynamic>> patch(
    String path, {
    Map<String, dynamic>? body,
  }) => request('PATCH', path, body: body);

  Future<Map<String, dynamic>> delete(String path) => request('DELETE', path);
}
