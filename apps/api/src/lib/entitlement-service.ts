import {
  TRIAL_ACTIVE_PROJECT_LIMIT,
  TRIAL_DURATION_DAYS,
  resolveEffectiveEntitlement,
  type EffectiveEntitlementResult,
  type EntitlementSnapshotInput,
} from '@gahariel/domain';
import type { BillingChannel, EntitlementState, PlanCode } from '@gahariel/schemas';
import { ApiHttpError, buildAuditInsert } from './d1.js';
import { recordSecurityEvent } from './security-events.js';

export const ENTITLEMENT_ROUTE_MATRIX = {
  enforcedMutationGroups: [
    'customers_projects_milestones',
    'quotations_contracts',
    'scopelock_change_requests_adjustments',
    'profitguard_budgets_commitments',
    'expenses_customer_receipts',
    'workforce_attendance_leaves_settlements',
    'materials_purchase_orders_transfers',
    'suppliers_purchases_payments_credit_notes',
    'saturday_owner_capital_reviews',
    'leadconnect_public_profile_conversions',
    'clientconnect_updates_invoices_media_clarifications',
    'voiceos_interpret_drafts_confirm',
    'offline_sync_batch',
    'construction_intelligence_tasks_dependencies_inspections_hidden_works',
    'building_passport_grants_handover_media',
  ],
  projectQuotaReservationRoutes: [
    'POST /api/v1/projects',
    'PATCH /api/v1/projects/:projectId (reactivation)',
    'POST /api/v1/leads/:leadId/convert',
    'POST /api/v1/competitive-quotes/:bidId/convert-to-project',
  ],
  legitimateExemptions: [
    'GET /* (read-only queries)',
    'POST /api/v1/exports/generate (Data Freedom export)',
    'POST /api/v1/privacy/* (privacy, consent, policy acceptance, export, deletion)',
    'POST /api/v1/billing/* & /api/v1/admin/* (commercial/trial/founder controls)',
    'POST /api/v1/auth/* & /api/v1/identity/* (authentication & recovery)',
    'POST /api/v1/notifications/*/read (read acknowledgement)',
    'POST /api/v1/public/tenants/:slug/leads (public enquiry)',
    'POST /api/v1/purchases/bill-intelligence/check-duplicate (read-only check)',
  ],
} as const;

