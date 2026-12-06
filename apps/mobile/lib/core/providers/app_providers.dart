import 'dart:async';

import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../auth/credential_manager_service.dart';
import '../i18n/app_strings.dart';
import '../models/auth_models.dart';
import '../network/api_client.dart';
import '../storage/local_db.dart';
import '../sync/sync_service.dart';

final secureStorageProvider = Provider<FlutterSecureStorage>(
  (_) => const FlutterSecureStorage(),
);

final apiClientProvider = Provider<ApiClient>((ref) {
  return ApiClient(secureStorage: ref.watch(secureStorageProvider));
});

final localDbProvider = Provider<LocalDb>((_) => LocalDb());

final credentialManagerProvider = Provider<CredentialManagerService>(
  (_) => CredentialManagerService(),
);

final syncServiceProvider = Provider<SyncService>((ref) {
  return SyncService(
    api: ref.watch(apiClientProvider),
    localDb: ref.watch(localDbProvider),
  );
});

final localeProvider = StateProvider<AppLocale>((_) => AppLocale.kn);
final highContrastProvider = StateProvider<bool>((_) => false);
final themeModeProvider = StateProvider<ThemeMode>((_) => ThemeMode.dark);

final isOnlineProvider = StreamProvider<bool>((ref) async* {
  final conn = Connectivity();
  final initial = await conn.checkConnectivity();
  yield !initial.contains(ConnectivityResult.none);
  await for (final results in conn.onConnectivityChanged) {
    yield !results.contains(ConnectivityResult.none);
  }
});

class AuthController extends StateNotifier<AuthSessionState> {
  AuthController(this._ref) : super(const AuthSessionState(isLoading: true)) {
    unawaited(refreshSession());
  }

  final Ref _ref;

  ApiClient get _api => _ref.read(apiClientProvider);
  LocalDb get _db => _ref.read(localDbProvider);
  CredentialManagerService get _cred => _ref.read(credentialManagerProvider);

  Future<void> refreshSession() async {
    try {
      final data = await _api.get('/api/v1/auth/me');
      final userJson = data['user'] as Map<String, dynamic>?;
      if (userJson == null) {
        state = const AuthSessionState(isLoading: false);
        return;
      }
      final user = AuthUser.fromJson(userJson);
      final activeJson = data['activeMembership'] as Map<String, dynamic>?;
      final membershipsRaw =
          (data['memberships'] as List<dynamic>?) ?? const [];
      final memberships = membershipsRaw
          .whereType<Map<String, dynamic>>()
          .map(TenantMembership.fromJson)
          .toList();
      final active = activeJson != null
          ? TenantMembership.fromJson(activeJson)
          : (memberships.isNotEmpty ? memberships.first : null);

      state = AuthSessionState(
        user: user,
        activeMembership: active,
        memberships: memberships,
        csrfToken: data['csrfToken'] as String?,
        isLoading: false,
      );

      if (active != null) {
        await _db.putCache(
          tenantId: active.tenantId,
          userId: user.id,
          key: 'auth_me',
          value: data,
        );
      }
    } catch (_) {
      state = const AuthSessionState(isLoading: false);
    }
  }

  Future<void> signInWithPasskey({String? email}) async {
    final opt = await _api.post(
      '/api/v1/auth/login/options',
      body: {
        if (email != null && email.trim().isNotEmpty) 'email': email.trim(),
      },
    );
    final challengeId = opt['challengeId'] as String;
    final options = opt['options'] as Map<String, dynamic>;
    final assertion = await _cred.getPasskey(options);
    await _api.post(
      '/api/v1/auth/login/verify',
      body: {'challengeId': challengeId, 'credential': assertion},
    );
    await refreshSession();
  }

  Future<List<String>> registerWithPasskey({
    required String email,
    required String displayName,
    String? businessName,
    String? businessCity,
    String? accessCode,
  }) async {
    final opt = await _api.post(
      '/api/v1/auth/register/options',
      body: {
        'email': email.trim(),
        'displayName': displayName.trim(),
        if (businessName != null && businessName.trim().isNotEmpty)
          'businessName': businessName.trim(),
        if (businessCity != null && businessCity.trim().isNotEmpty)
          'businessCity': businessCity.trim(),
        if (accessCode != null && accessCode.trim().isNotEmpty)
          'testerAccessCode': accessCode.trim(),
      },
    );
    final challengeId = opt['challengeId'] as String;
    final options = opt['options'] as Map<String, dynamic>;
    final attestation = await _cred.createPasskey(options);
    final ver = await _api.post(
      '/api/v1/auth/register/verify',
      body: {
        'challengeId': challengeId,
        'credential': attestation,
        if (businessName != null && businessName.trim().isNotEmpty)
          'businessName': businessName.trim(),
        if (businessCity != null && businessCity.trim().isNotEmpty)
          'businessCity': businessCity.trim(),
      },
    );
    await refreshSession();
    final codes = (ver['recoveryCodes'] as List<dynamic>?) ?? const [];
    return codes.map((e) => e.toString()).toList();
  }

  Future<void> redeemRecoveryCode({
    required String email,
    required String recoveryCode,
  }) async {
    await _api.post(
      '/api/v1/auth/recovery/redeem',
      body: {'email': email.trim(), 'recoveryCode': recoveryCode.trim()},
    );
    await refreshSession();
    if (!state.isAuthenticated) {
      throw ApiException(
        statusCode: 401,
        code: 'UNAUTHENTICATED',
        message: 'Recovery verified, but session could not be established.',
      );
    }
  }

  Future<void> enrollPasskeyAfterRecovery({
    String friendlyName = 'Android Device Passkey',
  }) async {
    final opt = await _api.post('/api/v1/auth/passkeys/add/options', body: {});
    final challengeId = opt['challengeId'] as String;
    final options = opt['options'] as Map<String, dynamic>;
    final attestation = await _cred.createPasskey(options);
    await _api.post(
      '/api/v1/auth/passkeys/add/verify',
      body: {
        'challengeId': challengeId,
        'credential': attestation,
        'friendlyName': friendlyName,
      },
    );
    await refreshSession();
  }

  Future<void> switchWorkspace(String tenantId) async {
    await _api.post('/api/v1/workspaces/switch', body: {'tenantId': tenantId});
    await refreshSession();
  }

  Future<int> pendingOutboxCount() async {
    final user = state.user;
    final active = state.activeMembership;
    if (user == null || active == null) return 0;
    final items = await _db.listOutbox(
      tenantId: active.tenantId,
      userId: user.id,
    );
    return items.length;
  }

  Future<void> logout() async {
    final userId = state.user?.id;
    try {
      await _api.post('/api/v1/auth/logout', body: {});
    } catch (_) {
      // Clear local credentials & tenant data even if offline
    }
    await _api.clearAuthStorage();
    await _db.purgeUserData(userId: userId);
    state = const AuthSessionState(isLoading: false);
  }
}

final authControllerProvider =
    StateNotifierProvider<AuthController, AuthSessionState>(
      (ref) => AuthController(ref),
    );
