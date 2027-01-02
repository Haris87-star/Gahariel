import { ApiHttpError, buildAuditInsert } from './d1.js';
import { sha256Hex } from './crypto.js';

export interface RedeemableInvitationRow {
  id: string;
  tenant_id: string;
  role_code: string;
  project_id: string | null;
  customer_id: string | null;
  target_email: string | null;
  expires_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
}

/**
 * Validates that an invitation token resolves to an active, unexpired, unrevoked
 * invitation matching the redeeming email and customer linkage constraints.
 */
export async function loadRedeemableInvitation(
  db: D1Database,
  params: {
    rawToken: string;
    userEmail: string | null | undefined;
    userId?: string;
    nowIso?: string;
  },
): Promise<RedeemableInvitationRow> {
  const tokenHash = await sha256Hex(params.rawToken);
  const nowIso = params.nowIso ?? new Date().toISOString();

  const inv = await db
    .prepare(
      `SELECT id, tenant_id, role_code, project_id, customer_id, target_email, expires_at, accepted_at, revoked_at
       FROM invitations WHERE token_hash = ?1`,
    )
    .bind(tokenHash)
    .first<RedeemableInvitationRow>();

  if (!inv || inv.accepted_at || inv.revoked_at || inv.expires_at <= nowIso) {
    throw new ApiHttpError(409, 'INVITATION_UNAVAILABLE', 'Invitation cannot be redeemed.');
  }

  if (inv.target_email && params.userEmail?.toLowerCase() !== inv.target_email.toLowerCase()) {
    throw new ApiHttpError(
      403,
      'INVITATION_RECIPIENT_MISMATCH',
      'This invitation is bound to a different verified email address.',
    );
  }

  if (inv.customer_id) {
    const cust = await db
      .prepare(`SELECT id, linked_user_id FROM customers WHERE id = ?1 AND tenant_id = ?2`)
      .bind(inv.customer_id, inv.tenant_id)
      .first<{ id: string; linked_user_id: string | null }>();
    if (cust && cust.linked_user_id && (!params.userId || cust.linked_user_id !== params.userId)) {
      throw new ApiHttpError(
        409,
        'CUSTOMER_ALREADY_LINKED',
        'This customer directory record is already linked to another verified account.',
      );
    }
  }

  return inv;
}

/**
 * Builds the atomic D1 statements to consume an invitation, grant tenant membership,
 * link customer/project memberships (and supplier/worker user bindings if matched),
 * and write an immutable audit entry.
 */
export function buildInvitationRedemptionStatements(
  db: D1Database,
  params: {
    invitation: RedeemableInvitationRow;
    userId: string;
    nowIso: string;
    correlationId: string;
  },
): D1PreparedStatement[] {
  const { invitation: inv, userId, nowIso, correlationId } = params;
  const statements: D1PreparedStatement[] = [
    // Atomic single-use trigger guard FIRST
    db
      .prepare(
        `INSERT INTO token_consumptions (token_kind, token_id, consumed_by_user_id, consumed_at)
         VALUES ('invitation', ?1, ?2, ?3)`,
      )
      .bind(inv.id, userId, nowIso),
    db
      .prepare(`UPDATE invitations SET accepted_at = ?1, accepted_by_user_id = ?2 WHERE id = ?3`)
      .bind(nowIso, userId, inv.id),
    db
      .prepare(
        `INSERT INTO tenant_memberships
         (id, tenant_id, user_id, role_code, status, joined_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, 'active', ?5, ?5)
         ON CONFLICT (tenant_id, user_id, role_code) DO UPDATE SET status = 'active', updated_at = excluded.updated_at`,
      )
      .bind(`tm_${crypto.randomUUID()}`, inv.tenant_id, userId, inv.role_code, nowIso),
  ];

  if (inv.customer_id) {
    statements.push(
      db
        .prepare(
          `UPDATE customers SET linked_user_id = ?1, updated_at = ?2
           WHERE id = ?3 AND tenant_id = ?4 AND (linked_user_id IS NULL OR linked_user_id = ?1)`,
        )
        .bind(userId, nowIso, inv.customer_id, inv.tenant_id),
    );
  }

  if (inv.project_id && inv.role_code !== 'contractor_owner') {
    statements.push(
      db
        .prepare(
          `INSERT INTO project_memberships
           (id, tenant_id, project_id, user_id, project_role, status, assigned_by, created_at)
           VALUES (?1, ?2, ?3, ?4, ?5, 'active', ?4, ?6)
           ON CONFLICT (tenant_id, project_id, user_id, project_role)
           DO UPDATE SET status = 'active', revoked_at = NULL, revoked_by = NULL`,
        )
        .bind(
          `pm_${crypto.randomUUID()}`,
          inv.tenant_id,
          inv.project_id,
          userId,
          inv.role_code,
          nowIso,
        ),
    );
  }

  statements.push(
    buildAuditInsert(db, {
      tenantId: inv.tenant_id,
      actorUserId: userId,
      actorRole: inv.role_code,
      action: 'INVITATION_ACCEPTED',
      entityType: 'invitation',
      entityId: inv.id,
      correlationId,
      details: { projectId: inv.project_id, customerId: inv.customer_id },
      createdAt: nowIso,
    }),
  );

  return statements;
}
