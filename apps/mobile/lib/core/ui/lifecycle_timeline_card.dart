import 'package:material_ui/material_ui.dart';

import '../i18n/app_strings.dart';
import '../theme/gahariel_theme.dart';

/// Genuine-data native construction lifecycle stage visualizer matching the web
/// `LifecycleTimeline` in Imperial Noir. Respects system reduced-motion.
class LifecycleTimelineCard extends StatelessWidget {
  const LifecycleTimelineCard({
    super.key,
    required this.locale,
    required this.projectStatus,
    required this.progressPercent,
    required this.hasMilestones,
  });

  final AppLocale locale;
  final String projectStatus;
  final int progressPercent;
  final bool hasMilestones;

  @override
  Widget build(BuildContext context) {
    final isKn = locale == AppLocale.kn;
    final cs = Theme.of(context).colorScheme;
    final disableAnimations =
        MediaQuery.maybeDisableAnimationsOf(context) ?? false;

    final statusLower = projectStatus.toLowerCase();
    final stageIndex = statusLower == 'completed'
        ? 3
        : statusLower == 'active'
        ? (hasMilestones && progressPercent >= 80 ? 2 : 1)
        : 0;

    final stages = [
      (en: 'Scope & Agreement', kn: 'ಅಂದಾಜು ಮತ್ತು ಒಪ್ಪಂದ'),
      (en: 'Active Construction', kn: 'ನಿರ್ಮಾಣ ಕಾರ್ಯ'),
      (en: 'Inspection & Handover', kn: 'ಪರಿಶೀಲನೆ ಮತ್ತು ಹಸ್ತಾಂತರ'),
      (en: 'BuildingLife Passport', kn: 'ಕಟ್ಟಡ ಪಾಸ್‌ಪೋರ್ಟ್'),
    ];

    final fillFraction = (stageIndex + 1) / stages.length;

    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: context.gTokens.surfaceRaised,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(
          color: context.gTokens.accent.withValues(alpha: 0.28),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                isKn ? 'ನಿರ್ಮಾಣ ಹಂತದ ನಕ್ಷೆ' : 'CONSTRUCTION LIFECYCLE',
                style: TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w700,
                  letterSpacing: 1.4,
                  color: context.gTokens.accent,
                ),
              ),
              Text(
                hasMilestones
                    ? '$progressPercent%'
                    : (isKn ? 'ಹಂತಗಳು ಬಾಕಿ' : 'Awaiting milestones'),
                style: TextStyle(
                  fontSize: 11.5,
                  fontWeight: FontWeight.w700,
                  color: cs.onSurface,
                  fontFeatures: const [FontFeature.tabularFigures()],
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          ClipRRect(
            borderRadius: BorderRadius.circular(4),
            child: Container(
              height: 6,
              width: double.infinity,
              color: cs.onSurface.withValues(alpha: 0.08),
              alignment: Alignment.centerLeft,
              child: AnimatedFractionallySizedBox(
                duration: disableAnimations
                    ? Duration.zero
                    : const Duration(milliseconds: 420),
                curve: Curves.easeOutCubic,
                widthFactor: fillFraction.clamp(0.1, 1.0),
                child: Container(color: context.gTokens.accent),
              ),
            ),
          ),
          const SizedBox(height: 12),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (var i = 0; i < stages.length; i++)
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 7,
                  ),
                  decoration: BoxDecoration(
                    color: i == stageIndex
                        ? context.gTokens.accent.withValues(alpha: 0.16)
                        : cs.onSurface.withValues(alpha: 0.04),
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(
                      color: i == stageIndex
                          ? context.gTokens.accent
                          : i < stageIndex
                          ? ImperialNoirColors.verifiedGreen.withValues(
                              alpha: 0.5,
                            )
                          : cs.onSurface.withValues(alpha: 0.12),
                    ),
                  ),
                  child: Text(
                    '0${i + 1} ${isKn ? stages[i].kn : stages[i].en}',
                    style: TextStyle(
                      fontSize: 11.5,
                      fontWeight: i == stageIndex
                          ? FontWeight.w700
                          : FontWeight.w500,
                      color: cs.onSurface,
                    ),
                  ),
                ),
            ],
          ),
        ],
      ),
    );
  }
}
