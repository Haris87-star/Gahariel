import '../i18n/app_strings.dart';

class PublicLoginRoleOption {
  const PublicLoginRoleOption({
    required this.code,
    required this.titleEn,
    required this.titleKn,
    required this.subtitleEn,
    required this.subtitleKn,
  });

  final String code;
  final String titleEn;
  final String titleKn;
  final String subtitleEn;
  final String subtitleKn;

  String title(AppLocale locale) => locale == AppLocale.kn ? titleKn : titleEn;
  String subtitle(AppLocale locale) =>
      locale == AppLocale.kn ? subtitleKn : subtitleEn;
}

const List<PublicLoginRoleOption> kPublicLoginRoles = [
  PublicLoginRoleOption(
    code: 'contractor',
    titleEn: 'Contractor / Ops Manager',
    titleKn: 'ಗುತ್ತಿಗೆದಾರ / ನಿರ್ವಹಣೆ',
    subtitleEn: 'Manage sites, teams & billing',
    subtitleKn: 'ಸೈಟ್, ತಂಡ ಮತ್ತು ಬಿಲ್ಲಿಂಗ್',
  ),
  PublicLoginRoleOption(
    code: 'supervisor_engineer',
    titleEn: 'Site Supervisor',
    titleKn: 'ಸೈಟ್ ಮೇಲ್ವಿಚಾರಕ',
    subtitleEn: 'Daily logs, crew & quality',
    subtitleKn: 'ದೈನಂದಿನ ವರದಿ ಮತ್ತು ಹಾಜರಾತಿ',
  ),
  PublicLoginRoleOption(
    code: 'customer',
    titleEn: 'Customer / Homeowner',
    titleKn: 'ಗ್ರಾಹಕ / ಮನೆ ಮಾಲೀಕ',
    subtitleEn: 'Track build progress & payments',
    subtitleKn: 'ಮನೆ ಪ್ರಗತಿ ಮತ್ತು ಪಾವತಿ ವಿವರ',
  ),
  PublicLoginRoleOption(
    code: 'worker_subcontractor',
    titleEn: 'Worker / Crew',
    titleKn: 'ಕಾರ್ಮಿಕ / ತಂಡ',
    subtitleEn: 'Shifts, attendance & wages',
    subtitleKn: 'ಶಿಫ್ಟ್, ಹಾಜರಾತಿ ಮತ್ತು ಕೂಲಿ',
  ),
  PublicLoginRoleOption(
    code: 'supplier',
    titleEn: 'Material Supplier',
    titleKn: 'ಸಾಮಗ್ರಿ ಪೂರೈಕೆದಾರ',
    subtitleEn: 'Purchase orders & deliveries',
    subtitleKn: 'ಖರೀದಿ ಆದೇಶ ಮತ್ತು ಚಲನ್',
  ),
];

/// Matches Sprint 7.14 `CONSTRUCTION_TRADE_CATALOG` in `packages/schemas/src/trades.ts`.
const List<TradeInfo> kStandardInviteTrades = [
  TradeInfo(code: 'mason', en: 'Mason', kn: 'ಗಾರೆ ಮೇಸ್ತ್ರಿ'),
  TradeInfo(
    code: 'bar_bender',
    en: 'Bar Bender / Steel Fixer',
    kn: 'ಬಾರ್ ಬೆಂಡರ್',
  ),
  TradeInfo(
    code: 'centering',
    en: 'Centering / Shuttering',
    kn: 'ಸೆಂಟರಿಂಗ್',
  ),
  TradeInfo(code: 'plasterer', en: 'Plasterer', kn: 'ಪ್ಲಾಸ್ಟರಿಂಗ್'),
  TradeInfo(code: 'painter', en: 'Painter', kn: 'ಪೇಂಟರ್'),
  TradeInfo(code: 'electrician', en: 'Electrician', kn: 'ಎಲೆಕ್ಟ್ರಿಷಿಯನ್'),
  TradeInfo(code: 'plumber', en: 'Plumber', kn: 'ಪ್ಲಂಬರ್'),
  TradeInfo(code: 'carpenter', en: 'Carpenter', kn: 'ಕಾರ್ಪೆಂಟರ್ / ಬಡಗಿ'),
  TradeInfo(
    code: 'tile_granite',
    en: 'Tile / Granite Layer',
    kn: 'ಟೈಲ್ಸ್ / ಗ್ರಾನೈಟ್',
  ),
  TradeInfo(
    code: 'welder_fabricator',
    en: 'Welder / Fabricator',
    kn: 'ವೆಲ್ಡರ್ / ಫ್ಯಾಬ್ರಿಕೇಟರ್',
  ),
  TradeInfo(code: 'helper', en: 'Helper / Site Crew', kn: 'ಹೆಲ್ಪರ್ / ಕೂಲಿ'),
  TradeInfo(code: 'other', en: 'Other Trade', kn: 'ಇತರೆ ಕೆಲಸ'),
];

