import { Hono } from 'hono';
import {
  adminStatusUpdateSchema,
  founderBrandPublishUpdateSchema,
  healthResponseDataSchema,
  versionResponseDataSchema,
} from '@gahariel/schemas';
import { ApiHttpError, buildAuditInsert, executeAtomicBatch, requireDb } from '../lib/d1.js';
import { resolveStorageAdapter } from '../storage/adapter.js';
import { parseValidatedJson } from '../lib/validation.js';
import {
  requireAuth,
  requireCsrf,
  requirePlatformAdmin,
  requireRecentAuth,
} from '../middleware/auth.js';
import type { AppEnv } from '../types.js';

export function createAdminRoutes(): Hono<AppEnv> {
  const admin = new Hono<AppEnv>();

  // Every Founder Command Centre route requires verified session + platform_admin privilege
  admin.use('*', requireAuth, requirePlatformAdmin);

  // 1. Founder Overview — Genuine DB Counts Only (Zero Fake Revenue or Charts)
  admin.get('/overview', async (c) => {
    const db = requireDb(c.env?.DB);
    const nowIso = new Date().toISOString();

    let dbHealth: 'connected' | 'error' = 'connected';
    try {
      await db.prepare('SELECT 1').first();
    } catch {
      dbHealth = 'error';
    }

    const [tenantCountRow, activeTenantRow, userCountRow, activeSessionRow, auditCountRow] =
      await Promise.all([
        db.prepare(`SELECT count(*) AS cnt FROM tenants`).first<{ cnt: number }>(),
        db
          .prepare(`SELECT count(*) AS cnt FROM tenants WHERE status = 'active'`)
          .first<{ cnt: number }>(),
        db.prepare(`SELECT count(*) AS cnt FROM users`).first<{ cnt: number }>(),
        db
          .prepare(
            `SELECT count(*) AS cnt FROM sessions
             WHERE revoked_at IS NULL AND expires_at > ?1 AND idle_expires_at > ?1`,
          )
          .bind(nowIso)
          .first<{ cnt: number }>(),
        db.prepare(`SELECT count(*) AS cnt FROM audit_logs`).first<{ cnt: number }>(),
      ]);

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: {
        registeredBusinesses: tenantCountRow?.cnt ?? 0,
        activeBusinesses: activeTenantRow?.cnt ?? 0,
        registeredUsers: userCountRow?.cnt ?? 0,
        activeSessions: activeSessionRow?.cnt ?? 0,
        totalAuditEvents: auditCountRow?.cnt ?? 0,
        databaseStatus: dbHealth,
        storageMode: c.env?.STORAGE_MODE ?? 'deferred',
        appVersion: c.env?.APP_VERSION ?? '0.2.0-phase2',
        environment: c.env?.APP_ENV ?? 'development',
      },
    });
  });

  // 2. Tenant Metadata Registry (Zero private tenant financial data)
  admin.get('/tenants', async (c) => {
    const db = requireDb(c.env?.DB);
    const rows = await db
      .prepare(
        `SELECT t.id, t.slug, t.name, t.city, t.state, t.subscription_tier, t.status, t.version, t.created_at,
                (SELECT count(*) FROM tenant_memberships tm WHERE tm.tenant_id = t.id AND tm.status = 'active') AS member_count
         FROM tenants t
         ORDER BY t.created_at DESC
         LIMIT 50`,
      )
      .all<{
        id: string;
        slug: string;
        name: string;
        city: string;
        state: string;
        subscription_tier: string;
        status: string;
        version: number;
        created_at: string;
        member_count: number;
      }>();

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: {
        tenants: (rows.results ?? []).map((t) => ({
          id: t.id,
          slug: t.slug,
          name: t.name,
          city: t.city,
          state: t.state,
          subscriptionTier: t.subscription_tier,
          status: t.status,
          version: t.version,
          memberCount: t.member_count,
          createdAt: t.created_at,
        })),
      },
    });
  });

  // 3. Suspend / Reactivate Tenant (Requires recent step-up auth + atomic version lock)
  admin.patch('/tenants/:tenantId/status', requireCsrf, requireRecentAuth, async (c) => {
    const db = requireDb(c.env?.DB);
    const actor = c.get('user')!;
    const tenantId = c.req.param('tenantId');
    const body = await parseValidatedJson(c, adminStatusUpdateSchema);
    const nowIso = new Date().toISOString();
    const nextVersion = body.expectedVersion + 1;

    const batch: D1PreparedStatement[] = [
      // Atomic optimistic version guard FIRST (trg_tenant_version_guard aborts batch if stale)
      db
        .prepare(
          `INSERT INTO entity_version_locks (entity_type, entity_id, version_number, locked_at)
           VALUES ('tenant', ?1, ?2, ?3)`,
        )
        .bind(tenantId, nextVersion, nowIso),
      db
        .prepare(
          `UPDATE tenants SET status = ?1, version = ?2, updated_at = ?3
           WHERE id = ?4 AND version = ?5`,
        )
        .bind(body.status, nextVersion, nowIso, tenantId, body.expectedVersion),
      buildAuditInsert(db, {
        tenantId: 'platform',
        actorUserId: actor.id,
        actorRole: 'platform_admin',
        action: body.status === 'suspended' ? 'TENANT_SUSPENDED' : 'TENANT_REACTIVATED',
        entityType: 'tenant',
        entityId: tenantId,
        correlationId: c.get('requestId'),
        details: { reason: body.reason, nextStatus: body.status },
        createdAt: nowIso,
      }),
    ];

    if (body.status === 'suspended') {
      batch.push(
        db
          .prepare(
            `UPDATE sessions SET revoked_at = ?1 WHERE active_tenant_id = ?2 AND revoked_at IS NULL`,
          )
          .bind(nowIso, tenantId),
      );
    }

    await executeAtomicBatch(db, batch);
    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: { tenantId, status: body.status, version: nextVersion },
    });
  });

  // 4. Platform Users List
  admin.get('/users', async (c) => {
    const db = requireDb(c.env?.DB);
    const rows = await db
      .prepare(
        `SELECT u.id, u.email, u.display_name, u.status, u.is_platform_admin, u.preferred_locale, u.version, u.created_at,
                (SELECT count(*) FROM webauthn_credentials wc WHERE wc.user_id = u.id AND wc.revoked_at IS NULL) AS passkey_count
         FROM users u
         ORDER BY u.created_at DESC
         LIMIT 50`,
      )
      .all<{
        id: string;
        email: string | null;
        display_name: string;
        status: string;
        is_platform_admin: number;
        preferred_locale: string;
        version: number;
        created_at: string;
        passkey_count: number;
      }>();

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: {
        users: (rows.results ?? []).map((u) => ({
          id: u.id,
          email: u.email,
          displayName: u.display_name,
          status: u.status,
          isPlatformAdmin: u.is_platform_admin === 1,
          preferredLocale: u.preferred_locale,
          version: u.version,
          passkeyCount: u.passkey_count,
          createdAt: u.created_at,
        })),
      },
    });
  });

  // 5. Suspend / Reactivate User Account (Revokes sessions immediately + atomic version lock)
  admin.patch('/users/:userId/status', requireCsrf, requireRecentAuth, async (c) => {
    const db = requireDb(c.env?.DB);
    const actor = c.get('user')!;
    const targetUserId = c.req.param('userId');
    const body = await parseValidatedJson(c, adminStatusUpdateSchema);

    if (targetUserId === actor.id && body.status === 'suspended') {
      throw new ApiHttpError(
        409,
        'CANNOT_SUSPEND_SELF',
        'Founder account cannot suspend its own active administrator session.',
      );
    }

    const nowIso = new Date().toISOString();
    const nextVersion = body.expectedVersion + 1;
    const batch: D1PreparedStatement[] = [
      db
        .prepare(
          `INSERT INTO entity_version_locks (entity_type, entity_id, version_number, locked_at)
           VALUES ('user', ?1, ?2, ?3)`,
        )
        .bind(targetUserId, nextVersion, nowIso),
      db
        .prepare(
          `UPDATE users SET status = ?1, version = ?2, updated_at = ?3
           WHERE id = ?4 AND version = ?5`,
        )
        .bind(body.status, nextVersion, nowIso, targetUserId, body.expectedVersion),
      buildAuditInsert(db, {
        tenantId: 'platform',
        actorUserId: actor.id,
        actorRole: 'platform_admin',
        action: body.status === 'suspended' ? 'USER_SUSPENDED' : 'USER_REACTIVATED',
        entityType: 'user',
        entityId: targetUserId,
        correlationId: c.get('requestId'),
        details: { reason: body.reason, nextStatus: body.status },
        createdAt: nowIso,
      }),
    ];

    if (body.status === 'suspended') {
      batch.push(
        db
          .prepare(`UPDATE sessions SET revoked_at = ?1 WHERE user_id = ?2 AND revoked_at IS NULL`)
          .bind(nowIso, targetUserId),
      );
    }

    await executeAtomicBatch(db, batch);
    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: { userId: targetUserId, status: body.status, version: nextVersion },
    });
  });

  // 6. Recent Platform & Security Audit Stream
  admin.get('/audit-logs', async (c) => {
    const db = requireDb(c.env?.DB);
    const rows = await db
      .prepare(
        `SELECT id, tenant_id, actor_user_id, actor_role, action, entity_type, entity_id, correlation_id, details_json, created_at
         FROM audit_logs
         ORDER BY created_at DESC
         LIMIT 50`,
      )
      .all<{
        id: string;
        tenant_id: string;
        actor_user_id: string;
        actor_role: string;
        action: string;
        entity_type: string;
        entity_id: string;
        correlation_id: string;
        details_json: string;
        created_at: string;
      }>();

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: {
        auditLogs: (rows.results ?? []).map((a) => ({
          id: a.id,
          tenantId: a.tenant_id,
          actorUserId: a.actor_user_id,
          actorRole: a.actor_role,
          action: a.action,
          entityType: a.entity_type,
          entityId: a.entity_id,
          correlationId: a.correlation_id,
          details: JSON.parse(a.details_json) as Record<string, unknown>,
          createdAt: a.created_at,
        })),
      },
    });
  });

  // 7. Tenant Support Inspection (Strictly requires an active, unexpired tenant-granted support_access_grants row)
  admin.get('/tenants/:tenantId/support-summary', async (c) => {
    const db = requireDb(c.env?.DB);
    const actor = c.get('user')!;
    const tenantId = c.req.param('tenantId');
    const nowIso = new Date().toISOString();

    const grant = await db
      .prepare(
        `SELECT id, scope, expires_at FROM support_access_grants
         WHERE tenant_id = ?1 AND admin_user_id = ?2 AND revoked_at IS NULL AND expires_at > ?3
         ORDER BY created_at DESC LIMIT 1`,
      )
      .bind(tenantId, actor.id, nowIso)
      .first<{ id: string; scope: string; expires_at: string }>();

    if (!grant) {
      throw new ApiHttpError(
        403,
        'SUPPORT_GRANT_REQUIRED',
        'Tenant owner authorization via an active support_access_grants record is required.',
      );
    }

    const tenant = await db
      .prepare(`SELECT id, name, status, city FROM tenants WHERE id = ?1`)
      .bind(tenantId)
      .first<{ id: string; name: string; status: string; city: string }>();

    const projectCount = await db
      .prepare(`SELECT count(*) AS cnt FROM projects WHERE tenant_id = ?1`)
      .bind(tenantId)
      .first<{ cnt: number }>();

    await buildAuditInsert(db, {
      tenantId,
      actorUserId: actor.id,
      actorRole: 'platform_admin',
      action: 'SUPPORT_SUMMARY_ACCESSED',
      entityType: 'support_access_grant',
      entityId: grant.id,
      correlationId: c.get('requestId'),
      details: { scope: grant.scope },
      createdAt: nowIso,
    }).run();

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: {
        grantId: grant.id,
        scope: grant.scope,
        expiresAt: grant.expires_at,
        tenant,
        projectCount: projectCount?.cnt ?? 0,
      },
    });
  });

  // 8. Founder & Vision Public Attribution Publication Gate (Step-Up Auth + Audit Logged)
  admin.get('/founder-profile', async (c) => {
    const db = requireDb(c.env?.DB);
    const row = await db
      .prepare(`SELECT * FROM founder_brand_config WHERE id = 'primary'`)
      .first<Record<string, unknown>>();
    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: {
        config: row
          ? {
              founderName: row.founder_name,
              designationEn: row.designation_en,
              designationKn: row.designation_kn,
              educationEn: row.education_en,
              educationKn: row.education_kn,
              originSummaryEn: row.origin_summary_en,
              originSummaryKn: row.origin_summary_kn,
              missionEn: row.mission_en,
              missionKn: row.mission_kn,
              approvedBiographyEn: row.approved_biography_en,
              approvedBiographyKn: row.approved_biography_kn,
              approvedPhotoUrl: row.approved_photo_url,
              linkedinUrl: row.linkedin_url,
              githubUrl: row.github_url,
              isBioPublished: row.is_bio_published === 1,
              isPhotoPublished: row.is_photo_published === 1,
              updatedAt: row.updated_at,
            }
          : null,
      },
    });
  });

  admin.put('/founder-profile', requireCsrf, requireRecentAuth, async (c) => {
    const db = requireDb(c.env?.DB);
    const actor = c.get('user')!;
    const body = await parseValidatedJson(c, founderBrandPublishUpdateSchema);
    const nowIso = new Date().toISOString();

    await executeAtomicBatch(db, [
      db
        .prepare(
          `UPDATE founder_brand_config
           SET is_bio_published = ?1,
               is_photo_published = ?2,
               approved_biography_en = COALESCE(?3, approved_biography_en),
               approved_biography_kn = COALESCE(?4, approved_biography_kn),
               approved_photo_url = COALESCE(?5, approved_photo_url),
               linkedin_url = COALESCE(?6, linkedin_url),
               github_url = COALESCE(?7, github_url),
               updated_at = ?8
           WHERE id = 'primary'`,
        )
        .bind(
          body.isBioPublished ? 1 : 0,
          body.isPhotoPublished ? 1 : 0,
          body.approvedBiographyEn ?? null,
          body.approvedBiographyKn ?? null,
          body.approvedPhotoUrl ?? null,
          body.linkedinUrl ?? null,
          body.githubUrl ?? null,
          nowIso,
        ),
      buildAuditInsert(db, {
        tenantId: 'platform',
        actorUserId: actor.id,
        actorRole: 'platform_admin',
        action: 'FOUNDER_PUBLIC_PROFILE_CONFIG_UPDATED',
        entityType: 'founder_brand_config',
        entityId: 'primary',
        correlationId: c.get('requestId'),
        details: {
          isBioPublished: body.isBioPublished,
          isPhotoPublished: body.isPhotoPublished,
        },
        createdAt: nowIso,
      }),
    ]);

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: {
        isBioPublished: body.isBioPublished,
        isPhotoPublished: body.isPhotoPublished,
        updatedAt: nowIso,
      },
    });
  });

  // 6. Founder-Only System Check Diagnostics (Health, Version & Storage Capabilities)
  admin.get('/system-check', async (c) => {
    c.header('Cache-Control', 'no-store, private');
    const db = requireDb(c.env?.DB);
    const actor = c.get('user')!;
    const nowIso = new Date().toISOString();
    const storage = resolveStorageAdapter(c.env?.STORAGE_MODE);
    const environment = c.env?.APP_ENV ?? 'development';

    let dbStatus: 'not_configured' | 'connected' | 'error' = 'connected';
    try {
      await db.prepare('SELECT 1').first();
    } catch {
      dbStatus = 'error';
    }

    const health = healthResponseDataSchema.parse({
      service: 'gahariel-api',
      status: dbStatus === 'error' ? 'degraded' : 'ok',
      environment,
      timestamp: nowIso,
      storage_mode: storage.mode,
      database: {
        configured: true,
        status: dbStatus,
      },
    });

    const version = versionResponseDataSchema.parse({
      service: 'gahariel-api',
      version: c.env?.APP_VERSION ?? '0.11.0-phase11',
      phase: 'phase-11',
      runtime: 'cloudflare-workers',
      environment,
    });

    await executeAtomicBatch(db, [
      buildAuditInsert(db, {
        tenantId: 'platform',
        actorUserId: actor.id,
        actorRole: 'platform_admin',
        action: 'SYSTEM_CHECK_ACCESSED',
        entityType: 'system_check',
        entityId: 'primary',
        correlationId: c.get('requestId'),
        createdAt: nowIso,
      }),
    ]);

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: {
        health,
        version,
        storage: storage.capabilities(),
      },
    });
  });

  return admin;
}
