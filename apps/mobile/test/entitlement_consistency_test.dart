import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:gahariel_mobile/core/i18n/app_strings.dart';
import 'package:gahariel_mobile/core/models/auth_models.dart';
import 'package:gahariel_mobile/core/models/entitlement_models.dart';
import 'package:gahariel_mobile/core/network/api_client.dart';
import 'package:gahariel_mobile/core/providers/app_providers.dart';
import 'package:gahariel_mobile/core/theme/gahariel_theme.dart';
import 'package:gahariel_mobile/features/settings/utility_screens.dart';

class _FakeEntitlementApi extends ApiClient {
  _FakeEntitlementApi({required this.entitlementResponse})
    : super(secureStorage: const FlutterSecureStorage());

  final Map<String, dynamic> entitlementResponse;

  @override
  Future<Map<String, dynamic>> get(
    String path, {
    Map<String, dynamic>? query,
  }) async {
    if (path == '/api/v1/billing/entitlements') return entitlementResponse;
    if (path == '/api/v1/privacy/policies') return {'policies': const []};
    return const {};
  }
}

class _StaticAuth extends AuthController {
  _StaticAuth(super.ref, AuthSessionState initial) {
    state = initial;
  }

  @override
  Future<void> refreshSession() async {}
}

Widget _wrapUtility({
  required ApiClient api,
  required String roleCode,
  bool offlineUnverified = false,
  bool online = true,
}) {
  return ProviderScope(
    overrides: [
      apiClientProvider.overrideWithValue(api),
      isOnlineProvider.overrideWith((ref) => Stream.value(online)),
      localeProvider.overrideWith(
        (ref) => PersistedLocaleNotifier(
          ref.watch(secureStorageProvider),
          initial: AppLocale.en,
        ),
      ),
      authControllerProvider.overrideWith(
        (ref) => _StaticAuth(
          ref,
          AuthSessionState(
            user: const AuthUser(
              id: 'u1',
              displayName: 'Owner',
              isPlatformAdmin: false,
            ),
            activeMembership: TenantMembership(
              tenantId: 't1',
              tenantName: 'Test Co',
              roleCode: roleCode,
            ),
            csrfToken: offlineUnverified ? null : 'csrf_1',
            isOfflineUnverified: offlineUnverified,
          ),
        ),
      ),
    ],
    child: MaterialApp(
      theme: buildImperialNoirTheme(),
      home: const CommercialPrivacyScreen(),
    ),
  );
}

