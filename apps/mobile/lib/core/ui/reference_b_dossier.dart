import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import '../theme/gahariel_theme.dart';

/// Native Reference B architectural construction-site banner card.
class ReferenceBProjectBanner extends StatelessWidget {
  const ReferenceBProjectBanner({
    super.key,
    required this.title,
    required this.subtitle,
    required this.code,
    required this.actionLabel,
    required this.onTap,
    this.imageAsset = 'assets/images/site-structure.jpg',
    this.backgroundWidget,
    this.showDefaultPhoto = true,
  });

  final String title;
  final String subtitle;
  final String code;
  final String actionLabel;
  final VoidCallback onTap;
  final String imageAsset;
  final Widget? backgroundWidget;
  final bool showDefaultPhoto;

  @override
  Widget build(BuildContext context) {
    final tokens = context.gTokens;
    final hasPhoto = backgroundWidget != null || showDefaultPhoto;
    final surface = hasPhoto ? const Color(0xFF1A1B1F) : tokens.surfaceRaised;
    final codeColor = hasPhoto ? ImperialNoirColors.brushedBronze : tokens.accent;
    final titleColor = hasPhoto ? ImperialNoirColors.pearlIvory : tokens.textPrimary;
    final subtitleColor =
        hasPhoto ? ImperialNoirColors.platinumGrey : tokens.textSecondary;
    return Material(
      color: surface,
      borderRadius: BorderRadius.circular(14),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Container(
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(14),
            border: Border.all(
              color: ImperialNoirColors.brushedBronze.withValues(alpha: 0.35),
            ),
          ),
          child: Stack(
            children: [
              if (backgroundWidget != null)
                Positioned.fill(
                  child: Opacity(opacity: 0.56, child: backgroundWidget!),
                )
              else if (showDefaultPhoto)
                Positioned.fill(
                  child: Opacity(
                    opacity: 0.42,
                    child: Image.asset(imageAsset, fit: BoxFit.cover),
                  ),
                ),
              if (hasPhoto)
                Positioned.fill(
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      gradient: LinearGradient(
                        begin: Alignment.topCenter,
                        end: Alignment.bottomCenter,
                        colors: [
                          surface.withValues(alpha: 0.35),
                          surface.withValues(alpha: 0.88),
                          surface,
                        ],
                      ),
                    ),
                  ),
                ),
              Padding(
                padding: EdgeInsets.fromLTRB(16, hasPhoto ? 48 : 18, 16, 16),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          if (code.isNotEmpty)
                            Text(
                              code,
                              style: TextStyle(
                                fontSize: 11,
                                fontWeight: FontWeight.w700,
                                letterSpacing: 1.2,
                                color: codeColor,
                              ),
                            ),
                          const SizedBox(height: 2),
                          Text(
                            title,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              fontSize: 20,
                              fontWeight: FontWeight.w700,
                              color: titleColor,
                            ),
                          ),
                          if (subtitle.isNotEmpty) ...[
                            const SizedBox(height: 2),
                            Text(
                              subtitle,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                fontSize: 12.5,
                                color: subtitleColor,
                              ),
                            ),
                          ],
                        ],
                      ),
                    ),
                    const SizedBox(width: 12),
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 8,
                      ),
                      decoration: BoxDecoration(
                        color: ImperialNoirColors.brushedBronze,
                        borderRadius: BorderRadius.circular(20),
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(
                            actionLabel,
                            style: const TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w700,
                              color: SunlitColors.alabaster,
                            ),
                          ),
                          const SizedBox(width: 4),
                          const Icon(
                            Icons.arrow_forward_rounded,
                            size: 14,
                            color: SunlitColors.alabaster,
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Native circular progress ring in Brushed Bronze (#C6A477).
class DossierProgressRing extends StatelessWidget {
  const DossierProgressRing({super.key, required this.percent, this.size = 64});

  final int percent;
  final double size;

  @override
  Widget build(BuildContext context) {
    final clamped = percent.clamp(0, 100);
    final cs = Theme.of(context).colorScheme;
    return SizedBox(
      width: size,
      height: size,
      child: CustomPaint(
        painter: _RingPainter(
          fraction: clamped / 100,
          trackColor: cs.onSurface.withValues(alpha: 0.14),
          fillColor: ImperialNoirColors.brushedBronze,
        ),
        child: Center(
          child: Text(
            '$clamped%',
            style: TextStyle(
              fontSize: 14,
              fontWeight: FontWeight.w700,
              color: cs.onSurface,
              fontFeatures: const [FontFeature.tabularFigures()],
            ),
          ),
        ),
      ),
    );
  }
}

class _RingPainter extends CustomPainter {
  const _RingPainter({
    required this.fraction,
    required this.trackColor,
    required this.fillColor,
  });

  final double fraction;
  final Color trackColor;
  final Color fillColor;

  @override
  void paint(Canvas canvas, Size size) {
    const stroke = 5.0;
    final center = Offset(size.width / 2, size.height / 2);
    final radius = (math.min(size.width, size.height) - stroke) / 2;

    final trackPaint = Paint()
      ..color = trackColor
      ..style = PaintingStyle.stroke
      ..strokeWidth = stroke;
    canvas.drawCircle(center, radius, trackPaint);

    final fillPaint = Paint()
      ..color = fillColor
      ..style = PaintingStyle.stroke
      ..strokeWidth = stroke
      ..strokeCap = StrokeCap.round;
    canvas.drawArc(
      Rect.fromCircle(center: center, radius: radius),
      -math.pi / 2,
      2 * math.pi * fraction,
      false,
      fillPaint,
    );
  }

  @override
  bool shouldRepaint(covariant _RingPainter oldDelegate) =>
      oldDelegate.fraction != fraction ||
      oldDelegate.trackColor != trackColor ||
      oldDelegate.fillColor != fillColor;
}
