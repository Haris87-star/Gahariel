import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

class ImperialNoirColors {
  // Core brand palette (Official Imperial Noir)
  static const Color imperialBlack = Color(0xFF101113);
  static const Color surfaceDark = Color(0xFF16181C);
  static const Color surfaceElevatedDark = Color(0xFF1D2025);
  static const Color graphite = Color(0xFF242528);
  static const Color champagneGold = Color(0xFFC6AD80);
  static const Color brushedBronze = Color(0xFFC6A477);
  static const Color pearlIvory = Color(0xFFF1EDE6);
  static const Color platinumGrey = Color(0xFF9EA0A4);
  static const Color verifiedGreen = Color(0xFF56B882);
  static const Color attentionAmber = Color(0xFFD99B38);
  static const Color criticalRed = Color(0xFFE06C6C);

  // Architectural Ivory (Deliberate Light Theme — WCAG AA verified accents)
  static const Color warmIvoryBg = Color(0xFFF6F2EA);
  static const Color warmCard = Color(0xFFFFFFFF);
  static const Color warmMuted = Color(0xFFEDE7DC);
  static const Color warmGraphite = Color(0xFFDDD6C8);
  static const Color warmInk = Color(0xFF16171A);
  static const Color warmSlate = Color(0xFF54514B);
  static const Color deepBronze = Color(0xFF7A5B2E);
  static const Color lightGreen = Color(0xFF1F6F46);
  static const Color lightAmber = Color(0xFF8C5A00);
  static const Color lightRed = Color(0xFFB3261E);
}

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

  static const dark = GaharielTokens(
    accent: ImperialNoirColors.champagneGold,
    accentForeground: ImperialNoirColors.imperialBlack,
    accentMuted: Color(0xFF2B251B),
    surfaceBase: ImperialNoirColors.imperialBlack,
    surfaceRaised: ImperialNoirColors.surfaceDark,
    surfaceMuted: ImperialNoirColors.surfaceElevatedDark,
    hairline: Color(0xFF292C32),
    textPrimary: ImperialNoirColors.pearlIvory,
    textSecondary: ImperialNoirColors.platinumGrey,
    success: ImperialNoirColors.verifiedGreen,
    warning: ImperialNoirColors.attentionAmber,
    danger: ImperialNoirColors.criticalRed,
  );

  static const light = GaharielTokens(
    accent: ImperialNoirColors.deepBronze,
    accentForeground: Color(0xFFFFFFFF),
    accentMuted: Color(0xFFEBE2D1),
    surfaceBase: ImperialNoirColors.warmIvoryBg,
    surfaceRaised: ImperialNoirColors.warmCard,
    surfaceMuted: ImperialNoirColors.warmMuted,
    hairline: ImperialNoirColors.warmGraphite,
    textPrimary: ImperialNoirColors.warmInk,
    textSecondary: ImperialNoirColors.warmSlate,
    success: ImperialNoirColors.lightGreen,
    warning: ImperialNoirColors.lightAmber,
    danger: ImperialNoirColors.lightRed,
  );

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
      (Theme.of(this).brightness == Brightness.dark
          ? GaharielTokens.dark
          : GaharielTokens.light);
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