export interface SubscriptionEntitlementRow {
  id: string;
  tenant_id: string;
  plan_code: PlanCode;
  plan_version: number;
  entitlement_state: EntitlementState;
  is_lifetime_complimentary: number;
  comp_tier?: string | null;
  comp_reason?: string | null;
  comp_granted_by?: string | null;
  comp_granted_at?: string | null;
  active_project_limit: number | null;
  trial_started_at: string | null;
  trial_ends_at: string | null;
  current_period_start: string | null;
  current_period_end: string | null;
  grace_ends_at: string | null;
  autopay_enabled: number;
  autopay_cancelled_at: string | null;
  billing_channel: BillingChannel;
  provider_subscription_id: string | null;
  granted_by_user_id: string | null;
  grant_reason: string | null;
  policy_effective_at: string;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface LoadedTenantEntitlement {
  row: SubscriptionEntitlementRow | null;
  effective: EffectiveEntitlementResult;
  activeProjectCount: number;
  trialAlreadyUsed: boolean;
}

export async function loadTenantEntitlement(
  db: D1Database,
  tenantId: string,
  nowIso = new Date().toISOString(),
): Promise<LoadedTenantEntitlement> {
  const [entRow, tenantRow, activeCountRow, trialHistRow] = await Promise.all([
    db
      .prepare(`SELECT * FROM subscription_entitlements WHERE tenant_id = ?`)
      .bind(tenantId)
      .first<SubscriptionEntitlementRow>(),
    db
      .prepare(`SELECT status FROM tenants WHERE id = ?`)
      .bind(tenantId)
      .first<{ status: 'active' | 'suspended' | 'pending_deletion' }>(),
    db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM projects
         WHERE tenant_id = ? AND status IN ('planning', 'active', 'on_hold')`,
      )
      .bind(tenantId)
      .first<{ cnt: number }>(),
    db
      .prepare(`SELECT tenant_id FROM subscription_trial_history WHERE tenant_id = ?`)
      .bind(tenantId)
      .first<{ tenant_id: string }>(),
  ]);

  const activeProjectCount = Number(activeCountRow?.cnt ?? 0);
  const snapshot: EntitlementSnapshotInput | null = entRow
    ? {
        planCode: entRow.plan_code,
        entitlementState: entRow.entitlement_state,
        isLifetimeComplimentary: entRow.is_lifetime_complimentary === 1,
        compTier: entRow.comp_tier ?? null,
        activeProjectLimit: entRow.active_project_limit,
        trialEndsAt: entRow.trial_ends_at,
        currentPeriodEnd: entRow.current_period_end,
        graceEndsAt: entRow.grace_ends_at,
        autopayEnabled: entRow.autopay_enabled === 1,
        autopayCancelledAt: entRow.autopay_cancelled_at,
        tenantStatus: tenantRow?.status ?? 'active',
      }
    : null;

  const effective = resolveEffectiveEntitlement(snapshot, activeProjectCount, nowIso);
  return {
    row: entRow ?? null,
    effective,
    activeProjectCount,
    trialAlreadyUsed: Boolean(trialHistRow),
  };
}

export function buildInitialTrialStatements(
  db: D1Database,
  params: {
    tenantId: string;
    userId: string;
    nowIso: string;
    actorRole?: string;
    reason?: string;
    correlationId?: string;
  },
): D1PreparedStatement[] {
  const nowMs = Date.parse(params.nowIso) || Date.now();
  const trialEndsAt = new Date(
    nowMs + TRIAL_DURATION_DAYS * 24 * 60 * 60 * 1000,
  ).toISOString();
  const entId = `ent_${crypto.randomUUID()}`;
  const evtId = `eev_${crypto.randomUUID()}`;
  const reason =
    params.reason ??
    'Automatic 30-day card-free trial provisioned on contractor registration';

  return [
    db
      .prepare(
        `INSERT OR IGNORE INTO subscription_trial_history (
          tenant_id, started_at, ends_at, activated_by_user_id, created_at
        ) VALUES (?, ?, ?, ?, ?)`,
      )
      .bind(params.tenantId, params.nowIso, trialEndsAt, params.userId, params.nowIso),
    db
      .prepare(
        `INSERT OR IGNORE INTO subscription_entitlements (
          id, tenant_id, plan_code, plan_version, entitlement_state,
          is_lifetime_complimentary, active_project_limit,
          trial_started_at, trial_ends_at, billing_channel,
          grant_reason, policy_effective_at, version, created_at, updated_at
        ) VALUES (?, ?, 'individual_contractor', 1, 'trial', 0, ?, ?, ?, 'none', ?, ?, 1, ?, ?)`,
      )
      .bind(
        entId,
        params.tenantId,
        TRIAL_ACTIVE_PROJECT_LIMIT,
        params.nowIso,
        trialEndsAt,
        reason,
        params.nowIso,
        params.nowIso,
        params.nowIso,
      ),
    db
      .prepare(
        `INSERT INTO subscription_entitlement_events (
          id, tenant_id, event_type, provider_code, amount_paise, currency,
          period_start, period_end, actor_user_id, reason, payload_json, created_at
        ) VALUES (?, ?, 'TRIAL_ACTIVATED', 'internal', 0, 'INR', ?, ?, ?, ?, '{}', ?)`,
      )
      .bind(
        evtId,
        params.tenantId,
        params.nowIso,
        trialEndsAt,
        params.userId,
        reason,
        params.nowIso,
      ),
    buildAuditInsert(db, {
      tenantId: params.tenantId,
      actorUserId: params.userId,
      actorRole: params.actorRole ?? 'contractor_owner',
      action: 'TRIAL_ACTIVATED',
      entityType: 'subscription_entitlement',
      entityId: entId,
      correlationId: params.correlationId ?? `trial_${crypto.randomUUID()}`,
      details: {
        trialEndsAt,
        activeProjectLimit: TRIAL_ACTIVE_PROJECT_LIMIT,
        source: 'auto_trial_provision',
      },
      createdAt: params.nowIso,
    }),
  ];
}

/**
 * Enforces server-authoritative write entitlement (trial / paid / complimentary / grace).
 * Expired, unentitled, or suspended tenants retain read-only, export, privacy, and security access.
 */
export async function assertTenantWriteEntitled(
  db: D1Database,
  params: {
    tenantId: string;
    userId: string;
    route: string;
    nowIso?: string;
  },
): Promise<LoadedTenantEntitlement> {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const loaded = await loadTenantEntitlement(db, params.tenantId, nowIso);
  if (!loaded.effective.canWriteMutations) {
    await recordSecurityEvent(db, {
      eventType: 'ENTITLEMENT_WRITE_BLOCKED',
      severity: 'warn',
      tenantId: params.tenantId,
      actorUserId: params.userId,
      route: params.route,
      details: {
        effectiveState: loaded.effective.effectiveState,
        planCode: loaded.effective.planCode,
      },
      createdAt: nowIso,
    });
    throw new ApiHttpError(
      403,
      'FEATURE_NOT_ENTITLED',
      'An active trial, subscription, or authorized entitlement is required for this action.',
      {
        messageKn: 'ಈ ಕ್ರಿಯೆಗೆ ಸಕ್ರಿಯ ಪ್ರಾಯೋಗಿಕ ಅವಧಿ, ಚಂದಾದಾರಿಕೆ ಅಥವಾ ಅಧಿಕೃತ ಅನುಮತಿ ಅಗತ್ಯವಿದೆ.',
        details: {
          effective_state: loaded.effective.effectiveState,
          requires_renewal: loaded.effective.requiresRenewal,
        },
      },
    );
  }
  return loaded;
}

/**
 * Atomically reserves an active project quota slot inside the caller's executeAtomicBatch.
 * Uses entity_version_locks ('subscription_quota') so two concurrent creations at (N-1)/N
 * cannot both succeed.
 */
export async function prepareProjectQuotaReservationStatements(
  db: D1Database,
  params: {
    tenantId: string;
    userId: string;
    route: string;
    nowIso?: string;
  },
): Promise<{
  statements: D1PreparedStatement[];
  loaded: LoadedTenantEntitlement;
}> {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const loaded = await assertTenantWriteEntitled(db, {
    tenantId: params.tenantId,
    userId: params.userId,
    route: params.route,
    nowIso,
  });

  if (!loaded.effective.canCreateOrReactivateProject || !loaded.row) {
    await recordSecurityEvent(db, {
      eventType: 'PROJECT_QUOTA_EXCEEDED',
      severity: 'warn',
      tenantId: params.tenantId,
      actorUserId: params.userId,
      route: params.route,
      details: {
        activeProjectCount: loaded.activeProjectCount,
        activeProjectLimit: loaded.effective.activeProjectLimit,
      },
      createdAt: nowIso,
    });
    throw new ApiHttpError(
      403,
      'PROJECT_QUOTA_EXCEEDED',
      'Active project limit reached for your current plan. Complete a project or upgrade to add more.',
      {
        messageKn:
          'ನಿಮ್ಮ ಪ್ರಸ್ತುತ ಯೋಜನೆಯ ಸಕ್ರಿಯ ಯೋಜನೆಗಳ ಮಿತಿ ಪೂರ್ಣಗೊಂಡಿದೆ. ಹೊಸದನ್ನು ಸೇರಿಸಲು ಒಂದು ಯೋಜನೆಯನ್ನು ಪೂರ್ಣಗೊಳಿಸಿ ಅಥವಾ ನವೀಕರಿಸಿ.',
        details: {
          active_project_count: loaded.activeProjectCount,
          active_project_limit: loaded.effective.activeProjectLimit,
          over_limit_mode: loaded.effective.overLimitMode,
        },
      },
    );
  }

  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO subscription_entitlement_version_locks (tenant_id, version_number, locked_at)
         VALUES (?, ?, ?)`,
      )
      .bind(params.tenantId, loaded.row.version, nowIso),
    db
      .prepare(
        `UPDATE subscription_entitlements
         SET version = version + 1, updated_at = ?
         WHERE tenant_id = ? AND version = ?`,
      )
      .bind(nowIso, params.tenantId, loaded.row.version),
  ];

  return { statements, loaded };
}
