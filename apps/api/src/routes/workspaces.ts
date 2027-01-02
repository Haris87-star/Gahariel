import { Hono } from 'hono';
import { z } from 'zod';
import {
  constructionTradeCodeSchema,
  createBusinessRequestSchema,
  createInvitationRequestSchema,
  normalizePhoneToE164,
  projectCreateV3Schema,
  supportGrantCreateSchema,
  switchWorkspaceRequestSchema,
  tenantRoleSchema,
  toLegacyWorkerTradeType,
  updateMemberTradeSchema,
} from '@gahariel/schemas';
import { setSessionCookie } from '../lib/cookies.js';
import { randomTokenBase64Url, sha256Hex, slugifyBusinessName } from '../lib/crypto.js';
import { ApiHttpError, buildAuditInsert, executeAtomicBatch, requireDb } from '../lib/d1.js';
import { prepareProjectQuotaReservationStatements } from '../lib/entitlement-service.js';
import {
  loadRedeemableInvitation,
  prepareInvitationRedemptionStatements,
  prepareMemberSiteAutoLinkStatements,
} from '../lib/invitations.js';
import { parsePagination, verifyCustomerInTenant } from '../lib/phase3-helpers.js';
import { parseValidatedJson } from '../lib/validation.js';
import {
  requireAuth,
  requireCsrf,
  requireEntitledTenantRole,
  requireTenantRole,
  SESSION_ABSOLUTE_TTL_SECONDS,
  SESSION_IDLE_TTL_SECONDS,
} from '../middleware/auth.js';
import type { AppEnv } from '../types.js';

const assignProjectMemberSchema = z.object({
  userId: z.string().min(4).max(64),
  projectRole: tenantRoleSchema.exclude(['contractor_owner']),
});

const assignWorkspaceMemberSiteSchema = z.object({
  projectId: z.string().min(4).max(80),
  tradeCode: constructionTradeCodeSchema.optional(),
  tradeCustomLabel: z.string().trim().max(80).nullable().optional(),
});

const acceptInvitationBodySchema = z
  .object({
    tradeCode: constructionTradeCodeSchema.optional(),
    tradeCustomLabel: z.string().trim().max(80).optional(),
  })
  .optional();

function buildAutoSiteCode(name: string): string {
  const slug =
    name
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 10) || 'SITE';
  const rand = crypto.randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase();
  return `${slug}-${rand}`;
}

