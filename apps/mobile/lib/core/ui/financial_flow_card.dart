import 'package:flutter/material.dart';

import '../i18n/app_strings.dart';
import '../theme/imperial_noir_theme.dart';

String _formatInrPaise(int paise) {
  final neg = paise < 0;
  final absPaise = paise.abs();
  final rupees = absPaise ~/ 100;
  final rem = absPaise % 100;
  final s = rupees.toString();
  final formatted = s.length <= 3
      ? s
      : '${s.substring(0, s.length - 3).replaceAllMapped(RegExp(r'(\d)(?=(\d{2})+$)'), (m) => '${m[1]},')},${s.substring(s.length - 3)}';
  final dec = rem == 0 ? '' : '.${rem.toString().padLeft(2, '0')}';
  return '${neg ? '-' : ''}₹$formatted$dec';
}

/// Proportional integer-paise financial movement visualizer matching the web
/// `FinancialFlowBar` in Imperial Noir. Respects system reduced-motion.
class FinancialFlowCard extends StatelessWidget {
  const FinancialFlowCard({
    super.key,
    required this.locale,
    required this.agreedContractPaise,
    required this.paymentsReceivedPaise,
    required this.expensesIncurredPaise,
    required this.wagesEarnedPaise,
  });

  final AppLocale locale;
  final int agreedContractPaise;
  final int paymentsReceivedPaise;
  final int expensesIncurredPaise;
  final int wagesEarnedPaise;

  @override
  Widget build(BuildContext context) {
    final isKn = locale == AppLocale.kn;
    final cs = Theme.of(context).colorScheme;
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final disableAnimations = MediaQuery.maybeDisableAnimationsOf(context) ?? false;

    final maxPaise = [
      agreedContractPaise,
      paymentsReceivedPaise,
      expensesIncurredPaise + wagesEarnedPaise,
      1,
    ].reduce((a, b) => a > b ? a : b);

    final bars = [
      (
        label: isKn ? 'ಒಪ್ಪಂದ ಮೌಲ್ಯ' : 'Agreed Contract',
        paise: agreedContractPaise,
        color: context.gTokens.accent,
      ),
      (
        label: isKn ? 'ಬಂದ ಹಣ' : 'Payments Received',
        paise: paymentsReceivedPaise,
        color: ImperialNoirColors.verifiedGreen,
      ),
      (
        label: isKn ? 'ಸೈಟ್ ಖರ್ಚು' : 'Site Expenses',
        paise: expensesIncurredPaise,
        color: context.gTokens.warning,
      ),
      (
        label: isKn ? 'ಕಾರ್ಮಿಕ ಕೂಲಿ' : 'Wages Earned',
        paise: wagesEarnedPaise,
        color: ImperialNoirColors.platinumGrey,
      ),
    ];

    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: isDark ? const Color(0xFF141518) : ImperialNoirColors.warmCard,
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
                isKn ? 'ಹಣಕಾಸು ಹರಿವು ದೃಶ್ಯ' : 'FINANCIAL MOVEMENT',
                style: TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w700,
                  letterSpacing: 1.4,
                  color: context.gTokens.accent,
                ),
              ),
              Text(
                isKn ? 'ಪ್ರತ್ಯೇಕ ಲೆಕ್ಕ' : 'Separated ledgers',
                style: TextStyle(
                  fontSize: 11,
                  color: cs.onSurface.withValues(alpha: 0.6),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          for (final bar in bars) ...[
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  bar.label,
                  style: TextStyle(
                    fontSize: 12.5,
                    color: cs.onSurface.withValues(alpha: 0.85),
                  ),
                ),
                Text(
                  _formatInrPaise(bar.paise),
                  style: TextStyle(
                    fontSize: 12.5,
                    fontWeight: FontWeight.w700,
                    color: cs.onSurface,
                    fontFeatures: const [FontFeature.tabularFigures()],
                  ),
                ),
              ],
            ),
            const SizedBox(height: 5),
            ClipRRect(
              borderRadius: BorderRadius.circular(4),
              child: Container(
                height: 7,
                width: double.infinity,
                color: cs.onSurface.withValues(alpha: 0.08),
                alignment: Alignment.centerLeft,
                child: AnimatedFractionallySizedBox(
                  duration: disableAnimations
                      ? Duration.zero
                      : const Duration(milliseconds: 420),
                  curve: Curves.easeOutCubic,
                  widthFactor: bar.paise <= 0
                      ? 0.0
                      : (bar.paise / maxPaise).clamp(0.04, 1.0),
                  child: Container(color: bar.color),
                ),
              ),
            ),
            const SizedBox(height: 10),
          ],
        ],
      ),
    );
  }
}
