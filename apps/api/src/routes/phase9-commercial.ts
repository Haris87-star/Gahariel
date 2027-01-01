import { Hono } from 'hono';
import {
  DisabledBillingProviderAdapter,
  PHASE9_PLAN_CATALOG,
  TRIAL_ACTIVE_PROJECT_LIMIT,
  TRIAL_DURATION_DAYS,
} from '@gahariel/domain';
import {
  autopayCancelSchema,
  billingWebhookPayloadSchema,
  founderCompUpdateSchema,
  founderEntitlementUpdateSchema,
  trialActivateSchema,
} from '@gahariel/schemas';
import { ApiHttpError, buildAuditInsert, executeAtomicBatch, requireDb } from '../lib/d1.js';
import { loadTenantEntitlement } from '../lib/entitlement-service.js';
import { buildIdempotencyInsert, resolveIdempotency } from '../lib/phase3-helpers.js';
import { recordSecurityEvent } from '../lib/security-events.js';
import { parseValidatedJson } from '../lib/validation.js';
import {
  requireAuth,
  requireCsrf,
  requirePlatformAdmin,
  requireRecentAuth,
  requireTenantRole,
} from '../middleware/auth.js';
import type { AppEnv } from '../types.js';

export function createPhase9CommercialRoutes(): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  // 1. Public/Authenticated Versioned Plan Catalog (Billing stays disabled under ₹0 policy)
  router.get('/billing/plans', requireAuth, async (c) => {
    c.header('Cache-Control', 'no-store, private');
    const db = requireDb(c.env?.DB);
    const rows = await db
      .prepare(
        `SELECT id, plan_code, plan_version, display_name_en, display_name_kn,
                monthly_price_paise, active_project_limit, policy_effective_from
         FROM subscription_plans
         WHERE is_active = 1
         ORDER BY monthly_price_paise ASC`,
      )
      .all();

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: {
        billing_enabled: false,
        disabled_channels: ['web_razorpay', 'google_play'],
        plans: rows.results ?? Object.values(PHASE9_PLAN_CATALOG),
      },
    });
  });

  // 2. Server-Authoritative Tenant Entitlement Status
  router.get('/billing/entitlements', requireAuth, async (c) => {
    c.header('Cache-Control', 'no-store, private');
    const db = requireDb(c.env?.DB);
    const active = c.get('activeMembership');
    if (!active) {
      throw new ApiHttpError(
        403,
        'NO_ACTIVE_WORKSPACE',
        'Select an active authorized business workspace first.',
      );
    }

    const loaded = await loadTenantEntitlement(db, active.tenantId);
    const canViewBillingDetails =
      active.roleCode === 'contractor_owner' ||
      active.roleCode === 'contractor_manager' ||
      active.roleCode === 'accountant';

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: {
        tenant_id: active.tenantId,
        effective_state: loaded.effective.effectiveState,
        plan_code: loaded.effective.planCode,
        active_project_limit: loaded.effective.activeProjectLimit,
        active_project_count: loaded.effective.activeProjectCount,
        remaining_project_slots: loaded.effective.remainingProjectSlots,
        over_limit_mode: loaded.effective.overLimitMode,
        can_write_mutations: loaded.effective.canWriteMutations,
        can_create_or_reactivate_project: loaded.effective.canCreateOrReactivateProject,
        can_read_and_export: loaded.effective.canReadAndExport,
        requires_renewal: loaded.effective.requiresRenewal,
        compTier: loaded.effective.compTier,
        compReason: loaded.row?.comp_reason ?? null,
        requiresPayment: loaded.effective.requiresPayment,
        amountDuePaise: loaded.effective.amountDuePaise,
        expiresAt: loaded.effective.expiresAt,
        comp_tier: loaded.effective.compTier,
        comp_reason: loaded.row?.comp_reason ?? null,
        requires_payment: loaded.effective.requiresPayment,
        amount_due_paise: loaded.effective.amountDuePaise,
        expires_at: loaded.effective.expiresAt,
        ...(canViewBillingDetails
          ? {
              trial_already_used: loaded.trialAlreadyUsed,
              is_lifetime_complimentary:
                loaded.effective.compTier === 'lifetime_premium' ||
                loaded.row?.is_lifetime_complimentary === 1,
              trial_started_at: loaded.row?.trial_started_at ?? null,
              trial_ends_at: loaded.row?.trial_ends_at ?? null,
              current_period_start: loaded.row?.current_period_start ?? null,
              current_period_end: loaded.row?.current_period_end ?? null,
              grace_ends_at: loaded.row?.grace_ends_at ?? null,
              autopay_enabled: loaded.row?.autopay_enabled === 1,
              autopay_cancelled_at: loaded.row?.autopay_cancelled_at ?? null,
              billing_channel: loaded.row?.billing_channel ?? 'none',
              grant_reason: loaded.row?.comp_reason ?? loaded.row?.grant_reason ?? null,
              version: loaded.row?.version ?? 0,
            }
          : {}),
      },
    });
  });

  // 3. Explicit 30-Day Card-Free Trial Activation (1 per business, 5 active projects)
  router.post(
    '/billing/trial/activate',
    requireAuth,
    requireCsrf,
    requireTenantRole(['contractor_owner']),
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const body = await parseValidatedJson(c, trialActivateSchema);

      const endpoint = '/api/v1/billing/trial/activate';
      const idem = await resolveIdempotency({
        db,
        tenantId: active.tenantId,
        userId: user.id,
        endpoint,
        clientMutationId: body.clientMutationId,
        headerKey: c.req.header('idempotency-key'),
        payload: body,
      });
      if (idem.cached) {
        return c.json(idem.cached.body, idem.cached.status as 201);
      }

      const loaded = await loadTenantEntitlement(db, active.tenantId);
      if (loaded.trialAlreadyUsed) {
        await recordSecurityEvent(db, {
          eventType: 'DUPLICATE_TRIAL_ATTEMPT',
          severity: 'warn',
          tenantId: active.tenantId,
          actorUserId: user.id,
          route: endpoint,
        });
        throw new ApiHttpError(
          409,
          'TRIAL_ALREADY_USED',
          'This business has already used its 30-day card-free trial.',
          {
            messageKn: 'ಈ ವ್ಯಾಪಾರವು ಈಗಾಗಲೇ ತನ್ನ 30-ದಿನಗಳ ಉಚಿತ ಪ್ರಾಯೋಗಿಕ ಅವಧಿಯನ್ನು ಬಳಸಿದೆ.',
          },
        );
      }

      if (
        loaded.row &&
        (loaded.effective.effectiveState === 'paid' ||
          loaded.effective.effectiveState === 'complimentary' ||
          loaded.effective.effectiveState === 'trial')
      ) {
        throw new ApiHttpError(
          409,
          'ENTITLEMENT_ALREADY_ACTIVE',
          'This business already has an active subscription or entitlement.',
        );
      }

      const now = new Date();
      const nowIso = now.toISOString();
      const trialEndsAt = new Date(
        now.getTime() + TRIAL_DURATION_DAYS * 24 * 60 * 60 * 1000,
      ).toISOString();
      const entId = loaded.row?.id ?? `ent_${crypto.randomUUID()}`;
      const evtId = `eev_${crypto.randomUUID()}`;

      const responseBody = {
        ok: true,
        request_id: c.get('requestId'),
        data: {
          tenant_id: active.tenantId,
          entitlement_state: 'trial',
          plan_code: 'individual_contractor',
          active_project_limit: TRIAL_ACTIVE_PROJECT_LIMIT,
          trial_started_at: nowIso,
          trial_ends_at: trialEndsAt,
        },
      };

      const stmts: D1PreparedStatement[] = [
        db
          .prepare(
            `INSERT INTO subscription_trial_history (tenant_id, started_at, ends_at, activated_by_user_id, created_at)
             VALUES (?, ?, ?, ?, ?)`,
          )
          .bind(active.tenantId, nowIso, trialEndsAt, user.id, nowIso),
        db
          .prepare(
            `INSERT INTO subscription_entitlements (
              id, tenant_id, plan_code, plan_version, entitlement_state,
              is_lifetime_complimentary, active_project_limit,
              trial_started_at, trial_ends_at, billing_channel,
              grant_reason, policy_effective_at, version, created_at, updated_at
            ) VALUES (?, ?, 'individual_contractor', 1, 'trial', 0, ?, ?, ?, 'none', '30-day card-free trial activated by owner', ?, 1, ?, ?)
            ON CONFLICT(tenant_id) DO UPDATE SET
              plan_code = 'individual_contractor',
              entitlement_state = 'trial',
              active_project_limit = excluded.active_project_limit,
              trial_started_at = excluded.trial_started_at,
              trial_ends_at = excluded.trial_ends_at,
              version = subscription_entitlements.version + 1,
              updated_at = excluded.updated_at`,
          )
          .bind(
            entId,
            active.tenantId,
            TRIAL_ACTIVE_PROJECT_LIMIT,
            nowIso,
            trialEndsAt,
            nowIso,
            nowIso,
            nowIso,
          ),
        db
          .prepare(
            `INSERT INTO subscription_entitlement_events (
              id, tenant_id, event_type, provider_code, amount_paise, currency,
              period_start, period_end, actor_user_id, reason, payload_json, created_at
            ) VALUES (?, ?, 'TRIAL_ACTIVATED', 'internal', 0, 'INR', ?, ?, ?, 'Owner activated 30-day card-free trial', '{}', ?)`,
          )
          .bind(evtId, active.tenantId, nowIso, trialEndsAt, user.id, nowIso),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'TRIAL_ACTIVATED',
          entityType: 'subscription_entitlement',
          entityId: entId,
          correlationId: c.get('requestId'),
          details: { trialEndsAt, activeProjectLimit: TRIAL_ACTIVE_PROJECT_LIMIT },
          createdAt: nowIso,
        }),
      ];

      if (idem.key && idem.requestSha256) {
        stmts.unshift(
          buildIdempotencyInsert({
            db,
            tenantId: active.tenantId,
            userId: user.id,
            key: idem.key,
            endpoint,
            requestSha256: idem.requestSha256,
            responseStatus: 201,
            responseBody,
            nowIso,
          }),
        );
      }

      await executeAtomicBatch(db, stmts);
      return c.json(responseBody, 201);
    },
  );

  // 4. Cancel AutoPay Without Cutting Paid-Through Period (BR-23, AC-ENT-07)
  router.post(
    '/billing/autopay/cancel',
    requireAuth,
    requireCsrf,
    requireTenantRole(['contractor_owner']),
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const body = await parseValidatedJson(c, autopayCancelSchema);

      const loaded = await loadTenantEntitlement(db, active.tenantId);
      if (!loaded.row || loaded.row.version !== body.expectedVersion) {
        throw new ApiHttpError(
          409,
          'VERSION_CONFLICT',
          'Subscription state changed concurrently. Refresh and retry.',
        );
      }

      const nowIso = new Date().toISOString();
      await executeAtomicBatch(db, [
        db
          .prepare(
            `INSERT INTO subscription_entitlement_version_locks (tenant_id, version_number, locked_at)
             VALUES (?, ?, ?)`,
          )
          .bind(active.tenantId, body.expectedVersion, nowIso),
        db
          .prepare(
            `UPDATE subscription_entitlements
             SET autopay_enabled = 0,
                 autopay_cancelled_at = COALESCE(autopay_cancelled_at, ?),
                 version = version + 1,
                 updated_at = ?
             WHERE tenant_id = ? AND version = ?`,
          )
          .bind(nowIso, nowIso, active.tenantId, body.expectedVersion),
        db
          .prepare(
            `INSERT INTO subscription_entitlement_events (
              id, tenant_id, event_type, provider_code, amount_paise, currency,
              period_start, period_end, actor_user_id, reason, payload_json, created_at
            ) VALUES (?, ?, 'AUTOPAY_CANCELLED', 'internal', 0, 'INR', ?, ?, ?, ?, '{}', ?)`,
          )
          .bind(
            `eev_${crypto.randomUUID()}`,
            active.tenantId,
            loaded.row.current_period_start,
            loaded.row.current_period_end,
            user.id,
            body.reason ?? 'Owner cancelled future AutoPay renewal',
            nowIso,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'AUTOPAY_CANCELLED',
          entityType: 'subscription_entitlement',
          entityId: loaded.row.id,
          correlationId: c.get('requestId'),
          details: { preservedPeriodEnd: loaded.row.current_period_end },
          createdAt: nowIso,
        }),
      ]);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          autopay_enabled: false,
          autopay_cancelled_at: loaded.row.autopay_cancelled_at ?? nowIso,
          preserved_period_end: loaded.row.current_period_end,
          version: loaded.row.version + 1,
        },
      });
    },
  );

  // 5. Disabled Extensible Billing Provider Webhook Boundary (₹0 policy)
  router.post('/billing/webhooks/:provider', async (c) => {
    c.header('Cache-Control', 'no-store, private');
    const db = requireDb(c.env?.DB);
    const providerParam = c.req.param('provider');
    const channel = providerParam === 'google_play' ? 'google_play' : 'web_razorpay';
    const adapter = new DisabledBillingProviderAdapter(channel);

    // Validate schema shape if JSON provided, without mutating any entitlement state
    await c.req
      .json()
      .then((raw) => billingWebhookPayloadSchema.safeParse(raw))
      .catch(() => null);

    await recordSecurityEvent(db, {
      eventType: 'DISABLED_BILLING_WEBHOOK_ATTEMPT',
      severity: 'warn',
      route: `/api/v1/billing/webhooks/${providerParam}`,
      details: { channel: adapter.channel, enabled: adapter.enabled },
    });

    throw new ApiHttpError(
      503,
      'BILLING_PROVIDER_DISABLED',
      `Billing provider ${adapter.channel} is disabled under the ₹0 infrastructure policy.`,
    );
  });

  // 6. Founder Commercial Controls: Tenant Entitlement Directory (No private ledgers exposed)
  router.get('/admin/subscriptions', requireAuth, requirePlatformAdmin, async (c) => {
    c.header('Cache-Control', 'no-store, private');
    const db = requireDb(c.env?.DB);
    const q = (c.req.query('q') ?? '').trim().toLowerCase();

    const rows = await db
      .prepare(
        `SELECT t.id AS tenant_id, t.name AS tenant_name, t.slug AS tenant_slug,
                t.status AS tenant_status, t.city,
                se.plan_code, se.entitlement_state, se.is_lifetime_complimentary,
                se.active_project_limit, se.trial_ends_at, se.current_period_end,
                se.grace_ends_at, se.billing_channel, se.grant_reason, se.version,
                (SELECT COUNT(*) FROM projects p
                 WHERE p.tenant_id = t.id AND p.status IN ('planning', 'active', 'on_hold')) AS active_projects
         FROM tenants t
         LEFT JOIN subscription_entitlements se ON se.tenant_id = t.id
         ORDER BY t.created_at DESC
         LIMIT 100`,
      )
      .all<{
        tenant_id: string;
        tenant_name: string;
        tenant_slug: string;
        tenant_status: string;
        city: string | null;
        plan_code: string | null;
        entitlement_state: string | null;
        is_lifetime_complimentary: number | null;
        active_project_limit: number | null;
        trial_ends_at: string | null;
        current_period_end: string | null;
        grace_ends_at: string | null;
        billing_channel: string | null;
        grant_reason: string | null;
        version: number | null;
        active_projects: number;
      }>();

    const filtered = (rows.results ?? []).filter(
      (r) =>
        !q ||
        r.tenant_name.toLowerCase().includes(q) ||
        r.tenant_slug.toLowerCase().includes(q) ||
        r.tenant_id.toLowerCase().includes(q),
    );

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: { tenants: filtered },
    });
  });

  // 7. Founder Entitlement Grant / Override / Suspension (Passkey + Step-up <= 15m + CSRF + Audit)
  router.put(
    '/admin/tenants/:tenantId/entitlements',
    requireAuth,
    requirePlatformAdmin,
    requireRecentAuth,
    requireCsrf,
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const tenantId = c.req.param('tenantId');
      const body = await parseValidatedJson(c, founderEntitlementUpdateSchema);

      const tenant = await db
        .prepare(`SELECT id, status FROM tenants WHERE id = ?`)
        .bind(tenantId)
        .first<{ id: string; status: string }>();
      if (!tenant) {
        throw new ApiHttpError(404, 'TENANT_NOT_FOUND', 'Target tenant workspace not found.');
      }

      const existing = await db
        .prepare(`SELECT id, version FROM subscription_entitlements WHERE tenant_id = ?`)
        .bind(tenantId)
        .first<{ id: string; version: number }>();

      const currentVersion = existing?.version ?? 0;
      if (body.expectedVersion !== currentVersion) {
        throw new ApiHttpError(
          409,
          'VERSION_CONFLICT',
          'Entitlement record was modified concurrently. Refresh and retry.',
        );
      }

      const now = new Date();
      const nowIso = now.toISOString();
      const planDef = PHASE9_PLAN_CATALOG[body.planCode];
      const resolvedLimit =
        body.activeProjectLimit !== undefined
          ? body.activeProjectLimit
          : planDef.activeProjectLimit;

      const periodEnd =
        body.isLifetimeComplimentary && body.entitlementState === 'complimentary'
          ? null
          : body.periodDays
            ? new Date(now.getTime() + body.periodDays * 24 * 60 * 60 * 1000).toISOString()
            : null;

      const entId = existing?.id ?? `ent_${crypto.randomUUID()}`;
      const stmts: D1PreparedStatement[] = [];

      if (existing) {
        stmts.push(
          db
            .prepare(
              `INSERT INTO subscription_entitlement_version_locks (tenant_id, version_number, locked_at)
               VALUES (?, ?, ?)`,
            )
            .bind(tenantId, currentVersion, nowIso),
          db
            .prepare(
              `UPDATE subscription_entitlements
               SET plan_code = ?,
                   entitlement_state = ?,
                   is_lifetime_complimentary = ?,
                   active_project_limit = ?,
                   current_period_start = ?,
                   current_period_end = ?,
                   granted_by_user_id = ?,
                   grant_reason = ?,
                   version = version + 1,
                   updated_at = ?
               WHERE tenant_id = ? AND version = ?`,
            )
            .bind(
              body.planCode,
              body.entitlementState,
              body.isLifetimeComplimentary ? 1 : 0,
              resolvedLimit,
              nowIso,
              periodEnd,
              user.id,
              body.reason,
              nowIso,
              tenantId,
              currentVersion,
            ),
        );
      } else {
        stmts.push(
          db
            .prepare(
              `INSERT INTO subscription_entitlements (
                id, tenant_id, plan_code, plan_version, entitlement_state,
                is_lifetime_complimentary, active_project_limit,
                current_period_start, current_period_end,
                billing_channel, granted_by_user_id, grant_reason,
                policy_effective_at, version, created_at, updated_at
              ) VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, 'none', ?, ?, ?, 1, ?, ?)`,
            )
            .bind(
              entId,
              tenantId,
              body.planCode,
              body.entitlementState,
              body.isLifetimeComplimentary ? 1 : 0,
              resolvedLimit,
              nowIso,
              periodEnd,
              user.id,
              body.reason,
              nowIso,
              nowIso,
            ),
        );
      }

      stmts.push(
        db
          .prepare(
            `INSERT INTO subscription_entitlement_events (
              id, tenant_id, event_type, provider_code, amount_paise, currency,
              period_start, period_end, actor_user_id, reason, payload_json, created_at
            ) VALUES (?, ?, 'FOUNDER_ENTITLEMENT_UPDATED', 'internal', 0, 'INR', ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            `eev_${crypto.randomUUID()}`,
            tenantId,
            nowIso,
            periodEnd,
            user.id,
            body.reason,
            JSON.stringify({
              planCode: body.planCode,
              entitlementState: body.entitlementState,
              isLifetimeComplimentary: body.isLifetimeComplimentary,
              activeProjectLimit: resolvedLimit,
            }),
            nowIso,
          ),
        buildAuditInsert(db, {
          tenantId,
          actorUserId: user.id,
          actorRole: 'platform_admin',
          action: 'FOUNDER_ENTITLEMENT_GRANTED',
          entityType: 'subscription_entitlement',
          entityId: entId,
          correlationId: c.get('requestId'),
          details: {
            planCode: body.planCode,
            entitlementState: body.entitlementState,
            isLifetimeComplimentary: body.isLifetimeComplimentary,
            activeProjectLimit: resolvedLimit,
            reason: body.reason,
          },
          createdAt: nowIso,
        }),
      );

      await executeAtomicBatch(db, stmts);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          tenant_id: tenantId,
          plan_code: body.planCode,
          entitlement_state: body.entitlementState,
          is_lifetime_complimentary: body.isLifetimeComplimentary,
          active_project_limit: resolvedLimit,
          version: currentVersion + 1,
        },
      });
    },
  );

  // 8. Founder Founding Partner Lifetime Comp Grant / Revoke (Passkey + Step-up <= 15m + CSRF + Audit)
  router.post(
    '/founder/tenants/:tenantId/comp',
    requireAuth,
    requirePlatformAdmin,
    requireRecentAuth,
    requireCsrf,
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const tenantId = c.req.param('tenantId');
      const body = await parseValidatedJson(c, founderCompUpdateSchema);

      const tenant = await db
        .prepare(`SELECT id, status FROM tenants WHERE id = ?`)
        .bind(tenantId)
        .first<{ id: string; status: string }>();
      if (!tenant) {
        throw new ApiHttpError(404, 'TENANT_NOT_FOUND', 'Target tenant workspace not found.');
      }

      const existing = await db
        .prepare(
          `SELECT id, version, trial_ends_at FROM subscription_entitlements WHERE tenant_id = ?`,
        )
        .bind(tenantId)
        .first<{ id: string; version: number; trial_ends_at: string | null }>();

      const nowIso = new Date().toISOString();
      const isRevoke = body.action === 'revoke' || body.compTier === null;
      const entId = existing?.id ?? `ent_${crypto.randomUUID()}`;
      const stmts: D1PreparedStatement[] = [];

      if (!isRevoke) {
        if (existing) {
          stmts.push(
            db
              .prepare(
                `INSERT INTO subscription_entitlement_version_locks (tenant_id, version_number, locked_at)
                 VALUES (?, ?, ?)`,
              )
              .bind(tenantId, existing.version, nowIso),
            db
              .prepare(
                `UPDATE subscription_entitlements
                 SET plan_code = 'complimentary_premium',
                     entitlement_state = 'complimentary',
                     is_lifetime_complimentary = 1,
                     active_project_limit = NULL,
                     current_period_start = COALESCE(current_period_start, ?),
                     current_period_end = NULL,
                     granted_by_user_id = ?,
                     grant_reason = ?,
                     comp_tier = 'lifetime_premium',
                     comp_reason = ?,
                     comp_granted_by = ?,
                     comp_granted_at = ?,
                     version = version + 1,
                     updated_at = ?
                 WHERE tenant_id = ? AND version = ?`,
              )
              .bind(
                nowIso,
                user.id,
                body.reason,
                body.reason,
                user.id,
                nowIso,
                nowIso,
                tenantId,
                existing.version,
              ),
          );
        } else {
          stmts.push(
            db
              .prepare(
                `INSERT INTO subscription_entitlements (
                  id, tenant_id, plan_code, plan_version, entitlement_state,
                  is_lifetime_complimentary, active_project_limit,
                  current_period_start, current_period_end,
                  billing_channel, granted_by_user_id, grant_reason,
                  comp_tier, comp_reason, comp_granted_by, comp_granted_at,
                  policy_effective_at, version, created_at, updated_at
                ) VALUES (?, ?, 'complimentary_premium', 1, 'complimentary', 1, NULL, ?, NULL, 'none', ?, ?, 'lifetime_premium', ?, ?, ?, ?, 1, ?, ?)`,
              )
              .bind(
                entId,
                tenantId,
                nowIso,
                user.id,
                body.reason,
                body.reason,
                user.id,
                nowIso,
                nowIso,
                nowIso,
                nowIso,
              ),
          );
        }

        stmts.push(
          db
            .prepare(
              `INSERT INTO subscription_entitlement_events (
                id, tenant_id, event_type, provider_code, amount_paise, currency,
                period_start, period_end, actor_user_id, reason, payload_json, created_at
              ) VALUES (?, ?, 'FOUNDER_COMP_GRANTED', 'internal', 0, 'INR', ?, NULL, ?, ?, ?, ?)`,
            )
            .bind(
              `eev_${crypto.randomUUID()}`,
              tenantId,
              nowIso,
              user.id,
              body.reason,
              JSON.stringify({ compTier: 'lifetime_premium' }),
              nowIso,
            ),
          buildAuditInsert(db, {
            tenantId,
            actorUserId: user.id,
            actorRole: 'platform_admin',
            action: 'FOUNDER_COMP_GRANTED',
            entityType: 'subscription_entitlement',
            entityId: entId,
            correlationId: c.get('requestId'),
            details: { compTier: 'lifetime_premium', reason: body.reason },
            createdAt: nowIso,
          }),
        );
      } else {
        const revertedState = existing?.trial_ends_at
          ? existing.trial_ends_at > nowIso
            ? 'trial'
            : 'expired_readonly'
          : 'unentitled';
        const revertedLimit = existing?.trial_ends_at ? TRIAL_ACTIVE_PROJECT_LIMIT : 0;

        if (existing) {
          stmts.push(
            db
              .prepare(
                `INSERT INTO subscription_entitlement_version_locks (tenant_id, version_number, locked_at)
                 VALUES (?, ?, ?)`,
              )
              .bind(tenantId, existing.version, nowIso),
            db
              .prepare(
                `UPDATE subscription_entitlements
                 SET plan_code = 'individual_contractor',
                     entitlement_state = ?,
                     is_lifetime_complimentary = 0,
                     active_project_limit = ?,
                     granted_by_user_id = ?,
                     grant_reason = ?,
                     comp_tier = NULL,
                     comp_reason = ?,
                     comp_granted_by = NULL,
                     comp_granted_at = NULL,
                     version = version + 1,
                     updated_at = ?
                 WHERE tenant_id = ? AND version = ?`,
              )
              .bind(
                revertedState,
                revertedLimit,
                user.id,
                body.reason,
                body.reason,
                nowIso,
                tenantId,
                existing.version,
              ),
          );
        }

        stmts.push(
          db
            .prepare(
              `INSERT INTO subscription_entitlement_events (
                id, tenant_id, event_type, provider_code, amount_paise, currency,
                period_start, period_end, actor_user_id, reason, payload_json, created_at
              ) VALUES (?, ?, 'FOUNDER_COMP_REVOKED', 'internal', 0, 'INR', ?, NULL, ?, ?, ?, ?)`,
            )
            .bind(
              `eev_${crypto.randomUUID()}`,
              tenantId,
              nowIso,
              user.id,
              body.reason,
              JSON.stringify({ compTier: null, revertedState }),
              nowIso,
            ),
          buildAuditInsert(db, {
            tenantId,
            actorUserId: user.id,
            actorRole: 'platform_admin',
            action: 'FOUNDER_COMP_REVOKED',
            entityType: 'subscription_entitlement',
            entityId: entId,
            correlationId: c.get('requestId'),
            details: { compTier: null, revertedState, reason: body.reason },
            createdAt: nowIso,
          }),
        );
      }

      await executeAtomicBatch(db, stmts);
      const updated = await loadTenantEntitlement(db, tenantId, nowIso);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          tenant_id: tenantId,
          effective_state: updated.effective.effectiveState,
          compTier: updated.effective.compTier,
          compReason: updated.row?.comp_reason ?? null,
          requiresPayment: updated.effective.requiresPayment,
          amountDuePaise: updated.effective.amountDuePaise,
          expiresAt: updated.effective.expiresAt,
        },
      });
    },
  );

  return router;
}
