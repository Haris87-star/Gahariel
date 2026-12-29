enum AppLocale { kn, en }

class TradeInfo {
  const TradeInfo({required this.code, required this.en, required this.kn});

  final String code;
  final String en;
  final String kn;

  String label(AppLocale locale) => locale == AppLocale.kn ? kn : en;
}

const List<TradeInfo> kConstructionTrades = [
  TradeInfo(code: 'mason', en: 'Mason', kn: 'ಮೇಸ್ತ್ರಿ / ಗಾರೆ ಕೆಲಸಗಾರ'),
  TradeInfo(code: 'helper', en: 'Helper', kn: 'ಸಹಾಯಕ'),
  TradeInfo(
    code: 'maistri',
    en: 'Maistri / Crew Leader',
    kn: 'ಮೈಸ್ತ್ರಿ / ತಂಡದ ನಾಯಕ',
  ),
  TradeInfo(code: 'carpenter', en: 'Carpenter', kn: 'ಬಡಗಿ'),
  TradeInfo(
    code: 'shuttering_carpenter',
    en: 'Shuttering Carpenter',
    kn: 'ಶಟರಿಂಗ್ ಬಡಗಿ',
  ),
  TradeInfo(
    code: 'centring_worker',
    en: 'Centring Worker',
    kn: 'ಸೆಂಟರಿಂಗ್ ಕೆಲಸಗಾರ',
  ),
  TradeInfo(
    code: 'scaffolder',
    en: 'Scaffolder',
    kn: 'ಸ್ಕ್ಯಾಫೋಲ್ಡರ್ / ಅಟ್ಟಣಿಗೆ ಕೆಲಸಗಾರ',
  ),
  TradeInfo(
    code: 'steel_fixer',
    en: 'Bar Bender / Steel Fixer',
    kn: 'ಕಬ್ಬಿಣದ ಕೆಲಸಗಾರ / ಬಾರ್ ಬೆಂಡರ್',
  ),
  TradeInfo(
    code: 'concrete_worker',
    en: 'Concrete Worker',
    kn: 'ಕಾಂಕ್ರೀಟ್ ಕೆಲಸಗಾರ',
  ),
  TradeInfo(
    code: 'waterproofing_specialist',
    en: 'Waterproofing Specialist',
    kn: 'ವಾಟರ್‌ಪ್ರೂಫಿಂಗ್ ತಜ್ಞ',
  ),
  TradeInfo(
    code: 'granite_flooring_worker',
    en: 'Granite / Flooring Worker',
    kn: 'ಗ್ರಾನೈಟ್ / ನೆಲಹಾಸು ಕೆಲಸಗಾರ',
  ),
  TradeInfo(
    code: 'pop_gypsum_worker',
    en: 'POP / Gypsum Worker',
    kn: 'ಪಿಒಪಿ / ಜಿಪ್ಸಮ್ ಕೆಲಸಗಾರ',
  ),
  TradeInfo(
    code: 'fabricator',
    en: 'Fabricator',
    kn: 'ಫ್ಯಾಬ್ರಿಕೇಟರ್ / ಲೋಹ ರಚನೆಗಾರ',
  ),
  TradeInfo(
    code: 'excavation_jcb_operator',
    en: 'Excavation / JCB Operator',
    kn: 'ಅಗೆತ / ಜೆಸಿಬಿ ಆಪರೇಟರ್',
  ),
  TradeInfo(
    code: 'hvac_technician',
    en: 'HVAC Technician',
    kn: 'ಎಚ್‌ವಿಎಸಿ / ಎಸಿ ತಂತ್ರಜ್ಞ',
  ),
  TradeInfo(
    code: 'aluminium_glass_installer',
    en: 'Aluminium / Glass Installer',
    kn: 'ಅಲ್ಯೂಮಿನಿಯಂ / ಗಾಜು ಅಳವಡಿಕೆಗಾರ',
  ),
  TradeInfo(
    code: 'demolition_worker',
    en: 'Demolition Worker',
    kn: 'ಕೆಡವುವ ಕೆಲಸಗಾರ',
  ),
  TradeInfo(
    code: 'borewell_worker',
    en: 'Borewell Worker',
    kn: 'ಬೋರ್‌ವೆಲ್ ಕೆಲಸಗಾರ',
  ),
  TradeInfo(
    code: 'equipment_operator',
    en: 'Equipment Operator',
    kn: 'ಯಂತ್ರೋಪಕರಣ ಆಪರೇಟರ್',
  ),
  TradeInfo(
    code: 'site_security_guard',
    en: 'Site Security Guard',
    kn: 'ಸೈಟ್ ಭದ್ರತಾ ಸಿಬ್ಬಂದಿ',
  ),
  TradeInfo(code: 'electrician', en: 'Electrician', kn: 'ಎಲೆಕ್ಟ್ರಿಷಿಯನ್'),
  TradeInfo(code: 'plumber', en: 'Plumber', kn: 'ಪ್ಲಂಬರ್'),
  TradeInfo(code: 'painter', en: 'Painter', kn: 'ಪೇಂಟರ್'),
  TradeInfo(code: 'tile_worker', en: 'Tile Worker', kn: 'ಟೈಲ್ಸ್ ಕೆಲಸಗಾರ'),
  TradeInfo(code: 'welder', en: 'Welder', kn: 'ವೆಲ್ಡರ್'),
  TradeInfo(
    code: 'custom',
    en: 'Custom Trade (Contractor-Defined)',
    kn: 'ವಿಶೇಷ / ಕಸ್ಟಮ್ ಕೆಲಸ',
  ),
  TradeInfo(code: 'other', en: 'Other Trade', kn: 'ಇತರ ಕೆಲಸ'),
];

