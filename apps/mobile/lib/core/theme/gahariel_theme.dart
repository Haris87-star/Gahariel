import 'dart:ui' as ui;

import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';

/// Sunlit Liquid Glass palette (mirrors the web --gh-* tokens).
/// Day Alabaster is the default; Warm Dusk and High Contrast are first-class.
class SunlitColors {
  static const Color terracotta = Color(0xFFC2573A);
  static const Color terracottaLight = Color(0xFFC96042);
  static const Color terracottaDeep = Color(0xFFA84429);
  static const Color sage = Color(0xFF2F5D46);
  static const Color alabaster = Color(0xFFFAF7F2);
  static const Color canvas = Color(0xFFFAF7F2);
  static const Color ink = Color(0xFF1C1917);
  static const Color inkSoft = Color(0xFF57534E);
  static const Color inkMuted = Color(0xFF78716C);

  // Legacy member names kept so existing screens recolor centrally.
  static const Color imperialBlack = ink;
  static const Color surfaceDark = Color(0xFFFFFFFF);
  static const Color surfaceElevatedDark = alabaster;
  static const Color graphite = Color(0xFFEFEAE1);
  static const Color champagneGold = terracotta;
  static const Color brushedBronze = terracotta;
  static const Color pearlIvory = ink;
  static const Color platinumGrey = inkSoft;
  static const Color verifiedGreen = sage;
  static const Color attentionAmber = Color(0xFF8C5A00);
  static const Color criticalRed = Color(0xFFB3261E);
  static const Color warmIvoryBg = canvas;
  static const Color warmCard = Color(0xFFFFFFFF);
  static const Color warmMuted = Color(0xFFEFEAE1);
  static const Color warmGraphite = Color(0xFFDDD6C8);
  static const Color warmInk = ink;
  static const Color warmSlate = inkSoft;
  static const Color deepBronze = terracotta;
  static const Color lightGreen = sage;
  static const Color lightAmber = Color(0xFF8C5A00);
  static const Color lightRed = Color(0xFFB3261E);
}

/// Backward-compatible alias during the Imperial Noir → Sunlit migration.
typedef ImperialNoirColors = SunlitColors;

/// Semantic theme extension so feature screens never hardcode dark-only colors.
@immutable
class GaharielTokens extends ThemeExtension<GaharielTokens> {
  const GaharielTokens({
    required this.accent,
    required this.accentForeground,
    required this.accentMuted,
    required this.surfaceBase,
    required this.surfaceRaised,
    required this.surfaceMuted,
    required this.hairline,
    required this.textPrimary,
    required this.textSecondary,
    required this.success,
    required this.warning,
    required this.danger,
  });

  final Color accent;
  final Color accentForeground;
  final Color accentMuted;
  final Color surfaceBase;
  final Color surfaceRaised;
  final Color surfaceMuted;
  final Color hairline;
  final Color textPrimary;
  final Color textSecondary;
  final Color success;
  final Color warning;
  final Color danger;

  /// Sunlit Day (default): Alabaster canvas, white glass surfaces, ink text.
  static const day = GaharielTokens(
    accent: SunlitColors.terracotta,
    accentForeground: SunlitColors.alabaster,
    accentMuted: Color(0x1FC2573A),
    surfaceBase: SunlitColors.canvas,
    surfaceRaised: Color(0xFFFFFFFF),
    surfaceMuted: Color(0xFFEFEAE1),
    hairline: Color(0x171C1917),
    textPrimary: SunlitColors.ink,
    textSecondary: SunlitColors.inkSoft,
    success: SunlitColors.sage,
    warning: Color(0xFF8C5A00),
    danger: Color(0xFFB3261E),
  );

