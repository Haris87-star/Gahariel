import 'dart:async';

import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../auth/auth_helpers.dart';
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

const _kPrefLocaleKey = 'gahariel_pref_locale';
const _kPrefThemeKey = 'gahariel_pref_theme_mode';
const _kPrefContrastKey = 'gahariel_pref_high_contrast';

/// Persistent theme mode preference supporting Dark, Light, and System Default.
class PersistedThemeModeNotifier extends StateNotifier<ThemeMode> {
  PersistedThemeModeNotifier(
    this._storage, {
    ThemeMode initial = ThemeMode.light,
  }) : super(initial) {
    unawaited(_hydrate());
  }

  final FlutterSecureStorage _storage;

  Future<void> _hydrate() async {
    try {
      final raw = await _storage.read(key: _kPrefThemeKey);
      final parsed = switch (raw) {
        'light' => ThemeMode.light,
        'system' => ThemeMode.system,
        'dark' => ThemeMode.dark,
        _ => null,
      };
      if (parsed != null && mounted) state = parsed;
    } catch (_) {
      // Keep default theme cleanly if secure storage is unavailable in tests.
    }
  }

  Future<void> setMode(ThemeMode mode) async {
    state = mode;
    try {
      final raw = switch (mode) {
        ThemeMode.light => 'light',
        ThemeMode.system => 'system',
        ThemeMode.dark => 'dark',
      };
      await _storage.write(key: _kPrefThemeKey, value: raw);
    } catch (_) {}
  }

  @override
  set state(ThemeMode value) {
    super.state = value;
  }
}

class PersistedLocaleNotifier extends StateNotifier<AppLocale> {
  PersistedLocaleNotifier(this._storage, {AppLocale initial = AppLocale.kn})
    : super(initial) {
    unawaited(_hydrate());
  }

  final FlutterSecureStorage _storage;

  Future<void> _hydrate() async {
    try {
      final raw = await _storage.read(key: _kPrefLocaleKey);
      if (raw == 'en' && mounted) super.state = AppLocale.en;
      if (raw == 'kn' && mounted) super.state = AppLocale.kn;
    } catch (_) {}
  }

  @override
  set state(AppLocale value) {
    super.state = value;
    unawaited(() async {
      try {
        await _storage.write(
          key: _kPrefLocaleKey,
          value: value == AppLocale.kn ? 'kn' : 'en',
        );
      } catch (_) {}
    }());
  }
}

class PersistedHighContrastNotifier extends StateNotifier<bool> {
  PersistedHighContrastNotifier(this._storage, {bool initial = false})
    : super(initial) {
    unawaited(_hydrate());
  }

  final FlutterSecureStorage _storage;

  Future<void> _hydrate() async {
    try {
      final raw = await _storage.read(key: _kPrefContrastKey);
      if (raw != null && mounted) super.state = raw == 'true';
    } catch (_) {}
  }

  @override
  set state(bool value) {
    super.state = value;
    unawaited(() async {
      try {
        await _storage.write(key: _kPrefContrastKey, value: value.toString());
      } catch (_) {}
    }());
  }
}

final localeProvider =
    StateNotifierProvider<PersistedLocaleNotifier, AppLocale>(
      (ref) => PersistedLocaleNotifier(ref.watch(secureStorageProvider)),
    );
final highContrastProvider =
    StateNotifierProvider<PersistedHighContrastNotifier, bool>(
      (ref) => PersistedHighContrastNotifier(ref.watch(secureStorageProvider)),
    );
