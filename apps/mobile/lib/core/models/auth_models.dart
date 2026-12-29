class AuthUser {
  const AuthUser({
    required this.id,
    required this.displayName,
    this.email,
    this.phoneE164,
    required this.isPlatformAdmin,
  });

  final String id;
  final String displayName;
  final String? email;
  final String? phoneE164;
  final bool isPlatformAdmin;

  factory AuthUser.fromJson(Map<String, dynamic> json) {
    return AuthUser(
      id: json['id'] as String? ?? '',
      displayName:
          json['displayName'] as String? ??
          json['display_name'] as String? ??
          '',
      email: json['email'] as String?,
      phoneE164: json['phoneE164'] as String?,
      isPlatformAdmin:
          json['isPlatformAdmin'] == true || json['is_platform_admin'] == 1,
    );
  }
}

class TenantMembership {
  const TenantMembership({
    required this.tenantId,
    required this.tenantName,
    required this.roleCode,
    this.tenantSlug,
  });

  final String tenantId;
  final String tenantName;
  final String roleCode;
  final String? tenantSlug;

  factory TenantMembership.fromJson(Map<String, dynamic> json) {
    return TenantMembership(
      tenantId:
          json['tenantId'] as String? ?? json['tenant_id'] as String? ?? '',
      tenantName:
          json['tenantName'] as String? ??
          json['tenant_name'] as String? ??
          'Gahariel',
      roleCode:
          json['roleCode'] as String? ??
          json['role_code'] as String? ??
          'contractor_owner',
      tenantSlug:
          json['tenantSlug'] as String? ?? json['tenant_slug'] as String?,
    );
  }
}

class AuthChannels {
  const AuthChannels({
    this.password = true,
    this.passkey = true,
    this.emailOtp = false,
    this.emailRecovery = false,
    this.smsOtp = false,
    this.whatsappOtp = false,
  });

  final bool password;
  final bool passkey;
  final bool emailOtp;
  final bool emailRecovery;
  final bool smsOtp;
  final bool whatsappOtp;

  factory AuthChannels.fromJson(Map<String, dynamic>? json) {
    if (json == null) return const AuthChannels();
    return AuthChannels(
      password: json['password'] as bool? ?? true,
      passkey: json['passkey'] as bool? ?? true,
      emailOtp: json['emailOtp'] as bool? ?? false,
      emailRecovery: json['emailRecovery'] as bool? ?? false,
      smsOtp: json['smsOtp'] as bool? ?? false,
      whatsappOtp: json['whatsappOtp'] as bool? ?? false,
    );
  }
}

class AuthSessionState {
  const AuthSessionState({
    this.user,
    this.activeMembership,
    this.memberships = const [],
    this.csrfToken,
    this.authChannels = const AuthChannels(),
    this.isLoading = false,
    this.isOfflineUnverified = false,
  });

  final AuthUser? user;
  final TenantMembership? activeMembership;
  final List<TenantMembership> memberships;
  final String? csrfToken;
  final AuthChannels authChannels;
  final bool isLoading;

  /// True only when restored from tenant-scoped local cache during a network
  /// outage while holding a local session cookie. Never proof of a live server
  /// session; privileged mutations remain blocked until reconnected.
  final bool isOfflineUnverified;

  bool get isAuthenticated => user != null;
}
