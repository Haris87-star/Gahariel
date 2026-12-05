import { Hono } from 'hono';
import {
  buildGenuineXlsx,
  buildSafeCsv,
  buildStoreZip,
  compareCompatibleMaterialPrices,
  detectPotentialDuplicatePurchase,
  formatInrFromPaise,
  normalizeMaterialKey,
  sanitizeExportFilename,
  validatePurchaseBillArithmetic,
} from '@nirmaan/domain';
import {
  billIntelligenceDuplicateCheckSchema,
  billIntelligenceRecordSchema,
  universalExportRequestSchema,
  type TenantRole,
} from '@nirmaan/schemas';
import { ApiHttpError, buildAuditInsert, executeAtomicBatch, requireDb } from '../lib/d1.js';
import { assertTenantWriteEntitled } from '../lib/entitlement-service.js';
import {
  buildIdempotencyInsert,
  resolveIdempotency,
  verifyProjectAccess,
} from '../lib/phase3-helpers.js';
import { checkAndIncrementRateLimit } from '../lib/security-events.js';
import { parseValidatedJson } from '../lib/validation.js';
import { requireAuth, requireCsrf, requireTenantRole } from '../middleware/auth.js';
import type { AppEnv } from '../types.js';

const BILL_WRITE_ROLES: TenantRole[] = [
  'contractor_owner',
  'contractor_manager',
  'supervisor_engineer',
];
const ACCOUNT_READ_ROLES: TenantRole[] = ['contractor_owner', 'contractor_manager', 'accountant'];
const EXPORT_ALLOWED_ROLES: TenantRole[] = [
  'contractor_owner',
  'contractor_manager',
  'accountant',
  'supervisor_engineer',
  'customer',
  'worker_subcontractor',
  'supplier',
];

