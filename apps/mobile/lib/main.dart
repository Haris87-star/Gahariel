import 'package:cupertino_ui/cupertino_ui.dart' show GlobalCupertinoLocalizations;
import 'package:flutter_localizations/flutter_localizations.dart'
    show GlobalWidgetsLocalizations;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import 'core/i18n/app_strings.dart';
import 'core/providers/app_providers.dart';
import 'core/theme/gahariel_theme.dart';
import 'features/auth/auth_screens.dart';
import 'features/contractor/project_detail_screen.dart';
import 'features/contractor/quotes_scopelock_screen.dart';
import 'features/contractor/team_access_screen.dart';
import 'features/settings/utility_screens.dart';
import 'features/workspaces/all_role_workspaces.dart';
import 'features/workspaces/contractor_workspace.dart';
import 'features/workspaces/role_shell.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const ProviderScope(child: GaharielApp()));
}

final _routerProvider = Provider<GoRouter>((ref) {
  return GoRouter(
    initialLocation: '/app',
    routes: [
      GoRoute(path: '/login', builder: (_, _) => const LoginScreen()),
      GoRoute(path: '/register', builder: (_, _) => const RegisterScreen()),
      GoRoute(path: '/recover', builder: (_, _) => const RecoverScreen()),
      GoRoute(path: '/app', builder: (_, _) => const WorkspaceHubScreen()),
      GoRoute(
        path: '/app/contractor',
        builder: (_, _) => const ContractorWorkspaceScreen(),
      ),
      GoRoute(
        path: '/app/contractor/projects/:projectId',
        builder: (_, state) => ProjectDetailScreen(
          projectId: state.pathParameters['projectId'] ?? '',
        ),
      ),
      GoRoute(
        path: '/app/contractor/quotes',
        builder: (_, _) => const QuotesScopeLockScreen(),
      ),
      GoRoute(
        path: '/app/contractor/team',
        builder: (_, state) => TeamAccessScreen(
          initialProjectId: state.uri.queryParameters['projectId'],
        ),
      ),
      GoRoute(
        path: '/app/notifications',
        builder: (_, _) => const NotificationsScreen(),
      ),
      GoRoute(
        path: '/app/security',
        builder: (_, _) => const SecuritySettingsScreen(),
      ),
      GoRoute(
        path: '/app/commercial-privacy',
        builder: (_, _) => const CommercialPrivacyScreen(),
      ),
      GoRoute(
        path: '/invite',
        builder: (_, _) => const InviteTokenEntryScreen(),
      ),
      GoRoute(
        path: '/invite/:token',
        builder: (_, state) =>
            InviteAcceptScreen(token: state.pathParameters['token'] ?? ''),
      ),
      GoRoute(
        path: '/app/customer',
        builder: (_, _) => const CustomerWorkspaceScreen(),
      ),
      GoRoute(
        path: '/app/worker',
        builder: (_, _) =>
            const GenericRoleWorkspaceScreen(roleCode: 'worker_subcontractor'),
      ),
      GoRoute(
        path: '/app/supervisor',
        builder: (_, _) =>
            const GenericRoleWorkspaceScreen(roleCode: 'supervisor_engineer'),
      ),
      GoRoute(
        path: '/app/supplier',
        builder: (_, _) =>
            const GenericRoleWorkspaceScreen(roleCode: 'supplier'),
      ),
      GoRoute(
        path: '/app/accountant',
        builder: (_, _) =>
            const GenericRoleWorkspaceScreen(roleCode: 'accountant'),
      ),
      GoRoute(
        path: '/app/admin',
        builder: (_, _) =>
            const GenericRoleWorkspaceScreen(roleCode: 'platform_admin'),
      ),
    ],
  );
});

class GaharielApp extends ConsumerWidget {
  const GaharielApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final locale = ref.watch(localeProvider);
    final highContrast = ref.watch(highContrastProvider);
    final themeMode = ref.watch(themeModeProvider);
    final router = ref.watch(_routerProvider);

    return MaterialApp.router(
      title: locale == AppLocale.kn ? 'ಗಹಾರಿಯೆಲ್' : 'Gahariel',
      debugShowCheckedModeBanner: false,
      theme: buildGaharielTheme(
        brightness: Brightness.light,
        highContrast: highContrast,
      ),
      darkTheme: buildGaharielTheme(
        brightness: Brightness.dark,
        highContrast: highContrast,
      ),
      themeMode: themeMode,
      locale: Locale(locale == AppLocale.kn ? 'kn' : 'en'),
      supportedLocales: const [Locale('kn'), Locale('en')],
      localizationsDelegates: const [
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
      ],
      routerConfig: router,
    );
  }
}
