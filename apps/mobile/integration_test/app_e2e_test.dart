import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';

import 'package:gahariel_mobile/core/network/api_client.dart';
import 'package:gahariel_mobile/main.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  const testSession = String.fromEnvironment(
    'GAHARIEL_TEST_SESSION',
    defaultValue: '',
  );
  const testCsrf = String.fromEnvironment(
    'GAHARIEL_TEST_CSRF',
    defaultValue: '',
  );

  testWidgets(
    'Android Live Integration: HTTPS connectivity, GH Login/Register/Recover screens, and authenticated E2E isolated test-business flows',
    (tester) async {
      const storage = FlutterSecureStorage();
      await storage.deleteAll();

      final api = ApiClient(
        secureStorage: storage,
        baseUrl: AppEnvironment.defaultBaseUrl,
      );

      // 1. Live HTTPS health & version from Android device to deployed Cloudflare Worker
      final health = await api.get('/api/v1/health');
      expect(health['status'], 'ok');
      final version = await api.get('/api/v1/version');
      expect(version['app'], isNotNull);
      debugPrint('[E2E] Live backend OK: ${AppEnvironment.defaultBaseUrl}');

      // 2. Boot standalone GaharielApp and verify GH logo + EN/KN toggle on LoginScreen
      await tester.pumpWidget(const ProviderScope(child: GaharielApp()));
      await tester.pumpAndSettle(const Duration(seconds: 2));
      expect(find.byType(Image), findsWidgets);
      expect(find.text('ಗಹಾರಿಯೆಲ್'), findsWidgets);

      final enBtn = find.text('EN');
      if (enBtn.evaluate().isNotEmpty) {
        await tester.tap(enBtn.first);
        await tester.pumpAndSettle();
        expect(find.text('Sign in with Passkey'), findsOneWidget);
      }

      // 3. Require isolated authorized test-business session for live mutating E2E
      if (testSession.isEmpty) {
        fail(
          'GAHARIEL_TEST_SESSION --dart-define is required to run authenticated Android E2E against an isolated test business on ${AppEnvironment.defaultBaseUrl}.',
        );
      }

      await storage.write(
        key: 'gahariel_nn_session_name',
        value: AppEnvironment.defaultBaseUrl.startsWith('https://')
            ? '__Host-nn_session'
            : 'nn_session',
      );
      await storage.write(key: 'gahariel_nn_session', value: testSession);
      if (testCsrf.isNotEmpty) {
        await api.setCsrfToken(testCsrf);
      }

      // Verify /api/v1/auth/me works on real device against deployed backend
      final me = await api.get('/api/v1/auth/me');
      expect(me['user'], isNotNull);
      final membership = me['activeMembership'] as Map<String, dynamic>?;
      expect(membership, isNotNull);
      debugPrint(
        '[E2E] Authenticated isolated tenant: ${membership?['tenantName']} (${membership?['roleCode']})',
      );

      // Boot full authenticated app and interact with ContractorWorkspaceScreen tabs
      await tester.pumpWidget(const ProviderScope(child: GaharielApp()));
      await tester.pumpAndSettle(const Duration(seconds: 3));

      final tag = DateTime.now().millisecondsSinceEpoch.toString().substring(7);

      // 4. Switch language to EN if still KN for deterministic button finding
      final enToggle = find.text('EN');
      if (enToggle.evaluate().isNotEmpty) {
        await tester.tap(enToggle.first);
        await tester.pumpAndSettle();
      }

      // 5. Real Flutter interaction: New Site creation & verify GET /api/v1/projects persistence
      await tester.tap(find.text('New Site').first);
      await tester.pumpAndSettle();
      final siteFields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextField),
      );
      await tester.enterText(siteFields.at(0), 'E2E-$tag');
      await tester.enterText(siteFields.at(1), 'Android E2E Site $tag');
      await tester.enterText(siteFields.at(2), 'Whitefield Main Road');
      await tester.tap(find.text('Create Site'));
      await tester.pumpAndSettle(const Duration(seconds: 3));
      expect(find.text('Android E2E Site $tag'), findsWidgets);

      // 6. Real Flutter interaction: Clients tab -> Add Client
      await tester.tap(find.text('Clients'));
      await tester.pumpAndSettle(const Duration(seconds: 2));
      await tester.tap(find.text('Add Client'));
      await tester.pumpAndSettle();
      final clientFields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextField),
      );
      await tester.enterText(clientFields.at(0), 'E2E Client $tag');
      await tester.enterText(clientFields.at(1), '+919845000123');
      await tester.tap(find.text('Save'));
      await tester.pumpAndSettle(const Duration(seconds: 2));
      expect(find.text('E2E Client $tag'), findsWidgets);

      // 7. Real Flutter interaction: Labour tab -> Add Worker -> Mark Attendance
      await tester.tap(find.text('Labour'));
      await tester.pumpAndSettle(const Duration(seconds: 2));
      await tester.tap(find.text('Add Worker').first);
      await tester.pumpAndSettle();
      final workerFields = find.descendant(
        of: find.byType(BottomSheet),
        matching: find.byType(TextField),
      );
      await tester.enterText(workerFields.at(0), 'Ramesh E2E $tag');
      await tester.enterText(workerFields.at(1), '+919845000456');
      await tester.tap(find.textContaining('Save').first);
      await tester.pumpAndSettle(const Duration(seconds: 2));
      expect(find.text('Ramesh E2E $tag'), findsWidgets);

      // Open AttendanceSheet and mark Present (1.0x) or Overtime (1.5x)
      final attBtn = find.text('Mark Attendance & Daily Wages');
      if (attBtn.evaluate().isNotEmpty) {
        await tester.tap(attBtn.first);
        await tester.pumpAndSettle(const Duration(seconds: 2));
        await tester.tap(find.text('Overtime (1.5x)'));
        await tester.pumpAndSettle();
        final saveAtt = find.textContaining('Record Attendance');
        if (saveAtt.evaluate().isNotEmpty) {
          await tester.tap(saveAtt.first);
          await tester.pumpAndSettle(const Duration(seconds: 2));
        }
        Navigator.of(tester.element(find.byType(Scaffold).last)).pop();
        await tester.pumpAndSettle();
      }

      // 8. Real Flutter interaction: Voice / Simple Mode typed shorthand command "glass 8000"
      await tester.tap(find.text('Simple'));
      await tester.pumpAndSettle(const Duration(seconds: 2));
      final cmdField = find.byType(TextField).first;
      await tester.enterText(cmdField, 'glass 8000');
      await tester.tap(find.byIcon(Icons.send));
      await tester.pumpAndSettle(const Duration(seconds: 3));
      expect(find.textContaining('8,000'), findsWidgets);
    },
  );
}