function resolvePeriodDates(
  period: string,
  startDate?: string,
  endDate?: string,
): {
  start: string;
  end: string;
} {
  const today = new Date().toISOString().slice(0, 10);
  if (period === 'custom' && startDate && endDate) {
    return { start: startDate, end: endDate };
  }
  if (period === 'daily') return { start: today, end: today };
  const now = new Date();
  if (period === 'weekly' || period === 'saturday') {
    const s = new Date(now.getTime() - 6 * 86_400_000).toISOString().slice(0, 10);
    return { start: s, end: today };
  }
  if (period === 'monthly') {
    return { start: `${today.slice(0, 7)}-01`, end: today };
  }
  if (period === 'quarterly') {
    const s = new Date(now.getTime() - 89 * 86_400_000).toISOString().slice(0, 10);
    return { start: s, end: today };
  }
  if (period === 'yearly') {
    return { start: `${today.slice(0, 4)}-01-01`, end: today };
  }
  return { start: '1970-01-01', end: '2099-12-31' };
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function strCol(row: Record<string, unknown>, key: string): string {
  const v = row[key];
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return '';
}

export function createPhase9BillsExportsRoutes(): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  // 1. Duplicate Purchase Warning Probe (does not block genuinely separate purchases)
  router.post(
    '/purchases/bill-intelligence/check-duplicate',
    requireAuth,
    requireCsrf,
    requireTenantRole(BILL_WRITE_ROLES),
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const active = c.get('activeMembership')!;
      const body = await parseValidatedJson(c, billIntelligenceDuplicateCheckSchema);

      const rows = await db
        .prepare(
          `SELECT id, supplier_id, purchase_date, total_amount_paise, bill_number, bill_content_sha256
           FROM supplier_purchases
           WHERE tenant_id = ? AND supplier_id = ? AND status != 'cancelled'
           ORDER BY created_at DESC LIMIT 100`,
        )
        .bind(active.tenantId, body.supplierId)
        .all<{
          id: string;
          supplier_id: string;
          purchase_date: string;
          total_amount_paise: number;
          bill_number: string | null;
          bill_content_sha256: string | null;
        }>();

      const dup = detectPotentialDuplicatePurchase(
        {
          supplierId: body.supplierId,
          purchaseDate: body.purchaseDate,
          totalAmountPaise: body.totalAmountPaise,
          billNumber: body.billNumber ?? null,
          billContentSha256: body.billContentSha256 ?? null,
        },
        (rows.results ?? []).map((r) => ({
          id: r.id,
          supplierId: r.supplier_id,
          purchaseDate: r.purchase_date,
          totalAmountPaise: r.total_amount_paise,
          billNumber: r.bill_number,
          billContentSha256: r.bill_content_sha256,
        })),
      );

      return c.json({ ok: true, request_id: c.get('requestId'), data: dup });
    },
  );

  // 2. Record Verified Purchase Across 4 Pathways (single authoritative ledger effect)
  router.post(
    '/purchases/bill-intelligence/record',
    requireAuth,
    requireCsrf,
    requireTenantRole(BILL_WRITE_ROLES),
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const body = await parseValidatedJson(c, billIntelligenceRecordSchema);
      const nowIso = new Date().toISOString();

      await assertTenantWriteEntitled(db, {
        tenantId: active.tenantId,
        userId: user.id,
        route: '/api/v1/purchases/bill-intelligence/record',
        nowIso,
      });

      if (body.recordingPathway === 'future_bill_scan') {
        throw new ApiHttpError(
          503,
          'OCR_DISABLED_DEFERRED',
          'Automated bill OCR scanning is disabled under the ₹0 infrastructure policy. Use manual or voice-assisted entry.',
          {
            messageKn: 'ಸ್ವಯಂಚಾಲಿತ ಬಿಲ್ ಸ್ಕ್ಯಾನಿಂಗ್ ನಿಷ್ಕ್ರಿಯಗೊಂಡಿದೆ. ದಯವಿಟ್ಟು ಕೈಯಾರೆ ಅಥವಾ ಧ್ವನಿ ನಮೂದು ಬಳಸಿ.',
          },
        );
      }

      if (
        body.recordingPathway === 'shopkeeper_assisted_voice' &&
        !body.shopkeeperConsentRecorded
      ) {
        throw new ApiHttpError(
          422,
          'SHOPKEEPER_CONSENT_REQUIRED',
          'Shopkeeper verbal consent must be recorded before saving shopkeeper-assisted voice entry.',
        );
      }

      const endpoint = '/api/v1/purchases/bill-intelligence/record';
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
      const sup = await db
        .prepare(
          `SELECT id, display_name FROM suppliers WHERE id = ? AND tenant_id = ? AND status = 'active'`,
        )
        .bind(body.supplierId, active.tenantId)
        .first<{ id: string; display_name: string }>();
      if (!sup) {
        throw new ApiHttpError(404, 'SUPPLIER_NOT_FOUND', 'Active supplier not found.');
      }

      const calc = validatePurchaseBillArithmetic({
        items: body.items.map((it) => ({
          materialName: it.materialName,
          ...(it.specification !== undefined ? { specification: it.specification } : {}),
          unit: it.unit,
          quantityMilli: it.quantityMilli,
          unitRatePaise: it.unitRatePaise,
        })),
        isTotalOnlyBreakdown: body.isTotalOnlyBreakdown,
        discountPaise: body.discountPaise,
        transportPaise: body.transportPaise,
        taxPaise: body.taxPaise,
        totalAmountPaise: body.totalAmountPaise,
        paidAtPurchasePaise: body.paidAtPurchasePaise,
      });

      const existingRows = await db
        .prepare(
          `SELECT id, supplier_id, purchase_date, total_amount_paise, bill_number, bill_content_sha256
           FROM supplier_purchases
           WHERE tenant_id = ? AND supplier_id = ? AND status != 'cancelled'
           ORDER BY created_at DESC LIMIT 100`,
        )
        .bind(active.tenantId, body.supplierId)
        .all<{
          id: string;
          supplier_id: string;
          purchase_date: string;
          total_amount_paise: number;
          bill_number: string | null;
          bill_content_sha256: string | null;
        }>();

      const dupCheck = detectPotentialDuplicatePurchase(
        {
          supplierId: body.supplierId,
          purchaseDate: body.purchaseDate,
          totalAmountPaise: body.totalAmountPaise,
          billNumber: body.billNumber ?? null,
          billContentSha256: body.billContentSha256 ?? null,
        },
        (existingRows.results ?? []).map((r) => ({
          id: r.id,
          supplierId: r.supplier_id,
          purchaseDate: r.purchase_date,
          totalAmountPaise: r.total_amount_paise,
          billNumber: r.bill_number,
          billContentSha256: r.bill_content_sha256,
        })),
      );

      if (dupCheck.hasPossibleDuplicate && !body.acknowledgePossibleDuplicate) {
        return c.json({
          ok: true,
          request_id: c.get('requestId'),
          data: {
            requires_duplicate_confirmation: true,
            duplicate_warning: dupCheck,
          },
        });
      }

      const purchaseId = `spu_${crypto.randomUUID()}`;
      const status =
        body.paidAtPurchasePaise === body.totalAmountPaise
          ? 'settled'
          : body.paidAtPurchasePaise > 0
            ? 'partially_paid'
            : 'open';

      const responseBody = {
        ok: true,
        request_id: c.get('requestId'),
        data: {
          id: purchaseId,
          supplier_id: body.supplierId,
          supplier_name: sup.display_name,
          recording_pathway: body.recordingPathway,
          total_amount_paise: body.totalAmountPaise,
          paid_at_purchase_paise: body.paidAtPurchasePaise,
          outstanding_paise: body.totalAmountPaise - body.paidAtPurchasePaise,
          is_total_only_breakdown: calc.isTotalOnlyBreakdown,
          status,
          bill_attachment_status: body.billMediaAssetId ? 'deferred_on_device' : 'none',
        },
      };

      const stmts: D1PreparedStatement[] = [
        db
          .prepare(
            `INSERT INTO supplier_purchases (
              id, tenant_id, project_id, supplier_id, purchase_date, due_date,
              total_amount_paise, paid_at_purchase_paise, status, description,
              recording_pathway, bill_number, discount_paise, transport_paise, tax_paise,
              is_total_only_breakdown, bill_content_sha256, bill_media_asset_id,
              shopkeeper_consent_recorded, created_by, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            purchaseId,
            active.tenantId,
            body.projectId,
            body.supplierId,
            body.purchaseDate,
            body.dueDate ?? null,
            body.totalAmountPaise,
            body.paidAtPurchasePaise,
            status,
            body.description,
            body.recordingPathway,
            body.billNumber ?? null,
            body.discountPaise,
            body.transportPaise,
            body.taxPaise,
            calc.isTotalOnlyBreakdown ? 1 : 0,
            body.billContentSha256 ?? null,
            body.billMediaAssetId ?? null,
            body.shopkeeperConsentRecorded ? 1 : 0,
            user.id,
            nowIso,
            nowIso,
          ),
      ];

      for (let i = 0; i < body.items.length; i += 1) {
        const it = body.items[i]!;
        const lineTotal = calc.lineTotalsPaise[i]!;
        const nameNorm = normalizeMaterialKey(it.materialName);
        const specNorm = normalizeMaterialKey(it.specification ?? '');
        stmts.push(
          db
            .prepare(
              `INSERT INTO supplier_purchase_items (
                id, tenant_id, purchase_id, material_name, material_name_norm, specification,
                unit, quantity_milli, unit_rate_paise, line_total_paise, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            )
            .bind(
              `spi_${crypto.randomUUID()}`,
              active.tenantId,
              purchaseId,
              it.materialName,
              nameNorm,
              it.specification ?? null,
              it.unit,
              it.quantityMilli,
              it.unitRatePaise,
              lineTotal,
              nowIso,
            ),
          db
            .prepare(
              `INSERT INTO material_price_history (
                id, tenant_id, supplier_id, purchase_id, material_name_norm, specification_norm,
                unit, unit_rate_paise, recorded_date, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            )
            .bind(
              `mph_${crypto.randomUUID()}`,
              active.tenantId,
              body.supplierId,
              purchaseId,
              nameNorm,
              specNorm,
              it.unit,
              it.unitRatePaise,
              body.purchaseDate,
              nowIso,
            ),
        );
      }

      stmts.push(
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'BILL_INTELLIGENCE_PURCHASE_RECORDED',
          entityType: 'supplier_purchase',
          entityId: purchaseId,
          correlationId: c.get('requestId'),
          details: {
            pathway: body.recordingPathway,
            totalAmountPaise: body.totalAmountPaise,
            paidAtPurchasePaise: body.paidAtPurchasePaise,
            isTotalOnlyBreakdown: calc.isTotalOnlyBreakdown,
          },
          createdAt: nowIso,
        }),
      );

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

  // 3. Compatible Historical Material Price Comparison (never invents market prices)
  router.get(
    '/purchases/price-history',
    requireAuth,
    requireTenantRole([...ACCOUNT_READ_ROLES, 'supervisor_engineer']),
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const active = c.get('activeMembership')!;
      const materialName = (c.req.query('materialName') ?? '').trim();
      const specification = (c.req.query('specification') ?? '').trim();
      const unit = (c.req.query('unit') ?? '').trim();
      if (!materialName || !unit) {
        throw new ApiHttpError(400, 'VALIDATION_ERROR', 'materialName and unit are required.');
      }

      const nameNorm = normalizeMaterialKey(materialName);
      const specNorm = normalizeMaterialKey(specification);
      const rows = await db
        .prepare(
          `SELECT material_name_norm, specification_norm, unit, unit_rate_paise, recorded_date
           FROM material_price_history
           WHERE tenant_id = ? AND material_name_norm = ? AND specification_norm = ?
           ORDER BY recorded_date DESC LIMIT 100`,
        )
        .bind(active.tenantId, nameNorm, specNorm)
        .all<{
          material_name_norm: string;
          specification_norm: string;
          unit: string;
          unit_rate_paise: number;
          recorded_date: string;
        }>();

      const comparison = compareCompatibleMaterialPrices(
        { materialName, specification, unit },
        (rows.results ?? []).map((r) => ({
          materialNameNorm: r.material_name_norm,
          specificationNorm: r.specification_norm,
          unit: r.unit,
          unitRatePaise: r.unit_rate_paise,
          recordedDate: r.recorded_date,
        })),
      );

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { comparison, records: rows.results ?? [] },
      });
    },
  );

  // 4. Extended Saturday Business Accounts Report (permitted even after expiry; read-only)
  router.get(
    '/accounts/saturday-report',
    requireAuth,
    requireTenantRole(ACCOUNT_READ_ROLES),
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const active = c.get('activeMembership')!;
      const period = c.req.query('period') ?? 'weekly';
      const siteId = c.req.query('siteId')?.trim() || null;
      const supplierId = c.req.query('supplierId')?.trim() || null;
      const { start, end } = resolvePeriodDates(
        period,
        c.req.query('startDate'),
        c.req.query('endDate'),
      );

      const purConditions = [
        'sp.tenant_id = ?1',
        'sp.purchase_date >= ?2',
        'sp.purchase_date <= ?3',
      ];
      const purBinds: unknown[] = [active.tenantId, start, end];
      if (siteId) {
        purConditions.push(`sp.project_id = ?${String(purBinds.length + 1)}`);
        purBinds.push(siteId);
      }
      if (supplierId) {
        purConditions.push(`sp.supplier_id = ?${String(purBinds.length + 1)}`);
        purBinds.push(supplierId);
      }

      const [
        openingRow,
        purchaseTotalsRow,
        paymentTotalsRow,
        purchasesRes,
        paymentsRes,
        wagesRes,
        receiptsRes,
        expensesRes,
      ] = await Promise.all([
        db
          .prepare(
            `SELECT
               COALESCE(SUM(total_amount_paise - paid_at_purchase_paise - credit_note_paise), 0) AS opening_due
             FROM supplier_purchases
             WHERE tenant_id = ?1 AND purchase_date < ?2 AND status != 'cancelled'
               AND (?3 IS NULL OR project_id = ?3)
               AND (?4 IS NULL OR supplier_id = ?4)`,
          )
          .bind(active.tenantId, start, siteId ?? null, supplierId ?? null)
          .first<{ opening_due: number }>(),
        db
          .prepare(
            `SELECT
               COUNT(*) AS total_count,
               COALESCE(SUM(sp.total_amount_paise - sp.credit_note_paise), 0) AS new_purchases_net_paise,
               COALESCE(SUM(sp.paid_at_purchase_paise), 0) AS paid_at_purchase_paise
             FROM supplier_purchases sp
             WHERE ${purConditions.join(' AND ')}`,
          )
          .bind(...purBinds)
          .first<{
            total_count: number;
            new_purchases_net_paise: number;
            paid_at_purchase_paise: number;
          }>(),
        db
          .prepare(
            `SELECT COALESCE(SUM(amount_paise), 0) AS subsequent_payments_paise
             FROM supplier_payments
             WHERE tenant_id = ?1 AND payment_date >= ?2 AND payment_date <= ?3 AND status = 'confirmed'
               AND (?4 IS NULL OR project_id = ?4)
               AND (?5 IS NULL OR supplier_id = ?5)`,
          )
          .bind(active.tenantId, start, end, siteId ?? null, supplierId ?? null)
          .first<{ subsequent_payments_paise: number }>(),
        db
          .prepare(
            `SELECT sp.id, sp.project_id, sp.supplier_id, s.display_name AS supplier_name,
                    sp.purchase_date, sp.bill_number, sp.total_amount_paise, sp.paid_at_purchase_paise,
                    sp.credit_note_paise, sp.is_total_only_breakdown, sp.recording_pathway,
                    sp.bill_media_asset_id, sp.document_origin, sp.status, sp.description
             FROM supplier_purchases sp
             INNER JOIN suppliers s ON s.id = sp.supplier_id AND s.tenant_id = sp.tenant_id
             WHERE ${purConditions.join(' AND ')}
             ORDER BY sp.purchase_date DESC LIMIT 200`,
          )
          .bind(...purBinds)
          .all(),
        db
          .prepare(
            `SELECT id, supplier_id, payment_date, amount_paise, payment_kind, status
             FROM supplier_payments
             WHERE tenant_id = ?1 AND payment_date >= ?2 AND payment_date <= ?3 AND status = 'confirmed'
               AND (?4 IS NULL OR project_id = ?4)
               AND (?5 IS NULL OR supplier_id = ?5)
             ORDER BY payment_date DESC LIMIT 200`,
          )
          .bind(active.tenantId, start, end, siteId ?? null, supplierId ?? null)
          .all(),
        db
          .prepare(
            `SELECT id, project_id, worker_id, entry_type, amount_paise, entry_date
             FROM wage_ledgers
             WHERE tenant_id = ?1 AND entry_date >= ?2 AND entry_date <= ?3
               AND (?4 IS NULL OR project_id = ?4)
             ORDER BY entry_date DESC LIMIT 200`,
          )
          .bind(active.tenantId, start, end, siteId ?? null)
          .all(),
        db
          .prepare(
            `SELECT id, project_id, amount_paise, method, status, received_at
             FROM payment_transactions
             WHERE tenant_id = ?1 AND received_at >= ?2 AND received_at <= ?3
               AND (?4 IS NULL OR project_id = ?4)
             ORDER BY received_at DESC LIMIT 200`,
          )
          .bind(active.tenantId, start, end, siteId ?? null)
          .all(),
        db
          .prepare(
            `SELECT id, project_id, category, total_paise, expense_date, approval_status
             FROM expenses
             WHERE tenant_id = ?1 AND expense_date >= ?2 AND expense_date <= ?3 AND approval_status = 'confirmed'
               AND (?4 IS NULL OR project_id = ?4)
             ORDER BY expense_date DESC LIMIT 200`,
          )
          .bind(active.tenantId, start, end, siteId ?? null)
          .all(),
      ]);

      const purchases = purchasesRes.results ?? [];
      const totalPurchasesCount = Number(purchaseTotalsRow?.total_count ?? purchases.length);
      const newPurchasesPaise = Number(purchaseTotalsRow?.new_purchases_net_paise ?? 0);
      const paidAtPurchasePaise = Number(purchaseTotalsRow?.paid_at_purchase_paise ?? 0);
      const subsequentPaymentsPaise = Number(paymentTotalsRow?.subsequent_payments_paise ?? 0);
      const openingSupplierDuePaise = Number(openingRow?.opening_due ?? 0);
      const closingSupplierDuePaise =
        openingSupplierDuePaise + newPurchasesPaise - paidAtPurchasePaise - subsequentPaymentsPaise;

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          period: { kind: period, start_date: start, end_date: end },
          auto_settled: false,
          attachment_storage_status: 'deferred_on_device',
          total_purchases_count: totalPurchasesCount,
          has_more_purchases: totalPurchasesCount > purchases.length,
          balances: {
            opening_supplier_due_paise: openingSupplierDuePaise,
            new_purchases_net_paise: newPurchasesPaise,
            payments_paise: paidAtPurchasePaise + subsequentPaymentsPaise,
            closing_supplier_due_paise: closingSupplierDuePaise,
          },
          purchases: purchases.map((p) => ({
            ...p,
            outstanding_paise:
              Number(p['total_amount_paise'] ?? 0) -
              Number(p['paid_at_purchase_paise'] ?? 0) -
              Number(p['credit_note_paise'] ?? 0),
            document_origin:
              p['bill_media_asset_id'] || p['bill_number']
                ? 'original_supplier_bill_deferred_on_device'
                : 'gahariel_generated_purchase_summary',
          })),
          supplier_payments: paymentsRes.results ?? [],
          worker_ledger_entries: wagesRes.results ?? [],
          customer_receipts: receiptsRes.results ?? [],
          expenses: expensesRes.results ?? [],
        },
      });
    },
  );

  // 5. Gahariel Data Freedom — Centralized Universal Document & Export Centre
  // Permitted even after subscription expiry (read-only portability; zero export fees).
  router.post(
    '/exports/generate',
    requireAuth,
    requireCsrf,
    requireTenantRole(EXPORT_ALLOWED_ROLES),
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      c.header('Vary', 'Origin, Cookie');
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const body = await parseValidatedJson(c, universalExportRequestSchema);

      const rl = await checkAndIncrementRateLimit(
        db,
        `doc_export:${active.tenantId}:${user.id}`,
        20,
        300,
      );
      if (!rl.allowed) {
        c.header('Retry-After', String(rl.retryAfterSeconds));
        throw new ApiHttpError(429, 'RATE_LIMIT_EXCEEDED', 'Too many export requests.');
      }

      // Enforce strict role scoping (no worker/customer/supplier exporting full contractor ledgers)
      const isBusinessLedgerCategory =
        body.category === 'saturday_accounts' ||
        body.category === 'supplier_statement' ||
        body.category === 'purchase_bill' ||
        body.category === 'profitguard' ||
        body.category === 'full_business_bundle';
      if (
        isBusinessLedgerCategory &&
        active.roleCode !== 'contractor_owner' &&
        active.roleCode !== 'contractor_manager' &&
        active.roleCode !== 'accountant'
      ) {
        throw new ApiHttpError(
          403,
          'EXPORT_ROLE_FORBIDDEN',
          'Your workspace role is not permitted to export internal business ledgers.',
        );
      }

      if (body.projectId) {
        await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, body.projectId);
      }

      const { start, end } = resolvePeriodDates(body.period, body.startDate, body.endDate);
      const nowIso = new Date().toISOString();

      // Fetch bounded, tenant-scoped authoritative records + exact counts (no silent truncation)
      const [purchasesRes, expensesRes, paymentsRes, wagesRes, contractsRes, countsRow] =
        await Promise.all([
          db
            .prepare(
              `SELECT sp.id, sp.purchase_date, s.display_name AS supplier_name, sp.bill_number,
                      sp.bill_media_asset_id, sp.document_origin,
                      sp.total_amount_paise, sp.paid_at_purchase_paise, sp.credit_note_paise,
                      sp.recording_pathway, sp.is_total_only_breakdown, sp.status, sp.description
               FROM supplier_purchases sp
               INNER JOIN suppliers s ON s.id = sp.supplier_id AND s.tenant_id = sp.tenant_id
               WHERE sp.tenant_id = ?1 AND sp.purchase_date >= ?2 AND sp.purchase_date <= ?3
                 AND (?4 IS NULL OR sp.project_id = ?4)
                 AND (?5 IS NULL OR sp.supplier_id = ?5)
               ORDER BY sp.purchase_date DESC LIMIT ?6 OFFSET ?7`,
            )
            .bind(
              active.tenantId,
              start,
              end,
              body.projectId ?? null,
              body.supplierId ?? null,
              body.limit,
              body.offset,
            )
            .all<Record<string, unknown>>(),
          isBusinessLedgerCategory || body.category === 'worker_settlements'
            ? db
                .prepare(
                  `SELECT id, project_id, category, description, total_paise, expense_date, approval_status
                   FROM expenses
                   WHERE tenant_id = ?1 AND expense_date >= ?2 AND expense_date <= ?3
                     AND (?4 IS NULL OR project_id = ?4)
                   ORDER BY expense_date DESC LIMIT ?5 OFFSET ?6`,
                )
                .bind(active.tenantId, start, end, body.projectId ?? null, body.limit, body.offset)
                .all<Record<string, unknown>>()
            : Promise.resolve({ results: [] }),
          db
            .prepare(
              `SELECT id, project_id, direction, method, status, amount_paise, received_at
               FROM payment_transactions
               WHERE tenant_id = ?1 AND received_at >= ?2 AND received_at <= ?3
                 AND (?4 IS NULL OR project_id = ?4)
               ORDER BY received_at DESC LIMIT ?5 OFFSET ?6`,
            )
            .bind(active.tenantId, start, end, body.projectId ?? null, body.limit, body.offset)
            .all<Record<string, unknown>>(),
          active.roleCode === 'worker_subcontractor'
            ? db
                .prepare(
                  `SELECT id, project_id, entry_type, amount_paise, entry_date
                   FROM wage_ledgers
                   WHERE tenant_id = ?1 AND worker_user_id = ?2 AND entry_date >= ?3 AND entry_date <= ?4
                   ORDER BY entry_date DESC LIMIT ?5 OFFSET ?6`,
                )
                .bind(active.tenantId, user.id, start, end, body.limit, body.offset)
                .all<Record<string, unknown>>()
            : isBusinessLedgerCategory || body.category === 'worker_settlements'
              ? db
                  .prepare(
                    `SELECT id, project_id, worker_id, entry_type, amount_paise, entry_date
                     FROM wage_ledgers
                     WHERE tenant_id = ?1 AND entry_date >= ?2 AND entry_date <= ?3
                       AND (?4 IS NULL OR worker_id = ?4)
                     ORDER BY entry_date DESC LIMIT ?5 OFFSET ?6`,
                  )
                  .bind(active.tenantId, start, end, body.workerId ?? null, body.limit, body.offset)
                  .all<Record<string, unknown>>()
              : Promise.resolve({ results: [] }),
          db
            .prepare(
              `SELECT id, contract_number, title, contract_stage, agreed_amount_paise, created_at
               FROM contracts
               WHERE tenant_id = ?1 AND (?2 IS NULL OR project_id = ?2)
               ORDER BY created_at DESC LIMIT ?3 OFFSET ?4`,
            )
            .bind(active.tenantId, body.projectId ?? null, body.limit, body.offset)
            .all<Record<string, unknown>>(),
          db
            .prepare(
              `SELECT
                 (SELECT COUNT(*) FROM supplier_purchases sp WHERE sp.tenant_id = ?1 AND sp.purchase_date >= ?2 AND sp.purchase_date <= ?3 AND (?4 IS NULL OR sp.project_id = ?4) AND (?5 IS NULL OR sp.supplier_id = ?5)) AS pur_cnt,
                 (SELECT COUNT(*) FROM expenses WHERE tenant_id = ?1 AND expense_date >= ?2 AND expense_date <= ?3 AND (?4 IS NULL OR project_id = ?4)) AS exp_cnt,
                 (SELECT COUNT(*) FROM payment_transactions WHERE tenant_id = ?1 AND received_at >= ?2 AND received_at <= ?3 AND (?4 IS NULL OR project_id = ?4)) AS pay_cnt,
                 (SELECT COUNT(*) FROM contracts WHERE tenant_id = ?1 AND (?4 IS NULL OR project_id = ?4)) AS con_cnt`,
            )
            .bind(active.tenantId, start, end, body.projectId ?? null, body.supplierId ?? null)
            .first<{ pur_cnt: number; exp_cnt: number; pay_cnt: number; con_cnt: number }>(),
        ]);

      const purchases = (purchasesRes.results ?? []).map((p): Record<string, unknown> => ({
        ...p,
        document_origin:
          p['bill_media_asset_id'] || p['bill_number']
            ? 'original_supplier_bill_deferred_on_device'
            : 'gahariel_generated_purchase_summary',
      }));
      const expenses = expensesRes.results ?? [];
      const payments = paymentsRes.results ?? [];
      const wages = wagesRes.results ?? [];
      const contracts = contractsRes.results ?? [];
      const totalRecords =
        purchases.length + expenses.length + payments.length + wages.length + contracts.length;
      const maxAvailablePerTable = Math.max(
        Number(countsRow?.pur_cnt ?? 0),
        Number(countsRow?.exp_cnt ?? 0),
        Number(countsRow?.pay_cnt ?? 0),
        Number(countsRow?.con_cnt ?? 0),
      );
      const totalAvailableRecords =
        Number(countsRow?.pur_cnt ?? 0) +
        Number(countsRow?.exp_cnt ?? 0) +
        Number(countsRow?.pay_cnt ?? 0) +
        Number(countsRow?.con_cnt ?? 0);
      const hasMore = body.offset + body.limit < maxAvailablePerTable;
      const nextOffset = hasMore ? body.offset + body.limit : null;

      const headers =
        body.locale === 'kn'
          ? ['ವರ್ಗ', 'ದಿನಾಂಕ', 'ಪಕ್ಷ / ವಿವರ', 'ಮೊತ್ತ (INR)', 'ಸ್ಥಿತಿ', 'ಮೂಲ']
          : [
              'Category',
              'Date',
              'Party / Description',
              'Amount (INR)',
              'Status',
              'Document Origin',
            ];

      const flatRows: Array<Array<string | number>> = [
        ...purchases.map((p) => [
          'Purchase',
          strCol(p, 'purchase_date'),
          `${strCol(p, 'supplier_name')} — ${strCol(p, 'description')}`,
          formatInrFromPaise(Number(p['total_amount_paise'] ?? 0)),
          strCol(p, 'status'),
          p['bill_media_asset_id'] || p['bill_number']
            ? 'Supplier-Issued Bill (Photo deferred on device)'
            : 'Gahariel Generated Purchase Summary',
        ]),
        ...expenses.map((e) => [
          'Expense',
          strCol(e, 'expense_date'),
          `${strCol(e, 'category')}: ${strCol(e, 'description')}`,
          formatInrFromPaise(Number(e['total_paise'] ?? 0)),
          strCol(e, 'approval_status'),
          'Gahariel Ledger',
        ]),
        ...payments.map((pt) => [
          'Customer Receipt',
          strCol(pt, 'received_at'),
          `${strCol(pt, 'direction')} (${strCol(pt, 'method')})`,
          formatInrFromPaise(Number(pt['amount_paise'] ?? 0)),
          strCol(pt, 'status'),
          'Gahariel Ledger',
        ]),
        ...wages.map((w) => [
          'Worker Ledger',
          strCol(w, 'entry_date'),
          strCol(w, 'entry_type'),
          formatInrFromPaise(Number(w['amount_paise'] ?? 0)),
          'recorded',
          'Gahariel LabourTrack',
        ]),
        ...contracts.map((ct) => [
          'Contract',
          strCol(ct, 'created_at').slice(0, 10),
          `${strCol(ct, 'contract_number')} — ${strCol(ct, 'title')}`,
          formatInrFromPaise(Number(ct['agreed_amount_paise'] ?? 0)),
          strCol(ct, 'contract_stage'),
          'Gahariel Issued Contract Snapshot',
        ]),
      ];

      const paginationHeaders: Record<string, string> = {
        'X-Export-Total-Count': String(totalAvailableRecords),
        'X-Export-Returned-Count': String(totalRecords),
        'X-Export-Has-More': String(hasMore),
        ...(nextOffset !== null ? { 'X-Export-Next-Offset': String(nextOffset) } : {}),
      };

      const baseFilename = sanitizeExportFilename(`gahariel-${body.category}-${start}-to-${end}`);

      const auditExport = async (bytes: number) => {
        const expId = `expa_${crypto.randomUUID()}`;
        await executeAtomicBatch(db, [
          db
            .prepare(
              `INSERT INTO document_export_audit_logs (
                id, tenant_id, user_id, export_category, export_format, period_kind,
                filters_json, record_count, byte_size, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            )
            .bind(
              expId,
              active.tenantId,
              user.id,
              body.category,
              body.format,
              body.period,
              JSON.stringify({ start, end, projectId: body.projectId ?? null }),
              totalRecords,
              bytes,
              nowIso,
            ),
          buildAuditInsert(db, {
            tenantId: active.tenantId,
            actorUserId: user.id,
            actorRole: active.roleCode,
            action: 'DATA_FREEDOM_EXPORT_GENERATED',
            entityType: 'document_export',
            entityId: expId,
            correlationId: c.get('requestId'),
            details: { category: body.category, format: body.format, recordCount: totalRecords },
            createdAt: nowIso,
          }),
        ]);
      };

      if (body.format === 'csv') {
        const csv = buildSafeCsv(headers, flatRows);
        const bytes = new TextEncoder().encode(csv);
        const byteSize = bytes.byteLength;
        await auditExport(byteSize);
        return new Response(bytes, {
          status: 200,
          headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': `attachment; filename="${baseFilename}.csv"`,
            'Cache-Control': 'no-store, private',
            Vary: 'Origin, Cookie',
            ...paginationHeaders,
          },
        });
      }

      if (body.format === 'xlsx') {
        const xlsxBytes = buildGenuineXlsx('Gahariel Export', headers, flatRows);
        const byteSize = xlsxBytes.byteLength;
        await auditExport(byteSize);
        return new Response(new Uint8Array(xlsxBytes), {
          status: 200,
          headers: {
            'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition': `attachment; filename="${baseFilename}.xlsx"`,
            'Cache-Control': 'no-store, private',
            Vary: 'Origin, Cookie',
            ...paginationHeaders,
          },
        });
      }

      if (body.format === 'zip') {
        const enc = new TextEncoder();
        const csvBytes = enc.encode(buildSafeCsv(headers, flatRows));
        const manifestBytes = enc.encode(
          JSON.stringify(
            {
              brand: 'Gahariel',
              generated_at: nowIso,
              period: { start, end },
              attachment_note:
                'Cloud media storage is deferred; original bill photographs remain on the recording device only.',
              record_count: totalRecords,
              purchases_index: purchases,
            },
            null,
            2,
          ),
        );
        const zipBytes = buildStoreZip([
          { path: `${baseFilename}/manifest-index.json`, data: manifestBytes },
          { path: `${baseFilename}/records.csv`, data: csvBytes },
        ]);
        const byteSize = zipBytes.byteLength;
        await auditExport(byteSize);
        return new Response(new Uint8Array(zipBytes), {
          status: 200,
          headers: {
            'Content-Type': 'application/zip',
            'Content-Disposition': `attachment; filename="${baseFilename}.zip"`,
            'Cache-Control': 'no-store, private',
            Vary: 'Origin, Cookie',
            ...paginationHeaders,
          },
        });
      }

      if (body.format === 'print_html') {
        const rowsHtml = flatRows
          .map(
            (r) => `<tr>${r.map((cell) => `<td>${escapeHtml(String(cell))}</td>`).join('')}</tr>`,
          )
          .join('');
        const html = `<!doctype html><html lang="${body.locale}"><head><meta charset="utf-8"><title>${escapeHtml(active.tenantName)} — Gahariel Report</title><style>body{font-family:sans-serif;padding:24px;color:#101113}table{width:100%;border-collapse:collapse;margin-top:16px}th,td{border:1px solid #ccc;padding:8px;text-align:left;font-size:12px}th{background:#f1ede6}@media print{@page{margin:16mm}}</style></head><body><h1>${escapeHtml(active.tenantName)} — Gahariel (${escapeHtml(body.category)})</h1><p>Period: ${escapeHtml(start)} to ${escapeHtml(end)} · Generated: ${escapeHtml(nowIso)}</p><table><thead><tr>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead><tbody>${rowsHtml}</tbody></table></body></html>`;
        const bytes = new TextEncoder().encode(html);
        const byteSize = bytes.byteLength;
        await auditExport(byteSize);
        return new Response(bytes, {
          status: 200,
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Content-Disposition': `attachment; filename="${baseFilename}.html"`,
            'Cache-Control': 'no-store, private',
            Vary: 'Origin, Cookie',
            ...paginationHeaders,
          },
        });
      }

      // Structured JSON export
      const jsonPayload = {
        brand: 'Gahariel',
        business_name: active.tenantName,
        category: body.category,
        period: { kind: body.period, start, end },
        generated_at: nowIso,
        attachment_storage_status: 'deferred_on_device',
        pagination: {
          limit: body.limit,
          offset: body.offset,
          returned_count: totalRecords,
          total_count: totalAvailableRecords,
          has_more: hasMore,
          next_offset: nextOffset,
        },
        data: { purchases, expenses, payments, wages, contracts },
      };
      const byteSize = JSON.stringify(jsonPayload).length;
      await auditExport(byteSize);
      return c.json({ ok: true, request_id: c.get('requestId'), data: jsonPayload });
    },
  );

  return router;
}
