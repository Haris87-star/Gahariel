import { Hono } from 'hono';
import {
  contractCreateSchema,
  contractIssueOrAgreeSchema,
  contractUpdateDraftSchema,
  quotationCreateSchema,
  quotationUpdateDraftSchema,
} from '@gahariel/schemas';
import { calculateQuotationTotals } from '@gahariel/domain';
import { sha256Hex } from '../lib/crypto.js';
import { ApiHttpError, buildAuditInsert, executeAtomicBatch, requireDb } from '../lib/d1.js';
import { buildNotificationInsert, listProjectCustomerUserIds } from '../lib/notifications.js';
import {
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

interface QuotationRow {
  id: string;
  tenant_id: string;
  project_id: string;
  customer_id: string | null;
  quote_number: string;
  revision_number: number;
  parent_quotation_id: string | null;
  status: string;
  issue_date: string | null;
  valid_until: string | null;
  work_description: string | null;
  labour_charges_paise: number;
  material_charges_paise: number;
  subcontract_charges_paise: number;
  discount_paise: number;
  tax_mode: 'none' | 'exclusive_flat' | 'exclusive_itemized';
  tax_bps: number;
  subtotal_paise: number;
  tax_paise: number;
  total_paise: number;
  terms_exclusions: string | null;
  payment_schedule_json: string;
  notes: string | null;
  issued_at: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}

interface QuotationItemRow {
  id: string;
  sort_order: number;
  category: string;
  description: string;
  description_kn: string | null;
  unit: string;
  quantity_milli: number;
  unit_rate_paise: number;
  estimated_cost_rate_paise: number;
  tax_bps: number;
  line_subtotal_paise: number;
  line_tax_paise: number;
  line_total_paise: number;
}

function mapQuotationDto(
  q: QuotationRow,
  items: readonly QuotationItemRow[],
  includeInternalCost: boolean,
) {
  let estimatedInternalCostPaise =
    q.labour_charges_paise + q.material_charges_paise + q.subcontract_charges_paise;

  const mappedItems = items.map((item) => {
    const base = {
      id: item.id,
      sortOrder: item.sort_order,
      category: item.category,
      description: item.description,
      descriptionKn: item.description_kn,
      unit: item.unit,
      quantityMilli: item.quantity_milli,
      unitRatePaise: item.unit_rate_paise,
      taxBps: item.tax_bps,
      lineSubtotalPaise: item.line_subtotal_paise,
      lineTaxPaise: item.line_tax_paise,
      lineTotalPaise: item.line_total_paise,
    };
    if (!includeInternalCost) {
      return base;
    }
    const lineCost = Math.round((item.quantity_milli * item.estimated_cost_rate_paise) / 1000);
    estimatedInternalCostPaise += lineCost;
    return { ...base, estimatedCostRatePaise: item.estimated_cost_rate_paise };
  });

  const baseDto = {
    id: q.id,
    projectId: q.project_id,
    customerId: q.customer_id,
    quoteNumber: q.quote_number,
    revisionNumber: q.revision_number,
    parentQuotationId: q.parent_quotation_id,
    status: q.status,
    issueDate: q.issue_date,
    validUntil: q.valid_until,
    workDescription: q.work_description,
    labourChargesPaise: q.labour_charges_paise,
    materialChargesPaise: q.material_charges_paise,
    subcontractChargesPaise: q.subcontract_charges_paise,
    discountPaise: q.discount_paise,
    taxMode: q.tax_mode,
    taxBps: q.tax_bps,
    subtotalPaise: q.subtotal_paise,
    taxPaise: q.tax_paise,
    totalPaise: q.total_paise,
    termsExclusions: q.terms_exclusions,
    paymentSchedule: JSON.parse(q.payment_schedule_json || '[]') as unknown[],
    notes: q.notes,
    issuedAt: q.issued_at,
    version: q.version,
    createdAt: q.created_at,
    updatedAt: q.updated_at,
    items: mappedItems,
  };

  return includeInternalCost ? { ...baseDto, estimatedInternalCostPaise } : baseDto;
}

export function createPhase3QuotesContractsRoutes(): Hono<AppEnv> {
  const routes = new Hono<AppEnv>();

  // --- 1. Quote Intelligence ---
  routes.get(
    '/quotations',
    requireAuth,
    requireTenantRole(['contractor_owner', 'contractor_manager', 'accountant', 'customer']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const { limit, offset } = parsePagination(c);
      const projectId = c.req.query('projectId')?.trim() || null;
      const status = c.req.query('status')?.trim() || null;

      if (projectId) {
        await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);
      }

      const conditions = ['q.tenant_id = ?1'];
      const binds: unknown[] = [active.tenantId];

      if (!isTenantWideRole(active.roleCode)) {
        // Customer restricted strictly to assigned projects & non-draft quotations
        binds.push(user.id);
        conditions.push(
          `EXISTS (SELECT 1 FROM project_memberships pm WHERE pm.tenant_id = q.tenant_id AND pm.project_id = q.project_id AND pm.user_id = ?${binds.length} AND pm.status = 'active')`,
        );
        conditions.push(`q.status <> 'draft'`);
      }

      if (projectId) {
        binds.push(projectId);
        conditions.push(`q.project_id = ?${binds.length}`);
      }
      if (status) {
        binds.push(status);
        conditions.push(`q.status = ?${binds.length}`);
      }

      const rows = await db
        .prepare(
          `SELECT q.*, p.name AS project_name, c.display_name AS customer_name
           FROM quotations q
           JOIN projects p ON p.id = q.project_id AND p.tenant_id = q.tenant_id
           LEFT JOIN customers c ON c.id = q.customer_id AND c.tenant_id = q.tenant_id
           WHERE ${conditions.join(' AND ')}
           ORDER BY q.updated_at DESC
           LIMIT ?${binds.length + 1} OFFSET ?${binds.length + 2}`,
        )
        .bind(...binds, limit, offset)
        .all<QuotationRow & { project_name: string; customer_name: string | null }>();

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          quotations: (rows.results ?? []).map((q) => ({
            id: q.id,
            projectId: q.project_id,
            projectName: q.project_name,
            customerId: q.customer_id,
            customerName: q.customer_name,
            quoteNumber: q.quote_number,
            revisionNumber: q.revision_number,
            status: q.status,
            issueDate: q.issue_date,
            validUntil: q.valid_until,
            subtotalPaise: q.subtotal_paise,
            taxPaise: q.tax_paise,
            totalPaise: q.total_paise,
            version: q.version,
            updatedAt: q.updated_at,
          })),
          pagination: { limit, offset },
        },
      });
    },
  );

  routes.post(
    '/projects/:projectId/quotations',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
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
      const body = await parseValidatedJson(c, quotationCreateSchema);

      const resolvedCustomerId = body.customerId ?? project.customer_id ?? null;
      if (resolvedCustomerId) {
        await verifyCustomerInTenant(db, active.tenantId, resolvedCustomerId);
      }

      const calc = calculateQuotationTotals({
        items: body.items.map((item) => ({
          quantityMilli: item.quantityMilli,
          unitRatePaise: item.unitRatePaise,
          estimatedCostRatePaise: item.estimatedCostRatePaise,
          taxBps: item.taxBps,
        })),
        labourChargesPaise: body.labourChargesPaise,
        materialChargesPaise: body.materialChargesPaise,
        subcontractChargesPaise: body.subcontractChargesPaise,
        discountPaise: body.discountPaise,
        taxMode: body.taxMode,
        taxBps: body.taxBps,
      });

      const quoteId = `qt_${crypto.randomUUID()}`;
      const countRow = await db
        .prepare(`SELECT COUNT(*) AS cnt FROM quotations WHERE tenant_id = ?1`)
        .bind(active.tenantId)
        .first<{ cnt: number }>();
      const year = new Date().getUTCFullYear();
      const quoteNumber =
        body.quoteNumber ?? `QT-${year}-${String((countRow?.cnt ?? 0) + 1).padStart(3, '0')}`;
      const nowIso = new Date().toISOString();
      const issueDate =
        body.issueDate ??
        new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

      const itemStatements = body.items.map((item, idx) => {
        const lineCalc = calc.lines[idx]!;
        return db
          .prepare(
            `INSERT INTO quotation_items
             (id, tenant_id, quotation_id, sort_order, category, description, description_kn, unit,
              quantity_milli, unit_rate_paise, estimated_cost_rate_paise, tax_bps,
              line_subtotal_paise, line_tax_paise, line_total_paise)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)`,
          )
          .bind(
            `qti_${crypto.randomUUID()}`,
            active.tenantId,
            quoteId,
            idx + 1,
            item.category,
            item.description,
            item.descriptionKn ?? null,
            item.unit,
            item.quantityMilli,
            item.unitRatePaise,
            item.estimatedCostRatePaise,
            item.taxBps,
            lineCalc.lineSubtotalPaise,
            lineCalc.lineTaxPaise,
            lineCalc.lineTotalPaise,
          );
      });

      await executeAtomicBatch(db, [
        db
          .prepare(
            `INSERT INTO quotations
             (id, tenant_id, project_id, customer_id, quote_number, revision_number, status,
              issue_date, valid_until, work_description, labour_charges_paise, material_charges_paise,
              subcontract_charges_paise, discount_paise, tax_mode, tax_bps, subtotal_paise, tax_paise,
              total_paise, terms_exclusions, payment_schedule_json, notes, version, created_by, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, 1, 'draft', ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, 1, ?21, ?22, ?22)`,
          )
          .bind(
            quoteId,
            active.tenantId,
            projectId,
            resolvedCustomerId,
            quoteNumber,
            issueDate,
            body.validUntil ?? null,
            body.workDescription,
            body.labourChargesPaise,
            body.materialChargesPaise,
            body.subcontractChargesPaise,
            calc.discountPaise,
            body.taxMode,
            body.taxBps,
            calc.subtotalPaise,
            calc.taxPaise,
            calc.totalPaise,
            body.termsExclusions ?? null,
            JSON.stringify(body.paymentSchedule),
            body.notes ?? null,
            user.id,
            nowIso,
          ),
        ...itemStatements,
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'QUOTATION_CREATED',
          entityType: 'quotation',
          entityId: quoteId,
          correlationId: c.get('requestId'),
          details: { projectId, quoteNumber, revisionNumber: 1, totalPaise: calc.totalPaise },
          createdAt: nowIso,
        }),
      ]);

      return c.json(
        {
          ok: true,
          request_id: c.get('requestId'),
          data: {
            quotation: {
              id: quoteId,
              projectId,
              customerId: resolvedCustomerId,
              quoteNumber,
              revisionNumber: 1,
              status: 'draft',
              subtotalPaise: calc.subtotalPaise,
              taxPaise: calc.taxPaise,
              totalPaise: calc.totalPaise,
              estimatedInternalCostPaise: calc.estimatedInternalCostPaise,
              version: 1,
            },
          },
        },
        201,
      );
    },
  );

  routes.get(
    '/quotations/:quoteId',
    requireAuth,
    requireTenantRole(['contractor_owner', 'contractor_manager', 'accountant', 'customer']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const quoteId = c.req.param('quoteId');

      const quote = await db
        .prepare(`SELECT * FROM quotations WHERE id = ?1 AND tenant_id = ?2`)
        .bind(quoteId, active.tenantId)
        .first<QuotationRow>();

      if (!quote) {
        throw new ApiHttpError(404, 'QUOTATION_NOT_FOUND', 'Quotation not found.');
      }

      const project = await verifyProjectAccess(
        db,
        active.tenantId,
        user.id,
        active.roleCode,
        quote.project_id,
      );
      const includeInternalCost = isTenantWideRole(active.roleCode);
      if (!includeInternalCost && quote.status === 'draft') {
        throw new ApiHttpError(
          403,
          'QUOTATION_DRAFT_PRIVATE',
          'Draft quotations are visible only to the contractor business.',
        );
      }

      const [itemsRes, tenantRow, customerRow, revisionsRes] = await Promise.all([
        db
          .prepare(
            `SELECT id, sort_order, category, description, description_kn, unit, quantity_milli,
                    unit_rate_paise, estimated_cost_rate_paise, tax_bps, line_subtotal_paise,
                    line_tax_paise, line_total_paise
             FROM quotation_items WHERE tenant_id = ?1 AND quotation_id = ?2 ORDER BY sort_order ASC`,
          )
          .bind(active.tenantId, quoteId)
          .all<QuotationItemRow>(),
        db
          .prepare(`SELECT name, legal_name, city, state, gstin FROM tenants WHERE id = ?1`)
          .bind(active.tenantId)
          .first<{
            name: string;
            legal_name: string | null;
            city: string;
            state: string;
            gstin: string | null;
          }>(),
        quote.customer_id
          ? db
              .prepare(
                `SELECT id, display_name, phone, email, address, city FROM customers WHERE id = ?1 AND tenant_id = ?2`,
              )
              .bind(quote.customer_id, active.tenantId)
              .first<{
                id: string;
                display_name: string;
                phone: string | null;
                email: string | null;
                address: string | null;
                city: string;
              }>()
          : Promise.resolve(null),
        db
          .prepare(
            `SELECT id, revision_number, status, total_paise, created_at
             FROM quotations
             WHERE tenant_id = ?1 AND quote_number = ?2
             ORDER BY revision_number DESC`,
          )
          .bind(active.tenantId, quote.quote_number)
          .all<{
            id: string;
            revision_number: number;
            status: string;
            total_paise: number;
            created_at: string;
          }>(),
      ]);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          quotation: mapQuotationDto(quote, itemsRes.results ?? [], includeInternalCost),
          business: tenantRow
            ? {
                name: tenantRow.name,
                legalName: tenantRow.legal_name,
                city: tenantRow.city,
                state: tenantRow.state,
                gstin: tenantRow.gstin,
              }
            : null,
          project: {
            id: project.id,
            code: project.code,
            name: project.name,
            siteAddress: project.site_address,
            city: project.city,
          },
          customer: customerRow
            ? {
                id: customerRow.id,
                displayName: customerRow.display_name,
                phone: customerRow.phone,
                email: customerRow.email,
                address: customerRow.address,
                city: customerRow.city,
              }
            : null,
          revisions: (revisionsRes.results ?? []).map((rev) => ({
            id: rev.id,
            revisionNumber: rev.revision_number,
            status: rev.status,
            totalPaise: rev.total_paise,
            createdAt: rev.created_at,
          })),
        },
      });
    },
  );

  routes.patch(
    '/quotations/:quoteId',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const quoteId = c.req.param('quoteId');
      const body = await parseValidatedJson(c, quotationUpdateDraftSchema);

      const existing = await db
        .prepare(`SELECT * FROM quotations WHERE id = ?1 AND tenant_id = ?2`)
        .bind(quoteId, active.tenantId)
        .first<QuotationRow>();
      if (!existing) {
        throw new ApiHttpError(404, 'QUOTATION_NOT_FOUND', 'Quotation not found.');
      }
      if (existing.status !== 'draft') {
        throw new ApiHttpError(
          409,
          'QUOTATION_IMMUTABLE',
          'Issued or closed quotations cannot be overwritten. Create a new revision instead.',
        );
      }

      if (body.customerId) {
        await verifyCustomerInTenant(db, active.tenantId, body.customerId);
      }

      const existingItemsRes = await db
        .prepare(
          `SELECT * FROM quotation_items WHERE tenant_id = ?1 AND quotation_id = ?2 ORDER BY sort_order ASC`,
        )
        .bind(active.tenantId, quoteId)
        .all<QuotationItemRow>();
      const effectiveItems =
        body.items ??
        (existingItemsRes.results ?? []).map((item) => ({
          category: item.category,
          description: item.description,
          ...(item.description_kn ? { descriptionKn: item.description_kn } : {}),
          unit: item.unit,
          quantityMilli: item.quantity_milli,
          unitRatePaise: item.unit_rate_paise,
          estimatedCostRatePaise: item.estimated_cost_rate_paise,
          taxBps: item.tax_bps,
        }));

      const nextLabour = body.labourChargesPaise ?? existing.labour_charges_paise;
      const nextMaterial = body.materialChargesPaise ?? existing.material_charges_paise;
      const nextSubcontract = body.subcontractChargesPaise ?? existing.subcontract_charges_paise;
      const nextDiscount = body.discountPaise ?? existing.discount_paise;
      const nextTaxMode = body.taxMode ?? existing.tax_mode;
      const nextTaxBps = body.taxBps ?? existing.tax_bps;

      const calc = calculateQuotationTotals({
        items: effectiveItems.map((i) => ({
          quantityMilli: i.quantityMilli,
          unitRatePaise: i.unitRatePaise,
          estimatedCostRatePaise: i.estimatedCostRatePaise,
          taxBps: i.taxBps,
        })),
        labourChargesPaise: nextLabour,
        materialChargesPaise: nextMaterial,
        subcontractChargesPaise: nextSubcontract,
        discountPaise: nextDiscount,
        taxMode: nextTaxMode,
        taxBps: nextTaxBps,
      });

      const nowIso = new Date().toISOString();
      const nextVersion = body.expectedVersion + 1;

      const batch: D1PreparedStatement[] = [
        db
          .prepare(
            `INSERT INTO entity_version_locks (entity_type, entity_id, version_number, locked_at)
             VALUES ('quotation', ?1, ?2, ?3)`,
          )
          .bind(quoteId, nextVersion, nowIso),
        db
          .prepare(
            `UPDATE quotations
             SET customer_id = ?1, issue_date = ?2, valid_until = ?3, work_description = ?4,
                 labour_charges_paise = ?5, material_charges_paise = ?6, subcontract_charges_paise = ?7,
                 discount_paise = ?8, tax_mode = ?9, tax_bps = ?10, subtotal_paise = ?11, tax_paise = ?12,
                 total_paise = ?13, terms_exclusions = ?14, payment_schedule_json = ?15, notes = ?16,
                 version = ?17, updated_at = ?18
             WHERE id = ?19 AND tenant_id = ?20 AND version = ?21`,
          )
          .bind(
            body.customerId !== undefined ? body.customerId : existing.customer_id,
            body.issueDate ?? existing.issue_date,
            body.validUntil !== undefined ? body.validUntil : existing.valid_until,
            body.workDescription ?? existing.work_description,
            nextLabour,
            nextMaterial,
            nextSubcontract,
            calc.discountPaise,
            nextTaxMode,
            nextTaxBps,
            calc.subtotalPaise,
            calc.taxPaise,
            calc.totalPaise,
            body.termsExclusions !== undefined ? body.termsExclusions : existing.terms_exclusions,
            body.paymentSchedule
              ? JSON.stringify(body.paymentSchedule)
              : existing.payment_schedule_json,
            body.notes !== undefined ? body.notes : existing.notes,
            nextVersion,
            nowIso,
            quoteId,
            active.tenantId,
            body.expectedVersion,
          ),
      ];

      if (body.items) {
        batch.push(
          db
            .prepare(`DELETE FROM quotation_items WHERE tenant_id = ?1 AND quotation_id = ?2`)
            .bind(active.tenantId, quoteId),
        );
        body.items.forEach((item, idx) => {
          const lineCalc = calc.lines[idx]!;
          batch.push(
            db
              .prepare(
                `INSERT INTO quotation_items
                 (id, tenant_id, quotation_id, sort_order, category, description, description_kn, unit,
                  quantity_milli, unit_rate_paise, estimated_cost_rate_paise, tax_bps,
                  line_subtotal_paise, line_tax_paise, line_total_paise)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)`,
              )
              .bind(
                `qti_${crypto.randomUUID()}`,
                active.tenantId,
                quoteId,
                idx + 1,
                item.category,
                item.description,
                item.descriptionKn ?? null,
                item.unit,
                item.quantityMilli,
                item.unitRatePaise,
                item.estimatedCostRatePaise,
                item.taxBps,
                lineCalc.lineSubtotalPaise,
                lineCalc.lineTaxPaise,
                lineCalc.lineTotalPaise,
              ),
          );
        });
      }

      batch.push(
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'QUOTATION_DRAFT_UPDATED',
          entityType: 'quotation',
          entityId: quoteId,
          correlationId: c.get('requestId'),
          details: { nextVersion, totalPaise: calc.totalPaise },
          createdAt: nowIso,
        }),
      );

      await executeAtomicBatch(db, batch);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          quotationId: quoteId,
          version: nextVersion,
          subtotalPaise: calc.subtotalPaise,
          taxPaise: calc.taxPaise,
          totalPaise: calc.totalPaise,
        },
      });
    },
  );

  routes.post(
    '/quotations/:quoteId/send',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const quoteId = c.req.param('quoteId');

      const existing = await db
        .prepare(
          `SELECT id, project_id, quote_number, revision_number, status, version
           FROM quotations WHERE id = ?1 AND tenant_id = ?2`,
        )
        .bind(quoteId, active.tenantId)
        .first<{
          id: string;
          project_id: string;
          quote_number: string;
          revision_number: number;
          status: string;
          version: number;
        }>();

      if (!existing) {
        throw new ApiHttpError(404, 'QUOTATION_NOT_FOUND', 'Quotation not found.');
      }
      if (existing.status !== 'draft') {
        throw new ApiHttpError(
          409,
          'QUOTATION_ALREADY_ISSUED',
          'Only draft quotations can be issued.',
        );
      }

      const nowIso = new Date().toISOString();
      const nextVersion = existing.version + 1;
      const customerUserIds = await listProjectCustomerUserIds(
        db,
        active.tenantId,
        existing.project_id,
      );
      await executeAtomicBatch(db, [
        db
          .prepare(
            `INSERT INTO entity_version_locks (entity_type, entity_id, version_number, locked_at)
             VALUES ('quotation', ?1, ?2, ?3)`,
          )
          .bind(quoteId, nextVersion, nowIso),
        db
          .prepare(
            `UPDATE quotations
             SET status = 'sent', issued_at = ?1, version = ?2, updated_at = ?1
             WHERE id = ?3 AND tenant_id = ?4 AND version = ?5`,
          )
          .bind(nowIso, nextVersion, quoteId, active.tenantId, existing.version),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'QUOTATION_ISSUED',
          entityType: 'quotation',
          entityId: quoteId,
          correlationId: c.get('requestId'),
          createdAt: nowIso,
        }),
        ...customerUserIds.map((custUid) =>
          buildNotificationInsert({
            db,
            tenantId: active.tenantId,
            userId: custUid,
            projectId: existing.project_id,
            eventKey: 'quotation.issued',
            title: `Quotation ${existing.quote_number} issued`,
            titleKn: `ಕೊಟೇಷನ್ ${existing.quote_number} ಕಳುಹಿಸಲಾಗಿದೆ`,
            body: `Review revision ${existing.revision_number} and confirm or request changes.`,
            bodyKn: `ಆವೃತ್ತಿ ${existing.revision_number} ಪರಿಶೀಲಿಸಿ ಒಪ್ಪಿಗೆ ನೀಡಿ ಅಥವಾ ಸ್ಪಷ್ಟನೆ ಕೇಳಿ.`,
            entityType: 'quotation',
            entityId: quoteId,
            dedupKey: `qt_iss_${quoteId}_v${nextVersion}`,
            createdAt: nowIso,
          }),
        ),
      ]);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { quotationId: quoteId, status: 'sent', version: nextVersion, issuedAt: nowIso },
      });
    },
  );

  routes.post(
    '/quotations/:quoteId/revise',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const quoteId = c.req.param('quoteId');

      const sourceQuote = await db
        .prepare(`SELECT * FROM quotations WHERE id = ?1 AND tenant_id = ?2`)
        .bind(quoteId, active.tenantId)
        .first<QuotationRow>();
      if (!sourceQuote) {
        throw new ApiHttpError(404, 'QUOTATION_NOT_FOUND', 'Quotation not found.');
      }

      const maxRevRow = await db
        .prepare(
          `SELECT COALESCE(MAX(revision_number), 0) AS max_rev
           FROM quotations WHERE tenant_id = ?1 AND quote_number = ?2`,
        )
        .bind(active.tenantId, sourceQuote.quote_number)
        .first<{ max_rev: number }>();

      const sourceItems = await db
        .prepare(
          `SELECT * FROM quotation_items WHERE tenant_id = ?1 AND quotation_id = ?2 ORDER BY sort_order ASC`,
        )
        .bind(active.tenantId, quoteId)
        .all<QuotationItemRow>();

      const newQuoteId = `qt_${crypto.randomUUID()}`;
      const nextRevision = (maxRevRow?.max_rev ?? sourceQuote.revision_number) + 1;
      const nowIso = new Date().toISOString();
      const nextOldVersion = sourceQuote.version + 1;

      const batch: D1PreparedStatement[] = [];
      if (sourceQuote.status === 'sent' || sourceQuote.status === 'draft') {
        batch.push(
          db
            .prepare(
              `INSERT INTO entity_version_locks (entity_type, entity_id, version_number, locked_at)
               VALUES ('quotation', ?1, ?2, ?3)`,
            )
            .bind(sourceQuote.id, nextOldVersion, nowIso),
          db
            .prepare(
              `UPDATE quotations SET status = 'superseded', version = ?1, updated_at = ?2
               WHERE id = ?3 AND tenant_id = ?4 AND version = ?5`,
            )
            .bind(nextOldVersion, nowIso, sourceQuote.id, active.tenantId, sourceQuote.version),
        );
      }

      batch.push(
        db
          .prepare(
            `INSERT INTO quotations
             (id, tenant_id, project_id, customer_id, quote_number, revision_number, parent_quotation_id,
              status, issue_date, valid_until, work_description, labour_charges_paise, material_charges_paise,
              subcontract_charges_paise, discount_paise, tax_mode, tax_bps, subtotal_paise, tax_paise,
              total_paise, terms_exclusions, payment_schedule_json, notes, version, created_by, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'draft', ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, 1, ?23, ?24, ?24)`,
          )
          .bind(
            newQuoteId,
            active.tenantId,
            sourceQuote.project_id,
            sourceQuote.customer_id,
            sourceQuote.quote_number,
            nextRevision,
            sourceQuote.id,
            sourceQuote.issue_date,
            sourceQuote.valid_until,
            sourceQuote.work_description,
            sourceQuote.labour_charges_paise,
            sourceQuote.material_charges_paise,
            sourceQuote.subcontract_charges_paise,
            sourceQuote.discount_paise,
            sourceQuote.tax_mode,
            sourceQuote.tax_bps,
            sourceQuote.subtotal_paise,
            sourceQuote.tax_paise,
            sourceQuote.total_paise,
            sourceQuote.terms_exclusions,
            sourceQuote.payment_schedule_json,
            sourceQuote.notes,
            user.id,
            nowIso,
          ),
        ...(sourceItems.results ?? []).map((item) =>
          db
            .prepare(
              `INSERT INTO quotation_items
               (id, tenant_id, quotation_id, sort_order, category, description, description_kn, unit,
                quantity_milli, unit_rate_paise, estimated_cost_rate_paise, tax_bps,
                line_subtotal_paise, line_tax_paise, line_total_paise)
               VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)`,
            )
            .bind(
              `qti_${crypto.randomUUID()}`,
              active.tenantId,
              newQuoteId,
              item.sort_order,
              item.category,
              item.description,
              item.description_kn,
              item.unit,
              item.quantity_milli,
              item.unit_rate_paise,
              item.estimated_cost_rate_paise,
              item.tax_bps,
              item.line_subtotal_paise,
              item.line_tax_paise,
              item.line_total_paise,
            ),
        ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'QUOTATION_REVISION_CREATED',
          entityType: 'quotation',
          entityId: newQuoteId,
          correlationId: c.get('requestId'),
          details: {
            quoteNumber: sourceQuote.quote_number,
            revisionNumber: nextRevision,
            parentQuotationId: sourceQuote.id,
          },
          createdAt: nowIso,
        }),
      );

      await executeAtomicBatch(db, batch);

      return c.json(
        {
          ok: true,
          request_id: c.get('requestId'),
          data: {
            quotationId: newQuoteId,
            quoteNumber: sourceQuote.quote_number,
            revisionNumber: nextRevision,
            status: 'draft',
          },
        },
        201,
      );
    },
  );

  // --- 2. SmartContract v1 (Draft, Issue & Append-Only Versions) ---
  routes.get(
    '/contracts',
    requireAuth,
    requireTenantRole([
      'contractor_owner',
      'contractor_manager',
      'accountant',
      'supervisor_engineer',
      'customer',
    ]),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const { limit, offset } = parsePagination(c);
      const projectId = c.req.query('projectId')?.trim() || null;

      if (projectId) {
        await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);
      }

      const conditions = ['ct.tenant_id = ?1'];
      const binds: unknown[] = [active.tenantId];

      if (!isTenantWideRole(active.roleCode)) {
        binds.push(user.id);
        conditions.push(
          `EXISTS (SELECT 1 FROM project_memberships pm WHERE pm.tenant_id = ct.tenant_id AND pm.project_id = ct.project_id AND pm.user_id = ?${binds.length} AND pm.status = 'active')`,
        );
        conditions.push(`ct.contract_stage <> 'draft'`);
      }

      if (projectId) {
        binds.push(projectId);
        conditions.push(`ct.project_id = ?${binds.length}`);
      }

      const rows = await db
        .prepare(
          `SELECT ct.*, p.name AS project_name, c.display_name AS customer_name
           FROM contracts ct
           JOIN projects p ON p.id = ct.project_id AND p.tenant_id = ct.tenant_id
           LEFT JOIN customers c ON c.id = ct.customer_id AND c.tenant_id = ct.tenant_id
           WHERE ${conditions.join(' AND ')}
           ORDER BY ct.updated_at DESC
           LIMIT ?${binds.length + 1} OFFSET ?${binds.length + 2}`,
        )
        .bind(...binds, limit, offset)
        .all<{
          id: string;
          project_id: string;
          project_name: string;
          customer_id: string | null;
          customer_name: string | null;
          contract_number: string;
          current_version_id: string | null;
          status: string;
          contract_stage: string;
          title: string | null;
          agreed_amount_paise: number;
          acceptance_provenance: string;
          version: number;
          updated_at: string;
        }>();

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          contracts: (rows.results ?? []).map((r) => ({
            id: r.id,
            projectId: r.project_id,
            projectName: r.project_name,
            customerId: r.customer_id,
            customerName: r.customer_name,
            contractNumber: r.contract_number,
            currentVersionId: r.current_version_id,
            status: r.status,
            contractStage: r.contract_stage,
            title: r.title,
            agreedAmountPaise: r.agreed_amount_paise,
            acceptanceProvenance: r.acceptance_provenance,
            version: r.version,
            updatedAt: r.updated_at,
          })),
          pagination: { limit, offset },
        },
      });
    },
  );

  routes.post(
    '/projects/:projectId/contracts',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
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
      const body = await parseValidatedJson(c, contractCreateSchema);

      let agreedAmountPaise = body.agreedAmountPaise ?? 0;
      let resolvedCustomerId = body.customerId ?? project.customer_id ?? null;

      if (body.sourceQuotationId) {
        const quote = await db
          .prepare(
            `SELECT id, project_id, customer_id, status, total_paise
             FROM quotations WHERE id = ?1 AND tenant_id = ?2`,
          )
          .bind(body.sourceQuotationId, active.tenantId)
          .first<{
            id: string;
            project_id: string;
            customer_id: string | null;
            status: string;
            total_paise: number;
          }>();
        if (!quote || quote.project_id !== projectId) {
          throw new ApiHttpError(
            404,
            'QUOTATION_NOT_FOUND',
            'Source quotation not found for this project.',
          );
        }
        if (quote.status === 'rejected' || quote.status === 'superseded') {
          throw new ApiHttpError(
            409,
            'QUOTATION_NOT_ELIGIBLE',
            'Rejected or superseded quotation revisions cannot generate an agreement.',
          );
        }
        agreedAmountPaise = body.agreedAmountPaise ?? quote.total_paise;
        resolvedCustomerId = resolvedCustomerId ?? quote.customer_id;
      }

      if (agreedAmountPaise <= 0) {
        throw new ApiHttpError(
          422,
          'AGREED_AMOUNT_REQUIRED',
          'Provide an agreed contract amount or link an eligible quotation.',
        );
      }
      if (resolvedCustomerId) {
        await verifyCustomerInTenant(db, active.tenantId, resolvedCustomerId);
      }

      const countRow = await db
        .prepare(`SELECT COUNT(*) AS cnt FROM contracts WHERE tenant_id = ?1`)
        .bind(active.tenantId)
        .first<{ cnt: number }>();
      const year = new Date().getUTCFullYear();
      const contractNumber = `CT-${year}-${String((countRow?.cnt ?? 0) + 1).padStart(3, '0')}`;
      const contractId = `ctr_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();

      await executeAtomicBatch(db, [
        db
          .prepare(
            `INSERT INTO contracts
             (id, tenant_id, project_id, customer_id, source_quotation_id, contract_number,
              current_version_id, status, contract_stage, title, scope_summary,
              material_responsibility, labour_responsibility, exclusions, agreed_amount_paise,
              payment_schedule_json, start_date, target_end_date, terms_text, acceptance_provenance,
              version, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL, 'active', 'draft', ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, 'pending', 1, ?17, ?17)`,
          )
          .bind(
            contractId,
            active.tenantId,
            projectId,
            resolvedCustomerId,
            body.sourceQuotationId ?? null,
            contractNumber,
            body.title,
            body.scopeSummary,
            body.materialResponsibility,
            body.labourResponsibility,
            body.exclusions ?? null,
            agreedAmountPaise,
            JSON.stringify(body.paymentSchedule),
            body.startDate ?? null,
            body.targetEndDate ?? null,
            body.termsText,
            nowIso,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'CONTRACT_DRAFT_CREATED',
          entityType: 'contract',
          entityId: contractId,
          correlationId: c.get('requestId'),
          details: { projectId, contractNumber, agreedAmountPaise },
          createdAt: nowIso,
        }),
      ]);

      return c.json(
        {
          ok: true,
          request_id: c.get('requestId'),
          data: {
            contract: {
              id: contractId,
              projectId,
              contractNumber,
              contractStage: 'draft',
              agreedAmountPaise,
              version: 1,
            },
          },
        },
        201,
      );
    },
  );

  routes.get(
    '/contracts/:contractId',
    requireAuth,
    requireTenantRole([
      'contractor_owner',
      'contractor_manager',
      'accountant',
      'supervisor_engineer',
      'customer',
    ]),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const contractId = c.req.param('contractId');

      const contract = await db
        .prepare(`SELECT * FROM contracts WHERE id = ?1 AND tenant_id = ?2`)
        .bind(contractId, active.tenantId)
        .first<{
          id: string;
          tenant_id: string;
          project_id: string;
          customer_id: string | null;
          source_quotation_id: string | null;
          contract_number: string;
          current_version_id: string | null;
          status: string;
          contract_stage: string;
          title: string | null;
          scope_summary: string | null;
          material_responsibility: string | null;
          labour_responsibility: string | null;
          exclusions: string | null;
          agreed_amount_paise: number;
          payment_schedule_json: string;
          start_date: string | null;
          target_end_date: string | null;
          terms_text: string | null;
          acceptance_provenance: string;
          external_accepted_by_name: string | null;
          external_accepted_at: string | null;
          issued_at: string | null;
          version: number;
          created_at: string;
          updated_at: string;
        }>();

      if (!contract) {
        throw new ApiHttpError(404, 'CONTRACT_NOT_FOUND', 'Construction agreement not found.');
      }

      const project = await verifyProjectAccess(
        db,
        active.tenantId,
        user.id,
        active.roleCode,
        contract.project_id,
      );

      if (!isTenantWideRole(active.roleCode) && contract.contract_stage === 'draft') {
        throw new ApiHttpError(
          403,
          'CONTRACT_DRAFT_PRIVATE',
          'Draft agreements are visible only to the contractor business.',
        );
      }

      const [versionsRes, tenantRow, customerRow] = await Promise.all([
        db
          .prepare(
            `SELECT id, version_number, source_quotation_id, scope_snapshot_json, terms_json,
                    original_value_paise, revised_value_paise, contractor_approved_by,
                    contractor_approved_at, customer_approved_by, customer_approved_at,
                    provenance_status, provenance_note, content_sha256, created_at
             FROM contract_versions
             WHERE tenant_id = ?1 AND contract_id = ?2
             ORDER BY version_number DESC`,
          )
          .bind(active.tenantId, contractId)
          .all<{
            id: string;
            version_number: number;
            source_quotation_id: string | null;
            scope_snapshot_json: string;
            terms_json: string;
            original_value_paise: number;
            revised_value_paise: number;
            contractor_approved_by: string;
            contractor_approved_at: string;
            customer_approved_by: string;
            customer_approved_at: string;
            provenance_status: string;
            provenance_note: string | null;
            content_sha256: string;
            created_at: string;
          }>(),
        db
          .prepare(`SELECT name, legal_name, city, state FROM tenants WHERE id = ?1`)
          .bind(active.tenantId)
          .first<{ name: string; legal_name: string | null; city: string; state: string }>(),
        contract.customer_id
          ? db
              .prepare(
                `SELECT id, display_name, phone, address, city FROM customers WHERE id = ?1 AND tenant_id = ?2`,
              )
              .bind(contract.customer_id, active.tenantId)
              .first<{
                id: string;
                display_name: string;
                phone: string | null;
                address: string | null;
                city: string;
              }>()
          : Promise.resolve(null),
      ]);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          contract: {
            id: contract.id,
            projectId: contract.project_id,
            customerId: contract.customer_id,
            sourceQuotationId: contract.source_quotation_id,
            contractNumber: contract.contract_number,
            currentVersionId: contract.current_version_id,
            status: contract.status,
            contractStage: contract.contract_stage,
            title: contract.title,
            scopeSummary: contract.scope_summary,
            materialResponsibility: contract.material_responsibility,
            labourResponsibility: contract.labour_responsibility,
            exclusions: contract.exclusions,
            agreedAmountPaise: contract.agreed_amount_paise,
            paymentSchedule: JSON.parse(contract.payment_schedule_json || '[]') as unknown[],
            startDate: contract.start_date,
            targetEndDate: contract.target_end_date,
            termsText: contract.terms_text,
            acceptanceProvenance: contract.acceptance_provenance,
            externalAcceptedByName: contract.external_accepted_by_name,
            externalAcceptedAt: contract.external_accepted_at,
            issuedAt: contract.issued_at,
            version: contract.version,
          },
          project: {
            id: project.id,
            code: project.code,
            name: project.name,
            siteAddress: project.site_address,
            city: project.city,
          },
          business: tenantRow
            ? {
                name: tenantRow.name,
                legalName: tenantRow.legal_name,
                city: tenantRow.city,
                state: tenantRow.state,
              }
            : null,
          customer: customerRow
            ? {
                id: customerRow.id,
                displayName: customerRow.display_name,
                phone: customerRow.phone,
                address: customerRow.address,
                city: customerRow.city,
              }
            : null,
          versions: (versionsRes.results ?? []).map((v) => ({
            id: v.id,
            versionNumber: v.version_number,
            sourceQuotationId: v.source_quotation_id,
            scopeSnapshot: JSON.parse(v.scope_snapshot_json) as Record<string, unknown>,
            termsSnapshot: JSON.parse(v.terms_json) as Record<string, unknown>,
            originalValuePaise: v.original_value_paise,
            revisedValuePaise: v.revised_value_paise,
            contractorApprovedAt: v.contractor_approved_at,
            customerApprovedAt: v.customer_approved_at,
            provenanceStatus: v.provenance_status,
            provenanceNote: v.provenance_note,
            contentSha256: v.content_sha256,
            createdAt: v.created_at,
          })),
        },
      });
    },
  );

  routes.patch(
    '/contracts/:contractId',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const contractId = c.req.param('contractId');
      const body = await parseValidatedJson(c, contractUpdateDraftSchema);

      const existing = await db
        .prepare(`SELECT * FROM contracts WHERE id = ?1 AND tenant_id = ?2`)
        .bind(contractId, active.tenantId)
        .first<{
          id: string;
          contract_stage: string;
          customer_id: string | null;
          title: string | null;
          scope_summary: string | null;
          material_responsibility: string | null;
          labour_responsibility: string | null;
          exclusions: string | null;
          agreed_amount_paise: number;
          payment_schedule_json: string;
          start_date: string | null;
          target_end_date: string | null;
          terms_text: string | null;
          version: number;
        }>();

      if (!existing) {
        throw new ApiHttpError(404, 'CONTRACT_NOT_FOUND', 'Construction agreement not found.');
      }
      if (existing.contract_stage !== 'draft') {
        throw new ApiHttpError(
          409,
          'CONTRACT_IMMUTABLE',
          'Issued or agreed construction agreements are immutable and cannot be edited directly.',
        );
      }

      if (body.customerId) {
        await verifyCustomerInTenant(db, active.tenantId, body.customerId);
      }

      const nowIso = new Date().toISOString();
      const nextVersion = body.expectedVersion + 1;

      await executeAtomicBatch(db, [
        db
          .prepare(
            `INSERT INTO entity_version_locks (entity_type, entity_id, version_number, locked_at)
             VALUES ('contract', ?1, ?2, ?3)`,
          )
          .bind(contractId, nextVersion, nowIso),
        db
          .prepare(
            `UPDATE contracts
             SET customer_id = ?1, title = ?2, scope_summary = ?3, material_responsibility = ?4,
                 labour_responsibility = ?5, exclusions = ?6, agreed_amount_paise = ?7,
                 payment_schedule_json = ?8, start_date = ?9, target_end_date = ?10,
                 terms_text = ?11, version = ?12, updated_at = ?13
             WHERE id = ?14 AND tenant_id = ?15 AND version = ?16`,
          )
          .bind(
            body.customerId !== undefined ? body.customerId : existing.customer_id,
            body.title ?? existing.title,
            body.scopeSummary ?? existing.scope_summary,
            body.materialResponsibility ?? existing.material_responsibility,
            body.labourResponsibility ?? existing.labour_responsibility,
            body.exclusions !== undefined ? body.exclusions : existing.exclusions,
            body.agreedAmountPaise ?? existing.agreed_amount_paise,
            body.paymentSchedule
              ? JSON.stringify(body.paymentSchedule)
              : existing.payment_schedule_json,
            body.startDate !== undefined ? body.startDate : existing.start_date,
            body.targetEndDate !== undefined ? body.targetEndDate : existing.target_end_date,
            body.termsText ?? existing.terms_text,
            nextVersion,
            nowIso,
            contractId,
            active.tenantId,
            body.expectedVersion,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'CONTRACT_DRAFT_UPDATED',
          entityType: 'contract',
          entityId: contractId,
          correlationId: c.get('requestId'),
          details: { nextVersion },
          createdAt: nowIso,
        }),
      ]);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { contractId, version: nextVersion },
      });
    },
  );

  // Finalize SmartContract v1: 'issue' (creates immutable v1 awaiting customer agreement) or
  // 'record_external_agreement' (records documented physical/external customer acceptance provenance)
  routes.post(
    '/contracts/:contractId/finalize',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const contractId = c.req.param('contractId');
      const body = await parseValidatedJson(c, contractIssueOrAgreeSchema);

      const existing = await db
        .prepare(`SELECT * FROM contracts WHERE id = ?1 AND tenant_id = ?2`)
        .bind(contractId, active.tenantId)
        .first<{
          id: string;
          project_id: string;
          customer_id: string | null;
          source_quotation_id: string | null;
          contract_number: string;
          current_version_id: string | null;
          contract_stage: string;
          title: string | null;
          scope_summary: string | null;
          material_responsibility: string | null;
          labour_responsibility: string | null;
          exclusions: string | null;
          agreed_amount_paise: number;
          payment_schedule_json: string;
          start_date: string | null;
          target_end_date: string | null;
          terms_text: string | null;
          version: number;
        }>();

      if (!existing) {
        throw new ApiHttpError(404, 'CONTRACT_NOT_FOUND', 'Construction agreement not found.');
      }
      if (
        existing.contract_stage === 'accepted_in_app' ||
        existing.contract_stage === 'externally_agreed'
      ) {
        throw new ApiHttpError(
          409,
          'CONTRACT_ALREADY_AGREED',
          'This agreement has already been finalized and recorded.',
        );
      }

      if (body.action === 'issue' && existing.contract_stage !== 'draft') {
        throw new ApiHttpError(409, 'CONTRACT_ALREADY_ISSUED', 'Agreement is already issued.');
      }

      if (body.action === 'record_external_agreement' && !body.externalAcceptedByName) {
        throw new ApiHttpError(
          400,
          'PROVENANCE_NAME_REQUIRED',
          'Specify the homeowner name confirming external agreement.',
        );
      }

      // Redacted itemized scope snapshot (zero internal estimatedCostRatePaise)
      let quoteItemsSnapshot: unknown[] = [];
      if (existing.source_quotation_id) {
        const qItems = await db
          .prepare(
            `SELECT sort_order, category, description, description_kn, unit,
                    quantity_milli, unit_rate_paise, tax_bps, line_subtotal_paise,
                    line_tax_paise, line_total_paise
             FROM quotation_items WHERE tenant_id = ?1 AND quotation_id = ?2 ORDER BY sort_order ASC`,
          )
          .bind(active.tenantId, existing.source_quotation_id)
          .all();
        quoteItemsSnapshot = qItems.results ?? [];
      }

      const maxVerRow = await db
        .prepare(
          `SELECT COALESCE(MAX(version_number), 0) AS max_ver FROM contract_versions WHERE tenant_id = ?1 AND contract_id = ?2`,
        )
        .bind(active.tenantId, contractId)
        .first<{ max_ver: number }>();

      const versionNumber = (maxVerRow?.max_ver ?? 0) + 1;
      const versionId = `ctv_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      const nextContractVersion = body.expectedVersion + 1;

      const nextStage = body.action === 'issue' ? 'issued' : 'externally_agreed';
      const provenance =
        body.action === 'issue' ? 'pending' : (body.provenance ?? 'externally_agreed_signed_copy');

      const scopeSnapshot = {
        title: existing.title,
        scopeSummary: existing.scope_summary,
        materialResponsibility: existing.material_responsibility,
        labourResponsibility: existing.labour_responsibility,
        exclusions: existing.exclusions,
        items: quoteItemsSnapshot,
      };
      const termsSnapshot = {
        termsText: existing.terms_text,
        paymentSchedule: JSON.parse(existing.payment_schedule_json || '[]') as unknown[],
        startDate: existing.start_date,
        targetEndDate: existing.target_end_date,
        provenance,
        externalAcceptedByName: body.externalAcceptedByName ?? null,
        externalAcceptedAt: body.externalAcceptedAt ?? null,
        provenanceNote: body.provenanceNote ?? null,
      };

      const contentSha256 = await sha256Hex(
        JSON.stringify({
          contractId,
          versionNumber,
          agreedAmountPaise: existing.agreed_amount_paise,
          scopeSnapshot,
          termsSnapshot,
        }),
      );

      const projectRow = await db
        .prepare(`SELECT version FROM projects WHERE id = ?1 AND tenant_id = ?2`)
        .bind(existing.project_id, active.tenantId)
        .first<{ version: number }>();

      const batch: D1PreparedStatement[] = [
        db
          .prepare(
            `INSERT INTO entity_version_locks (entity_type, entity_id, version_number, locked_at)
             VALUES ('contract', ?1, ?2, ?3)`,
          )
          .bind(contractId, nextContractVersion, nowIso),
        db
          .prepare(
            `INSERT INTO contract_versions
             (id, tenant_id, contract_id, version_number, parent_version_id, source_quotation_id,
              source_change_request_id, scope_snapshot_json, terms_json, original_value_paise,
              revised_value_paise, contractor_approved_by, contractor_approved_at,
              customer_approved_by, customer_approved_at, provenance_status, provenance_note,
              content_sha256, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL, ?7, ?8, ?9, ?9, ?10, ?11, ?10, ?12, ?13, ?14, ?15, ?11)`,
          )
          .bind(
            versionId,
            active.tenantId,
            contractId,
            versionNumber,
            existing.current_version_id,
            existing.source_quotation_id,
            JSON.stringify(scopeSnapshot),
            JSON.stringify(termsSnapshot),
            existing.agreed_amount_paise,
            user.id,
            nowIso,
            body.externalAcceptedAt ? `${body.externalAcceptedAt}T00:00:00.000Z` : nowIso,
            provenance,
            body.provenanceNote ??
              (body.action === 'issue'
                ? 'Issued by contractor; customer acceptance pending.'
                : `Recorded externally: ${body.externalAcceptedByName ?? 'Customer'}`),
            contentSha256,
          ),
        db
          .prepare(
            `UPDATE contracts
             SET current_version_id = ?1, contract_stage = ?2, acceptance_provenance = ?3,
                 external_accepted_by_name = ?4, external_accepted_at = ?5, issued_at = ?6,
                 version = ?7, updated_at = ?6
             WHERE id = ?8 AND tenant_id = ?9 AND version = ?10`,
          )
          .bind(
            versionId,
            nextStage,
            provenance,
            body.externalAcceptedByName ?? null,
            body.externalAcceptedAt ?? null,
            nowIso,
            nextContractVersion,
            contractId,
            active.tenantId,
            body.expectedVersion,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action:
            body.action === 'issue' ? 'CONTRACT_ISSUED' : 'CONTRACT_EXTERNAL_AGREEMENT_RECORDED',
          entityType: 'contract',
          entityId: contractId,
          correlationId: c.get('requestId'),
          details: { versionId, versionNumber, provenance, contentSha256 },
          createdAt: nowIso,
        }),
      ];

      if (projectRow) {
        const nextProjVersion = projectRow.version + 1;
        batch.push(
          db
            .prepare(
              `INSERT INTO entity_version_locks (entity_type, entity_id, version_number, locked_at)
               VALUES ('project', ?1, ?2, ?3)`,
            )
            .bind(existing.project_id, nextProjVersion, nowIso),
          db
            .prepare(
              `UPDATE projects SET agreed_contract_paise = ?1, version = ?2, updated_at = ?3
               WHERE id = ?4 AND tenant_id = ?5 AND version = ?6`,
            )
            .bind(
              existing.agreed_amount_paise,
              nextProjVersion,
              nowIso,
              existing.project_id,
              active.tenantId,
              projectRow.version,
            ),
        );
      }

      await executeAtomicBatch(db, batch);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          contractId,
          currentVersionId: versionId,
          versionNumber,
          contractStage: nextStage,
          acceptanceProvenance: provenance,
          contentSha256,
          version: nextContractVersion,
        },
      });
    },
  );

  // Aliased endpoint from API_SPECIFICATION.md for contract version history
  routes.get(
    '/projects/:projectId/contracts/:contractId/versions',
    requireAuth,
    requireTenantRole(['contractor_owner', 'contractor_manager', 'accountant', 'customer']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      const contractId = c.req.param('contractId');

      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);
      const rows = await db
        .prepare(
          `SELECT cv.id, cv.version_number, cv.original_value_paise, cv.revised_value_paise,
                  cv.provenance_status, cv.provenance_note, cv.content_sha256, cv.created_at
           FROM contract_versions cv
           JOIN contracts ct ON ct.id = cv.contract_id AND ct.tenant_id = cv.tenant_id
           WHERE cv.tenant_id = ?1 AND cv.contract_id = ?2 AND ct.project_id = ?3
           ORDER BY cv.version_number DESC`,
        )
        .bind(active.tenantId, contractId, projectId)
        .all();

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { versions: rows.results ?? [] },
      });
    },
  );

  return routes;
}
