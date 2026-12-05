import { Hono, type Context } from 'hono';
import {
  attendanceCorrectSchema,
  attendanceCreateSchema,
  expenseCategoryCreateSchema,
  expenseCreateSchema,
  expenseReverseSchema,
  LEGACY_WORKER_TRADE_TYPES,
  paymentCreateSchema,
  paymentReverseOrConfirmSchema,
  wageLedgerEntryCreateSchema,
  workerCreateSchema,
  workerUpdateSchema,
} from '@gahariel/schemas';

const LEGACY_TRADE_SET = new Set<string>(LEGACY_WORKER_TRADE_TYPES);

function toLegacyTradeType(tradeCode: string): string {
  return LEGACY_TRADE_SET.has(tradeCode) ? tradeCode : 'other';
}

function parseSecondaryTrades(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}
import {
  assertSafePaise,
  calculateWageAccrualPaise,
  resolveShiftUnitsMilli,
  summarizeProjectPayments,
  summarizeWorkerWages,
  type PaymentRecordInput,
  type WageLedgerEntryInput,
} from '@gahariel/domain';
import { ApiHttpError, buildAuditInsert, executeAtomicBatch, requireDb } from '../lib/d1.js';
import { buildNotificationInsert, listProjectCustomerUserIds } from '../lib/notifications.js';
import {
  buildIdempotencyInsert,
  isTenantWideRole,
  parsePagination,
  resolveIdempotency,
  verifyCustomerInTenant,
  verifyProjectAccess,
  verifyWorkerInTenant,
} from '../lib/phase3-helpers.js';
import { parseValidatedJson } from '../lib/validation.js';
import {
  requireAuth,
  requireCsrf,
  requireTenantRole,
  requireEntitledTenantRole,
} from '../middleware/auth.js';
import type { AppEnv } from '../types.js';

function slugifyCategory(label: string): string {
  const base = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return base || `cat_${crypto.randomUUID().slice(0, 8)}`;
}

async function handleCreateExpense(c: Context<AppEnv>, forcedProjectId?: string) {
  const db = requireDb(c.env?.DB);
  const user = c.get('user')!;
  const active = c.get('activeMembership')!;
  const body = await parseValidatedJson(c, expenseCreateSchema);

  const projectId = forcedProjectId ?? body.projectId ?? null;
  const scope = forcedProjectId ? 'project' : body.expenseScope;

  if (scope === 'project' && !projectId) {
    throw new ApiHttpError(
      400,
      'PROJECT_REQUIRED',
      'Select a construction site for project-scoped expenses.',
    );
  }
  if (scope === 'overhead' && projectId) {
    throw new ApiHttpError(
      400,
      'OVERHEAD_CANNOT_LINK_PROJECT',
      'Business overhead expenses cannot be assigned to a specific construction site.',
    );
  }
  if (scope === 'overhead' && !isTenantWideRole(active.roleCode)) {
    throw new ApiHttpError(
      403,
      'OVERHEAD_ROLE_RESTRICTED',
      'Site supervisors may record project expenses only.',
    );
  }
  if (projectId) {
    await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);
  }

  let commitmentRow: {
    id: string;
    original_committed_paise: number;
    incurred_consumed_paise: number;
    status: string;
  } | null = null;
  if (body.commitmentId) {
    if (!projectId || scope !== 'project') {
      throw new ApiHttpError(
        400,
        'COMMITMENT_REQUIRES_PROJECT',
        'Open commitments can only be linked to site-scoped expenses.',
      );
    }
    commitmentRow = await db
      .prepare(
        `SELECT id, original_committed_paise, incurred_consumed_paise, status
         FROM project_commitments
         WHERE id = ?1 AND tenant_id = ?2 AND project_id = ?3`,
      )
      .bind(body.commitmentId, active.tenantId, projectId)
      .first<{
        id: string;
        original_committed_paise: number;
        incurred_consumed_paise: number;
        status: string;
      }>();
    if (!commitmentRow) {
      throw new ApiHttpError(404, 'COMMITMENT_NOT_FOUND', 'Project commitment not found.');
    }
    if (commitmentRow.status === 'cancelled') {
      throw new ApiHttpError(
        409,
        'COMMITMENT_CANCELLED',
        'Cancelled commitments cannot absorb new expenses.',
      );
    }
  }

  if (body.category === 'custom') {
    if (!body.customCategoryId) {
      throw new ApiHttpError(400, 'CUSTOM_CATEGORY_REQUIRED', 'Select a custom category.');
    }
    const catRow = await db
      .prepare(
        `SELECT id FROM expense_categories WHERE id = ?1 AND tenant_id = ?2 AND is_active = 1`,
      )
      .bind(body.customCategoryId, active.tenantId)
      .first<{ id: string }>();
    if (!catRow) {
      throw new ApiHttpError(404, 'CATEGORY_NOT_FOUND', 'Custom expense category not found.');
    }
  }

  const endpoint = forcedProjectId
    ? `/api/v1/projects/${forcedProjectId}/expenses`
    : '/api/v1/expenses';
  const idem = await resolveIdempotency({
    db,
    tenantId: active.tenantId,
    userId: user.id,
    endpoint,
    clientMutationId: body.clientMutationId,
    headerKey: c.req.header('idempotency-key'),
    payload: { ...body, projectId, scope },
  });
  if (idem.cached) {
    return c.json(idem.cached.body, idem.cached.status as 201);
  }

  const totalPaise = assertSafePaise(body.amountPaise + body.taxPaise, 'expense_total_paise');
  const expenseId = `exp_${crypto.randomUUID()}`;
  const nowIso = new Date().toISOString();

  const responsePayload = {
    ok: true as const,
    request_id: c.get('requestId'),
    data: {
      expense: {
        id: expenseId,
        projectId,
        expenseScope: scope,
        category: body.category,
        customCategoryId: body.customCategoryId ?? null,
        description: body.description,
        vendorName: body.vendorName ?? null,
        paymentMethod: body.paymentMethod,
        referenceNo: body.referenceNo ?? null,
        amountPaise: body.amountPaise,
        taxPaise: body.taxPaise,
        totalPaise,
        expenseDate: body.expenseDate,
        paymentState: body.paymentState,
        commitmentId: body.commitmentId ?? null,
        approvalStatus: 'confirmed',
      },
    },
  };

  const expenseInsertStmt = commitmentRow
    ? db
        .prepare(
          `INSERT INTO expenses
           (id, tenant_id, project_id, expense_scope, category, custom_category_id, description,
            vendor_name, payment_method, reference_no, amount_paise, tax_paise, total_paise,
            expense_date, payment_state, commitment_id, approval_status, created_by, created_at, updated_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, 'confirmed', ?17, ?18, ?18)`,
        )
        .bind(
          expenseId,
          active.tenantId,
          projectId,
          scope,
          body.category,
          body.customCategoryId ?? null,
          body.description,
          body.vendorName ?? null,
          body.paymentMethod,
          body.referenceNo ?? null,
          body.amountPaise,
          body.taxPaise,
          totalPaise,
          body.expenseDate,
          body.paymentState,
          commitmentRow.id,
          user.id,
          nowIso,
        )
    : db
        .prepare(
          `INSERT INTO expenses
           (id, tenant_id, project_id, expense_scope, category, custom_category_id, description,
            vendor_name, payment_method, reference_no, amount_paise, tax_paise, total_paise,
            expense_date, payment_state, approval_status, created_by, created_at, updated_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, 'confirmed', ?16, ?17, ?17)`,
        )
        .bind(
          expenseId,
          active.tenantId,
          projectId,
          scope,
          body.category,
          body.customCategoryId ?? null,
          body.description,
          body.vendorName ?? null,
          body.paymentMethod,
          body.referenceNo ?? null,
          body.amountPaise,
          body.taxPaise,
          totalPaise,
          body.expenseDate,
          body.paymentState,
          user.id,
          nowIso,
        );

  const batch: D1PreparedStatement[] = [
    expenseInsertStmt,
    buildAuditInsert(db, {
      tenantId: active.tenantId,
      actorUserId: user.id,
      actorRole: active.roleCode,
      action: 'EXPENSE_RECORDED',
      entityType: 'expense',
      entityId: expenseId,
      correlationId: c.get('requestId'),
      details: {
        projectId,
        expenseScope: scope,
        category: body.category,
        totalPaise,
        paymentState: body.paymentState,
        commitmentId: body.commitmentId ?? null,
      },
      createdAt: nowIso,
    }),
  ];

  if (commitmentRow) {
    batch.push(
      db
        .prepare(
          `UPDATE project_commitments
           SET incurred_consumed_paise = MIN(original_committed_paise, incurred_consumed_paise + ?1),
               status = CASE
                 WHEN incurred_consumed_paise + ?1 >= original_committed_paise THEN 'fulfilled'
                 ELSE 'partially_incurred'
               END,
               version = version + 1,
               updated_at = ?2
           WHERE id = ?3 AND tenant_id = ?4 AND status <> 'cancelled'`,
        )
        .bind(totalPaise, nowIso, commitmentRow.id, active.tenantId),
    );
  }

  if (idem.key && idem.requestSha256) {
    batch.unshift(
      buildIdempotencyInsert({
        db,
        tenantId: active.tenantId,
        userId: user.id,
        key: idem.key,
        endpoint,
        requestSha256: idem.requestSha256,
        responseStatus: 201,
        responseBody: responsePayload,
        nowIso,
      }),
    );
  }

  await executeAtomicBatch(db, batch);
  return c.json(responsePayload, 201);
}

