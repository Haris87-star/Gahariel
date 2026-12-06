import 'package:flutter/material.dart';

class ImperialNoirColors {
  static const Color imperialBlack = Color(0xFF101113);
  static const Color surfaceDark = Color(0xFF17181B);
  static const Color graphite = Color(0xFF242528);
  static const Color champagneGold = Color(0xFFC6AD80);
  static const Color brushedBronze = Color(0xFFC6A477);
  static const Color pearlIvory = Color(0xFFF1EDE6);
  static const Color platinumGrey = Color(0xFF929395);
  static const Color verifiedGreen = Color(0xFF63C18C);
  static const Color attentionAmber = Color(0xFFD99B38);
  static const Color criticalRed = Color(0xFFE06C6C);

  // Light theme ("Architectural Ivory")
  static const Color warmIvoryBg = Color(0xFFF6F3EC);
  static const Color warmCard = Color(0xFFFFFFFF);
  static const Color warmGraphite = Color(0xFFE9E4DA);
  static const Color warmSlate = Color(0xFF5A5852);
  static const Color deepBronze = Color(0xFF8C6B3B);
}

ThemeData buildImperialNoirTheme({bool highContrast = false}) {
  final borderAlpha = highContrast ? 0.85 : 0.22;
  final textSecondary = highContrast
      ? ImperialNoirColors.pearlIvory
      : ImperialNoirColors.platinumGrey;

  const colorScheme = ColorScheme.dark(
    primary: ImperialNoirColors.champagneGold,
    onPrimary: ImperialNoirColors.imperialBlack,
    secondary: ImperialNoirColors.brushedBronze,
    onSecondary: ImperialNoirColors.imperialBlack,
    surface: ImperialNoirColors.surfaceDark,
    onSurface: ImperialNoirColors.pearlIvory,
    surfaceContainerHighest: ImperialNoirColors.graphite,
    outlineVariant: Color(0xFF2E3035),
    error: ImperialNoirColors.criticalRed,
    onError: ImperialNoirColors.imperialBlack,
  );

  return ThemeData(
    useMaterial3: true,
    brightness: Brightness.dark,
    colorScheme: colorScheme,
    scaffoldBackgroundColor: ImperialNoirColors.imperialBlack,
    appBarTheme: const AppBarTheme(
      backgroundColor: ImperialNoirColors.imperialBlack,
      foregroundColor: ImperialNoirColors.pearlIvory,
      elevation: 0,
      scrolledUnderElevation: 0,
      centerTitle: false,
      titleTextStyle: TextStyle(
        color: ImperialNoirColors.pearlIvory,
        fontSize: 18,
        fontWeight: FontWeight.w700,
        letterSpacing: 0.2,
      ),
    ),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: ImperialNoirColors.surfaceDark,
      indicatorColor: ImperialNoirColors.champagneGold.withValues(alpha: 0.18),
      iconTheme: WidgetStateProperty.resolveWith((states) {
        if (states.contains(WidgetState.selected)) {
          return const IconThemeData(color: ImperialNoirColors.champagneGold);
        }
        return IconThemeData(color: textSecondary);
      }),
      labelTextStyle: WidgetStateProperty.resolveWith((states) {
        return TextStyle(
          fontSize: 11,
          fontWeight: states.contains(WidgetState.selected)
              ? FontWeight.w700
              : FontWeight.w500,
          color: states.contains(WidgetState.selected)
              ? ImperialNoirColors.champagneGold
              : textSecondary,
        );
      }),
    ),
    cardTheme: CardThemeData(
      color: ImperialNoirColors.surfaceDark,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(12),
        side: BorderSide(
          color: ImperialNoirColors.champagneGold.withValues(
            alpha: borderAlpha,
          ),
          width: highContrast ? 1.5 : 1.0,
        ),
      ),
    ),
    elevatedButtonTheme: ElevatedButtonThemeData(
      style: ElevatedButton.styleFrom(
        backgroundColor: ImperialNoirColors.champagneGold,
        foregroundColor: ImperialNoirColors.imperialBlack,
        minimumSize: const Size(48, 48),
        elevation: 0,
        textStyle: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: ImperialNoirColors.pearlIvory,
        minimumSize: const Size(48, 48),
        side: BorderSide(
          color: ImperialNoirColors.champagneGold.withValues(
            alpha: highContrast ? 0.9 : 0.45,
          ),
        ),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: ImperialNoirColors.imperialBlack,
      contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
      labelStyle: TextStyle(color: textSecondary),
      hintStyle: TextStyle(color: textSecondary.withValues(alpha: 0.7)),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(10),
        borderSide: BorderSide(
          color: ImperialNoirColors.champagneGold.withValues(
            alpha: borderAlpha,
          ),
        ),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(10),
        borderSide: BorderSide(
          color: ImperialNoirColors.champagneGold.withValues(
            alpha: borderAlpha,
          ),
        ),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(10),
        borderSide: const BorderSide(
          color: ImperialNoirColors.champagneGold,
          width: 1.6,
        ),
      ),
    ),
    dividerTheme: const DividerThemeData(
      color: ImperialNoirColors.graphite,
      thickness: 1,
    ),
  );
}

