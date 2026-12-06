import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:gahariel_mobile/core/i18n/app_strings.dart';
import 'package:gahariel_mobile/core/network/api_client.dart';
import 'package:gahariel_mobile/core/theme/imperial_noir_theme.dart';
import 'package:gahariel_mobile/features/auth/auth_screens.dart';
import 'package:gahariel_mobile/features/contractor/simple_mode_screen.dart';

void main() {
  test('Construction trade catalogue includes all 27 trades and preserves steel_fixer', () {
    expect(kConstructionTrades.length, 27);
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

  test(
    'ApiEnvironment preserves stagingOrigin while brandedOrigin is centralized',
    () {
      expect(AppEnvironment.defaultBaseUrl, AppEnvironment.stagingOrigin);
      expect(
        AppEnvironment.brandedOrigin,
        'https://gahariel.gahariel-api.workers.dev',
      );
    },
  );

  test(
    'ApiEnvironment preserves stagingOrigin while brandedOrigin is centralized',
    () {
      expect(AppEnvironment.defaultBaseUrl, AppEnvironment.stagingOrigin);
      expect(
        AppEnvironment.brandedOrigin,
        'https://gahariel.gahariel-api.workers.dev',
      );
    },
  );

  testWidgets(
    'LoginScreen renders Imperial Noir passkey sign-in in Kannada & English',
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
      await tester.tap(find.text('EN'));
      await tester.pumpAndSettle();
      expect(find.text('Sign in with Passkey'), findsOneWidget);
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
}
