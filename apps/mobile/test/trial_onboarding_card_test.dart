import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:gahariel_mobile/core/i18n/app_strings.dart';
import 'package:gahariel_mobile/core/models/auth_models.dart';
import 'package:gahariel_mobile/core/network/api_client.dart';
import 'package:gahariel_mobile/core/providers/app_providers.dart';
import 'package:gahariel_mobile/core/theme/gahariel_theme.dart';
import 'package:gahariel_mobile/core/ui/trial_onboarding_card.dart';

class _FakeApiClient extends ApiClient {
  _FakeApiClient({required this.onGet, required this.onPost})
    : super(secureStorage: const FlutterSecureStorage());

  final Future<Map<String, dynamic>> Function(String path) onGet;
  final Future<Map<String, dynamic>> Function(String path, Object? body) onPost;

  @override
  Future<Map<String, dynamic>> get(
    String path, {
    Map<String, dynamic>? query,
  }) => onGet(path);

  @override
  Future<Map<String, dynamic>> post(
    String path, {
    Object? body,
    String? idempotencyKey,
    Map<String, String>? extraHeaders,
  }) => onPost(path, body);
}

class _FixedAuthController extends AuthController {
  _FixedAuthController(super.ref, AuthSessionState initial) {
    state = initial;
  }

  @override
  Future<void> refreshSession() async {}
}

Widget _wrap({
  required ApiClient api,
  required String roleCode,
  required AppLocale locale,
  VoidCallback? onActivated,
}) {
  final session = AuthSessionState(
    user: const AuthUser(
      id: 'usr_test_1',
      displayName: 'Test Owner',
      isPlatformAdmin: false,
    ),
    activeMembership: TenantMembership(
      tenantId: 'ten_test_1',
      tenantName: 'Test Builders',
      roleCode: roleCode,
    ),
    csrfToken: 'csrf_test_1',
    isLoading: false,
  );

  return ProviderScope(
    overrides: [
      apiClientProvider.overrideWithValue(api),
      isOnlineProvider.overrideWith((ref) => Stream.value(true)),
      localeProvider.overrideWith(
        (ref) => PersistedLocaleNotifier(
          ref.watch(secureStorageProvider),
          initial: locale,
        ),
      ),
      authControllerProvider.overrideWith(
        (ref) => _FixedAuthController(ref, session),
      ),
    ],
    child: MaterialApp(
      theme: buildImperialNoirTheme(),
      home: Scaffold(
        body: SingleChildScrollView(
          padding: const EdgeInsets.all(16),
          child: TrialOnboardingCard(onActivated: onActivated),
        ),
      ),
    ),
  );
}

