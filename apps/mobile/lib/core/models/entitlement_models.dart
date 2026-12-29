import '../i18n/app_strings.dart';

/// Shared parser matching the authoritative flat snake_case response from
/// `GET /api/v1/billing/entitlements` (see `apps/api/src/routes/phase9-commercial.ts`).
///
/// Never grants entitlements locally or defaults missing fields to writable.
class EntitlementSnapshot {
  const EntitlementSnapshot({
    required this.effectiveState,
    required this.planCode,
    required this.activeProjectLimit,
    required this.activeProjectCount,
    required this.canWriteMutations,
    required this.canReadAndExport,
    required this.requiresRenewal,
    required this.trialAlreadyUsed,
    required this.isLifetimeComplimentary,
    this.trialEndsAt,
  });

  final String effectiveState;
  final String planCode;
  final int? activeProjectLimit;
  final int activeProjectCount;
  final bool canWriteMutations;
  final bool canReadAndExport;
  final bool requiresRenewal;
  final bool trialAlreadyUsed;
  final bool isLifetimeComplimentary;
  final String? trialEndsAt;

  /// Returns `null` when the payload is missing or malformed so UI fails
  /// closed instead of fabricating a plan or trial eligibility.
  static EntitlementSnapshot? tryParse(Map<String, dynamic>? json) {
    if (json == null) return null;
    final rawState = json['effective_state'];
    if (rawState is! String || rawState.trim().isEmpty) return null;

    final rawPlan = json['plan_code'];
    final rawLimit = json['active_project_limit'];
    final rawCount = json['active_project_count'];
    final rawTrialEnd = json['trial_ends_at'];

    return EntitlementSnapshot(
      effectiveState: rawState.trim(),
      planCode: (rawPlan is String && rawPlan.trim().isNotEmpty)
          ? rawPlan.trim()
          : 'none',
      activeProjectLimit: rawLimit is num ? rawLimit.toInt() : null,
      activeProjectCount: rawCount is num ? rawCount.toInt() : 0,
      canWriteMutations: json['can_write_mutations'] == true,
      canReadAndExport: json['can_read_and_export'] == true,
      requiresRenewal: json['requires_renewal'] == true,
      trialAlreadyUsed: json['trial_already_used'] == true,
      isLifetimeComplimentary: json['is_lifetime_complimentary'] == true,
      trialEndsAt: rawTrialEnd is String && rawTrialEnd.trim().isNotEmpty
          ? rawTrialEnd.trim()
          : null,
    );
  }

  bool get isTrialEligible =>
      effectiveState == 'unentitled' && !trialAlreadyUsed && !canWriteMutations;

  bool get isComplimentary =>
      effectiveState == 'complimentary' || isLifetimeComplimentary;

  bool get isExpired =>
      effectiveState == 'expired' ||
      (effectiveState == 'unentitled' && trialAlreadyUsed);

  String localizedStateLabel(AppLocale locale) {
    final isKn = locale == AppLocale.kn;
    return switch (effectiveState) {
      'trial' => isKn ? '30-ದಿನಗಳ ಉಚಿತ ಪ್ರಯೋಗ ಸಕ್ರಿಯ' : 'Active Free Trial',
      'paid' => isKn ? 'ಸಕ್ರಿಯ ಚಂದಾದಾರಿಕೆ' : 'Active Subscription',
      'complimentary' => isKn
          ? 'ಗೌರವ ಪೂರಕ ವ್ಯವಹಾರ ಪ್ರವೇಶ'
          : 'Complimentary Business Access',
      'grace' => isKn ? 'ಕೃಪಾ ಅವಧಿ' : 'Grace Period',
      'expired' => isKn ? 'ಪ್ರಯೋಗ / ಯೋಜನೆ ಅವಧಿ ಮುಗಿದಿದೆ' : 'Expired',
      'suspended' => isKn ? 'ತಾತ್ಕಾಲಿಕವಾಗಿ ಸ್ಥಗಿತ' : 'Suspended',
      'unentitled' => trialAlreadyUsed
          ? (isKn ? 'ಓದಲು ಮತ್ತು ರಫ್ತು ಮಾತ್ರ' : 'Read & Export Only')
          : (isKn ? 'ಪ್ರಯೋಗ ಸಕ್ರಿಯಗೊಂಡಿಲ್ಲ' : 'Trial Not Started'),
      _ => isKn ? 'ಸ್ಥಿತಿ ಪರಿಶೀಲಿಸಿ' : 'Check Plan Status',
    };
  }

  String localizedPlanLabel(AppLocale locale) {
    final isKn = locale == AppLocale.kn;
    if (isLifetimeComplimentary) {
      return isKn ? 'ಫೌಂಡಿಂಗ್ ವ್ಯವಹಾರ' : 'Founding Business';
    }
    return switch (planCode) {
      'individual_contractor' =>
        isKn ? 'ವೈಯಕ್ತಿಕ ಗುತ್ತಿಗೆದಾರ' : 'Individual Contractor',
      'growth_contractor' => isKn ? 'ಗ್ರೋಥ್ ಗುತ್ತಿಗೆದಾರ' : 'Growth Contractor',
      'enterprise' => isKn ? 'ಎಂಟರ್‌ಪ್ರೈಸ್' : 'Enterprise',
      'none' || '' => isKn ? 'ಯೋಜನೆ ಆಯ್ಕೆಯಾಗಿಲ್ಲ' : 'No Active Plan',
      _ => planCode.replaceAll('_', ' '),
    };
  }
}