ThemeData buildImperialLightTheme({bool highContrast = false}) {
  final borderAlpha = highContrast ? 0.85 : 0.35;
  final textSecondary = highContrast
      ? ImperialNoirColors.imperialBlack
      : ImperialNoirColors.warmSlate;

  const colorScheme = ColorScheme.light(
    primary: ImperialNoirColors.deepBronze,
    onPrimary: ImperialNoirColors.warmCard,
    secondary: ImperialNoirColors.brushedBronze,
    onSecondary: ImperialNoirColors.imperialBlack,
    surface: ImperialNoirColors.warmCard,
    onSurface: ImperialNoirColors.imperialBlack,
    surfaceContainerHighest: ImperialNoirColors.warmGraphite,
    outlineVariant: Color(0xFFD8D0C2),
    error: Color(0xFFB3261E),
    onError: ImperialNoirColors.warmCard,
  );

  return ThemeData(
    useMaterial3: true,
    brightness: Brightness.light,
    colorScheme: colorScheme,
    scaffoldBackgroundColor: ImperialNoirColors.warmIvoryBg,
    appBarTheme: const AppBarTheme(
      backgroundColor: ImperialNoirColors.warmIvoryBg,
      foregroundColor: ImperialNoirColors.imperialBlack,
      elevation: 0,
      scrolledUnderElevation: 0,
      centerTitle: false,
      titleTextStyle: TextStyle(
        color: ImperialNoirColors.imperialBlack,
        fontSize: 18,
        fontWeight: FontWeight.w700,
        letterSpacing: 0.2,
      ),
    ),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: ImperialNoirColors.warmCard,
      indicatorColor: ImperialNoirColors.deepBronze.withValues(alpha: 0.14),
      iconTheme: WidgetStateProperty.resolveWith((states) {
        if (states.contains(WidgetState.selected)) {
          return const IconThemeData(color: ImperialNoirColors.deepBronze);
        }
        return IconThemeData(color: textSecondary);
      }),
      labelTextStyle: WidgetStateProperty.resolveWith((states) {
        return TextStyle(
          fontSize: 11,
          fontWeight: states.contains(WidgetState.selected)
              ? FontWeight.w700
              : FontWeight.w500,
          color: states.contains(WidgetState.selected)
              ? ImperialNoirColors.deepBronze
              : textSecondary,
        );
      }),
    ),
    cardTheme: CardThemeData(
      color: ImperialNoirColors.warmCard,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(12),
        side: BorderSide(
          color: ImperialNoirColors.deepBronze.withValues(alpha: borderAlpha),
          width: highContrast ? 1.5 : 1.0,
        ),
      ),
    ),
    elevatedButtonTheme: ElevatedButtonThemeData(
      style: ElevatedButton.styleFrom(
        backgroundColor: ImperialNoirColors.imperialBlack,
        foregroundColor: ImperialNoirColors.pearlIvory,
        minimumSize: const Size(48, 48),
        elevation: 0,
        textStyle: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: ImperialNoirColors.imperialBlack,
        minimumSize: const Size(48, 48),
        side: BorderSide(
          color: ImperialNoirColors.deepBronze.withValues(
            alpha: highContrast ? 0.9 : 0.5,
          ),
        ),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: ImperialNoirColors.warmCard,
      contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
      labelStyle: TextStyle(color: textSecondary),
      hintStyle: TextStyle(color: textSecondary.withValues(alpha: 0.7)),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(10),
        borderSide: BorderSide(
          color: ImperialNoirColors.deepBronze.withValues(alpha: borderAlpha),
        ),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(10),
        borderSide: BorderSide(
          color: ImperialNoirColors.deepBronze.withValues(alpha: borderAlpha),
        ),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(10),
        borderSide: const BorderSide(
          color: ImperialNoirColors.deepBronze,
          width: 1.6,
        ),
      ),
    ),
    dividerTheme: const DividerThemeData(
      color: ImperialNoirColors.warmGraphite,
      thickness: 1,
    ),
  );
}
