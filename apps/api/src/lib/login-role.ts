import type { LoginRole } from '@gahariel/schemas';
import { ApiHttpError } from './d1.js';

export interface LoginRoleMembershipRow {
  tenant_id: string;
  role_code: string;
  status: string;
}

const CONTRACTOR_LOGIN_ROLES = new Set([
  'contractor_owner',
  'contractor_admin',
  'contractor_manager',
]);

const ROLE_MISMATCH_MESSAGE =
  'This account does not have access to the selected role. Please choose your assigned role to sign in.';
const ROLE_MISMATCH_MESSAGE_KN =
  'ಈ ಖಾತೆಗೆ ಆಯ್ಕೆಮಾಡಿದ ಪಾತ್ರಕ್ಕೆ ಪ್ರವೇಶವಿಲ್ಲ. ದಯವಿಟ್ಟು ನಿಮ್ಮ ನಿಯೋಜಿತ ಪಾತ್ರವನ್ನು ಆರಿಸಿ ಸೈನ್ ಇನ್ ಮಾಡಿ.';

function redirectForMembershipRole(roleCode: string | undefined): string {
  switch (roleCode) {
    case 'contractor_owner':
    case 'contractor_admin':
    case 'contractor_manager':
      return '/app/contractor';
    case 'supervisor_engineer':
      return '/app/supervisor';
    case 'customer':
      return '/app/customer';
    case 'worker_subcontractor':
      return '/app/worker';
    case 'supplier':
      return '/app/supplier';
    case 'accountant':
      return '/app/accountant';
    default:
      return '/app';
  }
}

export async function loadActiveLoginMemberships(
  db: D1Database,
  userId: string,
): Promise<LoginRoleMembershipRow[]> {
  const res = await db
    .prepare(
      `SELECT tm.tenant_id, tm.role_code, tm.status
       FROM tenant_memberships tm
       JOIN tenants t ON t.id = tm.tenant_id
       WHERE tm.user_id = ?1
         AND tm.status = 'active'
         AND t.status = 'active'
       ORDER BY tm.joined_at ASC, tm.tenant_id ASC`,
    )
    .bind(userId)
    .all<LoginRoleMembershipRow>();
  return res.results ?? [];
}

/**
 * Resolves the active tenant and post-login destination for a verified user and optional `selectedRole`.
 * Strictly enforces role access only AFTER credential verification succeeds.
 */
export function resolveMembershipForLoginRole(
  user: { is_platform_admin: number | boolean },
  memberships: readonly LoginRoleMembershipRow[],
  selectedRole?: LoginRole,
): {
  selectedRole?: LoginRole;
  activeTenantId: string | null;
  redirectTo: string;
} {
  const activeMemberships = memberships.filter((m) => m.status === 'active');
  const isPlatformAdmin = user.is_platform_admin === 1 || user.is_platform_admin === true;

  if (!selectedRole) {
    const first = activeMemberships[0];
    return {
      activeTenantId: first?.tenant_id ?? null,
      redirectTo: isPlatformAdmin ? '/app/admin' : redirectForMembershipRole(first?.role_code),
    };
  }

  if (selectedRole === 'founder') {
    if (!isPlatformAdmin) {
      throw new ApiHttpError(403, 'ROLE_MISMATCH', ROLE_MISMATCH_MESSAGE, {
        messageKn: ROLE_MISMATCH_MESSAGE_KN,
      });
    }
    return {
      selectedRole: 'founder',
      activeTenantId: activeMemberships[0]?.tenant_id ?? null,
      redirectTo: '/app/admin',
    };
  }

  if (selectedRole === 'contractor') {
    const match = activeMemberships.find((m) => CONTRACTOR_LOGIN_ROLES.has(m.role_code));
    if (!match) {
      throw new ApiHttpError(403, 'ROLE_MISMATCH', ROLE_MISMATCH_MESSAGE, {
        messageKn: ROLE_MISMATCH_MESSAGE_KN,
      });
    }
    return {
      selectedRole: 'contractor',
      activeTenantId: match.tenant_id,
      redirectTo: '/app/contractor',
    };
  }

  const exactMatch = activeMemberships.find((m) => m.role_code === selectedRole);
  if (!exactMatch) {
    throw new ApiHttpError(403, 'ROLE_MISMATCH', ROLE_MISMATCH_MESSAGE, {
      messageKn: ROLE_MISMATCH_MESSAGE_KN,
    });
  }

  return {
    selectedRole,
    activeTenantId: exactMatch.tenant_id,
    redirectTo: redirectForMembershipRole(exactMatch.role_code),
  };
}
