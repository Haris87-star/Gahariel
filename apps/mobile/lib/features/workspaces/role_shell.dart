import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/auth/auth_helpers.dart';
import '../../core/i18n/app_strings.dart';
import '../../core/providers/app_providers.dart';
import '../../core/theme/gahariel_theme.dart';
import '../../core/ui/reference_b_dossier.dart';
import '../../core/ui/theme_mode_button.dart';

class WorkspaceHubScreen extends ConsumerWidget {
  const WorkspaceHubScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final auth = ref.watch(authControllerProvider);
    final locale = ref.watch(localeProvider);
    final isOnline = ref.watch(isOnlineProvider).valueOrNull ?? true;
    final isKn = locale == AppLocale.kn;
    final active = auth.activeMembership;
    final tokens = context.gTokens;
    final tt = Theme.of(context).textTheme;

    if (auth.isLoading) {
      return const Scaffold(body: SunlitEcosystemBackdrop(child: Center(child: CircularProgressIndicator())));
    }

    if (!auth.isAuthenticated) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (context.mounted) context.go('/login');
      });
      return const Scaffold(body: SizedBox.shrink());
    }

    return Scaffold(
      appBar: AppBar(
        title: Text(active?.tenantName ?? (isKn ? 'ಗಹಾರಿಯೆಲ್' : 'Gahariel')),
        actions: [
          Padding(
            padding: const EdgeInsets.only(right: 2),
            child: Icon(
              isOnline ? Icons.cloud_done_outlined : Icons.cloud_off_outlined,
              size: 19,
              color: isOnline ? tokens.success : tokens.warning,
            ),
          ),
          const GaharielThemeModeButton(),
          TextButton(
            onPressed: () => ref.read(localeProvider.notifier).state = isKn
                ? AppLocale.en
                : AppLocale.kn,
            child: Text(
              isKn ? 'EN' : 'ಕನ್ನಡ',
              style: TextStyle(
                color: tokens.accent,
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
          IconButton(
            tooltip: isKn ? 'ಲಾಗ್ ಔಟ್' : 'Sign Out',
            onPressed: () async {
              final pending = await ref
                  .read(authControllerProvider.notifier)
                  .pendingOutboxCount();
              if (!context.mounted) return;
              if (pending > 0) {
                final proceed = await showDialog<bool>(
                  context: context,
                  builder: (ctx) => AlertDialog(
                    title: Text(
                      isKn ? 'ಸಿಂಕ್ ಆಗದ ದಾಖಲೆಗಳಿವೆ' : 'Unsynced Offline Drafts',
                    ),
                    content: Text(
                      isKn
                          ? '$pending ದಾಖಲೆಗಳು ಇನ್ನೂ ಸರ್ವರ್‌ಗೆ ಸಿಂಕ್ ಆಗಿಲ್ಲ. ಲಾಗ್ ಔಟ್ ಮಾಡಿದರೆ ಅವು ಅಳಿಸಿಹೋಗುತ್ತವೆ.'
                          : '$pending offline mutation(s) have not synced yet. Signing out will clear local data.',
                    ),
                    actions: [
                      TextButton(
                        onPressed: () => Navigator.pop(ctx, false),
                        child: Text(isKn ? 'ರದ್ದು' : 'Cancel'),
                      ),
                      ElevatedButton(
                        onPressed: () => Navigator.pop(ctx, true),
                        child: Text(isKn ? 'ಲಾಗ್ ಔಟ್' : 'Sign Out Anyway'),
                      ),
                    ],
                  ),
                );
                if (proceed != true) return;
              }
              await ref.read(authControllerProvider.notifier).logout();
              if (context.mounted) context.go('/login');
            },
            icon: Icon(Icons.logout, size: 20, color: tokens.textPrimary),
          ),
        ],
      ),
      body: SunlitEcosystemBackdrop(child: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(20, 12, 20, 28),
          children: [
            if (auth.isOfflineUnverified) ...[
              Container(
                margin: const EdgeInsets.only(bottom: 14),
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                decoration: BoxDecoration(
                  color: tokens.warning.withValues(alpha: 0.12),
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(
                    color: tokens.warning.withValues(alpha: 0.5),
                  ),
                ),
                child: Row(
                  children: [
                    Icon(Icons.wifi_off_rounded, size: 18, color: tokens.warning),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Text(
                        isKn
                            ? 'ಆಫ್‌ಲೈನ್ ಮೋಡ್: ಉಳಿಸಿದ ಮಾಹಿತಿಯನ್ನು ಮಾತ್ರ ತೋರಿಸಲಾಗುತ್ತಿದೆ. ಬದಲಾವಣೆಗಳಿಗೆ ಇಂಟರ್ನೆಟ್‌ಗೆ ಮರುಸಂಪರ್ಕಿಸಿ.'
                            : 'Offline mode: showing saved workspace (read-only). Reconnect to make changes.',
                        style: tt.bodySmall?.copyWith(color: tokens.textPrimary),
                      ),
                    ),
                  ],
                ),
              ),
            ],
            Text(
              (isKn ? 'ಕಾರ್ಯಕ್ಷೇತ್ರ' : 'WORKSPACE').toUpperCase(),
              style: tt.labelSmall?.copyWith(color: tokens.accent),
            ),
            const SizedBox(height: 6),
            Text(
              auth.user?.displayName ?? '',
              style: tt.headlineMedium?.copyWith(color: tokens.textPrimary),
            ),
            const SizedBox(height: 4),
            Text(
              '${active?.tenantName ?? ''} · ${humanizeStatus(active?.roleCode ?? '', locale)}',
              style: tt.bodyMedium?.copyWith(
                color: tokens.textSecondary,
                fontWeight: FontWeight.w500,
              ),
            ),
            const SizedBox(height: 16),
            ReferenceBProjectBanner(
              imageAsset: 'assets/images/site-structure.jpg',
              code: isKn ? 'ಗಹಾರಿಯೆಲ್ ಪರಿಸರ ವ್ಯವಸ್ಥೆ' : 'GAHARIEL ECOSYSTEM',
              title: active?.tenantName ?? (isKn ? 'ಗಹಾರಿಯೆಲ್' : 'Gahariel'),
              subtitle: humanizeStatus(active?.roleCode ?? '', locale),
              actionLabel: isKn ? 'ಕಾರ್ಯಕ್ಷೇತ್ರ' : 'Open',
              onTap: () => context.go(routeForRoleCode(active?.roleCode)),
            ),
            const SizedBox(height: 16),
            ElevatedButton.icon(
              onPressed: () => context.go(routeForRoleCode(active?.roleCode)),
              icon: const Icon(Icons.arrow_forward_rounded, size: 19),
              label: Text(
                isKn ? 'ಕಾರ್ಯಕ್ಷೇತ್ರ ತೆರೆಯಿರಿ' : 'Open Authorized Workspace',
              ),
            ),
            const SizedBox(height: 24),
            Divider(color: tokens.hairline),
            _HubRow(
              index: '01',
              icon: Icons.analytics_outlined,
              title: isKn ? 'ProfitGuard ಮತ್ತು ಒಪ್ಪಂದ' : 'ProfitGuard & Bids',
              subtitle: isKn
                  ? 'ಕೊಟೇಷನ್, ScopeLock ಮತ್ತು ಲಾಭ ವಿಶ್ಲೇಷಣೆ'
                  : 'Quotations, ScopeLock, and margin tracking',
              onTap: () => context.push('/app/contractor/quotes'),
            ),
            Divider(color: tokens.hairline),
            _HubRow(
              index: '02',
              icon: Icons.notifications_outlined,
              title: isKn ? 'ಸೂಚನೆಗಳು' : 'Notifications',
              subtitle: isKn
                  ? 'ಸೈಟ್ ಎಚ್ಚರಿಕೆಗಳು ಮತ್ತು ಅನುಮೋದನೆಗಳು'
                  : 'Site alerts, approvals, and workflow updates',
              onTap: () => context.push('/app/notifications'),
            ),
            Divider(color: tokens.hairline),
            _HubRow(
              index: '03',
              icon: Icons.security_outlined,
              title: isKn ? 'ಭದ್ರತೆ ಮತ್ತು ಪಾಸ್‌ಕೀ' : 'Security & Passkeys',
              subtitle: isKn
                  ? 'ಸಾಧನ ಪಾಸ್‌ಕೀಗಳು ಮತ್ತು ಖಾತೆ ರಕ್ಷಣೆ'
                  : 'Enrolled passkeys and device protection',
              onTap: () => context.push('/app/security'),
            ),
            Divider(color: tokens.hairline),
            _HubRow(
              index: '04',
              icon: Icons.policy_outlined,
              title: isKn ? 'ಚಂದಾದಾರಿಕೆ ಮತ್ತು ಗೌಪ್ಯತೆ' : 'Plan & Privacy',
              subtitle: isKn
                  ? '30-ದಿನದ ಪ್ರಯೋಗ ಮತ್ತು 12 ದ್ವಿಭಾಷಾ ನೀತಿಗಳು'
                  : 'Subscription entitlements and bilingual policies',
              onTap: () => context.push('/app/commercial-privacy'),
            ),
            Divider(color: tokens.hairline),
            if (auth.memberships.length > 1) ...[
              const SizedBox(height: 24),
              Text(
                isKn ? 'ವ್ಯಾಪಾರ ಬದಲಾಯಿಸಿ' : 'SWITCH BUSINESS',
                style: tt.labelSmall?.copyWith(color: tokens.textSecondary),
              ),
              const SizedBox(height: 8),
              ...auth.memberships.map(
                (m) => Container(
                  margin: const EdgeInsets.only(bottom: 8),
                  decoration: BoxDecoration(
                    color: tokens.surfaceRaised,
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(
                      color: m.tenantId == active?.tenantId
                          ? tokens.accent
                          : tokens.hairline,
                    ),
                  ),
                  child: ListTile(
                    title: Text(
                      m.tenantName,
                      style: tt.titleSmall?.copyWith(color: tokens.textPrimary),
                    ),
                    subtitle: Text(
                      humanizeStatus(m.roleCode, locale),
                      style: tt.bodySmall?.copyWith(
                        color: tokens.textSecondary,
                      ),
                    ),
                    trailing: m.tenantId == active?.tenantId
                        ? Icon(Icons.check_circle, color: tokens.success)
                        : null,
                    onTap: () => ref
                        .read(authControllerProvider.notifier)
                        .switchWorkspace(m.tenantId),
                  ),
                ),
              ),
            ],
          ],
        ),
      )),
    );
  }
}

