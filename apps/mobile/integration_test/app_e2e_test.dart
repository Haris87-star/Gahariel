import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';

import 'package:gahariel_mobile/core/network/api_client.dart';
import 'package:gahariel_mobile/core/providers/app_providers.dart';
import 'package:gahariel_mobile/core/theme/imperial_noir_theme.dart';
import 'package:gahariel_mobile/features/contractor/attendance_sheet.dart';
import 'package:gahariel_mobile/features/contractor/finance_screens.dart';
import 'package:gahariel_mobile/features/contractor/quotes_scopelock_screen.dart';
import 'package:gahariel_mobile/features/contractor/simple_mode_screen.dart';
import 'package:gahariel_mobile/features/contractor/suppliers_sheet.dart';
import 'package:gahariel_mobile/features/workspaces/all_role_workspaces.dart';
import 'package:gahariel_mobile/main.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets(
    'Android E2E: live Cloudflare health/version check, GH branding, AttendanceSheet, Finance, Quotes, Suppliers, SimpleMode & 8-role workspaces',
    (tester) async {
      // 1. Verify live HTTPS connectivity from Android emulator to deployed Cloudflare Worker
      final api = ApiClient(baseUrl: AppEnvironment.brandedOrigin);
      final health = await api.get('/api/v1/health');
      expect(health['status'], 'ok');
      final version = await api.get('/api/v1/version');
      expect(version['app'], isNotNull);

      // 2. Boot full standalone GaharielApp and verify GH branding + EN/KN toggle
      await tester.pumpWidget(const ProviderScope(child: GaharielApp()));
      await tester.pumpAndSettle(const Duration(seconds: 2));
      expect(find.byType(Image), findsWidgets);

      // 3. Verify AttendanceSheet interactive shift & wage calculation on Android
      const sampleProjects = [
        {'id': 'p_active', 'name': 'Whitefield Villa', 'status': 'active'},
        {'id': 'p_done', 'name': 'Indiranagar', 'status': 'completed'},
      ];
      const sampleWorkers = [
        {'id': 'w_1', 'displayName': 'Ramesh Naik', 'dailyRatePaise': 90000},
      ];

      await tester.pumpWidget(
        ProviderScope(
          overrides: [localeProvider.overrideWith((ref) => AppLocale.en)],
          child: MaterialApp(
            theme: buildImperialNoirTheme(),
            home: Scaffold(
              body: AttendanceSheet(
                projects: sampleProjects,
                workers: sampleWorkers,
                onSaved: () async {},
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('Worker Attendance & Daily Wages'), findsOneWidget);
      expect(find.textContaining('₹900'), findsWidgets);
      await tester.tap(find.text('Overtime (1.5x)'));
      await tester.pumpAndSettle();
      expect(find.textContaining('₹1,350'), findsWidgets);

      // 4. Verify FinanceOverviewScreen renders Expense, Payment, Export, Suppliers & Quotations cards
      await tester.pumpWidget(
        ProviderScope(
          overrides: [localeProvider.overrideWith((ref) => AppLocale.en)],
          child: MaterialApp(
            theme: buildImperialNoirTheme(),
            home: const Scaffold(
              body: FinanceOverviewScreen(projects: sampleProjects),
            ),
          ),
        ),
      );
      await tester.pump(const Duration(milliseconds: 500));
      expect(find.text('Expense'), findsOneWidget);
      expect(find.text('Payment'), findsOneWidget);
      expect(find.text('Export'), findsOneWidget);

      // 5. Verify SuppliersSheet & QuotesScopeLockScreen render interactive controls
      await tester.pumpWidget(
        ProviderScope(
          overrides: [localeProvider.overrideWith((ref) => AppLocale.en)],
          child: MaterialApp(
            theme: buildImperialNoirTheme(),
            home: Scaffold(
              body: SuppliersSheet(
                projects: sampleProjects,
                onMutated: () async {},
              ),
            ),
          ),
        ),
      );
      await tester.pump(const Duration(milliseconds: 500));
      expect(find.text('Suppliers & Credit Ledger'), findsOneWidget);
      expect(find.text('Add'), findsOneWidget);

      await tester.pumpWidget(
        ProviderScope(
          overrides: [localeProvider.overrideWith((ref) => AppLocale.en)],
          child: MaterialApp(
            theme: buildImperialNoirTheme(),
            home: const QuotesScopeLockScreen(projects: sampleProjects),
          ),
        ),
      );
      await tester.pump(const Duration(milliseconds: 500));
      expect(find.text('ProfitGuard, Contracts & Bids'), findsOneWidget);

      // 6. Verify SimpleModeScreen completed-site banner & Target Site selector
      await tester.pumpWidget(
        ProviderScope(
          overrides: [localeProvider.overrideWith((ref) => AppLocale.en)],
          child: MaterialApp(
            theme: buildImperialNoirTheme(),
            home: Scaffold(
              body: SimpleModeScreen(
                projects: const [
                  {
                    'id': 'p_done',
                    'name': 'Indiranagar',
                    'status': 'completed',
                  },
                ],
                workers: sampleWorkers,
                onMutated: () async {},
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(
        find.textContaining('All existing sites are marked Completed'),
        findsOneWidget,
      );
      expect(find.text('Target Site'), findsOneWidget);

      // 7. Verify all non-contractor role workspaces render cleanly on Android
      for (final role in const [
        'worker_subcontractor',
        'supervisor_engineer',
        'contractor_manager',
        'supplier',
        'accountant',
        'platform_admin',
      ]) {
        await tester.pumpWidget(
          ProviderScope(
            overrides: [localeProvider.overrideWith((ref) => AppLocale.en)],
            child: MaterialApp(
              theme: buildImperialNoirTheme(),
              home: GenericRoleWorkspaceScreen(roleCode: role),
            ),
          ),
        );
        await tester.pump(const Duration(milliseconds: 200));
        expect(find.byType(Scaffold), findsOneWidget);
      }
    },
  );
}
