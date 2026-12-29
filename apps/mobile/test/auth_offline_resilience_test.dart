import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:gahariel_mobile/core/network/api_client.dart';
import 'package:gahariel_mobile/core/providers/app_providers.dart';
import 'package:gahariel_mobile/core/storage/local_db.dart';

class _FakeApiClient extends ApiClient {
  _FakeApiClient() : super(secureStorage: const FlutterSecureStorage());

  bool sessionCookie = false;
  ({String userId, String tenantId})? lastScope;
  bool clearCalled = false;
  Future<Map<String, dynamic>> Function(String path)? onGet;

  @override
  Future<bool> hasSessionCookie() async => sessionCookie;

  @override
  Future<({String userId, String tenantId})?> getLastActiveScope() async =>
      lastScope;

  @override
  Future<void> setLastActiveScope({
    required String userId,
    required String tenantId,
  }) async {
    lastScope = (userId: userId, tenantId: tenantId);
  }

  @override
  Future<void> clearAuthStorage() async {
    clearCalled = true;
    sessionCookie = false;
    lastScope = null;
  }

  @override
  Future<Map<String, dynamic>> get(String path) {
    final handler = onGet;
    if (handler == null) {
      throw ApiException(
        statusCode: 0,
        code: 'NETWORK_UNREACHABLE',
        message: 'offline',
      );
    }
    return handler(path);
  }
}

class _FakeLocalDb extends LocalDb {
  final Map<String, Map<String, dynamic>> _store = {};
  final List<String> purgedUsers = [];

  @override
  Future<void> putCache({
    required String tenantId,
    required String userId,
    required String key,
    required Map<String, dynamic> value,
  }) async {
    _store['$userId::$tenantId::$key'] = value;
  }

  @override
  Future<Map<String, dynamic>?> getCache({
    required String tenantId,
    required String userId,
    required String key,
  }) async {
    return _store['$userId::$tenantId::$key'];
  }

  @override
  Future<void> purgeUserData({String? userId}) async {
    if (userId != null) {
      purgedUsers.add(userId);
      _store.removeWhere((k, _) => k.startsWith('$userId::'));
    } else {
      _store.clear();
    }
  }
}

Map<String, dynamic> _sampleAuthMe({
  String userId = 'usr_test_01',
  String tenantId = 'ten_test_01',
  String csrfToken = 'csrf_live_token_123456',
}) {
  return {
    'authenticated': true,
    'csrfToken': csrfToken,
    'user': {
      'id': userId,
      'email': 'contractor@example.com',
      'displayName': 'QA Contractor',
      'preferredLocale': 'en',
      'isPlatformAdmin': false,
    },
    'activeMembership': {
      'tenantId': tenantId,
      'tenantName': 'Kaveri Builders',
      'roleCode': 'contractor_owner',
    },
    'memberships': [
      {
        'tenantId': tenantId,
        'tenantName': 'Kaveri Builders',
        'roleCode': 'contractor_owner',
      },
    ],
    'authChannels': {
      'passkey': true,
      'emailOtp': true,
      'smsOtp': false,
      'whatsappOtp': false,
    },
  };
}

void main() {
  test('AUTH-03: offline cold start with valid cached session enters read-only offline mode', () async {
    final fakeApi = _FakeApiClient()
      ..sessionCookie = true
      ..lastScope = (userId: 'usr_test_01', tenantId: 'ten_test_01');
    final fakeDb = _FakeLocalDb();
    await fakeDb.putCache(
      tenantId: 'ten_test_01',
      userId: 'usr_test_01',
      key: 'auth_me',
      value: _sampleAuthMe(),
    );

    final container = ProviderContainer(
      overrides: [
        apiClientProvider.overrideWithValue(fakeApi),
        localDbProvider.overrideWithValue(fakeDb),
      ],
    );
    addTearDown(container.dispose);

    await container.read(authControllerProvider.notifier).refreshSession();
    final state = container.read(authControllerProvider);

    expect(state.isAuthenticated, isTrue);
    expect(state.isOfflineUnverified, isTrue);
    expect(state.csrfToken, isNull);
    expect(state.activeMembership?.tenantId, 'ten_test_01');
  });

  test('AUTH-03: offline cold start without cached session stays signed out', () async {
    final fakeApi = _FakeApiClient()..sessionCookie = false;
    final fakeDb = _FakeLocalDb();

    final container = ProviderContainer(
      overrides: [
        apiClientProvider.overrideWithValue(fakeApi),
        localDbProvider.overrideWithValue(fakeDb),
      ],
    );
    addTearDown(container.dispose);

    await container.read(authControllerProvider.notifier).refreshSession();
    final state = container.read(authControllerProvider);

    expect(state.isAuthenticated, isFalse);
    expect(state.isOfflineUnverified, isFalse);
  });

  test('AUTH-03: confirmed 401 clears cached authentication and storage', () async {
    final fakeApi = _FakeApiClient()
      ..sessionCookie = true
      ..lastScope = (userId: 'usr_test_01', tenantId: 'ten_test_01')
      ..onGet = (_) async => _sampleAuthMe();
    final fakeDb = _FakeLocalDb();

    final container = ProviderContainer(
      overrides: [
        apiClientProvider.overrideWithValue(fakeApi),
        localDbProvider.overrideWithValue(fakeDb),
      ],
    );
    addTearDown(container.dispose);

    await container.read(authControllerProvider.notifier).refreshSession();
    expect(container.read(authControllerProvider).isAuthenticated, isTrue);

    fakeApi.onGet = (_) async => throw ApiException(
      statusCode: 401,
      code: 'UNAUTHENTICATED',
      message: 'Session expired.',
    );
    await container.read(authControllerProvider.notifier).refreshSession();
    final state = container.read(authControllerProvider);

    expect(state.isAuthenticated, isFalse);
    expect(state.isOfflineUnverified, isFalse);
    expect(fakeApi.clearCalled, isTrue);
    expect(fakeDb.purgedUsers, contains('usr_test_01'));
  });

  test('AUTH-03: reconnect reconciles live state and offline mode blocks privileged mutations', () async {
    final fakeApi = _FakeApiClient()
      ..sessionCookie = true
      ..lastScope = (userId: 'usr_test_01', tenantId: 'ten_test_01');
    final fakeDb = _FakeLocalDb();
    await fakeDb.putCache(
      tenantId: 'ten_test_01',
      userId: 'usr_test_01',
      key: 'auth_me',
      value: _sampleAuthMe(),
    );

    final container = ProviderContainer(
      overrides: [
        apiClientProvider.overrideWithValue(fakeApi),
        localDbProvider.overrideWithValue(fakeDb),
      ],
    );
    addTearDown(container.dispose);

    final ctrl = container.read(authControllerProvider.notifier);
    await ctrl.refreshSession();
    expect(container.read(authControllerProvider).isOfflineUnverified, isTrue);

    // Offline mode blocks privileged mutations
    await expectLater(
      ctrl.switchWorkspace('ten_other'),
      throwsA(isA<ApiException>()),
    );
    await expectLater(
      ctrl.enrollPasskeyAfterRecovery(),
      throwsA(isA<ApiException>()),
    );

    // Reconnect reconciles live server state
    fakeApi.onGet = (_) async => _sampleAuthMe(csrfToken: 'csrf_reconciled');
    await ctrl.refreshSession();
    final reconciled = container.read(authControllerProvider);
    expect(reconciled.isAuthenticated, isTrue);
    expect(reconciled.isOfflineUnverified, isFalse);
    expect(reconciled.csrfToken, 'csrf_reconciled');
  });
}
