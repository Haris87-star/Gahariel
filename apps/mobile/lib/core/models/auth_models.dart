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

class AuthSessionState {
  const AuthSessionState({
    this.user,
    this.activeMembership,
    this.memberships = const [],
    this.csrfToken,
    this.isLoading = false,
  });

  final AuthUser? user;
  final TenantMembership? activeMembership;
  final List<TenantMembership> memberships;
  final String? csrfToken;
  final bool isLoading;

  bool get isAuthenticated => user != null;
}