ThemeData buildImperialNoirTheme({bool highContrast = false}) {
  final borderAlpha = highContrast ? 0.85 : 0.22;
  final tokens = highContrast
      ? GaharielTokens.dark.copyWith(
          textSecondary: ImperialNoirColors.pearlIvory,
          hairline: ImperialNoirColors.champagneGold.withValues(alpha: 0.55),
        )
      : GaharielTokens.dark;

  const colorScheme = ColorScheme.dark(
    primary: ImperialNoirColors.champagneGold,
    onPrimary: ImperialNoirColors.imperialBlack,
    secondary: ImperialNoirColors.brushedBronze,
    onSecondary: ImperialNoirColors.imperialBlack,
    surface: ImperialNoirColors.surfaceDark,
    onSurface: ImperialNoirColors.pearlIvory,
    surfaceContainerHighest: ImperialNoirColors.graphite,
    outlineVariant: Color(0xFF2D3036),
    error: ImperialNoirColors.criticalRed,
    onError: ImperialNoirColors.imperialBlack,
  );

  final textTheme = _buildTextTheme(tokens.textPrimary, tokens.textSecondary);
  final outlineColor = highContrast
      ? ImperialNoirColors.champagneGold.withValues(alpha: 0.88)
      : tokens.hairline;

  return ThemeData(
    useMaterial3: true,
    brightness: Brightness.dark,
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
      systemOverlayStyle: const SystemUiOverlayStyle(
        statusBarColor: Colors.transparent,
        statusBarIconBrightness: Brightness.light,
        statusBarBrightness: Brightness.dark,
        systemNavigationBarColor: ImperialNoirColors.surfaceDark,
        systemNavigationBarIconBrightness: Brightness.light,
        systemNavigationBarDividerColor: Color(0xFF292C32),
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
      color: tokens.surfaceMuted,
      surfaceTintColor: Colors.transparent,
      elevation: 4,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(10),
        side: BorderSide(color: outlineColor),
      ),
      textStyle: textTheme.bodyMedium,
    ),
    snackBarTheme: SnackBarThemeData(
      backgroundColor: tokens.surfaceMuted,
      contentTextStyle: textTheme.bodyMedium,
      behavior: SnackBarBehavior.floating,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(8),
        side: BorderSide(color: outlineColor),
      ),
    ),
    chipTheme: ChipThemeData(
      backgroundColor: tokens.surfaceMuted,
      selectedColor: tokens.accent.withValues(alpha: 0.2),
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
          color: ImperialNoirColors.champagneGold.withValues(
            alpha: highContrast ? 0.92 : 0.42,
          ),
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
        color: tokens.textSecondary.withValues(alpha: 0.72),
        fontSize: 14,
      ),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(8),
        borderSide: BorderSide(
          color: ImperialNoirColors.champagneGold.withValues(
            alpha: borderAlpha,
          ),
        ),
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

ThemeData buildImperialLightTheme({bool highContrast = false}) {
  final tokens = highContrast
      ? GaharielTokens.light.copyWith(
          textSecondary: ImperialNoirColors.warmInk,
          hairline: ImperialNoirColors.deepBronze.withValues(alpha: 0.72),
        )
      : GaharielTokens.light;

  const colorScheme = ColorScheme.light(
    primary: ImperialNoirColors.deepBronze,
    onPrimary: Color(0xFFFFFFFF),
    secondary: ImperialNoirColors.brushedBronze,
    onSecondary: ImperialNoirColors.imperialBlack,
    surface: ImperialNoirColors.warmCard,
    onSurface: ImperialNoirColors.warmInk,
    surfaceContainerHighest: ImperialNoirColors.warmMuted,
    outlineVariant: ImperialNoirColors.warmGraphite,
    error: ImperialNoirColors.lightRed,
    onError: Color(0xFFFFFFFF),
  );

  final textTheme = _buildTextTheme(tokens.textPrimary, tokens.textSecondary);
  final outlineColor = highContrast
      ? ImperialNoirColors.warmInk.withValues(alpha: 0.75)
      : tokens.hairline;

  return ThemeData(
    useMaterial3: true,
    brightness: Brightness.light,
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
      systemOverlayStyle: const SystemUiOverlayStyle(
        statusBarColor: Colors.transparent,
        statusBarIconBrightness: Brightness.dark,
        statusBarBrightness: Brightness.light,
        systemNavigationBarColor: ImperialNoirColors.warmCard,
        systemNavigationBarIconBrightness: Brightness.dark,
        systemNavigationBarDividerColor: ImperialNoirColors.warmGraphite,
      ),
      titleTextStyle: textTheme.titleLarge,
    ),
    navigationBarTheme: NavigationBarThemeData(
      height: 68,
      backgroundColor: tokens.surfaceRaised,
      surfaceTintColor: Colors.transparent,
      indicatorColor: tokens.accent.withValues(alpha: 0.14),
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
      dragHandleColor: tokens.textSecondary.withValues(alpha: 0.35),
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
      backgroundColor: ImperialNoirColors.warmInk,
      contentTextStyle: textTheme.bodyMedium?.copyWith(
        color: ImperialNoirColors.pearlIvory,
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
        backgroundColor: ImperialNoirColors.warmInk,
        foregroundColor: ImperialNoirColors.pearlIvory,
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
          color: ImperialNoirColors.deepBronze.withValues(
            alpha: highContrast ? 0.92 : 0.45,
          ),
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
      backgroundColor: ImperialNoirColors.warmInk,
      foregroundColor: ImperialNoirColors.pearlIvory,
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
