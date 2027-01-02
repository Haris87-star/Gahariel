import { Hono } from 'hono';
import {
  materialCreateSchema,
  materialDeliveryCreateSchema,
  materialMovementCreateSchema,
  materialRequestCreateSchema,
  materialRequestDecisionSchema,
  materialTransferCreateSchema,
  purchaseOrderCreateSchema,
} from '@gahariel/schemas';
import {
  applyMaterialMovementDelta,
  assertSafePaise,
  mulDivHalfUp,
  validatePoDeliveryItem,
} from '@gahariel/domain';
import { ApiHttpError, executeAtomicBatch, requireDb } from '../lib/d1.js';
import { buildNotificationInsert, listTenantManagerUserIds } from '../lib/notifications.js';
import {
  buildIdempotencyInsert,
  isTenantWideRole,
  resolveIdempotency,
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

export function createPhase6MaterialsRoutes() {
  const routes = new Hono<AppEnv>();

  // --- 1. Site Material Catalog & Stock ---
  routes.get(
    '/materials',
    requireAuth,
    requireTenantRole([
      'contractor_owner',
      'contractor_manager',
      'supervisor_engineer',
      'accountant',
      'worker_subcontractor',
    ]),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.query('projectId');
      if (projectId) {
        await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);
      }

      const conditions = ['m.tenant_id = ?1', "m.status = 'active'"];
      const binds: unknown[] = [active.tenantId];
      if (!isTenantWideRole(active.roleCode)) {
        binds.push(user.id);
        conditions.push(
          `EXISTS (SELECT 1 FROM project_memberships pm WHERE pm.tenant_id = m.tenant_id AND pm.project_id = m.project_id AND pm.user_id = ?${binds.length} AND pm.status = 'active')`,
        );
      }
      if (projectId) {
        binds.push(projectId);
        conditions.push(`m.project_id = ?${binds.length}`);
      }

      const rows = await db
        .prepare(
          `SELECT m.*, p.name AS project_name, p.code AS project_code
           FROM materials m
           JOIN projects p ON p.id = m.project_id AND p.tenant_id = m.tenant_id
           WHERE ${conditions.join(' AND ')}
           ORDER BY m.name ASC LIMIT 200`,
        )
        .bind(...binds)
        .all();

      const hideCost =
        active.roleCode === 'worker_subcontractor' || active.roleCode === 'supervisor_engineer';
      const materials = (rows.results ?? []).map((r) => ({
        id: r.id,
        projectId: r.project_id,
        projectName: r.project_name,
        projectCode: r.project_code,
        name: r.name,
        nameKn: r.name_kn,
        category: r.category,
        unit: r.unit,
        estimatedQtyMilli: r.estimated_qty_milli,
        currentStockMilli: r.current_stock_milli,
        lowStockThresholdMilli: r.low_stock_threshold_milli,
        isLowStock:
          Number(r.current_stock_milli) <= Number(r.low_stock_threshold_milli ?? 0) &&
          Number(r.low_stock_threshold_milli ?? 0) > 0,
        ...(hideCost ? {} : { standardUnitCostPaise: r.standard_unit_cost_paise }),
      }));

      return c.json({ ok: true, request_id: c.get('requestId'), data: { materials } });
    },
  );

  routes.post(
    '/materials',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const body = await parseValidatedJson(c, materialCreateSchema);
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, body.projectId);

      const matId = `mat_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      const batch: D1PreparedStatement[] = [
        db
          .prepare(
            `INSERT INTO materials
             (id, tenant_id, project_id, name, name_kn, category, unit, estimated_qty_milli,
              current_stock_milli, standard_unit_cost_paise, low_stock_threshold_milli, status,
              version, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 'active', 1, ?12, ?12)`,
          )
          .bind(
            matId,
            active.tenantId,
            body.projectId,
            body.name,
            body.nameKn ?? null,
            body.category,
            body.unit,
            body.estimatedQtyMilli,
            body.openingStockMilli,
            body.standardUnitCostPaise,
            body.lowStockThresholdMilli,
            nowIso,
          ),
      ];

      if (body.openingStockMilli > 0) {
        batch.push(
          db
            .prepare(
              `INSERT INTO material_movements
               (id, tenant_id, project_id, material_id, movement_type, quantity_milli,
                unit_cost_paise, notes, recorded_by, created_at)
               VALUES (?1, ?2, ?3, ?4, 'receipt', ?5, ?6, 'Opening site stock', ?7, ?8)`,
            )
            .bind(
              `mmv_${crypto.randomUUID()}`,
              active.tenantId,
              body.projectId,
              matId,
              body.openingStockMilli,
              body.standardUnitCostPaise,
              user.id,
              nowIso,
            ),
        );
      }

      await executeAtomicBatch(db, batch);
      return c.json({ ok: true, request_id: c.get('requestId'), data: { id: matId } }, 201);
    },
  );

  routes.get(
    '/materials/movements',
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
      const projectId = c.req.query('projectId');
      if (projectId) {
        await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);
      }

      const conditions = ['mm.tenant_id = ?1'];
      const binds: unknown[] = [active.tenantId];
      if (!isTenantWideRole(active.roleCode)) {
        binds.push(user.id);
        conditions.push(
          `EXISTS (SELECT 1 FROM project_memberships pm WHERE pm.tenant_id = mm.tenant_id AND pm.project_id = mm.project_id AND pm.user_id = ?${binds.length} AND pm.status = 'active')`,
        );
      }
      if (projectId) {
        binds.push(projectId);
        conditions.push(`mm.project_id = ?${binds.length}`);
      }

      const rows = await db
        .prepare(
          `SELECT mm.*, m.name AS material_name, m.unit
           FROM material_movements mm
           JOIN materials m ON m.id = mm.material_id AND m.tenant_id = mm.tenant_id
           WHERE ${conditions.join(' AND ')}
           ORDER BY mm.created_at DESC LIMIT 100`,
        )
        .bind(...binds)
        .all();

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { movements: rows.results ?? [] },
      });
    },
  );

  routes.post(
    '/materials/movements',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager', 'supervisor_engineer']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const body = await parseValidatedJson(c, materialMovementCreateSchema);
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, body.projectId);

      const endpoint = '/api/v1/materials/movements';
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

      const mat = await db
        .prepare(
          `SELECT id, project_id, current_stock_milli, version FROM materials WHERE id = ?1 AND tenant_id = ?2`,
        )
        .bind(body.materialId, active.tenantId)
        .first<{ id: string; project_id: string; current_stock_milli: number; version: number }>();
      if (!mat || mat.project_id !== body.projectId) {
        throw new ApiHttpError(
          404,
          'MATERIAL_NOT_FOUND',
          'Material record not found for this site.',
        );
      }

      const nextStock = applyMaterialMovementDelta({
        currentStockMilli: mat.current_stock_milli,
        movementType: body.movementType,
        quantityMilli: body.quantityMilli,
      });
      const signedDelta =
        body.movementType === 'receipt' || body.movementType === 'return'
          ? body.quantityMilli
          : -body.quantityMilli;

      const movId = `mmv_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      const responsePayload = {
        ok: true as const,
        request_id: c.get('requestId'),
        data: { movementId: movId, currentStockMilli: nextStock },
      };

      const batch: D1PreparedStatement[] = [
        db
          .prepare(
            `UPDATE materials
             SET current_stock_milli = current_stock_milli + ?1, version = version + 1, updated_at = ?2
             WHERE id = ?3 AND tenant_id = ?4`,
          )
          .bind(signedDelta, nowIso, mat.id, active.tenantId),
        db
          .prepare(
            `INSERT INTO material_movements
             (id, tenant_id, project_id, material_id, movement_type, quantity_milli, unit_cost_paise, notes, recorded_by, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
          )
          .bind(
            movId,
            active.tenantId,
            body.projectId,
            mat.id,
            body.movementType,
            body.quantityMilli,
            body.unitCostPaise,
            body.notes ?? null,
            user.id,
            nowIso,
          ),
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

  // --- 2. Material Requests ---
  routes.get(
    '/material-requests',
    requireAuth,
    requireTenantRole([
      'contractor_owner',
      'contractor_manager',
      'supervisor_engineer',
      'worker_subcontractor',
      'customer',
      'accountant',
    ]),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.query('projectId');
      if (projectId) {
        await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);
      }

      const conditions = ['mr.tenant_id = ?1'];
      const binds: unknown[] = [active.tenantId];
      if (!isTenantWideRole(active.roleCode)) {
        binds.push(user.id);
        conditions.push(
          `EXISTS (SELECT 1 FROM project_memberships pm WHERE pm.tenant_id = mr.tenant_id AND pm.project_id = mr.project_id AND pm.user_id = ?${binds.length} AND pm.status = 'active')`,
        );
      }
      if (active.roleCode === 'customer') {
        binds.push(user.id);
        conditions.push(`mr.requested_by = ?${binds.length}`);
      }
      if (projectId) {
        binds.push(projectId);
        conditions.push(`mr.project_id = ?${binds.length}`);
      }

      const rows = await db
        .prepare(
          `SELECT mr.*, p.name AS project_name, p.code AS project_code,
                  u.display_name AS requested_by_name,
                  (
                    SELECT tm.role_code
                    FROM tenant_memberships tm
                    WHERE tm.tenant_id = mr.tenant_id
                      AND tm.user_id = mr.requested_by
                      AND tm.status = 'active'
                    LIMIT 1
                  ) AS requested_by_role,
                  (
                    SELECT COALESCE(w.trade_code, w.trade_type)
                    FROM workers w
                    WHERE w.tenant_id = mr.tenant_id
                      AND w.linked_user_id = mr.requested_by
                      AND w.status = 'active'
                    ORDER BY w.created_at DESC
                    LIMIT 1
                  ) AS requested_by_trade,
                  (
                    SELECT w.custom_trade_label
                    FROM workers w
                    WHERE w.tenant_id = mr.tenant_id
                      AND w.linked_user_id = mr.requested_by
                      AND w.status = 'active'
                    ORDER BY w.created_at DESC
                    LIMIT 1
                  ) AS requested_by_trade_custom_label
           FROM material_requests mr
           JOIN projects p ON p.id = mr.project_id AND p.tenant_id = mr.tenant_id
           LEFT JOIN users u ON u.id = mr.requested_by
           WHERE ${conditions.join(' AND ')}
           ORDER BY mr.created_at DESC LIMIT 80`,
        )
        .bind(...binds)
        .all();
      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { requests: rows.results ?? [] },
      });
    },
  );

  routes.post(
    '/material-requests',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole([
      'contractor_owner',
      'contractor_manager',
      'supervisor_engineer',
      'worker_subcontractor',
      'customer',
    ]),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const body = await parseValidatedJson(c, materialRequestCreateSchema);
      const project = await verifyProjectAccess(
        db,
        active.tenantId,
        user.id,
        active.roleCode,
        body.projectId,
      );

      const id = `mreq_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      const batch: D1PreparedStatement[] = [
        db
          .prepare(
            `INSERT INTO material_requests
             (id, tenant_id, project_id, material_id, material_name, unit, requested_qty_milli,
              required_by_date, task_id, urgency, reason, status, requested_by, version, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 'submitted', ?12, 1, ?13, ?13)`,
          )
          .bind(
            id,
            active.tenantId,
            body.projectId,
            body.materialId ?? null,
            body.materialName,
            body.unit,
            body.requestedQtyMilli,
            body.requiredByDate ?? null,
            body.taskId ?? null,
            body.urgency,
            body.reason ?? null,
            user.id,
            nowIso,
          ),
      ];

      if (active.roleCode !== 'contractor_owner' && active.roleCode !== 'contractor_manager') {
        const managerIds = await listTenantManagerUserIds(db, active.tenantId);
        const qtyText = (body.requestedQtyMilli / 1000).toLocaleString('en-IN');
        for (const managerId of managerIds) {
          batch.push(
            buildNotificationInsert({
              db,
              tenantId: active.tenantId,
              userId: managerId,
              projectId: body.projectId,
              eventKey: 'material_request_submitted',
              title: `Material request: ${body.materialName}`,
              titleKn: `ಸಾಮಗ್ರಿ ವಿನಂತಿ: ${body.materialName}`,
              body: `${user.displayName} requested ${qtyText} ${body.unit} for ${project.name}.`,
              bodyKn: `${user.displayName} ಅವರು ${project.name} ಸೈಟ್‌ಗೆ ${qtyText} ${body.unit} ಕೇಳಿದ್ದಾರೆ.`,
              entityType: 'project',
              entityId: body.projectId,
              dedupKey: `mreq:${id}:${managerId}`,
              createdAt: nowIso,
            }),
          );
        }
      }

      await executeAtomicBatch(db, batch);
      return c.json(
        { ok: true, request_id: c.get('requestId'), data: { id, status: 'submitted' } },
        201,
      );
    },
  );

  routes.post(
    '/material-requests/:requestId/decide',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const requestId = c.req.param('requestId');
      const body = await parseValidatedJson(c, materialRequestDecisionSchema);

      const existing = await db
        .prepare(
          `SELECT id, status, version FROM material_requests WHERE id = ?1 AND tenant_id = ?2`,
        )
        .bind(requestId, active.tenantId)
        .first<{ id: string; status: string; version: number }>();
      if (!existing) {
        throw new ApiHttpError(404, 'MATERIAL_REQUEST_NOT_FOUND', 'Material request not found.');
      }
      if (existing.version !== body.expectedVersion) {
        throw new ApiHttpError(409, 'VERSION_CONFLICT', 'Material request version mismatch.');
      }

      const nowIso = new Date().toISOString();
      await db
        .prepare(
          `UPDATE material_requests
           SET status = ?1, approved_by = ?2, approved_at = ?3, rejection_reason = ?4, version = ?5, updated_at = ?3
           WHERE id = ?6 AND tenant_id = ?7`,
        )
        .bind(
          body.decision,
          user.id,
          nowIso,
          body.rejectionReason ?? null,
          existing.version + 1,
          requestId,
          active.tenantId,
        )
        .run();

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { id: requestId, status: body.decision },
      });
    },
  );

  // --- 3. Purchase Orders, Supplier Isolation & Partial Deliveries ---
  routes.get(
    '/purchase-orders',
    requireAuth,
    requireTenantRole([
      'contractor_owner',
      'contractor_manager',
      'supervisor_engineer',
      'accountant',
      'supplier',
    ]),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.query('projectId');
      if (projectId && active.roleCode !== 'supplier') {
        await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);
      }

      const conditions = ['po.tenant_id = ?1'];
      const binds: unknown[] = [active.tenantId];
      if (active.roleCode === 'supplier') {
        binds.push(user.id);
        conditions.push(`po.supplier_user_id = ?${binds.length}`);
      } else if (!isTenantWideRole(active.roleCode)) {
        binds.push(user.id);
        conditions.push(
          `EXISTS (SELECT 1 FROM project_memberships pm WHERE pm.tenant_id = po.tenant_id AND pm.project_id = po.project_id AND pm.user_id = ?${binds.length} AND pm.status = 'active')`,
        );
      }
      if (projectId) {
        binds.push(projectId);
        conditions.push(`po.project_id = ?${binds.length}`);
      }

      const pos = await db
        .prepare(
          `SELECT po.*, p.name AS project_name
           FROM purchase_orders po
           JOIN projects p ON p.id = po.project_id AND p.tenant_id = po.tenant_id
           WHERE ${conditions.join(' AND ')}
           ORDER BY po.created_at DESC LIMIT 80`,
        )
        .bind(...binds)
        .all<{ id: string } & Record<string, unknown>>();

      const poIds = (pos.results ?? []).map((p) => p.id);
      const itemsByPo = new Map<string, unknown[]>();
      if (poIds.length > 0) {
        const itemsRes = await db
          .prepare(`SELECT * FROM purchase_order_items WHERE tenant_id = ?1 ORDER BY id ASC`)
          .bind(active.tenantId)
          .all<{ purchase_order_id: string } & Record<string, unknown>>();
        for (const it of itemsRes.results ?? []) {
          const list = itemsByPo.get(it.purchase_order_id) ?? [];
          list.push(it);
          itemsByPo.set(it.purchase_order_id, list);
        }
      }

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          purchaseOrders: (pos.results ?? []).map((p) => ({
            ...p,
            items: itemsByPo.get(p.id) ?? [],
          })),
        },
      });
    },
  );

  routes.post(
    '/purchase-orders',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const body = await parseValidatedJson(c, purchaseOrderCreateSchema);
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, body.projectId);

      const endpoint = '/api/v1/purchase-orders';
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

      let poTotalPaise = 0;
      const computedItems = body.items.map((it) => {
        const sub = mulDivHalfUp(it.orderedQtyMilli, it.unitRatePaise, 1000);
        const tax = mulDivHalfUp(sub, it.taxBps, 10_000);
        const lineTotal = assertSafePaise(sub + tax, 'po_line_total_paise');
        poTotalPaise = assertSafePaise(poTotalPaise + lineTotal, 'po_total_paise');
        return { ...it, lineTotal };
      });

      const cntRow = await db
        .prepare(`SELECT COUNT(*) AS cnt FROM purchase_orders WHERE tenant_id = ?1`)
        .bind(active.tenantId)
        .first<{ cnt: number }>();
      const year = new Date().getUTCFullYear();
      const poNumber = `PO-${year}-${String((cntRow?.cnt ?? 0) + 1).padStart(3, '0')}`;
      const poId = `po_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      const status = body.issueImmediately ? 'issued' : 'draft';

      const responsePayload = {
        ok: true as const,
        request_id: c.get('requestId'),
        data: { id: poId, poNumber, status, totalPaise: poTotalPaise },
      };

      const batch: D1PreparedStatement[] = [
        db
          .prepare(
            `INSERT INTO purchase_orders
             (id, tenant_id, project_id, supplier_user_id, po_number, status, total_paise,
              supplier_name, supplier_phone, expected_delivery_date, terms_text, material_request_id,
              version, created_by, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, 1, ?13, ?14, ?14)`,
          )
          .bind(
            poId,
            active.tenantId,
            body.projectId,
            body.supplierUserId ?? null,
            poNumber,
            status,
            poTotalPaise,
            body.supplierName ?? null,
            body.supplierPhone ?? null,
            body.expectedDeliveryDate ?? null,
            body.termsText ?? null,
            body.materialRequestId ?? null,
            user.id,
            nowIso,
          ),
      ];

      for (const it of computedItems) {
        batch.push(
          db
            .prepare(
              `INSERT INTO purchase_order_items
               (id, tenant_id, purchase_order_id, material_id, description, unit, ordered_qty_milli,
                delivered_qty_milli, unit_rate_paise, tax_bps, line_total_paise, version)
               VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0, ?8, ?9, ?10, 1)`,
            )
            .bind(
              `poi_${crypto.randomUUID()}`,
              active.tenantId,
              poId,
              it.materialId ?? null,
              it.description,
              it.unit,
              it.orderedQtyMilli,
              it.unitRatePaise,
              it.taxBps,
              it.lineTotal,
            ),
        );
      }

      if (body.materialRequestId) {
        batch.push(
          db
            .prepare(
              `UPDATE material_requests SET status = 'fulfilled', updated_at = ?1
               WHERE id = ?2 AND tenant_id = ?3 AND status = 'approved'`,
            )
            .bind(nowIso, body.materialRequestId, active.tenantId),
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
    },
  );

  routes.post(
    '/purchase-orders/:poId/deliveries',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole([
      'contractor_owner',
      'contractor_manager',
      'supervisor_engineer',
      'supplier',
    ]),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const poId = c.req.param('poId');
      const body = await parseValidatedJson(c, materialDeliveryCreateSchema);

      const po = await db
        .prepare(`SELECT * FROM purchase_orders WHERE id = ?1 AND tenant_id = ?2`)
        .bind(poId, active.tenantId)
        .first<{
          id: string;
          project_id: string;
          supplier_user_id: string | null;
          status: string;
        }>();
      if (!po) {
        throw new ApiHttpError(404, 'PURCHASE_ORDER_NOT_FOUND', 'Purchase order not found.');
      }
      if (active.roleCode === 'supplier') {
        if (po.supplier_user_id !== user.id) {
          throw new ApiHttpError(
            403,
            'FORBIDDEN',
            'Suppliers may submit deliveries only on own POs.',
          );
        }
      } else {
        await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, po.project_id);
      }
      if (po.status === 'cancelled' || po.status === 'draft') {
        throw new ApiHttpError(
          409,
          'PO_NOT_RECEIVABLE',
          'Only issued purchase orders can accept deliveries.',
        );
      }

      const endpoint = `/api/v1/purchase-orders/${poId}/deliveries`;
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

      const poItemsRes = await db
        .prepare(
          `SELECT * FROM purchase_order_items WHERE purchase_order_id = ?1 AND tenant_id = ?2`,
        )
        .bind(poId, active.tenantId)
        .all<{
          id: string;
          material_id: string | null;
          ordered_qty_milli: number;
          delivered_qty_milli: number;
          unit_rate_paise: number;
          tax_bps: number;
          version: number;
        }>();
      const poItemMap = new Map((poItemsRes.results ?? []).map((i) => [i.id, i]));

      const isSupplierReport = active.roleCode === 'supplier';
      const verificationStatus = isSupplierReport ? 'supplier_reported' : 'verified';
      const delivId = `mdel_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      const batch: D1PreparedStatement[] = [];
      let acceptedTotalPaise = 0;
      const deliveredDeltaByItem = new Map<string, number>();

      const seenItemIds = new Set<string>();
      for (const reqItem of body.items) {
        if (seenItemIds.has(reqItem.poItemId)) {
          throw new ApiHttpError(
            422,
            'DUPLICATE_PO_ITEM_IN_DELIVERY',
            'Each purchase order line item may appear at most once per delivery entry.',
          );
        }
        seenItemIds.add(reqItem.poItemId);
        const poItem = poItemMap.get(reqItem.poItemId);
        if (!poItem) {
          throw new ApiHttpError(404, 'PO_ITEM_NOT_FOUND', 'Purchase order line item not found.');
        }
        const calc = validatePoDeliveryItem({
          orderedQtyMilli: poItem.ordered_qty_milli,
          alreadyDeliveredQtyMilli: poItem.delivered_qty_milli,
          acceptedQtyMilli: reqItem.acceptedQtyMilli,
          unitRatePaise: poItem.unit_rate_paise,
          taxBps: poItem.tax_bps,
        });
        acceptedTotalPaise = assertSafePaise(
          acceptedTotalPaise + calc.acceptedLineTotalPaise,
          'delivery_total_paise',
        );
        deliveredDeltaByItem.set(poItem.id, reqItem.acceptedQtyMilli);

        if (!isSupplierReport && reqItem.acceptedQtyMilli > 0) {
          batch.push(
            db
              .prepare(
                `UPDATE purchase_order_items
                 SET delivered_qty_milli = delivered_qty_milli + ?1, version = version + 1
                 WHERE id = ?2 AND tenant_id = ?3 AND purchase_order_id = ?4`,
              )
              .bind(reqItem.acceptedQtyMilli, poItem.id, active.tenantId, poId),
          );
          if (poItem.material_id) {
            const matRow = await db
              .prepare(
                `SELECT id, project_id FROM materials WHERE id = ?1 AND tenant_id = ?2 AND status = 'active'`,
              )
              .bind(poItem.material_id, active.tenantId)
              .first<{ id: string; project_id: string }>();
            if (!matRow || matRow.project_id !== po.project_id) {
              throw new ApiHttpError(
                422,
                'MATERIAL_PROJECT_MISMATCH',
                'Referenced material does not belong to this purchase order site.',
              );
            }
            batch.push(
              db
                .prepare(
                  `UPDATE materials
                   SET current_stock_milli = current_stock_milli + ?1, version = version + 1, updated_at = ?2
                   WHERE id = ?3 AND tenant_id = ?4 AND project_id = ?5`,
                )
                .bind(
                  reqItem.acceptedQtyMilli,
                  nowIso,
                  poItem.material_id,
                  active.tenantId,
                  po.project_id,
                ),
              db
                .prepare(
                  `INSERT INTO material_movements
                   (id, tenant_id, project_id, material_id, movement_type, quantity_milli,
                    unit_cost_paise, reference_po_id, notes, recorded_by, created_at)
                   VALUES (?1, ?2, ?3, ?4, 'receipt', ?5, ?6, ?7, ?8, ?9, ?10)`,
                )
                .bind(
                  `mmv_${crypto.randomUUID()}`,
                  active.tenantId,
                  po.project_id,
                  poItem.material_id,
                  reqItem.acceptedQtyMilli,
                  poItem.unit_rate_paise,
                  poId,
                  body.supplierChallanRef
                    ? `Verified PO receipt (${body.supplierChallanRef})`
                    : 'Verified PO receipt',
                  user.id,
                  nowIso,
                ),
            );
          }
        }
      }

      if (!isSupplierReport && body.supplierDeliveryId) {
        const supDeliv = await db
          .prepare(
            `SELECT id, purchase_order_id, verification_status, verified_delivery_id
             FROM material_deliveries WHERE id = ?1 AND tenant_id = ?2`,
          )
          .bind(body.supplierDeliveryId, active.tenantId)
          .first<{
            id: string;
            purchase_order_id: string;
            verification_status: string;
            verified_delivery_id: string | null;
          }>();
        if (!supDeliv || supDeliv.purchase_order_id !== poId) {
          throw new ApiHttpError(
            404,
            'SUPPLIER_DELIVERY_NOT_FOUND',
            'Referenced supplier delivery report was not found for this purchase order.',
          );
        }
        if (supDeliv.verification_status !== 'supplier_reported') {
          throw new ApiHttpError(
            422,
            'INVALID_SUPPLIER_DELIVERY_REF',
            'Only supplier-reported dispatches can be referenced for verification.',
          );
        }
        if (supDeliv.verified_delivery_id) {
          throw new ApiHttpError(
            409,
            'DELIVERY_ALREADY_VERIFIED',
            'This supplier delivery report has already been verified.',
          );
        }
        batch.push(
          db
            .prepare(
              `UPDATE material_deliveries
               SET verified_delivery_id = ?1, verified_by = ?2, verified_at = ?3
               WHERE id = ?4 AND tenant_id = ?5`,
            )
            .bind(delivId, user.id, nowIso, body.supplierDeliveryId, active.tenantId),
        );
      }

      let nextPoStatus = po.status;
      if (!isSupplierReport) {
        const allDelivered = (poItemsRes.results ?? []).every((it) => {
          const added = deliveredDeltaByItem.get(it.id) ?? 0;
          return it.delivered_qty_milli + added >= it.ordered_qty_milli;
        });
        nextPoStatus = allDelivered ? 'delivered' : 'partially_delivered';
        batch.push(
          db
            .prepare(
              `UPDATE purchase_orders SET status = ?1, updated_at = ?2 WHERE id = ?3 AND tenant_id = ?4`,
            )
            .bind(nextPoStatus, nowIso, poId, active.tenantId),
        );
      }

      batch.unshift(
        db
          .prepare(
            `INSERT INTO material_deliveries
             (id, tenant_id, project_id, purchase_order_id, supplier_challan_ref, supplier_invoice_ref,
              delivery_date, verification_status, accepted_total_paise, items_json, notes,
              reported_by, verified_by, verified_at, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)`,
          )
          .bind(
            delivId,
            active.tenantId,
            po.project_id,
            poId,
            body.supplierChallanRef ?? null,
            body.supplierInvoiceRef ?? null,
            body.deliveryDate,
            verificationStatus,
            acceptedTotalPaise,
            JSON.stringify(body.items),
            body.notes ?? null,
            user.id,
            isSupplierReport ? null : user.id,
            isSupplierReport ? null : nowIso,
            nowIso,
          ),
      );

      const responsePayload = {
        ok: true as const,
        request_id: c.get('requestId'),
        data: {
          deliveryId: delivId,
          verificationStatus,
          poStatus: nextPoStatus,
          acceptedTotalPaise,
        },
      };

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

  // --- 4. Inter-Site Material Transfers ---
  routes.post(
    '/material-transfers',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const body = await parseValidatedJson(c, materialTransferCreateSchema);

      if (body.fromProjectId === body.toProjectId) {
        throw new ApiHttpError(
          400,
          'SAME_PROJECT_TRANSFER',
          'Source and target sites must differ.',
        );
      }
      await Promise.all([
        verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, body.fromProjectId),
        verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, body.toProjectId),
      ]);

      const endpoint = '/api/v1/material-transfers';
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

      const srcMat = await db
        .prepare(`SELECT * FROM materials WHERE id = ?1 AND tenant_id = ?2 AND project_id = ?3`)
        .bind(body.fromMaterialId, active.tenantId, body.fromProjectId)
        .first<{
          id: string;
          name: string;
          name_kn: string | null;
          category: string;
          unit: string;
          current_stock_milli: number;
          standard_unit_cost_paise: number;
        }>();
      if (!srcMat) {
        throw new ApiHttpError(404, 'MATERIAL_NOT_FOUND', 'Source site material not found.');
      }

      // Check stock sufficiency atomically + domain check
      applyMaterialMovementDelta({
        currentStockMilli: srcMat.current_stock_milli,
        movementType: 'issue',
        quantityMilli: body.quantityMilli,
      });

      const dstExisting = await db
        .prepare(
          `SELECT id FROM materials WHERE tenant_id = ?1 AND project_id = ?2 AND name = ?3 AND unit = ?4`,
        )
        .bind(active.tenantId, body.toProjectId, srcMat.name, srcMat.unit)
        .first<{ id: string }>();

      const dstMatId = dstExisting?.id ?? `mat_${crypto.randomUUID()}`;
      const transferId = `mtr_${crypto.randomUUID()}`;
      const outMovId = `mmv_${crypto.randomUUID()}`;
      const inMovId = `mmv_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();

      const batch: D1PreparedStatement[] = [
        db
          .prepare(
            `UPDATE materials
             SET current_stock_milli = current_stock_milli - ?1, version = version + 1, updated_at = ?2
             WHERE id = ?3 AND tenant_id = ?4`,
          )
          .bind(body.quantityMilli, nowIso, srcMat.id, active.tenantId),
      ];

      if (dstExisting) {
        batch.push(
          db
            .prepare(
              `UPDATE materials
               SET current_stock_milli = current_stock_milli + ?1, version = version + 1, updated_at = ?2
               WHERE id = ?3 AND tenant_id = ?4`,
            )
            .bind(body.quantityMilli, nowIso, dstMatId, active.tenantId),
        );
      } else {
        batch.push(
          db
            .prepare(
              `INSERT INTO materials
               (id, tenant_id, project_id, name, name_kn, category, unit, estimated_qty_milli,
                current_stock_milli, standard_unit_cost_paise, low_stock_threshold_milli, status,
                version, created_at, updated_at)
               VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0, ?8, ?9, 0, 'active', 1, ?10, ?10)`,
            )
            .bind(
              dstMatId,
              active.tenantId,
              body.toProjectId,
              srcMat.name,
              srcMat.name_kn,
              srcMat.category,
              srcMat.unit,
              body.quantityMilli,
              srcMat.standard_unit_cost_paise,
              nowIso,
            ),
        );
      }

      batch.push(
        db
          .prepare(
            `INSERT INTO material_transfers
             (id, tenant_id, from_project_id, to_project_id, from_material_id, to_material_id,
              material_name, unit, quantity_milli, unit_cost_paise, status, out_movement_id,
              in_movement_id, notes, initiated_by, received_by, received_at, version, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'received', ?11, ?12, ?13, ?14, ?14, ?15, 1, ?15, ?15)`,
          )
          .bind(
            transferId,
            active.tenantId,
            body.fromProjectId,
            body.toProjectId,
            srcMat.id,
            dstMatId,
            srcMat.name,
            srcMat.unit,
            body.quantityMilli,
            srcMat.standard_unit_cost_paise,
            outMovId,
            inMovId,
            body.notes ?? null,
            user.id,
            nowIso,
          ),
        db
          .prepare(
            `INSERT INTO material_movements
             (id, tenant_id, project_id, material_id, movement_type, quantity_milli, unit_cost_paise,
              reference_transfer_id, notes, recorded_by, created_at)
             VALUES (?1, ?2, ?3, ?4, 'issue', ?5, ?6, ?7, 'Inter-site transfer out', ?8, ?9)`,
          )
          .bind(
            outMovId,
            active.tenantId,
            body.fromProjectId,
            srcMat.id,
            body.quantityMilli,
            srcMat.standard_unit_cost_paise,
            transferId,
            user.id,
            nowIso,
          ),
        db
          .prepare(
            `INSERT INTO material_movements
             (id, tenant_id, project_id, material_id, movement_type, quantity_milli, unit_cost_paise,
              reference_transfer_id, notes, recorded_by, created_at)
             VALUES (?1, ?2, ?3, ?4, 'receipt', ?5, ?6, ?7, 'Inter-site transfer in', ?8, ?9)`,
          )
          .bind(
            inMovId,
            active.tenantId,
            body.toProjectId,
            dstMatId,
            body.quantityMilli,
            srcMat.standard_unit_cost_paise,
            transferId,
            user.id,
            nowIso,
          ),
      );

      const responsePayload = {
        ok: true as const,
        request_id: c.get('requestId'),
        data: { transferId, fromMaterialId: srcMat.id, toMaterialId: dstMatId },
      };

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

  // --- 5. MaterialPulse Financial Reconciliation (PO Commitments, Verified Receipts, Supplier Payables) ---
  routes.get(
    '/projects/:projectId/materials/reconciliation',
    requireAuth,
    requireTenantRole(['contractor_owner', 'contractor_manager', 'accountant']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);

      const [poAgg, delivAgg, expAgg, trAgg] = await Promise.all([
        db
          .prepare(
            `SELECT COALESCE(SUM(total_paise), 0) AS committed_paise
             FROM purchase_orders
             WHERE tenant_id = ?1 AND project_id = ?2 AND status IN ('issued','partially_delivered','delivered')`,
          )
          .bind(active.tenantId, projectId)
          .first<{ committed_paise: number }>(),
        db
          .prepare(
            `SELECT COALESCE(SUM(accepted_total_paise), 0) AS verified_receipt_paise
             FROM material_deliveries
             WHERE tenant_id = ?1 AND project_id = ?2 AND verification_status = 'verified'`,
          )
          .bind(active.tenantId, projectId)
          .first<{ verified_receipt_paise: number }>(),
        db
          .prepare(
            `SELECT COALESCE(SUM(total_paise), 0) AS total_paid_paise
             FROM expenses
             WHERE tenant_id = ?1 AND project_id = ?2
               AND approval_status = 'confirmed' AND payment_state = 'paid'
               AND category IN ('cement','steel','sand','aggregates','bricks_blocks','electrical_materials','plumbing_materials','centring','material')`,
          )
          .bind(active.tenantId, projectId)
          .first<{ total_paid_paise: number }>(),
        db
          .prepare(
            `SELECT COUNT(*) AS transfer_count
             FROM material_transfers
             WHERE tenant_id = ?1 AND (from_project_id = ?2 OR to_project_id = ?2)`,
          )
          .bind(active.tenantId, projectId)
          .first<{ transfer_count: number }>(),
      ]);

      const poCommittedPaise = Number(poAgg?.committed_paise ?? 0);
      const verifiedReceiptValuePaise = Number(delivAgg?.verified_receipt_paise ?? 0);
      const remainingPoCommitmentPaise = Math.max(0, poCommittedPaise - verifiedReceiptValuePaise);
      const confirmedSupplierPaidPaise = Number(expAgg?.total_paid_paise ?? 0);
      const outstandingSupplierPayablePaise = Math.max(
        0,
        verifiedReceiptValuePaise - confirmedSupplierPaidPaise,
      );

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          projectId,
          poCommittedPaise,
          verifiedReceiptValuePaise,
          remainingPoCommitmentPaise,
          confirmedSupplierPaidPaise,
          outstandingSupplierPayablePaise,
          interSiteTransferCount: Number(trAgg?.transfer_count ?? 0),
        },
      });
    },
  );

  return routes;
}