class _HubRow extends StatelessWidget {
  const _HubRow({
    required this.index,
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.onTap,
  });

  final String index;
  final IconData icon;
  final String title;
  final String subtitle;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final tokens = context.gTokens;
    final tt = Theme.of(context).textTheme;
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 15),
        child: Row(
          children: [
            SizedBox(
              width: 28,
              child: Text(
                index,
                style: tt.bodySmall?.copyWith(
                  color: tokens.accent,
                  fontWeight: FontWeight.w700,
                  fontFeatures: const [FontFeature.tabularFigures()],
                ),
              ),
            ),
            Icon(icon, size: 20, color: tokens.textSecondary),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: tt.titleMedium?.copyWith(color: tokens.textPrimary),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    subtitle,
                    style: tt.bodySmall?.copyWith(color: tokens.textSecondary),
                  ),
                ],
              ),
            ),
            Icon(
              Icons.chevron_right_rounded,
              color: tokens.textSecondary,
              size: 20,
            ),
          ],
        ),
      ),
    );
  }
}

class RoleShell extends StatelessWidget {
  const RoleShell({
    super.key,
    required this.child,
    this.roleCode,
    this.onMicPressed,
    this.micLabel,
  });

  final Widget child;
  final String? roleCode;
  final VoidCallback? onMicPressed;
  final String? micLabel;

  static bool supportsGlobalMic(String? roleCode) =>
      roleCode == 'contractor_owner' ||
      roleCode == 'contractor_manager' ||
      roleCode == 'supervisor_engineer';

  @override
  Widget build(BuildContext context) {
    if (!supportsGlobalMic(roleCode) || onMicPressed == null) {
      return child;
    }
    final tokens = context.gTokens;
    return Stack(
      children: [
        child,
        Positioned(
          right: 16,
          bottom: 16,
          child: FloatingActionButton.extended(
            heroTag: 'global_voice_mic_fab',
            onPressed: onMicPressed,
            backgroundColor: tokens.accent,
            foregroundColor: tokens.accentForeground,
            icon: const Icon(Icons.mic_rounded),
            label: Text(micLabel ?? 'Voice'),
          ),
        ),
      ],
    );
  }
}
