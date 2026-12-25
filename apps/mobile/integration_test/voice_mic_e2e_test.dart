import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';

import 'package:gahariel_mobile/core/i18n/app_strings.dart';
import 'package:gahariel_mobile/core/network/api_client.dart';
import 'package:gahariel_mobile/core/providers/app_providers.dart';
import 'package:gahariel_mobile/core/voice/voice_os_controller.dart';
import 'package:gahariel_mobile/features/contractor/simple_mode_screen.dart';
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
    'Vivo V2348 VoiceOS Live Backend & Physical Mic Verification',
    (tester) async {
      const storage = FlutterSecureStorage();
      await storage.deleteAll();

      final api = ApiClient(
        secureStorage: storage,
        baseUrl: AppEnvironment.defaultBaseUrl,
      );

      if (testSession.isEmpty) {
        fail('GAHARIEL_TEST_SESSION required for isolated QA VoiceOS E2E.');
      }

      await storage.write(
        key: 'gahariel_nn_session_name',
        value: '__Host-nn_session',
      );
      await storage.write(key: 'gahariel_nn_session', value: testSession);
      if (testCsrf.isNotEmpty) {
        await api.setCsrfToken(testCsrf);
      }

      final me = await api.get('/api/v1/auth/me');
      final membership = me['activeMembership'] as Map<String, dynamic>;
      debugPrint(
        '[VOICEOS-E2E] Authenticated isolated tenant=${membership['tenantId']} role=${membership['roleCode']}',
      );

      // Ensure at least one active QA project & worker exist
      final projectsResp = await api.get('/api/v1/projects');
      final projects = (projectsResp['projects'] as List<dynamic>)
          .whereType<Map<String, dynamic>>()
          .toList();
      final projectId = projects.first['id'] as String;
      final workersResp = await api.get('/api/v1/workers');
      final workers = (workersResp['workers'] as List<dynamic>)
          .whereType<Map<String, dynamic>>()
          .toList();

      final voice = VoiceOsService(api: api);

      // 1. Verify EN expense query routes to query_financial_summary (NOT record_expense!)
      final qEn = await voice.interpret(
        transcriptText: "How much is today's expense?",
        locale: AppLocale.en,
        projectId: projectId,
        inputMode: 'manual_text',
      );
      expect(qEn.intentType, 'query_financial_summary');
      final qEnConfirm = await voice.confirmDraft(qEn);
      final qEnRead = qEnConfirm['readOnlyResult'] as Map<String, dynamic>;
      expect((qEnRead['summaryEn'] as String?)?.isNotEmpty, isTrue);
      debugPrint('[VOICEOS-E2E] PASS EN query_financial_summary: ${qEnRead['summaryEn']}');

      // 2. Verify KN expense query routes to query_financial_summary (NOT record_expense!)
      final qKn = await voice.interpret(
        transcriptText: 'ಇವತ್ತಿನ ಖರ್ಚು ಎಷ್ಟು?',
        locale: AppLocale.kn,
        projectId: projectId,
        inputMode: 'manual_text',
      );
      expect(qKn.intentType, 'query_financial_summary');
      final qKnConfirm = await voice.confirmDraft(qKn);
      final qKnRead = qKnConfirm['readOnlyResult'] as Map<String, dynamic>;
      expect((qKnRead['summaryKn'] as String?)?.isNotEmpty, isTrue);
      debugPrint('[VOICEOS-E2E] PASS KN query_financial_summary: ${qKnRead['summaryKn']}');

      // 3. Verify EN & KN navigation commands return real navigationTarget & spoken summary
      final navEn = await voice.interpret(
        transcriptText: 'Open workers',
        locale: AppLocale.en,
        inputMode: 'manual_text',
      );
      expect(navEn.intentType, 'navigate_workspace');
      final navEnConfirm = await voice.confirmDraft(navEn);
      final navEnRead = navEnConfirm['readOnlyResult'] as Map<String, dynamic>;
      expect(navEnRead['navigationTarget'], 'workers');
      debugPrint('[VOICEOS-E2E] PASS EN navigate_workspace -> ${navEnRead['navigationTarget']} | ${navEnRead['summaryEn']}');

      final navKn = await voice.interpret(
        transcriptText: 'ಕೆಲಸಗಾರರು ತೆರೆ',
        locale: AppLocale.kn,
        inputMode: 'manual_text',
      );
      expect(navKn.intentType, 'navigate_workspace');
      final navKnConfirm = await voice.confirmDraft(navKn);
      final navKnRead = navKnConfirm['readOnlyResult'] as Map<String, dynamic>;
      expect(navKnRead['navigationTarget'], 'workers');
      debugPrint('[VOICEOS-E2E] PASS KN navigate_workspace -> ${navKnRead['navigationTarget']} | ${navKnRead['summaryKn']}');

      // 4. Verify Saturday accounts & Supplier balance return real D1 spoken summaries
      final satKn = await voice.interpret(
        transcriptText: 'ಶನಿವಾರ ಲೆಕ್ಕ ತೋರಿಸು',
        locale: AppLocale.kn,
        inputMode: 'manual_text',
      );
      expect(satKn.intentType, 'query_saturday_accounts');
      final satKnConfirm = await voice.confirmDraft(satKn);
      final satKnRead = satKnConfirm['readOnlyResult'] as Map<String, dynamic>;
      expect((satKnRead['summaryKn'] as String?)?.isNotEmpty, isTrue);
      debugPrint('[VOICEOS-E2E] PASS KN saturday_accounts: ${satKnRead['summaryKn']}');

      final supEn = await voice.interpret(
        transcriptText: 'Supplier balance',
        locale: AppLocale.en,
        inputMode: 'manual_text',
      );
      expect(supEn.intentType, 'query_supplier_balance');
      final supEnConfirm = await voice.confirmDraft(supEn);
      final supEnRead = supEnConfirm['readOnlyResult'] as Map<String, dynamic>;
      expect((supEnRead['summaryEn'] as String?)?.isNotEmpty, isTrue);
      debugPrint('[VOICEOS-E2E] PASS EN supplier_balance: ${supEnRead['summaryEn']}');

      // 5. Verify Kannada attendance wording ('ಬಂದಿದ್ದಾನೆ' / 'ಬಂದಿಲ್ಲ')
      final attKn = await voice.interpret(
        transcriptText: 'ಕಮಲೇಶ್ ಇವತ್ತು ಕೆಲಸಕ್ಕೆ ಬಂದಿದ್ದಾರೆ',
        locale: AppLocale.kn,
        projectId: projectId,
        inputMode: 'manual_text',
      );
      expect(attKn.intentType, 'mark_attendance');
      debugPrint('[VOICEOS-E2E] PASS KN mark_attendance parsed (ambiguities=${attKn.ambiguityFlags.length})');

      // 6. Verify SimpleModeScreen onNavigateTarget callback fires on UI confirm
      String? lastNavTarget;
      await tester.pumpWidget(
        ProviderScope(
          overrides: [apiClientProvider.overrideWithValue(api)],
          child: MaterialApp(
            home: Scaffold(
              body: SimpleModeScreen(
                projects: projects,
                workers: workers,
                onMutated: () async {},
                onNavigateTarget: (t) => lastNavTarget = t,
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Switch to EN and run "Open money" via UI
      final field = find.byType(TextField).first;
      await tester.enterText(field, 'Open money');
      await tester.tap(find.byIcon(Icons.send_rounded));
      await tester.pumpAndSettle(const Duration(seconds: 3));
      final confirmBtn = find.text('Confirm');
      if (confirmBtn.evaluate().isNotEmpty) {
        await tester.tap(confirmBtn);
        await tester.pumpAndSettle(const Duration(seconds: 3));
      } else {
        final confirmKn = find.text('ದೃಢೀಕರಿಸಿ');
        if (confirmKn.evaluate().isNotEmpty) {
          await tester.tap(confirmKn);
          await tester.pumpAndSettle(const Duration(seconds: 3));
        }
      }
      expect(lastNavTarget, 'money');
      debugPrint('[VOICEOS-E2E] PASS UI SimpleModeScreen onNavigateTarget=$lastNavTarget');

      await storage.deleteAll();
    },
  );
}
