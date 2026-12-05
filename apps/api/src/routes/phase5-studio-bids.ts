import { Hono } from 'hono';
import {
  competitiveBidTransitionSchema,
  competitiveBidWinConvertSchema,
  competitiveQuoteCreateSchema,
  competitiveQuotePatchSchema,
  documentTemplateCreateSchema,
  documentTemplatePatchSchema,
} from '@gahariel/schemas';
import {
  assertCompetitiveBidTransition,
  calculateCompetitiveBidEconomics,
  calculateQuotationTotals,
  type CompetitiveBidLifecycleStatus,
} from '@gahariel/domain';
import { sha256Hex } from '../lib/crypto.js';
import { ApiHttpError, buildAuditInsert, executeAtomicBatch, requireDb } from '../lib/d1.js';
import { prepareProjectQuotaReservationStatements } from '../lib/entitlement-service.js';
import {
  buildIdempotencyInsert,
  parsePagination,
  resolveIdempotency,
  verifyCustomerInTenant,
} from '../lib/phase3-helpers.js';
import { parseValidatedJson } from '../lib/validation.js';
import {
  requireAuth,
  requireCsrf,
  requireTenantRole,
  requireEntitledTenantRole,
} from '../middleware/auth.js';
import type { AppEnv } from '../types.js';

export const BUILT_IN_TEMPLATE_PRESETS = [
  {
    presetKey: 'imperial_noir_paper' as const,
    name: 'Imperial Noir Architectural Paper',
    nameKn: 'ಇಂಪೀರಿಯಲ್ ನೋಯಿರ್ ವಾಸ್ತುಶಿಲ್ಪ ಪತ್ರ',
    accentHex: '#6E522B',
    fontPair: 'editorial_serif' as const,
    descriptionEn:
      'Clean Pearl Ivory ledger layout with hairline bronze dividers and Cormorant headings.',
    descriptionKn: 'ಸ್ಪಷ್ಟ ಲೆಕ್ಕಪತ್ರ ವಿನ್ಯಾಸ ಮತ್ತು ಕನ್ನಡ-ಇಂಗ್ಲಿಷ್ ದ್ವಿಭಾಷಾ ಶೀರ್ಷಿಕೆಗಳು.',
  },
  {
    presetKey: 'classic_ledger' as const,
    name: 'Bengaluru Classic Estimate Sheet',
    nameKn: 'ಬೆಂಗಳೂರು ಕ್ಲಾಸಿಕ್ ಅಂದಾಜು ಪತ್ರ',
    accentHex: '#1F2937',
    fontPair: 'clean_sans' as const,
    descriptionEn:
      'Compact BOQ-friendly tabular layout with prominent GST/registration and payment block.',
    descriptionKn: 'BOQ ಮತ್ತು ಐಟಂವಾರು ದರಗಳಿಗೆ ಸೂಕ್ತವಾದ ಸಾಂಪ್ರದಾಯಿಕ ಪಟ್ಟಿ ವಿನ್ಯಾಸ.',
  },
  {
    presetKey: 'minimal_bilingual' as const,
    name: 'Kannada-First Simple Work Order',
    nameKn: 'ಕನ್ನಡ-ಪ್ರಮುಖ ಸರಳ ಕೆಲಸದ ಪತ್ರ',
    accentHex: '#3D7A5A',
    fontPair: 'clean_sans' as const,
    descriptionEn: 'Readable everyday residential quotation & milestone receipt template.',
    descriptionKn: 'ದೈನಂದಿನ ಮನೆ ನಿರ್ಮಾಣ ಗ್ರಾಹಕರಿಗೆ ಸುಲಭವಾಗಿ ಅರ್ಥವಾಗುವ ಸರಳ ಪತ್ರ.',
  },
];

interface TemplateRow {
  id: string;
  tenant_id: string;
  name: string;
  doc_type: 'all' | 'quotation' | 'competitive_bid' | 'agreement' | 'payment_request';
  preset_key: 'imperial_noir_paper' | 'classic_ledger' | 'minimal_bilingual';
  accent_hex: string;
  font_pair: 'editorial_serif' | 'clean_sans';
  business_display_name: string | null;
  header_tagline_en: string | null;
  header_tagline_kn: string | null;
  gstin_label: string | null;
  registration_no: string | null;
  contact_line: string | null;
  number_prefix: string | null;
  footer_terms_en: string | null;
  footer_terms_kn: string | null;
  payment_terms_text: string | null;
  show_signature_block: number;
  is_default: number;
  version: number;
  created_at: string;
  updated_at: string;
}