String formatInrFromPaise(int paise) {
  final negative = paise < 0;
  final absPaise = paise.abs();
  final rupees = absPaise ~/ 100;
  final rem = absPaise % 100;
  final s = rupees.toString();
  final buf = StringBuffer();
  if (s.length <= 3) {
    buf.write(s);
  } else {
    final lastThree = s.substring(s.length - 3);
    final rest = s.substring(0, s.length - 3);
    final parts = <String>[];
    for (var i = rest.length; i > 0; i -= 2) {
      final start = (i - 2) < 0 ? 0 : i - 2;
      parts.insert(0, rest.substring(start, i));
    }
    buf.write('${parts.join(',')},$lastThree');
  }
  if (rem > 0) {
    buf.write('.${rem.toString().padLeft(2, '0')}');
  }
  return '${negative ? '-' : ''}₹$buf';
}

bool isProjectActive(Map<String, dynamic> project) {
  final st = (project['status'] as String? ?? '').toLowerCase();
  return st == 'active' || st == 'planning' || st == 'in_progress';
}

Map<String, dynamic>? pickDefaultProject(List<Map<String, dynamic>> projects) {
  if (projects.isEmpty) return null;
  for (final p in projects) {
    if (isProjectActive(p)) return p;
  }
  return projects.first;
}

String formatOptionalInrFromPaise(int? paise) {
  if (paise == null) return '—';
  return formatInrFromPaise(paise);
}

