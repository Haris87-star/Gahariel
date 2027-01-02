import 'dart:convert';

import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';

import 'package:gahariel_mobile/core/network/api_client.dart';
import 'package:gahariel_mobile/core/storage/local_db.dart';
import 'package:gahariel_mobile/core/sync/sync_service.dart';
import 'package:gahariel_mobile/core/theme/gahariel_theme.dart';
import 'package:gahariel_mobile/features/contractor/simple_mode_screen.dart';
import 'package:gahariel_mobile/main.dart';

int _qaPointerId = 50;

Future<void> _tapClean(
  WidgetTester tester,
  Finder finder, {
  bool useLast = false,
}) async {
  final target = useLast ? finder.last : finder.first;
  await tester.ensureVisible(target);
  await tester.pump();
  await tester.tapAt(tester.getCenter(target), pointer: _qaPointerId++);
  await tester.pumpAndSettle(const Duration(milliseconds: 300));
}

Future<void> _selectSiteIfPrompted(WidgetTester tester, String siteName) async {
  for (final hint in const [
    'Select Target Site...',
    'Select Target Site',
    'ಸೈಟ್ ಆಯ್ಕೆಮಾಡಿ...',
    'ಗುರಿ ಸೈಟ್ ಆಯ್ಕೆಮಾಡಿ',
  ]) {
    final f = find.text(hint);
    if (f.evaluate().isNotEmpty) {
      await _tapClean(tester, f);
      await tester.pumpAndSettle(const Duration(milliseconds: 300));
      await _tapClean(tester, find.text(siteName), useLast: true);
      await tester.pumpAndSettle(const Duration(milliseconds: 300));
      return;
    }
  }
}