  /// Warm Dusk: deep warm-brown surfaces, alabaster text, softened terracotta.
  static const dusk = GaharielTokens(
    accent: Color(0xFFD97254),
    accentForeground: Color(0xFF1C1714),
    accentMuted: Color(0x2ED97254),
    surfaceBase: Color(0xFF1C1714),
    surfaceRaised: Color(0xFF2B2622),
    surfaceMuted: Color(0xFF231F1C),
    hairline: Color(0x1AF5F0E8),
    textPrimary: Color(0xFFF5F0E8),
    textSecondary: Color(0xFFC7BFB4),
    success: Color(0xFF6EA886),
    warning: Color(0xFFE09862),
    danger: Color(0xFFFF8A7A),
  );

  static const highContrastDay = GaharielTokens(
    accent: Color(0xFF8C2B10),
    accentForeground: Color(0xFFFFFFFF),
    accentMuted: Color(0x248C2B10),
    surfaceBase: Color(0xFFFFFFFF),
    surfaceRaised: Color(0xFFFFFFFF),
    surfaceMuted: Color(0xFFF2F2F2),
    hairline: Color(0x4D000000),
    textPrimary: Color(0xFF000000),
    textSecondary: Color(0xFF111111),
    success: Color(0xFF114528),
    warning: Color(0xFF7A4A00),
    danger: Color(0xFF8C1D1D),
  );

  static const highContrastDusk = GaharielTokens(
    accent: Color(0xFFFF9472),
    accentForeground: Color(0xFF000000),
    accentMuted: Color(0x33FF9472),
    surfaceBase: Color(0xFF12100E),
    surfaceRaised: Color(0xFF141414),
    surfaceMuted: Color(0xFF0E0E0E),
    hairline: Color(0x59FFFFFF),
    textPrimary: Color(0xFFFFFFFF),
    textSecondary: Color(0xFFF0F0F0),
    success: Color(0xFF8AE3A8),
    warning: Color(0xFFFFC07A),
    danger: Color(0xFFFFA08A),
  );

  static const light = day;
  static const dark = dusk;

  static GaharielTokens resolve(
    Brightness brightness, {
    bool highContrast = false,
  }) {
    if (brightness == Brightness.dark) {
      return highContrast ? highContrastDusk : dusk;
    }
    return highContrast ? highContrastDay : day;
  }

  @override
  GaharielTokens copyWith({
    Color? accent,
    Color? accentForeground,
    Color? accentMuted,
    Color? surfaceBase,
    Color? surfaceRaised,
    Color? surfaceMuted,
    Color? hairline,
    Color? textPrimary,
    Color? textSecondary,
    Color? success,
    Color? warning,
    Color? danger,
  }) => GaharielTokens(
    accent: accent ?? this.accent,
    accentForeground: accentForeground ?? this.accentForeground,
    accentMuted: accentMuted ?? this.accentMuted,
    surfaceBase: surfaceBase ?? this.surfaceBase,
    surfaceRaised: surfaceRaised ?? this.surfaceRaised,
    surfaceMuted: surfaceMuted ?? this.surfaceMuted,
    hairline: hairline ?? this.hairline,
    textPrimary: textPrimary ?? this.textPrimary,
    textSecondary: textSecondary ?? this.textSecondary,
    success: success ?? this.success,
    warning: warning ?? this.warning,
    danger: danger ?? this.danger,
  );

  @override
  GaharielTokens lerp(ThemeExtension<GaharielTokens>? other, double t) {
    if (other is! GaharielTokens) return this;
    return GaharielTokens(
      accent: Color.lerp(accent, other.accent, t)!,
      accentForeground: Color.lerp(
        accentForeground,
        other.accentForeground,
        t,
      )!,
      accentMuted: Color.lerp(accentMuted, other.accentMuted, t)!,
      surfaceBase: Color.lerp(surfaceBase, other.surfaceBase, t)!,
      surfaceRaised: Color.lerp(surfaceRaised, other.surfaceRaised, t)!,
      surfaceMuted: Color.lerp(surfaceMuted, other.surfaceMuted, t)!,
      hairline: Color.lerp(hairline, other.hairline, t)!,
      textPrimary: Color.lerp(textPrimary, other.textPrimary, t)!,
      textSecondary: Color.lerp(textSecondary, other.textSecondary, t)!,
      success: Color.lerp(success, other.success, t)!,
      warning: Color.lerp(warning, other.warning, t)!,
      danger: Color.lerp(danger, other.danger, t)!,
    );
  }
}

