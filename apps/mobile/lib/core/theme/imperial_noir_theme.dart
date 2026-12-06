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
}

ThemeData buildImperialNoirTheme({bool highContrast = false}) {
  final borderAlpha = highContrast ? 0.85 : 0.28;
  final textSecondary = highContrast
      ? ImperialNoirColors.pearlIvory
      : ImperialNoirColors.platinumGrey;

  final colorScheme = const ColorScheme.dark(
    primary: ImperialNoirColors.champagneGold,
    onPrimary: ImperialNoirColors.imperialBlack,
    secondary: ImperialNoirColors.brushedBronze,
    onSecondary: ImperialNoirColors.imperialBlack,
    surface: ImperialNoirColors.surfaceDark,
    onSurface: ImperialNoirColors.pearlIvory,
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
      centerTitle: false,
    ),
    cardTheme: CardThemeData(
      color: ImperialNoirColors.surfaceDark,
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(10),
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
        textStyle: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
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
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: ImperialNoirColors.imperialBlack,
      labelStyle: TextStyle(color: textSecondary),
      hintStyle: TextStyle(color: textSecondary.withValues(alpha: 0.7)),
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
        borderSide: BorderSide(
          color: ImperialNoirColors.champagneGold.withValues(
            alpha: borderAlpha,
          ),
        ),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(8),
        borderSide: const BorderSide(
          color: ImperialNoirColors.champagneGold,
          width: 1.8,
        ),
      ),
    ),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: ImperialNoirColors.surfaceDark,
      indicatorColor: ImperialNoirColors.champagneGold.withValues(alpha: 0.18),
      labelTextStyle: WidgetStateProperty.resolveWith((states) {
        final selected = states.contains(WidgetState.selected);
        return TextStyle(
          fontSize: 12,
          fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
          color: selected ? ImperialNoirColors.champagneGold : textSecondary,
        );
      }),
      iconTheme: WidgetStateProperty.resolveWith((states) {
        final selected = states.contains(WidgetState.selected);
        return IconThemeData(
          color: selected ? ImperialNoirColors.champagneGold : textSecondary,
        );
      }),
    ),
    dividerColor: ImperialNoirColors.champagneGold.withValues(alpha: 0.2),
  );
}
