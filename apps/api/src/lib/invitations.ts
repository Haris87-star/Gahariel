import { toLegacyWorkerTradeType } from '@gahariel/schemas';
import { ApiHttpError, buildAuditInsert } from './d1.js';
import { sha256Hex } from './crypto.js';

export interface RedeemableInvitationRow {
  id: string;
  tenant_id: string;
  role_code: string;
  project_id: string | null;
  customer_id: string | null;
  target_email: string | null;
  target_phone_e164: string | null;
  recipient_name: string | null;
  trade_code: string | null;
  trade_custom_label: string | null;
  invited_by_user_id: string | null;
  expires_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
}

/**
 * Validates that an invitation token resolves to an active, unexpired, unrevoked
 * invitation matching the redeeming email/phone and customer linkage constraints.
 */
export async function loadRedeemableInvitation(
  db: D1Database,
  params: {
    rawToken: string;
    userEmail?: string | null | undefined;
    userPhoneE164?: string | null | undefined;
    userId?: string;
    nowIso?: string;
  },
): Promise<RedeemableInvitationRow> {
  const tokenHash = await sha256Hex(params.rawToken);
  const nowIso = params.nowIso ?? new Date().toISOString();

  const inv = await db
    .prepare(
      `SELECT id, tenant_id, role_code, project_id, customer_id, target_email,
              target_phone_e164, recipient_name, trade_code, trade_custom_label,
              invited_by_user_id, expires_at, accepted_at, revoked_at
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

  if (inv.target_phone_e164 && params.userPhoneE164 !== inv.target_phone_e164) {
    throw new ApiHttpError(
      403,
      'INVITATION_RECIPIENT_MISMATCH',
      'This invitation is bound to a different verified mobile number.',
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
 * Builds D1 statements to bind role-specific operational records (`workers`, `customers`,
 * `projects.customer_id`, `projects.supervisor_user_id`, and `project_memberships`)
 * so invited/assigned users immediately load live site data instead of unlinked empty states.
 */
export async function prepareMemberSiteAutoLinkStatements(
  db: D1Database,
  params: {
    tenantId: string;
    userId: string;
    roleCode: string;
    projectId: string | null;
    customerId?: string | null;
    displayName?: string | null;
    email?: string | null;
    tradeCode?: string | null | undefined;
    tradeCustomLabel?: string | null | undefined;
    actorUserId?: string;
    nowIso: string;
    overwriteWorkerProject?: boolean;
  },
): Promise<D1PreparedStatement[]> {
  const {
    tenantId,
    userId,
    roleCode,
    projectId,
    customerId,
    displayName,
    email,
    tradeCode,
    tradeCustomLabel,
    actorUserId,
    nowIso,
    overwriteWorkerProject = false,
  } = params;
  const statements: D1PreparedStatement[] = [];
  const safeName = (displayName ?? '').trim() || email?.split('@')[0]?.trim() || 'Team Member';
  const createdBy = actorUserId ?? userId;
  const normalizedTradeCode = tradeCode?.trim() || null;
  const normalizedCustomLabel =
    normalizedTradeCode === 'other' || normalizedTradeCode === 'custom'
      ? tradeCustomLabel?.trim() || null
      : null;

  if (projectId && roleCode !== 'contractor_owner') {
    statements.push(
      db
        .prepare(
          `INSERT INTO project_memberships
           (id, tenant_id, project_id, user_id, project_role, status, assigned_by, created_at)
           VALUES (?1, ?2, ?3, ?4, ?5, 'active', ?6, ?7)
           ON CONFLICT (tenant_id, project_id, user_id, project_role)
           DO UPDATE SET status = 'active', revoked_at = NULL, revoked_by = NULL`,
        )
        .bind(`pm_${crypto.randomUUID()}`, tenantId, projectId, userId, roleCode, createdBy, nowIso),
    );
  }

  if (roleCode === 'worker_subcontractor') {
    const alreadyLinked = await db
      .prepare(
        `SELECT id, assigned_project_id
         FROM workers
         WHERE tenant_id = ?1 AND linked_user_id = ?2 AND status = 'active'
         LIMIT 1`,
      )
      .bind(tenantId, userId)
      .first<{ id: string; assigned_project_id: string | null }>();

    if (alreadyLinked) {
      const nextProjectId =
        projectId && (overwriteWorkerProject || !alreadyLinked.assigned_project_id)
          ? projectId
          : alreadyLinked.assigned_project_id;
      if (normalizedTradeCode) {
        statements.push(
          db
            .prepare(
              `UPDATE workers
               SET assigned_project_id = ?1,
                   trade_type = ?2,
                   trade_code = ?3,
                   custom_trade_label = ?4,
                   updated_at = ?5
               WHERE id = ?6 AND tenant_id = ?7`,
            )
            .bind(
              nextProjectId,
              toLegacyWorkerTradeType(normalizedTradeCode),
              normalizedTradeCode,
              normalizedCustomLabel,
              nowIso,
              alreadyLinked.id,
              tenantId,
            ),
        );
      } else if (projectId && (overwriteWorkerProject || !alreadyLinked.assigned_project_id)) {
        statements.push(
          db
            .prepare(
              `UPDATE workers SET assigned_project_id = ?1, updated_at = ?2 WHERE id = ?3 AND tenant_id = ?4`,
            )
            .bind(projectId, nowIso, alreadyLinked.id, tenantId),
        );
      }
    } else {
      const matchingUnlinked = await db
        .prepare(
          `SELECT id, assigned_project_id
           FROM workers
           WHERE tenant_id = ?1
             AND linked_user_id IS NULL
             AND status = 'active'
             AND lower(trim(display_name)) = lower(trim(?2))
           ORDER BY created_at DESC
           LIMIT 1`,
        )
        .bind(tenantId, safeName)
        .first<{ id: string; assigned_project_id: string | null }>();

      if (matchingUnlinked) {
        if (normalizedTradeCode) {
          statements.push(
            db
              .prepare(
                `UPDATE workers
                 SET linked_user_id = ?1,
                     assigned_project_id = COALESCE(?2, assigned_project_id),
                     trade_type = ?3,
                     trade_code = ?4,
                     custom_trade_label = ?5,
                     linked_provenance = COALESCE(linked_provenance, 'invite_redemption'),
                     unlinked_at = NULL,
                     updated_at = ?6
                 WHERE id = ?7 AND tenant_id = ?8 AND linked_user_id IS NULL`,
              )
              .bind(
                userId,
                projectId,
                toLegacyWorkerTradeType(normalizedTradeCode),
                normalizedTradeCode,
                normalizedCustomLabel,
                nowIso,
                matchingUnlinked.id,
                tenantId,
              ),
          );
        } else {
          statements.push(
            db
              .prepare(
                `UPDATE workers
                 SET linked_user_id = ?1,
                     assigned_project_id = COALESCE(?2, assigned_project_id),
                     linked_provenance = COALESCE(linked_provenance, 'invite_redemption'),
                     unlinked_at = NULL,
                     updated_at = ?3
                 WHERE id = ?4 AND tenant_id = ?5 AND linked_user_id IS NULL`,
              )
              .bind(userId, projectId, nowIso, matchingUnlinked.id, tenantId),
          );
        }
      } else {
        const resolvedTradeCode = normalizedTradeCode ?? 'helper';
        statements.push(
          db
            .prepare(
              `INSERT INTO workers
               (id, tenant_id, display_name, trade_type, trade_code, custom_trade_label,
                assigned_project_id, wage_basis, daily_rate_paise, linked_user_id,
                engagement_type, linked_provenance, status, version, created_by, created_at, updated_at)
               VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'daily', 0, ?8, 'daily_wage', 'invite_redemption', 'active', 1, ?9, ?10, ?10)`,
            )
            .bind(
              `wrk_${crypto.randomUUID()}`,
              tenantId,
              safeName,
              toLegacyWorkerTradeType(resolvedTradeCode),
              resolvedTradeCode,
              normalizedCustomLabel,
              projectId,
              userId,
              createdBy,
              nowIso,
            ),
        );
      }
    }
  } else if (roleCode === 'customer') {
    if (customerId) {
      statements.push(
        db
          .prepare(
            `UPDATE customers SET linked_user_id = ?1, updated_at = ?2
             WHERE id = ?3 AND tenant_id = ?4 AND (linked_user_id IS NULL OR linked_user_id = ?1)`,
          )
          .bind(userId, nowIso, customerId, tenantId),
      );
      if (projectId) {
        statements.push(
          db
            .prepare(
              `UPDATE projects SET customer_id = COALESCE(customer_id, ?1), updated_at = ?2
               WHERE id = ?3 AND tenant_id = ?4`,
            )
            .bind(customerId, nowIso, projectId, tenantId),
        );
      }
    } else if (projectId) {
      const projCustomer = await db
        .prepare(
          `SELECT p.customer_id, c.linked_user_id
           FROM projects p
           LEFT JOIN customers c ON c.id = p.customer_id AND c.tenant_id = p.tenant_id
           WHERE p.id = ?1 AND p.tenant_id = ?2`,
        )
        .bind(projectId, tenantId)
        .first<{ customer_id: string | null; linked_user_id: string | null }>();

      if (projCustomer?.customer_id) {
        if (!projCustomer.linked_user_id) {
          statements.push(
            db
              .prepare(
                `UPDATE customers SET linked_user_id = ?1, updated_at = ?2
                 WHERE id = ?3 AND tenant_id = ?4 AND linked_user_id IS NULL`,
              )
              .bind(userId, nowIso, projCustomer.customer_id, tenantId),
          );
        }
      } else if (projCustomer) {
        const newCustomerId = `cus_${crypto.randomUUID()}`;
        statements.push(
          db
            .prepare(
              `INSERT INTO customers
               (id, tenant_id, display_name, email, linked_user_id, created_by, created_at, updated_at)
               VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)`,
            )
            .bind(
              newCustomerId,
              tenantId,
              safeName,
              email ? email.toLowerCase() : null,
              userId,
              createdBy,
              nowIso,
            ),
          db
            .prepare(
              `UPDATE projects SET customer_id = ?1, updated_at = ?2
               WHERE id = ?3 AND tenant_id = ?4 AND customer_id IS NULL`,
            )
            .bind(newCustomerId, nowIso, projectId, tenantId),
        );
      }
    }
  } else if (roleCode === 'supervisor_engineer' && projectId) {
    statements.push(
      db
        .prepare(
          `UPDATE projects SET supervisor_user_id = ?1, updated_at = ?2
           WHERE id = ?3 AND tenant_id = ?4 AND supervisor_user_id IS NULL`,
        )
        .bind(userId, nowIso, projectId, tenantId),
    );
  }

  return statements;
}

/**
 * Builds the atomic D1 statements to consume an invitation, grant tenant membership,
 * link customer/worker/supervisor/project memberships, and write an immutable audit entry.
 */
export async function prepareInvitationRedemptionStatements(
  db: D1Database,
  params: {
    invitation: RedeemableInvitationRow;
    userId: string;
    userDisplayName?: string | null;
    userEmail?: string | null;
    tradeCode?: string | null | undefined;
    tradeCustomLabel?: string | null | undefined;
    nowIso: string;
    correlationId: string;
  },
): Promise<D1PreparedStatement[]> {
  const {
    invitation: inv,
    userId,
    userDisplayName,
    userEmail,
    tradeCode,
    tradeCustomLabel,
    nowIso,
    correlationId,
  } = params;
  const effectiveTradeCode =
    inv.role_code === 'worker_subcontractor'
      ? tradeCode?.trim() || inv.trade_code || null
      : null;
  const effectiveCustomLabel =
    inv.role_code === 'worker_subcontractor' &&
    (effectiveTradeCode === 'other' || effectiveTradeCode === 'custom')
      ? (tradeCode?.trim() ? tradeCustomLabel?.trim() : inv.trade_custom_label?.trim()) || null
      : null;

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

  const autoLinkStatements = await prepareMemberSiteAutoLinkStatements(db, {
    tenantId: inv.tenant_id,
    userId,
    roleCode: inv.role_code,
    projectId: inv.project_id,
    customerId: inv.customer_id,
    displayName: userDisplayName ?? inv.recipient_name,
    email: userEmail ?? inv.target_email,
    tradeCode: effectiveTradeCode,
    tradeCustomLabel: effectiveCustomLabel,
    actorUserId: inv.invited_by_user_id ?? userId,
    nowIso,
  });
  statements.push(...autoLinkStatements);

  statements.push(
    buildAuditInsert(db, {
      tenantId: inv.tenant_id,
      actorUserId: userId,
      actorRole: inv.role_code,
      action: 'INVITATION_ACCEPTED',
      entityType: 'invitation',
      entityId: inv.id,
      correlationId,
      details: {
        projectId: inv.project_id,
        customerId: inv.customer_id,
        tradeCode: effectiveTradeCode,
      },
      createdAt: nowIso,
    }),
  );

  return statements;
}