extension GaharielThemeX on BuildContext {
  GaharielTokens get gTokens =>
      Theme.of(this).extension<GaharielTokens>() ??
      GaharielTokens.resolve(Theme.of(this).brightness);
}

/// Fixed organic ambient backdrop shared by every workspace and auth screen:
/// Day = alabaster with sandstone / terracotta sunlight / sage mist washes,
/// Warm Dusk = walnut with ember + sandstone glow, High Contrast = solid.
class SunlitEcosystemBackdrop extends StatelessWidget {
  const SunlitEcosystemBackdrop({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    final tokens = context.gTokens;
    final theme = Theme.of(context);
    final isDark = theme.brightness == Brightness.dark;
    final highContrast =
        identical(tokens, GaharielTokens.highContrastDay) ||
        identical(tokens, GaharielTokens.highContrastDusk);

    final sandstone = isDark
        ? const Color(0x14D9A066)
        : const Color(0x73E8D5BC);
    final terracotta = isDark
        ? const Color(0x24C2573A)
        : const Color(0x17C2573A);
    final sage = const Color(0x124A7C59);

    Widget wash({
      double? top,
      double? left,
      double? right,
      double? bottom,
      required Color color,
      double size = 360,
    }) {
      return Positioned(
        top: top,
        left: left,
        right: right,
        bottom: bottom,
        child: IgnorePointer(
          child: Container(
            width: size,
            height: size,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              gradient: RadialGradient(
                colors: [color, color.withValues(alpha: 0)],
              ),
            ),
          ),
        ),
      );
    }

    return Stack(
      fit: StackFit.expand,
      children: [
        Container(
          decoration: BoxDecoration(
            color: tokens.surfaceBase,
            gradient: highContrast
                ? null
                : LinearGradient(
                    begin: Alignment.topCenter,
                    end: Alignment.bottomCenter,
                    colors: [
                      tokens.surfaceBase,
                      tokens.surfaceMuted.withValues(alpha: 0.55),
                      tokens.surfaceBase,
                    ],
                  ),
          ),
        ),
        if (!highContrast) ...[
          wash(top: -140, right: -90, color: sandstone, size: 420),
          wash(top: -60, right: 30, color: terracotta),
          wash(bottom: -150, left: -90, color: isDark ? sandstone : sage),
        ],
        child,
      ],
    );
  }
}

TextTheme _buildTextTheme(Color primary, Color secondary) {
  return TextTheme(
    displaySmall: TextStyle(
      fontSize: 34,
      fontWeight: FontWeight.w700,
      letterSpacing: -0.6,
      height: 1.12,
      color: primary,
      fontFeatures: const [FontFeature.tabularFigures()],
    ),
    headlineMedium: TextStyle(
      fontSize: 28,
      fontWeight: FontWeight.w700,
      letterSpacing: -0.45,
      height: 1.18,
      color: primary,
    ),
    headlineSmall: TextStyle(
      fontSize: 22,
      fontWeight: FontWeight.w700,
      letterSpacing: -0.25,
      height: 1.24,
      color: primary,
    ),
    titleLarge: TextStyle(
      fontSize: 18,
      fontWeight: FontWeight.w700,
      letterSpacing: -0.1,
      height: 1.28,
      color: primary,
    ),
    titleMedium: TextStyle(
      fontSize: 15.5,
      fontWeight: FontWeight.w600,
      height: 1.32,
      color: primary,
    ),
    titleSmall: TextStyle(
      fontSize: 13.5,
      fontWeight: FontWeight.w600,
      letterSpacing: 0.1,
      color: primary,
    ),
    bodyLarge: TextStyle(fontSize: 15, height: 1.45, color: primary),
    bodyMedium: TextStyle(fontSize: 13.5, height: 1.42, color: primary),
    bodySmall: TextStyle(fontSize: 12, height: 1.38, color: secondary),
    labelLarge: TextStyle(
      fontSize: 14,
      fontWeight: FontWeight.w700,
      letterSpacing: 0.1,
      color: primary,
    ),
    labelMedium: TextStyle(
      fontSize: 11.5,
      fontWeight: FontWeight.w700,
      letterSpacing: 0.9,
      color: secondary,
    ),
    labelSmall: TextStyle(
      fontSize: 10.5,
      fontWeight: FontWeight.w700,
      letterSpacing: 1.1,
      color: secondary,
    ),
  );
}