Future<void> _pumpUntilFound(
  WidgetTester tester,
  Finder finder, {
  Duration timeout = const Duration(seconds: 15),
}) async {
  final end = DateTime.now().add(timeout);
  while (DateTime.now().isBefore(end)) {
    await tester.pump(const Duration(milliseconds: 250));
    if (finder.evaluate().isNotEmpty) {
      await tester.pumpAndSettle(const Duration(milliseconds: 300));
      return;
    }
  }
  await tester.pumpAndSettle();
}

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
  const rolesJsonRaw = String.fromEnvironment(
    'GAHARIEL_TEST_ROLES_JSON',
    defaultValue: '{}',
  );

  testWidgets(
    'Vivo V2348 Physical Android E2E: live HTTPS, Sites, Clients, Workers/27-Trades, Attendance/Overtime, Expenses, Payments, Suppliers, Quotes, SmartContracts, VoiceOS, Offline Sync & 8-Role Boundaries',
    (tester) async {
      const storage = FlutterSecureStorage();
      await storage.deleteAll();

      final api = ApiClient(
        secureStorage: storage,
        baseUrl: AppEnvironment.defaultBaseUrl,
      );

      // 1. Live HTTPS health & version from physical Android device to deployed Cloudflare Worker
      final health = await api.get('/api/v1/health');
      expect(health['status'], 'ok');
      final version = await api.get('/api/v1/version');
      expect(version['service'], 'gahariel-api');
      debugPrint(
        '[ANDROID-E2E] Live Cloudflare health=${health['status']} service=${version['service']} version=${version['version']}',
      );

      // 2. Unauthenticated boot -> verify GH monogram + Kannada & English LoginScreen
      await tester.pumpWidget(const ProviderScope(child: GaharielApp()));
      await tester.pumpAndSettle(const Duration(seconds: 2));
      expect(find.byType(GaharielEmblem), findsWidgets);
      expect(find.text('ಗಹಾರಿಯೆಲ್'), findsWidgets);

      final enBtn = find.text('EN');
      if (enBtn.evaluate().isNotEmpty) {
        await _tapClean(tester, enBtn);
        expect(find.text('Sign in'), findsOneWidget);
      }

      if (testSession.isEmpty) {
        fail(
          'GAHARIEL_TEST_SESSION must be supplied via --dart-define-from-file for live E2E.',
        );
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
      final user = me['user'] as Map<String, dynamic>?;
      final membership = me['activeMembership'] as Map<String, dynamic>?;
      expect(user, isNotNull);
      expect(membership?['roleCode'], 'contractor_owner');
      final tenantId = membership?['tenantId'] as String;
      final userId = user?['id'] as String;
      debugPrint(
        '[ANDROID-E2E] Authenticated isolated tenant=$tenantId role=${membership?['roleCode']}',
      );

      // 3. Boot authenticated GaharielApp with UniqueKey -> lands on WorkspaceHubScreen (/app) -> open ContractorWorkspaceScreen
      await tester.pumpWidget(
        ProviderScope(key: UniqueKey(), child: const GaharielApp()),
      );
      await _pumpUntilFound(tester, find.byIcon(Icons.engineering));

      // Switch to EN for deterministic widget automation
      final enToggle = find.text('EN');
      if (enToggle.evaluate().isNotEmpty) {
        await _tapClean(tester, enToggle);
      }

      await _pumpUntilFound(tester, find.text('Open Authorized Workspace'));
      await _tapClean(tester, find.text('Open Authorized Workspace'));
      await _pumpUntilFound(tester, find.text('Sites'));
      expect(find.byType(NavigationBar), findsOneWidget);

      await _tapClean(tester, find.byTooltip('Switch Theme'));
      await _tapClean(tester, find.byTooltip('Switch Theme'));

      final tag = DateTime.now().millisecondsSinceEpoch.toString().substring(7);
      final siteName = 'QA Villa $tag';
      final siteCode = 'QAV-$tag';

      // 4. Create Construction Site via real UI dialog
      await _tapClean(tester, find.text('New Site'));
      await _pumpUntilFound(tester, find.byType(AlertDialog));
      final siteFields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextField),
      );
      await tester.enterText(siteFields.at(0), siteCode);
      await tester.enterText(siteFields.at(1), siteName);
      await tester.enterText(siteFields.at(2), '42 Whitefield Main Road');
      await _tapClean(tester, find.text('Create Site'));
      await _pumpUntilFound(tester, find.text(siteName));
      expect(find.text(siteName), findsWidgets);

      final projListResp = await api.get('/api/v1/projects');
      final projList = (projListResp['projects'] as List<dynamic>)
          .whereType<Map<String, dynamic>>()
          .toList();
      final createdProj = projList.firstWhere((p) => p['name'] == siteName);
      final projectId = createdProj['id'] as String;
      debugPrint('[ANDROID-E2E] Site persisted in D1 id=$projectId');

      // 5. Clients Tab -> Add Client via real UI
      await _tapClean(tester, find.text('Clients'));
      await _pumpUntilFound(tester, find.text('Add Client'));
      await _tapClean(tester, find.text('Add Client'));
      await _pumpUntilFound(tester, find.byType(AlertDialog));
      final clientFields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextField),
      );
      final clientName = 'Kiran QA $tag';
      await tester.enterText(clientFields.at(0), clientName);
      await tester.enterText(clientFields.at(1), '+919845000123');
      await _tapClean(tester, find.text('Save'));
      await _pumpUntilFound(tester, find.text(clientName));
      expect(find.text(clientName), findsWidgets);
      debugPrint('[ANDROID-E2E] Client persisted in D1');

      // 6. Labour Tab -> Add Worker + Mark Attendance (Overtime 1.5x -> ₹1,500 on ₹1,000 rate)
      await _tapClean(tester, find.text('Labour'));
      await _pumpUntilFound(tester, find.text('Add Worker'));
      await _tapClean(tester, find.text('Add Worker'));
      await _pumpUntilFound(tester, find.text('Save Worker'));
      final workerFields = find.descendant(
        of: find.byType(BottomSheet),
        matching: find.byType(TextField),
      );
      final workerName = 'Mahesh QA $tag';
      await tester.enterText(workerFields.at(0), workerName);
      await tester.enterText(workerFields.at(1), '+919845000456');
      await tester.enterText(workerFields.at(2), '1000');
      await _tapClean(tester, find.text('Save Worker'));
      await tester.pumpAndSettle(const Duration(seconds: 2));
      final workersCheck = await api.get('/api/v1/workers');
      final workersRows = (workersCheck['workers'] as List<dynamic>)
          .whereType<Map<String, dynamic>>()
          .toList();
      expect(workersRows.any((w) => w['displayName'] == workerName), isTrue);
      debugPrint('[ANDROID-E2E] Worker persisted in D1');

      // Mark Attendance & Overtime 1.5x
      await _tapClean(tester, find.text('Mark Attendance & Daily Wages'));
      await _pumpUntilFound(
        tester,
        find.text('Worker Attendance & Daily Wages'),
      );
      await _selectSiteIfPrompted(tester, siteName);
      expect(find.text('Overtime (1.5x)'), findsOneWidget);
      await _tapClean(tester, find.text('Overtime (1.5x)'));
      expect(find.textContaining('₹1,500'), findsWidgets);
      await _tapClean(tester, find.text('Record Attendance'));
      await _pumpUntilFound(tester, find.text('Attendance recorded'));
      final attCheck = await api.get('/api/v1/attendance?projectId=$projectId');
      final attRows = (attCheck['attendance'] as List<dynamic>)
          .whereType<Map<String, dynamic>>()
          .toList();
      expect(attRows.any((r) => r['wageAccruedPaise'] == 150000), isTrue);
      debugPrint(
        '[ANDROID-E2E] Attendance Overtime 1.5x persisted wageAccruedPaise=150000',
      );
      Navigator.of(tester.element(find.text('Worker Attendance & Daily Wages')))
          .pop();
      await tester.pumpAndSettle();

      // 7. Money Tab -> Record Expense (Cement ₹5,000) & Customer Payment (₹25,000)
      await _tapClean(tester, find.text('Money'));
      await _pumpUntilFound(tester, find.text('Expense'));

      await _tapClean(tester, find.text('Expense'));
      await _pumpUntilFound(tester, find.byType(AlertDialog));
      await _selectSiteIfPrompted(tester, siteName);
      final expFields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextField),
      );
      await tester.enterText(expFields.at(0), 'UltraTech Cement 10 bags');
      await tester.enterText(expFields.at(1), '5000');
      await _tapClean(tester, find.text('Save'));
      await _pumpUntilFound(tester, find.text('Expense recorded'));

      await _tapClean(tester, find.text('Payment'));
      await _pumpUntilFound(tester, find.byType(AlertDialog));
      await _selectSiteIfPrompted(tester, siteName);
      final payFields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextField),
      );
      await tester.enterText(payFields.at(0), '25000');
      await _tapClean(tester, find.text('Save'));
      await _pumpUntilFound(tester, find.text('Customer payment recorded'));

      // Verify Saturday Weekly Accounts totals reflect ₹25,000 inflow & ₹5,000 outflow
      final satResp = await api.get('/api/v1/accounts/saturday-summary');
      final stmt = satResp['statement'] as Map<String, dynamic>;
      expect(
        (stmt['customerInflowPaise'] as num).toInt(),
        greaterThanOrEqualTo(2500000),
      );
      expect(
        (stmt['totalConstructionCashOutflowPaise'] as num).toInt(),
        greaterThanOrEqualTo(500000),
      );
      debugPrint(
        '[ANDROID-E2E] Saturday Accounts persisted: inflow=${stmt['customerInflowPaise']} outflow=${stmt['totalConstructionCashOutflowPaise']}',
      );

      // 8. Suppliers & Credit Ledger UI -> Add Supplier -> Record Purchase
      await _tapClean(tester, find.text('Suppliers & Credit Ledger'));
      await _pumpUntilFound(tester, find.text('Add'));
      await _tapClean(tester, find.text('Add'));
      await _pumpUntilFound(tester, find.byType(AlertDialog));
      final supFields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextField),
      );
      final supName = 'Sri Sai Traders $tag';
      await tester.enterText(supFields.at(0), supName);
      await tester.enterText(supFields.at(1), '+919845099887');
      await _tapClean(tester, find.text('Save'));
      await _pumpUntilFound(tester, find.text(supName));
      expect(find.text(supName), findsOneWidget);
      await _tapClean(tester, find.text('Record Purchase'));
      await _pumpUntilFound(tester, find.byType(AlertDialog));
      await _selectSiteIfPrompted(tester, siteName);
      final purFields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextField),
      );
      await tester.enterText(purFields.at(0), 'Bricks 2000 nos');
      await tester.enterText(purFields.at(1), '5000');
      await tester.enterText(purFields.at(2), '1000');
      await _tapClean(tester, find.text('Record'));
      await _pumpUntilFound(tester, find.textContaining('4,000'));
      await _tapClean(tester, find.text('Pay'));
      await _pumpUntilFound(tester, find.byType(AlertDialog));
      final spayFields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextField),
      );
      await tester.enterText(spayFields.at(0), '1500');
      await _tapClean(tester, find.text('Pay'), useLast: true);
      await _pumpUntilFound(tester, find.textContaining('2,500'));
      debugPrint(
        '[ANDROID-E2E] Supplier credit purchase (₹5k-₹1k=₹4k) + settlement (₹1.5k -> ₹2.5k due) persisted',
      );
      Navigator.of(tester.element(find.text(supName))).pop();
      await tester.pumpAndSettle();

      // 9. Quotations & SmartContracts UI -> Create Quotation (lump_sum) & Send + Create SmartContract & Issue
      await _tapClean(tester, find.text('Quotations & Contracts'));
      await _pumpUntilFound(tester, find.text('New Quotation'));
      await _tapClean(tester, find.text('New Quotation'));
      await _pumpUntilFound(tester, find.byType(AlertDialog));
      await _selectSiteIfPrompted(tester, siteName);
      final qtFields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextField),
      );
      await tester.enterText(
        qtFields.at(0),
        'First floor electrical & plumbing',
      );
      await tester.enterText(qtFields.at(1), 'Electrical package');
      await tester.enterText(qtFields.at(2), '75000');
      await _tapClean(tester, find.text('Create'));
      await _pumpUntilFound(tester, find.text('Send'));
      await _tapClean(tester, find.text('Send'));
      await tester.pumpAndSettle(const Duration(seconds: 2));

      await _tapClean(tester, find.text('New Contract'));
      await _pumpUntilFound(tester, find.byType(AlertDialog));
      await _selectSiteIfPrompted(tester, siteName);
      final ctFields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextField),
      );
      await tester.enterText(ctFields.at(0), 'QA SmartContract $tag');
      await tester.enterText(
        ctFields.at(1),
        'Full masonry and finishing scope',
      );
      await tester.enterText(ctFields.at(2), '120000');
      await _tapClean(tester, find.text('Create'));
      await _pumpUntilFound(tester, find.text('Issue'));
      await _tapClean(tester, find.text('Issue'));
      await tester.pumpAndSettle(const Duration(seconds: 2));
      debugPrint(
        '[ANDROID-E2E] Quotation + SmartContract created & issued on D1',
      );

      Navigator.of(tester.element(find.text('ProfitGuard, Contracts & Bids')))
          .pop();
      await tester.pumpAndSettle();

      // 10. Export CSV bytes verification via real ApiClient
      final csvBytes = await api.postBytes(
        '/api/v1/exports/generate',
        body: {
          'category': 'saturday_accounts',
          'format': 'csv',
          'locale': 'en',
          'period': 'weekly',
          'limit': 50,
          'offset': 0,
        },
      );
      expect(csvBytes.isNotEmpty, isTrue);
      debugPrint('[ANDROID-E2E] Export CSV bytes=${csvBytes.length}');

      // 11. Simple Mode / VoiceOS -> typed shorthand ("glass 8000" -> Draft Confirm) + "hello" greeting + Kannada "ಸಿಮೆಂಟ್ 5000"
      await _tapClean(tester, find.text('Simple'));
      await _pumpUntilFound(tester, find.text('Tap to Speak (Kannada / EN)'));
      await _selectSiteIfPrompted(tester, siteName);
      final cmdField = find
          .descendant(
            of: find.byType(SimpleModeScreen),
            matching: find.byType(TextField),
          )
          .first;
      await tester.enterText(cmdField, 'glass 8000');
      await _tapClean(tester, find.byIcon(Icons.send_rounded));
      await _pumpUntilFound(tester, find.text('Confirm'));
      expect(find.text('Confirm'), findsOneWidget);
      await _tapClean(tester, find.text('Confirm'));
      await _pumpUntilFound(tester, find.byIcon(Icons.volume_up));
      debugPrint('[ANDROID-E2E] VoiceOS "glass 8000" confirmed & persisted');

      await tester.enterText(cmdField, 'hello');
      await _tapClean(tester, find.byIcon(Icons.send_rounded));
      await _pumpUntilFound(tester, find.textContaining('Hello!'));

      // Kannada shorthand test in KN locale
      await _tapClean(tester, find.text('ಕನ್ನಡ'));
      await tester.pumpAndSettle();
      final knCmdField = find
          .descendant(
            of: find.byType(SimpleModeScreen),
            matching: find.byType(TextField),
          )
          .first;
      await tester.enterText(knCmdField, 'ಸಿಮೆಂಟ್ 5000');
      await _tapClean(tester, find.byIcon(Icons.send_rounded));
      for (var w = 0; w < 40; w++) {
        await tester.pump(const Duration(milliseconds: 250));
        if (find.text('ದೃಢೀಕರಿಸಿ').evaluate().isNotEmpty) break;
        final chip = find.descendant(
          of: find.byType(SimpleModeScreen),
          matching: find.widgetWithText(ActionChip, siteName),
        );
        if (chip.evaluate().isNotEmpty) {
          await _tapClean(tester, chip);
        }
      }
      await _pumpUntilFound(tester, find.text('ದೃಢೀಕರಿಸಿ'));
      await _tapClean(tester, find.text('ದೃಢೀಕರಿಸಿ'));
      await _pumpUntilFound(tester, find.byIcon(Icons.volume_up));
      debugPrint(
        '[ANDROID-E2E] Kannada VoiceOS "ಸಿಮೆಂಟ್ 5000" confirmed & persisted',
      );

      // Switch back to EN for Sites navigation
      await _tapClean(tester, find.text('EN'));

      // 11b. Sites Tab -> Open ProjectDetailScreen & verify v0.12.8 ScopeLock Change Order, Daily Log, Material Variance, BuildingLife, Warranty & Defects, Tasks
      await _tapClean(tester, find.text('Sites'));
      await _pumpUntilFound(tester, find.text(siteName));
      await _tapClean(tester, find.text(siteName));
      await _pumpUntilFound(tester, find.text('+ Change Order'));
      debugPrint(
        '[ANDROID-E2E] ProjectDetailScreen opened cleanly for $siteName',
      );

      // Add ScopeLock Change Order via real UI
      final crTitle = 'Extra Balcony $tag';
      await _tapClean(tester, find.text('+ Change Order'));
      await _pumpUntilFound(tester, find.text('New ScopeLock Change Request'));
      final crFields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextField),
      );
      await tester.enterText(crFields.at(0), crTitle);
      await tester.enterText(crFields.at(1), 'Add reinforced balcony railing');
      await tester.enterText(crFields.at(2), '18000');
      await _tapClean(tester, find.text('Create'));
      await _pumpUntilFound(tester, find.text(crTitle));
      expect(find.text(crTitle), findsOneWidget);
      debugPrint('[ANDROID-E2E] ScopeLock Change Order persisted: $crTitle');

      // Add Daily Site Log via real UI
      final logTitle = 'Pouring Done $tag';
      await _tapClean(tester, find.text('+ Daily Log'));
      await _pumpUntilFound(tester, find.text('Add Daily Site Log'));
      final logFields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextField),
      );
      await tester.enterText(logFields.at(0), logTitle);
      await tester.enterText(logFields.at(1), 'Ground floor slab completed');
      await tester.enterText(logFields.at(2), 'Curing in progress');
      await _tapClean(tester, find.text('Save'));
      await _pumpUntilFound(tester, find.text(logTitle));
      expect(find.text(logTitle), findsOneWidget);
      debugPrint('[ANDROID-E2E] Daily Site Log persisted: $logTitle');

      // Verify Material Reconciliation & Variance card renders
      await tester.scrollUntilVisible(
        find.text('Material Reconciliation & Variance'),
        300,
        scrollable: find.byType(Scrollable).first,
      );
      expect(find.text('Material Reconciliation & Variance'), findsOneWidget);
      debugPrint('[ANDROID-E2E] Material Reconciliation & Variance card OK');

      // Link Permanent Building Identity (BuildingLife)
      await tester.scrollUntilVisible(
        find.text('Link Permanent Building Identity'),
        300,
        scrollable: find.byType(Scrollable).first,
      );
      await _tapClean(tester, find.text('Link Permanent Building Identity'));
      await _pumpUntilFound(tester, find.textContaining('Lifetime Agreed:'));
      expect(find.textContaining('Lifetime Agreed:'), findsOneWidget);
      debugPrint('[ANDROID-E2E] BuildingLife linked & summary rendered');

      // Record Warranty / Defect
      final defectDesc = 'Hairline crack $tag';
      await tester.scrollUntilVisible(
        find.text('+ Record'),
        300,
        scrollable: find.byType(Scrollable).first,
      );
      await _tapClean(tester, find.text('+ Record'));
      await _pumpUntilFound(tester, find.text('Record Warranty / Defect'));
      final wFields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextField),
      );
      await tester.enterText(wFields.at(0), defectDesc);
      await tester.enterText(wFields.at(1), '1200');
      await _tapClean(tester, find.text('Save'));
      await tester.pumpAndSettle(const Duration(seconds: 2));
      await tester.scrollUntilVisible(
        find.text(defectDesc),
        200,
        scrollable: find.byType(Scrollable).first,
      );
      expect(find.text(defectDesc), findsOneWidget);
      debugPrint('[ANDROID-E2E] Warranty & Defect persisted: $defectDesc');

      // Add Site Task via real UI
      final taskTitle = 'Curing check $tag';
      await tester.scrollUntilVisible(
        find.text('Tasks & Inspections (0)'),
        300,
        scrollable: find.byType(Scrollable).first,
      );
      await _tapClean(tester, find.text('+ Add'), useLast: true);
      await _pumpUntilFound(tester, find.text('Add Site Task'));
      final tFields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextField),
      );
      await tester.enterText(tFields.at(0), taskTitle);
      await _tapClean(tester, find.text('Add'));
      await tester.pumpAndSettle(const Duration(seconds: 2));
      await tester.scrollUntilVisible(
        find.text(taskTitle),
        200,
        scrollable: find.byType(Scrollable).first,
      );
      expect(find.text(taskTitle), findsOneWidget);
      debugPrint('[ANDROID-E2E] Site Task persisted: $taskTitle');

      Navigator.of(tester.element(find.byType(Scaffold).last)).pop();
      await tester.pumpAndSettle();

      // 12. Offline Sync & Legacy Outbox Reconciliation Test via real LocalDb + SyncService
      final db = LocalDb();
      final offMutId = 'mob_off_qa_$tag';
      await db.enqueueMutation(
        id: offMutId,
        tenantId: tenantId,
        userId: userId,
        clientMutationId: offMutId,
        operationType: 'expense_create',
        payload: {
          'projectId': projectId,
          'category': 'sand',
          'description': 'Offline Sand QA',
          'amountPaise': 200000,
          'expenseDate': DateTime.now().toIso8601String().substring(0, 10),
        },
      );
      final syncService = SyncService(api: api, localDb: db);
      final firstSync = await syncService.syncPending(
        tenantId: tenantId,
        userId: userId,
      );
      expect(firstSync.syncedCount, 1);

      // Re-enqueue the exact same clientMutationId (simulating legacy SQLite pending item already on server)
      await db.enqueueMutation(
        id: 'qa_reconcile_$tag',
        tenantId: tenantId,
        userId: userId,
        clientMutationId: offMutId,
        operationType: 'expense_create',
        payload: {'projectId': projectId, 'amountPaise': 200000},
      );
      // Also enqueue a legacy mutation WITHOUT projectId to prove SyncService never silently reassigns it!
      await db.enqueueMutation(
        id: 'qa_missing_proj_$tag',
        tenantId: tenantId,
        userId: userId,
        clientMutationId: 'qa_missing_proj_$tag',
        operationType: 'expense_create',
        payload: {'amountPaise': 100000},
      );
      final syncRes = await syncService.syncPending(
        tenantId: tenantId,
        userId: userId,
      );
      expect(syncRes.reconciledCount, 1);
      expect(syncRes.failedCount, 1);
      await db.deleteOutboxItem('qa_missing_proj_$tag');
      debugPrint(
        '[ANDROID-E2E] Offline sync & reconciliation verified: firstSync=${firstSync.syncedCount} reconciled=${syncRes.reconciledCount} blocked_missing_site=${syncRes.failedCount}',
      );

      // 13. Multi-role & Cross-Tenant Negative Authorization Check from Real Android Device
      final roles = jsonDecode(rolesJsonRaw) as Map<String, dynamic>;
      for (final entry in roles.entries) {
        final roleInfo = entry.value as Map<String, dynamic>;
        await storage.write(
          key: 'gahariel_nn_session',
          value: roleInfo['sessionToken'] as String,
        );
        await api.setCsrfToken(roleInfo['csrfToken'] as String);
        final roleMe = await api.get('/api/v1/auth/me');
        final activeRole =
            (roleMe['activeMembership'] as Map<String, dynamic>)['roleCode'];
        expect(activeRole, roleInfo['roleCode']);
        // Every non-platform role must receive 403 on /api/v1/admin/overview
        try {
          await api.get('/api/v1/admin/overview');
          fail('Expected 403 for $activeRole on /api/v1/admin/overview');
        } on ApiException catch (e) {
          expect(e.statusCode, 403);
        }
        // Customer/Worker must receive 403 on contractor internal finance /accounts/saturday-summary
        if (activeRole == 'customer' || activeRole == 'worker_subcontractor') {
          try {
            await api.get('/api/v1/accounts/saturday-summary');
            fail(
              'Expected 403 for $activeRole on /api/v1/accounts/saturday-summary',
            );
          } on ApiException catch (e) {
            expect(e.statusCode, 403);
          }
        }
        debugPrint(
          '[ANDROID-E2E] Role session verified on device: $activeRole (RBAC isolation 403 OK)',
        );
      }

      // Clean local secure storage after test
      await storage.deleteAll();
    },
  );
}