function mapTemplateDto(row: TemplateRow) {
  return {
    id: row.id,
    name: row.name,
    docType: row.doc_type,
    presetKey: row.preset_key,
    accentHex: row.accent_hex,
    fontPair: row.font_pair,
    businessDisplayName: row.business_display_name,
    headerTaglineEn: row.header_tagline_en,
    headerTaglineKn: row.header_tagline_kn,
    gstinLabel: row.gstin_label,
    registrationNo: row.registration_no,
    contactLine: row.contact_line,
    numberPrefix: row.number_prefix,
    footerTermsEn: row.footer_terms_en,
    footerTermsKn: row.footer_terms_kn,
    paymentTermsText: row.payment_terms_text,
    showSignatureBlock: row.show_signature_block === 1,
    isDefault: row.is_default === 1,
    signatureDisclaimer:
      'Visual signature/stamp label on printed documents never constitutes verified electronic legal approval.',
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

interface CompetitiveQuoteRow {
  id: string;
  tenant_id: string;
  bid_number: string;
  revision_number: number;
  parent_bid_id: string | null;
  lead_id: string | null;
  customer_id: string | null;
  template_id: string | null;
  template_snapshot_json: string | null;
  opportunity_title: string;
  prospect_name: string;
  prospect_contact: string | null;
  site_location: string | null;
  external_tender_ref: string | null;
  bid_type: string;
  document_language: 'en' | 'kn';
  lifecycle_status: CompetitiveBidLifecycleStatus;
  submission_deadline: string | null;
  valid_until: string | null;
  work_description: string;
  contingency_paise: number;
  discount_paise: number;
  tax_mode: 'none' | 'exclusive_flat' | 'exclusive_itemized';
  tax_bps: number;
  subtotal_paise: number;
  tax_paise: number;
  total_paise: number;
  estimated_internal_cost_paise: number;
  break_even_paise: number;
  estimated_margin_paise: number;
  estimated_margin_bps: number;
  is_below_cost: number;
  terms_exclusions: string | null;
  notes: string | null;
  submitted_snapshot_sha256: string | null;
  submitted_at: string | null;
  outcome_reason: string | null;
  won_converted_project_id: string | null;
  won_converted_quotation_id: string | null;
  won_converted_customer_id: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}

interface CompetitiveQuoteItemRow {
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

function mapCompetitiveBidSummary(row: CompetitiveQuoteRow) {
  return {
    id: row.id,
    bidNumber: row.bid_number,
    revisionNumber: row.revision_number,
    parentBidId: row.parent_bid_id,
    leadId: row.lead_id,
    customerId: row.customer_id,
    templateId: row.template_id,
    templateSnapshot: row.template_snapshot_json
      ? (JSON.parse(row.template_snapshot_json) as Record<string, unknown>)
      : null,
    opportunityTitle: row.opportunity_title,
    prospectName: row.prospect_name,
    prospectContact: row.prospect_contact,
    siteLocation: row.site_location,
    externalTenderRef: row.external_tender_ref,
    bidType: row.bid_type,
    documentLanguage: row.document_language,
    lifecycleStatus: row.lifecycle_status,
    submissionDeadline: row.submission_deadline,
    validUntil: row.valid_until,
    workDescription: row.work_description,
    contingencyPaise: row.contingency_paise,
    discountPaise: row.discount_paise,
    taxMode: row.tax_mode,
    taxBps: row.tax_bps,
    subtotalPaise: row.subtotal_paise,
    taxPaise: row.tax_paise,
    totalPaise: row.total_paise,
    // Strictly contractor-private ProfitGuard pre-contract figures:
    estimatedInternalCostPaise: row.estimated_internal_cost_paise,
    breakEvenPaise: row.break_even_paise,
    estimatedMarginPaise: row.estimated_margin_paise,
    estimatedMarginBps: row.estimated_margin_bps,
    isBelowCost: row.is_below_cost === 1,
    termsExclusions: row.terms_exclusions,
    notes: row.notes,
    submittedSnapshotSha256: row.submitted_snapshot_sha256,
    submittedAt: row.submitted_at,
    outcomeReason: row.outcome_reason,
    wonConvertedProjectId: row.won_converted_project_id,
    wonConvertedQuotationId: row.won_converted_quotation_id,
    wonConvertedCustomerId: row.won_converted_customer_id,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function resolveTemplateSnapshot(
  db: D1Database,
  tenantId: string,
  templateId?: string | null,
): Promise<{ templateId: string | null; snapshotJson: string | null }> {
  if (!templateId) return { templateId: null, snapshotJson: null };
  const tpl = await db
    .prepare(`SELECT * FROM document_templates WHERE id = ?1 AND tenant_id = ?2`)
    .bind(templateId, tenantId)
    .first<TemplateRow>();
  if (!tpl) {
    throw new ApiHttpError(404, 'DOCUMENT_TEMPLATE_NOT_FOUND', 'Document template not found.');
  }
  return { templateId: tpl.id, snapshotJson: JSON.stringify(mapTemplateDto(tpl)) };
}

export function createPhase5StudioBidsRoutes(): Hono<AppEnv> {
  const routes = new Hono<AppEnv>();

  // --- 1. Document Studio Reusable Branded Templates ---
  routes.get(
    '/document-templates',
    requireAuth,
    requireTenantRole([
      'contractor_owner',
      'contractor_manager',
      'accountant',
      'supervisor_engineer',
    ]),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const active = c.get('activeMembership')!;
      const docType = c.req.query('docType');

      const rows = docType
        ? await db
            .prepare(
              `SELECT * FROM document_templates
               WHERE tenant_id = ?1 AND (doc_type = ?2 OR doc_type = 'all')
               ORDER BY is_default DESC, updated_at DESC`,
            )
            .bind(active.tenantId, docType)
            .all<TemplateRow>()
        : await db
            .prepare(
              `SELECT * FROM document_templates WHERE tenant_id = ?1 ORDER BY is_default DESC, updated_at DESC`,
            )
            .bind(active.tenantId)
            .all<TemplateRow>();

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          presets: BUILT_IN_TEMPLATE_PRESETS,
          templates: (rows.results ?? []).map(mapTemplateDto),
        },
      });
    },
  );

  routes.post(
    '/document-templates',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const body = await parseValidatedJson(c, documentTemplateCreateSchema);

      const templateId = `dtpl_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      const batch: D1PreparedStatement[] = [];

      if (body.isDefault) {
        batch.push(
          db
            .prepare(
              `UPDATE document_templates SET is_default = 0, updated_at = ?1 WHERE tenant_id = ?2 AND doc_type = ?3`,
            )
            .bind(nowIso, active.tenantId, body.docType),
        );
      }

      batch.push(
        db
          .prepare(
            `INSERT INTO document_templates
             (id, tenant_id, name, doc_type, preset_key, accent_hex, font_pair,
              business_display_name, header_tagline_en, header_tagline_kn, gstin_label,
              registration_no, contact_line, number_prefix, footer_terms_en, footer_terms_kn,
              payment_terms_text, show_signature_block, is_default, version, created_by, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, 1, ?20, ?21, ?21)`,
          )
          .bind(
            templateId,
            active.tenantId,
            body.name,
            body.docType,
            body.presetKey,
            body.accentHex,
            body.fontPair,
            body.businessDisplayName ?? null,
            body.headerTaglineEn ?? null,
            body.headerTaglineKn ?? null,
            body.gstinLabel ?? null,
            body.registrationNo ?? null,
            body.contactLine ?? null,
            body.numberPrefix ?? null,
            body.footerTermsEn ?? null,
            body.footerTermsKn ?? null,
            body.paymentTermsText ?? null,
            body.showSignatureBlock ? 1 : 0,
            body.isDefault ? 1 : 0,
            user.id,
            nowIso,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'DOCUMENT_TEMPLATE_CREATED',
          entityType: 'document_template',
          entityId: templateId,
          correlationId: c.get('requestId'),
          details: { name: body.name, docType: body.docType, isDefault: body.isDefault },
          createdAt: nowIso,
        }),
      );

      await executeAtomicBatch(db, batch);
      const created = await db
        .prepare(`SELECT * FROM document_templates WHERE id = ?1 AND tenant_id = ?2`)
        .bind(templateId, active.tenantId)
        .first<TemplateRow>();

      return c.json(
        {
          ok: true,
          request_id: c.get('requestId'),
          data: { template: created ? mapTemplateDto(created) : { id: templateId } },
        },
        201,
      );
    },
  );

  routes.patch(
    '/document-templates/:templateId',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const templateId = c.req.param('templateId');
      const body = await parseValidatedJson(c, documentTemplatePatchSchema);

      const existing = await db
        .prepare(`SELECT * FROM document_templates WHERE id = ?1 AND tenant_id = ?2`)
        .bind(templateId, active.tenantId)
        .first<TemplateRow>();
      if (!existing) {
        throw new ApiHttpError(404, 'DOCUMENT_TEMPLATE_NOT_FOUND', 'Document template not found.');
      }
      if (existing.version !== body.expectedVersion) {
        throw new ApiHttpError(409, 'VERSION_CONFLICT', 'Document template version mismatch.');
      }

      const nowIso = new Date().toISOString();
      const nextVersion = existing.version + 1;
      const nextDocType = body.docType ?? existing.doc_type;
      const nextDefault = body.isDefault ?? existing.is_default === 1;
      const batch: D1PreparedStatement[] = [];

      if (nextDefault) {
        batch.push(
          db
            .prepare(
              `UPDATE document_templates SET is_default = 0, updated_at = ?1 WHERE tenant_id = ?2 AND doc_type = ?3 AND id <> ?4`,
            )
            .bind(nowIso, active.tenantId, nextDocType, templateId),
        );
      }

      batch.push(
        db
          .prepare(
            `UPDATE document_templates
             SET name = ?1, doc_type = ?2, preset_key = ?3, accent_hex = ?4, font_pair = ?5,
                 business_display_name = ?6, header_tagline_en = ?7, header_tagline_kn = ?8,
                 gstin_label = ?9, registration_no = ?10, contact_line = ?11, number_prefix = ?12,
                 footer_terms_en = ?13, footer_terms_kn = ?14, payment_terms_text = ?15,
                 show_signature_block = ?16, is_default = ?17, version = ?18, updated_at = ?19
             WHERE id = ?20 AND tenant_id = ?21 AND version = ?22`,
          )
          .bind(
            body.name ?? existing.name,
            nextDocType,
            body.presetKey ?? existing.preset_key,
            body.accentHex ?? existing.accent_hex,
            body.fontPair ?? existing.font_pair,
            body.businessDisplayName !== undefined
              ? body.businessDisplayName
              : existing.business_display_name,
            body.headerTaglineEn !== undefined ? body.headerTaglineEn : existing.header_tagline_en,
            body.headerTaglineKn !== undefined ? body.headerTaglineKn : existing.header_tagline_kn,
            body.gstinLabel !== undefined ? body.gstinLabel : existing.gstin_label,
            body.registrationNo !== undefined ? body.registrationNo : existing.registration_no,
            body.contactLine !== undefined ? body.contactLine : existing.contact_line,
            body.numberPrefix !== undefined ? body.numberPrefix : existing.number_prefix,
            body.footerTermsEn !== undefined ? body.footerTermsEn : existing.footer_terms_en,
            body.footerTermsKn !== undefined ? body.footerTermsKn : existing.footer_terms_kn,
            body.paymentTermsText !== undefined
              ? body.paymentTermsText
              : existing.payment_terms_text,
            body.showSignatureBlock !== undefined
              ? body.showSignatureBlock
                ? 1
                : 0
              : existing.show_signature_block,
            nextDefault ? 1 : 0,
            nextVersion,
            nowIso,
            templateId,
            active.tenantId,
            existing.version,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'DOCUMENT_TEMPLATE_UPDATED',
          entityType: 'document_template',
          entityId: templateId,
          correlationId: c.get('requestId'),
          details: { nextVersion },
          createdAt: nowIso,
        }),
      );

      await executeAtomicBatch(db, batch);
      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { templateId, version: nextVersion },
      });
    },
  );

  routes.delete(
    '/document-templates/:templateId',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const templateId = c.req.param('templateId');

      const existing = await db
        .prepare(`SELECT id, name FROM document_templates WHERE id = ?1 AND tenant_id = ?2`)
        .bind(templateId, active.tenantId)
        .first<{ id: string; name: string }>();
      if (!existing) {
        throw new ApiHttpError(404, 'DOCUMENT_TEMPLATE_NOT_FOUND', 'Document template not found.');
      }

      const nowIso = new Date().toISOString();
      await executeAtomicBatch(db, [
        db
          .prepare(`DELETE FROM document_templates WHERE id = ?1 AND tenant_id = ?2`)
          .bind(templateId, active.tenantId),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'DOCUMENT_TEMPLATE_DELETED',
          entityType: 'document_template',
          entityId: templateId,
          correlationId: c.get('requestId'),
          details: { name: existing.name },
          createdAt: nowIso,
        }),
      ]);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { deleted: true, templateId },
      });
    },
  );

  // --- 2. Standalone Competitive Quotations, BOQ Bids & Pre-Project Tenders ---
  routes.get(
    '/competitive-quotes',
    requireAuth,
    requireTenantRole(['contractor_owner', 'contractor_manager', 'accountant']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const active = c.get('activeMembership')!;
      const { limit, offset } = parsePagination(c);
      const status = c.req.query('status');
      const bidType = c.req.query('bidType');

      const conditions = ['tenant_id = ?1'];
      const binds: unknown[] = [active.tenantId];
      if (status) {
        binds.push(status);
        conditions.push(`lifecycle_status = ?${binds.length}`);
      }
      if (bidType) {
        binds.push(bidType);
        conditions.push(`bid_type = ?${binds.length}`);
      }

      const rows = await db
        .prepare(
          `SELECT * FROM competitive_quotes
           WHERE ${conditions.join(' AND ')}
           ORDER BY updated_at DESC LIMIT ?${binds.length + 1} OFFSET ?${binds.length + 2}`,
        )
        .bind(...binds, limit, offset)
        .all<CompetitiveQuoteRow>();

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          competitiveQuotes: (rows.results ?? []).map(mapCompetitiveBidSummary),
          pagination: { limit, offset },
        },
      });
    },
  );

  routes.post(
    '/competitive-quotes',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const body = await parseValidatedJson(c, competitiveQuoteCreateSchema);

      const endpoint = '/api/v1/competitive-quotes';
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

      if (body.customerId) {
        await verifyCustomerInTenant(db, active.tenantId, body.customerId);
      }
      if (body.leadId) {
        const leadExists = await db
          .prepare(`SELECT id FROM leads WHERE id = ?1 AND tenant_id = ?2`)
          .bind(body.leadId, active.tenantId)
          .first<{ id: string }>();
        if (!leadExists) {
          throw new ApiHttpError(
            404,
            'LEAD_NOT_FOUND',
            'Linked lead was not found in this tenant.',
          );
        }
      }

      const tplResolved = await resolveTemplateSnapshot(db, active.tenantId, body.templateId);
      const economics = calculateCompetitiveBidEconomics({
        items: body.items.map((item) => ({
          quantityMilli: item.quantityMilli,
          unitRatePaise: item.unitRatePaise,
          estimatedCostRatePaise: item.estimatedCostRatePaise,
          taxBps: item.taxBps,
        })),
        contingencyPaise: body.contingencyPaise,
        discountPaise: body.discountPaise,
        taxMode: body.taxMode,
        flatTaxBps: body.taxBps,
      });

      const countRow = await db
        .prepare(`SELECT COUNT(*) AS cnt FROM competitive_quotes WHERE tenant_id = ?1`)
        .bind(active.tenantId)
        .first<{ cnt: number }>();
      const year = new Date().getUTCFullYear();
      const bidNumber = `BID-${year}-${String((countRow?.cnt ?? 0) + 1).padStart(3, '0')}`;
      const bidId = `cbid_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();

      const responsePayload = {
        ok: true as const,
        request_id: c.get('requestId'),
        data: {
          competitiveQuote: {
            id: bidId,
            bidNumber,
            revisionNumber: 1,
            lifecycleStatus: 'draft' as const,
            subtotalPaise: economics.subtotalPaise,
            taxPaise: economics.taxPaise,
            totalPaise: economics.totalPaise,
            breakEvenPaise: economics.breakEvenPaise,
            estimatedMarginPaise: economics.estimatedMarginPaise,
            estimatedMarginBps: economics.estimatedMarginBps,
            isBelowCost: economics.isBelowCost,
            version: 1,
          },
        },
      };

      const quotaReservation = await prepareProjectQuotaReservationStatements(db, {
        tenantId: active.tenantId,
        userId: user.id,
        route: endpoint,
        nowIso,
      });

      const batch: D1PreparedStatement[] = [
        ...quotaReservation.statements,
        db
          .prepare(
            `INSERT INTO competitive_quotes
             (id, tenant_id, bid_number, revision_number, lead_id, customer_id, template_id,
              template_snapshot_json, opportunity_title, prospect_name, prospect_contact,
              site_location, external_tender_ref, bid_type, document_language, lifecycle_status,
              submission_deadline, valid_until, work_description, contingency_paise, discount_paise,
              tax_mode, tax_bps, subtotal_paise, tax_paise, total_paise, estimated_internal_cost_paise,
              break_even_paise, estimated_margin_paise, estimated_margin_bps, is_below_cost,
              terms_exclusions, notes, version, created_by, created_at, updated_at)
             VALUES (?1, ?2, ?3, 1, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, 'draft',
                     ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25, ?26, ?27, ?28, ?29,
                     ?30, ?31, 1, ?32, ?33, ?33)`,
          )
          .bind(
            bidId,
            active.tenantId,
            bidNumber,
            body.leadId ?? null,
            body.customerId ?? null,
            tplResolved.templateId,
            tplResolved.snapshotJson,
            body.opportunityTitle,
            body.prospectName,
            body.prospectContact ?? null,
            body.siteLocation ?? null,
            body.externalTenderRef ?? null,
            body.bidType,
            body.documentLanguage,
            body.submissionDeadline ?? null,
            body.validUntil ?? null,
            body.workDescription,
            economics.contingencyPaise,
            body.discountPaise,
            body.taxMode,
            body.taxBps,
            economics.subtotalPaise,
            economics.taxPaise,
            economics.totalPaise,
            economics.estimatedInternalCostPaise,
            economics.breakEvenPaise,
            economics.estimatedMarginPaise,
            economics.estimatedMarginBps,
            economics.isBelowCost ? 1 : 0,
            body.termsExclusions ?? null,
            body.notes ?? null,
            user.id,
            nowIso,
          ),
      ];

      body.items.forEach((item, idx) => {
        const calc = economics.lines[idx]!;
        batch.push(
          db
            .prepare(
              `INSERT INTO competitive_quote_items
               (id, tenant_id, competitive_quote_id, sort_order, category, description, description_kn,
                unit, quantity_milli, unit_rate_paise, estimated_cost_rate_paise, tax_bps,
                line_subtotal_paise, line_tax_paise, line_total_paise)
               VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)`,
            )
            .bind(
              `cqi_${crypto.randomUUID()}`,
              active.tenantId,
              bidId,
              idx + 1,
              item.category,
              item.description,
              item.descriptionKn ?? null,
              item.unit,
              item.quantityMilli,
              item.unitRatePaise,
              item.estimatedCostRatePaise,
              item.taxBps,
              calc.lineSubtotalPaise,
              calc.lineTaxPaise,
              calc.lineTotalPaise,
            ),
        );
      });

      batch.push(
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'COMPETITIVE_BID_CREATED',
          entityType: 'competitive_quote',
          entityId: bidId,
          correlationId: c.get('requestId'),
          details: {
            bidNumber,
            bidType: body.bidType,
            totalPaise: economics.totalPaise,
            isBelowCost: economics.isBelowCost,
          },
          createdAt: nowIso,
        }),
      );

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

  routes.get(
    '/competitive-quotes/:bidId',
    requireAuth,
    requireTenantRole(['contractor_owner', 'contractor_manager', 'accountant']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const active = c.get('activeMembership')!;
      const bidId = c.req.param('bidId');

      const [bid, itemsRes, tenant] = await Promise.all([
        db
          .prepare(`SELECT * FROM competitive_quotes WHERE id = ?1 AND tenant_id = ?2`)
          .bind(bidId, active.tenantId)
          .first<CompetitiveQuoteRow>(),
        db
          .prepare(
            `SELECT * FROM competitive_quote_items WHERE competitive_quote_id = ?1 AND tenant_id = ?2 ORDER BY sort_order ASC`,
          )
          .bind(bidId, active.tenantId)
          .all<CompetitiveQuoteItemRow>(),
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
      ]);

      if (!bid) {
        throw new ApiHttpError(
          404,
          'COMPETITIVE_BID_NOT_FOUND',
          'Competitive quotation not found.',
        );
      }

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          business: tenant
            ? {
                name: tenant.name,
                legalName: tenant.legal_name,
                city: tenant.city,
                state: tenant.state,
                gstin: tenant.gstin,
              }
            : null,
          competitiveQuote: mapCompetitiveBidSummary(bid),
          items: (itemsRes.results ?? []).map((it) => ({
            id: it.id,
            sortOrder: it.sort_order,
            category: it.category,
            description: it.description,
            descriptionKn: it.description_kn,
            unit: it.unit,
            quantityMilli: it.quantity_milli,
            unitRatePaise: it.unit_rate_paise,
            estimatedCostRatePaise: it.estimated_cost_rate_paise,
            taxBps: it.tax_bps,
            lineSubtotalPaise: it.line_subtotal_paise,
            lineTaxPaise: it.line_tax_paise,
            lineTotalPaise: it.line_total_paise,
          })),
        },
      });
    },
  );

  routes.patch(
    '/competitive-quotes/:bidId',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const bidId = c.req.param('bidId');
      const body = await parseValidatedJson(c, competitiveQuotePatchSchema);

      const existing = await db
        .prepare(`SELECT * FROM competitive_quotes WHERE id = ?1 AND tenant_id = ?2`)
        .bind(bidId, active.tenantId)
        .first<CompetitiveQuoteRow>();
      if (!existing) {
        throw new ApiHttpError(
          404,
          'COMPETITIVE_BID_NOT_FOUND',
          'Competitive quotation not found.',
        );
      }
      if (existing.lifecycle_status !== 'draft' && existing.lifecycle_status !== 'prepared') {
        throw new ApiHttpError(
          409,
          'COMPETITIVE_BID_IMMUTABLE',
          'Submitted or finalized competitive bids cannot be altered directly; create a new revision.',
        );
      }
      if (existing.version !== body.expectedVersion) {
        throw new ApiHttpError(409, 'VERSION_CONFLICT', 'Competitive bid version mismatch.');
      }

      const existingItems = await db
        .prepare(
          `SELECT * FROM competitive_quote_items WHERE competitive_quote_id = ?1 AND tenant_id = ?2 ORDER BY sort_order ASC`,
        )
        .bind(bidId, active.tenantId)
        .all<CompetitiveQuoteItemRow>();

      const itemsInput =
        body.items ??
        (existingItems.results ?? []).map((it) => ({
          category: it.category,
          description: it.description,
          descriptionKn: it.description_kn ?? undefined,
          unit: it.unit,
          quantityMilli: it.quantity_milli,
          unitRatePaise: it.unit_rate_paise,
          estimatedCostRatePaise: it.estimated_cost_rate_paise,
          taxBps: it.tax_bps,
        }));

      const nextContingency = body.contingencyPaise ?? existing.contingency_paise;
      const nextDiscount = body.discountPaise ?? existing.discount_paise;
      const nextTaxMode = body.taxMode ?? existing.tax_mode;
      const nextTaxBps = body.taxBps ?? existing.tax_bps;

      const economics = calculateCompetitiveBidEconomics({
        items: itemsInput.map((item) => ({
          quantityMilli: item.quantityMilli,
          unitRatePaise: item.unitRatePaise,
          estimatedCostRatePaise: item.estimatedCostRatePaise,
          taxBps: item.taxBps,
        })),
        contingencyPaise: nextContingency,
        discountPaise: nextDiscount,
        taxMode: nextTaxMode,
        flatTaxBps: nextTaxBps,
      });

      const tplResolved =
        body.templateId !== undefined
          ? await resolveTemplateSnapshot(db, active.tenantId, body.templateId)
          : { templateId: existing.template_id, snapshotJson: existing.template_snapshot_json };

      const nowIso = new Date().toISOString();
      const nextVersion = existing.version + 1;

      const batch: D1PreparedStatement[] = [
        db
          .prepare(
            `UPDATE competitive_quotes
             SET customer_id = ?1, template_id = ?2, template_snapshot_json = ?3,
                 opportunity_title = ?4, prospect_name = ?5, prospect_contact = ?6,
                 site_location = ?7, external_tender_ref = ?8, bid_type = ?9,
                 document_language = ?10, submission_deadline = ?11, valid_until = ?12,
                 work_description = ?13, contingency_paise = ?14, discount_paise = ?15,
                 tax_mode = ?16, tax_bps = ?17, subtotal_paise = ?18, tax_paise = ?19,
                 total_paise = ?20, estimated_internal_cost_paise = ?21, break_even_paise = ?22,
                 estimated_margin_paise = ?23, estimated_margin_bps = ?24, is_below_cost = ?25,
                 terms_exclusions = ?26, notes = ?27, version = ?28, updated_at = ?29
             WHERE id = ?30 AND tenant_id = ?31 AND version = ?32`,
          )
          .bind(
            body.customerId !== undefined ? body.customerId : existing.customer_id,
            tplResolved.templateId,
            tplResolved.snapshotJson,
            body.opportunityTitle ?? existing.opportunity_title,
            body.prospectName ?? existing.prospect_name,
            body.prospectContact !== undefined ? body.prospectContact : existing.prospect_contact,
            body.siteLocation !== undefined ? body.siteLocation : existing.site_location,
            body.externalTenderRef !== undefined
              ? body.externalTenderRef
              : existing.external_tender_ref,
            body.bidType ?? existing.bid_type,
            body.documentLanguage ?? existing.document_language,
            body.submissionDeadline !== undefined
              ? body.submissionDeadline
              : existing.submission_deadline,
            body.validUntil !== undefined ? body.validUntil : existing.valid_until,
            body.workDescription ?? existing.work_description,
            nextContingency,
            nextDiscount,
            nextTaxMode,
            nextTaxBps,
            economics.subtotalPaise,
            economics.taxPaise,
            economics.totalPaise,
            economics.estimatedInternalCostPaise,
            economics.breakEvenPaise,
            economics.estimatedMarginPaise,
            economics.estimatedMarginBps,
            economics.isBelowCost ? 1 : 0,
            body.termsExclusions !== undefined ? body.termsExclusions : existing.terms_exclusions,
            body.notes !== undefined ? body.notes : existing.notes,
            nextVersion,
            nowIso,
            bidId,
            active.tenantId,
            existing.version,
          ),
      ];

      if (body.items) {
        batch.push(
          db
            .prepare(
              `DELETE FROM competitive_quote_items WHERE competitive_quote_id = ?1 AND tenant_id = ?2`,
            )
            .bind(bidId, active.tenantId),
        );
        body.items.forEach((item, idx) => {
          const calc = economics.lines[idx]!;
          batch.push(
            db
              .prepare(
                `INSERT INTO competitive_quote_items
                 (id, tenant_id, competitive_quote_id, sort_order, category, description, description_kn,
                  unit, quantity_milli, unit_rate_paise, estimated_cost_rate_paise, tax_bps,
                  line_subtotal_paise, line_tax_paise, line_total_paise)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)`,
              )
              .bind(
                `cqi_${crypto.randomUUID()}`,
                active.tenantId,
                bidId,
                idx + 1,
                item.category,
                item.description,
                item.descriptionKn ?? null,
                item.unit,
                item.quantityMilli,
                item.unitRatePaise,
                item.estimatedCostRatePaise,
                item.taxBps,
                calc.lineSubtotalPaise,
                calc.lineTaxPaise,
                calc.lineTotalPaise,
              ),
          );
        });
      }

      batch.push(
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'COMPETITIVE_BID_UPDATED',
          entityType: 'competitive_quote',
          entityId: bidId,
          correlationId: c.get('requestId'),
          details: { nextVersion, totalPaise: economics.totalPaise },
          createdAt: nowIso,
        }),
      );

      await executeAtomicBatch(db, batch);
      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { bidId, version: nextVersion, totalPaise: economics.totalPaise },
      });
    },
  );

  routes.post(
    '/competitive-quotes/:bidId/transition',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const bidId = c.req.param('bidId');
      const body = await parseValidatedJson(c, competitiveBidTransitionSchema);

      const existing = await db
        .prepare(`SELECT * FROM competitive_quotes WHERE id = ?1 AND tenant_id = ?2`)
        .bind(bidId, active.tenantId)
        .first<CompetitiveQuoteRow>();
      if (!existing) {
        throw new ApiHttpError(
          404,
          'COMPETITIVE_BID_NOT_FOUND',
          'Competitive quotation not found.',
        );
      }
      if (existing.version !== body.expectedVersion) {
        throw new ApiHttpError(409, 'VERSION_CONFLICT', 'Competitive bid version mismatch.');
      }

      assertCompetitiveBidTransition(existing.lifecycle_status, body.targetStatus);

      const nowIso = new Date().toISOString();
      const nextVersion = existing.version + 1;
      let snapshotSha = existing.submitted_snapshot_sha256;
      let submittedAt = existing.submitted_at;
      let frozenTemplateJson = existing.template_snapshot_json;

      if (body.targetStatus === 'submitted' && !snapshotSha) {
        const itemsRes = await db
          .prepare(
            `SELECT sort_order, category, description, unit, quantity_milli, unit_rate_paise, tax_bps, line_total_paise
             FROM competitive_quote_items WHERE competitive_quote_id = ?1 AND tenant_id = ?2 ORDER BY sort_order ASC`,
          )
          .bind(bidId, active.tenantId)
          .all();
        if (existing.template_id) {
          frozenTemplateJson = (
            await resolveTemplateSnapshot(db, active.tenantId, existing.template_id)
          ).snapshotJson;
        }
        snapshotSha = await sha256Hex(
          JSON.stringify({
            bidId: existing.id,
            bidNumber: existing.bid_number,
            revisionNumber: existing.revision_number,
            totalPaise: existing.total_paise,
            workDescription: existing.work_description,
            termsExclusions: existing.terms_exclusions,
            items: itemsRes.results ?? [],
          }),
        );
        submittedAt = nowIso;
      }

      await executeAtomicBatch(db, [
        db
          .prepare(
            `UPDATE competitive_quotes
             SET lifecycle_status = ?1,
                 submitted_snapshot_sha256 = ?2,
                 submitted_at = ?3,
                 template_snapshot_json = ?4,
                 outcome_reason = COALESCE(?5, outcome_reason),
                 version = ?6,
                 updated_at = ?7
             WHERE id = ?8 AND tenant_id = ?9 AND version = ?10`,
          )
          .bind(
            body.targetStatus,
            snapshotSha,
            submittedAt,
            frozenTemplateJson,
            body.outcomeReason ?? null,
            nextVersion,
            nowIso,
            bidId,
            active.tenantId,
            existing.version,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'COMPETITIVE_BID_TRANSITIONED',
          entityType: 'competitive_quote',
          entityId: bidId,
          correlationId: c.get('requestId'),
          details: {
            fromStatus: existing.lifecycle_status,
            toStatus: body.targetStatus,
            outcomeReason: body.outcomeReason ?? null,
          },
          createdAt: nowIso,
        }),
      ]);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          bidId,
          lifecycleStatus: body.targetStatus,
          submittedSnapshotSha256: snapshotSha,
          version: nextVersion,
        },
      });
    },
  );

  routes.post(
    '/competitive-quotes/:bidId/revise',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const bidId = c.req.param('bidId');

      const existing = await db
        .prepare(`SELECT * FROM competitive_quotes WHERE id = ?1 AND tenant_id = ?2`)
        .bind(bidId, active.tenantId)
        .first<CompetitiveQuoteRow>();
      if (!existing) {
        throw new ApiHttpError(
          404,
          'COMPETITIVE_BID_NOT_FOUND',
          'Competitive quotation not found.',
        );
      }

      const [maxRev, itemsRes] = await Promise.all([
        db
          .prepare(
            `SELECT MAX(revision_number) AS max_rev FROM competitive_quotes WHERE tenant_id = ?1 AND bid_number = ?2`,
          )
          .bind(active.tenantId, existing.bid_number)
          .first<{ max_rev: number | null }>(),
        db
          .prepare(
            `SELECT * FROM competitive_quote_items WHERE competitive_quote_id = ?1 AND tenant_id = ?2 ORDER BY sort_order ASC`,
          )
          .bind(bidId, active.tenantId)
          .all<CompetitiveQuoteItemRow>(),
      ]);

      const nextRev = (maxRev?.max_rev ?? existing.revision_number) + 1;
      const newBidId = `cbid_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();

      const batch: D1PreparedStatement[] = [
        db
          .prepare(
            `INSERT INTO competitive_quotes
             (id, tenant_id, bid_number, revision_number, parent_bid_id, lead_id, customer_id,
              template_id, template_snapshot_json, opportunity_title, prospect_name, prospect_contact,
              site_location, external_tender_ref, bid_type, document_language, lifecycle_status,
              submission_deadline, valid_until, work_description, contingency_paise, discount_paise,
              tax_mode, tax_bps, subtotal_paise, tax_paise, total_paise, estimated_internal_cost_paise,
              break_even_paise, estimated_margin_paise, estimated_margin_bps, is_below_cost,
              terms_exclusions, notes, version, created_by, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, 'draft',
                     ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25, ?26, ?27, ?28, ?29, ?30, ?31,
                     ?32, ?33, 1, ?34, ?35, ?35)`,
          )
          .bind(
            newBidId,
            active.tenantId,
            existing.bid_number,
            nextRev,
            existing.id,
            existing.lead_id,
            existing.customer_id,
            existing.template_id,
            existing.template_snapshot_json,
            existing.opportunity_title,
            existing.prospect_name,
            existing.prospect_contact,
            existing.site_location,
            existing.external_tender_ref,
            existing.bid_type,
            existing.document_language,
            existing.submission_deadline,
            existing.valid_until,
            existing.work_description,
            existing.contingency_paise,
            existing.discount_paise,
            existing.tax_mode,
            existing.tax_bps,
            existing.subtotal_paise,
            existing.tax_paise,
            existing.total_paise,
            existing.estimated_internal_cost_paise,
            existing.break_even_paise,
            existing.estimated_margin_paise,
            existing.estimated_margin_bps,
            existing.is_below_cost,
            existing.terms_exclusions,
            existing.notes,
            user.id,
            nowIso,
          ),
      ];

      for (const it of itemsRes.results ?? []) {
        batch.push(
          db
            .prepare(
              `INSERT INTO competitive_quote_items
               (id, tenant_id, competitive_quote_id, sort_order, category, description, description_kn,
                unit, quantity_milli, unit_rate_paise, estimated_cost_rate_paise, tax_bps,
                line_subtotal_paise, line_tax_paise, line_total_paise)
               VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)`,
            )
            .bind(
              `cqi_${crypto.randomUUID()}`,
              active.tenantId,
              newBidId,
              it.sort_order,
              it.category,
              it.description,
              it.description_kn,
              it.unit,
              it.quantity_milli,
              it.unit_rate_paise,
              it.estimated_cost_rate_paise,
              it.tax_bps,
              it.line_subtotal_paise,
              it.line_tax_paise,
              it.line_total_paise,
            ),
        );
      }

      batch.push(
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'COMPETITIVE_BID_REVISION_CREATED',
          entityType: 'competitive_quote',
          entityId: newBidId,
          correlationId: c.get('requestId'),
          details: { parentBidId: existing.id, revisionNumber: nextRev },
          createdAt: nowIso,
        }),
      );

      await executeAtomicBatch(db, batch);
      return c.json(
        {
          ok: true,
          request_id: c.get('requestId'),
          data: { bidId: newBidId, bidNumber: existing.bid_number, revisionNumber: nextRev },
        },
        201,
      );
    },
  );

  // --- 3. Explicit Conversion of Won Competitive Bid -> Customer + Active Site + Quotation ---
  routes.post(
    '/competitive-quotes/:bidId/convert-to-project',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const bidId = c.req.param('bidId');
      const body = await parseValidatedJson(c, competitiveBidWinConvertSchema);

      const endpoint = `/api/v1/competitive-quotes/${bidId}/convert-to-project`;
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
        return c.json(idem.cached.body, idem.cached.status as 200);
      }

      const bid = await db
        .prepare(`SELECT * FROM competitive_quotes WHERE id = ?1 AND tenant_id = ?2`)
        .bind(bidId, active.tenantId)
        .first<CompetitiveQuoteRow>();
      if (!bid) {
        throw new ApiHttpError(
          404,
          'COMPETITIVE_BID_NOT_FOUND',
          'Competitive quotation not found.',
        );
      }

      if (bid.won_converted_project_id) {
        return c.json({
          ok: true,
          request_id: c.get('requestId'),
          data: {
            bidId: bid.id,
            projectId: bid.won_converted_project_id,
            quotationId: bid.won_converted_quotation_id,
            customerId: bid.won_converted_customer_id,
            alreadyConverted: true,
          },
        });
      }

      if (bid.lifecycle_status !== 'won') {
        throw new ApiHttpError(
          409,
          'BID_MUST_BE_WON_BEFORE_CONVERSION',
          'Only bids marked as Won can be converted into active customer sites and agreements.',
        );
      }
      if (bid.version !== body.expectedVersion) {
        throw new ApiHttpError(409, 'VERSION_CONFLICT', 'Competitive bid version mismatch.');
      }

      const [itemsRes, qCountRow] = await Promise.all([
        db
          .prepare(
            `SELECT * FROM competitive_quote_items WHERE competitive_quote_id = ?1 AND tenant_id = ?2 ORDER BY sort_order ASC`,
          )
          .bind(bidId, active.tenantId)
          .all<CompetitiveQuoteItemRow>(),
        db
          .prepare(`SELECT COUNT(*) AS cnt FROM quotations WHERE tenant_id = ?1`)
          .bind(active.tenantId)
          .first<{ cnt: number }>(),
      ]);

      const nowIso = new Date().toISOString();
      const quotaReservation = await prepareProjectQuotaReservationStatements(db, {
        tenantId: active.tenantId,
        userId: user.id,
        route: `/api/v1/competitive-quotes/${bidId}/convert-to-project`,
        nowIso,
      });
      let resolvedCustomerId = bid.customer_id;
      const batch: D1PreparedStatement[] = [...quotaReservation.statements];

      if (!resolvedCustomerId && body.createCustomerIfMissing) {
        resolvedCustomerId = `cust_${crypto.randomUUID()}`;
        batch.push(
          db
            .prepare(
              `INSERT INTO customers
               (id, tenant_id, display_name, phone, city, preferred_language, status, version, created_by, created_at, updated_at)
               VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'active', 1, ?7, ?8, ?8)`,
            )
            .bind(
              resolvedCustomerId,
              active.tenantId,
              bid.prospect_name,
              bid.prospect_contact ?? null,
              body.city,
              bid.document_language,
              user.id,
              nowIso,
            ),
        );
      }

      const projectId = `prj_${crypto.randomUUID()}`;
      const projectCode =
        body.projectCode?.trim().toUpperCase() ??
        `BID-${crypto.randomUUID().slice(0, 4).toUpperCase()}`;
      batch.push(
        db
          .prepare(
            `INSERT INTO projects
             (id, tenant_id, code, name, customer_id, construction_category, scope_summary,
              site_address, city, estimated_cost_paise, status, version, created_by, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, 'residential_new', ?6, ?7, ?8, ?9, 'planning', 1, ?10, ?11, ?11)`,
          )
          .bind(
            projectId,
            active.tenantId,
            projectCode,
            body.projectName,
            resolvedCustomerId,
            bid.work_description,
            body.siteAddress,
            body.city,
            bid.estimated_internal_cost_paise,
            user.id,
            nowIso,
          ),
      );

      const quotationId = `qt_${crypto.randomUUID()}`;
      const year = new Date().getUTCFullYear();
      const quoteNumber = `QT-${year}-${String((qCountRow?.cnt ?? 0) + 1).padStart(3, '0')}`;
      const items = itemsRes.results ?? [];
      const qtTotals = calculateQuotationTotals({
        items: items.map((it) => ({
          quantityMilli: it.quantity_milli,
          unitRatePaise: it.unit_rate_paise,
          estimatedCostRatePaise: it.estimated_cost_rate_paise,
          taxBps: it.tax_bps,
        })),
        labourChargesPaise: 0,
        materialChargesPaise: 0,
        subcontractChargesPaise: 0,
        discountPaise: bid.discount_paise,
        taxMode: bid.tax_mode,
        taxBps: bid.tax_bps,
      });

      batch.push(
        db
          .prepare(
            `INSERT INTO quotations
             (id, tenant_id, project_id, customer_id, quote_number, revision_number, status,
              issue_date, valid_until, work_description, discount_paise, tax_mode, tax_bps,
              subtotal_paise, tax_paise, total_paise, terms_exclusions, notes, template_id,
              template_snapshot_json, version, created_by, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, 1, 'draft', ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14,
                     ?15, ?16, ?17, ?18, 1, ?19, ?20, ?20)`,
          )
          .bind(
            quotationId,
            active.tenantId,
            projectId,
            resolvedCustomerId,
            quoteNumber,
            nowIso.slice(0, 10),
            bid.valid_until,
            bid.work_description,
            bid.discount_paise,
            bid.tax_mode,
            bid.tax_bps,
            qtTotals.subtotalPaise,
            qtTotals.taxPaise,
            qtTotals.totalPaise,
            bid.terms_exclusions,
            `Converted from won bid ${bid.bid_number} v${bid.revision_number}`,
            bid.template_id,
            bid.template_snapshot_json,
            user.id,
            nowIso,
          ),
      );

      for (let i = 0; i < items.length; i += 1) {
        const it = items[i]!;
        const calc = qtTotals.lines[i]!;
        batch.push(
          db
            .prepare(
              `INSERT INTO quotation_items
               (id, tenant_id, quotation_id, sort_order, category, description, description_kn,
                unit, quantity_milli, unit_rate_paise, estimated_cost_rate_paise, tax_bps,
                line_subtotal_paise, line_tax_paise, line_total_paise)
               VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)`,
            )
            .bind(
              `qi_${crypto.randomUUID()}`,
              active.tenantId,
              quotationId,
              it.sort_order,
              it.category,
              it.description,
              it.description_kn,
              it.unit,
              it.quantity_milli,
              it.unit_rate_paise,
              it.estimated_cost_rate_paise,
              it.tax_bps,
              calc.lineSubtotalPaise,
              calc.lineTaxPaise,
              calc.lineTotalPaise,
            ),
        );
      }

      batch.push(
        db
          .prepare(
            `UPDATE competitive_quotes
             SET won_converted_project_id = ?1,
                 won_converted_quotation_id = ?2,
                 won_converted_customer_id = ?3,
                 conversion_idempotency_key = ?4,
                 version = ?5,
                 updated_at = ?6
             WHERE id = ?7 AND tenant_id = ?8 AND version = ?9`,
          )
          .bind(
            projectId,
            quotationId,
            resolvedCustomerId,
            body.clientMutationId,
            bid.version + 1,
            nowIso,
            bidId,
            active.tenantId,
            bid.version,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'COMPETITIVE_BID_WON_CONVERTED',
          entityType: 'competitive_quote',
          entityId: bidId,
          correlationId: c.get('requestId'),
          details: { projectId, quotationId, customerId: resolvedCustomerId },
          createdAt: nowIso,
        }),
      );

      const responsePayload = {
        ok: true as const,
        request_id: c.get('requestId'),
        data: {
          bidId,
          projectId,
          quotationId,
          customerId: resolvedCustomerId,
          alreadyConverted: false,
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
            responseStatus: 200,
            responseBody: responsePayload,
            nowIso,
          }),
        );
      }

      await executeAtomicBatch(db, batch);
      return c.json(responsePayload);
    },
  );

  return routes;
}