ThemeData buildGaharielTheme({
  required Brightness brightness,
  bool highContrast = false,
}) {
  final tokens = GaharielTokens.resolve(brightness, highContrast: highContrast);
  final isDark = brightness == Brightness.dark;

  final colorScheme = ColorScheme(
    brightness: brightness,
    primary: tokens.accent,
    onPrimary: tokens.accentForeground,
    secondary: tokens.success,
    onSecondary: tokens.surfaceBase,
    surface: tokens.surfaceRaised,
    onSurface: tokens.textPrimary,
    surfaceContainerHighest: tokens.surfaceMuted,
    outline: tokens.hairline,
    outlineVariant: tokens.hairline,
    error: tokens.danger,
    onError: Colors.white,
  );

  final textTheme = _buildTextTheme(tokens.textPrimary, tokens.textSecondary);
  final outlineColor = highContrast
      ? tokens.textPrimary.withValues(alpha: 0.75)
      : tokens.hairline;

  return ThemeData(
    useMaterial3: true,
    brightness: brightness,
    colorScheme: colorScheme,
    textTheme: textTheme,
    scaffoldBackgroundColor: tokens.surfaceBase,
    canvasColor: tokens.surfaceBase,
    extensions: [tokens],
    appBarTheme: AppBarTheme(
      backgroundColor: tokens.surfaceBase,
      foregroundColor: tokens.textPrimary,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      scrolledUnderElevation: 0,
      centerTitle: false,
      systemOverlayStyle: SystemUiOverlayStyle(
        statusBarColor: Colors.transparent,
        statusBarIconBrightness: isDark ? Brightness.light : Brightness.dark,
        statusBarBrightness: isDark ? Brightness.dark : Brightness.light,
        systemNavigationBarColor: tokens.surfaceRaised,
        systemNavigationBarIconBrightness: isDark
            ? Brightness.light
            : Brightness.dark,
        systemNavigationBarDividerColor: tokens.hairline,
      ),
      titleTextStyle: textTheme.titleLarge,
    ),
    navigationBarTheme: NavigationBarThemeData(
      height: 68,
      backgroundColor: tokens.surfaceRaised,
      surfaceTintColor: Colors.transparent,
      indicatorColor: tokens.accent.withValues(alpha: 0.16),
      iconTheme: WidgetStateProperty.resolveWith((states) {
        if (states.contains(WidgetState.selected)) {
          return IconThemeData(color: tokens.accent, size: 22);
        }
        return IconThemeData(color: tokens.textSecondary, size: 22);
      }),
      labelTextStyle: WidgetStateProperty.resolveWith((states) {
        final selected = states.contains(WidgetState.selected);
        return TextStyle(
          fontSize: 11,
          fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
          letterSpacing: 0.2,
          color: selected ? tokens.accent : tokens.textSecondary,
        );
      }),
    ),
    cardTheme: CardThemeData(
      color: tokens.surfaceRaised,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(10),
        side: BorderSide(color: outlineColor, width: highContrast ? 1.5 : 1.0),
      ),
    ),
    dialogTheme: DialogThemeData(
      backgroundColor: tokens.surfaceRaised,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(12),
        side: BorderSide(color: outlineColor),
      ),
      titleTextStyle: textTheme.titleLarge,
      contentTextStyle: textTheme.bodyMedium,
    ),
    bottomSheetTheme: BottomSheetThemeData(
      backgroundColor: tokens.surfaceRaised,
      modalBackgroundColor: tokens.surfaceRaised,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      showDragHandle: true,
      dragHandleColor: tokens.textSecondary.withValues(alpha: 0.45),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(16)),
      ),
    ),
    popupMenuTheme: PopupMenuThemeData(
      color: tokens.surfaceRaised,
      surfaceTintColor: Colors.transparent,
      elevation: 4,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(10),
        side: BorderSide(color: outlineColor),
      ),
      textStyle: textTheme.bodyMedium,
    ),
    snackBarTheme: SnackBarThemeData(
      backgroundColor: tokens.textPrimary,
      contentTextStyle: textTheme.bodyMedium?.copyWith(
        color: tokens.surfaceBase,
      ),
      behavior: SnackBarBehavior.floating,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
    ),
    chipTheme: ChipThemeData(
      backgroundColor: tokens.surfaceMuted,
      selectedColor: tokens.accent.withValues(alpha: 0.16),
      side: BorderSide(color: outlineColor),
      labelStyle: textTheme.bodySmall?.copyWith(color: tokens.textPrimary),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
    ),
    elevatedButtonTheme: ElevatedButtonThemeData(
      style: ElevatedButton.styleFrom(
        backgroundColor: tokens.accent,
        foregroundColor: tokens.accentForeground,
        minimumSize: const Size(48, 50),
        elevation: 0,
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
        textStyle: const TextStyle(
          fontWeight: FontWeight.w700,
          fontSize: 14,
          letterSpacing: 0.2,
        ),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: tokens.textPrimary,
        minimumSize: const Size(48, 50),
        padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 12),
        side: BorderSide(
          color: tokens.accent.withValues(alpha: highContrast ? 0.92 : 0.45),
        ),
        textStyle: const TextStyle(fontWeight: FontWeight.w600, fontSize: 14),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(
        foregroundColor: tokens.accent,
        minimumSize: const Size(48, 48),
        textStyle: const TextStyle(fontWeight: FontWeight.w600, fontSize: 14),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
      ),
    ),
    floatingActionButtonTheme: FloatingActionButtonThemeData(
      backgroundColor: tokens.accent,
      foregroundColor: tokens.accentForeground,
      elevation: 0,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: tokens.surfaceRaised,
      contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 15),
      labelStyle: TextStyle(color: tokens.textSecondary, fontSize: 14),
      hintStyle: TextStyle(
        color: tokens.textSecondary.withValues(alpha: 0.68),
        fontSize: 14,
      ),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(8),
        borderSide: BorderSide(color: outlineColor),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(8),
        borderSide: BorderSide(color: outlineColor),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(8),
        borderSide: BorderSide(color: tokens.accent, width: 1.6),
      ),
      errorBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(8),
        borderSide: BorderSide(color: tokens.danger),
      ),
    ),
    listTileTheme: ListTileThemeData(
      iconColor: tokens.accent,
      textColor: tokens.textPrimary,
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
    ),
    progressIndicatorTheme: ProgressIndicatorThemeData(
      color: tokens.accent,
      linearTrackColor: tokens.hairline,
    ),
    switchTheme: SwitchThemeData(
      thumbColor: WidgetStateProperty.resolveWith((states) {
        return states.contains(WidgetState.selected)
            ? tokens.accentForeground
            : tokens.textSecondary;
      }),
      trackColor: WidgetStateProperty.resolveWith((states) {
        return states.contains(WidgetState.selected)
            ? tokens.accent
            : tokens.surfaceMuted;
      }),
    ),
    dividerTheme: DividerThemeData(
      color: tokens.hairline,
      thickness: 1,
      space: 1,
    ),
  );
}