String humanizeStatus(String raw, AppLocale locale) {
  final isKn = locale == AppLocale.kn;
  switch (raw.trim().toLowerCase()) {
    case 'not_started':
      return isKn ? 'ಪ್ರಾರಂಭವಾಗಿಲ್ಲ' : 'Not Started';
    case 'planning':
    case 'planned':
      return isKn ? 'ಯೋಜನೆ ಹಂತ' : 'Planning';
    case 'active':
    case 'in_progress':
    case 'ongoing':
      return isKn ? 'ಪ್ರಗತಿಯಲ್ಲಿದೆ' : 'In Progress';
    case 'on_hold':
    case 'paused':
      return isKn ? 'ತಡೆಹಿಡಿಯಲಾಗಿದೆ' : 'On Hold';
    case 'completed':
    case 'construction_completed':
      return isKn ? 'ನಿರ್ಮಾಣ ಪೂರ್ಣ' : 'Completed';
    case 'contractor_reported':
      return isKn ? 'ಗುತ್ತಿಗೆದಾರರ ವರದಿ' : 'Reported for Handover';
    case 'customer_acknowledged':
    case 'handed_over':
      return isKn ? 'ಗ್ರಾಹಕರಿಂದ ಸ್ವೀಕೃತ' : 'Handed Over';
    case 'settled':
    case 'closed':
      return isKn ? 'ಪೂರ್ಣ ಇತ್ಯರ್ಥ' : 'Settled';
    case 'warranty_open':
      return isKn ? 'ವಾರಂಟಿ ಚಾಲ್ತಿಯಲ್ಲಿದೆ' : 'Warranty Active';
    case 'warranty_closed':
      return isKn ? 'ವಾರಂಟಿ ಮುಕ್ತಾಯ' : 'Warranty Closed';
    case 'pending':
      return isKn ? 'ಬಾಕಿ ಇದೆ' : 'Pending';
    case 'approved':
      return isKn ? 'ಅನುಮೋದಿತ' : 'Approved';
    case 'issued':
      return isKn ? 'ನೀಡಲಾಗಿದೆ' : 'Issued';
    case 'draft':
      return isKn ? 'ಕರಡು' : 'Draft';
    case 'acknowledged':
      return isKn ? 'ಒಪ್ಪಲಾಗಿದೆ' : 'Acknowledged';
    case 'declined':
      return isKn ? 'ತಿರಸ್ಕರಿಸಲಾಗಿದೆ' : 'Declined';
    case 'assigned':
      return isKn ? 'ನಿಯೋಜಿಸಲಾಗಿದೆ' : 'Assigned';
    case 'present':
      return isKn ? 'ಹಾಜರು' : 'Present';
    case 'absent':
      return isKn ? 'ಗೈರು' : 'Absent';
    case 'half_day':
      return isKn ? 'ಅರ್ಧ ದಿನ' : 'Half Day';
    case 'paid':
      return isKn ? 'ಪಾವತಿಸಲಾಗಿದೆ' : 'Paid';
    case 'unpaid':
      return isKn ? 'ಪಾವತಿ ಬಾಕಿ' : 'Unpaid';
    case 'verified':
      return isKn ? 'ಪರಿಶೀಲಿತ' : 'Verified';
    case 'rejected':
      return isKn ? 'ತಿರಸ್ಕೃತ' : 'Rejected';
    case 'morning':
      return isKn ? 'ಬೆಳಗಿನ ಪಾಳಿ' : 'Morning Shift';
    case 'afternoon':
      return isKn ? 'ಮಧ್ಯಾಹ್ನದ ಪಾಳಿ' : 'Afternoon Shift';
    case 'night':
      return isKn ? 'ರಾತ್ರಿ ಪಾಳಿ' : 'Night Shift';
    case 'full_day':
      return isKn ? 'ಪೂರ್ಣ ದಿನ' : 'Full Day';
    case 'contractor_owner':
      return isKn ? 'ಗುತ್ತಿಗೆದಾರರು (ಮಾಲೀಕರು)' : 'Contractor Owner';
    case 'contractor_manager':
      return isKn ? 'ಯೋಜನಾ ವ್ಯವಸ್ಥಾಪಕರು' : 'Project Manager';
    case 'supervisor_engineer':
      return isKn ? 'ಸೈಟ್ ಮೇಲ್ವಿಚಾರಕರು' : 'Site Supervisor';
    case 'worker_subcontractor':
      return isKn ? 'ಕಾರ್ಮಿಕರು / ಉಪ-ಗುತ್ತಿಗೆದಾರ' : 'Worker / Subcontractor';
    case 'supplier':
      return isKn ? 'ಸಾಮಗ್ರಿ ಪೂರೈಕೆದಾರರು' : 'Material Supplier';
    case 'accountant':
      return isKn ? 'ಲೆಕ್ಕಪರಿಶೋಧಕರು' : 'Accountant';
    case 'customer':
      return isKn ? 'ಮನೆ ಮಾಲೀಕರು / ಗ್ರಾಹಕ' : 'Customer';
    case 'platform_admin':
      return isKn ? 'ವೇದಿಕೆ ನಿರ್ವಾಹಕರು' : 'Platform Admin';
    default:
      return raw.replaceAll('_', ' ');
  }
}

class S {
  static String t(AppLocale locale, String kn, String en) =>
      locale == AppLocale.kn ? kn : en;
}