final themeModeProvider =
    StateNotifierProvider<PersistedThemeModeNotifier, ThemeMode>(
      (ref) => PersistedThemeModeNotifier(ref.watch(secureStorageProvider)),
    );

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
    // Reconcile cached offline state automatically when connectivity returns.
    _connectivitySub = _ref.listen<AsyncValue<bool>>(isOnlineProvider, (
      prev,
      next,
    ) {
      final wasOffline = prev?.valueOrNull == false;
      final isNowOnline = next.valueOrNull == true;
      if (wasOffline && isNowOnline && state.isOfflineUnverified) {
        unawaited(refreshSession());
      }
    });
  }

  final Ref _ref;
  ProviderSubscription<AsyncValue<bool>>? _connectivitySub;

  @override
  void dispose() {
    _connectivitySub?.close();
    super.dispose();
  }

  ApiClient get _api => _ref.read(apiClientProvider);
  LocalDb get _db => _ref.read(localDbProvider);
  CredentialManagerService get _cred => _ref.read(credentialManagerProvider);

  void _requireVerifiedOnlineSession(String action) {
    if (state.isOfflineUnverified) {
      throw ApiException(
        statusCode: 0,
        code: 'NETWORK_UNREACHABLE',
        message: 'Reconnect to the internet to $action.',
        messageKn: 'ಈ ಕ್ರಿಯೆಗಾಗಿ ದಯವಿಟ್ಟು ಇಂಟರ್ನೆಟ್ ಸಂಪರ್ಕವನ್ನು ಮರುಸ್ಥಾಪಿಸಿ.',
      );
    }
  }

  Future<bool> _tryRestoreOfflineCache() async {
    final hasCookie = await _api.hasSessionCookie();
    if (!hasCookie) return false;
    final scope = await _api.getLastActiveScope();
    if (scope == null) return false;
    final cached = await _db.getCache(
      tenantId: scope.tenantId,
      userId: scope.userId,
      key: 'auth_me',
    );
    if (cached == null) return false;
    final userJson = cached['user'] as Map<String, dynamic>?;
    if (userJson == null) return false;

    final user = AuthUser.fromJson(userJson);
    // Strict tenant-scoped guard: cached user must match stored scope.
    if (user.id != scope.userId) return false;

    final activeJson = cached['activeMembership'] as Map<String, dynamic>?;
    final membershipsRaw =
        (cached['memberships'] as List<dynamic>?) ?? const [];
    final memberships = membershipsRaw
        .whereType<Map<String, dynamic>>()
        .map(TenantMembership.fromJson)
        .toList();
    final active = activeJson != null
        ? TenantMembership.fromJson(activeJson)
        : (memberships.isNotEmpty ? memberships.first : null);
    if (active == null || active.tenantId != scope.tenantId) return false;

    state = AuthSessionState(
      user: user,
      activeMembership: active,
      memberships: memberships,
      // Never reuse or trust a cached CSRF token while offline/unverified.
      csrfToken: null,
      authChannels: AuthChannels.fromJson(
        cached['authChannels'] as Map<String, dynamic>?,
      ),
      isLoading: false,
      isOfflineUnverified: true,
    );
    return true;
  }

  Future<void> refreshSession() async {
    try {
      final data = await _api.get('/api/v1/auth/me');
      final userJson = data['user'] as Map<String, dynamic>?;
      final authChannels = AuthChannels.fromJson(
        data['authChannels'] as Map<String, dynamic>?,
      );
      if (userJson == null) {
        final prevUserId = state.user?.id;
        await _api.clearAuthStorage();
        if (prevUserId != null) {
          await _db.purgeUserData(userId: prevUserId);
        }
        state = AuthSessionState(authChannels: authChannels, isLoading: false);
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
        authChannels: authChannels,
        isLoading: false,
        isOfflineUnverified: false,
      );

      if (active != null) {
        await _api.setLastActiveScope(
          userId: user.id,
          tenantId: active.tenantId,
        );
        await _db.putCache(
          tenantId: active.tenantId,
          userId: user.id,
          key: 'auth_me',
          value: data,
        );
      }
    } on ApiException catch (e) {
      if (e.statusCode == 401 || e.code == 'UNAUTHENTICATED') {
        final prevUserId = state.user?.id;
        await _api.clearAuthStorage();
        if (prevUserId != null) {
          await _db.purgeUserData(userId: prevUserId);
        }
        state = const AuthSessionState(
          isLoading: false,
          isOfflineUnverified: false,
        );
        return;
      }

      if (e.code == 'NETWORK_TIMEOUT' ||
          e.code == 'NETWORK_UNREACHABLE' ||
          e.code == 'NETWORK_ERROR') {
        final restored = await _tryRestoreOfflineCache();
        if (restored) return;
      }
      state = const AuthSessionState(isLoading: false);
    } catch (_) {
      state = const AuthSessionState(isLoading: false);
    }
  }

  Future<String> signInWithPassword({
    required String identifier,
    required String password,
    required String selectedRole,
  }) async {
    final res = await _api.post(
      '/api/v1/auth/password/login',
      body: {
        'identifier': identifier.trim(),
        'password': password,
        'selectedRole': selectedRole,
      },
    );
    await refreshSession();
    return (res['redirectTo'] as String?) ??
        routeForRoleCode(
          state.activeMembership?.roleCode,
          selectedLoginRole: selectedRole,
        );
  }

  Future<String> registerWithPassword({
    String? email,
    String? phone,
    required String password,
    required String displayName,
    String? businessName,
    String? businessCity,
    String? accessCode,
    String? inviteToken,
    String? tradeCode,
    String? tradeCustomLabel,
  }) async {
    final res = await _api.post(
      '/api/v1/auth/password/register',
      body: {
        if (email != null && email.trim().isNotEmpty) 'email': email.trim(),
        if (phone != null && phone.trim().isNotEmpty) 'phone': phone.trim(),
        'password': password,
        'displayName': displayName.trim(),
        if (businessName != null && businessName.trim().isNotEmpty)
          'businessName': businessName.trim(),
        if (businessCity != null && businessCity.trim().isNotEmpty)
          'businessCity': businessCity.trim(),
        if (accessCode != null && accessCode.trim().isNotEmpty)
          'testerAccessCode': accessCode.trim(),
        if (inviteToken != null && inviteToken.trim().isNotEmpty)
          'inviteToken': inviteToken.trim(),
        if (tradeCode != null && tradeCode.trim().isNotEmpty)
          'tradeCode': tradeCode.trim(),
        if (tradeCustomLabel != null && tradeCustomLabel.trim().isNotEmpty)
          'tradeCustomLabel': tradeCustomLabel.trim(),
      },
    );
    await refreshSession();
    return routeForRoleCode(
      (res['roleCode'] as String?) ?? state.activeMembership?.roleCode,
    );
  }

  Future<String> acceptInvitation({
    required String token,
    String? tradeCode,
    String? tradeCustomLabel,
  }) async {
    final res = await _api.post(
      '/api/v1/invitations/${Uri.encodeComponent(token)}/accept',
      body: {
        if (tradeCode != null && tradeCode.trim().isNotEmpty)
          'tradeCode': tradeCode.trim(),
        if (tradeCustomLabel != null && tradeCustomLabel.trim().isNotEmpty)
          'tradeCustomLabel': tradeCustomLabel.trim(),
      },
    );
    await refreshSession();
    return routeForRoleCode(
      (res['roleCode'] as String?) ?? state.activeMembership?.roleCode,
    );
  }

  Future<Map<String, dynamic>> requestPasswordReset({
    required String email,
  }) async {
    return _api.post(
      '/api/v1/auth/password/reset/request',
      body: {'email': email.trim()},
    );
  }

  Future<void> confirmPasswordReset({
    required String challengeId,
    required String code,
    required String newPassword,
  }) async {
    await _api.post(
      '/api/v1/auth/password/reset/confirm',
      body: {
        'challengeId': challengeId,
        'code': code.trim(),
        'newPassword': newPassword,
      },
    );
    await refreshSession();
  }

  Future<Map<String, dynamic>> requestOtp({
    required String channel,
    required String destination,
  }) async {
    final purpose = channel == 'email' ? 'login_email' : 'login_phone';
    return _api.post(
      '/api/v1/auth/otp/request',
      body: {
        'channel': channel,
        'destination': destination.trim(),
        'purpose': purpose,
      },
    );
  }

  Future<void> verifyOtp({
    required String channel,
    required String challengeId,
    required String code,
  }) async {
    final purpose = channel == 'email' ? 'login_email' : 'login_phone';
    await _api.post(
      '/api/v1/auth/otp/verify',
      body: {
        'challengeId': challengeId,
        'purpose': purpose,
        'code': code.trim(),
      },
    );
    await refreshSession();
  }

  Future<String> signInWithPasskey({
    String? email,
    String? selectedRole,
  }) async {
    final opt = await _api.post(
      '/api/v1/auth/login/options',
      body: {
        if (email != null && email.trim().isNotEmpty) 'email': email.trim(),
      },
    );
    final challengeId = opt['challengeId'] as String;
    final options = opt['options'] as Map<String, dynamic>;
    final assertion = await _cred.getPasskey(options);
    final res = await _api.post(
      '/api/v1/auth/login/verify',
      body: {
        'challengeId': challengeId,
        'credential': assertion,
        if (selectedRole != null && selectedRole.trim().isNotEmpty)
          'selectedRole': selectedRole.trim(),
      },
    );
    await refreshSession();
    return (res['redirectTo'] as String?) ??
        routeForRoleCode(
          state.activeMembership?.roleCode,
          selectedLoginRole: selectedRole,
        );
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
    _requireVerifiedOnlineSession('manage passkeys');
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
    _requireVerifiedOnlineSession('switch workspaces');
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