/// Backward-compatible wrappers for existing call sites during migration.
ThemeData buildImperialNoirTheme({bool highContrast = false}) =>
    buildGaharielTheme(brightness: Brightness.dark, highContrast: highContrast);

ThemeData buildImperialLightTheme({bool highContrast = false}) =>
    buildGaharielTheme(
      brightness: Brightness.light,
      highContrast: highContrast,
    );

/// Frosted Liquid Glass card: blurred backdrop + hairline border + soft shadow.
class GaharielGlassCard extends StatelessWidget {
  const GaharielGlassCard({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(20),
    this.borderRadius = const BorderRadius.all(Radius.circular(18)),
  });

  final Widget child;
  final EdgeInsetsGeometry padding;
  final BorderRadius borderRadius;

  @override
  Widget build(BuildContext context) {
    final tokens = context.gTokens;
    return ClipRRect(
      borderRadius: borderRadius,
      child: BackdropFilter(
        filter: ui.ImageFilter.blur(sigmaX: 18, sigmaY: 18),
        child: Container(
          padding: padding,
          decoration: BoxDecoration(
            color: tokens.surfaceRaised.withValues(alpha: 0.82),
            borderRadius: borderRadius,
            border: Border.all(color: tokens.hairline),
            boxShadow: [
              BoxShadow(
                color: tokens.textPrimary.withValues(alpha: 0.08),
                blurRadius: 24,
                offset: const Offset(0, 10),
              ),
            ],
          ),
          child: child,
        ),
      ),
    );
  }
}

