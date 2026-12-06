import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/i18n/app_strings.dart';
import '../../core/providers/app_providers.dart';
import '../../core/theme/imperial_noir_theme.dart';

class WorkspaceHubScreen extends ConsumerWidget {
  const WorkspaceHubScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final auth = ref.watch(authControllerProvider);
    final locale = ref.watch(localeProvider);
    final isOnline = ref.watch(isOnlineProvider).valueOrNull ?? true;
    final isKn = locale == AppLocale.kn;
    final active = auth.activeMembership;

    if (auth.isLoading) {
      return const Scaffold(body: Center(child: CircularProgressIndicator()));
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
          Icon(
            isOnline ? Icons.cloud_done_outlined : Icons.cloud_off_outlined,
            color: isOnline
                ? ImperialNoirColors.verifiedGreen
                : ImperialNoirColors.attentionAmber,
          ),
          const SizedBox(width: 8),
          TextButton(
            onPressed: () => ref.read(localeProvider.notifier).state = isKn
                ? AppLocale.en
                : AppLocale.kn,
            child: Text(
              isKn ? 'EN' : 'ಕನ್ನಡ',
              style: const TextStyle(color: ImperialNoirColors.champagneGold),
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
            icon: const Icon(Icons.logout),
          ),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    auth.user?.displayName ?? '',
                    style: Theme.of(context).textTheme.titleLarge?.copyWith(
                      color: Theme.of(context).colorScheme.onSurface,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    '${active?.tenantName ?? ''} · ${humanizeStatus(active?.roleCode ?? '', locale)}',
                    style: TextStyle(
                      color: Theme.of(context).colorScheme.primary,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 12),
          if (auth.memberships.length > 1) ...[
            Text(
              isKn ? 'ವ್ಯಾಪಾರ ಬದಲಾಯಿಸಿ' : 'Switch Business Workspace',
              style: const TextStyle(
                color: ImperialNoirColors.platinumGrey,
                fontWeight: FontWeight.w600,
              ),
            ),
            const SizedBox(height: 8),
            ...auth.memberships.map(
              (m) => Card(
                child: ListTile(
                  title: Text(m.tenantName),
                  subtitle: Text(m.roleCode),
                  trailing: m.tenantId == active?.tenantId
                      ? const Icon(
                          Icons.check_circle,
                          color: ImperialNoirColors.verifiedGreen,
                        )
                      : null,
                  onTap: () => ref
                      .read(authControllerProvider.notifier)
                      .switchWorkspace(m.tenantId),
                ),
              ),
            ),
          ],
          const SizedBox(height: 16),
          ElevatedButton.icon(
            onPressed: () {
              final role = active?.roleCode ?? 'contractor_owner';
              final target = switch (role) {
                'customer' => '/app/customer',
                'worker_subcontractor' => '/app/worker',
                'supervisor_engineer' => '/app/supervisor',
                'supplier' => '/app/supplier',
                'accountant' => '/app/accountant',
                'platform_admin' => '/app/admin',
                _ => '/app/contractor',
              };
              context.go(target);
            },
            icon: const Icon(Icons.engineering),
            label: Text(
              isKn ? 'ಕಾರ್ಯಕ್ಷೇತ್ರ ತೆರೆಯಿರಿ' : 'Open Authorized Workspace',
            ),
          ),
          const SizedBox(height: 12),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              OutlinedButton.icon(
                onPressed: () => context.push('/app/notifications'),
                icon: const Icon(Icons.notifications_outlined),
                label: Text(isKn ? 'ಸೂಚನೆಗಳು' : 'Notifications'),
              ),
              OutlinedButton.icon(
                onPressed: () => context.push('/app/security'),
                icon: const Icon(Icons.security),
                label: Text(isKn ? 'ಭದ್ರತೆ' : 'Security'),
              ),
              OutlinedButton.icon(
                onPressed: () => context.push('/app/commercial-privacy'),
                icon: const Icon(Icons.policy_outlined),
                label: Text(isKn ? 'ಚಂದಾದಾರಿಕೆ / ಗೌಪ್ಯತೆ' : 'Plan & Privacy'),
              ),
              OutlinedButton.icon(
                onPressed: () => context.push('/app/contractor/quotes'),
                icon: const Icon(Icons.analytics_outlined),
                label: Text(
                  isKn ? 'ProfitGuard / ಒಪ್ಪಂದ' : 'ProfitGuard & Bids',
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
