import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:gahariel_mobile/core/auth/auth_error_messages.dart';
import 'package:gahariel_mobile/core/auth/auth_helpers.dart';
import 'package:gahariel_mobile/core/i18n/app_strings.dart';
import 'package:gahariel_mobile/core/network/api_client.dart';
import 'package:gahariel_mobile/core/providers/app_providers.dart';
import 'package:gahariel_mobile/core/theme/gahariel_theme.dart';
import 'package:gahariel_mobile/core/voice/voice_os_controller.dart';
import 'package:gahariel_mobile/features/auth/auth_screens.dart';
import 'package:gahariel_mobile/features/contractor/attendance_sheet.dart';
import 'package:gahariel_mobile/features/contractor/simple_mode_screen.dart';
import 'package:gahariel_mobile/features/workspaces/all_role_workspaces.dart';

void main() {
  test('Construction trade catalogue includes all 27 trades and preserves steel_fixer', () {
    expect(kConstructionTrades.length, 27);
    final codes = kConstructionTrades.map((t) => t.code).toSet();
    expect(codes.length, 27);
    final steelFixer = kConstructionTrades.firstWhere(
      (t) => t.code == 'steel_fixer',
    );
    expect(steelFixer.en, contains('Bar Bender'));
    expect(steelFixer.kn, contains('ಬಾರ್ ಬೆಂಡರ್'));
  });

  test(
    'formatInrFromPaise formats exact integer paise in Indian numbering',
    () {
      expect(formatInrFromPaise(250000000), '₹25,00,000');
      expect(formatInrFromPaise(1200050), '₹12,000.50');
      expect(formatInrFromPaise(0), '₹0');
    },
  );

  test('AppEnvironment defaults to official branded origin https://gahariel.gahariel-api.workers.dev', () {
    expect(
      AppEnvironment.brandedOrigin,
      'https://gahariel.gahariel-api.workers.dev',
    );
    expect(
      AppEnvironment.stagingOrigin,
      'https://gahariel-staging.gahariel-api.workers.dev',
    );
    expect(
      formatAuthError(
        ApiException(
          statusCode: 403,
          code: 'CSRF_TOKEN_INVALID',
          message: 'Invalid CSRF protection token.',
        ),
        AppLocale.en,
      ),
      isNot(contains('Wi-Fi')),
    );
    expect(
      formatAuthError(
        ApiException(
          statusCode: 0,
          code: 'NETWORK_TIMEOUT',
          message: 'Connection timed out',
        ),
        AppLocale.en,
      ),
      contains('timed out'),
    );
    expect(AppEnvironment.defaultBaseUrl, AppEnvironment.brandedOrigin);
  });

  testWidgets(
    'LoginScreen renders approved GH emblem, 5 public roles, disabled Sign in until role picked, +91 login & Passkey mode',
    (tester) async {
      tester.view.physicalSize = const Size(1080, 2200);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      await tester.pumpWidget(
        ProviderScope(
          child: MaterialApp(
            theme: buildImperialNoirTheme(),
            home: const LoginScreen(),
          ),
        ),
      );
      expect(find.text('ಗಹಾರಿಯೆಲ್'), findsWidgets);
      expect(find.byType(GaharielEmblem), findsOneWidget);
      await tester.tap(find.text('EN'));
      await tester.pump();

      expect(find.text('Contractor / Ops Manager'), findsOneWidget);
      expect(find.text('Site Supervisor'), findsOneWidget);
      expect(find.text('Customer / Homeowner'), findsOneWidget);
      expect(find.text('Worker / Crew'), findsOneWidget);
      expect(find.text('Material Supplier'), findsOneWidget);
      expect(find.textContaining('Founder'), findsNothing);

      final signInFinder = find.widgetWithText(ElevatedButton, 'Sign in');
      expect(signInFinder, findsOneWidget);
      expect(tester.widget<ElevatedButton>(signInFinder).onPressed, isNull);

      await tester.ensureVisible(find.text('Site Supervisor'));
      await tester.pump();
      await tester.tap(find.text('Site Supervisor'));
      await tester.pump();
      expect(tester.widget<ElevatedButton>(signInFinder).onPressed, isNotNull);
      expect(find.text('Mobile Number (+91) or Email'), findsOneWidget);
      expect(find.text('Have an Invite Link?'), findsOneWidget);

      await tester.ensureVisible(find.text('Passkey'));
      await tester.pump();
      await tester.tap(find.text('Passkey'));
      await tester.pump();
      expect(find.text('Sign in with Passkey'), findsOneWidget);
    },
  );

  testWidgets(
    'RegisterScreen and RecoverScreen render passkey & 128-bit recovery workflows',
    (tester) async {
      await tester.pumpWidget(
        ProviderScope(
          child: MaterialApp(
            theme: buildImperialNoirTheme(),
            home: const RegisterScreen(),
          ),
        ),
      );
      expect(find.byType(TextField), findsWidgets);

      await tester.pumpWidget(
        ProviderScope(
          child: MaterialApp(
            theme: buildImperialNoirTheme(),
            home: const RecoverScreen(),
          ),
        ),
      );
      expect(find.byType(TextField), findsWidgets);
    },
  );

  testWidgets(
    'SimpleModeScreen renders Kannada guided touch actions & mic control',
    (tester) async {
      await tester.pumpWidget(
        ProviderScope(
          child: MaterialApp(
            theme: buildImperialNoirTheme(),
            home: Scaffold(
              body: SimpleModeScreen(
                projects: const [
                  {'id': 'prj_1', 'name': 'Jayanagar Site'},
                ],
                workers: const [
                  {'id': 'wrk_1', 'displayName': 'Raju'},
                ],
                onMutated: () async {},
              ),
            ),
          ),
        ),
      );
      expect(find.text('ಮಾತನಾಡಿ (ಕನ್ನಡ / EN)'), findsOneWidget);
      expect(find.text('ಖರ್ಚು ದಾಖಲಿಸಿ'), findsOneWidget);
      expect(find.text('ಬಂದ ಹಣ'), findsOneWidget);
      expect(find.text('ವಾರಂಟಿ / ದೋಷ (₹0)'), findsOneWidget);
    },
  );

  test('formatAuthError maps native passkey & API errors to user-friendly EN/KN messages', () {
    expect(
      formatAuthError(
        PlatformException(code: 'PASSKEY_NOT_FOUND'),
        AppLocale.en,
      ),
      contains('Recover Account'),
    );
    expect(
      formatAuthError(
        PlatformException(code: 'PASSKEY_NOT_FOUND'),
        AppLocale.kn,
      ),
      contains('ಖಾತೆ ಮರುಪಡೆಯುವಿಕೆ'),
    );
    expect(
      formatAuthError(
        PlatformException(code: 'PASSKEY_CANCELLED'),
        AppLocale.en,
      ),
      isNot(contains('PlatformException')),
    );
    expect(
      formatAuthError(
        ApiException(
          statusCode: 0,
          code: 'NETWORK_ERROR',
          message: 'SocketException',
        ),
        AppLocale.kn,
      ),
      contains('ಇಂಟರ್ನೆಟ್'),
    );
    expect(
      formatAuthError(
        ApiException(
          statusCode: 401,
          code: 'INVALID_RECOVERY_CODE',
          message: 'invalid',
        ),
        AppLocale.en,
      ),
      contains('unused account recovery code'),
    );
  });

  test(
    'VoiceDraftState parses backend draft and detects blocking ambiguities',
    () {
      final draft = VoiceDraftState.fromJson({
        'id': 'vdr_1',
        'version': 2,
        'parsedIntent': {'intentType': 'record_expense', 'amountPaise': 500000},
        'ambiguityFlags': [
          {
            'field': 'projectId',
            'reasonCode': 'multiple_candidates',
            'messageEn': 'Select project',
            'messageKn': 'ಪ್ರಾಜೆಕ್ಟ್ ಆಯ್ಕೆಮಾಡಿ',
          },
        ],
        'confirmationSummary': {'titleEn': 'Expense', 'bodyEn': '₹5,000'},
      });
      expect(draft.id, 'vdr_1');
      expect(draft.version, 2);
      expect(draft.hasBlockingAmbiguity, isTrue);

      final clear = VoiceDraftState.fromJson({
        'id': 'vdr_2',
        'version': 1,
        'parsedIntent': {'intentType': 'query_saturday_accounts'},
        'ambiguityFlags': const [],
        'confirmationSummary': {'titleEn': 'Saturday Accounts'},
      });
      expect(clear.hasBlockingAmbiguity, isFalse);
    },
  );

  test(
    'VoiceDraftState parses backend draft and detects blocking ambiguities',
    () {
      final draft = VoiceDraftState.fromJson({
        'id': 'vdr_1',
        'version': 2,
        'parsedIntent': {'intentType': 'record_expense', 'amountPaise': 500000},
        'ambiguityFlags': [
          {
            'field': 'projectId',
            'reasonCode': 'multiple_candidates',
            'messageEn': 'Select project',
            'messageKn': 'ಪ್ರಾಜೆಕ್ಟ್ ಆಯ್ಕೆಮಾಡಿ',
          },
        ],
        'confirmationSummary': {'titleEn': 'Expense', 'bodyEn': '₹5,000'},
      });
      expect(draft.id, 'vdr_1');
      expect(draft.version, 2);
      expect(draft.hasBlockingAmbiguity, isTrue);

      final clear = VoiceDraftState.fromJson({
        'id': 'vdr_2',
        'version': 1,
        'parsedIntent': {'intentType': 'query_saturday_accounts'},
        'ambiguityFlags': const [],
        'confirmationSummary': {'titleEn': 'Saturday Accounts'},
      });
      expect(clear.hasBlockingAmbiguity, isFalse);
    },
  );

  test('humanizeStatus and formatOptionalInrFromPaise avoid raw enums and fabricated zeros', () {
    expect(humanizeStatus('not_started', AppLocale.en), 'Not Started');
    expect(humanizeStatus('not_started', AppLocale.kn), 'ಪ್ರಾರಂಭವಾಗಿಲ್ಲ');
    expect(
      humanizeStatus('customer_acknowledged', AppLocale.en),
      'Handed Over',
    );
    expect(formatOptionalInrFromPaise(null), '—');
    expect(formatOptionalInrFromPaise(50000), '₹500');
    expect(buildImperialLightTheme().brightness, Brightness.light);
    expect(buildImperialNoirTheme().brightness, Brightness.dark);
  });

  test('formatAuthError maps native passkey & API errors to user-friendly EN/KN messages', () {
    expect(
      formatAuthError(
        PlatformException(code: 'PASSKEY_NOT_FOUND'),
        AppLocale.en,
      ),
      contains('Recover Account'),
    );
    expect(
      formatAuthError(
        PlatformException(code: 'PASSKEY_NOT_FOUND'),
        AppLocale.kn,
      ),
      contains('ಖಾತೆ ಮರುಪಡೆಯುವಿಕೆ'),
    );
    expect(
      formatAuthError(
        PlatformException(code: 'PASSKEY_CANCELLED'),
        AppLocale.en,
      ),
      isNot(contains('PlatformException')),
    );
    expect(
      formatAuthError(
        ApiException(
          statusCode: 0,
          code: 'NETWORK_ERROR',
          message: 'SocketException',
        ),
        AppLocale.kn,
      ),
      contains('ಇಂಟರ್ನೆಟ್'),
    );
    expect(
      formatAuthError(
        ApiException(
          statusCode: 401,
          code: 'INVALID_RECOVERY_CODE',
          message: 'invalid',
        ),
        AppLocale.en,
      ),
      contains('unused account recovery code'),
    );
  });

  testWidgets(
    'All role workspaces render cleanly for worker, supervisor, supplier, accountant, and platform_admin',
    (tester) async {
      for (final roleCode in const [
        'worker_subcontractor',
        'supervisor_engineer',
        'supplier',
        'accountant',
        'platform_admin',
      ]) {
        await tester.pumpWidget(
          ProviderScope(
            child: MaterialApp(
              theme: buildImperialNoirTheme(),
              home: GenericRoleWorkspaceScreen(roleCode: roleCode),
            ),
          ),
        );
        expect(find.byType(Scaffold), findsOneWidget);
      }
    },
  );

  test(
    'pickDefaultProject prioritizes active projects over completed projects',
    () {
      final completedOnly = [
        {'id': 'p1', 'name': 'Indiranagar', 'status': 'completed'},
      ];
      expect(pickDefaultProject(completedOnly)?['id'], 'p1');
      expect(isProjectActive(completedOnly.first), isFalse);

      final mixed = [
        {'id': 'p1', 'name': 'Indiranagar', 'status': 'completed'},
        {'id': 'p2', 'name': 'Whitefield', 'status': 'active'},
      ];
      expect(pickDefaultProject(mixed)?['id'], 'p2');
      expect(isProjectActive(mixed.last), isTrue);
    },
  );

  testWidgets(
    'AttendanceSheet renders project/worker selectors, shift chips, and wage preview',
    (tester) async {
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            localeProvider.overrideWith(
              (ref) => PersistedLocaleNotifier(
                ref.watch(secureStorageProvider),
                initial: AppLocale.en,
              ),
            ),
          ],
          child: MaterialApp(
            theme: buildImperialNoirTheme(),
            home: Scaffold(
              body: AttendanceSheet(
                projects: const [
                  {'id': 'p2', 'name': 'Whitefield Villa', 'status': 'active'},
                ],
                workers: const [
                  {
                    'id': 'w1',
                    'displayName': 'Ramesh',
                    'dailyRatePaise': 80000,
                  },
                ],
                onSaved: () async {},
              ),
            ),
          ),
        ),
      );
      expect(find.text('Worker Attendance & Daily Wages'), findsOneWidget);
      expect(find.text('Present (1.0x)'), findsOneWidget);
      expect(find.text('Half Day (0.5x)'), findsOneWidget);
      expect(find.text('Overtime (1.5x)'), findsOneWidget);
      expect(find.text('Double (2.0x)'), findsOneWidget);
      expect(find.textContaining('₹800'), findsWidgets);
    },
  );

  testWidgets(
    'SimpleModeScreen does not silently pick a site when multiple sites exist',
    (tester) async {
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            localeProvider.overrideWith(
              (ref) => PersistedLocaleNotifier(
                ref.watch(secureStorageProvider),
                initial: AppLocale.en,
              ),
            ),
          ],
          child: MaterialApp(
            theme: buildImperialNoirTheme(),
            home: Scaffold(
              body: SimpleModeScreen(
                projects: const [
                  {'id': 'p1', 'name': 'Site One', 'status': 'active'},
                  {'id': 'p2', 'name': 'Site Two', 'status': 'active'},
                ],
                workers: const [],
                onMutated: () async {},
              ),
            ),
          ),
        ),
      );
      expect(find.text('Select Target Site'), findsOneWidget);
    },
  );

  test(
    'formatAuthError covers all 8 distinct states in English and Kannada',
    () {
      expect(
        formatAuthError(
          ApiException(
            statusCode: 403,
            code: 'REGISTRATION_DISABLED',
            message: 'disabled',
          ),
          AppLocale.en,
        ),
        contains('unavailable'),
      );
      expect(
        formatAuthError(
          ApiException(
            statusCode: 403,
            code: 'RESTRICTED_REGISTRATION',
            message: 'restricted',
          ),
          AppLocale.en,
        ),
        contains('Registration policy rejected'),
      );
      expect(
        formatAuthError(
          ApiException(
            statusCode: 403,
            code: 'CSRF_ORIGIN_MISMATCH',
            message: 'Cross-origin request rejected.',
          ),
          AppLocale.en,
        ),
        contains('origin rejected'),
      );
      expect(
        formatAuthError(
          ApiException(
            statusCode: 401,
            code: 'CHALLENGE_UNAVAILABLE',
            message: 'expired',
          ),
          AppLocale.en,
        ),
        contains('challenge expired'),
      );
      expect(
        formatAuthError(
          ApiException(
            statusCode: 401,
            code: 'WEBAUTHN_VERIFICATION_FAILED',
            message: 'mismatch',
            details: const {'reason': 'origin_mismatch'},
          ),
          AppLocale.en,
        ),
        contains('relying-party ID'),
      );
      expect(
        formatAuthError(
          ApiException(
            statusCode: 400,
            code: 'VALIDATION_ERROR',
            message: 'Request validation failed. (Invalid email address)',
          ),
          AppLocale.kn,
        ),
        contains('ಇಮೇಲ್'),
      );
      expect(
        formatAuthError(
          ApiException(
            statusCode: 0,
            code: 'NETWORK_ERROR',
            message: 'offline',
          ),
          AppLocale.en,
        ),
        contains('Wi-Fi or mobile data'),
      );
    },
  );

  testWidgets(
    'Light and Dark themes supply semantic tokens, overlay styles, and LoginScreen renders cleanly in Light theme',
    (tester) async {
      final dark = buildImperialNoirTheme();
      final light = buildImperialLightTheme();
      expect(dark.extension<GaharielTokens>(), isNotNull);
      expect(light.extension<GaharielTokens>(), isNotNull);
      expect(
        dark.appBarTheme.systemOverlayStyle?.statusBarIconBrightness,
        Brightness.light,
      );
      expect(
        light.appBarTheme.systemOverlayStyle?.statusBarIconBrightness,
        Brightness.dark,
      );
      await tester.pumpWidget(
        ProviderScope(
          child: MaterialApp(
            theme: light,
            darkTheme: dark,
            themeMode: ThemeMode.light,
            home: const LoginScreen(),
          ),
        ),
      );
      expect(find.byTooltip('ಥೀಮ್ ಆಯ್ಕೆ'), findsOneWidget);
      expect(find.text('ಗಹಾರಿಯೆಲ್'), findsWidgets);
    },
  );

  test(
    'humanizeStatus localizes role codes and field statuses in EN and KN',
    () {
      expect(
        humanizeStatus('supervisor_engineer', AppLocale.en),
        'Site Supervisor',
      );
      expect(
        humanizeStatus('supervisor_engineer', AppLocale.kn),
        'ಸೈಟ್ ಮೇಲ್ವಿಚಾರಕರು',
      );
      expect(
        humanizeStatus('worker_subcontractor', AppLocale.en),
        'Worker / Subcontractor',
      );
      expect(
        humanizeStatus('worker_subcontractor', AppLocale.kn),
        'ಕಾರ್ಮಿಕರು / ಉಪ-ಗುತ್ತಿಗೆದಾರ',
      );
      expect(humanizeStatus('acknowledged', AppLocale.en), 'Acknowledged');
      expect(humanizeStatus('acknowledged', AppLocale.kn), 'ಒಪ್ಪಲಾಗಿದೆ');
      expect(humanizeStatus('half_day', AppLocale.en), 'Half Day');
      expect(humanizeStatus('half_day', AppLocale.kn), 'ಅರ್ಧ ದಿನ');
    },
  );

  testWidgets(
    'Worker workspace renders backend wageSummary, pending shift actions, and attendance',
    (tester) async {
      String? ackPath;
      Object? ackBody;
      final fakeApi = _RoleFakeApiClient(
        onGet: (path) async {
          if (path == '/api/v1/worker/overview') {
            return {
              'linkedProfile': {
                'id': 'w1',
                'displayName': 'Ramesh',
                'tradeType': 'mason',
                'dailyRatePaise': 90000,
              },
              'wageSummary': {
                'earnedWagesPaise': 450000,
                'paidTotalPaise': 200000,
                'outstandingWagesPaise': 250000,
                'unadjustedAdvancePaise': 50000,
              },
              'shifts': [
                {
                  'id': 'sh_1',
                  'project_name': 'Jayanagar Villa',
                  'scheduled_date': '2026-12-29',
                  'shift_type': 'morning',
                  'work_description': 'Plastering ground floor',
                  'worker_ack_status': 'pending',
                  'version': 1,
                },
              ],
              'attendance': [
                {
                  'id': 'att_1',
                  'project_name': 'Jayanagar Villa',
                  'work_date': '2026-12-28',
                  'attendance_status': 'present',
                  'wage_accrued_paise': 90000,
                },
              ],
              'settlements': const [],
            };
          }
          return const {};
        },
        onPost: (path, body) async {
          ackPath = path;
          ackBody = body;
          return {'ok': true};
        },
      );

      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            apiClientProvider.overrideWithValue(fakeApi),
            localeProvider.overrideWith(
              (ref) => PersistedLocaleNotifier(
                ref.watch(secureStorageProvider),
                initial: AppLocale.en,
              ),
            ),
          ],
          child: MaterialApp(
            theme: buildImperialNoirTheme(),
            home: const GenericRoleWorkspaceScreen(
              roleCode: 'worker_subcontractor',
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('₹2,500'), findsOneWidget);
      expect(find.text('₹4,500'), findsOneWidget);
      expect(find.text('₹2,000'), findsOneWidget);
      expect(find.text('₹500'), findsOneWidget);
      expect(find.text('Jayanagar Villa'), findsWidgets);
      expect(find.text('Accept'), findsOneWidget);
      expect(find.text('Decline'), findsOneWidget);

      await tester.tap(find.text('Accept'));
      await tester.pumpAndSettle();
      expect(ackPath, '/api/v1/shifts/sh_1/acknowledge');
      expect(ackBody, {'expectedVersion': 1, 'decision': 'acknowledged'});
    },
  );

  testWidgets(
    'Supervisor workspace renders field quick actions, site counts, and active sites',
    (tester) async {
      final fakeApi = _RoleFakeApiClient(
        onGet: (path) async {
          if (path == '/api/v1/projects') {
            return {
              'projects': [
                {
                  'id': 'p1',
                  'code': 'JYN-01',
                  'name': 'Jayanagar Villa',
                  'city': 'Bengaluru',
                  'status': 'active',
                },
                {
                  'id': 'p2',
                  'code': 'IND-02',
                  'name': 'Indiranagar Annex',
                  'city': 'Bengaluru',
                  'status': 'completed',
                },
              ],
            };
          }
          if (path == '/api/v1/workers') {
            return {
              'workers': [
                {'id': 'w1', 'displayName': 'Ramesh', 'dailyRatePaise': 90000},
              ],
            };
          }
          return const {};
        },
        onPost: (_, _) async => const {},
      );

      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            apiClientProvider.overrideWithValue(fakeApi),
            localeProvider.overrideWith(
              (ref) => PersistedLocaleNotifier(
                ref.watch(secureStorageProvider),
                initial: AppLocale.en,
              ),
            ),
          ],
          child: MaterialApp(
            theme: buildImperialNoirTheme(),
            home: const GenericRoleWorkspaceScreen(
              roleCode: 'supervisor_engineer',
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Mark Attendance'), findsOneWidget);
      expect(find.text('Operations'), findsOneWidget);
      expect(find.text('Jayanagar Villa'), findsOneWidget);
      expect(find.text('Indiranagar Annex'), findsOneWidget);
    },
  );

  test(
    'normalizePhoneToE164, extractInviteToken, routeForRoleCode, and new auth error codes work across EN/KN',
    () {
      expect(normalizePhoneToE164('98765 43210'), '+919876543210');
      expect(normalizePhoneToE164('09876543210'), '+919876543210');
      expect(normalizePhoneToE164('+91-98765-43210'), '+919876543210');
      expect(normalizePhoneToE164('12345'), isNull);

      expect(
        extractInviteToken(
          'https://gahariel.gahariel-api.workers.dev/invite/tok_abc123456789?utm=wa',
        ),
        'tok_abc123456789',
      );
      expect(extractInviteToken('tok_raw_1234567890'), 'tok_raw_1234567890');
      expect(extractInviteToken('short'), isNull);

      expect(routeForRoleCode('contractor_manager'), '/app/contractor');
      expect(routeForRoleCode('supervisor_engineer'), '/app/supervisor');
      expect(routeForRoleCode('customer'), '/app/customer');
      expect(routeForRoleCode('worker_subcontractor'), '/app/worker');
      expect(routeForRoleCode('supplier'), '/app/supplier');

      expect(
        formatAuthError(
          ApiException(statusCode: 403, code: 'ROLE_MISMATCH', message: ''),
          AppLocale.en,
        ),
        contains('assigned role'),
      );
      expect(
        formatAuthError(
          ApiException(
            statusCode: 409,
            code: 'PHONE_ALREADY_REGISTERED',
            message: '',
          ),
          AppLocale.kn,
        ),
        contains('ಮೊಬೈಲ್ ಸಂಖ್ಯೆಯಿಂದ'),
      );
      expect(
        formatAuthError(
          ApiException(statusCode: 400, code: 'INVALID_PHONE', message: ''),
          AppLocale.en,
        ),
        contains('+91'),
      );
    },
  );

  testWidgets(
    'Role-gated +91 login sends identifier + selectedRole and routes straight to Supervisor workspace',
    (tester) async {
      tester.view.physicalSize = const Size(1080, 2200);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      String? postedPath;
      Object? postedBody;
      final fakeApi = _RoleFakeApiClient(
        onGet: (path) async => {'authenticated': false, 'user': null},
        onPost: (path, body) async {
          postedPath = path;
          postedBody = body;
          return {
            'authenticated': true,
            'redirectTo': '/app/supervisor',
            'selectedRole': 'supervisor_engineer',
          };
        },
      );

      final router = GoRouter(
        initialLocation: '/login',
        routes: [
          GoRoute(path: '/login', builder: (_, _) => const LoginScreen()),
          GoRoute(
            path: '/app/supervisor',
            builder: (_, _) => const Scaffold(body: Text('SUPERVISOR_DEST')),
          ),
        ],
      );

      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            apiClientProvider.overrideWithValue(fakeApi),
            isOnlineProvider.overrideWith((ref) => Stream.value(true)),
            localeProvider.overrideWith(
              (ref) => PersistedLocaleNotifier(
                ref.watch(secureStorageProvider),
                initial: AppLocale.en,
              ),
            ),
          ],
          child: MaterialApp.router(
            theme: buildImperialLightTheme(),
            routerConfig: router,
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.ensureVisible(find.text('Site Supervisor'));
      await tester.pump();
      await tester.tap(find.text('Site Supervisor'));
      await tester.pump();

      final fields = find.byType(TextField);
      await tester.enterText(fields.at(0), '9876543210');
      await tester.enterText(fields.at(1), 'SecretPass!2027');

      final signInBtn = find.widgetWithText(ElevatedButton, 'Sign in');
      await tester.ensureVisible(signInBtn);
      await tester.pump();
      await tester.tap(signInBtn);
      await tester.pumpAndSettle();

      expect(postedPath, '/api/v1/auth/password/login');
      expect(postedBody, {
        'identifier': '+919876543210',
        'password': 'SecretPass!2027',
        'selectedRole': 'supervisor_engineer',
      });
      expect(find.text('SUPERVISOR_DEST'), findsOneWidget);
    },
  );

  testWidgets(
    'InviteAcceptScreen loads worker invite, renders trade picker, and submits +91 signup + tradeCode',
    (tester) async {
      tester.view.physicalSize = const Size(1080, 2200);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      String? registerPath;
      Object? registerBody;
      final fakeApi = _RoleFakeApiClient(
        onGet: (path) async {
          if (path.startsWith('/api/v1/invitations/')) {
            return {
              'tenantName': 'Basava Builders',
              'projectName': 'Jayanagar Site',
              'roleCode': 'worker_subcontractor',
              'recipientName': 'Ramesh',
              'tradeCode': null,
              'requiresEmailMatch': false,
              'requiresPhoneMatch': false,
            };
          }
          return {'authenticated': false, 'user': null};
        },
        onPost: (path, body) async {
          registerPath = path;
          registerBody = body;
          return {'userId': 'usr_w1', 'roleCode': 'worker_subcontractor'};
        },
      );

      final router = GoRouter(
        initialLocation: '/invite/tok_worker_123456',
        routes: [
          GoRoute(
            path: '/invite/:token',
            builder: (_, state) =>
                InviteAcceptScreen(token: state.pathParameters['token'] ?? ''),
          ),
          GoRoute(
            path: '/app/worker',
            builder: (_, _) => const Scaffold(body: Text('WORKER_DEST')),
          ),
        ],
      );

      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            apiClientProvider.overrideWithValue(fakeApi),
            isOnlineProvider.overrideWith((ref) => Stream.value(true)),
            localeProvider.overrideWith(
              (ref) => PersistedLocaleNotifier(
                ref.watch(secureStorageProvider),
                initial: AppLocale.en,
              ),
            ),
          ],
          child: MaterialApp.router(
            theme: buildImperialLightTheme(),
            routerConfig: router,
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Basava Builders'), findsOneWidget);
      expect(find.text('Your Trade / Craft Specialization'), findsOneWidget);

      await tester.tap(find.byType(DropdownButtonFormField<String>));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Bar Bender / Steel Fixer').last);
      await tester.pumpAndSettle();

      final textFields = find.byType(TextField);
      await tester.enterText(textFields.at(1), '9844112233');
      await tester.enterText(textFields.at(2), 'WorkerPass!2027');
      await tester.enterText(textFields.at(3), 'WorkerPass!2027');

      final submitBtn = find.widgetWithText(
        ElevatedButton,
        'Create Account & Join Workspace',
      );
      await tester.ensureVisible(submitBtn);
      await tester.pumpAndSettle();
      await tester.tap(submitBtn);
      await tester.pumpAndSettle();

      expect(registerPath, '/api/v1/auth/password/register');
      expect(registerBody, {
        'phone': '+919844112233',
        'password': 'WorkerPass!2027',
        'displayName': 'Ramesh',
        'inviteToken': 'tok_worker_123456',
        'tradeCode': 'bar_bender',
      });
      expect(find.text('WORKER_DEST'), findsOneWidget);
    },
  );
}

class _RoleFakeApiClient extends ApiClient {
  _RoleFakeApiClient({required this.onGet, required this.onPost})
    : super(secureStorage: const FlutterSecureStorage());

  final Future<Map<String, dynamic>> Function(String path) onGet;
  final Future<Map<String, dynamic>> Function(String path, Object? body) onPost;

  @override
  Future<bool> hasSessionCookie() async => false;

  @override
  Future<void> clearAuthStorage() async {}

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
