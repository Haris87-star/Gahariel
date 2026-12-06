import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

class AppEnvironment {
  static const String stagingOrigin =
      'https://nirmaan-nexus-staging.gahariel-api.workers.dev';
  static const String brandedOrigin =
      'https://gahariel.gahariel-api.workers.dev';

  static const String defaultBaseUrl = String.fromEnvironment(
    'GAHARIEL_API_ORIGIN',
    defaultValue: brandedOrigin,
  );
}

class ApiException implements Exception {
  ApiException({
    required this.statusCode,
    required this.code,
    required this.message,
    this.messageKn,
  });

  final int statusCode;
  final String code;
  final String message;
  final String? messageKn;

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

  static const _sessionCookieKey = 'gahariel_nn_session';
  static const _sessionCookieNameKey = 'gahariel_nn_session_name';
  static const _csrfCookieKey = 'gahariel_nn_csrf';
  static const _csrfHeaderKey = 'gahariel_csrf_token';

  String get _defaultSessionCookieName =>
      baseUrl.startsWith('https://') ? '__Host-nn_session' : 'nn_session';

  Future<void> setCsrfToken(String token) async {
    await _storage.write(key: _csrfHeaderKey, value: token);
  }

  Future<void> clearAuthStorage() async {
    await _storage.delete(key: _sessionCookieKey);
    await _storage.delete(key: _sessionCookieNameKey);
    await _storage.delete(key: _csrfCookieKey);
    await _storage.delete(key: _csrfHeaderKey);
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
        if (val.isEmpty) {
          await _storage.delete(key: _sessionCookieKey);
          await _storage.delete(key: _sessionCookieNameKey);
        } else {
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

  Future<Map<String, dynamic>> request(
    String method,
    String path, {
    Map<String, dynamic>? body,
    Map<String, String>? extraHeaders,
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
      throw ApiException(
        statusCode: e.response?.statusCode ?? 0,
        code: 'NETWORK_ERROR',
        message: e.message ?? 'Network request failed.',
      );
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
        }
        return data;
      }
      return map;
    }

    final errObj = map['error'] as Map<String, dynamic>?;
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
      code: errObj?['code'] as String? ?? 'HTTP_$status',
      message: msg,
      messageKn: details?['messageKn'] as String?,
    );
  }

  Future<Map<String, dynamic>> get(String path) => request('GET', path);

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
      throw ApiException(
        statusCode: e.response?.statusCode ?? 0,
        code: 'NETWORK_ERROR',
        message: e.message ?? 'Network request failed.',
      );
    }

    await _captureSetCookie(response.headers);
    final status = response.statusCode ?? 500;
    final bytes = response.data ?? const <int>[];
    if (status >= 200 && status < 300) {
      return bytes;
    }

    String msg = 'Request failed ($status)';
    String code = 'HTTP_$status';
    try {
      final decoded = jsonDecode(utf8.decode(bytes));
      if (decoded is Map<String, dynamic>) {
        final errObj = decoded['error'] as Map<String, dynamic>?;
        code = errObj?['code'] as String? ?? code;
        msg = errObj?['message'] as String? ?? msg;
      }
    } catch (_) {}
    throw ApiException(statusCode: status, code: code, message: msg);
  }

  Future<Map<String, dynamic>> patch(
    String path, {
    Map<String, dynamic>? body,
  }) => request('PATCH', path, body: body);

  Future<Map<String, dynamic>> delete(String path) => request('DELETE', path);
}
