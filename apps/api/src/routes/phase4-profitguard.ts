import { Hono } from 'hono';
import {
  calculatePortfolioProfitGuard,
  calculateProfitGuardMetrics,
  type ProfitGuardMetrics,
  type ScopeLockState,
  type WageLedgerEntryInput,
} from '@gahariel/domain';
import {
  createCommitmentSchema,
  updateCommitmentSchema,
  upsertProjectBudgetSchema,
} from '@gahariel/schemas';
import { ApiHttpError, buildAuditInsert, executeAtomicBatch, requireDb } from '../lib/d1.js';
import { verifyProjectAccess } from '../lib/phase3-helpers.js';
import { parseValidatedJson } from '../lib/validation.js';
import {
  requireAuth,
  requireCsrf,
  requireTenantRole,
  requireEntitledTenantRole,
} from '../middleware/auth.js';
import type { AppEnv } from '../types.js';

const PROFITGUARD_ALLOWED_ROLES = ['contractor_owner', 'contractor_manager', 'accountant'] as const;

async function computeProjectProfitGuardData(db: D1Database, tenantId: string, projectId: string) {
  const [projectRow, budgetRow, contractsRes, crRes, expRow, wageRow, commitmentsRes, payRow] =
    await Promise.all([
      db
        .prepare(
          `SELECT id, code, name, estimated_cost_paise FROM projects WHERE id = ?1 AND tenant_id = ?2`,
        )
        .bind(projectId, tenantId)
        .first<{ id: string; code: string; name: string; estimated_cost_paise: number }>(),
      db
        .prepare(`SELECT * FROM project_budgets WHERE tenant_id = ?1 AND project_id = ?2`)
        .bind(tenantId, projectId)
        .first<{
          id: string;
          original_estimated_cost_paise: number;
          approved_cr_cost_delta_paise: number;
          manual_remaining_uncommitted_paise: number | null;
          min_margin_warning_bps: number;
          variance_threshold_bps: number;
          notes: string | null;
          version: number;
          updated_at: string;
        }>(),
      db
        .prepare(
          `SELECT id, current_version_id, agreed_amount_paise, contract_stage
         FROM contracts
         WHERE tenant_id = ?1 AND project_id = ?2
           AND contract_stage IN ('issued','accepted_in_app','externally_agreed')
         ORDER BY created_at DESC`,
        )
        .bind(tenantId, projectId)
        .all<{
          id: string;
          current_version_id: string | null;
          agreed_amount_paise: number;
          contract_stage: string;
        }>(),
      db
        .prepare(
          `SELECT state, net_customer_delta_paise, contractor_internal_cost_delta_paise, base_contract_version_id
         FROM change_requests WHERE tenant_id = ?1 AND project_id = ?2`,
        )
        .bind(tenantId, projectId)
        .all<{
          state: ScopeLockState;
          net_customer_delta_paise: number;
          contractor_internal_cost_delta_paise: number;
          base_contract_version_id: string;
        }>(),
      db
        .prepare(
          `SELECT
           COALESCE(SUM(CASE WHEN approval_status = 'confirmed' AND payment_state = 'paid' THEN total_paise ELSE 0 END), 0) AS paid_exp,
           COALESCE(SUM(CASE WHEN approval_status = 'confirmed' AND payment_state = 'unpaid_liability' THEN total_paise ELSE 0 END), 0) AS unpaid_exp
         FROM expenses WHERE tenant_id = ?1 AND project_id = ?2`,
        )
        .bind(tenantId, projectId)
        .first<{ paid_exp: number; unpaid_exp: number }>(),
      db
        .prepare(
          `SELECT worker_id, entry_type, COALESCE(SUM(amount_paise), 0) AS total_paise
           FROM wage_ledgers
           WHERE tenant_id = ?1 AND project_id = ?2
           GROUP BY worker_id, entry_type`,
        )
        .bind(tenantId, projectId)
        .all<{
          worker_id: string;
          entry_type: WageLedgerEntryInput['entryType'];
          total_paise: number;
        }>(),
      db
        .prepare(
          `SELECT * FROM project_commitments WHERE tenant_id = ?1 AND project_id = ?2 ORDER BY created_at DESC`,
        )
        .bind(tenantId, projectId)
        .all<{
          id: string;
          vendor_name: string;
          category: string;
          description: string;
          original_committed_paise: number;
          incurred_consumed_paise: number;
          status: 'open' | 'partially_incurred' | 'fulfilled' | 'cancelled';
          expected_date: string | null;
          notes: string | null;
          version: number;
          created_at: string;
          updated_at: string;
        }>(),
      db
        .prepare(
          `SELECT
           COALESCE(SUM(CASE WHEN status = 'confirmed' AND direction = 'customer_payment' THEN amount_paise ELSE 0 END), 0)
           - COALESCE(SUM(CASE WHEN status = 'confirmed' AND direction = 'customer_refund' THEN amount_paise ELSE 0 END), 0) AS net_received,
           COALESCE(SUM(CASE WHEN status = 'pending' AND direction = 'customer_payment' THEN amount_paise ELSE 0 END), 0) AS pending_recv
         FROM payment_transactions WHERE tenant_id = ?1 AND project_id = ?2`,
        )
        .bind(tenantId, projectId)
        .first<{ net_received: number; pending_recv: number }>(),
    ]);

  let supplierIncurredMaterialCostPaise = 0;
  let supplierCashPaidPaise = 0;
  let supplierOutstandingPayablePaise = 0;
  try {
    const [supPurRes, supAllocRes] = await Promise.all([
      db
        .prepare(
          `SELECT id, total_amount_paise, paid_at_purchase_paise, advance_applied_paise, credit_note_paise, status
           FROM supplier_purchases WHERE tenant_id = ?1 AND project_id = ?2 AND status != 'cancelled'`,
        )
        .bind(tenantId, projectId)
        .all<{
          id: string;
          total_amount_paise: number;
          paid_at_purchase_paise: number;
          advance_applied_paise: number;
          credit_note_paise: number;
          status: string;
        }>(),
      db
        .prepare(
          `SELECT a.purchase_id, a.allocated_paise, a.allocation_type
           FROM supplier_payment_allocations a
           JOIN supplier_purchases p ON p.id = a.purchase_id AND p.tenant_id = a.tenant_id
           WHERE a.tenant_id = ?1 AND p.project_id = ?2 AND p.status != 'cancelled'`,
        )
        .bind(tenantId, projectId)
        .all<{ purchase_id: string; allocated_paise: number; allocation_type: string }>(),
    ]);

    const supCashByPurchase = new Map<string, number>();
    for (const a of supAllocRes.results ?? []) {
      if (a.allocation_type === 'cash_payment') {
        supCashByPurchase.set(
          a.purchase_id,
          (supCashByPurchase.get(a.purchase_id) ?? 0) + a.allocated_paise,
        );
      }
    }
    for (const sp of supPurRes.results ?? []) {
      const netPurchase = Math.max(0, sp.total_amount_paise - sp.credit_note_paise);
      const cashAlloc = supCashByPurchase.get(sp.id) ?? 0;
      const paidForPurchase = sp.paid_at_purchase_paise + sp.advance_applied_paise + cashAlloc;
      const rem = Math.max(0, netPurchase - paidForPurchase);
      supplierIncurredMaterialCostPaise += netPurchase;
      supplierCashPaidPaise += paidForPurchase;
      supplierOutstandingPayablePaise += rem;
    }
  } catch {
    // Graceful fallback when running against pre-0010 isolated test schemas
  }

  if (!projectRow) {
    throw new ApiHttpError(404, 'PROJECT_NOT_FOUND', 'Project not found.');
  }

  const activeContracts = contractsRes.results ?? [];
  const totalCurrentAgreedPaise = activeContracts.reduce(
    (sum, c) => sum + c.agreed_amount_paise,
    0,
  );
  const currentContractVersionId = activeContracts[0]?.current_version_id ?? null;

  const allCrs = crRes.results ?? [];
  const implementedDeltas = allCrs
    .filter((cr) => cr.state === 'implemented')
    .map((cr) => cr.net_customer_delta_paise);
  const sumImplementedDelta = implementedDeltas.reduce((s, d) => s + d, 0);
  // Recover v1 baseline accurately because contracts.agreed_amount_paise already reflects implemented CR deltas
  const originalContractValuePaise = totalCurrentAgreedPaise - sumImplementedDelta;
  const implementedInternalCostDeltas = allCrs
    .filter((cr) => cr.state === 'implemented')
    .map((cr) => cr.contractor_internal_cost_delta_paise);

  const wageEntries: WageLedgerEntryInput[] = (wageRow.results ?? []).map((r) => ({
    workerId: r.worker_id,
    entryType: r.entry_type,
    amountPaise: r.total_paise,
  }));

  const budgetBaselineSource = budgetRow
    ? ('confirmed_budget' as const)
    : projectRow.estimated_cost_paise > 0
      ? ('project_initial_estimate' as const)
      : ('missing' as const);
  const originalEstimatedBudgetPaise = budgetRow
    ? budgetRow.original_estimated_cost_paise
    : projectRow.estimated_cost_paise > 0
      ? projectRow.estimated_cost_paise
      : null;

  const commitments = commitmentsRes.results ?? [];

  const metrics: ProfitGuardMetrics = calculateProfitGuardMetrics({
    projectId: projectRow.id,
    projectCode: projectRow.code,
    projectName: projectRow.name,
    currentContractVersionId,
    originalContractValuePaise,
    implementedScopeLockDeltasPaise: implementedDeltas,
    originalEstimatedBudgetPaise,
    budgetBaselineSource,
    implementedScopeLockInternalCostDeltasPaise: implementedInternalCostDeltas,
    manualRemainingUncommittedPaise: budgetRow?.manual_remaining_uncommitted_paise ?? null,
    minMarginWarningBps: budgetRow?.min_margin_warning_bps ?? 1000,
    varianceThresholdBps: budgetRow?.variance_threshold_bps ?? 1000,
    actualPaidExpensesPaise: (expRow?.paid_exp ?? 0) + supplierCashPaidPaise,
    actualUnpaidExpensesPaise: (expRow?.unpaid_exp ?? 0) + supplierOutstandingPayablePaise,
    wageEntries,
    commitments: commitments.map((cm) => ({
      originalCommittedPaise: cm.original_committed_paise,
      incurredConsumedPaise: cm.incurred_consumed_paise,
      status: cm.status,
    })),
    customerPaymentsReceivedPaise: payRow?.net_received ?? 0,
    customerPendingPaymentsPaise: payRow?.pending_recv ?? 0,
    pendingScopeLockRequests: allCrs.map((cr) => ({
      state: cr.state,
      netCustomerDeltaPaise: cr.net_customer_delta_paise,
      baseContractVersionId: cr.base_contract_version_id,
    })),
  });

  return {
    metrics,
    supplierLedgerReconciliation: {
      incurredMaterialCostPaise: supplierIncurredMaterialCostPaise,
      cashPaidPaise: supplierCashPaidPaise,
      outstandingPayablePaise: supplierOutstandingPayablePaise,
    },
    budgetConfig: budgetRow
      ? {
          id: budgetRow.id,
          budgetBaselineSource: 'confirmed_budget' as const,
          originalEstimatedCostPaise: budgetRow.original_estimated_cost_paise,
          approvedCrCostDeltaPaise: budgetRow.approved_cr_cost_delta_paise,
          manualRemainingUncommittedPaise: budgetRow.manual_remaining_uncommitted_paise,
          minMarginWarningBps: budgetRow.min_margin_warning_bps,
          varianceThresholdBps: budgetRow.variance_threshold_bps,
          notes: budgetRow.notes,
          version: budgetRow.version,
          updatedAt: budgetRow.updated_at,
        }
      : {
          id: null,
          budgetBaselineSource,
          originalEstimatedCostPaise: originalEstimatedBudgetPaise,
          approvedCrCostDeltaPaise: implementedInternalCostDeltas.reduce((s, d) => s + d, 0),
          manualRemainingUncommittedPaise: null,
          minMarginWarningBps: 1000,
          varianceThresholdBps: 1000,
          notes: null,
          version: 0,
          updatedAt: null,
        },
    commitments: commitments.map((cm) => ({
      id: cm.id,
      vendorName: cm.vendor_name,
      category: cm.category,
      description: cm.description,
      originalCommittedPaise: cm.original_committed_paise,
      incurredConsumedPaise: cm.incurred_consumed_paise,
      remainingCommittedPaise:
        cm.status === 'cancelled' || cm.status === 'fulfilled'
          ? 0
          : Math.max(0, cm.original_committed_paise - cm.incurred_consumed_paise),
      status: cm.status,
      expectedDate: cm.expected_date,
      notes: cm.notes,
      version: cm.version,
      createdAt: cm.created_at,
    })),
  };
}