void main() {
  testWidgets(
    'Eligible contractor owner sees verified trial terms and activates with confirmedByUser: true',
    (tester) async {
      var activated = false;
      var getCount = 0;
      Map<String, dynamic>? capturedBody;

      final api = _FakeApiClient(
        onGet: (_) async {
          getCount += 1;
          return {
            'effective_state': activated ? 'trial' : 'unentitled',
            'can_write_mutations': activated,
            'trial_already_used': activated,
          };
        },
        onPost: (path, body) async {
          expect(path, '/api/v1/billing/trial/activate');
          capturedBody = body as Map<String, dynamic>?;
          activated = true;
          return {'entitlement_state': 'trial'};
        },
      );

      var callbackFired = false;
      await tester.pumpWidget(
        _wrap(
          api: api,
          roleCode: 'contractor_owner',
          locale: AppLocale.en,
          onActivated: () => callbackFired = true,
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Start your 30-day card-free trial'), findsOneWidget);
      expect(
        find.textContaining('5 active construction sites'),
        findsOneWidget,
      );
      expect(find.text('Activate 30-Day Free Trial'), findsOneWidget);

      await tester.tap(find.text('Activate 30-Day Free Trial'));
      await tester.pumpAndSettle();

      expect(capturedBody?['confirmedByUser'], isTrue);
      expect(capturedBody?['clientMutationId'], isA<String>());
      expect(getCount, greaterThanOrEqualTo(2));
      expect(callbackFired, isTrue);
      expect(
        find.textContaining('30-day card-free trial is active'),
        findsOneWidget,
      );
    },
  );

  testWidgets(
    'API failure shows error and retry button without false success',
    (tester) async {
      var attempts = 0;
      final api = _FakeApiClient(
        onGet: (_) async => {
          'effective_state': 'unentitled',
          'can_write_mutations': false,
          'trial_already_used': false,
        },
        onPost: (_, _) async {
          attempts += 1;
          if (attempts == 1) {
            throw ApiException(
              statusCode: 500,
              code: 'SERVER_ERROR',
              message: 'Temporary error',
            );
          }
          return {'entitlement_state': 'trial'};
        },
      );

      await tester.pumpWidget(
        _wrap(api: api, roleCode: 'contractor_owner', locale: AppLocale.en),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.text('Activate 30-Day Free Trial'));
      await tester.pumpAndSettle();

      expect(
        find.textContaining('30-day card-free trial is active'),
        findsNothing,
      );
      expect(find.text('Retry Activation'), findsOneWidget);

      await tester.tap(find.text('Retry Activation'));
      await tester.pumpAndSettle();

      expect(attempts, 2);
      expect(
        find.textContaining('30-day card-free trial is active'),
        findsOneWidget,
      );
    },
  );

  testWidgets('Already-used trial displays Read & Export Only with no CTA', (
    tester,
  ) async {
    final api = _FakeApiClient(
      onGet: (_) async => {
        'effective_state': 'unentitled',
        'can_write_mutations': false,
        'trial_already_used': true,
      },
      onPost: (_, _) async => throw StateError('must not call'),
    );

    await tester.pumpWidget(
      _wrap(api: api, roleCode: 'contractor_owner', locale: AppLocale.en),
    );
    await tester.pumpAndSettle();

    expect(find.text('Read & Export Only'), findsOneWidget);
    expect(find.text('Activate 30-Day Free Trial'), findsNothing);
  });

  testWidgets('Non-owner cannot see activation CTA button', (tester) async {
    final api = _FakeApiClient(
      onGet: (_) async => {
        'effective_state': 'unentitled',
        'can_write_mutations': false,
        'trial_already_used': false,
      },
      onPost: (_, _) async => throw StateError('must not call'),
    );

    await tester.pumpWidget(
      _wrap(api: api, roleCode: 'supervisor_engineer', locale: AppLocale.en),
    );
    await tester.pumpAndSettle();

    expect(find.textContaining('Ask your business owner'), findsOneWidget);
    expect(find.text('Activate 30-Day Free Trial'), findsNothing);
  });

  testWidgets('Active entitlement hides the onboarding card completely', (
    tester,
  ) async {
    final api = _FakeApiClient(
      onGet: (_) async => {
        'effective_state': 'trial',
        'can_write_mutations': true,
        'trial_already_used': true,
      },
      onPost: (_, _) async => throw StateError('must not call'),
    );

    await tester.pumpWidget(
      _wrap(api: api, roleCode: 'contractor_owner', locale: AppLocale.en),
    );
    await tester.pumpAndSettle();

    expect(find.text('Start your 30-day card-free trial'), findsNothing);
    expect(find.text('Activate 30-Day Free Trial'), findsNothing);
  });

  testWidgets('Kannada locale renders natural Kannada onboarding copy', (
    tester,
  ) async {
    final api = _FakeApiClient(
      onGet: (_) async => {
        'effective_state': 'unentitled',
        'can_write_mutations': false,
        'trial_already_used': false,
      },
      onPost: (_, _) async => {'entitlement_state': 'trial'},
    );

    await tester.pumpWidget(
      _wrap(api: api, roleCode: 'contractor_owner', locale: AppLocale.kn),
    );
    await tester.pumpAndSettle();

    expect(find.text('30-ದಿನಗಳ ಉಚಿತ ಪ್ರಯೋಗವನ್ನು ಪ್ರಾರಂಭಿಸಿ'), findsOneWidget);
    expect(find.text('30-ದಿನಗಳ ಉಚಿತ ಪ್ರಯೋಗ ಪ್ರಾರಂಭಿಸಿ'), findsOneWidget);
  });
}
