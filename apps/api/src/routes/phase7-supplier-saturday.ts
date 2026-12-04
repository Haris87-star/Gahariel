import { Hono } from 'hono';
import {
  ownerCapitalCreateSchema,
  saturdayReviewCreateSchema,
  supplierCreateSchema,
  supplierCreditNoteSchema,
  supplierPaymentCreateSchema,
  supplierPurchaseCreateSchema,
  workerRecognitionPatchSchema,
} from '@nirmaan/schemas';
import {
  allocateOldestOutstandingFirst,
  buildSaturdayAccountStatement,
  formatInrFromPaise,
  summarizeSupplierLedger,
  summarizeWorkerWages,
  type SupplierAllocationInput,
  type SupplierPaymentInput,
  type SupplierPurchaseInput,
} from '@nirmaan/domain';
import { ApiHttpError, buildAuditInsert, executeAtomicBatch, requireDb } from '../lib/d1.js';
import {
  buildIdempotencyInsert,
  resolveIdempotency,
  verifyProjectAccess,
} from '../lib/phase3-helpers.js';
import { parseValidatedJson } from '../lib/validation.js';
import { requireAuth, requireCsrf, requireTenantRole } from '../middleware/auth.js';
import type { AppEnv } from '../types.js';

interface SupplierRow {
  id: string;
  tenant_id: string;
  display_name: string;
  phone: string | null;
  gstin: string | null;
  notes: string | null;
  linked_user_id: string | null;
  status: string;
  version: number;
  created_at: string;
  updated_at: string;
}

interface PurchaseRow {
  id: string;
  tenant_id: string;
  project_id: string;
  supplier_id: string;
  purchase_order_id: string | null;
  purchase_date: string;
  due_date: string | null;
  total_amount_paise: number;
  paid_at_purchase_paise: number;
  advance_applied_paise: number;
  credit_note_paise: number;
  status: 'open' | 'partially_paid' | 'settled' | 'cancelled';
  description: string;
  version: number;
  created_at: string;
}

interface PaymentRow {
  id: string;
  tenant_id: string;
  supplier_id: string;
  project_id: string | null;
  payment_date: string;
  payment_method: string;
  reference_no: string | null;
  amount_paise: number;
  payment_kind: 'purchase_settlement' | 'advance' | 'refund_reversal';
  status: 'confirmed' | 'reversed';
  reversed_payment_id: string | null;
  notes: string | null;
  created_at: string;
}

interface AllocRow {
  id: string;
  payment_id: string | null;
  purchase_id: string;
  allocated_paise: number;
  allocation_type: 'cash_payment' | 'advance_application' | 'credit_note';
  created_at: string;
}

const FINANCE_ROLES = ['contractor_owner', 'contractor_manager', 'accountant'] as const;