export function createPhase3LedgerLabourRoutes(): Hono<AppEnv> {
  const routes = new Hono<AppEnv>();

  // --- 1. Expense Categories & Daily Expense Ledger ---
  routes.get(
    '/expense-categories',
    requireAuth,
    requireTenantRole([
      'contractor_owner',
      'contractor_manager',
      'supervisor_engineer',
      'accountant',
    ]),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const active = c.get('activeMembership')!;
      const rows = await db
        .prepare(
          `SELECT id, slug, label_en, label_kn, is_active FROM expense_categories
           WHERE tenant_id = ?1 AND is_active = 1 ORDER BY label_en ASC`,
        )
        .bind(active.tenantId)
        .all<{
          id: string;
          slug: string;
          label_en: string;
          label_kn: string | null;
          is_active: number;
        }>();

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          customCategories: (rows.results ?? []).map((r) => ({
            id: r.id,
            slug: r.slug,
            labelEn: r.label_en,
            labelKn: r.label_kn,
          })),
        },
      });
    },
  );

  routes.post(
    '/expense-categories',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const body = await parseValidatedJson(c, expenseCategoryCreateSchema);
      const id = `cat_${crypto.randomUUID()}`;
      const slug = slugifyCategory(body.labelEn);
      const nowIso = new Date().toISOString();

      await executeAtomicBatch(db, [
        db
          .prepare(
            `INSERT INTO expense_categories (id, tenant_id, slug, label_en, label_kn, is_active, created_by, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, 1, ?6, ?7)`,
          )
          .bind(id, active.tenantId, slug, body.labelEn, body.labelKn ?? null, user.id, nowIso),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'EXPENSE_CATEGORY_CREATED',
          entityType: 'expense_category',
          entityId: id,
          correlationId: c.get('requestId'),
          details: { slug },
          createdAt: nowIso,
        }),
      ]);

      return c.json(
        {
          ok: true,
          request_id: c.get('requestId'),
          data: { category: { id, slug, labelEn: body.labelEn, labelKn: body.labelKn ?? null } },
        },
        201,
      );
    },
  );

  routes.get(
    '/expenses',
    requireAuth,
    requireTenantRole([
      'contractor_owner',
      'contractor_manager',
      'supervisor_engineer',
      'accountant',
    ]),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const { limit, offset } = parsePagination(c);
      const projectId = c.req.query('projectId')?.trim() || null;
      const scope = c.req.query('scope')?.trim() || null;
      const category = c.req.query('category')?.trim() || null;
      const paymentState = c.req.query('paymentState')?.trim() || null;
      const month = c.req.query('month')?.trim() || null; // YYYY-MM
      const q = (c.req.query('q') ?? '').trim().toLowerCase();

      if (projectId) {
        await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);
      }

      const conditions = ['e.tenant_id = ?1'];
      const binds: unknown[] = [active.tenantId];

      if (!isTenantWideRole(active.roleCode)) {
        binds.push(user.id);
        conditions.push(
          `e.expense_scope = 'project' AND EXISTS (SELECT 1 FROM project_memberships pm WHERE pm.tenant_id = e.tenant_id AND pm.project_id = e.project_id AND pm.user_id = ?${binds.length} AND pm.status = 'active')`,
        );
      }
      if (projectId) {
        binds.push(projectId);
        conditions.push(`e.project_id = ?${binds.length}`);
      }
      if (scope === 'project' || scope === 'overhead') {
        binds.push(scope);
        conditions.push(`e.expense_scope = ?${binds.length}`);
      }
      if (category) {
        binds.push(category);
        conditions.push(`e.category = ?${binds.length}`);
      }
      if (paymentState === 'paid' || paymentState === 'unpaid_liability') {
        binds.push(paymentState);
        conditions.push(`e.payment_state = ?${binds.length}`);
      }
      if (month && /^\d{4}-\d{2}$/.test(month)) {
        binds.push(`${month}%`);
        conditions.push(`e.expense_date LIKE ?${binds.length}`);
      }
      if (q) {
        const pattern = `%${q}%`;
        binds.push(pattern);
        const idx = binds.length;
        conditions.push(
          `(LOWER(e.description) LIKE ?${idx} OR LOWER(COALESCE(e.vendor_name, '')) LIKE ?${idx} OR LOWER(COALESCE(e.reference_no, '')) LIKE ?${idx})`,
        );
      }

      const whereSql = conditions.join(' AND ');
      const todayIst = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(
        new Date(),
      );
      const currentMonth = todayIst.slice(0, 7);

      const [rowsRes, summaryRes] = await Promise.all([
        db
          .prepare(
            `SELECT e.*, p.name AS project_name, u.display_name AS recorded_by_name, ec.label_en AS custom_label_en, ec.label_kn AS custom_label_kn
             FROM expenses e
             LEFT JOIN projects p ON p.id = e.project_id AND p.tenant_id = e.tenant_id
             LEFT JOIN users u ON u.id = e.created_by
             LEFT JOIN expense_categories ec ON ec.id = e.custom_category_id AND ec.tenant_id = e.tenant_id
             WHERE ${whereSql}
             ORDER BY e.expense_date DESC, e.created_at DESC
             LIMIT ?${binds.length + 1} OFFSET ?${binds.length + 2}`,
          )
          .bind(...binds, limit, offset)
          .all<{
            id: string;
            project_id: string | null;
            project_name: string | null;
            expense_scope: string;
            category: string;
            custom_category_id: string | null;
            custom_label_en: string | null;
            custom_label_kn: string | null;
            description: string;
            vendor_name: string | null;
            payment_method: string;
            reference_no: string | null;
            amount_paise: number;
            tax_paise: number;
            total_paise: number;
            expense_date: string;
            payment_state: string;
            approval_status: string;
            reverses_expense_id: string | null;
            reversal_reason: string | null;
            recorded_by_name: string | null;
            created_at: string;
          }>(),
        db
          .prepare(
            `SELECT
               COALESCE(SUM(CASE WHEN e.approval_status = 'confirmed' THEN e.total_paise ELSE 0 END), 0) AS filtered_incurred_paise,
               COALESCE(SUM(CASE WHEN e.approval_status = 'confirmed' AND e.payment_state = 'paid' THEN e.total_paise ELSE 0 END), 0) AS filtered_paid_paise,
               COALESCE(SUM(CASE WHEN e.approval_status = 'confirmed' AND e.payment_state = 'unpaid_liability' THEN e.total_paise ELSE 0 END), 0) AS filtered_unpaid_paise,
               COALESCE(SUM(CASE WHEN e.approval_status = 'confirmed' AND e.expense_date = ?${binds.length + 1} THEN e.total_paise ELSE 0 END), 0) AS today_incurred_paise,
               COALESCE(SUM(CASE WHEN e.approval_status = 'confirmed' AND e.expense_date LIKE ?${binds.length + 2} THEN e.total_paise ELSE 0 END), 0) AS month_incurred_paise
             FROM expenses e
             WHERE ${whereSql}`,
          )
          .bind(...binds, todayIst, `${currentMonth}%`)
          .first<{
            filtered_incurred_paise: number;
            filtered_paid_paise: number;
            filtered_unpaid_paise: number;
            today_incurred_paise: number;
            month_incurred_paise: number;
          }>(),
      ]);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          expenses: (rowsRes.results ?? []).map((e) => ({
            id: e.id,
            projectId: e.project_id,
            projectName: e.project_name,
            expenseScope: e.expense_scope,
            category: e.category,
            customCategoryId: e.custom_category_id,
            customLabelEn: e.custom_label_en,
            customLabelKn: e.custom_label_kn,
            description: e.description,
            vendorName: e.vendor_name,
            paymentMethod: e.payment_method,
            referenceNo: e.reference_no,
            amountPaise: e.amount_paise,
            taxPaise: e.tax_paise,
            totalPaise: e.total_paise,
            expenseDate: e.expense_date,
            paymentState: e.payment_state,
            approvalStatus: e.approval_status,
            reversesExpenseId: e.reverses_expense_id,
            reversalReason: e.reversal_reason,
            recordedByName: e.recorded_by_name,
            createdAt: e.created_at,
          })),
          totals: {
            filteredIncurredPaise: summaryRes?.filtered_incurred_paise ?? 0,
            filteredPaidPaise: summaryRes?.filtered_paid_paise ?? 0,
            filteredUnpaidPaise: summaryRes?.filtered_unpaid_paise ?? 0,
            todayIncurredPaise: summaryRes?.today_incurred_paise ?? 0,
            monthIncurredPaise: summaryRes?.month_incurred_paise ?? 0,
          },
          pagination: { limit, offset },
        },
      });
    },
  );

  routes.post(
    '/expenses',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole([
      'contractor_owner',
      'contractor_manager',
      'supervisor_engineer',
      'accountant',
    ]),
    (c) => handleCreateExpense(c),
  );

  routes.post(
    '/projects/:projectId/expenses',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager', 'supervisor_engineer']),
    (c) => handleCreateExpense(c, c.req.param('projectId')),
  );

  routes.post(
    '/expenses/:expenseId/reverse',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager', 'accountant']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const expenseId = c.req.param('expenseId');
      const body = await parseValidatedJson(c, expenseReverseSchema);

      const existing = await db
        .prepare(`SELECT * FROM expenses WHERE id = ?1 AND tenant_id = ?2`)
        .bind(expenseId, active.tenantId)
        .first<{
          id: string;
          project_id: string | null;
          expense_scope: string;
          approval_status: string;
          commitment_id: string | null;
          total_paise: number;
        }>();

      if (!existing) {
        throw new ApiHttpError(404, 'EXPENSE_NOT_FOUND', 'Expense record not found.');
      }
      if (existing.approval_status === 'reversed') {
        throw new ApiHttpError(409, 'EXPENSE_ALREADY_REVERSED', 'Expense was already reversed.');
      }

      const nowIso = new Date().toISOString();
      const batch: D1PreparedStatement[] = [
        db
          .prepare(
            `UPDATE expenses SET approval_status = 'reversed', reversal_reason = ?1, updated_at = ?2
             WHERE id = ?3 AND tenant_id = ?4 AND approval_status <> 'reversed'`,
          )
          .bind(body.reason, nowIso, expenseId, active.tenantId),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'EXPENSE_REVERSED',
          entityType: 'expense',
          entityId: expenseId,
          correlationId: c.get('requestId'),
          details: { reason: body.reason, reversedTotalPaise: existing.total_paise },
          createdAt: nowIso,
        }),
      ];

      if (existing.commitment_id) {
        batch.push(
          db
            .prepare(
              `UPDATE project_commitments
               SET incurred_consumed_paise = MAX(0, incurred_consumed_paise - ?1),
                   status = CASE
                     WHEN status = 'cancelled' THEN 'cancelled'
                     WHEN MAX(0, incurred_consumed_paise - ?1) = 0 THEN 'open'
                     WHEN MAX(0, incurred_consumed_paise - ?1) < original_committed_paise THEN 'partially_incurred'
                     ELSE 'fulfilled'
                   END,
                   version = version + 1,
                   updated_at = ?2
               WHERE id = ?3 AND tenant_id = ?4`,
            )
            .bind(existing.total_paise, nowIso, existing.commitment_id, active.tenantId),
        );
      }

      let replacementId: string | null = null;
      if (body.replacementExpense) {
        const rep = body.replacementExpense;
        const repProjectId = rep.projectId ?? existing.project_id;
        if (rep.expenseScope === 'project' && !repProjectId) {
          throw new ApiHttpError(
            400,
            'PROJECT_REQUIRED',
            'Replacement project expense needs a site.',
          );
        }
        const repTotal = assertSafePaise(rep.amountPaise + rep.taxPaise, 'replacement_total_paise');
        replacementId = `exp_${crypto.randomUUID()}`;
        batch.push(
          db
            .prepare(
              `INSERT INTO expenses
               (id, tenant_id, project_id, expense_scope, category, custom_category_id, description,
                vendor_name, payment_method, reference_no, amount_paise, tax_paise, total_paise,
                expense_date, payment_state, approval_status, reverses_expense_id, created_by, created_at, updated_at)
               VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, 'confirmed', ?16, ?17, ?18, ?18)`,
            )
            .bind(
              replacementId,
              active.tenantId,
              rep.expenseScope === 'overhead' ? null : repProjectId,
              rep.expenseScope,
              rep.category,
              rep.customCategoryId ?? null,
              rep.description,
              rep.vendorName ?? null,
              rep.paymentMethod,
              rep.referenceNo ?? null,
              rep.amountPaise,
              rep.taxPaise,
              repTotal,
              rep.expenseDate,
              rep.paymentState,
              expenseId,
              user.id,
              nowIso,
            ),
          buildAuditInsert(db, {
            tenantId: active.tenantId,
            actorUserId: user.id,
            actorRole: active.roleCode,
            action: 'EXPENSE_CORRECTION_POSTED',
            entityType: 'expense',
            entityId: replacementId,
            correlationId: c.get('requestId'),
            details: { replacesExpenseId: expenseId, totalPaise: repTotal },
            createdAt: nowIso,
          }),
        );
      }

      await executeAtomicBatch(db, batch);
      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { reversedExpenseId: expenseId, replacementExpenseId: replacementId },
      });
    },
  );

  // --- 2. PayTrack Customer Payment Ledger ---
  routes.get(
    '/payments',
    requireAuth,
    requireTenantRole(['contractor_owner', 'contractor_manager', 'accountant']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const { limit, offset } = parsePagination(c);
      const projectId = c.req.query('projectId')?.trim() || null;

      let agreedContractValuePaise: number;
      if (projectId) {
        await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);
        const cRow = await db
          .prepare(
            `SELECT COALESCE(SUM(agreed_amount_paise), 0) AS total_agreed
             FROM contracts WHERE tenant_id = ?1 AND project_id = ?2
               AND contract_stage IN ('issued','accepted_in_app','externally_agreed')`,
          )
          .bind(active.tenantId, projectId)
          .first<{ total_agreed: number }>();
        agreedContractValuePaise = cRow?.total_agreed ?? 0;
      } else {
        const cRow = await db
          .prepare(
            `SELECT COALESCE(SUM(agreed_amount_paise), 0) AS total_agreed
             FROM contracts WHERE tenant_id = ?1
               AND contract_stage IN ('issued','accepted_in_app','externally_agreed')`,
          )
          .bind(active.tenantId)
          .first<{ total_agreed: number }>();
        agreedContractValuePaise = cRow?.total_agreed ?? 0;
      }

      const whereSql = projectId ? `pt.tenant_id = ?1 AND pt.project_id = ?2` : `pt.tenant_id = ?1`;
      const binds = projectId ? [active.tenantId, projectId] : [active.tenantId];

      const [listRes, allPayRes, businessRow] = await Promise.all([
        db
          .prepare(
            `SELECT pt.*, p.name AS project_name, c.display_name AS customer_name, u.display_name AS recorded_by_name
             FROM payment_transactions pt
             JOIN projects p ON p.id = pt.project_id AND p.tenant_id = pt.tenant_id
             LEFT JOIN customers c ON c.id = COALESCE(pt.customer_id, p.customer_id) AND c.tenant_id = pt.tenant_id
             LEFT JOIN users u ON u.id = pt.recorded_by
             WHERE ${whereSql}
             ORDER BY pt.received_at DESC, pt.created_at DESC
             LIMIT ?${binds.length + 1} OFFSET ?${binds.length + 2}`,
          )
          .bind(...binds, limit, offset)
          .all<{
            id: string;
            project_id: string;
            project_name: string;
            customer_id: string | null;
            customer_name: string | null;
            invoice_id: string | null;
            direction: PaymentRecordInput['direction'];
            payment_kind: string;
            method: string;
            reference_no: string | null;
            description: string | null;
            status: PaymentRecordInput['status'];
            amount_paise: number;
            received_at: string;
            reversal_reason: string | null;
            recorded_by_name: string | null;
            created_at: string;
          }>(),
        db
          .prepare(
            `SELECT direction, status, amount_paise, invoice_id FROM payment_transactions pt WHERE ${whereSql}`,
          )
          .bind(...binds)
          .all<{
            direction: PaymentRecordInput['direction'];
            status: PaymentRecordInput['status'];
            amount_paise: number;
            invoice_id: string | null;
          }>(),
        db
          .prepare(`SELECT name, city, state FROM tenants WHERE id = ?1`)
          .bind(active.tenantId)
          .first<{ name: string; city: string; state: string }>(),
      ]);

      const summary = summarizeProjectPayments(
        agreedContractValuePaise,
        (allPayRes.results ?? []).map((p) => ({
          direction: p.direction,
          status: p.status,
          amountPaise: p.amount_paise,
          invoiceId: p.invoice_id,
        })),
      );

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          summary,
          business: businessRow,
          payments: (listRes.results ?? []).map((r) => ({
            id: r.id,
            projectId: r.project_id,
            projectName: r.project_name,
            customerId: r.customer_id,
            customerName: r.customer_name,
            invoiceId: r.invoice_id,
            direction: r.direction,
            paymentKind: r.payment_kind,
            method: r.method,
            referenceNo: r.reference_no,
            description: r.description,
            status: r.status,
            amountPaise: r.amount_paise,
            receivedAt: r.received_at,
            reversalReason: r.reversal_reason,
            recordedByName: r.recorded_by_name,
            createdAt: r.created_at,
          })),
          pagination: { limit, offset },
        },
      });
    },
  );

  routes.post(
    '/projects/:projectId/payments',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager', 'accountant']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      const project = await verifyProjectAccess(
        db,
        active.tenantId,
        user.id,
        active.roleCode,
        projectId,
      );
      const body = await parseValidatedJson(c, paymentCreateSchema);

      const resolvedCustomerId = body.customerId ?? project.customer_id ?? null;
      if (resolvedCustomerId) {
        await verifyCustomerInTenant(db, active.tenantId, resolvedCustomerId);
      }

      const endpoint = `/api/v1/projects/${projectId}/payments`;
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

      const paymentId = `pay_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      const confirmedAt = body.status === 'confirmed' ? nowIso : null;

      const responsePayload = {
        ok: true as const,
        request_id: c.get('requestId'),
        data: {
          payment: {
            id: paymentId,
            projectId,
            customerId: resolvedCustomerId,
            direction: body.direction,
            paymentKind: body.paymentKind,
            method: body.method,
            referenceNo: body.referenceNo ?? null,
            description: body.description ?? null,
            amountPaise: body.amountPaise,
            receivedAt: body.receivedAt,
            status: body.status,
          },
        },
      };

      const batch: D1PreparedStatement[] = [
        db
          .prepare(
            `INSERT INTO payment_transactions
             (id, tenant_id, project_id, customer_id, invoice_id, direction, payment_kind, method,
              reference_no, description, status, amount_paise, received_at, confirmed_at, recorded_by, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)`,
          )
          .bind(
            paymentId,
            active.tenantId,
            projectId,
            resolvedCustomerId,
            body.invoiceId ?? null,
            body.direction,
            body.paymentKind,
            body.method,
            body.referenceNo ?? null,
            body.description ?? null,
            body.status,
            body.amountPaise,
            body.receivedAt,
            confirmedAt,
            user.id,
            nowIso,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'PAYMENT_RECORDED',
          entityType: 'payment_transaction',
          entityId: paymentId,
          correlationId: c.get('requestId'),
          details: {
            projectId,
            direction: body.direction,
            paymentKind: body.paymentKind,
            status: body.status,
            amountPaise: body.amountPaise,
          },
          createdAt: nowIso,
        }),
      ];

      if (idem.key && idem.requestSha256) {
        batch.unshift(
          buildIdempotencyInsert({
            db,
            tenantId: active.tenantId,
            userId: user.id,
            key: idem.key,
            endpoint,
            requestSha256: idem.requestSha256,
            responseStatus: 201,
            responseBody: responsePayload,
            nowIso,
          }),
        );
      }

      await executeAtomicBatch(db, batch);
      return c.json(responsePayload, 201);
    },
  );

  routes.post(
    '/payments/:paymentId/transition',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager', 'accountant']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const paymentId = c.req.param('paymentId');
      const body = await parseValidatedJson(c, paymentReverseOrConfirmSchema);

      const existing = await db
        .prepare(
          `SELECT id, project_id, status, amount_paise FROM payment_transactions WHERE id = ?1 AND tenant_id = ?2`,
        )
        .bind(paymentId, active.tenantId)
        .first<{ id: string; project_id: string; status: string; amount_paise: number }>();

      if (!existing) {
        throw new ApiHttpError(404, 'PAYMENT_NOT_FOUND', 'Payment record not found.');
      }
      if (existing.status === 'reversed') {
        throw new ApiHttpError(
          409,
          'PAYMENT_ALREADY_REVERSED',
          'Payment has already been reversed.',
        );
      }

      const nowIso = new Date().toISOString();
      if (body.action === 'confirm') {
        if (existing.status !== 'pending') {
          throw new ApiHttpError(409, 'PAYMENT_ALREADY_CONFIRMED', 'Payment is already confirmed.');
        }
        const customerUserIds = await listProjectCustomerUserIds(
          db,
          active.tenantId,
          existing.project_id,
        );
        await executeAtomicBatch(db, [
          db
            .prepare(
              `UPDATE payment_transactions SET status = 'confirmed', confirmed_at = ?1 WHERE id = ?2 AND tenant_id = ?3 AND status = 'pending'`,
            )
            .bind(nowIso, paymentId, active.tenantId),
          buildAuditInsert(db, {
            tenantId: active.tenantId,
            actorUserId: user.id,
            actorRole: active.roleCode,
            action: 'PAYMENT_CONFIRMED',
            entityType: 'payment_transaction',
            entityId: paymentId,
            correlationId: c.get('requestId'),
            createdAt: nowIso,
          }),
          ...customerUserIds.map((custUid) =>
            buildNotificationInsert({
              db,
              tenantId: active.tenantId,
              userId: custUid,
              projectId: existing.project_id,
              eventKey: 'payment.confirmed',
              title: 'Payment confirmed',
              titleKn: 'ಪಾವತಿ ದೃಢೀಕರಿಸಲಾಗಿದೆ',
              body: 'Contractor verified and confirmed your payment entry.',
              bodyKn: 'ಗುತ್ತಿಗೆದಾರರು ನಿಮ್ಮ ಪಾವತಿಯನ್ನು ಪರಿಶೀಲಿಸಿ ದೃಢೀಕರಿಸಿದ್ದಾರೆ.',
              entityType: 'payment_transaction',
              entityId: paymentId,
              dedupKey: `pay_conf_${paymentId}`,
              createdAt: nowIso,
            }),
          ),
        ]);
        return c.json({
          ok: true,
          request_id: c.get('requestId'),
          data: { paymentId, status: 'confirmed' },
        });
      }

      if (!body.reason || body.reason.trim().length < 4) {
        throw new ApiHttpError(
          400,
          'REVERSAL_REASON_REQUIRED',
          'Enter a reason for reversing this payment.',
        );
      }

      await executeAtomicBatch(db, [
        db
          .prepare(
            `UPDATE payment_transactions SET status = 'reversed', reversed_at = ?1, reversal_reason = ?2
             WHERE id = ?3 AND tenant_id = ?4 AND status <> 'reversed'`,
          )
          .bind(nowIso, body.reason.trim(), paymentId, active.tenantId),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'PAYMENT_REVERSED',
          entityType: 'payment_transaction',
          entityId: paymentId,
          correlationId: c.get('requestId'),
          details: { reason: body.reason.trim(), amountPaise: existing.amount_paise },
          createdAt: nowIso,
        }),
      ]);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { paymentId, status: 'reversed' },
      });
    },
  );

  // --- 3. LabourTrack: Worker Directory, Attendance & Wages ---
  routes.get(
    '/workers',
    requireAuth,
    requireTenantRole([
      'contractor_owner',
      'contractor_manager',
      'supervisor_engineer',
      'accountant',
    ]),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const { limit, offset } = parsePagination(c);
      const projectId = c.req.query('projectId')?.trim() || null;
      const status = c.req.query('status') ?? 'active';

      if (projectId) {
        await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);
      }

      const conditions = ['w.tenant_id = ?1'];
      const binds: unknown[] = [active.tenantId];

      if (status === 'active' || status === 'archived') {
        binds.push(status);
        conditions.push(`w.status = ?${binds.length}`);
      }
      if (projectId) {
        binds.push(projectId);
        conditions.push(`w.assigned_project_id = ?${binds.length}`);
      }
      if (!isTenantWideRole(active.roleCode)) {
        binds.push(user.id);
        conditions.push(
          `(w.assigned_project_id IS NOT NULL AND EXISTS (SELECT 1 FROM project_memberships pm WHERE pm.tenant_id = w.tenant_id AND pm.project_id = w.assigned_project_id AND pm.user_id = ?${binds.length} AND pm.status = 'active'))`,
        );
      }

      const [workersRes, wageRowsRes] = await Promise.all([
        db
          .prepare(
            `SELECT w.*, p.name AS assigned_project_name
             FROM workers w
             LEFT JOIN projects p ON p.id = w.assigned_project_id AND p.tenant_id = w.tenant_id
             WHERE ${conditions.join(' AND ')}
             ORDER BY w.display_name ASC
             LIMIT ?${binds.length + 1} OFFSET ?${binds.length + 2}`,
          )
          .bind(...binds, limit, offset)
          .all<{
            id: string;
            display_name: string;
            phone: string | null;
            trade_type: string;
            trade_code?: string | null;
            custom_trade_label?: string | null;
            custom_trade_label_kn?: string | null;
            secondary_trades_json?: string | null;
            assigned_project_id: string | null;
            assigned_project_name: string | null;
            wage_basis: string;
            daily_rate_paise: number;
            linked_user_id: string | null;
            notes: string | null;
            status: string;
            version: number;
            created_at: string;
          }>(),
        db
          .prepare(
            `SELECT worker_id, entry_type, amount_paise FROM wage_ledgers WHERE tenant_id = ?1`,
          )
          .bind(active.tenantId)
          .all<{
            worker_id: string;
            entry_type: WageLedgerEntryInput['entryType'];
            amount_paise: number;
          }>(),
      ]);

      const entriesByWorker = new Map<string, WageLedgerEntryInput[]>();
      for (const row of wageRowsRes.results ?? []) {
        const list = entriesByWorker.get(row.worker_id) ?? [];
        list.push({ entryType: row.entry_type, amountPaise: row.amount_paise });
        entriesByWorker.set(row.worker_id, list);
      }

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          workers: (workersRes.results ?? []).map((w) => ({
            id: w.id,
            displayName: w.display_name,
            phone: w.phone,
            tradeType: w.trade_code ?? w.trade_type,
            customTradeLabel: w.custom_trade_label ?? null,
            customTradeLabelKn: w.custom_trade_label_kn ?? null,
            secondaryTrades: parseSecondaryTrades(w.secondary_trades_json),
            assignedProjectId: w.assigned_project_id,
            assignedProjectName: w.assigned_project_name,
            wageBasis: w.wage_basis,
            dailyRatePaise: w.daily_rate_paise,
            linkedUserId: w.linked_user_id,
            notes: w.notes,
            status: w.status,
            version: w.version,
            wageSummary: summarizeWorkerWages(entriesByWorker.get(w.id) ?? []),
          })),
          pagination: { limit, offset },
        },
      });
    },
  );

  routes.post(
    '/workers',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const body = await parseValidatedJson(c, workerCreateSchema);

      if (body.assignedProjectId) {
        await verifyProjectAccess(
          db,
          active.tenantId,
          user.id,
          active.roleCode,
          body.assignedProjectId,
        );
      }

      const workerId = `wrk_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();

      await executeAtomicBatch(db, [
        db
          .prepare(
            `INSERT INTO workers
             (id, tenant_id, display_name, phone, trade_type, trade_code, custom_trade_label, custom_trade_label_kn, secondary_trades_json, assigned_project_id, wage_basis, daily_rate_paise, notes, status, version, created_by, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'daily', ?11, ?12, 'active', 1, ?13, ?14, ?14)`,
          )
          .bind(
            workerId,
            active.tenantId,
            body.displayName,
            body.phone ?? null,
            toLegacyTradeType(body.tradeType),
            body.tradeType,
            body.customTradeLabel ?? null,
            body.customTradeLabelKn ?? null,
            JSON.stringify(body.secondaryTrades ?? []),
            body.assignedProjectId ?? null,
            body.dailyRatePaise,
            body.notes ?? null,
            user.id,
            nowIso,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'WORKER_ADDED',
          entityType: 'worker',
          entityId: workerId,
          correlationId: c.get('requestId'),
          details: { tradeType: body.tradeType, dailyRatePaise: body.dailyRatePaise },
          createdAt: nowIso,
        }),
      ]);

      return c.json(
        {
          ok: true,
          request_id: c.get('requestId'),
          data: {
            worker: {
              id: workerId,
              displayName: body.displayName,
              phone: body.phone ?? null,
              tradeType: body.tradeType,
              customTradeLabel: body.customTradeLabel ?? null,
              customTradeLabelKn: body.customTradeLabelKn ?? null,
              secondaryTrades: body.secondaryTrades ?? [],
              assignedProjectId: body.assignedProjectId ?? null,
              dailyRatePaise: body.dailyRatePaise,
              status: 'active',
              version: 1,
            },
          },
        },
        201,
      );
    },
  );

  routes.patch(
    '/workers/:workerId',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const workerId = c.req.param('workerId');
      const body = await parseValidatedJson(c, workerUpdateSchema);

      const existing = await db
        .prepare(`SELECT * FROM workers WHERE id = ?1 AND tenant_id = ?2`)
        .bind(workerId, active.tenantId)
        .first<{
          id: string;
          display_name: string;
          phone: string | null;
          trade_type: string;
          trade_code?: string | null;
          custom_trade_label?: string | null;
          custom_trade_label_kn?: string | null;
          secondary_trades_json?: string | null;
          assigned_project_id: string | null;
          daily_rate_paise: number;
          notes: string | null;
          status: string;
          version: number;
        }>();

      if (!existing) {
        throw new ApiHttpError(404, 'WORKER_NOT_FOUND', 'Worker not found.');
      }

      if (body.assignedProjectId) {
        await verifyProjectAccess(
          db,
          active.tenantId,
          user.id,
          active.roleCode,
          body.assignedProjectId,
        );
      }

      const nextVersion = body.expectedVersion + 1;
      const nowIso = new Date().toISOString();

      // Updating workers.daily_rate_paise ONLY affects future attendance logs;
      // historical attendance_logs preserve daily_rate_snapshot_paise cleanly!
      await executeAtomicBatch(db, [
        db
          .prepare(
            `INSERT INTO directory_version_locks (entity_type, entity_id, version_number, locked_at)
             VALUES ('worker', ?1, ?2, ?3)`,
          )
          .bind(workerId, nextVersion, nowIso),
        db
          .prepare(
            `UPDATE workers
             SET display_name = ?1, phone = ?2, trade_type = ?3, trade_code = ?4,
                 custom_trade_label = ?5, custom_trade_label_kn = ?6, secondary_trades_json = ?7,
                 assigned_project_id = ?8, daily_rate_paise = ?9, notes = ?10, status = ?11,
                 version = ?12, updated_at = ?13
             WHERE id = ?14 AND tenant_id = ?15 AND version = ?16`,
          )
          .bind(
            body.displayName ?? existing.display_name,
            body.phone !== undefined ? body.phone : existing.phone,
            body.tradeType !== undefined ? toLegacyTradeType(body.tradeType) : existing.trade_type,
            body.tradeType !== undefined
              ? body.tradeType
              : (existing.trade_code ?? existing.trade_type),
            body.customTradeLabel !== undefined
              ? body.customTradeLabel
              : (existing.custom_trade_label ?? null),
            body.customTradeLabelKn !== undefined
              ? body.customTradeLabelKn
              : (existing.custom_trade_label_kn ?? null),
            body.secondaryTrades !== undefined
              ? JSON.stringify(body.secondaryTrades)
              : (existing.secondary_trades_json ?? '[]'),
            body.assignedProjectId !== undefined
              ? body.assignedProjectId
              : existing.assigned_project_id,
            body.dailyRatePaise ?? existing.daily_rate_paise,
            body.notes !== undefined ? body.notes : existing.notes,
            body.status ?? existing.status,
            nextVersion,
            nowIso,
            workerId,
            active.tenantId,
            body.expectedVersion,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'WORKER_UPDATED',
          entityType: 'worker',
          entityId: workerId,
          correlationId: c.get('requestId'),
          details: {
            nextVersion,
            dailyRatePaise: body.dailyRatePaise ?? existing.daily_rate_paise,
          },
          createdAt: nowIso,
        }),
      ]);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { workerId, version: nextVersion },
      });
    },
  );

  routes.get(
    '/attendance',
    requireAuth,
    requireTenantRole([
      'contractor_owner',
      'contractor_manager',
      'supervisor_engineer',
      'accountant',
    ]),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const { limit, offset } = parsePagination(c);
      const projectId = c.req.query('projectId')?.trim() || null;
      const workDate = c.req.query('workDate')?.trim() || null;
      const workerId = c.req.query('workerId')?.trim() || null;

      if (projectId) {
        await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);
      }

      const conditions = ['al.tenant_id = ?1'];
      const binds: unknown[] = [active.tenantId];

      if (!isTenantWideRole(active.roleCode)) {
        binds.push(user.id);
        conditions.push(
          `EXISTS (SELECT 1 FROM project_memberships pm WHERE pm.tenant_id = al.tenant_id AND pm.project_id = al.project_id AND pm.user_id = ?${binds.length} AND pm.status = 'active')`,
        );
      }
      if (projectId) {
        binds.push(projectId);
        conditions.push(`al.project_id = ?${binds.length}`);
      }
      if (workDate) {
        binds.push(workDate);
        conditions.push(`al.work_date = ?${binds.length}`);
      }
      if (workerId) {
        binds.push(workerId);
        conditions.push(`al.worker_id = ?${binds.length}`);
      }

      const rows = await db
        .prepare(
          `SELECT al.*, w.display_name AS worker_name, w.trade_type, p.name AS project_name
           FROM attendance_logs al
           JOIN workers w ON w.id = al.worker_id AND w.tenant_id = al.tenant_id
           JOIN projects p ON p.id = al.project_id AND p.tenant_id = al.tenant_id
           WHERE ${conditions.join(' AND ')}
           ORDER BY al.work_date DESC, al.created_at DESC
           LIMIT ?${binds.length + 1} OFFSET ?${binds.length + 2}`,
        )
        .bind(...binds, limit, offset)
        .all<{
          id: string;
          project_id: string;
          project_name: string;
          worker_id: string;
          worker_name: string;
          trade_type: string;
          work_date: string;
          attendance_status: string;
          shift_units_milli: number;
          daily_rate_snapshot_paise: number;
          wage_accrued_paise: number;
          notes: string | null;
          source: string;
          created_at: string;
        }>();

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          attendance: (rows.results ?? []).map((r) => ({
            id: r.id,
            projectId: r.project_id,
            projectName: r.project_name,
            workerId: r.worker_id,
            workerName: r.worker_name,
            tradeType: r.trade_type,
            workDate: r.work_date,
            attendanceStatus: r.attendance_status,
            shiftUnitsMilli: r.shift_units_milli,
            dailyRateSnapshotPaise: r.daily_rate_snapshot_paise,
            wageAccruedPaise: r.wage_accrued_paise,
            notes: r.notes,
            source: r.source,
            createdAt: r.created_at,
          })),
          pagination: { limit, offset },
        },
      });
    },
  );

  routes.post(
    '/projects/:projectId/attendance',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager', 'supervisor_engineer']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);
      const body = await parseValidatedJson(c, attendanceCreateSchema);

      const endpoint = `/api/v1/projects/${projectId}/attendance`;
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

      const worker = await verifyWorkerInTenant(db, active.tenantId, body.workerId);
      if (worker.status !== 'active') {
        throw new ApiHttpError(
          409,
          'WORKER_ARCHIVED',
          'Cannot mark attendance for an archived worker.',
        );
      }

      // Check duplicate attendance on same site & workDate cleanly
      const existingAtt = await db
        .prepare(
          `SELECT id FROM attendance_logs
           WHERE tenant_id = ?1 AND project_id = ?2 AND worker_id = ?3 AND work_date = ?4`,
        )
        .bind(active.tenantId, projectId, body.workerId, body.workDate)
        .first<{ id: string }>();

      if (existingAtt) {
        throw new ApiHttpError(
          409,
          'DUPLICATE_ATTENDANCE',
          'Attendance is already recorded for this worker on this site and date. Use attendance correction if adjusting.',
        );
      }

      const shiftUnitsMilli = resolveShiftUnitsMilli(body.attendanceStatus, body.shiftUnitsMilli);
      const wageAccruedPaise = calculateWageAccrualPaise(worker.daily_rate_paise, shiftUnitsMilli);
      const attendanceId = `att_${crypto.randomUUID()}`;
      const ledgerId = `wag_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();

      const responsePayload = {
        ok: true as const,
        request_id: c.get('requestId'),
        data: {
          attendance: {
            id: attendanceId,
            projectId,
            workerId: body.workerId,
            workDate: body.workDate,
            attendanceStatus: body.attendanceStatus,
            shiftUnitsMilli,
            dailyRateSnapshotPaise: worker.daily_rate_paise,
            wageAccruedPaise,
          },
        },
      };

      const batch: D1PreparedStatement[] = [
        db
          .prepare(
            `INSERT INTO attendance_logs
             (id, tenant_id, project_id, worker_id, worker_user_id, work_date, attendance_status,
              shift_units_milli, daily_rate_snapshot_paise, wage_accrued_paise, notes, source, recorded_by, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 'manual', ?12, ?13, ?13)`,
          )
          .bind(
            attendanceId,
            active.tenantId,
            projectId,
            body.workerId,
            worker.linked_user_id,
            body.workDate,
            body.attendanceStatus,
            shiftUnitsMilli,
            worker.daily_rate_paise,
            wageAccruedPaise,
            body.notes ?? null,
            user.id,
            nowIso,
          ),
        db
          .prepare(
            `INSERT INTO wage_ledgers
             (id, tenant_id, project_id, worker_id, worker_user_id, entry_type, amount_paise,
              reference_attendance_id, entry_date, notes, recorded_by, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, 'accrual', ?6, ?7, ?8, ?9, ?10, ?11)`,
          )
          .bind(
            ledgerId,
            active.tenantId,
            projectId,
            body.workerId,
            worker.linked_user_id,
            wageAccruedPaise,
            attendanceId,
            body.workDate,
            `Attendance ${body.attendanceStatus} (${shiftUnitsMilli / 1000} shift)`,
            user.id,
            nowIso,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'ATTENDANCE_RECORDED',
          entityType: 'attendance_log',
          entityId: attendanceId,
          correlationId: c.get('requestId'),
          details: {
            projectId,
            workerId: body.workerId,
            workDate: body.workDate,
            wageAccruedPaise,
          },
          createdAt: nowIso,
        }),
      ];

      if (idem.key && idem.requestSha256) {
        batch.unshift(
          buildIdempotencyInsert({
            db,
            tenantId: active.tenantId,
            userId: user.id,
            key: idem.key,
            endpoint,
            requestSha256: idem.requestSha256,
            responseStatus: 201,
            responseBody: responsePayload,
            nowIso,
          }),
        );
      }

      await executeAtomicBatch(db, batch);
      return c.json(responsePayload, 201);
    },
  );

  // Audited attendance correction preserving historical daily_rate_snapshot_paise & append-only wage delta
  routes.post(
    '/attendance/:attendanceId/correct',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const attendanceId = c.req.param('attendanceId');
      const body = await parseValidatedJson(c, attendanceCorrectSchema);

      const existing = await db
        .prepare(`SELECT * FROM attendance_logs WHERE id = ?1 AND tenant_id = ?2`)
        .bind(attendanceId, active.tenantId)
        .first<{
          id: string;
          project_id: string;
          worker_id: string;
          worker_user_id: string | null;
          work_date: string;
          attendance_status: string;
          shift_units_milli: number;
          daily_rate_snapshot_paise: number;
          wage_accrued_paise: number;
        }>();

      if (!existing) {
        throw new ApiHttpError(404, 'ATTENDANCE_NOT_FOUND', 'Attendance record not found.');
      }

      const newShift = resolveShiftUnitsMilli(body.attendanceStatus, body.shiftUnitsMilli);
      const newWage = calculateWageAccrualPaise(existing.daily_rate_snapshot_paise, newShift);
      const deltaPaise = newWage - existing.wage_accrued_paise;
      const nowIso = new Date().toISOString();

      const batch: D1PreparedStatement[] = [
        db
          .prepare(
            `INSERT INTO attendance_corrections
             (id, tenant_id, attendance_id, previous_status, new_status, previous_shift_units_milli,
              new_shift_units_milli, previous_wage_paise, new_wage_paise, reason, corrected_by, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)`,
          )
          .bind(
            `atc_${crypto.randomUUID()}`,
            active.tenantId,
            attendanceId,
            existing.attendance_status,
            body.attendanceStatus,
            existing.shift_units_milli,
            newShift,
            existing.wage_accrued_paise,
            newWage,
            body.reason,
            user.id,
            nowIso,
          ),
        db
          .prepare(
            `UPDATE attendance_logs
             SET attendance_status = ?1, shift_units_milli = ?2, wage_accrued_paise = ?3, updated_at = ?4
             WHERE id = ?5 AND tenant_id = ?6`,
          )
          .bind(body.attendanceStatus, newShift, newWage, nowIso, attendanceId, active.tenantId),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'ATTENDANCE_CORRECTED',
          entityType: 'attendance_log',
          entityId: attendanceId,
          correlationId: c.get('requestId'),
          details: { previousWage: existing.wage_accrued_paise, newWage, reason: body.reason },
          createdAt: nowIso,
        }),
      ];

      if (deltaPaise !== 0) {
        batch.push(
          db
            .prepare(
              `INSERT INTO wage_ledgers
               (id, tenant_id, project_id, worker_id, worker_user_id, entry_type, amount_paise,
                reference_attendance_id, entry_date, notes, recorded_by, created_at)
               VALUES (?1, ?2, ?3, ?4, ?5, 'adjustment', ?6, ?7, ?8, ?9, ?10, ?11)`,
            )
            .bind(
              `wag_${crypto.randomUUID()}`,
              active.tenantId,
              existing.project_id,
              existing.worker_id,
              existing.worker_user_id,
              deltaPaise,
              attendanceId,
              existing.work_date,
              `Attendance correction (${body.reason})`,
              user.id,
              nowIso,
            ),
        );
      }

      await executeAtomicBatch(db, batch);
      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { attendanceId, newStatus: body.attendanceStatus, newWagePaise: newWage, deltaPaise },
      });
    },
  );

  routes.get(
    '/wages/summary',
    requireAuth,
    requireTenantRole(['contractor_owner', 'contractor_manager', 'accountant']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const active = c.get('activeMembership')!;
      const workerIdFilter = c.req.query('workerId')?.trim() || null;

      const [workersRes, aggLedgerRes, recentLedgerRes] = await Promise.all([
        db
          .prepare(
            `SELECT w.id, w.display_name, w.trade_type, w.daily_rate_paise, w.assigned_project_id, p.name AS project_name
             FROM workers w
             LEFT JOIN projects p ON p.id = w.assigned_project_id AND p.tenant_id = w.tenant_id
             WHERE w.tenant_id = ?1 ${workerIdFilter ? 'AND w.id = ?2' : ''}
             ORDER BY w.display_name ASC`,
          )
          .bind(...(workerIdFilter ? [active.tenantId, workerIdFilter] : [active.tenantId]))
          .all<{
            id: string;
            display_name: string;
            trade_type: string;
            daily_rate_paise: number;
            assigned_project_id: string | null;
            project_name: string | null;
          }>(),
        db
          .prepare(
            `SELECT worker_id, entry_type, COALESCE(SUM(amount_paise), 0) AS total_paise
             FROM wage_ledgers
             WHERE tenant_id = ?1 ${workerIdFilter ? 'AND worker_id = ?2' : ''}
             GROUP BY worker_id, entry_type`,
          )
          .bind(...(workerIdFilter ? [active.tenantId, workerIdFilter] : [active.tenantId]))
          .all<{
            worker_id: string;
            entry_type: WageLedgerEntryInput['entryType'];
            total_paise: number;
          }>(),
        db
          .prepare(
            `SELECT wl.*, w.display_name AS worker_name, p.name AS project_name
             FROM wage_ledgers wl
             JOIN workers w ON w.id = wl.worker_id AND w.tenant_id = wl.tenant_id
             LEFT JOIN projects p ON p.id = wl.project_id AND p.tenant_id = wl.tenant_id
             WHERE wl.tenant_id = ?1 ${workerIdFilter ? 'AND wl.worker_id = ?2' : ''}
             ORDER BY wl.entry_date DESC, wl.created_at DESC
             LIMIT 100`,
          )
          .bind(...(workerIdFilter ? [active.tenantId, workerIdFilter] : [active.tenantId]))
          .all<{
            id: string;
            worker_id: string;
            worker_name: string;
            project_id: string | null;
            project_name: string | null;
            entry_type: WageLedgerEntryInput['entryType'];
            amount_paise: number;
            payment_method: string | null;
            reference_no: string | null;
            entry_date: string;
            notes: string | null;
            created_at: string;
          }>(),
      ]);

      const entriesByWorker = new Map<string, WageLedgerEntryInput[]>();
      const allEntries: WageLedgerEntryInput[] = [];
      for (const row of aggLedgerRes.results ?? []) {
        const entry: WageLedgerEntryInput = {
          workerId: row.worker_id,
          entryType: row.entry_type,
          amountPaise: row.total_paise,
        };
        allEntries.push(entry);
        const list = entriesByWorker.get(row.worker_id) ?? [];
        list.push(entry);
        entriesByWorker.set(row.worker_id, list);
      }

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          totals: summarizeWorkerWages(allEntries),
          workerSummaries: (workersRes.results ?? []).map((w) => ({
            workerId: w.id,
            displayName: w.display_name,
            tradeType: w.trade_type,
            dailyRatePaise: w.daily_rate_paise,
            assignedProjectId: w.assigned_project_id,
            projectName: w.project_name,
            ...summarizeWorkerWages(entriesByWorker.get(w.id) ?? []),
          })),
          recentEntries: (recentLedgerRes.results ?? []).map((e) => ({
            id: e.id,
            workerId: e.worker_id,
            workerName: e.worker_name,
            projectId: e.project_id,
            projectName: e.project_name,
            entryType: e.entry_type,
            amountPaise: e.amount_paise,
            paymentMethod: e.payment_method,
            referenceNo: e.reference_no,
            entryDate: e.entry_date,
            notes: e.notes,
            createdAt: e.created_at,
          })),
        },
      });
    },
  );

  routes.post(
    '/wages/entries',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager', 'accountant']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const body = await parseValidatedJson(c, wageLedgerEntryCreateSchema);

      if ((body.entryType === 'advance' || body.entryType === 'payout') && body.amountPaise <= 0) {
        throw new ApiHttpError(
          422,
          'POSITIVE_AMOUNT_REQUIRED',
          'Wage advances and payouts must use a positive rupee amount.',
        );
      }
      if (body.entryType === 'adjustment' && body.amountPaise === 0) {
        throw new ApiHttpError(
          422,
          'NONZERO_ADJUSTMENT_REQUIRED',
          'Adjustment amount cannot be zero.',
        );
      }

      const worker = await verifyWorkerInTenant(db, active.tenantId, body.workerId);
      const resolvedProjectId = body.projectId ?? worker.assigned_project_id ?? null;
      if (resolvedProjectId) {
        await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, resolvedProjectId);
      }

      const endpoint = '/api/v1/wages/entries';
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

      const entryId = `wag_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      const ledgerStmt = resolvedProjectId
        ? db
            .prepare(
              `SELECT entry_type, amount_paise FROM wage_ledgers
               WHERE tenant_id = ?1 AND worker_id = ?2 AND project_id = ?3`,
            )
            .bind(active.tenantId, body.workerId, resolvedProjectId)
        : db
            .prepare(
              `SELECT entry_type, amount_paise FROM wage_ledgers
               WHERE tenant_id = ?1 AND worker_id = ?2`,
            )
            .bind(active.tenantId, body.workerId);
      const [workerVerBatch, ledgerBatch] = await db.batch([
        db
          .prepare(`SELECT settlement_version FROM workers WHERE id = ?1 AND tenant_id = ?2`)
          .bind(body.workerId, active.tenantId),
        ledgerStmt,
      ]);
      const workerSettlementRow = (workerVerBatch?.results?.[0] ?? null) as {
        settlement_version: number;
      } | null;
      const currentSettlementVer = Number(workerSettlementRow?.settlement_version ?? 1);
      const nextSettlementVer = currentSettlementVer + 1;

      if (body.entryType === 'payout') {
        const ledgerRows = (ledgerBatch?.results ?? []) as Array<{
          entry_type: string;
          amount_paise: number;
        }>;
        const summary = summarizeWorkerWages(
          ledgerRows.map((row) => ({
            entryType: row.entry_type as WageLedgerEntryInput['entryType'],
            amountPaise: row.amount_paise,
          })),
        );
        if (body.amountPaise > summary.outstandingWagesPaise) {
          throw new ApiHttpError(
            409,
            'PAYOUT_EXCEEDS_OUTSTANDING_WAGES',
            'Wage payout exceeds current outstanding wages. Refresh balances or record an advance instead.',
            {
              messageKn: 'ಕೂಲಿ ಪಾವತಿಯು ಪ್ರಸ್ತುತ ಬಾಕಿ ಕೂಲಿಗಿಂತ ಹೆಚ್ಚಾಗಿದೆ. ಬಾಕಿ ಪರಿಶೀಲಿಸಿ ಅಥವಾ ಮುಂಗಡವಾಗಿ ದಾಖಲಿಸಿ.',
              details: {
                outstandingWagesPaise: summary.outstandingWagesPaise,
                requestedPayoutPaise: body.amountPaise,
              },
            },
          );
        }
      }
      const responsePayload = {
        ok: true as const,
        request_id: c.get('requestId'),
        data: {
          entry: {
            id: entryId,
            workerId: body.workerId,
            projectId: resolvedProjectId,
            entryType: body.entryType,
            amountPaise: body.amountPaise,
            paymentMethod: body.paymentMethod ?? 'cash',
            referenceNo: body.referenceNo ?? null,
            entryDate: body.entryDate,
            notes: body.notes ?? null,
          },
        },
      };

      const batch: D1PreparedStatement[] = [
        db
          .prepare(
            `INSERT INTO worker_settlement_version_locks
             (tenant_id, worker_id, settlement_version, settlement_id, locked_at)
             VALUES (?1, ?2, ?3, ?4, ?5)`,
          )
          .bind(active.tenantId, body.workerId, nextSettlementVer, entryId, nowIso),
        db
          .prepare(
            `UPDATE workers SET settlement_version = ?1, updated_at = ?2
             WHERE id = ?3 AND tenant_id = ?4 AND settlement_version = ?5`,
          )
          .bind(nextSettlementVer, nowIso, body.workerId, active.tenantId, currentSettlementVer),
        db
          .prepare(
            `INSERT INTO wage_ledgers
             (id, tenant_id, project_id, worker_id, worker_user_id, entry_type, amount_paise,
              payment_method, reference_no, entry_date, notes, recorded_by, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)`,
          )
          .bind(
            entryId,
            active.tenantId,
            resolvedProjectId,
            body.workerId,
            worker.linked_user_id,
            body.entryType,
            body.amountPaise,
            body.paymentMethod ?? 'cash',
            body.referenceNo ?? null,
            body.entryDate,
            body.notes ?? null,
            user.id,
            nowIso,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action:
            body.entryType === 'advance'
              ? 'WAGE_ADVANCE_RECORDED'
              : body.entryType === 'payout'
                ? 'WAGE_PAYOUT_RECORDED'
                : 'WAGE_ADJUSTMENT_RECORDED',
          entityType: 'wage_ledger',
          entityId: entryId,
          correlationId: c.get('requestId'),
          details: {
            workerId: body.workerId,
            entryType: body.entryType,
            amountPaise: body.amountPaise,
          },
          createdAt: nowIso,
        }),
      ];

      if (idem.key && idem.requestSha256) {
        batch.unshift(
          buildIdempotencyInsert({
            db,
            tenantId: active.tenantId,
            userId: user.id,
            key: idem.key,
            endpoint,
            requestSha256: idem.requestSha256,
            responseStatus: 201,
            responseBody: responsePayload,
            nowIso,
          }),
        );
      }

      await executeAtomicBatch(db, batch);
      return c.json(responsePayload, 201);
    },
  );

  return routes;
}