void main() {
  test('EntitlementSnapshot parses all backend states cleanly and rejects malformed payloads', () {
    expect(EntitlementSnapshot.tryParse(null), isNull);
    expect(
      EntitlementSnapshot.tryParse({
        'entitlement': {'status': 'active'},
      }),
      isNull,
    );
    expect(EntitlementSnapshot.tryParse({'effective_state': ''}), isNull);

    final unentitled = EntitlementSnapshot.tryParse({
      'effective_state': 'unentitled',
      'plan_code': 'none',
      'active_project_limit': 0,
      'active_project_count': 0,
      'can_write_mutations': false,
      'can_read_and_export': true,
      'requires_renewal': true,
      'trial_already_used': false,
    })!;
    expect(unentitled.isTrialEligible, isTrue);
    expect(unentitled.canWriteMutations, isFalse);

    final activeTrial = EntitlementSnapshot.tryParse({
      'effective_state': 'trial',
      'plan_code': 'individual_contractor',
      'active_project_limit': 5,
      'active_project_count': 2,
      'can_write_mutations': true,
      'can_read_and_export': true,
      'requires_renewal': false,
      'trial_already_used': true,
    })!;
    expect(activeTrial.isTrialEligible, isFalse);
    expect(activeTrial.canWriteMutations, isTrue);
    expect(activeTrial.localizedStateLabel(AppLocale.en), 'Active Free Trial');

    final expired = EntitlementSnapshot.tryParse({
      'effective_state': 'expired',
      'plan_code': 'individual_contractor',
      'active_project_limit': 5,
      'active_project_count': 3,
      'can_write_mutations': false,
      'can_read_and_export': true,
      'requires_renewal': true,
      'trial_already_used': true,
    })!;
    expect(expired.isExpired, isTrue);
    expect(expired.isTrialEligible, isFalse);

    final comp = EntitlementSnapshot.tryParse({
      'effective_state': 'complimentary',
      'plan_code': 'enterprise',
      'active_project_limit': null,
      'active_project_count': 12,
      'can_write_mutations': true,
      'can_read_and_export': true,
      'requires_renewal': false,
      'is_lifetime_complimentary': true,
    })!;
    expect(comp.isComplimentary, isTrue);
    expect(comp.isTrialEligible, isFalse);
    expect(comp.localizedPlanLabel(AppLocale.en), 'Founding Business');
  });

  testWidgets(
    'CommercialPrivacyScreen shows Active Free Trial and hides CTA for active trial',
    (tester) async {
      await tester.pumpWidget(
        _wrapUtility(
          roleCode: 'contractor_owner',
          api: _FakeEntitlementApi(
            entitlementResponse: {
              'effective_state': 'trial',
              'plan_code': 'individual_contractor',
              'active_project_limit': 5,
              'active_project_count': 1,
              'can_write_mutations': true,
              'trial_already_used': true,
            },
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.textContaining('Active Free Trial'), findsOneWidget);
      expect(find.textContaining('Active sites: 1 / 5'), findsOneWidget);
      expect(find.text('Activate 30-Day Free Trial'), findsNothing);
    },
  );

  testWidgets(
    'CommercialPrivacyScreen shows Founding Business for complimentary entitlement',
    (tester) async {
      await tester.pumpWidget(
        _wrapUtility(
          roleCode: 'contractor_owner',
          api: _FakeEntitlementApi(
            entitlementResponse: {
              'effective_state': 'complimentary',
              'plan_code': 'enterprise',
              'active_project_limit': null,
              'active_project_count': 4,
              'can_write_mutations': true,
              'is_lifetime_complimentary': true,
            },
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.textContaining('Founding Business'), findsOneWidget);
      expect(find.textContaining('Unlimited'), findsOneWidget);
      expect(find.text('Activate 30-Day Free Trial'), findsNothing);
    },
  );

  testWidgets(
    'CommercialPrivacyScreen disables activation CTA when offline/unverified and handles malformed payload safely',
    (tester) async {
      await tester.pumpWidget(
        _wrapUtility(
          roleCode: 'contractor_owner',
          offlineUnverified: true,
          api: _FakeEntitlementApi(
            entitlementResponse: {
              'effective_state': 'unentitled',
              'plan_code': 'none',
              'can_write_mutations': false,
              'trial_already_used': false,
            },
          ),
        ),
      );
      await tester.pumpAndSettle();

      final btn = tester.widget<ElevatedButton>(
        find.widgetWithText(ElevatedButton, 'Activate 30-Day Free Trial'),
      );
      expect(btn.onPressed, isNull);

      await tester.pumpWidget(
        ProviderScope(
          key: UniqueKey(),
          overrides: [
            apiClientProvider.overrideWithValue(
              _FakeEntitlementApi(entitlementResponse: {'unexpected': true}),
            ),
            isOnlineProvider.overrideWith((ref) => Stream.value(true)),
            localeProvider.overrideWith(
              (ref) => PersistedLocaleNotifier(
                ref.watch(secureStorageProvider),
                initial: AppLocale.en,
              ),
            ),
            authControllerProvider.overrideWith(
              (ref) => _StaticAuth(
                ref,
                const AuthSessionState(
                  user: AuthUser(
                    id: 'u1',
                    displayName: 'Owner',
                    isPlatformAdmin: false,
                  ),
                  activeMembership: TenantMembership(
                    tenantId: 't1',
                    tenantName: 'Test Co',
                    roleCode: 'contractor_owner',
                  ),
                  csrfToken: 'csrf_1',
                ),
              ),
            ),
          ],
          child: MaterialApp(
            theme: buildImperialNoirTheme(),
            home: const CommercialPrivacyScreen(),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('Plan status unavailable'), findsOneWidget);
      expect(find.text('Activate 30-Day Free Trial'), findsNothing);
    },
  );
}