export function createPhase7SupplierSaturdayRoutes(): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  router.use('/workers/*/recognition', requireAuth, async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-store, private');
  });
  router.use('/suppliers*', requireAuth, async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-store, private');
  });
  router.use('/accounts/*', requireAuth, async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-store, private');
  });

  // 1. Recognizable My Workers: update nickname EN/KN or active/former status (preserves history)
  router.patch(
    '/workers/:id/recognition',
    requireTenantRole(['contractor_owner', 'contractor_manager']),
    requireCsrf,
    async (c) => {
      const db = requireDb(c.env?.DB);
      const active = c.get('activeMembership')!;
      const user = c.get('user')!;
      const workerId = c.req.param('id');
      const body = await parseValidatedJson(c, workerRecognitionPatchSchema);
      const nowIso = new Date().toISOString();

      const worker = await db
        .prepare(`SELECT id, version FROM workers WHERE id = ?1 AND tenant_id = ?2`)
        .bind(workerId, active.tenantId)
        .first<{ id: string; version: number }>();
      if (!worker) {
        throw new ApiHttpError(404, 'WORKER_NOT_FOUND', 'Worker not found.');
      }
      if (worker.version !== body.expectedVersion) {
        throw new ApiHttpError(409, 'VERSION_CONFLICT', 'Worker was updated concurrently.');
      }

      const res = await db
        .prepare(
          `UPDATE workers
           SET nickname = COALESCE(?1, nickname),
               nickname_kn = COALESCE(?2, nickname_kn),
               status = COALESCE(?3, status),
               version = version + 1,
               updated_at = ?4
           WHERE id = ?5 AND tenant_id = ?6 AND version = ?7`,
        )
        .bind(
          body.nickname ?? null,
          body.nicknameKn ?? null,
          body.status ?? null,
          nowIso,
          workerId,
          active.tenantId,
          body.expectedVersion,
        )
        .run();

      if ((res.meta.changes ?? 0) === 0) {
        throw new ApiHttpError(409, 'VERSION_CONFLICT', 'Concurrent worker update detected.');
      }

      await db
        .prepare(
          `INSERT INTO audit_logs (id, tenant_id, actor_user_id, actor_role, action, entity_type, entity_id, correlation_id, details_json, created_at)
           VALUES (?1, ?2, ?3, ?4, 'WORKER_RECOGNITION_UPDATED', 'worker', ?5, ?6, ?7, ?8)`,
        )
        .bind(
          `aud_${crypto.randomUUID()}`,
          active.tenantId,
          user.id,
          active.roleCode,
          workerId,
          c.get('requestId'),
          JSON.stringify({ status: body.status ?? null, nickname: body.nickname ?? null }),
          nowIso,
        )
        .run();

      const updated = await db
        .prepare(
          `SELECT id, display_name, nickname, nickname_kn, trade_type, status, version
           FROM workers WHERE id = ?1 AND tenant_id = ?2`,
        )
        .bind(workerId, active.tenantId)
        .first();

      return c.json({ ok: true, request_id: c.get('requestId'), data: { worker: updated } });
    },
  );

  // 2. List suppliers with live per-supplier financial summary
  router.get('/suppliers', requireTenantRole([...FINANCE_ROLES]), async (c) => {
    const db = requireDb(c.env?.DB);
    const active = c.get('activeMembership')!;

    const [supRows, purRows, payRows, allocRows] = await Promise.all([
      db
        .prepare(`SELECT * FROM suppliers WHERE tenant_id = ?1 ORDER BY display_name ASC`)
        .bind(active.tenantId)
        .all<SupplierRow>(),
      db
        .prepare(`SELECT * FROM supplier_purchases WHERE tenant_id = ?1`)
        .bind(active.tenantId)
        .all<PurchaseRow>(),
      db
        .prepare(`SELECT * FROM supplier_payments WHERE tenant_id = ?1`)
        .bind(active.tenantId)
        .all<PaymentRow>(),
      db
        .prepare(`SELECT * FROM supplier_payment_allocations WHERE tenant_id = ?1`)
        .bind(active.tenantId)
        .all<AllocRow>(),
    ]);

    const mappedPurchases: SupplierPurchaseInput[] = purRows.results.map((r) => ({
      id: r.id,
      supplierId: r.supplier_id,
      projectId: r.project_id,
      purchaseDate: r.purchase_date,
      totalAmountPaise: r.total_amount_paise,
      paidAtPurchasePaise: r.paid_at_purchase_paise,
      advanceAppliedPaise: r.advance_applied_paise,
      creditNotePaise: r.credit_note_paise,
      status: r.status,
    }));
    const mappedPayments: SupplierPaymentInput[] = payRows.results.map((r) => ({
      id: r.id,
      supplierId: r.supplier_id,
      amountPaise: r.amount_paise,
      paymentKind: r.payment_kind,
      status: r.status,
    }));
    const mappedAllocs: SupplierAllocationInput[] = allocRows.results.map((r) => ({
      purchaseId: r.purchase_id,
      allocatedPaise: r.allocated_paise,
      allocationType: r.allocation_type,
    }));

    const suppliers = supRows.results.map((s) => ({
      id: s.id,
      displayName: s.display_name,
      phone: s.phone,
      gstin: s.gstin,
      notes: s.notes,
      status: s.status,
      version: s.version,
      summary: summarizeSupplierLedger(s.id, mappedPurchases, mappedPayments, mappedAllocs),
    }));

    return c.json({ ok: true, request_id: c.get('requestId'), data: { suppliers } });
  });

  // 3. Create supplier (no supplier account required)
  router.post('/suppliers', requireTenantRole([...FINANCE_ROLES]), requireCsrf, async (c) => {
    const db = requireDb(c.env?.DB);
    const active = c.get('activeMembership')!;
    const user = c.get('user')!;
    const body = await parseValidatedJson(c, supplierCreateSchema);
    const nowIso = new Date().toISOString();
    const id = `sup_${crypto.randomUUID()}`;

    await executeAtomicBatch(db, [
      db
        .prepare(
          `INSERT INTO suppliers
           (id, tenant_id, display_name, phone, gstin, notes, status, version, created_by, created_at, updated_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'active', 1, ?7, ?8, ?8)`,
        )
        .bind(
          id,
          active.tenantId,
          body.displayName,
          body.phone ?? null,
          body.gstin ?? null,
          body.notes ?? null,
          user.id,
          nowIso,
        ),
      buildAuditInsert(db, {
        tenantId: active.tenantId,
        actorUserId: user.id,
        actorRole: active.roleCode,
        action: 'SUPPLIER_CREATED',
        entityType: 'supplier',
        entityId: id,
        details: { displayName: body.displayName },
        correlationId: c.get('requestId'),
        createdAt: nowIso,
      }),
    ]);

    return c.json(
      {
        ok: true,
        request_id: c.get('requestId'),
        data: { supplier: { id, displayName: body.displayName, version: 1 } },
      },
      201,
    );
  });

  // 4. Individual Supplier Statement (contractor/accountant OR linked supplier viewing own records ONLY)
  router.get(
    '/suppliers/:id/statement',
    requireTenantRole([...FINANCE_ROLES, 'supplier']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const active = c.get('activeMembership')!;
      const user = c.get('user')!;
      const supplierId = c.req.param('id');

      const supplier = await db
        .prepare(`SELECT * FROM suppliers WHERE id = ?1 AND tenant_id = ?2`)
        .bind(supplierId, active.tenantId)
        .first<SupplierRow>();
      if (!supplier) {
        throw new ApiHttpError(404, 'SUPPLIER_NOT_FOUND', 'Supplier not found.');
      }
      if (active.roleCode === 'supplier' && supplier.linked_user_id !== user.id) {
        throw new ApiHttpError(
          403,
          'FORBIDDEN_SUPPLIER_ACCESS',
          'Suppliers may view only their own authorized transactions.',
        );
      }

      const [purRows, payRows, allocRows] = await Promise.all([
        db
          .prepare(
            `SELECT * FROM supplier_purchases WHERE tenant_id = ?1 AND supplier_id = ?2 ORDER BY purchase_date DESC`,
          )
          .bind(active.tenantId, supplierId)
          .all<PurchaseRow>(),
        db
          .prepare(
            `SELECT * FROM supplier_payments WHERE tenant_id = ?1 AND supplier_id = ?2 ORDER BY payment_date DESC`,
          )
          .bind(active.tenantId, supplierId)
          .all<PaymentRow>(),
        db
          .prepare(
            `SELECT a.* FROM supplier_payment_allocations a
             JOIN supplier_purchases p ON p.id = a.purchase_id AND p.tenant_id = a.tenant_id
             WHERE a.tenant_id = ?1 AND p.supplier_id = ?2`,
          )
          .bind(active.tenantId, supplierId)
          .all<AllocRow>(),
      ]);

      const summary = summarizeSupplierLedger(
        supplierId,
        purRows.results.map((r) => ({
          id: r.id,
          supplierId: r.supplier_id,
          projectId: r.project_id,
          purchaseDate: r.purchase_date,
          totalAmountPaise: r.total_amount_paise,
          paidAtPurchasePaise: r.paid_at_purchase_paise,
          advanceAppliedPaise: r.advance_applied_paise,
          creditNotePaise: r.credit_note_paise,
          status: r.status,
        })),
        payRows.results.map((r) => ({
          id: r.id,
          supplierId: r.supplier_id,
          amountPaise: r.amount_paise,
          paymentKind: r.payment_kind,
          status: r.status,
        })),
        allocRows.results.map((r) => ({
          purchaseId: r.purchase_id,
          allocatedPaise: r.allocated_paise,
          allocationType: r.allocation_type,
        })),
      );

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          supplier: {
            id: supplier.id,
            displayName: supplier.display_name,
            phone: supplier.phone,
            version: supplier.version,
          },
          summary,
          purchases: purRows.results,
          payments: payRows.results,
          allocations: allocRows.results,
        },
      });
    },
  );

  // 5. Record Individual Supplier Purchase (full paid, partial paid, unpaid credit, or advance application)
  router.post(
    '/suppliers/purchases',
    requireTenantRole([...FINANCE_ROLES]),
    requireCsrf,
    async (c) => {
      const db = requireDb(c.env?.DB);
      const active = c.get('activeMembership')!;
      const user = c.get('user')!;
      const body = await parseValidatedJson(c, supplierPurchaseCreateSchema);
      const endpoint = 'POST:/api/v1/suppliers/purchases';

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

      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, body.projectId);
      const supplier = await db
        .prepare(`SELECT * FROM suppliers WHERE id = ?1 AND tenant_id = ?2 AND status = 'active'`)
        .bind(body.supplierId, active.tenantId)
        .first<SupplierRow>();
      if (!supplier) {
        throw new ApiHttpError(404, 'SUPPLIER_NOT_FOUND', 'Active supplier not found.');
      }

      if (body.paidAtPurchasePaise + body.applyAdvancePaise > body.totalAmountPaise) {
        throw new ApiHttpError(
          422,
          'OVERPAYMENT_AT_PURCHASE',
          'Initial cash payment plus applied advance cannot exceed total purchase amount.',
        );
      }

      // Verify available unadjusted supplier advance if applying advance
      if (body.applyAdvancePaise > 0) {
        const [purRows, payRows, allocRows] = await Promise.all([
          db
            .prepare(`SELECT * FROM supplier_purchases WHERE tenant_id = ?1 AND supplier_id = ?2`)
            .bind(active.tenantId, body.supplierId)
            .all<PurchaseRow>(),
          db
            .prepare(`SELECT * FROM supplier_payments WHERE tenant_id = ?1 AND supplier_id = ?2`)
            .bind(active.tenantId, body.supplierId)
            .all<PaymentRow>(),
          db
            .prepare(
              `SELECT a.* FROM supplier_payment_allocations a
               JOIN supplier_purchases p ON p.id = a.purchase_id AND p.tenant_id = a.tenant_id
               WHERE a.tenant_id = ?1 AND p.supplier_id = ?2`,
            )
            .bind(active.tenantId, body.supplierId)
            .all<AllocRow>(),
        ]);
        const currentSummary = summarizeSupplierLedger(
          body.supplierId,
          purRows.results.map((r) => ({
            id: r.id,
            supplierId: r.supplier_id,
            projectId: r.project_id,
            purchaseDate: r.purchase_date,
            totalAmountPaise: r.total_amount_paise,
            paidAtPurchasePaise: r.paid_at_purchase_paise,
            advanceAppliedPaise: r.advance_applied_paise,
            creditNotePaise: r.credit_note_paise,
            status: r.status,
          })),
          payRows.results.map((r) => ({
            id: r.id,
            supplierId: r.supplier_id,
            amountPaise: r.amount_paise,
            paymentKind: r.payment_kind,
            status: r.status,
          })),
          allocRows.results.map((r) => ({
            purchaseId: r.purchase_id,
            allocatedPaise: r.allocated_paise,
            allocationType: r.allocation_type,
          })),
        );
        if (body.applyAdvancePaise > currentSummary.unadjustedAdvancePaise) {
          throw new ApiHttpError(
            422,
            'INSUFFICIENT_SUPPLIER_ADVANCE',
            'Requested advance application exceeds unadjusted supplier advance balance.',
          );
        }
      }

      const settledAtPurchase = body.paidAtPurchasePaise + body.applyAdvancePaise;
      const status =
        settledAtPurchase >= body.totalAmountPaise
          ? 'settled'
          : settledAtPurchase > 0
            ? 'partially_paid'
            : 'open';

      const purchaseId = `spu_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      const nextSupplierVer = supplier.version + 1;
      const responsePayload = {
        ok: true,
        request_id: c.get('requestId'),
        data: {
          purchase: {
            id: purchaseId,
            supplierId: body.supplierId,
            projectId: body.projectId,
            totalAmountPaise: body.totalAmountPaise,
            paidAtPurchasePaise: body.paidAtPurchasePaise,
            advanceAppliedPaise: body.applyAdvancePaise,
            remainingPayablePaise: body.totalAmountPaise - settledAtPurchase,
            status,
          },
        },
      };

      const stmts: D1PreparedStatement[] = [
        db
          .prepare(
            `INSERT INTO supplier_version_locks (tenant_id, supplier_id, version_number, locked_at)
             VALUES (?1, ?2, ?3, ?4)`,
          )
          .bind(active.tenantId, body.supplierId, nextSupplierVer, nowIso),
        db
          .prepare(
            `UPDATE suppliers SET version = ?1, updated_at = ?2 WHERE id = ?3 AND tenant_id = ?4`,
          )
          .bind(nextSupplierVer, nowIso, body.supplierId, active.tenantId),
        db
          .prepare(
            `INSERT INTO supplier_purchases
             (id, tenant_id, project_id, supplier_id, purchase_order_id, purchase_date, due_date,
              total_amount_paise, paid_at_purchase_paise, advance_applied_paise, credit_note_paise,
              status, description, version, created_by, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 0, ?11, ?12, 1, ?13, ?14, ?14)`,
          )
          .bind(
            purchaseId,
            active.tenantId,
            body.projectId,
            body.supplierId,
            body.purchaseOrderId ?? null,
            body.purchaseDate,
            body.dueDate ?? null,
            body.totalAmountPaise,
            body.paidAtPurchasePaise,
            body.applyAdvancePaise,
            status,
            body.description,
            user.id,
            nowIso,
          ),
      ];

      if (body.applyAdvancePaise > 0) {
        stmts.push(
          db
            .prepare(
              `INSERT INTO supplier_payment_allocations
               (id, tenant_id, payment_id, purchase_id, allocated_paise, allocation_type, created_at)
               VALUES (?1, ?2, NULL, ?3, ?4, 'advance_application', ?5)`,
            )
            .bind(
              `spa_${crypto.randomUUID()}`,
              active.tenantId,
              purchaseId,
              body.applyAdvancePaise,
              nowIso,
            ),
        );
      }

      stmts.push(
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'SUPPLIER_PURCHASE_RECORDED',
          entityType: 'supplier_purchase',
          entityId: purchaseId,
          details: {
            supplierId: body.supplierId,
            totalAmountPaise: body.totalAmountPaise,
            paidAtPurchasePaise: body.paidAtPurchasePaise,
            applyAdvancePaise: body.applyAdvancePaise,
          },
          correlationId: c.get('requestId'),
          createdAt: nowIso,
        }),
      );

      if (idem.key && idem.requestSha256) {
        stmts.push(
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

      await executeAtomicBatch(db, stmts);
      return c.json(responsePayload, 201);
    },
  );

  // 6. Record Supplier Payment or Advance with Atomic Version Lock & Strict Same-Supplier Allocation
  router.post(
    '/suppliers/payments',
    requireTenantRole([...FINANCE_ROLES]),
    requireCsrf,
    async (c) => {
      const db = requireDb(c.env?.DB);
      const active = c.get('activeMembership')!;
      const user = c.get('user')!;
      const body = await parseValidatedJson(c, supplierPaymentCreateSchema);
      const endpoint = 'POST:/api/v1/suppliers/payments';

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

      if (body.projectId) {
        await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, body.projectId);
      }

      const supplier = await db
        .prepare(`SELECT * FROM suppliers WHERE id = ?1 AND tenant_id = ?2 AND status = 'active'`)
        .bind(body.supplierId, active.tenantId)
        .first<SupplierRow>();
      if (!supplier) {
        throw new ApiHttpError(404, 'SUPPLIER_NOT_FOUND', 'Supplier not found.');
      }
      if (supplier.version !== body.expectedSupplierVersion) {
        throw new ApiHttpError(
          409,
          'SUPPLIER_CONCURRENCY_CONFLICT',
          'Supplier balances changed concurrently. Refresh and retry.',
        );
      }

      const [purRows, allocRows] = await Promise.all([
        db
          .prepare(
            `SELECT * FROM supplier_purchases WHERE tenant_id = ?1 AND supplier_id = ?2 AND status != 'cancelled'`,
          )
          .bind(active.tenantId, body.supplierId)
          .all<PurchaseRow>(),
        db
          .prepare(
            `SELECT a.* FROM supplier_payment_allocations a
             JOIN supplier_purchases p ON p.id = a.purchase_id AND p.tenant_id = a.tenant_id
             WHERE a.tenant_id = ?1 AND p.supplier_id = ?2`,
          )
          .bind(active.tenantId, body.supplierId)
          .all<AllocRow>(),
      ]);

      const cashAllocMap = new Map<string, number>();
      for (const a of allocRows.results) {
        if (a.allocation_type === 'cash_payment') {
          cashAllocMap.set(
            a.purchase_id,
            (cashAllocMap.get(a.purchase_id) ?? 0) + a.allocated_paise,
          );
        }
      }

      const remainingByPurchase = new Map<string, number>();
      for (const p of purRows.results) {
        const net = Math.max(0, p.total_amount_paise - p.credit_note_paise);
        const settled =
          p.paid_at_purchase_paise + p.advance_applied_paise + (cashAllocMap.get(p.id) ?? 0);
        remainingByPurchase.set(p.id, Math.max(0, net - settled));
      }

      let finalAllocations: Array<{ purchaseId: string; allocatedPaise: number }> = [];
      if (body.paymentKind === 'purchase_settlement' && body.allocationMode !== 'advance_only') {
        if (body.allocationMode === 'specific') {
          let allocSum = 0;
          for (const reqAlloc of body.allocations) {
            const rem = remainingByPurchase.get(reqAlloc.purchaseId);
            if (rem === undefined) {
              throw new ApiHttpError(
                422,
                'CROSS_SUPPLIER_ALLOCATION_BLOCKED',
                'Purchase does not belong to this supplier.',
              );
            }
            if (reqAlloc.allocatedPaise > rem) {
              throw new ApiHttpError(
                422,
                'ALLOCATION_EXCEEDS_PAYABLE',
                'Allocated payment exceeds remaining payable on purchase.',
              );
            }
            allocSum += reqAlloc.allocatedPaise;
          }
          if (allocSum > body.amountPaise) {
            throw new ApiHttpError(
              422,
              'ALLOCATION_EXCEEDS_PAYMENT',
              'Total allocations exceed payment amount.',
            );
          }
          finalAllocations = body.allocations;
        } else {
          const fifo = allocateOldestOutstandingFirst(
            purRows.results.map((p) => ({
              purchaseId: p.id,
              purchaseDate: p.purchase_date,
              remainingPayablePaise: remainingByPurchase.get(p.id) ?? 0,
            })),
            body.amountPaise,
          );
          finalAllocations = fifo.allocations;
        }
      }

      const paymentId = `spy_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      const nextVer = supplier.version + 1;
      const responsePayload = {
        ok: true,
        request_id: c.get('requestId'),
        data: {
          payment: {
            id: paymentId,
            supplierId: body.supplierId,
            amountPaise: body.amountPaise,
            paymentKind: body.paymentKind,
            allocations: finalAllocations,
          },
          supplierVersion: nextVer,
        },
      };

      const stmts: D1PreparedStatement[] = [
        db
          .prepare(
            `INSERT INTO supplier_version_locks (tenant_id, supplier_id, version_number, locked_at)
             VALUES (?1, ?2, ?3, ?4)`,
          )
          .bind(active.tenantId, body.supplierId, nextVer, nowIso),
        db
          .prepare(
            `UPDATE suppliers SET version = ?1, updated_at = ?2 WHERE id = ?3 AND tenant_id = ?4`,
          )
          .bind(nextVer, nowIso, body.supplierId, active.tenantId),
        db
          .prepare(
            `INSERT INTO supplier_payments
             (id, tenant_id, supplier_id, project_id, payment_date, payment_method, reference_no,
              amount_paise, payment_kind, status, notes, recorded_by, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'confirmed', ?10, ?11, ?12)`,
          )
          .bind(
            paymentId,
            active.tenantId,
            body.supplierId,
            body.projectId ?? null,
            body.paymentDate,
            body.paymentMethod,
            body.referenceNo ?? null,
            body.amountPaise,
            body.paymentKind,
            body.notes ?? null,
            user.id,
            nowIso,
          ),
      ];

      for (const a of finalAllocations) {
        const prevRem = remainingByPurchase.get(a.purchaseId) ?? 0;
        const nextStatus = a.allocatedPaise >= prevRem ? 'settled' : 'partially_paid';
        stmts.push(
          db
            .prepare(
              `INSERT INTO supplier_payment_allocations
               (id, tenant_id, payment_id, purchase_id, allocated_paise, allocation_type, created_at)
               VALUES (?1, ?2, ?3, ?4, ?5, 'cash_payment', ?6)`,
            )
            .bind(
              `spa_${crypto.randomUUID()}`,
              active.tenantId,
              paymentId,
              a.purchaseId,
              a.allocatedPaise,
              nowIso,
            ),
          db
            .prepare(
              `UPDATE supplier_purchases SET status = ?1, updated_at = ?2 WHERE id = ?3 AND tenant_id = ?4`,
            )
            .bind(nextStatus, nowIso, a.purchaseId, active.tenantId),
        );
      }

      stmts.push(
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'SUPPLIER_PAYMENT_RECORDED',
          entityType: 'supplier_payment',
          entityId: paymentId,
          details: {
            supplierId: body.supplierId,
            amountPaise: body.amountPaise,
            paymentKind: body.paymentKind,
            allocationsCount: finalAllocations.length,
          },
          correlationId: c.get('requestId'),
          createdAt: nowIso,
        }),
      );

      if (idem.key && idem.requestSha256) {
        stmts.push(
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

      await executeAtomicBatch(db, stmts);
      return c.json(responsePayload, 201);
    },
  );

  // 7. Record Supplier Credit Note / Return
  router.post(
    '/suppliers/purchases/:id/credit-note',
    requireTenantRole([...FINANCE_ROLES]),
    requireCsrf,
    async (c) => {
      const db = requireDb(c.env?.DB);
      const active = c.get('activeMembership')!;
      const purchaseId = c.req.param('id');
      const body = await parseValidatedJson(c, supplierCreditNoteSchema);
      const nowIso = new Date().toISOString();

      const purchase = await db
        .prepare(`SELECT * FROM supplier_purchases WHERE id = ?1 AND tenant_id = ?2`)
        .bind(purchaseId, active.tenantId)
        .first<PurchaseRow>();
      if (!purchase) {
        throw new ApiHttpError(404, 'PURCHASE_NOT_FOUND', 'Supplier purchase not found.');
      }
      if (purchase.version !== body.expectedVersion) {
        throw new ApiHttpError(409, 'VERSION_CONFLICT', 'Purchase was modified concurrently.');
      }
      if (purchase.credit_note_paise + body.creditNotePaise > purchase.total_amount_paise) {
        throw new ApiHttpError(
          422,
          'CREDIT_EXCEEDS_PURCHASE',
          'Credit note exceeds purchase amount.',
        );
      }

      const nextCredit = purchase.credit_note_paise + body.creditNotePaise;
      const res = await db
        .prepare(
          `UPDATE supplier_purchases
           SET credit_note_paise = ?1, version = version + 1, updated_at = ?2
           WHERE id = ?3 AND tenant_id = ?4 AND version = ?5`,
        )
        .bind(nextCredit, nowIso, purchaseId, active.tenantId, body.expectedVersion)
        .run();

      if ((res.meta.changes ?? 0) === 0) {
        throw new ApiHttpError(409, 'VERSION_CONFLICT', 'Concurrent credit note update detected.');
      }

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { purchaseId, creditNotePaise: nextCredit, reason: body.reason },
      });
    },
  );

  // 8. Saturday Business Accounts Summary (reusing authoritative underlying ledgers)
  router.get('/accounts/saturday-summary', requireTenantRole([...FINANCE_ROLES]), async (c) => {
    const db = requireDb(c.env?.DB);
    const active = c.get('activeMembership')!;
    const today = new Date().toISOString().slice(0, 10);
    const startDate = c.req.query('startDate') ?? today;
    const endDate = c.req.query('endDate') ?? today;
    const projectId = c.req.query('projectId') || null;

    if (projectId) {
      await verifyProjectAccess(db, active.tenantId, c.get('user')!.id, active.roleCode, projectId);
    }

    const [payInRow, expRows, supPurRows, supPayRows, supAllocRows, wageRows, capRows] =
      await Promise.all([
        db
          .prepare(
            `SELECT COALESCE(SUM(amount_paise), 0) AS total_paise
             FROM payment_transactions
             WHERE tenant_id = ?1 AND direction = 'customer_payment' AND status = 'confirmed'
               AND substr(received_at,1,10) BETWEEN ?2 AND ?3
               AND (?4 IS NULL OR project_id = ?4)`,
          )
          .bind(active.tenantId, startDate, endDate, projectId)
          .first<{ total_paise: number }>(),
        db
          .prepare(
            `SELECT payment_state, COALESCE(SUM(total_paise), 0) AS total_paise
             FROM expenses
             WHERE tenant_id = ?1 AND approval_status = 'confirmed'
               AND expense_date BETWEEN ?2 AND ?3
               AND (?4 IS NULL OR project_id = ?4)
             GROUP BY payment_state`,
          )
          .bind(active.tenantId, startDate, endDate, projectId)
          .all<{ payment_state: string; total_paise: number }>(),
        db
          .prepare(
            `SELECT * FROM supplier_purchases
             WHERE tenant_id = ?1 AND purchase_date BETWEEN ?2 AND ?3
               AND (?4 IS NULL OR project_id = ?4)`,
          )
          .bind(active.tenantId, startDate, endDate, projectId)
          .all<PurchaseRow>(),
        db
          .prepare(
            `SELECT * FROM supplier_payments
             WHERE tenant_id = ?1 AND payment_date BETWEEN ?2 AND ?3
               AND (?4 IS NULL OR project_id = ?4)`,
          )
          .bind(active.tenantId, startDate, endDate, projectId)
          .all<PaymentRow>(),
        db
          .prepare(`SELECT * FROM supplier_payment_allocations WHERE tenant_id = ?1`)
          .bind(active.tenantId)
          .all<AllocRow>(),
        db
          .prepare(
            `SELECT worker_id, entry_type, amount_paise FROM wage_ledgers
             WHERE tenant_id = ?1 AND entry_date BETWEEN ?2 AND ?3
               AND (?4 IS NULL OR project_id = ?4)`,
          )
          .bind(active.tenantId, startDate, endDate, projectId)
          .all<{
            worker_id: string;
            entry_type: 'accrual' | 'payout' | 'advance' | 'adjustment' | 'reversal';
            amount_paise: number;
          }>(),
        db
          .prepare(
            `SELECT entry_type, COALESCE(SUM(amount_paise), 0) AS total_paise
             FROM owner_capital_entries
             WHERE tenant_id = ?1 AND entry_date BETWEEN ?2 AND ?3
             GROUP BY entry_type`,
          )
          .bind(active.tenantId, startDate, endDate)
          .all<{ entry_type: string; total_paise: number }>(),
      ]);

    let directIncurred = 0;
    let directPaid = 0;
    for (const r of expRows.results) {
      directIncurred += r.total_paise;
      if (r.payment_state === 'paid') directPaid += r.total_paise;
    }

    const supplierIds = new Set<string>([
      ...supPurRows.results.map((r) => r.supplier_id),
      ...supPayRows.results.map((r) => r.supplier_id),
    ]);
    let supIncurred = 0;
    let supPaid = 0;
    let supPayable = 0;
    let supAdvance = 0;
    for (const sid of supplierIds) {
      const s = summarizeSupplierLedger(
        sid,
        supPurRows.results.map((r) => ({
          id: r.id,
          supplierId: r.supplier_id,
          projectId: r.project_id,
          purchaseDate: r.purchase_date,
          totalAmountPaise: r.total_amount_paise,
          paidAtPurchasePaise: r.paid_at_purchase_paise,
          advanceAppliedPaise: r.advance_applied_paise,
          creditNotePaise: r.credit_note_paise,
          status: r.status,
        })),
        supPayRows.results.map((r) => ({
          id: r.id,
          supplierId: r.supplier_id,
          amountPaise: r.amount_paise,
          paymentKind: r.payment_kind,
          status: r.status,
        })),
        supAllocRows.results.map((r) => ({
          purchaseId: r.purchase_id,
          allocatedPaise: r.allocated_paise,
          allocationType: r.allocation_type,
        })),
      );
      supIncurred += s.incurredMaterialCostPaise;
      supPaid += s.totalCashPaidPaise;
      supPayable += s.outstandingPayablePaise;
      supAdvance += s.unadjustedAdvancePaise;
    }

    const wageSummary = summarizeWorkerWages(
      wageRows.results.map((w) => ({
        workerId: w.worker_id,
        entryType: w.entry_type,
        amountPaise: w.amount_paise,
      })),
    );

    const capMap = new Map(capRows.results.map((r) => [r.entry_type, r.total_paise]));

    const statement = buildSaturdayAccountStatement({
      periodStartDate: startDate,
      periodEndDate: endDate,
      customerInflowPaise: payInRow?.total_paise ?? 0,
      directExpensesIncurredPaise: directIncurred,
      directExpensesCashPaidPaise: directPaid,
      supplierIncurredMaterialCostPaise: supIncurred,
      supplierCashPaidPaise: supPaid,
      supplierPayablePaise: supPayable,
      supplierAdvancePaise: supAdvance,
      workerEarnedWagesPaise: wageSummary.wagesEarnedPaise,
      workerCashPaidPaise: wageSummary.wagesPaidTotalPaise,
      workerPayablePaise: wageSummary.outstandingWagesPaise,
      workerAdvancePaise: wageSummary.advanceCreditBalancePaise,
      loansInPaise: capMap.get('loan_in') ?? 0,
      loanRepaymentsPaise: capMap.get('loan_repayment') ?? 0,
      ownerContributionsPaise: capMap.get('owner_contribution') ?? 0,
      ownerWithdrawalsPaise: capMap.get('owner_withdrawal') ?? 0,
    });

    const spokenSummaryEn =
      `Weekly accounts from ${startDate} to ${endDate}. ` +
      `Customer receipts ${formatInrFromPaise(statement.customerInflowPaise)}, ` +
      `incurred construction cost ${formatInrFromPaise(statement.totalIncurredConstructionCostPaise)}, ` +
      `cash paid ${formatInrFromPaise(statement.totalConstructionCashOutflowPaise)}, ` +
      `and outstanding payables ${formatInrFromPaise(statement.totalPayablesPaise)}.`;

    const spokenSummaryKn =
      `${startDate} ರಿಂದ ${endDate} ವರೆಗಿನ ವಾರದ ಲೆಕ್ಕ. ` +
      `ಗ್ರಾಹಕರಿಂದ ಬಂದ ಹಣ ${formatInrFromPaise(statement.customerInflowPaise)}, ` +
      `ಒಟ್ಟು ಖರ್ಚು ${formatInrFromPaise(statement.totalIncurredConstructionCostPaise)}, ` +
      `ನಗದು ಪಾವತಿ ${formatInrFromPaise(statement.totalConstructionCashOutflowPaise)}, ` +
      `ಮತ್ತು ಬಾಕಿ ಪಾವತಿಗಳು ${formatInrFromPaise(statement.totalPayablesPaise)}.`;

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: { statement, spokenSummaryEn, spokenSummaryKn },
    });
  });

  // 9. Owner Capital / Loans (kept separate from construction P&L)
  router.post(
    '/accounts/owner-capital',
    requireTenantRole(['contractor_owner', 'accountant']),
    requireCsrf,
    async (c) => {
      const db = requireDb(c.env?.DB);
      const active = c.get('activeMembership')!;
      const user = c.get('user')!;
      const body = await parseValidatedJson(c, ownerCapitalCreateSchema);
      const nowIso = new Date().toISOString();
      const id = `oce_${crypto.randomUUID()}`;

      await db
        .prepare(
          `INSERT INTO owner_capital_entries (id, tenant_id, entry_type, amount_paise, entry_date, notes, recorded_by, created_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
        )
        .bind(
          id,
          active.tenantId,
          body.entryType,
          body.amountPaise,
          body.entryDate,
          body.notes ?? null,
          user.id,
          nowIso,
        )
        .run();

      return c.json(
        {
          ok: true,
          request_id: c.get('requestId'),
          data: { id, entryType: body.entryType, amountPaise: body.amountPaise },
        },
        201,
      );
    },
  );

  // 10. Save Saturday Review Snapshot (does not auto-settle wages or fabricate bills)
  router.post(
    '/accounts/saturday-reviews',
    requireTenantRole([...FINANCE_ROLES]),
    requireCsrf,
    async (c) => {
      const db = requireDb(c.env?.DB);
      const active = c.get('activeMembership')!;
      const user = c.get('user')!;
      const body = await parseValidatedJson(c, saturdayReviewCreateSchema);
      const nowIso = new Date().toISOString();
      const id = `war_${crypto.randomUUID()}`;

      await db
        .prepare(
          `INSERT INTO weekly_account_reviews
           (id, tenant_id, project_id, period_start_date, period_end_date, review_day, summary_json, status, reviewed_by, created_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, '{}', 'reviewed', ?7, ?8)`,
        )
        .bind(
          id,
          active.tenantId,
          body.projectId ?? null,
          body.periodStartDate,
          body.periodEndDate,
          body.reviewDay,
          user.id,
          nowIso,
        )
        .run();

      return c.json(
        { ok: true, request_id: c.get('requestId'), data: { id, status: 'reviewed' } },
        201,
      );
    },
  );

  return router;
}