String formatWorkerTradeDisplay(
  String? tradeCode,
  String? customLabel,
  AppLocale locale,
) {
  final code = tradeCode?.trim() ?? '';
  if (code.isEmpty) return '';
  final trimmedCustom = customLabel?.trim() ?? '';
  if ((code == 'other' || code == 'custom') && trimmedCustom.isNotEmpty) {
    return trimmedCustom;
  }
  for (final t in kStandardInviteTrades) {
    if (t.code == code) return t.label(locale);
  }
  for (final t in kConstructionTrades) {
    if (t.code == code) return t.label(locale);
  }
  return code.replaceAll('_', ' ');
}

final RegExp _indianTenDigitRe = RegExp(r'^[6-9]\d{9}$');
final RegExp _intlE164Re = RegExp(r'^\+[1-9]\d{7,14}$');

/// Normalizes Indian (`9876543210`, `09876543210`, `919876543210`, `+91...`)
/// or international E.164 mobile numbers cleanly. Returns `null` when invalid.
String? normalizePhoneToE164(String raw) {
  final cleaned = raw.trim().replaceAll(RegExp(r'[\s\-().]+'), '');
  if (cleaned.isEmpty) return null;

  if (_indianTenDigitRe.hasMatch(cleaned)) {
    return '+91$cleaned';
  }
  if (cleaned.startsWith('0') &&
      _indianTenDigitRe.hasMatch(cleaned.substring(1))) {
    return '+91${cleaned.substring(1)}';
  }
  if (cleaned.startsWith('91') &&
      _indianTenDigitRe.hasMatch(cleaned.substring(2))) {
    return '+91${cleaned.substring(2)}';
  }
  if (cleaned.startsWith('+91')) {
    final rest = cleaned.substring(3);
    return _indianTenDigitRe.hasMatch(rest) ? '+91$rest' : null;
  }
  if (_intlE164Re.hasMatch(cleaned)) {
    return cleaned;
  }
  return null;
}

String formatIndianPhoneDisplay(String e164) {
  final trimmed = e164.trim();
  final match = RegExp(r'^\+91(\d{5})(\d{5})$').firstMatch(trimmed);
  if (match != null) {
    return '+91 ${match.group(1)} ${match.group(2)}';
  }
  return trimmed;
}

/// Extracts an invitation token from a full invite URL, `/invite/<token>`, or raw token.
String? extractInviteToken(String rawInput) {
  final trimmed = rawInput.trim();
  if (trimmed.isEmpty) return null;

  final pathMatch = RegExp(r'/invite/([^/?#\s]+)').firstMatch(trimmed);
  final candidate = (pathMatch != null ? pathMatch.group(1)! : trimmed).trim();
  if (candidate.length < 10 || candidate.contains(' ')) return null;
  return candidate;
}

/// Maps backend `roleCode` or login `selectedRole` directly to its role workspace route.
String routeForRoleCode(String? roleCode, {String? selectedLoginRole}) {
  final resolved = roleCode?.trim().isNotEmpty == true
      ? roleCode!.trim()
      : (selectedLoginRole?.trim() ?? '');
  return switch (resolved) {
    'customer' => '/app/customer',
    'worker_subcontractor' || 'worker' => '/app/worker',
    'supervisor_engineer' || 'supervisor' => '/app/supervisor',
    'supplier' => '/app/supplier',
    'accountant' => '/app/accountant',
    'platform_admin' || 'founder' => '/app/admin',
    'contractor_owner' ||
    'contractor_manager' ||
    'contractor_admin' ||
    'contractor' => '/app/contractor',
    _ => '/app',
  };
}