export function createWorkspaceRoutes(): Hono<AppEnv> {
  const routes = new Hono<AppEnv>();

  // 1. Authenticated Business / Tenant Creation (Idempotent to prevent duplicate businesses)
  routes.post('/businesses', requireAuth, requireCsrf, async (c) => {
    const db = requireDb(c.env?.DB);
    const user = c.get('user')!;
    const currentSession = c.get('session')!;
    const body = await parseValidatedJson(c, createBusinessRequestSchema);
    const nowIso = new Date().toISOString();

    const existingIdem = await db
      .prepare(
        `SELECT response_status, response_body_json
         FROM idempotency_keys
         WHERE tenant_id = 'platform' AND user_id = ?1 AND client_mutation_id = ?2 AND endpoint = '/api/v1/businesses'`,
      )
      .bind(user.id, body.clientMutationId)
      .first<{ response_status: number; response_body_json: string }>();

    if (existingIdem) {
      return c.json(JSON.parse(existingIdem.response_body_json) as Record<string, unknown>, 201);
    }

    const tenantId = `ten_${crypto.randomUUID()}`;
    const slug = slugifyBusinessName(body.name);
    const responsePayload = {
      ok: true,
      request_id: c.get('requestId'),
      data: {
        tenantId,
        slug,
        name: body.name,
        city: body.city,
        roleCode: 'contractor_owner',
      },
    };

    const nextSessionId = `ses_${crypto.randomUUID()}`;
    const rawSessionToken = randomTokenBase64Url(32);
    const rawCsrfSecret = randomTokenBase64Url(32);
    const [tokenHash, csrfSecretHash] = await Promise.all([
      sha256Hex(rawSessionToken),
      sha256Hex(rawCsrfSecret),
    ]);
    const idleExpiresAt = new Date(Date.now() + SESSION_IDLE_TTL_SECONDS * 1000).toISOString();
    const expiresAt = new Date(Date.now() + SESSION_ABSOLUTE_TTL_SECONDS * 1000).toISOString();
    const idemExpires = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    await executeAtomicBatch(db, [
      db
        .prepare(
          `INSERT INTO idempotency_keys
           (id, tenant_id, user_id, client_mutation_id, endpoint, request_sha256, response_status, response_body_json, created_at, expires_at)
           VALUES (?1, 'platform', ?2, ?3, '/api/v1/businesses', ?4, 201, ?5, ?6, ?7)`,
        )
        .bind(
          `idm_${crypto.randomUUID()}`,
          user.id,
          body.clientMutationId,
          await sha256Hex(JSON.stringify(body)),
          JSON.stringify(responsePayload),
          nowIso,
          idemExpires,
        ),
      db
        .prepare(
          `INSERT INTO tenants (id, slug, name, legal_name, city, owner_user_id, created_at, updated_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)`,
        )
        .bind(tenantId, slug, body.name, body.legalName ?? null, body.city, user.id, nowIso),
      db
        .prepare(
          `INSERT INTO tenant_memberships
           (id, tenant_id, user_id, role_code, status, joined_at, updated_at)
           VALUES (?1, ?2, ?3, 'contractor_owner', 'active', ?4, ?4)`,
        )
        .bind(`tm_${crypto.randomUUID()}`, tenantId, user.id, nowIso),
      db
        .prepare(`UPDATE sessions SET revoked_at = ?1 WHERE id = ?2`)
        .bind(nowIso, currentSession.id),
      db
        .prepare(
          `INSERT INTO sessions
           (id, user_id, token_hash, csrf_secret_hash, active_tenant_id, auth_method, recent_auth_at, idle_expires_at, expires_at, created_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
        )
        .bind(
          nextSessionId,
          user.id,
          tokenHash,
          csrfSecretHash,
          tenantId,
          currentSession.authMethod,
          currentSession.recentAuthAt,
          idleExpiresAt,
          expiresAt,
          nowIso,
        ),
      buildAuditInsert(db, {
        tenantId,
        actorUserId: user.id,
        actorRole: 'contractor_owner',
        action: 'BUSINESS_CREATED',
        entityType: 'tenant',
        entityId: tenantId,
        correlationId: c.get('requestId'),
        details: { name: body.name, city: body.city },
        createdAt: nowIso,
      }),
    ]);

    setSessionCookie(c, rawSessionToken, SESSION_ABSOLUTE_TTL_SECONDS);
    return c.json(responsePayload, 201);
  });

  // 2. List User's Authorized Workspaces
  routes.get('/businesses', requireAuth, (c) => {
    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: {
        activeTenantId: c.get('session')?.activeTenantId ?? null,
        memberships: c.get('memberships') ?? [],
      },
    });
  });

  // 3. Switch Active Workspace (Verifies membership + rotates session token)
  routes.post('/workspaces/switch', requireAuth, requireCsrf, async (c) => {
    const db = requireDb(c.env?.DB);
    const user = c.get('user')!;
    const currentSession = c.get('session')!;
    const memberships = c.get('memberships') ?? [];
    const body = await parseValidatedJson(c, switchWorkspaceRequestSchema);

    const target = memberships.find((m) => m.tenantId === body.tenantId);
    if (!target) {
      throw new ApiHttpError(
        403,
        'TENANT_ACCESS_DENIED',
        'You do not hold an active membership in the requested workspace.',
      );
    }
    if (target.tenantStatus !== 'active') {
      throw new ApiHttpError(403, 'TENANT_SUSPENDED', 'Target business workspace is suspended.');
    }

    const nowIso = new Date().toISOString();
    const nextSessionId = `ses_${crypto.randomUUID()}`;
    const rawSessionToken = randomTokenBase64Url(32);
    const rawCsrfSecret = randomTokenBase64Url(32);
    const [tokenHash, csrfSecretHash] = await Promise.all([
      sha256Hex(rawSessionToken),
      sha256Hex(rawCsrfSecret),
    ]);
    const idleExpiresAt = new Date(Date.now() + SESSION_IDLE_TTL_SECONDS * 1000).toISOString();
    const expiresAt = new Date(Date.now() + SESSION_ABSOLUTE_TTL_SECONDS * 1000).toISOString();

    await executeAtomicBatch(db, [
      db
        .prepare(`UPDATE sessions SET revoked_at = ?1 WHERE id = ?2`)
        .bind(nowIso, currentSession.id),
      db
        .prepare(
          `INSERT INTO sessions
           (id, user_id, token_hash, csrf_secret_hash, active_tenant_id, auth_method, recent_auth_at, idle_expires_at, expires_at, created_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
        )
        .bind(
          nextSessionId,
          user.id,
          tokenHash,
          csrfSecretHash,
          target.tenantId,
          currentSession.authMethod,
          currentSession.recentAuthAt,
          idleExpiresAt,
          expiresAt,
          nowIso,
        ),
      buildAuditInsert(db, {
        tenantId: target.tenantId,
        actorUserId: user.id,
        actorRole: target.roleCode,
        action: 'WORKSPACE_SWITCHED',
        entityType: 'tenant',
        entityId: target.tenantId,
        correlationId: c.get('requestId'),
        createdAt: nowIso,
      }),
    ]);

    setSessionCookie(c, rawSessionToken, SESSION_ABSOLUTE_TTL_SECONDS);
    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: { activeMembership: target },
    });
  });

  // 4. Tenant Invitations & Workspace Team Members (Create, List, Revoke)
  routes.get(
    '/workspaces/members',
    requireAuth,
    requireTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const active = c.get('activeMembership')!;

      const [memberRows, projectMemberRows, workerTradeRows] = await Promise.all([
        db
          .prepare(
            `SELECT tm.id, tm.user_id, tm.role_code, tm.status, tm.joined_at,
                    u.display_name, u.email, u.phone_e164
             FROM tenant_memberships tm
             JOIN users u ON u.id = tm.user_id
             WHERE tm.tenant_id = ?1
             ORDER BY CASE tm.status WHEN 'active' THEN 0 ELSE 1 END, tm.joined_at ASC`,
          )
          .bind(active.tenantId)
          .all<{
            id: string;
            user_id: string;
            role_code: string;
            status: string;
            joined_at: string;
            display_name: string;
            email: string | null;
            phone_e164: string | null;
          }>(),
        db
          .prepare(
            `SELECT pm.id AS membership_id, pm.user_id, pm.project_id, pm.project_role,
                    p.code AS project_code, p.name AS project_name
             FROM project_memberships pm
             JOIN projects p ON p.id = pm.project_id AND p.tenant_id = pm.tenant_id
             WHERE pm.tenant_id = ?1 AND pm.status = 'active'
             ORDER BY p.name ASC`,
          )
          .bind(active.tenantId)
          .all<{
            membership_id: string;
            user_id: string;
            project_id: string;
            project_role: string;
            project_code: string;
            project_name: string;
          }>(),
        db
          .prepare(
            `SELECT linked_user_id, trade_code, trade_type, custom_trade_label
             FROM workers
             WHERE tenant_id = ?1 AND linked_user_id IS NOT NULL AND status = 'active'
             ORDER BY created_at DESC`,
          )
          .bind(active.tenantId)
          .all<{
            linked_user_id: string;
            trade_code: string | null;
            trade_type: string;
            custom_trade_label: string | null;
          }>(),
      ]);

      const sitesByUser = new Map<
        string,
        Array<{
          membershipId: string;
          projectId: string;
          projectCode: string;
          projectName: string;
          projectRole: string;
        }>
      >();
      for (const pm of projectMemberRows.results ?? []) {
        const list = sitesByUser.get(pm.user_id) ?? [];
        list.push({
          membershipId: pm.membership_id,
          projectId: pm.project_id,
          projectCode: pm.project_code,
          projectName: pm.project_name,
          projectRole: pm.project_role,
        });
        sitesByUser.set(pm.user_id, list);
      }

      const tradeByUser = new Map<
        string,
        { tradeCode: string; tradeCustomLabel: string | null }
      >();
      for (const w of workerTradeRows.results ?? []) {
        if (!tradeByUser.has(w.linked_user_id)) {
          tradeByUser.set(w.linked_user_id, {
            tradeCode: w.trade_code ?? w.trade_type,
            tradeCustomLabel: w.custom_trade_label ?? null,
          });
        }
      }

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          members: (memberRows.results ?? []).map((m) => {
            const tradeInfo =
              m.role_code === 'worker_subcontractor' ? tradeByUser.get(m.user_id) : undefined;
            return {
              id: m.id,
              userId: m.user_id,
              displayName: m.display_name,
              email: m.email,
              phoneE164: m.phone_e164,
              roleCode: m.role_code,
              status: m.status,
              joinedAt: m.joined_at,
              assignedSites: sitesByUser.get(m.user_id) ?? [],
              tradeCode: tradeInfo?.tradeCode ?? null,
              tradeCustomLabel: tradeInfo?.tradeCustomLabel ?? null,
            };
          }),
        },
      });
    },
  );

  routes.post(
    '/workspaces/members/:membershipId/revoke',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const membershipId = c.req.param('membershipId');
      const nowIso = new Date().toISOString();

      const target = await db
        .prepare(
          `SELECT id, user_id, role_code, status
           FROM tenant_memberships
           WHERE id = ?1 AND tenant_id = ?2`,
        )
        .bind(membershipId, active.tenantId)
        .first<{ id: string; user_id: string; role_code: string; status: string }>();

      if (!target || target.status !== 'active') {
        throw new ApiHttpError(
          404,
          'WORKSPACE_MEMBER_NOT_FOUND',
          'Active workspace member not found.',
        );
      }
      if (target.role_code === 'contractor_owner') {
        throw new ApiHttpError(
          409,
          'OWNER_CANNOT_BE_REMOVED',
          'Business owners cannot be removed from their own workspace.',
        );
      }
      if (target.user_id === user.id) {
        throw new ApiHttpError(
          409,
          'SELF_REVOKE_BLOCKED',
          'You cannot revoke your own active workspace access.',
        );
      }

      await executeAtomicBatch(db, [
        db
          .prepare(
            `UPDATE tenant_memberships
             SET status = 'removed', updated_at = ?1
             WHERE id = ?2 AND tenant_id = ?3 AND status = 'active'`,
          )
          .bind(nowIso, membershipId, active.tenantId),
        db
          .prepare(
            `UPDATE project_memberships
             SET status = 'revoked', revoked_at = ?1, revoked_by = ?2
             WHERE tenant_id = ?3 AND user_id = ?4 AND status = 'active'`,
          )
          .bind(nowIso, user.id, active.tenantId, target.user_id),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'WORKSPACE_MEMBER_REVOKED',
          entityType: 'tenant_membership',
          entityId: membershipId,
          correlationId: c.get('requestId'),
          details: { targetUserId: target.user_id, roleCode: target.role_code },
          createdAt: nowIso,
        }),
      ]);

      return c.json({ ok: true, request_id: c.get('requestId'), data: { revoked: true } });
    },
  );

  routes.post(
    '/workspaces/members/:membershipId/assign-site',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const membershipId = c.req.param('membershipId');
      const body = await parseValidatedJson(c, assignWorkspaceMemberSiteSchema);
      const nowIso = new Date().toISOString();

      const [memberRow, projectRow] = await Promise.all([
        db
          .prepare(
            `SELECT tm.id, tm.user_id, tm.role_code, tm.status, u.display_name, u.email
             FROM tenant_memberships tm
             JOIN users u ON u.id = tm.user_id
             WHERE tm.id = ?1 AND tm.tenant_id = ?2`,
          )
          .bind(membershipId, active.tenantId)
          .first<{
            id: string;
            user_id: string;
            role_code: string;
            status: string;
            display_name: string;
            email: string | null;
          }>(),
        db
          .prepare(`SELECT id, code, name FROM projects WHERE id = ?1 AND tenant_id = ?2`)
          .bind(body.projectId, active.tenantId)
          .first<{ id: string; code: string; name: string }>(),
      ]);

      if (!memberRow || memberRow.status !== 'active') {
        throw new ApiHttpError(
          404,
          'WORKSPACE_MEMBER_NOT_FOUND',
          'Active workspace member not found.',
        );
      }
      if (!projectRow) {
        throw new ApiHttpError(
          404,
          'PROJECT_NOT_FOUND',
          'Target project does not belong to your active business.',
        );
      }

      const statements = await prepareMemberSiteAutoLinkStatements(db, {
        tenantId: active.tenantId,
        userId: memberRow.user_id,
        roleCode: memberRow.role_code,
        projectId: projectRow.id,
        displayName: memberRow.display_name,
        email: memberRow.email,
        tradeCode: memberRow.role_code === 'worker_subcontractor' ? body.tradeCode : undefined,
        tradeCustomLabel:
          memberRow.role_code === 'worker_subcontractor' ? body.tradeCustomLabel : undefined,
        actorUserId: user.id,
        nowIso,
        overwriteWorkerProject: true,
      });

      statements.push(
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'PROJECT_MEMBER_ASSIGNED',
          entityType: 'project',
          entityId: projectRow.id,
          correlationId: c.get('requestId'),
          details: { targetUserId: memberRow.user_id, projectRole: memberRow.role_code },
          createdAt: nowIso,
        }),
      );

      await executeAtomicBatch(db, statements);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          assigned: true,
          projectId: projectRow.id,
          projectCode: projectRow.code,
          projectName: projectRow.name,
        },
      });
    },
  );

  routes.patch(
    '/workspaces/members/:membershipId/trade',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const membershipId = c.req.param('membershipId');
      const body = await parseValidatedJson(c, updateMemberTradeSchema);
      const nowIso = new Date().toISOString();

      const memberRow = await db
        .prepare(
          `SELECT tm.id, tm.user_id, tm.role_code, tm.status, u.display_name
           FROM tenant_memberships tm
           JOIN users u ON u.id = tm.user_id
           WHERE tm.id = ?1 AND tm.tenant_id = ?2`,
        )
        .bind(membershipId, active.tenantId)
        .first<{
          id: string;
          user_id: string;
          role_code: string;
          status: string;
          display_name: string;
        }>();

      if (!memberRow || memberRow.status !== 'active') {
        throw new ApiHttpError(
          404,
          'WORKSPACE_MEMBER_NOT_FOUND',
          'Active workspace member not found.',
        );
      }
      if (memberRow.role_code !== 'worker_subcontractor') {
        throw new ApiHttpError(
          400,
          'TRADE_ONLY_FOR_WORKERS',
          'Construction trade specialization applies only to workers and subcontractors.',
        );
      }

      const customLabel =
        body.tradeCode === 'other' ? body.tradeCustomLabel?.trim() || null : null;
      const legacyTradeType = toLegacyWorkerTradeType(body.tradeCode);

      const existingWorker = await db
        .prepare(
          `SELECT id FROM workers
           WHERE tenant_id = ?1 AND linked_user_id = ?2 AND status = 'active'
           ORDER BY created_at DESC LIMIT 1`,
        )
        .bind(active.tenantId, memberRow.user_id)
        .first<{ id: string }>();

      const statements: D1PreparedStatement[] = [];
      if (existingWorker) {
        statements.push(
          db
            .prepare(
              `UPDATE workers
               SET trade_type = ?1,
                   trade_code = ?2,
                   custom_trade_label = ?3,
                   updated_at = ?4
               WHERE id = ?5 AND tenant_id = ?6`,
            )
            .bind(
              legacyTradeType,
              body.tradeCode,
              customLabel,
              nowIso,
              existingWorker.id,
              active.tenantId,
            ),
        );
      } else {
        const siteRow = await db
          .prepare(
            `SELECT project_id FROM project_memberships
             WHERE tenant_id = ?1 AND user_id = ?2 AND status = 'active'
             LIMIT 1`,
          )
          .bind(active.tenantId, memberRow.user_id)
          .first<{ project_id: string }>();

        statements.push(
          db
            .prepare(
              `INSERT INTO workers
               (id, tenant_id, display_name, trade_type, trade_code, custom_trade_label,
                assigned_project_id, wage_basis, daily_rate_paise, linked_user_id,
                engagement_type, linked_provenance, status, version, created_by, created_at, updated_at)
               VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'daily', 0, ?8, 'daily_wage', 'team_trade_update', 'active', 1, ?9, ?10, ?10)`,
            )
            .bind(
              `wrk_${crypto.randomUUID()}`,
              active.tenantId,
              memberRow.display_name,
              legacyTradeType,
              body.tradeCode,
              customLabel,
              siteRow?.project_id ?? null,
              memberRow.user_id,
              user.id,
              nowIso,
            ),
        );
      }

      statements.push(
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'WORKER_TRADE_UPDATED',
          entityType: 'tenant_membership',
          entityId: membershipId,
          correlationId: c.get('requestId'),
          details: {
            targetUserId: memberRow.user_id,
            tradeCode: body.tradeCode,
            tradeCustomLabel: customLabel,
          },
          createdAt: nowIso,
        }),
      );

      await executeAtomicBatch(db, statements);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          updated: true,
          tradeCode: body.tradeCode,
          tradeCustomLabel: customLabel,
        },
      });
    },
  );

  routes.post(
    '/workspaces/members/:membershipId/reset-link',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const membershipId = c.req.param('membershipId');
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();

      const target = await db
        .prepare(
          `SELECT tm.id, tm.user_id, tm.role_code, tm.status, u.display_name, u.phone_e164, u.is_platform_admin
           FROM tenant_memberships tm
           JOIN users u ON u.id = tm.user_id
           WHERE tm.id = ?1 AND tm.tenant_id = ?2`,
        )
        .bind(membershipId, active.tenantId)
        .first<{
          id: string;
          user_id: string;
          role_code: string;
          status: string;
          display_name: string;
          phone_e164: string | null;
          is_platform_admin: number;
        }>();

      if (!target || target.status !== 'active') {
        throw new ApiHttpError(
          404,
          'WORKSPACE_MEMBER_NOT_FOUND',
          'Active workspace member not found.',
        );
      }
      if (target.role_code === 'contractor_owner' || target.is_platform_admin === 1) {
        throw new ApiHttpError(
          403,
          'RESET_LINK_FORBIDDEN',
          'Owner and platform admin accounts must use self-service recovery.',
        );
      }

      const rawToken = randomTokenBase64Url(32);
      const tokenHash = await sha256Hex(rawToken);
      const linkId = `prl_${crypto.randomUUID()}`;
      const expiresAt = new Date(nowMs + 15 * 60 * 1000).toISOString();

      await executeAtomicBatch(db, [
        db
          .prepare(
            `UPDATE password_reset_links SET consumed_at = ?1
             WHERE user_id = ?2 AND consumed_at IS NULL`,
          )
          .bind(nowIso, target.user_id),
        db
          .prepare(
            `INSERT INTO password_reset_links
             (id, tenant_id, user_id, issued_by_user_id, token_hash, expires_at, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`,
          )
          .bind(linkId, active.tenantId, target.user_id, user.id, tokenHash, expiresAt, nowIso),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'PASSWORD_RESET_LINK_ISSUED',
          entityType: 'user',
          entityId: target.user_id,
          correlationId: c.get('requestId'),
          details: { membershipId, expiresAt },
          createdAt: nowIso,
        }),
      ]);

      return c.json(
        {
          ok: true,
          request_id: c.get('requestId'),
          data: {
            resetPath: `/recover?token=${rawToken}`,
            resetToken: rawToken,
            expiresAt,
            phoneE164: target.phone_e164,
            displayName: target.display_name,
          },
        },
        201,
      );
    },
  );

  routes.post(
    '/tenants/invitations',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const body = await parseValidatedJson(c, createInvitationRequestSchema);

      let projectName: string | null = null;
      if (body.projectId) {
        const proj = await db
          .prepare(`SELECT id, name FROM projects WHERE id = ?1 AND tenant_id = ?2`)
          .bind(body.projectId, active.tenantId)
          .first<{ id: string; name: string }>();
        if (!proj) {
          throw new ApiHttpError(
            404,
            'PROJECT_NOT_FOUND',
            'Target project does not belong to your active business.',
          );
        }
        projectName = proj.name;
      }
      if (body.customerId) {
        await verifyCustomerInTenant(db, active.tenantId, body.customerId);
      }

      const rawTargetPhone = body.targetPhone ?? body.targetPhoneE164;
      let normalizedTargetPhone: string | null = null;
      if (rawTargetPhone) {
        normalizedTargetPhone = normalizePhoneToE164(rawTargetPhone);
        if (!normalizedTargetPhone) {
          throw new ApiHttpError(
            400,
            'INVALID_PHONE',
            'Enter a valid 10-digit Indian mobile number (+91) or international phone number.',
            {
              messageKn: 'ದಯವಿಟ್ಟು ಮಾನ್ಯ 10-ಅಂಕಿಯ ಮೊಬೈಲ್ ಸಂಖ್ಯೆಯನ್ನು ನಮೂದಿಸಿ (+91).',
            },
          );
        }
      }

      const tradeCode =
        body.roleCode === 'worker_subcontractor' ? (body.tradeCode ?? null) : null;
      const tradeCustomLabel =
        tradeCode === 'other' ? (body.tradeCustomLabel?.trim() || null) : null;

      const rawToken = randomTokenBase64Url(32);
      const tokenHash = await sha256Hex(rawToken);
      const invitationId = `inv_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      const expiresAt = new Date(Date.now() + body.expiresInHours * 3600 * 1000).toISOString();

      await executeAtomicBatch(db, [
        db
          .prepare(
            `INSERT INTO invitations
             (id, tenant_id, role_code, project_id, customer_id, target_email, target_phone_e164, recipient_name, trade_code, trade_custom_label, token_hash, expires_at, invited_by_user_id, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)`,
          )
          .bind(
            invitationId,
            active.tenantId,
            body.roleCode,
            body.projectId ?? null,
            body.customerId ?? null,
            body.targetEmail ? body.targetEmail.toLowerCase() : null,
            normalizedTargetPhone,
            body.recipientName ?? null,
            tradeCode,
            tradeCustomLabel,
            tokenHash,
            expiresAt,
            user.id,
            nowIso,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'INVITATION_CREATED',
          entityType: 'invitation',
          entityId: invitationId,
          correlationId: c.get('requestId'),
          details: {
            roleCode: body.roleCode,
            projectId: body.projectId ?? null,
            customerId: body.customerId ?? null,
            tradeCode,
          },
          createdAt: nowIso,
        }),
      ]);

      return c.json(
        {
          ok: true,
          request_id: c.get('requestId'),
          data: {
            id: invitationId,
            roleCode: body.roleCode,
            projectId: body.projectId ?? null,
            projectName,
            customerId: body.customerId ?? null,
            recipientName: body.recipientName ?? null,
            tradeCode,
            tradeCustomLabel,
            targetEmail: body.targetEmail?.toLowerCase() ?? null,
            targetPhone: normalizedTargetPhone,
            expiresAt,
            invitePath: `/invite/${rawToken}`,
            inviteToken: rawToken,
          },
        },
        201,
      );
    },
  );

  routes.get(
    '/tenants/invitations',
    requireAuth,
    requireTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const active = c.get('activeMembership')!;
      const rows = await db
        .prepare(
          `SELECT i.id, i.role_code, i.project_id, p.name AS project_name, p.code AS project_code,
                  i.customer_id, i.target_email, i.target_phone_e164, i.recipient_name,
                  i.trade_code, i.trade_custom_label,
                  i.expires_at, i.accepted_at, i.revoked_at, i.created_at
           FROM invitations i
           LEFT JOIN projects p ON p.id = i.project_id AND p.tenant_id = i.tenant_id
           WHERE i.tenant_id = ?1
           ORDER BY i.created_at DESC
           LIMIT 50`,
        )
        .bind(active.tenantId)
        .all<{
          id: string;
          role_code: string;
          project_id: string | null;
          project_name: string | null;
          project_code: string | null;
          customer_id: string | null;
          target_email: string | null;
          target_phone_e164: string | null;
          recipient_name: string | null;
          trade_code: string | null;
          trade_custom_label: string | null;
          expires_at: string;
          accepted_at: string | null;
          revoked_at: string | null;
          created_at: string;
        }>();

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { invitations: rows.results ?? [] },
      });
    },
  );

  routes.post(
    '/tenants/invitations/:id/revoke',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const invId = c.req.param('id');
      const nowIso = new Date().toISOString();

      const res = await db
        .prepare(
          `UPDATE invitations SET revoked_at = ?1
           WHERE id = ?2 AND tenant_id = ?3 AND accepted_at IS NULL AND revoked_at IS NULL`,
        )
        .bind(nowIso, invId, active.tenantId)
        .run();

      if ((res.meta.changes ?? 0) === 0) {
        throw new ApiHttpError(
          404,
          'INVITATION_NOT_REVOCABLE',
          'Pending invitation not found in your business.',
        );
      }

      await buildAuditInsert(db, {
        tenantId: active.tenantId,
        actorUserId: user.id,
        actorRole: active.roleCode,
        action: 'INVITATION_REVOKED',
        entityType: 'invitation',
        entityId: invId,
        correlationId: c.get('requestId'),
        createdAt: nowIso,
      }).run();

      return c.json({ ok: true, request_id: c.get('requestId'), data: { revoked: true } });
    },
  );

  // 5. Public Invitation Metadata Lookup & Authenticated Single-Use Redemption
  routes.get('/invitations/:token', async (c) => {
    const db = requireDb(c.env?.DB);
    const tokenHash = await sha256Hex(c.req.param('token'));
    const nowIso = new Date().toISOString();

    const row = await db
      .prepare(
        `SELECT i.id, i.role_code, i.target_email, i.target_phone_e164, i.recipient_name,
                i.trade_code, i.trade_custom_label, i.expires_at, i.accepted_at, i.revoked_at,
                t.name AS tenant_name, p.name AS project_name
         FROM invitations i
         JOIN tenants t ON t.id = i.tenant_id
         LEFT JOIN projects p ON p.id = i.project_id AND p.tenant_id = i.tenant_id
         WHERE i.token_hash = ?1`,
      )
      .bind(tokenHash)
      .first<{
        id: string;
        role_code: string;
        target_email: string | null;
        target_phone_e164: string | null;
        recipient_name: string | null;
        trade_code: string | null;
        trade_custom_label: string | null;
        expires_at: string;
        accepted_at: string | null;
        revoked_at: string | null;
        tenant_name: string;
        project_name: string | null;
      }>();

    if (!row || row.accepted_at || row.revoked_at || row.expires_at <= nowIso) {
      throw new ApiHttpError(
        404,
        'INVITATION_UNAVAILABLE',
        'This invitation link is expired, revoked, or already redeemed.',
      );
    }

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: {
        tenantName: row.tenant_name,
        projectName: row.project_name,
        roleCode: row.role_code,
        recipientName: row.recipient_name,
        tradeCode: row.trade_code ?? null,
        tradeCustomLabel: row.trade_custom_label ?? null,
        requiresEmailMatch: Boolean(row.target_email),
        requiresPhoneMatch: Boolean(row.target_phone_e164),
        targetEmail: row.target_email ?? null,
        targetPhone: row.target_phone_e164 ?? null,
        targetEmailHint: row.target_email
          ? row.target_email.replace(/(^.).*(@.*$)/, '$1***$2')
          : null,
        expiresAt: row.expires_at,
      },
    });
  });

  routes.post('/invitations/:token/accept', requireAuth, requireCsrf, async (c) => {
    const db = requireDb(c.env?.DB);
    const user = c.get('user')!;
    const currentSession = c.get('session')!;
    const nowIso = new Date().toISOString();
    const rawBody = await c.req.json().catch(() => ({}));
    const parsedBody = acceptInvitationBodySchema.safeParse(rawBody);
    if (!parsedBody.success) {
      throw new ApiHttpError(400, 'VALIDATION_ERROR', 'Invalid invitation acceptance payload.');
    }

    const inv = await loadRedeemableInvitation(db, {
      rawToken: c.req.param('token'),
      userEmail: user.email,
      userPhoneE164: user.phoneE164,
      userId: user.id,
      nowIso,
    });

    const statements: D1PreparedStatement[] = await prepareInvitationRedemptionStatements(db, {
      invitation: inv,
      userId: user.id,
      userDisplayName: user.displayName,
      userEmail: user.email,
      tradeCode: parsedBody.data?.tradeCode,
      tradeCustomLabel: parsedBody.data?.tradeCustomLabel,
      nowIso,
      correlationId: c.get('requestId'),
    });

    // Rotate session into the newly joined tenant
    const nextSessionId = `ses_${crypto.randomUUID()}`;
    const rawSessionToken = randomTokenBase64Url(32);
    const rawCsrfSecret = randomTokenBase64Url(32);
    const [sesHash, csrfHash] = await Promise.all([
      sha256Hex(rawSessionToken),
      sha256Hex(rawCsrfSecret),
    ]);
    statements.push(
      db
        .prepare(`UPDATE sessions SET revoked_at = ?1 WHERE id = ?2`)
        .bind(nowIso, currentSession.id),
      db
        .prepare(
          `INSERT INTO sessions
           (id, user_id, token_hash, csrf_secret_hash, active_tenant_id, auth_method, recent_auth_at, idle_expires_at, expires_at, created_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
        )
        .bind(
          nextSessionId,
          user.id,
          sesHash,
          csrfHash,
          inv.tenant_id,
          currentSession.authMethod,
          currentSession.recentAuthAt,
          new Date(Date.now() + SESSION_IDLE_TTL_SECONDS * 1000).toISOString(),
          new Date(Date.now() + SESSION_ABSOLUTE_TTL_SECONDS * 1000).toISOString(),
          nowIso,
        ),
    );

    await executeAtomicBatch(db, statements);
    setSessionCookie(c, rawSessionToken, SESSION_ABSOLUTE_TTL_SECONDS);

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: {
        accepted: true,
        tenantId: inv.tenant_id,
        roleCode: inv.role_code,
        projectId: inv.project_id,
      },
    });
  });

  // 6. Scoped Project Access & Field-Level Privacy Boundary (Phase 2 RBAC Verification)
  routes.post(
    '/projects',
    requireAuth,
    requireCsrf,
    requireTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const body = await parseValidatedJson(c, projectCreateV3Schema);
      const projectId = `prj_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      const resolvedCity = body.city;
      const resolvedCode = body.code ?? buildAutoSiteCode(body.name);
      const resolvedAddress = body.siteAddress ?? resolvedCity;

      if (body.customerId) {
        await verifyCustomerInTenant(db, active.tenantId, body.customerId);
      }

      const quotaReservation = await prepareProjectQuotaReservationStatements(db, {
        tenantId: active.tenantId,
        userId: user.id,
        route: '/api/v1/projects',
        nowIso,
      });

      await executeAtomicBatch(db, [
        ...quotaReservation.statements,
        db
          .prepare(
            `INSERT INTO projects
             (id, tenant_id, code, name, name_kn, customer_id, site_address, city, construction_category,
              scope_summary, start_date, target_end_date, supervisor_user_id, estimated_cost_paise,
              created_by, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?16)`,
          )
          .bind(
            projectId,
            active.tenantId,
            resolvedCode,
            body.name,
            body.nameKn ?? null,
            body.customerId ?? null,
            resolvedAddress,
            resolvedCity,
            body.constructionCategory,
            body.scopeSummary ?? null,
            body.startDate ?? null,
            body.targetEndDate ?? null,
            body.supervisorUserId ?? null,
            body.estimatedCostPaise,
            user.id,
            nowIso,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'PROJECT_CREATED',
          entityType: 'project',
          entityId: projectId,
          correlationId: c.get('requestId'),
          createdAt: nowIso,
        }),
      ]);

      return c.json(
        {
          ok: true,
          request_id: c.get('requestId'),
          data: {
            id: projectId,
            code: resolvedCode,
            name: body.name,
            customerId: body.customerId ?? null,
            constructionCategory: body.constructionCategory,
          },
        },
        201,
      );
    },
  );

  routes.get(
    '/projects',
    requireAuth,
    requireTenantRole([
      'contractor_owner',
      'contractor_manager',
      'supervisor_engineer',
      'worker_subcontractor',
      'customer',
      'supplier',
      'accountant',
    ]),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const { limit, offset } = parsePagination(c);
      const q = (c.req.query('q') ?? '').trim().toLowerCase();
      const statusFilter = c.req.query('status')?.trim() || null;
      const includeArchived = c.req.query('includeArchived') === '1';

      const tenantWideRole =
        active.roleCode === 'contractor_owner' ||
        active.roleCode === 'contractor_manager' ||
        active.roleCode === 'accountant';

      const conditions = ['p.tenant_id = ?1'];
      const binds: unknown[] = [active.tenantId];

      if (!tenantWideRole) {
        binds.push(user.id);
        conditions.push(
          `EXISTS (SELECT 1 FROM project_memberships pm WHERE pm.project_id = p.id AND pm.tenant_id = p.tenant_id AND pm.user_id = ?${binds.length} AND pm.status = 'active')`,
        );
      }
      if (!includeArchived) {
        conditions.push('p.archived_at IS NULL');
      }
      if (statusFilter) {
        binds.push(statusFilter);
        conditions.push(`p.status = ?${binds.length}`);
      }
      if (q) {
        const pattern = `%${q}%`;
        binds.push(pattern);
        const idx = binds.length;
        conditions.push(
          `(LOWER(p.name) LIKE ?${idx} OR LOWER(p.code) LIKE ?${idx} OR LOWER(p.site_address) LIKE ?${idx} OR LOWER(p.city) LIKE ?${idx})`,
        );
      }

      const sql = `SELECT p.id, p.code, p.name, p.name_kn, p.customer_id, c.display_name AS customer_name,
                          p.site_address, p.city, p.construction_category, p.scope_summary, p.status,
                          p.start_date, p.target_end_date, p.estimated_cost_paise, p.agreed_contract_paise,
                          p.supervisor_user_id, p.cover_photo_url, p.archived_at, p.version
                   FROM projects p
                   LEFT JOIN customers c ON c.id = p.customer_id AND c.tenant_id = p.tenant_id
                   WHERE ${conditions.join(' AND ')}
                   ORDER BY p.created_at DESC
                   LIMIT ?${binds.length + 1} OFFSET ?${binds.length + 2}`;

      const res = await db
        .prepare(sql)
        .bind(...binds, limit, offset)
        .all<{
          id: string;
          code: string;
          name: string;
          name_kn: string | null;
          customer_id: string | null;
          customer_name: string | null;
          site_address: string;
          city: string;
          construction_category: string;
          scope_summary: string | null;
          status: string;
          start_date: string | null;
          target_end_date: string | null;
          estimated_cost_paise: number;
          agreed_contract_paise: number | null;
          supervisor_user_id: string | null;
          cover_photo_url: string | null;
          archived_at: string | null;
          version: number;
        }>();

      const includePrivateCosts = tenantWideRole;

      // Explicit allow-listed DTO mapping: customer/worker/supplier/supervisor NEVER receive estimated_cost_paise
      const projects = (res.results ?? []).map((p) =>
        includePrivateCosts
          ? {
              id: p.id,
              code: p.code,
              name: p.name,
              nameKn: p.name_kn,
              customerId: p.customer_id,
              customerName: p.customer_name,
              siteAddress: p.site_address,
              city: p.city,
              constructionCategory: p.construction_category,
              scopeSummary: p.scope_summary,
              status: p.status,
              startDate: p.start_date,
              targetEndDate: p.target_end_date,
              estimatedCostPaise: p.estimated_cost_paise,
              agreedContractPaise: p.agreed_contract_paise,
              supervisorUserId: p.supervisor_user_id,
              coverPhotoUrl: p.cover_photo_url ?? null,
              archivedAt: p.archived_at,
              version: p.version,
            }
          : {
              id: p.id,
              code: p.code,
              name: p.name,
              nameKn: p.name_kn,
              siteAddress: p.site_address,
              city: p.city,
              constructionCategory: p.construction_category,
              status: p.status,
              coverPhotoUrl: p.cover_photo_url ?? null,
            },
      );

      return c.json({ ok: true, request_id: c.get('requestId'), data: { projects } });
    },
  );

  routes.get(
    '/projects/:projectId',
    requireAuth,
    requireTenantRole([
      'contractor_owner',
      'contractor_manager',
      'supervisor_engineer',
      'worker_subcontractor',
      'customer',
      'supplier',
      'accountant',
    ]),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');

      const project = await db
        .prepare(
          `SELECT p.id, p.code, p.name, p.name_kn, p.customer_id, c.display_name AS customer_name,
                  p.site_address, p.city, p.construction_category, p.scope_summary, p.status,
                  p.start_date, p.target_end_date, p.estimated_cost_paise, p.agreed_contract_paise,
                  p.supervisor_user_id, p.cover_photo_url, p.archived_at, p.version
           FROM projects p
           LEFT JOIN customers c ON c.id = p.customer_id AND c.tenant_id = p.tenant_id
           WHERE p.id = ?1 AND p.tenant_id = ?2`,
        )
        .bind(projectId, active.tenantId)
        .first<{
          id: string;
          code: string;
          name: string;
          name_kn: string | null;
          customer_id: string | null;
          customer_name: string | null;
          site_address: string;
          city: string;
          construction_category: string;
          scope_summary: string | null;
          status: string;
          start_date: string | null;
          target_end_date: string | null;
          estimated_cost_paise: number;
          agreed_contract_paise: number | null;
          supervisor_user_id: string | null;
          cover_photo_url: string | null;
          archived_at: string | null;
          version: number;
        }>();

      if (!project) {
        throw new ApiHttpError(404, 'PROJECT_NOT_FOUND', 'Project not found.');
      }

      const tenantWide =
        active.roleCode === 'contractor_owner' ||
        active.roleCode === 'contractor_manager' ||
        active.roleCode === 'accountant';

      if (!tenantWide) {
        const pm = await db
          .prepare(
            `SELECT id FROM project_memberships
             WHERE tenant_id = ?1 AND project_id = ?2 AND user_id = ?3 AND status = 'active'`,
          )
          .bind(active.tenantId, projectId, user.id)
          .first<{ id: string }>();

        if (!pm) {
          throw new ApiHttpError(
            403,
            'PROJECT_ACCESS_DENIED',
            'You are not assigned to this project.',
          );
        }
      }

      const includePrivateCosts = tenantWide;
      const dto = includePrivateCosts
        ? {
            id: project.id,
            code: project.code,
            name: project.name,
            nameKn: project.name_kn,
            customerId: project.customer_id,
            customerName: project.customer_name,
            siteAddress: project.site_address,
            city: project.city,
            constructionCategory: project.construction_category,
            scopeSummary: project.scope_summary,
            status: project.status,
            startDate: project.start_date,
            targetEndDate: project.target_end_date,
            estimatedCostPaise: project.estimated_cost_paise,
            agreedContractPaise: project.agreed_contract_paise,
            supervisorUserId: project.supervisor_user_id,
            coverPhotoUrl: project.cover_photo_url ?? null,
            archivedAt: project.archived_at,
            version: project.version,
          }
        : {
            id: project.id,
            code: project.code,
            name: project.name,
            nameKn: project.name_kn,
            siteAddress: project.site_address,
            city: project.city,
            constructionCategory: project.construction_category,
            status: project.status,
            coverPhotoUrl: project.cover_photo_url ?? null,
          };

      return c.json({ ok: true, request_id: c.get('requestId'), data: { project: dto } });
    },
  );

  routes.get(
    '/projects/:projectId/members',
    requireAuth,
    requireTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');

      const rows = await db
        .prepare(
          `SELECT pm.id, pm.user_id, pm.project_role, pm.status, pm.revoked_at, pm.created_at,
                  u.display_name, u.email
           FROM project_memberships pm
           JOIN users u ON u.id = pm.user_id
           WHERE pm.tenant_id = ?1 AND pm.project_id = ?2
           ORDER BY pm.created_at DESC`,
        )
        .bind(active.tenantId, projectId)
        .all<{
          id: string;
          user_id: string;
          project_role: string;
          status: string;
          revoked_at: string | null;
          created_at: string;
          display_name: string;
          email: string | null;
        }>();

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          members: (rows.results ?? []).map((m) => ({
            id: m.id,
            userId: m.user_id,
            projectRole: m.project_role,
            status: m.status,
            revokedAt: m.revoked_at,
            createdAt: m.created_at,
            displayName: m.display_name,
            email: m.email,
          })),
        },
      });
    },
  );

  routes.post(
    '/projects/:projectId/members/:membershipId/revoke',
    requireAuth,
    requireCsrf,
    requireTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      const membershipId = c.req.param('membershipId');
      const nowIso = new Date().toISOString();

      const res = await db
        .prepare(
          `UPDATE project_memberships
           SET status = 'revoked', revoked_at = ?1, revoked_by = ?2
           WHERE id = ?3 AND tenant_id = ?4 AND project_id = ?5 AND status = 'active'`,
        )
        .bind(nowIso, user.id, membershipId, active.tenantId, projectId)
        .run();

      if ((res.meta.changes ?? 0) === 0) {
        throw new ApiHttpError(
          404,
          'PROJECT_MEMBER_NOT_FOUND',
          'Active project membership not found.',
        );
      }

      await buildAuditInsert(db, {
        tenantId: active.tenantId,
        actorUserId: user.id,
        actorRole: active.roleCode,
        action: 'PROJECT_MEMBER_ACCESS_REVOKED',
        entityType: 'project_membership',
        entityId: membershipId,
        correlationId: c.get('requestId'),
        details: { projectId },
        createdAt: nowIso,
      }).run();

      return c.json({ ok: true, request_id: c.get('requestId'), data: { revoked: true } });
    },
  );

  routes.post(
    '/projects/:projectId/members',
    requireAuth,
    requireCsrf,
    requireTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      const body = await parseValidatedJson(c, assignProjectMemberSchema);
      const nowIso = new Date().toISOString();

      await executeAtomicBatch(db, [
        db
          .prepare(
            `INSERT INTO project_memberships
             (id, tenant_id, project_id, user_id, project_role, assigned_by, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`,
          )
          .bind(
            `pm_${crypto.randomUUID()}`,
            active.tenantId,
            projectId,
            body.userId,
            body.projectRole,
            user.id,
            nowIso,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'PROJECT_MEMBER_ASSIGNED',
          entityType: 'project',
          entityId: projectId,
          correlationId: c.get('requestId'),
          details: { targetUserId: body.userId, projectRole: body.projectRole },
          createdAt: nowIso,
        }),
      ]);

      return c.json({ ok: true, request_id: c.get('requestId'), data: { assigned: true } }, 201);
    },
  );

  // 7. Tenant-Authorized Time-Boxed Support Access Grants
  routes.post(
    '/tenants/support-grants',
    requireAuth,
    requireCsrf,
    requireTenantRole(['contractor_owner']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const body = await parseValidatedJson(c, supportGrantCreateSchema);

      const adminUser = await db
        .prepare(
          `SELECT id FROM users WHERE email = ?1 AND is_platform_admin = 1 AND status = 'active'`,
        )
        .bind(body.adminEmail.toLowerCase())
        .first<{ id: string }>();

      if (!adminUser) {
        throw new ApiHttpError(
          404,
          'ADMIN_ACCOUNT_NOT_FOUND',
          'Specified platform administrator account not found.',
        );
      }

      const grantId = `sag_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      const expiresAt = new Date(Date.now() + body.expiresInHours * 3600 * 1000).toISOString();

      await executeAtomicBatch(db, [
        db
          .prepare(
            `INSERT INTO support_access_grants
             (id, tenant_id, granted_by_owner_id, admin_user_id, reason, scope, expires_at, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
          )
          .bind(
            grantId,
            active.tenantId,
            user.id,
            adminUser.id,
            body.reason,
            body.scope,
            expiresAt,
            nowIso,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: 'contractor_owner',
          action: 'SUPPORT_ACCESS_GRANTED',
          entityType: 'support_access_grant',
          entityId: grantId,
          correlationId: c.get('requestId'),
          details: { adminUserId: adminUser.id, scope: body.scope, expiresAt },
          createdAt: nowIso,
        }),
      ]);

      return c.json(
        {
          ok: true,
          request_id: c.get('requestId'),
          data: { grantId, expiresAt, scope: body.scope },
        },
        201,
      );
    },
  );

  routes.post(
    '/tenants/support-grants/:grantId/revoke',
    requireAuth,
    requireCsrf,
    requireTenantRole(['contractor_owner']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const grantId = c.req.param('grantId');
      const nowIso = new Date().toISOString();

      const res = await db
        .prepare(
          `UPDATE support_access_grants SET revoked_at = ?1
           WHERE id = ?2 AND tenant_id = ?3 AND revoked_at IS NULL`,
        )
        .bind(nowIso, grantId, active.tenantId)
        .run();

      if ((res.meta.changes ?? 0) === 0) {
        throw new ApiHttpError(404, 'SUPPORT_GRANT_NOT_FOUND', 'Active support grant not found.');
      }

      await buildAuditInsert(db, {
        tenantId: active.tenantId,
        actorUserId: user.id,
        actorRole: 'contractor_owner',
        action: 'SUPPORT_ACCESS_REVOKED',
        entityType: 'support_access_grant',
        entityId: grantId,
        correlationId: c.get('requestId'),
        createdAt: nowIso,
      }).run();

      return c.json({ ok: true, request_id: c.get('requestId'), data: { revoked: true } });
    },
  );

  return routes;
}