/// Recolored Gahariel emblem: exact GH geometry, terracotta gradient disc,
/// warm alabaster monogram strokes.
class GaharielEmblem extends StatelessWidget {
  const GaharielEmblem({super.key, this.size = 64, this.semanticLabel});

  final double size;
  final String? semanticLabel;

  @override
  Widget build(BuildContext context) {
    final emblem = CustomPaint(
      painter: const _GhEmblemPainter(),
      child: const SizedBox.expand(),
    );
    return SizedBox(
      width: size,
      height: size,
      child: semanticLabel == null
          ? emblem
          : Semantics(label: semanticLabel, image: true, child: emblem),
    );
  }
}

class _GhEmblemPainter extends CustomPainter {
  const _GhEmblemPainter();

  static Path _polygon(List<Offset> points, double scale) {
    final path = Path();
    for (var i = 0; i < points.length; i++) {
      final p = points[i] * scale;
      if (i == 0) {
        path.moveTo(p.dx, p.dy);
      } else {
        path.lineTo(p.dx, p.dy);
      }
    }
    path.close();
    return path;
  }

  @override
  void paint(Canvas canvas, Size size) {
    final scale = size.width / 24;
    final center = Offset(size.width / 2, size.height / 2);
    final rect = Rect.fromCircle(center: center, radius: size.width / 2);
    final gradient = LinearGradient(
      begin: Alignment.topLeft,
      end: Alignment.bottomRight,
      colors: const [SunlitColors.terracottaLight, SunlitColors.terracottaDeep],
    );
    canvas.drawCircle(
      center,
      size.width / 2,
      Paint()..shader = gradient.createShader(rect),
    );

    final glyphPaint = Paint()..color = SunlitColors.alabaster;
    final gPath = _polygon(const [
      Offset(4, 5.5),
      Offset(11.5, 5.5),
      Offset(11.5, 7.8),
      Offset(6.3, 7.8),
      Offset(6.3, 16.2),
      Offset(11.5, 16.2),
      Offset(11.5, 12.4),
      Offset(9, 12.4),
      Offset(9, 10.2),
      Offset(13.8, 10.2),
      Offset(13.8, 18.5),
      Offset(4, 18.5),
    ], scale);
    final hPath = _polygon(const [
      Offset(15.4, 5.5),
      Offset(17.7, 5.5),
      Offset(17.7, 10.8),
      Offset(20.2, 10.8),
      Offset(20.2, 5.5),
      Offset(22.5, 5.5),
      Offset(22.5, 18.5),
      Offset(20.2, 18.5),
      Offset(20.2, 13),
      Offset(17.7, 13),
      Offset(17.7, 18.5),
      Offset(15.4, 18.5),
    ], scale);
    canvas.drawPath(gPath, glyphPaint);
    canvas.drawPath(hPath, glyphPaint);
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}
