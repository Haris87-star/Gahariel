import { Hono } from 'hono';
import {
  customerCreateSchema,
  customerUpdateSchema,
  milestoneCreateSchema,
  milestoneUpdateSchema,
  projectUpdateSchema,
} from '@gahariel/schemas';
import {
  ACTIVE_QUOTA_CONSUMING_PROJECT_STATUSES,
  calculateProjectProgress,
} from '@gahariel/domain';
import { ApiHttpError, buildAuditInsert, executeAtomicBatch, requireDb } from '../lib/d1.js';
import {
  assertTenantWriteEntitled,
  prepareProjectQuotaReservationStatements,
} from '../lib/entitlement-service.js';
import {
  computeFinancialSummaryForScope,
  getProjectMilestoneProgress,
  isTenantWideRole,
  parsePagination,
  verifyCustomerInTenant,
  verifyProjectAccess,
} from '../lib/phase3-helpers.js';
import { parseValidatedJson } from '../lib/validation.js';
import {
  requireAuth,
  requireCsrf,
  requireTenantRole,
  requireEntitledTenantRole,
} from '../middleware/auth.js';
import type { AppEnv } from '../types.js';

export function createPhase3CustomersProjectsRoutes(): Hono<AppEnv> {
  const routes = new Hono<AppEnv>();

  // --- 1. Contractor Operations Dashboard (Strictly Real Persisted Records) ---
  routes.get(
    '/contractor/dashboard',
    requireAuth,
    requireTenantRole(['contractor_owner', 'contractor_manager', 'accountant']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const active = c.get('activeMembership')!;
      const todayIst = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(
        new Date(),
      );

      const [
        summary,
        sitesRes,
        recentExpRes,
        recentPayRes,
        todayAttRes,
        recentQuotesRes,
        activeContractsRes,
        workersRes,
        customersCountRow,
      ] = await Promise.all([
        computeFinancialSummaryForScope(db, active.tenantId),
        db
          .prepare(
            `SELECT p.id, p.code, p.name, p.name_kn, p.city, p.status, p.construction_category,
                    p.estimated_cost_paise, p.agreed_contract_paise, p.customer_id, p.cover_photo_url,
                    c.display_name AS customer_name
             FROM projects p
             LEFT JOIN customers c ON c.id = p.customer_id AND c.tenant_id = p.tenant_id
             WHERE p.tenant_id = ?1 AND p.archived_at IS NULL
             ORDER BY p.updated_at DESC LIMIT 25`,
          )
          .bind(active.tenantId)
          .all<{
            id: string;
            code: string;
            name: string;
            name_kn: string | null;
            city: string;
            status: string;
            construction_category: string;
            estimated_cost_paise: number;
            agreed_contract_paise: number | null;
            customer_id: string | null;
            cover_photo_url: string | null;
            customer_name: string | null;
          }>(),
        db
          .prepare(
            `SELECT e.id, e.project_id, e.expense_scope, e.category, e.description, e.vendor_name,
                    e.total_paise, e.expense_date, e.payment_state, e.approval_status,
                    p.name AS project_name
             FROM expenses e
             LEFT JOIN projects p ON p.id = e.project_id AND p.tenant_id = e.tenant_id
             WHERE e.tenant_id = ?1
             ORDER BY e.expense_date DESC, e.created_at DESC LIMIT 8`,
          )
          .bind(active.tenantId)
          .all<{
            id: string;
            project_id: string | null;
            expense_scope: string;
            category: string;
            description: string;
            vendor_name: string | null;
            total_paise: number;
            expense_date: string;
            payment_state: string;
            approval_status: string;
            project_name: string | null;
          }>(),
        db
          .prepare(
            `SELECT pt.id, pt.project_id, pt.direction, pt.payment_kind, pt.method, pt.status,
                    pt.amount_paise, pt.received_at, p.name AS project_name
             FROM payment_transactions pt
             JOIN projects p ON p.id = pt.project_id AND p.tenant_id = pt.tenant_id
             WHERE pt.tenant_id = ?1
             ORDER BY pt.received_at DESC, pt.created_at DESC LIMIT 8`,
          )
          .bind(active.tenantId)
          .all<{
            id: string;
            project_id: string;
            direction: string;
            payment_kind: string;
            method: string;
            status: string;
            amount_paise: number;
            received_at: string;
            project_name: string;
          }>(),
        db
          .prepare(
            `SELECT al.attendance_status, COUNT(*) AS cnt, COALESCE(SUM(al.wage_accrued_paise), 0) AS accrued_paise
             FROM attendance_logs al
             WHERE al.tenant_id = ?1 AND al.work_date = ?2
             GROUP BY al.attendance_status`,
          )
          .bind(active.tenantId, todayIst)
          .all<{ attendance_status: string; cnt: number; accrued_paise: number }>(),
        db
          .prepare(
            `SELECT q.id, q.project_id, q.quote_number, q.revision_number, q.status,
                    q.total_paise, q.valid_until, p.name AS project_name
             FROM quotations q
             JOIN projects p ON p.id = q.project_id AND p.tenant_id = q.tenant_id
             WHERE q.tenant_id = ?1
             ORDER BY q.updated_at DESC LIMIT 6`,
          )
          .bind(active.tenantId)
          .all<{
            id: string;
            project_id: string;
            quote_number: string;
            revision_number: number;
            status: string;
            total_paise: number;
            valid_until: string | null;
            project_name: string;
          }>(),
        db
          .prepare(
            `SELECT ct.id, ct.project_id, ct.contract_number, ct.title, ct.contract_stage,
                    ct.agreed_amount_paise, ct.acceptance_provenance, p.name AS project_name
             FROM contracts ct
             JOIN projects p ON p.id = ct.project_id AND p.tenant_id = ct.tenant_id
             WHERE ct.tenant_id = ?1
             ORDER BY ct.updated_at DESC LIMIT 6`,
          )
          .bind(active.tenantId)
          .all<{
            id: string;
            project_id: string;
            contract_number: string;
            title: string | null;
            contract_stage: string;
            agreed_amount_paise: number;
            acceptance_provenance: string;
            project_name: string;
          }>(),
        db
          .prepare(`SELECT COUNT(*) AS cnt FROM workers WHERE tenant_id = ?1 AND status = 'active'`)
          .bind(active.tenantId)
          .first<{ cnt: number }>(),
        db
          .prepare(
            `SELECT COUNT(*) AS cnt FROM customers WHERE tenant_id = ?1 AND status = 'active'`,
          )
          .bind(active.tenantId)
          .first<{ cnt: number }>(),
      ]);

      // Compute outstanding balances per active site accurately
      const sitesWithBalances = await Promise.all(
        (sitesRes.results ?? []).map(async (site) => {
          const [siteFinance, progress] = await Promise.all([
            computeFinancialSummaryForScope(db, active.tenantId, site.id),
            getProjectMilestoneProgress(db, active.tenantId, site.id),
          ]);
          return {
            id: site.id,
            code: site.code,
            name: site.name,
            nameKn: site.name_kn,
            city: site.city,
            status: site.status,
            constructionCategory: site.construction_category,
            customerId: site.customer_id,
            customerName: site.customer_name,
            estimatedCostPaise: site.estimated_cost_paise,
            agreedContractPaise: site.agreed_contract_paise,
            paymentsReceivedPaise: siteFinance.paymentsReceivedPaise,
            outstandingCustomerBalancePaise: siteFinance.outstandingCustomerBalancePaise,
            expensesIncurredPaise: siteFinance.expensesIncurredPaise,
            progressPercent: progress.progressPercent,
            hasMilestones: progress.hasMilestones,
            coverPhotoUrl: site.cover_photo_url ?? null,
          };
        }),
      );

      let todayPresent = 0;
      let todayHalfDay = 0;
      let todayAbsent = 0;
      let todayAccruedWagesPaise = 0;
      for (const row of todayAttRes.results ?? []) {
        todayAccruedWagesPaise += row.accrued_paise;
        if (row.attendance_status === 'present') todayPresent += row.cnt;
        else if (row.attendance_status === 'half_day') todayHalfDay += row.cnt;
        else if (row.attendance_status === 'absent') todayAbsent += row.cnt;
      }

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          todayDate: todayIst,
          summary,
          counts: {
            activeSites: sitesWithBalances.filter((s) => s.status === 'active').length,
            totalSites: sitesWithBalances.length,
            activeCustomers: customersCountRow?.cnt ?? 0,
            activeWorkers: workersRes?.cnt ?? 0,
          },
          todayAttendance: {
            present: todayPresent,
            halfDay: todayHalfDay,
            absent: todayAbsent,
            accruedWagesPaise: todayAccruedWagesPaise,
          },
          sites: sitesWithBalances,
          recentExpenses: (recentExpRes.results ?? []).map((e) => ({
            id: e.id,
            projectId: e.project_id,
            projectName: e.project_name,
            expenseScope: e.expense_scope,
            category: e.category,
            description: e.description,
            vendorName: e.vendor_name,
            totalPaise: e.total_paise,
            expenseDate: e.expense_date,
            paymentState: e.payment_state,
            approvalStatus: e.approval_status,
          })),
          recentPayments: (recentPayRes.results ?? []).map((p) => ({
            id: p.id,
            projectId: p.project_id,
            projectName: p.project_name,
            direction: p.direction,
            paymentKind: p.payment_kind,
            method: p.method,
            status: p.status,
            amountPaise: p.amount_paise,
            receivedAt: p.received_at,
          })),
          recentQuotations: (recentQuotesRes.results ?? []).map((q) => ({
            id: q.id,
            projectId: q.project_id,
            projectName: q.project_name,
            quoteNumber: q.quote_number,
            revisionNumber: q.revision_number,
            status: q.status,
            totalPaise: q.total_paise,
            validUntil: q.valid_until,
          })),
          activeContracts: (activeContractsRes.results ?? []).map((ct) => ({
            id: ct.id,
            projectId: ct.project_id,
            projectName: ct.project_name,
            contractNumber: ct.contract_number,
            title: ct.title,
            contractStage: ct.contract_stage,
            agreedAmountPaise: ct.agreed_amount_paise,
            acceptanceProvenance: ct.acceptance_provenance,
          })),
        },
      });
    },
  );

  // --- 2. Customer Directory CRUD, Search & Detail ---
  routes.get(
    '/customers',
    requireAuth,
    requireTenantRole(['contractor_owner', 'contractor_manager', 'accountant']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const active = c.get('activeMembership')!;
      const { limit, offset } = parsePagination(c);
      const q = (c.req.query('q') ?? '').trim().toLowerCase();
      const statusFilter = c.req.query('status') ?? 'active';

      const conditions = ['c.tenant_id = ?1'];
      const binds: unknown[] = [active.tenantId];

      if (statusFilter === 'active' || statusFilter === 'archived') {
        binds.push(statusFilter);
        conditions.push(`c.status = ?${binds.length}`);
      }
      if (q) {
        const pattern = `%${q}%`;
        binds.push(pattern);
        const idx = binds.length;
        conditions.push(
          `(LOWER(c.display_name) LIKE ?${idx} OR LOWER(COALESCE(c.phone, '')) LIKE ?${idx} OR LOWER(COALESCE(c.email, '')) LIKE ?${idx} OR LOWER(c.city) LIKE ?${idx})`,
        );
      }

      const whereSql = conditions.join(' AND ');
      const listSql = `SELECT c.id, c.display_name, c.phone, c.email, c.address, c.city,
                              c.preferred_language, c.requirements_notes, c.linked_user_id,
                              c.status, c.version, c.created_at, c.updated_at,
                              (SELECT COUNT(*) FROM projects p WHERE p.tenant_id = c.tenant_id AND p.customer_id = c.id) AS project_count
                       FROM customers c
                       WHERE ${whereSql}
                       ORDER BY c.updated_at DESC
                       LIMIT ?${binds.length + 1} OFFSET ?${binds.length + 2}`;

      const rows = await db
        .prepare(listSql)
        .bind(...binds, limit, offset)
        .all<{
          id: string;
          display_name: string;
          phone: string | null;
          email: string | null;
          address: string | null;
          city: string;
          preferred_language: string;
          requirements_notes: string | null;
          linked_user_id: string | null;
          status: string;
          version: number;
          created_at: string;
          updated_at: string;
          project_count: number;
        }>();

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          customers: (rows.results ?? []).map((r) => ({
            id: r.id,
            displayName: r.display_name,
            phone: r.phone,
            email: r.email,
            address: r.address,
            city: r.city,
            preferredLanguage: r.preferred_language,
            requirementsNotes: r.requirements_notes,
            linkedUserId: r.linked_user_id,
            status: r.status,
            version: r.version,
            projectCount: r.project_count,
            createdAt: r.created_at,
            updatedAt: r.updated_at,
          })),
          pagination: { limit, offset },
        },
      });
    },
  );

  routes.post(
    '/customers',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const body = await parseValidatedJson(c, customerCreateSchema);
      const customerId = `cust_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();

      await executeAtomicBatch(db, [
        db
          .prepare(
            `INSERT INTO customers
             (id, tenant_id, display_name, phone, email, address, city, preferred_language, requirements_notes, status, version, created_by, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'active', 1, ?10, ?11, ?11)`,
          )
          .bind(
            customerId,
            active.tenantId,
            body.displayName,
            body.phone ?? null,
            body.email ? body.email.toLowerCase() : null,
            body.address ?? null,
            body.city,
            body.preferredLanguage,
            body.requirementsNotes ?? null,
            user.id,
            nowIso,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'CUSTOMER_CREATED',
          entityType: 'customer',
          entityId: customerId,
          correlationId: c.get('requestId'),
          details: { city: body.city, preferredLanguage: body.preferredLanguage },
          createdAt: nowIso,
        }),
      ]);

      return c.json(
        {
          ok: true,
          request_id: c.get('requestId'),
          data: {
            customer: {
              id: customerId,
              displayName: body.displayName,
              phone: body.phone ?? null,
              email: body.email ? body.email.toLowerCase() : null,
              address: body.address ?? null,
              city: body.city,
              preferredLanguage: body.preferredLanguage,
              requirementsNotes: body.requirementsNotes ?? null,
              status: 'active',
              version: 1,
            },
          },
        },
        201,
      );
    },
  );

  routes.get(
    '/customers/:customerId',
    requireAuth,
    requireTenantRole(['contractor_owner', 'contractor_manager', 'accountant']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const active = c.get('activeMembership')!;
      const customerId = c.req.param('customerId');

      const customer = await db
        .prepare(
          `SELECT id, display_name, phone, email, address, city, preferred_language,
                  requirements_notes, linked_user_id, status, version, created_at, updated_at
           FROM customers WHERE id = ?1 AND tenant_id = ?2`,
        )
        .bind(customerId, active.tenantId)
        .first<{
          id: string;
          display_name: string;
          phone: string | null;
          email: string | null;
          address: string | null;
          city: string;
          preferred_language: string;
          requirements_notes: string | null;
          linked_user_id: string | null;
          status: string;
          version: number;
          created_at: string;
          updated_at: string;
        }>();

      if (!customer) {
        throw new ApiHttpError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found.');
      }

      const [projRes, quoteRes, contractRes, payRes] = await Promise.all([
        db
          .prepare(
            `SELECT id, code, name, city, status, agreed_contract_paise, estimated_cost_paise
             FROM projects WHERE tenant_id = ?1 AND customer_id = ?2 ORDER BY created_at DESC LIMIT 50`,
          )
          .bind(active.tenantId, customerId)
          .all<{
            id: string;
            code: string;
            name: string;
            city: string;
            status: string;
            agreed_contract_paise: number | null;
            estimated_cost_paise: number;
          }>(),
        db
          .prepare(
            `SELECT q.id, q.project_id, q.quote_number, q.revision_number, q.status, q.total_paise, q.valid_until
             FROM quotations q
             JOIN projects p ON p.id = q.project_id AND p.tenant_id = q.tenant_id
             WHERE q.tenant_id = ?1 AND (q.customer_id = ?2 OR p.customer_id = ?2)
             ORDER BY q.created_at DESC LIMIT 50`,
          )
          .bind(active.tenantId, customerId)
          .all<{
            id: string;
            project_id: string;
            quote_number: string;
            revision_number: number;
            status: string;
            total_paise: number;
            valid_until: string | null;
          }>(),
        db
          .prepare(
            `SELECT ct.id, ct.project_id, ct.contract_number, ct.title, ct.contract_stage, ct.agreed_amount_paise, ct.acceptance_provenance
             FROM contracts ct
             JOIN projects p ON p.id = ct.project_id AND p.tenant_id = ct.tenant_id
             WHERE ct.tenant_id = ?1 AND (ct.customer_id = ?2 OR p.customer_id = ?2)
             ORDER BY ct.created_at DESC LIMIT 50`,
          )
          .bind(active.tenantId, customerId)
          .all<{
            id: string;
            project_id: string;
            contract_number: string;
            title: string | null;
            contract_stage: string;
            agreed_amount_paise: number;
            acceptance_provenance: string;
          }>(),
        db
          .prepare(
            `SELECT pt.id, pt.project_id, pt.direction, pt.payment_kind, pt.method, pt.status, pt.amount_paise, pt.received_at
             FROM payment_transactions pt
             JOIN projects p ON p.id = pt.project_id AND p.tenant_id = pt.tenant_id
             WHERE pt.tenant_id = ?1 AND (pt.customer_id = ?2 OR p.customer_id = ?2)
             ORDER BY pt.received_at DESC LIMIT 50`,
          )
          .bind(active.tenantId, customerId)
          .all<{
            id: string;
            project_id: string;
            direction: string;
            payment_kind: string;
            method: string;
            status: string;
            amount_paise: number;
            received_at: string;
          }>(),
      ]);

      let confirmedReceivedPaise = 0;
      let pendingPaymentsPaise = 0;
      for (const pay of payRes.results ?? []) {
        if (pay.status === 'confirmed' && pay.direction === 'customer_payment') {
          confirmedReceivedPaise += pay.amount_paise;
        } else if (pay.status === 'confirmed' && pay.direction === 'customer_refund') {
          confirmedReceivedPaise -= pay.amount_paise;
        } else if (pay.status === 'pending' && pay.direction === 'customer_payment') {
          pendingPaymentsPaise += pay.amount_paise;
        }
      }

      const agreedTotalPaise = (contractRes.results ?? [])
        .filter((ct) => ct.contract_stage !== 'draft' && ct.contract_stage !== 'superseded')
        .reduce((acc, ct) => acc + ct.agreed_amount_paise, 0);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          customer: {
            id: customer.id,
            displayName: customer.display_name,
            phone: customer.phone,
            email: customer.email,
            address: customer.address,
            city: customer.city,
            preferredLanguage: customer.preferred_language,
            requirementsNotes: customer.requirements_notes,
            linkedUserId: customer.linked_user_id,
            status: customer.status,
            version: customer.version,
            createdAt: customer.created_at,
            updatedAt: customer.updated_at,
          },
          projects: (projRes.results ?? []).map((p) => ({
            id: p.id,
            code: p.code,
            name: p.name,
            city: p.city,
            status: p.status,
            agreedContractPaise: p.agreed_contract_paise,
            estimatedCostPaise: p.estimated_cost_paise,
          })),
          quotations: (quoteRes.results ?? []).map((q) => ({
            id: q.id,
            projectId: q.project_id,
            quoteNumber: q.quote_number,
            revisionNumber: q.revision_number,
            status: q.status,
            totalPaise: q.total_paise,
            validUntil: q.valid_until,
          })),
          contracts: (contractRes.results ?? []).map((ct) => ({
            id: ct.id,
            projectId: ct.project_id,
            contractNumber: ct.contract_number,
            title: ct.title,
            contractStage: ct.contract_stage,
            agreedAmountPaise: ct.agreed_amount_paise,
            acceptanceProvenance: ct.acceptance_provenance,
          })),
          payments: (payRes.results ?? []).map((pay) => ({
            id: pay.id,
            projectId: pay.project_id,
            direction: pay.direction,
            paymentKind: pay.payment_kind,
            method: pay.method,
            status: pay.status,
            amountPaise: pay.amount_paise,
            receivedAt: pay.received_at,
          })),
          paymentSummary: {
            agreedTotalPaise,
            confirmedReceivedPaise,
            pendingPaymentsPaise,
            outstandingBalancePaise: Math.max(0, agreedTotalPaise - confirmedReceivedPaise),
          },
        },
      });
    },
  );

  routes.patch(
    '/customers/:customerId',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const customerId = c.req.param('customerId');
      const body = await parseValidatedJson(c, customerUpdateSchema);

      const existing = await db
        .prepare(
          `SELECT id, display_name, phone, email, address, city, preferred_language, requirements_notes, status, version
           FROM customers WHERE id = ?1 AND tenant_id = ?2`,
        )
        .bind(customerId, active.tenantId)
        .first<{
          id: string;
          display_name: string;
          phone: string | null;
          email: string | null;
          address: string | null;
          city: string;
          preferred_language: string;
          requirements_notes: string | null;
          status: string;
          version: number;
        }>();

      if (!existing) {
        throw new ApiHttpError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found.');
      }

      const nextVersion = body.expectedVersion + 1;
      const nowIso = new Date().toISOString();

      await executeAtomicBatch(db, [
        db
          .prepare(
            `INSERT INTO directory_version_locks (entity_type, entity_id, version_number, locked_at)
             VALUES ('customer', ?1, ?2, ?3)`,
          )
          .bind(customerId, nextVersion, nowIso),
        db
          .prepare(
            `UPDATE customers
             SET display_name = ?1, phone = ?2, email = ?3, address = ?4, city = ?5,
                 preferred_language = ?6, requirements_notes = ?7, status = ?8,
                 version = ?9, updated_at = ?10
             WHERE id = ?11 AND tenant_id = ?12 AND version = ?13`,
          )
          .bind(
            body.displayName ?? existing.display_name,
            body.phone !== undefined ? body.phone : existing.phone,
            body.email !== undefined
              ? body.email
                ? body.email.toLowerCase()
                : null
              : existing.email,
            body.address !== undefined ? body.address : existing.address,
            body.city ?? existing.city,
            body.preferredLanguage ?? existing.preferred_language,
            body.requirementsNotes !== undefined
              ? body.requirementsNotes
              : existing.requirements_notes,
            body.status ?? existing.status,
            nextVersion,
            nowIso,
            customerId,
            active.tenantId,
            body.expectedVersion,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: body.status === 'archived' ? 'CUSTOMER_ARCHIVED' : 'CUSTOMER_UPDATED',
          entityType: 'customer',
          entityId: customerId,
          correlationId: c.get('requestId'),
          details: { nextVersion, status: body.status ?? existing.status },
          createdAt: nowIso,
        }),
      ]);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { customerId, version: nextVersion, status: body.status ?? existing.status },
      });
    },
  );

  // --- 3. SiteSync Project Update, Archive Guard, Safe Delete, Milestones & Summary ---
  routes.patch(
    '/projects/:projectId',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      const body = await parseValidatedJson(c, projectUpdateSchema);

      const existing = await verifyProjectAccess(
        db,
        active.tenantId,
        user.id,
        active.roleCode,
        projectId,
      );

      if (body.customerId) {
        await verifyCustomerInTenant(db, active.tenantId, body.customerId);
      }

      if (body.status === 'completed' && existing.status !== 'completed') {
        throw new ApiHttpError(
          422,
          'USE_PHASE11_COMPLETION_ENDPOINT',
          'Use the Construction Completion workflow (/api/v1/projects/:projectId/complete) so concealed-work inspections, handover state, and financial closure are enforced.',
        );
      }

      if (
        existing.status === 'completed' &&
        body.status !== undefined &&
        body.status !== 'completed'
      ) {
        throw new ApiHttpError(
          409,
          'COMPLETED_PROJECT_STATUS_LOCKED',
          'Completed construction status cannot be reverted via legacy status updates; create a new BuildingLife engagement for follow-on work.',
        );
      }

      // Guard against unsafe termination of financially active sites prior to Phase 4 ScopeLock settlement engine
      if (body.status === 'terminated' && existing.status !== 'terminated') {
        const [contractCnt, payCnt, expCnt, wageCnt] = await Promise.all([
          db
            .prepare(
              `SELECT COUNT(*) AS cnt FROM contracts WHERE tenant_id = ?1 AND project_id = ?2 AND contract_stage <> 'draft'`,
            )
            .bind(active.tenantId, projectId)
            .first<{ cnt: number }>(),
          db
            .prepare(
              `SELECT COUNT(*) AS cnt FROM payment_transactions WHERE tenant_id = ?1 AND project_id = ?2 AND status = 'confirmed'`,
            )
            .bind(active.tenantId, projectId)
            .first<{ cnt: number }>(),
          db
            .prepare(
              `SELECT COUNT(*) AS cnt FROM expenses WHERE tenant_id = ?1 AND project_id = ?2 AND approval_status = 'confirmed'`,
            )
            .bind(active.tenantId, projectId)
            .first<{ cnt: number }>(),
          db
            .prepare(
              `SELECT COUNT(*) AS cnt FROM wage_ledgers WHERE tenant_id = ?1 AND project_id = ?2`,
            )
            .bind(active.tenantId, projectId)
            .first<{ cnt: number }>(),
        ]);
        const hasActiveHistory =
          (contractCnt?.cnt ?? 0) > 0 ||
          (payCnt?.cnt ?? 0) > 0 ||
          (expCnt?.cnt ?? 0) > 0 ||
          (wageCnt?.cnt ?? 0) > 0;
        if (hasActiveHistory) {
          throw new ApiHttpError(
            409,
            'SCOPELOCK_REQUIRED_FOR_TERMINATION',
            'This site has issued agreements or financial records. Formal cancellation requires ScopeLock settlement (Phase 4); pause or archive the site instead.',
          );
        }
      }

      const nowIso = new Date().toISOString();
      const quotaStatuses = new Set<string>(ACTIVE_QUOTA_CONSUMING_PROJECT_STATUSES);
      const isReopeningQuota =
        body.status !== undefined &&
        quotaStatuses.has(body.status) &&
        !quotaStatuses.has(existing.status);

      const extraQuotaStmts: D1PreparedStatement[] = [];
      if (isReopeningQuota) {
        const reservation = await prepareProjectQuotaReservationStatements(db, {
          tenantId: active.tenantId,
          userId: user.id,
          route: `/api/v1/projects/${projectId}`,
          nowIso,
        });
        extraQuotaStmts.push(...reservation.statements);
      } else {
        await assertTenantWriteEntitled(db, {
          tenantId: active.tenantId,
          userId: user.id,
          route: `/api/v1/projects/${projectId}`,
          nowIso,
        });
      }

      const nextVersion = body.expectedVersion + 1;
      const nextArchivedAt =
        body.archive === true
          ? (existing.archived_at ?? nowIso)
          : body.archive === false
            ? null
            : existing.archived_at;

      await executeAtomicBatch(db, [
        ...extraQuotaStmts,
        db
          .prepare(
            `INSERT INTO entity_version_locks (entity_type, entity_id, version_number, locked_at)
             VALUES ('project', ?1, ?2, ?3)`,
          )
          .bind(projectId, nextVersion, nowIso),
        db
          .prepare(
            `UPDATE projects
             SET name = ?1, name_kn = ?2, customer_id = ?3, site_address = ?4, city = ?5,
                 construction_category = ?6, scope_summary = ?7, start_date = ?8, target_end_date = ?9,
                 supervisor_user_id = ?10, status = ?11, estimated_cost_paise = ?12, archived_at = ?13,
                 version = ?14, updated_at = ?15
             WHERE id = ?16 AND tenant_id = ?17 AND version = ?18`,
          )
          .bind(
            body.name ?? existing.name,
            body.nameKn !== undefined ? body.nameKn : existing.name_kn,
            body.customerId !== undefined ? body.customerId : existing.customer_id,
            body.siteAddress ?? existing.site_address,
            body.city ?? existing.city,
            body.constructionCategory ?? existing.construction_category,
            body.scopeSummary !== undefined ? body.scopeSummary : existing.scope_summary,
            body.startDate !== undefined ? body.startDate : existing.start_date,
            body.targetEndDate !== undefined ? body.targetEndDate : existing.target_end_date,
            body.supervisorUserId !== undefined
              ? body.supervisorUserId
              : existing.supervisor_user_id,
            body.status ?? existing.status,
            body.estimatedCostPaise ?? existing.estimated_cost_paise,
            nextArchivedAt,
            nextVersion,
            nowIso,
            projectId,
            active.tenantId,
            body.expectedVersion,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: body.archive ? 'PROJECT_ARCHIVED' : 'PROJECT_UPDATED',
          entityType: 'project',
          entityId: projectId,
          correlationId: c.get('requestId'),
          details: { nextVersion, status: body.status ?? existing.status },
          createdAt: nowIso,
        }),
      ]);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          projectId,
          version: nextVersion,
          status: body.status ?? existing.status,
          archivedAt: nextArchivedAt,
        },
      });
    },
  );

  routes.delete(
    '/projects/:projectId',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');

      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);

      const [qCnt, cCnt, eCnt, pCnt, aCnt, wCnt] = await Promise.all([
        db
          .prepare(
            `SELECT COUNT(*) AS cnt FROM quotations WHERE tenant_id = ?1 AND project_id = ?2`,
          )
          .bind(active.tenantId, projectId)
          .first<{ cnt: number }>(),
        db
          .prepare(`SELECT COUNT(*) AS cnt FROM contracts WHERE tenant_id = ?1 AND project_id = ?2`)
          .bind(active.tenantId, projectId)
          .first<{ cnt: number }>(),
        db
          .prepare(`SELECT COUNT(*) AS cnt FROM expenses WHERE tenant_id = ?1 AND project_id = ?2`)
          .bind(active.tenantId, projectId)
          .first<{ cnt: number }>(),
        db
          .prepare(
            `SELECT COUNT(*) AS cnt FROM payment_transactions WHERE tenant_id = ?1 AND project_id = ?2`,
          )
          .bind(active.tenantId, projectId)
          .first<{ cnt: number }>(),
        db
          .prepare(
            `SELECT COUNT(*) AS cnt FROM attendance_logs WHERE tenant_id = ?1 AND project_id = ?2`,
          )
          .bind(active.tenantId, projectId)
          .first<{ cnt: number }>(),
        db
          .prepare(
            `SELECT COUNT(*) AS cnt FROM wage_ledgers WHERE tenant_id = ?1 AND project_id = ?2`,
          )
          .bind(active.tenantId, projectId)
          .first<{ cnt: number }>(),
      ]);

      if (
        (qCnt?.cnt ?? 0) > 0 ||
        (cCnt?.cnt ?? 0) > 0 ||
        (eCnt?.cnt ?? 0) > 0 ||
        (pCnt?.cnt ?? 0) > 0 ||
        (aCnt?.cnt ?? 0) > 0 ||
        (wCnt?.cnt ?? 0) > 0
      ) {
        throw new ApiHttpError(
          409,
          'PROJECT_HAS_FINANCIAL_OR_AGREEMENT_HISTORY',
          'Cannot delete a construction site that already has quotations, agreements, expenses, payments, or attendance records. Archive the site instead.',
        );
      }

      const nowIso = new Date().toISOString();
      await executeAtomicBatch(db, [
        db
          .prepare(`DELETE FROM projects WHERE id = ?1 AND tenant_id = ?2`)
          .bind(projectId, active.tenantId),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'PROJECT_DELETED',
          entityType: 'project',
          entityId: projectId,
          correlationId: c.get('requestId'),
          createdAt: nowIso,
        }),
      ]);

      return c.json({ ok: true, request_id: c.get('requestId'), data: { deleted: true } });
    },
  );

  // Project Milestones
  routes.get(
    '/projects/:projectId/milestones',
    requireAuth,
    requireTenantRole([
      'contractor_owner',
      'contractor_manager',
      'supervisor_engineer',
      'customer',
      'accountant',
    ]),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);

      const res = await db
        .prepare(
          `SELECT id, sort_order, title, title_kn, weight_bps, status, target_date, completed_at, notes
           FROM project_milestones
           WHERE tenant_id = ?1 AND project_id = ?2
           ORDER BY sort_order ASC, created_at ASC`,
        )
        .bind(active.tenantId, projectId)
        .all<{
          id: string;
          sort_order: number;
          title: string;
          title_kn: string | null;
          weight_bps: number;
          status: 'pending' | 'in_progress' | 'completed';
          target_date: string | null;
          completed_at: string | null;
          notes: string | null;
        }>();

      const rows = res.results ?? [];
      const progress = calculateProjectProgress(
        rows.map((r) => ({ status: r.status, weightBps: r.weight_bps })),
      );

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          progress,
          milestones: rows.map((r) => ({
            id: r.id,
            sortOrder: r.sort_order,
            title: r.title,
            titleKn: r.title_kn,
            weightBps: r.weight_bps,
            status: r.status,
            targetDate: r.target_date,
            completedAt: r.completed_at,
            notes: r.notes,
          })),
        },
      });
    },
  );

  routes.post(
    '/projects/:projectId/milestones',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager', 'supervisor_engineer']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);
      const body = await parseValidatedJson(c, milestoneCreateSchema);

      const maxRow = await db
        .prepare(
          `SELECT COALESCE(MAX(sort_order), 0) AS max_sort FROM project_milestones WHERE tenant_id = ?1 AND project_id = ?2`,
        )
        .bind(active.tenantId, projectId)
        .first<{ max_sort: number }>();

      const msId = `ms_${crypto.randomUUID()}`;
      const sortOrder = (maxRow?.max_sort ?? 0) + 1;
      const nowIso = new Date().toISOString();

      await executeAtomicBatch(db, [
        db
          .prepare(
            `INSERT INTO project_milestones
             (id, tenant_id, project_id, sort_order, title, title_kn, weight_bps, status, target_date, notes, created_by, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'pending', ?8, ?9, ?10, ?11, ?11)`,
          )
          .bind(
            msId,
            active.tenantId,
            projectId,
            sortOrder,
            body.title,
            body.titleKn ?? null,
            body.weightBps,
            body.targetDate ?? null,
            body.notes ?? null,
            user.id,
            nowIso,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'MILESTONE_ADDED',
          entityType: 'project_milestone',
          entityId: msId,
          correlationId: c.get('requestId'),
          details: { projectId, title: body.title },
          createdAt: nowIso,
        }),
      ]);

      return c.json(
        {
          ok: true,
          request_id: c.get('requestId'),
          data: {
            milestone: {
              id: msId,
              sortOrder,
              title: body.title,
              titleKn: body.titleKn ?? null,
              weightBps: body.weightBps,
              status: 'pending',
              targetDate: body.targetDate ?? null,
            },
          },
        },
        201,
      );
    },
  );

  routes.patch(
    '/projects/:projectId/milestones/:milestoneId',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager', 'supervisor_engineer']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      const milestoneId = c.req.param('milestoneId');
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);
      const body = await parseValidatedJson(c, milestoneUpdateSchema);

      const existing = await db
        .prepare(
          `SELECT id, title, weight_bps, status, target_date, completed_at, notes
           FROM project_milestones WHERE id = ?1 AND tenant_id = ?2 AND project_id = ?3`,
        )
        .bind(milestoneId, active.tenantId, projectId)
        .first<{
          id: string;
          title: string;
          weight_bps: number;
          status: string;
          target_date: string | null;
          completed_at: string | null;
          notes: string | null;
        }>();

      if (!existing) {
        throw new ApiHttpError(404, 'MILESTONE_NOT_FOUND', 'Project milestone not found.');
      }

      const nowIso = new Date().toISOString();
      const nextStatus = body.status ?? existing.status;
      const nextCompletedAt =
        nextStatus === 'completed'
          ? (existing.completed_at ?? nowIso)
          : nextStatus === 'pending' || nextStatus === 'in_progress'
            ? null
            : existing.completed_at;

      await executeAtomicBatch(db, [
        db
          .prepare(
            `UPDATE project_milestones
             SET title = ?1, weight_bps = ?2, status = ?3, target_date = ?4, completed_at = ?5, notes = ?6, updated_at = ?7
             WHERE id = ?8 AND tenant_id = ?9 AND project_id = ?10`,
          )
          .bind(
            body.title ?? existing.title,
            body.weightBps ?? existing.weight_bps,
            nextStatus,
            body.targetDate !== undefined ? body.targetDate : existing.target_date,
            nextCompletedAt,
            body.notes !== undefined ? body.notes : existing.notes,
            nowIso,
            milestoneId,
            active.tenantId,
            projectId,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'MILESTONE_UPDATED',
          entityType: 'project_milestone',
          entityId: milestoneId,
          correlationId: c.get('requestId'),
          details: { projectId, status: nextStatus },
          createdAt: nowIso,
        }),
      ]);

      const progress = await getProjectMilestoneProgress(db, active.tenantId, projectId);
      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { milestoneId, status: nextStatus, progress },
      });
    },
  );

  // --- 4. Project Financial Reconciliation Summary (Contractor / Accountant Only) ---
  routes.get(
    '/projects/:projectId/summary',
    requireAuth,
    requireTenantRole(['contractor_owner', 'contractor_manager', 'accountant']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      if (!isTenantWideRole(active.roleCode)) {
        throw new ApiHttpError(403, 'FORBIDDEN', 'Unauthorized.');
      }

      const project = await verifyProjectAccess(
        db,
        active.tenantId,
        user.id,
        active.roleCode,
        projectId,
      );
      const [summary, progress] = await Promise.all([
        computeFinancialSummaryForScope(db, active.tenantId, projectId),
        getProjectMilestoneProgress(db, active.tenantId, projectId),
      ]);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          project: {
            id: project.id,
            code: project.code,
            name: project.name,
            status: project.status,
            estimatedCostPaise: project.estimated_cost_paise,
            agreedContractPaise: project.agreed_contract_paise,
          },
          progress,
          summary,
        },
      });
    },
  );

  return routes;
}