export function createPhase4ProfitGuardRoutes(): Hono<AppEnv> {
  const routes = new Hono<AppEnv>();

  // Strict privacy header across all ProfitGuard endpoints
  routes.use('/profitguard/*', async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-store, private');
  });
  routes.use('/projects/:projectId/profitguard*', async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-store, private');
  });

  // 1. Multi-Project Portfolio ProfitGuard (weighted margins, never averages of percentages)
  routes.get(
    '/profitguard/portfolio',
    requireAuth,
    requireTenantRole([...PROFITGUARD_ALLOWED_ROLES]),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const active = c.get('activeMembership')!;

      const projectsRes = await db
        .prepare(
          `SELECT id FROM projects WHERE tenant_id = ?1 AND archived_at IS NULL ORDER BY created_at DESC LIMIT 50`,
        )
        .bind(active.tenantId)
        .all<{ id: string }>();

      const projectIds = (projectsRes.results ?? []).map((p) => p.id);
      const siteResults = await Promise.all(
        projectIds.map((pid) => computeProjectProfitGuardData(db, active.tenantId, pid)),
      );
      const projectMetrics = siteResults.map((r) => r.metrics);
      const portfolio = calculatePortfolioProfitGuard(projectMetrics);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          portfolio,
          projects: projectMetrics,
        },
      });
    },
  );

  // 2. Project-Level ProfitGuard Financial Intelligence & Risk Warnings
  routes.get(
    '/projects/:projectId/profitguard',
    requireAuth,
    requireTenantRole([...PROFITGUARD_ALLOWED_ROLES]),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);

      const data = await computeProjectProfitGuardData(db, active.tenantId, projectId);
      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data,
      });
    },
  );

  // 3. Configure Budget Baseline, Manual Remaining Estimate & Contractor Thresholds
  routes.put(
    '/projects/:projectId/profitguard/budget',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);
      const body = await parseValidatedJson(c, upsertProjectBudgetSchema);

      const existing = await db
        .prepare(`SELECT id, version FROM project_budgets WHERE tenant_id = ?1 AND project_id = ?2`)
        .bind(active.tenantId, projectId)
        .first<{ id: string; version: number }>();

      const crCostRow = await db
        .prepare(
          `SELECT COALESCE(SUM(contractor_internal_cost_delta_paise), 0) AS cost_delta
           FROM change_requests WHERE tenant_id = ?1 AND project_id = ?2 AND state = 'implemented'`,
        )
        .bind(active.tenantId, projectId)
        .first<{ cost_delta: number }>();

      const nowIso = new Date().toISOString();
      const budgetId = existing?.id ?? `bdg_${crypto.randomUUID()}`;
      const approvedCrCostDelta = crCostRow?.cost_delta ?? 0;

      const stmt = existing
        ? db
            .prepare(
              `UPDATE project_budgets
               SET original_estimated_cost_paise = ?1,
                   approved_cr_cost_delta_paise = ?2,
                   manual_remaining_uncommitted_paise = ?3,
                   min_margin_warning_bps = ?4,
                   variance_threshold_bps = ?5,
                   notes = ?6,
                   updated_by = ?7,
                   version = version + 1,
                   updated_at = ?8
               WHERE id = ?9 AND tenant_id = ?10`,
            )
            .bind(
              body.originalEstimatedCostPaise,
              approvedCrCostDelta,
              body.manualRemainingUncommittedPaise ?? null,
              body.minMarginWarningBps,
              body.varianceThresholdBps,
              body.notes ?? null,
              user.id,
              nowIso,
              budgetId,
              active.tenantId,
            )
        : db
            .prepare(
              `INSERT INTO project_budgets
               (id, tenant_id, project_id, original_estimated_cost_paise, approved_cr_cost_delta_paise,
                manual_remaining_uncommitted_paise, min_margin_warning_bps, variance_threshold_bps,
                notes, version, updated_by, created_at, updated_at)
               VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 1, ?10, ?11, ?11)`,
            )
            .bind(
              budgetId,
              active.tenantId,
              projectId,
              body.originalEstimatedCostPaise,
              approvedCrCostDelta,
              body.manualRemainingUncommittedPaise ?? null,
              body.minMarginWarningBps,
              body.varianceThresholdBps,
              body.notes ?? null,
              user.id,
              nowIso,
            );

      await executeAtomicBatch(db, [
        stmt,
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'PROFITGUARD_BUDGET_SAVED',
          entityType: 'project_budget',
          entityId: budgetId,
          correlationId: c.get('requestId'),
          details: {
            projectId,
            originalEstimatedCostPaise: body.originalEstimatedCostPaise,
            manualRemainingUncommittedPaise: body.manualRemainingUncommittedPaise ?? null,
            minMarginWarningBps: body.minMarginWarningBps,
          },
          createdAt: nowIso,
        }),
      ]);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { budgetId, projectId },
      });
    },
  );

  // 4. Create Open Commitment (vendor/subcontract commitment excluded from actuals until expense posted)
  routes.post(
    '/projects/:projectId/commitments',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);
      const body = await parseValidatedJson(c, createCommitmentSchema);

      const commitmentId = `cmt_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();

      await executeAtomicBatch(db, [
        db
          .prepare(
            `INSERT INTO project_commitments
             (id, tenant_id, project_id, vendor_name, category, description,
              original_committed_paise, incurred_consumed_paise, status, expected_date,
              notes, version, created_by, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0, 'open', ?8, ?9, 1, ?10, ?11, ?11)`,
          )
          .bind(
            commitmentId,
            active.tenantId,
            projectId,
            body.vendorName,
            body.category,
            body.description,
            body.originalCommittedPaise,
            body.expectedDate ?? null,
            body.notes ?? null,
            user.id,
            nowIso,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'PROFITGUARD_COMMITMENT_CREATED',
          entityType: 'project_commitment',
          entityId: commitmentId,
          correlationId: c.get('requestId'),
          details: {
            projectId,
            vendorName: body.vendorName,
            originalCommittedPaise: body.originalCommittedPaise,
          },
          createdAt: nowIso,
        }),
      ]);

      return c.json(
        {
          ok: true,
          request_id: c.get('requestId'),
          data: {
            commitment: {
              id: commitmentId,
              projectId,
              vendorName: body.vendorName,
              category: body.category,
              description: body.description,
              originalCommittedPaise: body.originalCommittedPaise,
              incurredConsumedPaise: 0,
              remainingCommittedPaise: body.originalCommittedPaise,
              status: 'open',
              version: 1,
            },
          },
        },
        201,
      );
    },
  );

  // 5. Update / Cancel / Close Open Commitment
  routes.patch(
    '/commitments/:commitmentId',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const commitmentId = c.req.param('commitmentId');
      const body = await parseValidatedJson(c, updateCommitmentSchema);

      const existing = await db
        .prepare(`SELECT * FROM project_commitments WHERE id = ?1 AND tenant_id = ?2`)
        .bind(commitmentId, active.tenantId)
        .first<{
          id: string;
          project_id: string;
          vendor_name: string;
          description: string;
          original_committed_paise: number;
          incurred_consumed_paise: number;
          status: string;
          expected_date: string | null;
          notes: string | null;
          version: number;
        }>();

      if (!existing) {
        throw new ApiHttpError(404, 'COMMITMENT_NOT_FOUND', 'Commitment not found.');
      }

      if (body.expectedVersion !== existing.version) {
        throw new ApiHttpError(
          409,
          'VERSION_CONFLICT',
          'Commitment was updated concurrently. Refresh and retry.',
        );
      }

      const nowIso = new Date().toISOString();
      const nextVersion = existing.version + 1;

      await executeAtomicBatch(db, [
        db
          .prepare(
            `UPDATE project_commitments
             SET vendor_name = ?1,
                 description = ?2,
                 status = ?3,
                 expected_date = ?4,
                 notes = ?5,
                 version = ?6,
                 updated_at = ?7
             WHERE id = ?8 AND tenant_id = ?9 AND version = ?10`,
          )
          .bind(
            body.vendorName ?? existing.vendor_name,
            body.description ?? existing.description,
            body.status ?? existing.status,
            body.expectedDate !== undefined ? body.expectedDate : existing.expected_date,
            body.notes !== undefined ? body.notes : existing.notes,
            nextVersion,
            nowIso,
            commitmentId,
            active.tenantId,
            body.expectedVersion,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'PROFITGUARD_COMMITMENT_UPDATED',
          entityType: 'project_commitment',
          entityId: commitmentId,
          correlationId: c.get('requestId'),
          details: { nextStatus: body.status ?? existing.status, nextVersion },
          createdAt: nowIso,
        }),
      ]);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          commitmentId,
          status: body.status ?? existing.status,
          version: nextVersion,
        },
      });
    },
  );

  return routes;
}
