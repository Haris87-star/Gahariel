import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../i18n/app_strings.dart';
import '../providers/app_providers.dart';
import '../theme/gahariel_theme.dart';

/// Compact, accessible Dark / Light / System Default theme selector.
class GaharielThemeModeButton extends ConsumerWidget {
  const GaharielThemeModeButton({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final mode = ref.watch(themeModeProvider);
    final isKn = ref.watch(localeProvider) == AppLocale.kn;
    final tokens = context.gTokens;

    final icon = switch (mode) {
      ThemeMode.dark => Icons.dark_mode_outlined,
      ThemeMode.light => Icons.light_mode_outlined,
      ThemeMode.system => Icons.brightness_auto_outlined,
    };

    return PopupMenuButton<ThemeMode>(
      tooltip: isKn ? 'ಥೀಮ್ ಆಯ್ಕೆ' : 'Appearance',
      icon: Icon(icon, color: tokens.accent, size: 21),
      initialValue: mode,
      onSelected: (selected) {
        ref.read(themeModeProvider.notifier).setMode(selected);
      },
      itemBuilder: (ctx) => [
        _item(
          ctx,
          ThemeMode.dark,
          Icons.dark_mode_outlined,
          isKn ? 'ಡಾರ್ಕ್ (Imperial Noir)' : 'Dark (Imperial Noir)',
          mode == ThemeMode.dark,
        ),
        _item(
          ctx,
          ThemeMode.light,
          Icons.light_mode_outlined,
          isKn ? 'ಲೈಟ್ (Architectural Ivory)' : 'Light (Architectural Ivory)',
          mode == ThemeMode.light,
        ),
        _item(
          ctx,
          ThemeMode.system,
          Icons.brightness_auto_outlined,
          isKn ? 'ಫೋನ್ ಸೆಟ್ಟಿಂಗ್ (System)' : 'System Default',
          mode == ThemeMode.system,
        ),
      ],
    );
  }

  PopupMenuItem<ThemeMode> _item(
    BuildContext context,
    ThemeMode value,
    IconData icon,
    String label,
    bool selected,
  ) {
    final tokens = context.gTokens;
    return PopupMenuItem<ThemeMode>(
      value: value,
      child: Row(
        children: [
          Icon(
            icon,
            size: 18,
            color: selected ? tokens.accent : tokens.textSecondary,
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              label,
              style: TextStyle(
                fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
                color: selected ? tokens.accent : tokens.textPrimary,
              ),
            ),
          ),
          if (selected) Icon(Icons.check, size: 16, color: tokens.accent),
        ],
      ),
    );
  }
}
