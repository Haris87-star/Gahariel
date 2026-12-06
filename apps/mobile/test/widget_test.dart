import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:gahariel_mobile/core/auth/auth_error_messages.dart';
import 'package:gahariel_mobile/core/i18n/app_strings.dart';
import 'package:gahariel_mobile/core/network/api_client.dart';
import 'package:gahariel_mobile/core/providers/app_providers.dart';
import 'package:gahariel_mobile/core/theme/imperial_noir_theme.dart';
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
      'https://nirmaan-nexus-staging.gahariel-api.workers.dev',
    );
    expect(AppEnvironment.defaultBaseUrl, AppEnvironment.brandedOrigin);
  });

  testWidgets(
    'LoginScreen renders approved GH emblem and Imperial Noir passkey sign-in in Kannada & English',
    (tester) async {
      await tester.pumpWidget(
        ProviderScope(
          child: MaterialApp(
            theme: buildImperialNoirTheme(),
            home: const LoginScreen(),
          ),
        ),
      );
      expect(find.text('ಗಹಾರಿಯೆಲ್'), findsWidgets);
      expect(find.byType(Image), findsOneWidget);
      await tester.tap(find.text('EN'));
      await tester.pumpAndSettle();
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
      contains('128-bit code'),
    );
    expect(
      formatAuthError(
        PlatformException(code: 'PASSKEY_NOT_FOUND'),
        AppLocale.kn,
      ),
      contains('ರಿಕವರಿ ಕೋಡ್'),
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
      contains('unused 128-bit code'),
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
      contains('128-bit code'),
    );
    expect(
      formatAuthError(
        PlatformException(code: 'PASSKEY_NOT_FOUND'),
        AppLocale.kn,
      ),
      contains('ರಿಕವರಿ ಕೋಡ್'),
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
      contains('unused 128-bit code'),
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
          overrides: [localeProvider.overrideWith((ref) => AppLocale.en)],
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
          overrides: [localeProvider.overrideWith((ref) => AppLocale.en)],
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
}
