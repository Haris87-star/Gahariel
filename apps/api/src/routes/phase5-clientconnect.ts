import { Hono } from 'hono';
import {
  clarificationCreateSchema,
  customerPaymentReportSchema,
  customerQuotationDecisionSchema,
  projectUpdateActionSchema,
  projectUpdateCreateSchema,
  projectUpdateDraftPatchSchema,
  quotationConvertContractSchema,
  stagePaymentRequestActionSchema,
  stagePaymentRequestCreateSchema,
} from '@gahariel/schemas';
import {
  assertStageInvoiceAllocationWithinContract,
  buildCustomerFinancialSummary,
  calculateStageInvoiceTotal,
  computeDailySiteWorkQuantities,
  type PaymentRecordInput,
  type StageInvoiceInput,
} from '@gahariel/domain';
import { sha256Hex } from '../lib/crypto.js';
import { ApiHttpError, buildAuditInsert, executeAtomicBatch, requireDb } from '../lib/d1.js';
import {
  buildNotificationInsert,
  listProjectCustomerUserIds,
  listTenantManagerUserIds,
} from '../lib/notifications.js';
import {
  buildIdempotencyInsert,
  computeFinancialSummaryForScope,
  getProjectMilestoneProgress,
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
import { resolveStorageAdapter } from '../storage/adapter.js';
import type { AppEnv } from '../types.js';

function todayIstDate(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

export function createPhase5ClientConnectRoutes(): Hono<AppEnv> {
  const routes = new Hono<AppEnv>();

  // Guarantee strict non-cacheable customer/notification responses
  routes.use('/customer/*', async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-store, private');
  });
  routes.use('/notifications/*', async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-store, private');
  });

  // --- 1. Dedicated Customer Overview (Allow-listed, Active Project Memberships Only) ---
  routes.get('/customer/overview', requireAuth, requireTenantRole(['customer']), async (c) => {
    const db = requireDb(c.env?.DB);
    const user = c.get('user')!;
    const active = c.get('activeMembership')!;

    const projectsRes = await db
      .prepare(
        `SELECT p.id, p.code, p.name, p.name_kn, p.site_address, p.city,
                  p.construction_category, p.scope_summary, p.status,
                  p.start_date, p.target_end_date, p.agreed_contract_paise,
                  t.name AS business_name
           FROM projects p
           JOIN tenants t ON t.id = p.tenant_id
           JOIN project_memberships pm
             ON pm.tenant_id = p.tenant_id
            AND pm.project_id = p.id
            AND pm.user_id = ?2
            AND pm.status = 'active'
           WHERE p.tenant_id = ?1
           ORDER BY p.updated_at DESC`,
      )
      .bind(active.tenantId, user.id)
      .all<{
        id: string;
        code: string;
        name: string;
        name_kn: string | null;
        site_address: string;
        city: string;
        construction_category: string;
        scope_summary: string | null;
        status: string;
        start_date: string | null;
        target_end_date: string | null;
        agreed_contract_paise: number | null;
        business_name: string;
      }>();

    const projects = projectsRes.results ?? [];
    if (projects.length === 0) {
      const unreadRes = await db
        .prepare(
          `SELECT id, project_id, event_key, title, title_kn, body, body_kn, entity_type, entity_id, params_json, read_at, created_at
             FROM notifications n
             WHERE n.tenant_id = ?1 AND n.user_id = ?2
               AND (n.project_id IS NULL OR EXISTS (
                 SELECT 1 FROM project_memberships pm
                 WHERE pm.tenant_id = n.tenant_id AND pm.project_id = n.project_id
                   AND pm.user_id = n.user_id AND pm.status = 'active'
               ))
             ORDER BY n.created_at DESC LIMIT 12`,
        )
        .bind(active.tenantId, user.id)
        .all();
      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          projects: [],
          pendingQuotations: [],
          pendingChangeRequests: [],
          issuedPaymentRequests: [],
          recentUpdates: [],
          notifications: unreadRes.results ?? [],
          totals: {
            revisedContractValuePaise: 0,
            confirmedPaymentsPaise: 0,
            pendingReportedPaymentsPaise: 0,
            outstandingBalancePaise: 0,
            customerOverpaymentCreditPaise: 0,
          },
        },
      });
    }

    const projectSummaries = await Promise.all(
      projects.map(async (p) => {
        const [progress, finance] = await Promise.all([
          getProjectMilestoneProgress(db, active.tenantId, p.id),
          computeFinancialSummaryForScope(db, active.tenantId, p.id),
        ]);
        return {
          id: p.id,
          code: p.code,
          name: p.name,
          nameKn: p.name_kn,
          businessName: p.business_name,
          siteAddress: p.site_address,
          city: p.city,
          constructionCategory: p.construction_category,
          scopeSummary: p.scope_summary,
          status: p.status,
          startDate: p.start_date,
          targetEndDate: p.target_end_date,
          agreedContractPaise: finance.agreedContractValuePaise,
          confirmedPaymentsPaise: finance.paymentsReceivedPaise,
          pendingPaymentsPaise: finance.pendingPaymentsPaise,
          outstandingBalancePaise: finance.outstandingCustomerBalancePaise,
          customerOverpaymentCreditPaise: finance.customerOverpaymentCreditPaise,
          progressPercent: progress.progressPercent,
          hasMilestones: progress.hasMilestones,
        };
      }),
    );

    const [pendingQuotesRes, pendingCrsRes, openInvoicesRes, recentUpdatesRes, notifRes] =
      await Promise.all([
        db
          .prepare(
            `SELECT q.id, q.project_id, p.name AS project_name, q.quote_number, q.revision_number,
                      q.status, q.valid_until, q.total_paise, q.version
               FROM quotations q
               JOIN projects p ON p.id = q.project_id AND p.tenant_id = q.tenant_id
               JOIN project_memberships pm
                 ON pm.tenant_id = q.tenant_id AND pm.project_id = q.project_id AND pm.user_id = ?2 AND pm.status = 'active'
               WHERE q.tenant_id = ?1 AND q.status = 'sent'
               ORDER BY q.updated_at DESC LIMIT 10`,
          )
          .bind(active.tenantId, user.id)
          .all(),
        db
          .prepare(
            `SELECT cr.id, cr.project_id, p.name AS project_name, cr.cr_number, cr.title,
                      cr.state, cr.net_customer_delta_paise, cr.version
               FROM change_requests cr
               JOIN projects p ON p.id = cr.project_id AND p.tenant_id = cr.tenant_id
               JOIN project_memberships pm
                 ON pm.tenant_id = cr.tenant_id AND pm.project_id = cr.project_id AND pm.user_id = ?2 AND pm.status = 'active'
               WHERE cr.tenant_id = ?1 AND cr.state IN ('contractor_approved','customer_approved','clarification_requested')
               ORDER BY cr.updated_at DESC LIMIT 10`,
          )
          .bind(active.tenantId, user.id)
          .all(),
        db
          .prepare(
            `SELECT i.id, i.project_id, p.name AS project_name, i.invoice_number, i.title,
                      i.total_paise, i.due_date, i.status
               FROM invoices i
               JOIN projects p ON p.id = i.project_id AND p.tenant_id = i.tenant_id
               JOIN project_memberships pm
                 ON pm.tenant_id = i.tenant_id AND pm.project_id = i.project_id AND pm.user_id = ?2 AND pm.status = 'active'
               WHERE i.tenant_id = ?1 AND i.status IN ('issued','partially_paid')
               ORDER BY i.created_at DESC LIMIT 10`,
          )
          .bind(active.tenantId, user.id)
          .all(),
        db
          .prepare(
            `SELECT u.id, u.project_id, p.name AS project_name, u.update_date, u.title,
                      u.work_completed, u.current_activity, u.upcoming_work, u.decisions_required,
                      u.status, u.published_at
               FROM project_updates u
               JOIN projects p ON p.id = u.project_id AND p.tenant_id = u.tenant_id
               JOIN project_memberships pm
                 ON pm.tenant_id = u.tenant_id AND pm.project_id = u.project_id AND pm.user_id = ?2 AND pm.status = 'active'
               WHERE u.tenant_id = ?1 AND u.status IN ('published','corrected')
               ORDER BY u.update_date DESC, u.published_at DESC LIMIT 8`,
          )
          .bind(active.tenantId, user.id)
          .all(),
        db
          .prepare(
            `SELECT id, project_id, event_key, title, title_kn, body, body_kn, entity_type, entity_id, params_json, read_at, created_at
               FROM notifications n
               WHERE n.tenant_id = ?1 AND n.user_id = ?2
                 AND (n.project_id IS NULL OR EXISTS (
                   SELECT 1 FROM project_memberships pm
                   WHERE pm.tenant_id = n.tenant_id AND pm.project_id = n.project_id
                     AND pm.user_id = n.user_id AND pm.status = 'active'
                 ))
               ORDER BY n.created_at DESC LIMIT 12`,
          )
          .bind(active.tenantId, user.id)
          .all(),
      ]);

    const totals = projectSummaries.reduce(
      (acc, p) => ({
        revisedContractValuePaise: acc.revisedContractValuePaise + (p.agreedContractPaise ?? 0),
        confirmedPaymentsPaise: acc.confirmedPaymentsPaise + p.confirmedPaymentsPaise,
        pendingReportedPaymentsPaise: acc.pendingReportedPaymentsPaise + p.pendingPaymentsPaise,
        outstandingBalancePaise: acc.outstandingBalancePaise + p.outstandingBalancePaise,
        customerOverpaymentCreditPaise:
          acc.customerOverpaymentCreditPaise + p.customerOverpaymentCreditPaise,
      }),
      {
        revisedContractValuePaise: 0,
        confirmedPaymentsPaise: 0,
        pendingReportedPaymentsPaise: 0,
        outstandingBalancePaise: 0,
        customerOverpaymentCreditPaise: 0,
      },
    );

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: {
        projects: projectSummaries,
        pendingQuotations: pendingQuotesRes.results ?? [],
        pendingChangeRequests: pendingCrsRes.results ?? [],
        issuedPaymentRequests: openInvoicesRes.results ?? [],
        recentUpdates: recentUpdatesRes.results ?? [],
        notifications: notifRes.results ?? [],
        totals,
      },
    });
  });

  // --- 2. Customer-Safe Project Dossier (Strictly Redacted Projections) ---
  routes.get(
    '/customer/projects/:projectId',
    requireAuth,
    requireTenantRole(['customer']),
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
      const storage = resolveStorageAdapter(c.env?.STORAGE_MODE);

      const [
        tenantRow,
        progress,
        milestonesRes,
        updatesRes,
        quotesRes,
        contractsRes,
        crsRes,
        invoicesRes,
        paymentsRes,
        mediaRes,
        clarificationsRes,
      ] = await Promise.all([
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
        getProjectMilestoneProgress(db, active.tenantId, projectId),
        db
          .prepare(
            `SELECT id, sort_order, title, title_kn, weight_bps, status, target_date, completed_at
             FROM project_milestones
             WHERE tenant_id = ?1 AND project_id = ?2
             ORDER BY sort_order ASC`,
          )
          .bind(active.tenantId, projectId)
          .all(),
        // NEVER select internal_private_notes or drafts for customer!
        db
          .prepare(
            `SELECT id, update_date, title, work_completed, current_activity, upcoming_work,
                    delays_or_issues, decisions_required, customer_notes, milestone_ids_json,
                    planned_work_qty_milli, reported_completed_qty_milli, remaining_work_qty_milli,
                    qty_unit, material_shortage_note, equipment_issue_note, progress_claim_kind,
                    status, published_at, supersedes_update_id
             FROM project_updates
             WHERE tenant_id = ?1 AND project_id = ?2 AND status IN ('published','corrected')
             ORDER BY update_date DESC, published_at DESC`,
          )
          .bind(active.tenantId, projectId)
          .all(),
        // Customer-visible quotations (draft excluded)
        db
          .prepare(
            `SELECT id, quote_number, revision_number, status, issue_date, valid_until,
                    work_description, discount_paise, tax_mode, tax_bps, subtotal_paise,
                    tax_paise, total_paise, terms_exclusions, payment_schedule_json, notes,
                    issued_at, approved_at, rejected_at, decision_note, converted_contract_id, version
             FROM quotations
             WHERE tenant_id = ?1 AND project_id = ?2 AND status <> 'draft'
             ORDER BY revision_number DESC, updated_at DESC`,
          )
          .bind(active.tenantId, projectId)
          .all(),
        db
          .prepare(
            `SELECT id, contract_number, title, scope_summary, material_responsibility,
                    labour_responsibility, exclusions, agreed_amount_paise, contract_stage,
                    acceptance_provenance, start_date, target_end_date, terms_text,
                    current_version_id, source_quotation_id, issued_at, external_accepted_at, version
             FROM contracts
             WHERE tenant_id = ?1 AND project_id = ?2 AND contract_stage <> 'draft'
             ORDER BY updated_at DESC`,
          )
          .bind(active.tenantId, projectId)
          .all(),
        // Customer-safe ScopeLock projection (strictly omits contractor_internal_cost_delta_paise)
        db
          .prepare(
            `SELECT id, cr_number, change_type, title, description, state, base_contract_version_id,
                    net_customer_delta_paise, completed_work_value_paise, material_purchases_paise,
                    recoverable_material_credit_paise, tax_delta_paise, schedule_impact_days, version, updated_at
             FROM change_requests
             WHERE tenant_id = ?1 AND project_id = ?2
             ORDER BY created_at DESC`,
          )
          .bind(active.tenantId, projectId)
          .all(),
        db
          .prepare(
            `SELECT id, contract_version_id, milestone_id, invoice_number, title, description,
                    amount_paise, tax_paise, total_paise, due_date, status, notes, issued_at, version
             FROM invoices
             WHERE tenant_id = ?1 AND project_id = ?2 AND status <> 'draft'
             ORDER BY created_at DESC`,
          )
          .bind(active.tenantId, projectId)
          .all<{
            id: string;
            contract_version_id: string;
            milestone_id: string | null;
            invoice_number: string;
            title: string;
            description: string | null;
            amount_paise: number;
            tax_paise: number;
            total_paise: number;
            due_date: string | null;
            status: StageInvoiceInput['status'];
            notes: string | null;
            issued_at: string | null;
            version: number;
          }>(),
        db
          .prepare(
            `SELECT id, invoice_id, direction, payment_kind, method, reference_no, description,
                    status, reported_by_role, amount_paise, received_at, confirmed_at, reversed_at, reversal_reason
             FROM payment_transactions
             WHERE tenant_id = ?1 AND project_id = ?2
             ORDER BY received_at DESC, created_at DESC`,
          )
          .bind(active.tenantId, projectId)
          .all<{
            id: string;
            invoice_id: string | null;
            direction: PaymentRecordInput['direction'];
            payment_kind: string;
            method: string;
            reference_no: string | null;
            description: string | null;
            status: PaymentRecordInput['status'];
            reported_by_role: string;
            amount_paise: number;
            received_at: string;
            confirmed_at: string | null;
            reversed_at: string | null;
            reversal_reason: string | null;
          }>(),
        // Only customer_shared, non-revoked media metadata
        db
          .prepare(
            `SELECT id, mime_type, description, captured_at, milestone_id, created_at
             FROM media_assets
             WHERE tenant_id = ?1 AND project_id = ?2 AND visibility = 'customer_shared' AND revoked_at IS NULL
             ORDER BY created_at DESC`,
          )
          .bind(active.tenantId, projectId)
          .all(),
        db
          .prepare(
            `SELECT pc.id, pc.target_type, pc.target_id, pc.author_role, u.display_name AS author_name,
                    pc.message_text, pc.created_at
             FROM project_clarifications pc
             JOIN users u ON u.id = pc.author_user_id
             WHERE pc.tenant_id = ?1 AND pc.project_id = ?2
             ORDER BY pc.created_at DESC LIMIT 40`,
          )
          .bind(active.tenantId, projectId)
          .all(),
      ]);

      const contracts = (contractsRes.results ?? []) as Array<{
        id: string;
        contract_number: string;
        title: string | null;
        scope_summary: string | null;
        material_responsibility: string | null;
        labour_responsibility: string | null;
        exclusions: string | null;
        agreed_amount_paise: number;
        contract_stage: string;
        acceptance_provenance: string;
        start_date: string | null;
        target_end_date: string | null;
        terms_text: string | null;
        current_version_id: string | null;
        source_quotation_id: string | null;
        issued_at: string | null;
        external_accepted_at: string | null;
        version: number;
      }>;
      const activeContract =
        contracts.find((ct) => ct.contract_stage !== 'superseded') ?? contracts[0] ?? null;

      let contractVersions: unknown[] = [];
      let v1OriginalAmount = activeContract?.agreed_amount_paise ?? 0;
      if (activeContract) {
        const cvRes = await db
          .prepare(
            `SELECT id, version_number, source_quotation_id, source_change_request_id,
                    scope_snapshot_json, terms_json, original_value_paise, revised_value_paise,
                    provenance_status, provenance_note, content_sha256,
                    contractor_approved_at, customer_approved_at, created_at
             FROM contract_versions
             WHERE tenant_id = ?1 AND contract_id = ?2
             ORDER BY version_number ASC`,
          )
          .bind(active.tenantId, activeContract.id)
          .all<{
            id: string;
            version_number: number;
            source_quotation_id: string | null;
            source_change_request_id: string | null;
            scope_snapshot_json: string;
            terms_json: string;
            original_value_paise: number;
            revised_value_paise: number;
            provenance_status: string;
            provenance_note: string | null;
            content_sha256: string;
            contractor_approved_at: string;
            customer_approved_at: string;
            created_at: string;
          }>();

        const rows = cvRes.results ?? [];
        if (rows[0]) {
          v1OriginalAmount = rows[0].original_value_paise;
        }
        contractVersions = rows.map((v) => ({
          id: v.id,
          versionNumber: v.version_number,
          sourceQuotationId: v.source_quotation_id,
          sourceChangeRequestId: v.source_change_request_id,
          scopeSnapshot: JSON.parse(v.scope_snapshot_json) as Record<string, unknown>,
          termsSnapshot: JSON.parse(v.terms_json) as Record<string, unknown>,
          originalValuePaise: v.original_value_paise,
          revisedValuePaise: v.revised_value_paise,
          provenanceStatus: v.provenance_status,
          provenanceNote: v.provenance_note,
          contentSha256: v.content_sha256,
          contractorApprovedAt: v.contractor_approved_at,
          customerApprovedAt: v.customer_approved_at,
          createdAt: v.created_at,
        }));
      }

      const crs = (crsRes.results ?? []) as Array<{
        id: string;
        cr_number: string;
        change_type: string;
        title: string;
        description: string;
        state: string;
        base_contract_version_id: string;
        net_customer_delta_paise: number;
        completed_work_value_paise: number;
        material_purchases_paise: number;
        recoverable_material_credit_paise: number;
        tax_delta_paise: number;
        schedule_impact_days: number;
        version: number;
        updated_at: string;
      }>;

      const proposedScopeLockCreditsPaise = crs
        .filter(
          (cr) =>
            (cr.state === 'contractor_approved' || cr.state === 'customer_approved') &&
            cr.net_customer_delta_paise < 0,
        )
        .reduce((sum, cr) => sum + Math.abs(cr.net_customer_delta_paise), 0);

      const financialSummary = buildCustomerFinancialSummary({
        originalContractValuePaise: v1OriginalAmount,
        revisedContractValuePaise: activeContract?.agreed_amount_paise ?? 0,
        proposedScopeLockCreditsPaise,
        invoices: (invoicesRes.results ?? []).map((inv) => ({
          id: inv.id,
          totalPaise: inv.total_paise,
          status: inv.status,
        })),
        payments: (paymentsRes.results ?? []).map((p) => ({
          direction: p.direction,
          status: p.status,
          amountPaise: p.amount_paise,
          invoiceId: p.invoice_id,
        })),
      });

      const allocByInv = new Map(financialSummary.invoiceAllocations.map((a) => [a.id, a]));

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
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
            nameKn: project.name_kn,
            siteAddress: project.site_address,
            city: project.city,
            constructionCategory: project.construction_category,
            scopeSummary: project.scope_summary,
            status: project.status,
            startDate: project.start_date,
            targetEndDate: project.target_end_date,
            agreedContractPaise:
              activeContract?.agreed_amount_paise ?? project.agreed_contract_paise,
            progressPercent: progress.progressPercent,
            hasMilestones: progress.hasMilestones,
          },
          milestones: milestonesRes.results ?? [],
          updates: (updatesRes.results ?? []).map((row) => ({
            id: row.id,
            updateDate: row.update_date,
            title: row.title,
            workCompleted: row.work_completed,
            currentActivity: row.current_activity,
            upcomingWork: row.upcoming_work,
            delaysOrIssues: row.delays_or_issues,
            decisionsRequired: row.decisions_required,
            customerNotes: row.customer_notes,
            milestoneIds: JSON.parse(
              typeof row.milestone_ids_json === 'string' ? row.milestone_ids_json : '[]',
            ) as string[],
            plannedWorkQtyMilli: (row.planned_work_qty_milli as number | null) ?? null,
            reportedCompletedQtyMilli: (row.reported_completed_qty_milli as number | null) ?? null,
            remainingWorkQtyMilli: (row.remaining_work_qty_milli as number | null) ?? null,
            qtyUnit: (row.qty_unit as string | null) ?? null,
            materialShortageNote: (row.material_shortage_note as string | null) ?? null,
            equipmentIssueNote: (row.equipment_issue_note as string | null) ?? null,
            progressClaimKind: (row.progress_claim_kind as string | null) ?? 'contractor_reported',
            status: row.status,
            publishedAt: row.published_at,
          })),
          quotations: quotesRes.results ?? [],
          contracts: contracts.map((ct) => ({
            id: ct.id,
            contractNumber: ct.contract_number,
            title: ct.title,
            scopeSummary: ct.scope_summary,
            materialResponsibility: ct.material_responsibility,
            labourResponsibility: ct.labour_responsibility,
            exclusions: ct.exclusions,
            agreedAmountPaise: ct.agreed_amount_paise,
            contractStage: ct.contract_stage,
            acceptanceProvenance: ct.acceptance_provenance,
            startDate: ct.start_date,
            targetEndDate: ct.target_end_date,
            termsText: ct.terms_text,
            currentVersionId: ct.current_version_id,
            sourceQuotationId: ct.source_quotation_id,
            issuedAt: ct.issued_at,
            externalAcceptedAt: ct.external_accepted_at,
            version: ct.version,
          })),
          contractVersions,
          changeRequests: crs.map((cr) => ({
            id: cr.id,
            crNumber: cr.cr_number,
            changeType: cr.change_type,
            title: cr.title,
            description: cr.description,
            state: cr.state,
            isBaseVersionCurrent:
              Boolean(activeContract?.current_version_id) &&
              cr.base_contract_version_id === activeContract?.current_version_id,
            netCustomerDeltaPaise: cr.net_customer_delta_paise,
            completedWorkValuePaise: cr.completed_work_value_paise,
            recoverableMaterialCreditPaise: cr.recoverable_material_credit_paise,
            nonRecoverableMaterialPaise: Math.max(
              0,
              cr.material_purchases_paise - cr.recoverable_material_credit_paise,
            ),
            taxDeltaPaise: cr.tax_delta_paise,
            scheduleImpactDays: cr.schedule_impact_days,
            version: cr.version,
            updatedAt: cr.updated_at,
          })),
          financialSummary: {
            originalContractValuePaise: financialSummary.originalContractValuePaise,
            implementedChangesDeltaPaise: financialSummary.implementedChangesDeltaPaise,
            revisedContractValuePaise: financialSummary.revisedContractValuePaise,
            confirmedPaymentsPaise: financialSummary.confirmedPaymentsPaise,
            pendingReportedPaymentsPaise: financialSummary.pendingReportedPaymentsPaise,
            refundsPaise: financialSummary.refundsPaise,
            netPaymentsReceivedPaise: financialSummary.netPaymentsReceivedPaise,
            outstandingBalancePaise: financialSummary.outstandingBalancePaise,
            customerOverpaymentCreditPaise: financialSummary.customerOverpaymentCreditPaise,
            proposedScopeLockCreditsPaise: financialSummary.proposedScopeLockCreditsPaise,
            stageRequestsIssuedTotalPaise: financialSummary.stageRequestsIssuedTotalPaise,
            stageRequestsRemainingDuePaise: financialSummary.stageRequestsRemainingDuePaise,
          },
          paymentRequests: (invoicesRes.results ?? []).map((inv) => {
            const alloc = allocByInv.get(inv.id);
            return {
              id: inv.id,
              contractVersionId: inv.contract_version_id,
              milestoneId: inv.milestone_id,
              invoiceNumber: inv.invoice_number,
              title: inv.title,
              description: inv.description,
              amountPaise: inv.amount_paise,
              taxPaise: inv.tax_paise,
              totalPaise: inv.total_paise,
              allocatedPaidPaise: alloc?.allocatedPaidPaise ?? 0,
              remainingDuePaise: alloc?.remainingDuePaise ?? inv.total_paise,
              dueDate: inv.due_date,
              status: alloc?.derivedStatus ?? inv.status,
              notes: inv.notes,
              issuedAt: inv.issued_at,
              version: inv.version,
            };
          }),
          payments: (paymentsRes.results ?? []).map((p) => ({
            id: p.id,
            invoiceId: p.invoice_id,
            direction: p.direction,
            paymentKind: p.payment_kind,
            method: p.method,
            referenceNo: p.reference_no,
            description: p.description,
            status: p.status,
            reportedByRole: p.reported_by_role,
            amountPaise: p.amount_paise,
            receivedAt: p.received_at,
            confirmedAt: p.confirmed_at,
            reversedAt: p.reversed_at,
            reversalReason: p.reversal_reason,
          })),
          media: {
            capabilities: storage.capabilities(),
            items: mediaRes.results ?? [],
          },
          clarifications: clarificationsRes.results ?? [],
        },
      });
    },
  );

  // --- 3. Customer Quotation Review Decision (Accept / Reject / Clarify) ---
  routes.post(
    '/quotations/:quoteId/customer-decision',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['customer']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const quoteId = c.req.param('quoteId');
      const body = await parseValidatedJson(c, customerQuotationDecisionSchema);

      const quote = await db
        .prepare(`SELECT * FROM quotations WHERE id = ?1 AND tenant_id = ?2`)
        .bind(quoteId, active.tenantId)
        .first<{
          id: string;
          project_id: string;
          quote_number: string;
          revision_number: number;
          status: string;
          valid_until: string | null;
          work_description: string | null;
          subtotal_paise: number;
          tax_paise: number;
          total_paise: number;
          terms_exclusions: string | null;
          version: number;
        }>();

      if (!quote) {
        throw new ApiHttpError(404, 'QUOTATION_NOT_FOUND', 'Quotation not found.');
      }
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, quote.project_id);

      const endpoint = `/api/v1/quotations/${quoteId}/customer-decision`;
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

      if (quote.version !== body.expectedVersion) {
        throw new ApiHttpError(
          409,
          'VERSION_CONFLICT',
          'Quotation revision has been updated. Refresh before confirming.',
        );
      }
      if (quote.status !== 'sent') {
        throw new ApiHttpError(
          409,
          'QUOTATION_NOT_ACTIONABLE',
          'Only active issued quotations can be accepted or declined.',
        );
      }

      const todayIst = todayIstDate();
      if (body.decision === 'accept' && quote.valid_until && quote.valid_until < todayIst) {
        throw new ApiHttpError(
          409,
          'QUOTATION_EXPIRED',
          'This quotation has passed its validity date. Request a fresh revision.',
        );
      }
      if (body.decision === 'reject' && (!body.note || body.note.trim().length < 4)) {
        throw new ApiHttpError(
          400,
          'REJECTION_REASON_REQUIRED',
          'Provide a brief reason when declining a quotation.',
        );
      }
      if (body.decision === 'clarify' && (!body.note || body.note.trim().length < 4)) {
        throw new ApiHttpError(
          400,
          'CLARIFICATION_NOTE_REQUIRED',
          'Enter your clarification question before sending.',
        );
      }

      const itemsRes = await db
        .prepare(
          `SELECT category, description, unit, quantity_milli, unit_rate_paise, tax_bps,
                  line_subtotal_paise, line_tax_paise, line_total_paise
           FROM quotation_items WHERE tenant_id = ?1 AND quotation_id = ?2 ORDER BY sort_order ASC`,
        )
        .bind(active.tenantId, quoteId)
        .all();

      const nowIso = new Date().toISOString();
      const nextVersion = quote.version + 1;
      const managers = await listTenantManagerUserIds(db, active.tenantId);

      const snapshotSha = await sha256Hex(
        JSON.stringify({
          quoteId: quote.id,
          quoteNumber: quote.quote_number,
          revisionNumber: quote.revision_number,
          totalPaise: quote.total_paise,
          workDescription: quote.work_description,
          termsExclusions: quote.terms_exclusions,
          items: itemsRes.results ?? [],
          decidedBy: user.id,
          decision: body.decision,
        }),
      );

      let nextStatus = quote.status;
      if (body.decision === 'accept') nextStatus = 'customer_approved';
      if (body.decision === 'reject') nextStatus = 'rejected';

      const responsePayload = {
        ok: true as const,
        request_id: c.get('requestId'),
        data: {
          quotationId: quote.id,
          status: nextStatus,
          decision: body.decision,
          version: nextVersion,
          acceptedSnapshotSha256: body.decision === 'accept' ? snapshotSha : null,
        },
      };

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
             SET status = ?1,
                 approved_by_user_id = CASE WHEN ?2 = 'accept' THEN ?3 ELSE approved_by_user_id END,
                 approved_at = CASE WHEN ?2 = 'accept' THEN ?4 ELSE approved_at END,
                 rejected_by_user_id = CASE WHEN ?2 = 'reject' THEN ?3 ELSE rejected_by_user_id END,
                 rejected_at = CASE WHEN ?2 = 'reject' THEN ?4 ELSE rejected_at END,
                 clarification_requested_at = CASE WHEN ?2 = 'clarify' THEN ?4 ELSE clarification_requested_at END,
                 decision_note = ?5,
                 accepted_snapshot_sha256 = CASE WHEN ?2 = 'accept' THEN ?6 ELSE accepted_snapshot_sha256 END,
                 version = ?7,
                 updated_at = ?4
             WHERE id = ?8 AND tenant_id = ?9 AND version = ?10`,
          )
          .bind(
            nextStatus,
            body.decision,
            user.id,
            nowIso,
            body.note?.trim() ?? null,
            snapshotSha,
            nextVersion,
            quoteId,
            active.tenantId,
            quote.version,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action:
            body.decision === 'accept'
              ? 'QUOTATION_CUSTOMER_APPROVED'
              : body.decision === 'reject'
                ? 'QUOTATION_CUSTOMER_REJECTED'
                : 'QUOTATION_CLARIFICATION_REQUESTED',
          entityType: 'quotation',
          entityId: quoteId,
          correlationId: c.get('requestId'),
          details: {
            revisionNumber: quote.revision_number,
            totalPaise: quote.total_paise,
            snapshotSha,
            note: body.note?.trim() ?? null,
          },
          createdAt: nowIso,
        }),
      ];

      if (body.decision === 'clarify' && body.note?.trim()) {
        batch.push(
          db
            .prepare(
              `INSERT INTO project_clarifications
               (id, tenant_id, project_id, target_type, target_id, author_user_id, author_role, message_text, created_at)
               VALUES (?1, ?2, ?3, 'quotation', ?4, ?5, ?6, ?7, ?8)`,
            )
            .bind(
              `clr_${crypto.randomUUID()}`,
              active.tenantId,
              quote.project_id,
              quoteId,
              user.id,
              active.roleCode,
              body.note.trim(),
              nowIso,
            ),
        );
      }

      for (const mgrId of managers) {
        batch.push(
          buildNotificationInsert({
            db,
            tenantId: active.tenantId,
            userId: mgrId,
            projectId: quote.project_id,
            eventKey: `quotation.${body.decision}`,
            title:
              body.decision === 'accept'
                ? `Quotation ${quote.quote_number} accepted`
                : body.decision === 'reject'
                  ? `Quotation ${quote.quote_number} declined`
                  : `Clarification requested on ${quote.quote_number}`,
            titleKn:
              body.decision === 'accept'
                ? `ಕೊಟೇಷನ್ ${quote.quote_number} ಒಪ್ಪಲಾಗಿದೆ`
                : body.decision === 'reject'
                  ? `ಕೊಟೇಷನ್ ${quote.quote_number} ನಿರಾಕರಿಸಲಾಗಿದೆ`
                  : `ಕೊಟೇಷನ್ ${quote.quote_number} ಬಗ್ಗೆ ಸ್ಪಷ್ಟನೆ ಕೋರಲಾಗಿದೆ`,
            body:
              body.note?.trim() ??
              `Customer responded to ${quote.quote_number} rev ${quote.revision_number}.`,
            bodyKn:
              body.note?.trim() ??
              `ಗ್ರಾಹಕರು ${quote.quote_number} ಆವೃತ್ತಿ ${quote.revision_number} ಗೆ ಪ್ರತಿಕ್ರಿಯಿಸಿದ್ದಾರೆ.`,
            entityType: 'quotation',
            entityId: quoteId,
            dedupKey: `qt_${quoteId}_${body.decision}_v${nextVersion}`,
            createdAt: nowIso,
          }),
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

  // --- 4. Quote Intelligence -> SmartContract v1 Conversion & Customer Contract Acceptance ---
  routes.post(
    '/quotations/:quoteId/convert-to-contract',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager', 'customer']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const quoteId = c.req.param('quoteId');
      const body = await parseValidatedJson(c, quotationConvertContractSchema);

      const quote = await db
        .prepare(`SELECT * FROM quotations WHERE id = ?1 AND tenant_id = ?2`)
        .bind(quoteId, active.tenantId)
        .first<{
          id: string;
          project_id: string;
          customer_id: string | null;
          quote_number: string;
          revision_number: number;
          status: string;
          work_description: string | null;
          total_paise: number;
          terms_exclusions: string | null;
          payment_schedule_json: string;
          approved_by_user_id: string | null;
          approved_at: string | null;
          converted_contract_id: string | null;
          version: number;
        }>();

      if (!quote) {
        throw new ApiHttpError(404, 'QUOTATION_NOT_FOUND', 'Quotation not found.');
      }
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, quote.project_id);

      const endpoint = `/api/v1/quotations/${quoteId}/convert-to-contract`;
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

      if (quote.status !== 'customer_approved') {
        throw new ApiHttpError(
          409,
          'QUOTATION_NOT_CUSTOMER_APPROVED',
          'Only a customer-approved quotation revision can convert into SmartContract v1.',
        );
      }

      const existingContract = await db
        .prepare(
          `SELECT id, contract_number, contract_stage, current_version_id, agreed_amount_paise, version
           FROM contracts
           WHERE tenant_id = ?1 AND source_quotation_id = ?2 AND contract_stage <> 'superseded'`,
        )
        .bind(active.tenantId, quoteId)
        .first<{
          id: string;
          contract_number: string;
          contract_stage: string;
          current_version_id: string | null;
          agreed_amount_paise: number;
          version: number;
        }>();

      if (existingContract) {
        return c.json({
          ok: true,
          request_id: c.get('requestId'),
          data: {
            contract: {
              id: existingContract.id,
              contractNumber: existingContract.contract_number,
              contractStage: existingContract.contract_stage,
              currentVersionId: existingContract.current_version_id,
              agreedAmountPaise: existingContract.agreed_amount_paise,
              version: existingContract.version,
            },
            alreadyConverted: true,
          },
        });
      }

      const itemsRes = await db
        .prepare(
          `SELECT sort_order, category, description, description_kn, unit,
                  quantity_milli, unit_rate_paise, tax_bps, line_subtotal_paise,
                  line_tax_paise, line_total_paise
           FROM quotation_items WHERE tenant_id = ?1 AND quotation_id = ?2 ORDER BY sort_order ASC`,
        )
        .bind(active.tenantId, quoteId)
        .all();

      const countRow = await db
        .prepare(`SELECT COUNT(*) AS cnt FROM contracts WHERE tenant_id = ?1`)
        .bind(active.tenantId)
        .first<{ cnt: number }>();
      const projectRow = await db
        .prepare(`SELECT version FROM projects WHERE id = ?1 AND tenant_id = ?2`)
        .bind(quote.project_id, active.tenantId)
        .first<{ version: number }>();

      const year = new Date().getUTCFullYear();
      const contractNumber = `CT-${year}-${String((countRow?.cnt ?? 0) + 1).padStart(3, '0')}`;
      const contractId = `ctr_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      let hasActiveApprovingCustomer = false;
      if (quote.approved_by_user_id && quote.approved_at && quote.approved_by_user_id !== user.id) {
        const activeApprover = await db
          .prepare(
            `SELECT id FROM project_memberships
             WHERE tenant_id = ?1 AND project_id = ?2 AND user_id = ?3
               AND project_role = 'customer' AND status = 'active'`,
          )
          .bind(active.tenantId, quote.project_id, quote.approved_by_user_id)
          .first<{ id: string }>();
        hasActiveApprovingCustomer = Boolean(activeApprover);
      }
      const canFinalizeDirectly =
        body.finalizeImmediately &&
        (active.roleCode === 'contractor_owner' || active.roleCode === 'contractor_manager') &&
        hasActiveApprovingCustomer;

      const title =
        body.title ?? `Agreement for ${quote.quote_number} (Rev ${quote.revision_number})`;
      const scopeSummary = quote.work_description ?? `Construction scope per ${quote.quote_number}`;
      const termsText =
        body.termsText ??
        quote.terms_exclusions ??
        'Work proceeds strictly per accepted quotation scope and milestone payment schedule.';

      const versionId = canFinalizeDirectly ? `ctv_${crypto.randomUUID()}` : null;
      const scopeSnapshot = {
        title,
        scopeSummary,
        materialResponsibility: body.materialResponsibility,
        labourResponsibility: body.labourResponsibility,
        exclusions: quote.terms_exclusions,
        items: itemsRes.results ?? [],
      };
      const termsSnapshot = {
        termsText,
        paymentSchedule: JSON.parse(quote.payment_schedule_json || '[]') as unknown[],
        provenance: canFinalizeDirectly ? 'in_app_customer_approved' : 'pending',
      };
      const contentSha256 = await sha256Hex(
        JSON.stringify({
          contractId,
          versionNumber: 1,
          agreedAmountPaise: quote.total_paise,
          scopeSnapshot,
          termsSnapshot,
        }),
      );

      const nextStage = canFinalizeDirectly ? 'accepted_in_app' : 'issued';
      const nextProvenance = canFinalizeDirectly ? 'in_app_customer_approved' : 'pending';

      const responsePayload = {
        ok: true as const,
        request_id: c.get('requestId'),
        data: {
          contract: {
            id: contractId,
            projectId: quote.project_id,
            contractNumber,
            contractStage: nextStage,
            acceptanceProvenance: nextProvenance,
            currentVersionId: versionId,
            agreedAmountPaise: quote.total_paise,
            awaitingContractorCountersign: !canFinalizeDirectly,
            version: 1,
          },
          alreadyConverted: false,
        },
      };

      const batch: D1PreparedStatement[] = [
        db
          .prepare(
            `INSERT INTO contracts
             (id, tenant_id, project_id, customer_id, source_quotation_id, contract_number,
              current_version_id, status, contract_stage, title, scope_summary,
              material_responsibility, labour_responsibility, exclusions, agreed_amount_paise,
              payment_schedule_json, terms_text, acceptance_provenance, issued_at, version, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'active', ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, 1, ?18, ?18)`,
          )
          .bind(
            contractId,
            active.tenantId,
            quote.project_id,
            quote.customer_id,
            quote.id,
            contractNumber,
            versionId,
            nextStage,
            title,
            scopeSummary,
            body.materialResponsibility,
            body.labourResponsibility,
            quote.terms_exclusions,
            quote.total_paise,
            quote.payment_schedule_json,
            termsText,
            nextProvenance,
            nowIso,
          ),
        db
          .prepare(
            `UPDATE quotations SET converted_contract_id = ?1, updated_at = ?2
             WHERE id = ?3 AND tenant_id = ?4`,
          )
          .bind(contractId, nowIso, quote.id, active.tenantId),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: canFinalizeDirectly
            ? 'CONTRACT_CONVERTED_AND_ACTIVATED_V1'
            : 'CONTRACT_CONVERTED_PENDING_CONTRACTOR_APPROVAL',
          entityType: 'contract',
          entityId: contractId,
          correlationId: c.get('requestId'),
          details: {
            sourceQuotationId: quote.id,
            contractNumber,
            agreedAmountPaise: quote.total_paise,
          },
          createdAt: nowIso,
        }),
      ];

      if (canFinalizeDirectly && versionId && quote.approved_by_user_id && quote.approved_at) {
        batch.push(
          db
            .prepare(
              `INSERT INTO contract_versions
               (id, tenant_id, contract_id, version_number, parent_version_id, source_quotation_id,
                source_change_request_id, scope_snapshot_json, terms_json, original_value_paise,
                revised_value_paise, contractor_approved_by, contractor_approved_at,
                customer_approved_by, customer_approved_at, provenance_status, provenance_note,
                content_sha256, created_at)
               VALUES (?1, ?2, ?3, 1, NULL, ?4, NULL, ?5, ?6, ?7, ?7, ?8, ?9, ?10, ?11, 'in_app_customer_approved',
                       'Converted from customer-approved quotation and countersigned by contractor.', ?12, ?9)`,
            )
            .bind(
              versionId,
              active.tenantId,
              contractId,
              quote.id,
              JSON.stringify(scopeSnapshot),
              JSON.stringify(termsSnapshot),
              quote.total_paise,
              user.id,
              nowIso,
              quote.approved_by_user_id,
              quote.approved_at,
              contentSha256,
            ),
        );
        if (projectRow) {
          const nextProjVer = projectRow.version + 1;
          batch.push(
            db
              .prepare(
                `INSERT INTO entity_version_locks (entity_type, entity_id, version_number, locked_at)
                 VALUES ('project', ?1, ?2, ?3)`,
              )
              .bind(quote.project_id, nextProjVer, nowIso),
            db
              .prepare(
                `UPDATE projects SET agreed_contract_paise = ?1, version = ?2, updated_at = ?3
                 WHERE id = ?4 AND tenant_id = ?5 AND version = ?6`,
              )
              .bind(
                quote.total_paise,
                nextProjVer,
                nowIso,
                quote.project_id,
                active.tenantId,
                projectRow.version,
              ),
          );
        }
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

  // Contractor countersign/activate converted agreement v1 OR Customer accepts issued agreement v1
  routes.post(
    '/contracts/:contractId/approve-v1',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager', 'customer']),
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
          project_id: string;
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

      if (!contract) {
        throw new ApiHttpError(404, 'CONTRACT_NOT_FOUND', 'Construction agreement not found.');
      }
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, contract.project_id);

      if (contract.contract_stage !== 'issued') {
        throw new ApiHttpError(
          409,
          'CONTRACT_NOT_AWAITING_APPROVAL',
          'Only issued agreements awaiting signature can be confirmed here.',
        );
      }

      const nowIso = new Date().toISOString();
      const nextVersion = contract.version + 1;
      const batch: D1PreparedStatement[] = [
        db
          .prepare(
            `INSERT INTO entity_version_locks (entity_type, entity_id, version_number, locked_at)
             VALUES ('contract', ?1, ?2, ?3)`,
          )
          .bind(contractId, nextVersion, nowIso),
      ];

      let nextCurrentVersionId = contract.current_version_id;
      if (!contract.current_version_id) {
        if (active.roleCode === 'customer') {
          throw new ApiHttpError(
            403,
            'CONTRACTOR_COUNTERSIGN_REQUIRED',
            'Your contractor must countersign and activate the agreement draft first.',
          );
        }
        if (!contract.source_quotation_id) {
          throw new ApiHttpError(
            409,
            'CUSTOMER_ACCEPTANCE_REQUIRED',
            'In-app agreement activation requires a customer-approved source quotation or direct homeowner acceptance.',
          );
        }

        const [qRow, qItems] = await Promise.all([
          db
            .prepare(
              `SELECT project_id, status, total_paise, terms_exclusions, payment_schedule_json,
                      accepted_snapshot_sha256, approved_by_user_id, approved_at
               FROM quotations WHERE id = ?1 AND tenant_id = ?2`,
            )
            .bind(contract.source_quotation_id, active.tenantId)
            .first<{
              project_id: string;
              status: string;
              total_paise: number;
              terms_exclusions: string | null;
              payment_schedule_json: string;
              accepted_snapshot_sha256: string | null;
              approved_by_user_id: string | null;
              approved_at: string | null;
            }>(),
          db
            .prepare(
              `SELECT sort_order, category, description, description_kn, unit,
                      quantity_milli, unit_rate_paise, tax_bps, line_subtotal_paise,
                      line_tax_paise, line_total_paise
               FROM quotation_items WHERE tenant_id = ?1 AND quotation_id = ?2 ORDER BY sort_order ASC`,
            )
            .bind(active.tenantId, contract.source_quotation_id)
            .all(),
        ]);

        if (
          !qRow ||
          qRow.project_id !== contract.project_id ||
          qRow.status !== 'customer_approved' ||
          !qRow.approved_by_user_id ||
          !qRow.approved_at ||
          !qRow.accepted_snapshot_sha256
        ) {
          throw new ApiHttpError(
            409,
            'CUSTOMER_ACCEPTANCE_REQUIRED',
            'Genuine homeowner approval on the source quotation is required before activating SmartContract v1.',
          );
        }
        if (qRow.approved_by_user_id === user.id) {
          throw new ApiHttpError(
            403,
            'CUSTOMER_IMPERSONATION_FORBIDDEN',
            'Contractor accounts cannot stand in for homeowner approval.',
          );
        }
        const activeCustomerApprover = await db
          .prepare(
            `SELECT id FROM project_memberships
             WHERE tenant_id = ?1 AND project_id = ?2 AND user_id = ?3
               AND project_role = 'customer' AND status = 'active'`,
          )
          .bind(active.tenantId, contract.project_id, qRow.approved_by_user_id)
          .first<{ id: string }>();
        if (!activeCustomerApprover) {
          throw new ApiHttpError(
            403,
            'CUSTOMER_ACCESS_REVOKED',
            'Approving customer no longer holds active access to this project; fresh approval is required.',
          );
        }
        if (
          contract.agreed_amount_paise !== qRow.total_paise ||
          (contract.payment_schedule_json || '[]') !== (qRow.payment_schedule_json || '[]') ||
          (contract.exclusions ?? null) !== (qRow.terms_exclusions ?? null)
        ) {
          throw new ApiHttpError(
            409,
            'CONTRACT_TERMS_MISMATCH_REQUIRES_CUSTOMER_APPROVAL',
            'Agreement terms or amount differ from the accepted quotation; fresh homeowner approval is required.',
          );
        }

        const customerApproverId = qRow.approved_by_user_id;
        const customerApprovedAt = qRow.approved_at;
        const items = qItems.results ?? [];

        const versionId = `ctv_${crypto.randomUUID()}`;
        nextCurrentVersionId = versionId;
        const scopeSnapshot = {
          title: contract.title,
          scopeSummary: contract.scope_summary,
          materialResponsibility: contract.material_responsibility,
          labourResponsibility: contract.labour_responsibility,
          exclusions: contract.exclusions,
          items,
        };
        const termsSnapshot = {
          termsText: contract.terms_text,
          paymentSchedule: JSON.parse(contract.payment_schedule_json || '[]') as unknown[],
          startDate: contract.start_date,
          targetEndDate: contract.target_end_date,
          provenance: 'in_app_customer_approved',
        };
        const contentSha256 = await sha256Hex(
          JSON.stringify({
            contractId,
            versionNumber: 1,
            agreedAmountPaise: contract.agreed_amount_paise,
            scopeSnapshot,
            termsSnapshot,
          }),
        );

        batch.push(
          db
            .prepare(
              `INSERT INTO contract_versions
               (id, tenant_id, contract_id, version_number, parent_version_id, source_quotation_id,
                source_change_request_id, scope_snapshot_json, terms_json, original_value_paise,
                revised_value_paise, contractor_approved_by, contractor_approved_at,
                customer_approved_by, customer_approved_at, provenance_status, provenance_note,
                content_sha256, created_at)
               VALUES (?1, ?2, ?3, 1, NULL, ?4, NULL, ?5, ?6, ?7, ?7, ?8, ?9, ?10, ?11,
                       'in_app_customer_approved', 'SmartContract v1 confirmed by contractor and customer.', ?12, ?9)`,
            )
            .bind(
              versionId,
              active.tenantId,
              contractId,
              contract.source_quotation_id,
              JSON.stringify(scopeSnapshot),
              JSON.stringify(termsSnapshot),
              contract.agreed_amount_paise,
              user.id,
              nowIso,
              customerApproverId,
              customerApprovedAt,
              contentSha256,
            ),
        );
      } else if (active.roleCode !== 'customer') {
        throw new ApiHttpError(
          403,
          'CUSTOMER_ACCEPTANCE_REQUIRED',
          'Homeowner account must confirm acceptance of this issued agreement.',
        );
      }

      batch.push(
        db
          .prepare(
            `UPDATE contracts
             SET current_version_id = ?1, contract_stage = 'accepted_in_app',
                 acceptance_provenance = 'in_app_customer_approved',
                 external_accepted_at = ?2, version = ?3, updated_at = ?2
             WHERE id = ?4 AND tenant_id = ?5 AND version = ?6`,
          )
          .bind(
            nextCurrentVersionId,
            nowIso,
            nextVersion,
            contractId,
            active.tenantId,
            contract.version,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'CONTRACT_IN_APP_AGREED_V1',
          entityType: 'contract',
          entityId: contractId,
          correlationId: c.get('requestId'),
          details: {
            currentVersionId: nextCurrentVersionId,
            contractNumber: contract.contract_number,
          },
          createdAt: nowIso,
        }),
      );

      const projectRow = await db
        .prepare(`SELECT version FROM projects WHERE id = ?1 AND tenant_id = ?2`)
        .bind(contract.project_id, active.tenantId)
        .first<{ version: number }>();
      if (projectRow) {
        const nextProjVer = projectRow.version + 1;
        batch.push(
          db
            .prepare(
              `INSERT INTO entity_version_locks (entity_type, entity_id, version_number, locked_at)
               VALUES ('project', ?1, ?2, ?3)`,
            )
            .bind(contract.project_id, nextProjVer, nowIso),
          db
            .prepare(
              `UPDATE projects SET agreed_contract_paise = ?1, version = ?2, updated_at = ?3
               WHERE id = ?4 AND tenant_id = ?5 AND version = ?6`,
            )
            .bind(
              contract.agreed_amount_paise,
              nextProjVer,
              nowIso,
              contract.project_id,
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
          contractStage: 'accepted_in_app',
          acceptanceProvenance: 'in_app_customer_approved',
          currentVersionId: nextCurrentVersionId,
          version: nextVersion,
        },
      });
    },
  );

  // --- 5. Daily Construction Progress Reports (project_updates) ---
  routes.get(
    '/projects/:projectId/updates',
    requireAuth,
    requireTenantRole([
      'contractor_owner',
      'contractor_manager',
      'supervisor_engineer',
      'accountant',
      'customer',
    ]),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);

      const isCustomer = active.roleCode === 'customer';
      const sql = isCustomer
        ? `SELECT id, project_id, update_date, title, work_completed, current_activity,
                  upcoming_work, delays_or_issues, decisions_required, customer_notes,
                  milestone_ids_json, planned_work_qty_milli, reported_completed_qty_milli,
                  remaining_work_qty_milli, qty_unit, material_shortage_note,
                  equipment_issue_note, progress_claim_kind,
                  status, published_at, version, created_at, updated_at
           FROM project_updates
           WHERE tenant_id = ?1 AND project_id = ?2 AND status IN ('published','corrected')
           ORDER BY update_date DESC, created_at DESC`
        : `SELECT id, project_id, update_date, title, work_completed, current_activity,
                  upcoming_work, delays_or_issues, decisions_required, customer_notes,
                  internal_private_notes, milestone_ids_json, planned_work_qty_milli,
                  reported_completed_qty_milli, remaining_work_qty_milli, qty_unit,
                  material_shortage_note, equipment_issue_note, progress_claim_kind,
                  status, published_at, withdrawn_reason,
                  version, created_at, updated_at
           FROM project_updates
           WHERE tenant_id = ?1 AND project_id = ?2
           ORDER BY update_date DESC, created_at DESC`;

      const rows = await db
        .prepare(sql)
        .bind(active.tenantId, projectId)
        .all<Record<string, unknown>>();
      const updates = (rows.results ?? []).map((u) => {
        const base = {
          id: String(u.id),
          projectId: String(u.project_id),
          updateDate: String(u.update_date),
          title: String(u.title),
          workCompleted: String(u.work_completed),
          currentActivity: String(u.current_activity),
          upcomingWork: (u.upcoming_work as string | null) ?? null,
          delaysOrIssues: (u.delays_or_issues as string | null) ?? null,
          decisionsRequired: (u.decisions_required as string | null) ?? null,
          customerNotes: (u.customer_notes as string | null) ?? null,
          milestoneIds: JSON.parse(
            typeof u.milestone_ids_json === 'string' ? u.milestone_ids_json : '[]',
          ) as string[],
          plannedWorkQtyMilli: (u.planned_work_qty_milli as number | null) ?? null,
          reportedCompletedQtyMilli: (u.reported_completed_qty_milli as number | null) ?? null,
          remainingWorkQtyMilli: (u.remaining_work_qty_milli as number | null) ?? null,
          qtyUnit: (u.qty_unit as string | null) ?? null,
          materialShortageNote: (u.material_shortage_note as string | null) ?? null,
          equipmentIssueNote: (u.equipment_issue_note as string | null) ?? null,
          progressClaimKind: (u.progress_claim_kind as string | null) ?? 'contractor_reported',
          status: String(u.status),
          publishedAt: (u.published_at as string | null) ?? null,
          version: Number(u.version),
          createdAt: String(u.created_at),
          updatedAt: String(u.updated_at),
        };
        return isCustomer
          ? base
          : {
              ...base,
              internalPrivateNotes: (u.internal_private_notes as string | null) ?? null,
              withdrawnReason: (u.withdrawn_reason as string | null) ?? null,
            };
      });

      return c.json({ ok: true, request_id: c.get('requestId'), data: { updates } });
    },
  );

  routes.post(
    '/projects/:projectId/updates',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager', 'supervisor_engineer']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);
      const body = await parseValidatedJson(c, projectUpdateCreateSchema);

      const endpoint = `/api/v1/projects/${projectId}/updates`;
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

      const updateId = `upd_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      const status = body.publishImmediately ? 'published' : 'draft';
      const publishedBy = body.publishImmediately ? user.id : null;
      const publishedAt = body.publishImmediately ? nowIso : null;
      const qtySummary = computeDailySiteWorkQuantities({
        plannedWorkQtyMilli: body.plannedWorkQtyMilli ?? null,
        reportedCompletedQtyMilli: body.reportedCompletedQtyMilli ?? null,
      });

      const responsePayload = {
        ok: true as const,
        request_id: c.get('requestId'),
        data: {
          update: {
            id: updateId,
            projectId,
            updateDate: body.updateDate,
            title: body.title,
            plannedWorkQtyMilli: qtySummary.plannedWorkQtyMilli,
            reportedCompletedQtyMilli: qtySummary.reportedCompletedQtyMilli,
            remainingWorkQtyMilli: qtySummary.remainingWorkQtyMilli,
            qtyUnit: body.qtyUnit ?? null,
            progressClaimKind: body.progressClaimKind,
            status,
            publishedAt,
            version: 1,
          },
        },
      };

      const batch: D1PreparedStatement[] = [
        db
          .prepare(
            `INSERT INTO project_updates
             (id, tenant_id, project_id, update_date, title, work_completed, current_activity,
              upcoming_work, delays_or_issues, decisions_required, customer_notes,
              internal_private_notes, milestone_ids_json, planned_work_qty_milli,
              reported_completed_qty_milli, remaining_work_qty_milli, qty_unit,
              material_shortage_note, equipment_issue_note, progress_claim_kind,
              status, published_by, published_at, version, created_by, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, 1, ?24, ?25, ?25)`,
          )
          .bind(
            updateId,
            active.tenantId,
            projectId,
            body.updateDate,
            body.title,
            body.workCompleted,
            body.currentActivity,
            body.upcomingWork ?? null,
            body.delaysOrIssues ?? null,
            body.decisionsRequired ?? null,
            body.customerNotes ?? null,
            body.internalPrivateNotes ?? null,
            JSON.stringify(body.milestoneIds),
            qtySummary.plannedWorkQtyMilli,
            qtySummary.reportedCompletedQtyMilli,
            qtySummary.remainingWorkQtyMilli,
            body.qtyUnit ?? null,
            body.materialShortageNote ?? null,
            body.equipmentIssueNote ?? null,
            body.progressClaimKind,
            status,
            publishedBy,
            publishedAt,
            user.id,
            nowIso,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: body.publishImmediately
            ? 'PROJECT_UPDATE_PUBLISHED'
            : 'PROJECT_UPDATE_DRAFT_CREATED',
          entityType: 'project_update',
          entityId: updateId,
          correlationId: c.get('requestId'),
          details: { projectId, updateDate: body.updateDate, status },
          createdAt: nowIso,
        }),
      ];

      if (body.publishImmediately) {
        const customerIds = await listProjectCustomerUserIds(db, active.tenantId, projectId);
        for (const custUid of customerIds) {
          batch.push(
            buildNotificationInsert({
              db,
              tenantId: active.tenantId,
              userId: custUid,
              projectId,
              eventKey: 'project_update.published',
              title: `Progress Update: ${body.title}`,
              titleKn: `ಸೈಟ್ ಪ್ರಗತಿ ವರದಿ: ${body.title}`,
              body: body.workCompleted.slice(0, 140),
              bodyKn: body.workCompleted.slice(0, 140),
              entityType: 'project_update',
              entityId: updateId,
              dedupKey: `upd_pub_${updateId}_v1`,
              createdAt: nowIso,
            }),
          );
        }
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

  routes.patch(
    '/project-updates/:updateId',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager', 'supervisor_engineer']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const updateId = c.req.param('updateId');
      const body = await parseValidatedJson(c, projectUpdateDraftPatchSchema);

      const existing = await db
        .prepare(`SELECT * FROM project_updates WHERE id = ?1 AND tenant_id = ?2`)
        .bind(updateId, active.tenantId)
        .first<{
          id: string;
          project_id: string;
          status: string;
          update_date: string;
          title: string;
          work_completed: string;
          current_activity: string;
          upcoming_work: string | null;
          delays_or_issues: string | null;
          decisions_required: string | null;
          customer_notes: string | null;
          internal_private_notes: string | null;
          milestone_ids_json: string;
          version: number;
        }>();

      if (!existing) {
        throw new ApiHttpError(404, 'PROJECT_UPDATE_NOT_FOUND', 'Progress update not found.');
      }
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, existing.project_id);
      if (existing.status !== 'draft') {
        throw new ApiHttpError(
          409,
          'UPDATE_ALREADY_PUBLISHED',
          'Published updates cannot be overwritten directly; use correct or withdraw.',
        );
      }
      if (existing.version !== body.expectedVersion) {
        throw new ApiHttpError(409, 'VERSION_CONFLICT', 'Progress update version mismatch.');
      }

      const nowIso = new Date().toISOString();
      const nextVersion = existing.version + 1;
      await executeAtomicBatch(db, [
        db
          .prepare(
            `UPDATE project_updates
             SET update_date = ?1, title = ?2, work_completed = ?3, current_activity = ?4,
                 upcoming_work = ?5, delays_or_issues = ?6, decisions_required = ?7,
                 customer_notes = ?8, internal_private_notes = ?9, milestone_ids_json = ?10,
                 version = ?11, updated_at = ?12
             WHERE id = ?13 AND tenant_id = ?14 AND version = ?15`,
          )
          .bind(
            body.updateDate ?? existing.update_date,
            body.title ?? existing.title,
            body.workCompleted ?? existing.work_completed,
            body.currentActivity ?? existing.current_activity,
            body.upcomingWork !== undefined ? body.upcomingWork : existing.upcoming_work,
            body.delaysOrIssues !== undefined ? body.delaysOrIssues : existing.delays_or_issues,
            body.decisionsRequired !== undefined
              ? body.decisionsRequired
              : existing.decisions_required,
            body.customerNotes !== undefined ? body.customerNotes : existing.customer_notes,
            body.internalPrivateNotes !== undefined
              ? body.internalPrivateNotes
              : existing.internal_private_notes,
            body.milestoneIds ? JSON.stringify(body.milestoneIds) : existing.milestone_ids_json,
            nextVersion,
            nowIso,
            updateId,
            active.tenantId,
            existing.version,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'PROJECT_UPDATE_DRAFT_EDITED',
          entityType: 'project_update',
          entityId: updateId,
          correlationId: c.get('requestId'),
          details: { nextVersion },
          createdAt: nowIso,
        }),
      ]);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { updateId, version: nextVersion },
      });
    },
  );

  routes.post(
    '/project-updates/:updateId/action',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager', 'supervisor_engineer']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const updateId = c.req.param('updateId');
      const body = await parseValidatedJson(c, projectUpdateActionSchema);

      const existing = await db
        .prepare(`SELECT * FROM project_updates WHERE id = ?1 AND tenant_id = ?2`)
        .bind(updateId, active.tenantId)
        .first<{
          id: string;
          project_id: string;
          title: string;
          work_completed: string;
          current_activity: string;
          upcoming_work: string | null;
          delays_or_issues: string | null;
          decisions_required: string | null;
          customer_notes: string | null;
          status: string;
          version: number;
        }>();

      if (!existing) {
        throw new ApiHttpError(404, 'PROJECT_UPDATE_NOT_FOUND', 'Progress update not found.');
      }
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, existing.project_id);
      if (existing.version !== body.expectedVersion) {
        throw new ApiHttpError(409, 'VERSION_CONFLICT', 'Progress update version mismatch.');
      }

      const nowIso = new Date().toISOString();
      const nextVersion = existing.version + 1;

      if (body.action === 'publish') {
        if (existing.status !== 'draft') {
          throw new ApiHttpError(409, 'UPDATE_NOT_DRAFT', 'Only drafts can be published.');
        }
        const customerIds = await listProjectCustomerUserIds(
          db,
          active.tenantId,
          existing.project_id,
        );
        const batch: D1PreparedStatement[] = [
          db
            .prepare(
              `UPDATE project_updates SET status = 'published', published_by = ?1, published_at = ?2, version = ?3, updated_at = ?2
               WHERE id = ?4 AND tenant_id = ?5 AND version = ?6`,
            )
            .bind(user.id, nowIso, nextVersion, updateId, active.tenantId, existing.version),
          buildAuditInsert(db, {
            tenantId: active.tenantId,
            actorUserId: user.id,
            actorRole: active.roleCode,
            action: 'PROJECT_UPDATE_PUBLISHED',
            entityType: 'project_update',
            entityId: updateId,
            correlationId: c.get('requestId'),
            createdAt: nowIso,
          }),
          ...customerIds.map((custUid) =>
            buildNotificationInsert({
              db,
              tenantId: active.tenantId,
              userId: custUid,
              projectId: existing.project_id,
              eventKey: 'project_update.published',
              title: `Progress Update: ${existing.title}`,
              titleKn: `ಸೈಟ್ ಪ್ರಗತಿ ವರದಿ: ${existing.title}`,
              body: existing.work_completed.slice(0, 140),
              bodyKn: existing.work_completed.slice(0, 140),
              entityType: 'project_update',
              entityId: updateId,
              dedupKey: `upd_pub_${updateId}_v${nextVersion}`,
              createdAt: nowIso,
            }),
          ),
        ];
        await executeAtomicBatch(db, batch);
        return c.json({
          ok: true,
          request_id: c.get('requestId'),
          data: { updateId, status: 'published', version: nextVersion },
        });
      }

      if (body.action === 'withdraw') {
        if (existing.status === 'withdrawn') {
          throw new ApiHttpError(409, 'UPDATE_ALREADY_WITHDRAWN', 'Update already withdrawn.');
        }
        await executeAtomicBatch(db, [
          db
            .prepare(
              `UPDATE project_updates SET status = 'withdrawn', withdrawn_reason = ?1, version = ?2, updated_at = ?3
               WHERE id = ?4 AND tenant_id = ?5 AND version = ?6`,
            )
            .bind(
              body.reason ?? 'Withdrawn by contractor',
              nextVersion,
              nowIso,
              updateId,
              active.tenantId,
              existing.version,
            ),
          buildAuditInsert(db, {
            tenantId: active.tenantId,
            actorUserId: user.id,
            actorRole: active.roleCode,
            action: 'PROJECT_UPDATE_WITHDRAWN',
            entityType: 'project_update',
            entityId: updateId,
            correlationId: c.get('requestId'),
            details: { reason: body.reason ?? null },
            createdAt: nowIso,
          }),
        ]);
        return c.json({
          ok: true,
          request_id: c.get('requestId'),
          data: { updateId, status: 'withdrawn', version: nextVersion },
        });
      }

      // action === 'correct'
      if (existing.status !== 'published' && existing.status !== 'corrected') {
        throw new ApiHttpError(
          409,
          'UPDATE_NOT_PUBLISHED',
          'Only published updates can emit audited corrections.',
        );
      }
      await executeAtomicBatch(db, [
        db
          .prepare(
            `UPDATE project_updates
             SET title = ?1, work_completed = ?2, current_activity = ?3, upcoming_work = ?4,
                 delays_or_issues = ?5, decisions_required = ?6, customer_notes = ?7,
                 status = 'corrected', version = ?8, updated_at = ?9
             WHERE id = ?10 AND tenant_id = ?11 AND version = ?12`,
          )
          .bind(
            body.title ?? existing.title,
            body.workCompleted ?? existing.work_completed,
            body.currentActivity ?? existing.current_activity,
            body.upcomingWork !== undefined ? body.upcomingWork : existing.upcoming_work,
            body.delaysOrIssues !== undefined ? body.delaysOrIssues : existing.delays_or_issues,
            body.decisionsRequired !== undefined
              ? body.decisionsRequired
              : existing.decisions_required,
            body.customerNotes !== undefined ? body.customerNotes : existing.customer_notes,
            nextVersion,
            nowIso,
            updateId,
            active.tenantId,
            existing.version,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'PROJECT_UPDATE_CORRECTED',
          entityType: 'project_update',
          entityId: updateId,
          correlationId: c.get('requestId'),
          details: { reason: body.reason ?? 'Audited correction' },
          createdAt: nowIso,
        }),
      ]);
      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { updateId, status: 'corrected', version: nextVersion },
      });
    },
  );

  // --- 6. Stage-Wise Construction Payment Requests (invoices) & Customer Reporting ---
  routes.get(
    '/projects/:projectId/payment-requests',
    requireAuth,
    requireTenantRole(['contractor_owner', 'contractor_manager', 'accountant', 'customer']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);

      const isCustomer = active.roleCode === 'customer';
      const [invRes, payRes, contractRow] = await Promise.all([
        db
          .prepare(
            `SELECT id, contract_version_id, milestone_id, invoice_number, title, description,
                    amount_paise, tax_bps, tax_paise, total_paise, due_date, status, notes,
                    variance_override_note, issued_at, cancelled_at, cancel_reason, version, created_at
             FROM invoices
             WHERE tenant_id = ?1 AND project_id = ?2 ${isCustomer ? "AND status <> 'draft'" : ''}
             ORDER BY created_at DESC`,
          )
          .bind(active.tenantId, projectId)
          .all<{
            id: string;
            contract_version_id: string;
            milestone_id: string | null;
            invoice_number: string;
            title: string;
            description: string | null;
            amount_paise: number;
            tax_bps: number;
            tax_paise: number;
            total_paise: number;
            due_date: string | null;
            status: StageInvoiceInput['status'];
            notes: string | null;
            variance_override_note: string | null;
            issued_at: string | null;
            cancelled_at: string | null;
            cancel_reason: string | null;
            version: number;
            created_at: string;
          }>(),
        db
          .prepare(
            `SELECT invoice_id, direction, status, amount_paise FROM payment_transactions
             WHERE tenant_id = ?1 AND project_id = ?2`,
          )
          .bind(active.tenantId, projectId)
          .all<{
            invoice_id: string | null;
            direction: PaymentRecordInput['direction'];
            status: PaymentRecordInput['status'];
            amount_paise: number;
          }>(),
        db
          .prepare(
            `SELECT id, agreed_amount_paise, current_version_id FROM contracts
             WHERE tenant_id = ?1 AND project_id = ?2 AND contract_stage <> 'superseded'
             ORDER BY updated_at DESC LIMIT 1`,
          )
          .bind(active.tenantId, projectId)
          .first<{ id: string; agreed_amount_paise: number; current_version_id: string | null }>(),
      ]);

      const invoices = invRes.results ?? [];
      const summary = buildCustomerFinancialSummary({
        originalContractValuePaise: contractRow?.agreed_amount_paise ?? 0,
        revisedContractValuePaise: contractRow?.agreed_amount_paise ?? 0,
        invoices: invoices.map((i) => ({ id: i.id, totalPaise: i.total_paise, status: i.status })),
        payments: (payRes.results ?? []).map((p) => ({
          direction: p.direction,
          status: p.status,
          amountPaise: p.amount_paise,
          invoiceId: p.invoice_id,
        })),
      });
      const allocMap = new Map(summary.invoiceAllocations.map((a) => [a.id, a]));

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          paymentRequests: invoices.map((inv) => {
            const alloc = allocMap.get(inv.id);
            return {
              id: inv.id,
              contractVersionId: inv.contract_version_id,
              milestoneId: inv.milestone_id,
              invoiceNumber: inv.invoice_number,
              title: inv.title,
              description: inv.description,
              amountPaise: inv.amount_paise,
              taxBps: inv.tax_bps,
              taxPaise: inv.tax_paise,
              totalPaise: inv.total_paise,
              allocatedPaidPaise: alloc?.allocatedPaidPaise ?? 0,
              remainingDuePaise: alloc?.remainingDuePaise ?? inv.total_paise,
              dueDate: inv.due_date,
              status: alloc?.derivedStatus ?? inv.status,
              notes: inv.notes,
              issuedAt: inv.issued_at,
              cancelledAt: inv.cancelled_at,
              cancelReason: inv.cancel_reason,
              version: inv.version,
              createdAt: inv.created_at,
            };
          }),
          summary,
        },
      });
    },
  );

  routes.post(
    '/projects/:projectId/payment-requests',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager', 'accountant']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);
      const body = await parseValidatedJson(c, stagePaymentRequestCreateSchema);

      const endpoint = `/api/v1/projects/${projectId}/payment-requests`;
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

      const contractRow = await db
        .prepare(
          `SELECT id, current_version_id, agreed_amount_paise, contract_stage
           FROM contracts
           WHERE tenant_id = ?1 AND project_id = ?2 AND contract_stage IN ('accepted_in_app','externally_agreed')
           ORDER BY updated_at DESC LIMIT 1`,
        )
        .bind(active.tenantId, projectId)
        .first<{
          id: string;
          current_version_id: string | null;
          agreed_amount_paise: number;
          contract_stage: string;
        }>();

      if (!contractRow || !contractRow.current_version_id) {
        throw new ApiHttpError(
          409,
          'CONTRACT_ACCEPTANCE_REQUIRED',
          'An accepted SmartContract v1 is required before issuing stage payment requests.',
        );
      }

      if (body.contractVersionId && body.contractVersionId !== contractRow.current_version_id) {
        throw new ApiHttpError(
          409,
          'CONTRACT_VERSION_INVALID',
          'Supplied contractVersionId is missing, superseded, or belongs to another project.',
        );
      }
      const resolvedContractVersionId = contractRow.current_version_id;

      if (body.milestoneId) {
        const msRow = await db
          .prepare(
            `SELECT id FROM project_milestones WHERE id = ?1 AND tenant_id = ?2 AND project_id = ?3`,
          )
          .bind(body.milestoneId, active.tenantId, projectId)
          .first<{ id: string }>();
        if (!msRow) {
          throw new ApiHttpError(
            404,
            'MILESTONE_NOT_FOUND',
            'Referenced milestone was not found in this project.',
          );
        }
      }

      const existingSumRow = await db
        .prepare(
          `SELECT COALESCE(SUM(total_paise), 0) AS active_sum
           FROM invoices WHERE tenant_id = ?1 AND project_id = ?2 AND status IN ('issued','partially_paid','paid')`,
        )
        .bind(active.tenantId, projectId)
        .first<{ active_sum: number }>();

      const totals = calculateStageInvoiceTotal(body.amountPaise, body.taxBps);
      assertStageInvoiceAllocationWithinContract({
        agreedContractValuePaise: contractRow?.agreed_amount_paise ?? 0,
        existingActiveInvoicesTotalPaise: existingSumRow?.active_sum ?? 0,
        newInvoiceTotalPaise: totals.totalPaise,
        varianceOverrideNote: body.varianceOverrideNote ?? null,
      });

      const countRow = await db
        .prepare(`SELECT COUNT(*) AS cnt FROM invoices WHERE tenant_id = ?1`)
        .bind(active.tenantId)
        .first<{ cnt: number }>();
      const year = new Date().getUTCFullYear();
      const invoiceNumber = `PR-${year}-${String((countRow?.cnt ?? 0) + 1).padStart(3, '0')}`;
      const invoiceId = `invq_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      const status = body.issueImmediately ? 'issued' : 'draft';
      const issuedAt = body.issueImmediately ? nowIso : null;

      const responsePayload = {
        ok: true as const,
        request_id: c.get('requestId'),
        data: {
          paymentRequest: {
            id: invoiceId,
            projectId,
            contractVersionId: resolvedContractVersionId,
            milestoneId: body.milestoneId ?? null,
            invoiceNumber,
            title: body.title,
            amountPaise: totals.amountPaise,
            taxBps: body.taxBps,
            taxPaise: totals.taxPaise,
            totalPaise: totals.totalPaise,
            dueDate: body.dueDate ?? null,
            status,
            issuedAt,
            version: 1,
          },
        },
      };

      const batch: D1PreparedStatement[] = [
        db
          .prepare(
            `INSERT INTO invoices
             (id, tenant_id, project_id, contract_version_id, milestone_id, invoice_number, title,
              description, amount_paise, tax_bps, tax_paise, total_paise, due_date, status, notes,
              variance_override_note, issued_at, version, created_by, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, 1, ?18, ?19, ?19)`,
          )
          .bind(
            invoiceId,
            active.tenantId,
            projectId,
            resolvedContractVersionId,
            body.milestoneId ?? null,
            invoiceNumber,
            body.title,
            body.description ?? null,
            totals.amountPaise,
            body.taxBps,
            totals.taxPaise,
            totals.totalPaise,
            body.dueDate ?? null,
            status,
            body.notes ?? null,
            body.varianceOverrideNote ?? null,
            issuedAt,
            user.id,
            nowIso,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: body.issueImmediately
            ? 'STAGE_PAYMENT_REQUEST_ISSUED'
            : 'STAGE_PAYMENT_REQUEST_DRAFTED',
          entityType: 'invoice',
          entityId: invoiceId,
          correlationId: c.get('requestId'),
          details: {
            invoiceNumber,
            totalPaise: totals.totalPaise,
            contractVersionId: resolvedContractVersionId,
          },
          createdAt: nowIso,
        }),
      ];

      if (body.issueImmediately) {
        const customerIds = await listProjectCustomerUserIds(db, active.tenantId, projectId);
        for (const custUid of customerIds) {
          batch.push(
            buildNotificationInsert({
              db,
              tenantId: active.tenantId,
              userId: custUid,
              projectId,
              eventKey: 'payment_request.issued',
              title: `Stage Payment Request ${invoiceNumber}`,
              titleKn: `ಹಂತದ ಪಾವತಿ ವಿನಂತಿ ${invoiceNumber}`,
              body: body.title,
              bodyKn: body.title,
              entityType: 'invoice',
              entityId: invoiceId,
              dedupKey: `inv_iss_${invoiceId}_v1`,
              createdAt: nowIso,
            }),
          );
        }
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
    '/payment-requests/:invoiceId/action',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager', 'accountant']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const invoiceId = c.req.param('invoiceId');
      const body = await parseValidatedJson(c, stagePaymentRequestActionSchema);

      const inv = await db
        .prepare(`SELECT * FROM invoices WHERE id = ?1 AND tenant_id = ?2`)
        .bind(invoiceId, active.tenantId)
        .first<{
          id: string;
          project_id: string;
          invoice_number: string;
          title: string;
          status: string;
          version: number;
        }>();

      if (!inv) {
        throw new ApiHttpError(404, 'PAYMENT_REQUEST_NOT_FOUND', 'Payment request not found.');
      }
      if (inv.version !== body.expectedVersion) {
        throw new ApiHttpError(409, 'VERSION_CONFLICT', 'Payment request version mismatch.');
      }

      const nowIso = new Date().toISOString();
      const nextVersion = inv.version + 1;
      if (body.action === 'issue') {
        if (inv.status !== 'draft') {
          throw new ApiHttpError(
            409,
            'PAYMENT_REQUEST_ALREADY_ISSUED',
            'Only drafts can be issued.',
          );
        }
        const customerIds = await listProjectCustomerUserIds(db, active.tenantId, inv.project_id);
        await executeAtomicBatch(db, [
          db
            .prepare(
              `UPDATE invoices SET status = 'issued', issued_at = ?1, version = ?2, updated_at = ?1
               WHERE id = ?3 AND tenant_id = ?4 AND version = ?5`,
            )
            .bind(nowIso, nextVersion, invoiceId, active.tenantId, inv.version),
          buildAuditInsert(db, {
            tenantId: active.tenantId,
            actorUserId: user.id,
            actorRole: active.roleCode,
            action: 'STAGE_PAYMENT_REQUEST_ISSUED',
            entityType: 'invoice',
            entityId: invoiceId,
            correlationId: c.get('requestId'),
            createdAt: nowIso,
          }),
          ...customerIds.map((custUid) =>
            buildNotificationInsert({
              db,
              tenantId: active.tenantId,
              userId: custUid,
              projectId: inv.project_id,
              eventKey: 'payment_request.issued',
              title: `Stage Payment Request ${inv.invoice_number}`,
              titleKn: `ಹಂತದ ಪಾವತಿ ವಿನಂತಿ ${inv.invoice_number}`,
              body: inv.title,
              bodyKn: inv.title,
              entityType: 'invoice',
              entityId: invoiceId,
              dedupKey: `inv_iss_${invoiceId}_v${nextVersion}`,
              createdAt: nowIso,
            }),
          ),
        ]);
        return c.json({
          ok: true,
          request_id: c.get('requestId'),
          data: { invoiceId, status: 'issued', version: nextVersion },
        });
      }

      if (inv.status === 'void') {
        throw new ApiHttpError(
          409,
          'PAYMENT_REQUEST_ALREADY_VOID',
          'Request is already cancelled.',
        );
      }
      await executeAtomicBatch(db, [
        db
          .prepare(
            `UPDATE invoices SET status = 'void', cancelled_at = ?1, cancel_reason = ?2, version = ?3, updated_at = ?1
             WHERE id = ?4 AND tenant_id = ?5 AND version = ?6`,
          )
          .bind(
            nowIso,
            body.reason ?? 'Cancelled by contractor',
            nextVersion,
            invoiceId,
            active.tenantId,
            inv.version,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'STAGE_PAYMENT_REQUEST_CANCELLED',
          entityType: 'invoice',
          entityId: invoiceId,
          correlationId: c.get('requestId'),
          details: { reason: body.reason ?? null },
          createdAt: nowIso,
        }),
      ]);
      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { invoiceId, status: 'void', version: nextVersion },
      });
    },
  );

  // Customer Reports Externally Completed Payment (Strictly Pending Verification!)
  routes.post(
    '/customer/projects/:projectId/payment-reports',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['customer']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);
      const body = await parseValidatedJson(c, customerPaymentReportSchema);

      const endpoint = `/api/v1/customer/projects/${projectId}/payment-reports`;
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

      if (body.invoiceId) {
        const inv = await db
          .prepare(
            `SELECT id FROM invoices WHERE id = ?1 AND tenant_id = ?2 AND project_id = ?3 AND status IN ('issued','partially_paid')`,
          )
          .bind(body.invoiceId, active.tenantId, projectId)
          .first<{ id: string }>();
        if (!inv) {
          throw new ApiHttpError(
            404,
            'PAYMENT_REQUEST_NOT_FOUND',
            'Target active stage payment request not found for this project.',
          );
        }
      }

      if (body.referenceNo) {
        const dup = await db
          .prepare(
            `SELECT id FROM payment_transactions
             WHERE tenant_id = ?1 AND project_id = ?2 AND LOWER(reference_no) = LOWER(?3) AND status <> 'reversed'`,
          )
          .bind(active.tenantId, projectId, body.referenceNo.trim())
          .first<{ id: string }>();
        if (dup) {
          throw new ApiHttpError(
            409,
            'DUPLICATE_PAYMENT_REFERENCE',
            'A payment report or receipt with this reference number already exists.',
          );
        }
      }

      const paymentId = `pay_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      const managers = await listTenantManagerUserIds(db, active.tenantId);

      const responsePayload = {
        ok: true as const,
        request_id: c.get('requestId'),
        data: {
          payment: {
            id: paymentId,
            projectId,
            invoiceId: body.invoiceId ?? null,
            direction: 'customer_payment',
            paymentKind: body.paymentKind,
            method: body.method,
            referenceNo: body.referenceNo?.trim() ?? null,
            description: body.description ?? null,
            amountPaise: body.amountPaise,
            receivedAt: body.receivedAt,
            status: 'pending',
            reportedByRole: 'customer',
          },
        },
      };

      const batch: D1PreparedStatement[] = [
        db
          .prepare(
            `INSERT INTO payment_transactions
             (id, tenant_id, project_id, invoice_id, direction, payment_kind, method,
              reference_no, description, status, reported_by_role, amount_paise, received_at, recorded_by, created_at)
             VALUES (?1, ?2, ?3, ?4, 'customer_payment', ?5, ?6, ?7, ?8, 'pending', 'customer', ?9, ?10, ?11, ?12)`,
          )
          .bind(
            paymentId,
            active.tenantId,
            projectId,
            body.invoiceId ?? null,
            body.paymentKind,
            body.method,
            body.referenceNo?.trim() ?? null,
            body.description ?? null,
            body.amountPaise,
            body.receivedAt,
            user.id,
            nowIso,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: 'customer',
          action: 'CUSTOMER_PAYMENT_REPORTED_PENDING',
          entityType: 'payment_transaction',
          entityId: paymentId,
          correlationId: c.get('requestId'),
          details: { projectId, amountPaise: body.amountPaise, method: body.method },
          createdAt: nowIso,
        }),
        ...managers.map((mgrId) =>
          buildNotificationInsert({
            db,
            tenantId: active.tenantId,
            userId: mgrId,
            projectId,
            eventKey: 'payment.reported_by_customer',
            title: 'Customer reported payment for verification',
            titleKn: 'ಗ್ರಾಹಕರು ಪಾವತಿ ವರದಿ ಮಾಡಿದ್ದಾರೆ — ದೃಢೀಕರಿಸಿ',
            body: `${body.method.toUpperCase()} payment reported on ${body.receivedAt}.`,
            bodyKn: `${body.receivedAt} ರಂದು ಪಾವತಿ ವರದಿಯಾಗಿದೆ; ಬ್ಯಾಂಕ್ ಪರಿಶೀಲಿಸಿ ದೃಢೀಕರಿಸಿ.`,
            entityType: 'payment_transaction',
            entityId: paymentId,
            dedupKey: `pay_rep_${paymentId}`,
            createdAt: nowIso,
          }),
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

  // --- 7. Structured Project Clarifications ---
  routes.get(
    '/projects/:projectId/clarifications',
    requireAuth,
    requireTenantRole([
      'contractor_owner',
      'contractor_manager',
      'supervisor_engineer',
      'accountant',
      'customer',
    ]),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);

      const rows = await db
        .prepare(
          `SELECT pc.id, pc.target_type, pc.target_id, pc.author_role, u.display_name AS author_name,
                  pc.message_text, pc.created_at
           FROM project_clarifications pc
           JOIN users u ON u.id = pc.author_user_id
           WHERE pc.tenant_id = ?1 AND pc.project_id = ?2
           ORDER BY pc.created_at DESC LIMIT 60`,
        )
        .bind(active.tenantId, projectId)
        .all();

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { clarifications: rows.results ?? [] },
      });
    },
  );

  routes.post(
    '/projects/:projectId/clarifications',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole([
      'contractor_owner',
      'contractor_manager',
      'supervisor_engineer',
      'customer',
    ]),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);
      const body = await parseValidatedJson(c, clarificationCreateSchema);

      const endpoint = `/api/v1/projects/${projectId}/clarifications`;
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

      const clarificationId = `clr_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      const recipients =
        active.roleCode === 'customer'
          ? await listTenantManagerUserIds(db, active.tenantId)
          : await listProjectCustomerUserIds(db, active.tenantId, projectId);

      const responsePayload = {
        ok: true as const,
        request_id: c.get('requestId'),
        data: {
          clarification: {
            id: clarificationId,
            projectId,
            targetType: body.targetType,
            targetId: body.targetId ?? null,
            authorRole: active.roleCode,
            authorName: user.displayName,
            messageText: body.messageText,
            createdAt: nowIso,
          },
        },
      };

      const batch: D1PreparedStatement[] = [
        db
          .prepare(
            `INSERT INTO project_clarifications
             (id, tenant_id, project_id, target_type, target_id, author_user_id, author_role, message_text, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`,
          )
          .bind(
            clarificationId,
            active.tenantId,
            projectId,
            body.targetType,
            body.targetId ?? null,
            user.id,
            active.roleCode,
            body.messageText,
            nowIso,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'PROJECT_CLARIFICATION_POSTED',
          entityType: 'project_clarification',
          entityId: clarificationId,
          correlationId: c.get('requestId'),
          details: { projectId, targetType: body.targetType },
          createdAt: nowIso,
        }),
        ...recipients.map((uid) =>
          buildNotificationInsert({
            db,
            tenantId: active.tenantId,
            userId: uid,
            projectId,
            eventKey: 'project.clarification',
            title: 'New project message',
            titleKn: 'ಹೊಸ ಸೈಟ್ ಸಂದೇಶ',
            body: body.messageText.slice(0, 140),
            bodyKn: body.messageText.slice(0, 140),
            entityType: body.targetType,
            entityId: body.targetId ?? projectId,
            dedupKey: `clr_${clarificationId}`,
            createdAt: nowIso,
          }),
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

  // --- 8. Authorized In-App Notification Centre ---
  routes.get('/notifications', requireAuth, async (c) => {
    const db = requireDb(c.env?.DB);
    const user = c.get('user')!;
    const active = c.get('activeMembership');
    const tenantScope = active?.tenantId;

    if (!tenantScope) {
      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { notifications: [], unreadCount: 0 },
      });
    }

    const activeAccessFilter = isTenantWideRole(active.roleCode)
      ? ''
      : `AND (n.project_id IS NULL OR EXISTS (
           SELECT 1 FROM project_memberships pm
           WHERE pm.tenant_id = n.tenant_id AND pm.project_id = n.project_id
             AND pm.user_id = n.user_id AND pm.status = 'active'
         ))`;

    const [rows, unreadCountRow] = await Promise.all([
      db
        .prepare(
          `SELECT n.id, n.project_id, n.event_key, n.title, n.title_kn, n.body, n.body_kn,
                  n.entity_type, n.entity_id, n.params_json, n.read_at, n.created_at
           FROM notifications n
           WHERE n.tenant_id = ?1 AND n.user_id = ?2 ${activeAccessFilter}
           ORDER BY n.created_at DESC LIMIT 40`,
        )
        .bind(tenantScope, user.id)
        .all<{
          id: string;
          project_id: string | null;
          event_key: string | null;
          title: string;
          title_kn: string | null;
          body: string;
          body_kn: string | null;
          entity_type: string | null;
          entity_id: string | null;
          params_json: string | null;
          read_at: string | null;
          created_at: string;
        }>(),
      db
        .prepare(
          `SELECT COUNT(*) AS cnt
           FROM notifications n
           WHERE n.tenant_id = ?1 AND n.user_id = ?2 AND n.read_at IS NULL ${activeAccessFilter}`,
        )
        .bind(tenantScope, user.id)
        .first<{ cnt: number }>(),
    ]);

    const list = (rows.results ?? []).map((n) => ({
      id: n.id,
      projectId: n.project_id,
      eventKey: n.event_key,
      title: n.title,
      titleKn: n.title_kn,
      body: n.body,
      bodyKn: n.body_kn,
      entityType: n.entity_type,
      entityId: n.entity_id,
      params: n.params_json ? (JSON.parse(n.params_json) as Record<string, unknown>) : null,
      readAt: n.read_at,
      createdAt: n.created_at,
    }));

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: {
        notifications: list,
        unreadCount: Number(unreadCountRow?.cnt ?? 0),
      },
    });
  });

  routes.post('/notifications/:id/read', requireAuth, requireCsrf, async (c) => {
    const db = requireDb(c.env?.DB);
    const user = c.get('user')!;
    const active = c.get('activeMembership');
    if (!active) {
      throw new ApiHttpError(403, 'NO_ACTIVE_WORKSPACE', 'Select a workspace first.');
    }
    const notifId = c.req.param('id');
    const nowIso = new Date().toISOString();
    const accessGuard = isTenantWideRole(active.roleCode)
      ? ''
      : `AND (project_id IS NULL OR EXISTS (
           SELECT 1 FROM project_memberships pm
           WHERE pm.tenant_id = notifications.tenant_id AND pm.project_id = notifications.project_id
             AND pm.user_id = notifications.user_id AND pm.status = 'active'
         ))`;

    const res = await db
      .prepare(
        `UPDATE notifications SET read_at = COALESCE(read_at, ?1)
         WHERE id = ?2 AND tenant_id = ?3 AND user_id = ?4 ${accessGuard}`,
      )
      .bind(nowIso, notifId, active.tenantId, user.id)
      .run();

    if ((res.meta.changes ?? 0) === 0) {
      throw new ApiHttpError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found.');
    }

    return c.json({ ok: true, request_id: c.get('requestId'), data: { read: true } });
  });

  routes.post('/notifications/read-all', requireAuth, requireCsrf, async (c) => {
    const db = requireDb(c.env?.DB);
    const user = c.get('user')!;
    const active = c.get('activeMembership');
    if (!active) {
      throw new ApiHttpError(403, 'NO_ACTIVE_WORKSPACE', 'Select a workspace first.');
    }
    const nowIso = new Date().toISOString();
    const accessGuard = isTenantWideRole(active.roleCode)
      ? ''
      : `AND (project_id IS NULL OR EXISTS (
           SELECT 1 FROM project_memberships pm
           WHERE pm.tenant_id = notifications.tenant_id AND pm.project_id = notifications.project_id
             AND pm.user_id = notifications.user_id AND pm.status = 'active'
         ))`;

    await db
      .prepare(
        `UPDATE notifications SET read_at = ?1
         WHERE tenant_id = ?2 AND user_id = ?3 AND read_at IS NULL ${accessGuard}`,
      )
      .bind(nowIso, active.tenantId, user.id)
      .run();

    return c.json({ ok: true, request_id: c.get('requestId'), data: { allRead: true } });
  });

  // --- 9. Honest Deferred Project Media Status Boundary ---
  routes.get(
    '/projects/:projectId/media',
    requireAuth,
    requireTenantRole([
      'contractor_owner',
      'contractor_manager',
      'supervisor_engineer',
      'accountant',
      'customer',
    ]),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);
      const storage = resolveStorageAdapter(c.env?.STORAGE_MODE);

      const whereExtra = isTenantWideRole(active.roleCode)
        ? ''
        : "AND visibility = 'customer_shared'";

      const rows = await db
        .prepare(
          `SELECT id, mime_type, visibility, description, captured_at, milestone_id, created_at
           FROM media_assets
           WHERE tenant_id = ?1 AND project_id = ?2 AND revoked_at IS NULL ${whereExtra}
           ORDER BY created_at DESC`,
        )
        .bind(active.tenantId, projectId)
        .all();

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          capabilities: storage.capabilities(),
          items: rows.results ?? [],
        },
      });
    },
  );

  routes.post(
    '/projects/:projectId/media',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole([
      'contractor_owner',
      'contractor_manager',
      'supervisor_engineer',
      'customer',
    ]),
    async (c) => {
      const storage = resolveStorageAdapter(c.env?.STORAGE_MODE);
      await storage.putObject({
        objectKey: 'deferred',
        mimeType: 'application/octet-stream',
        body: new ArrayBuffer(0),
      });
      return c.json({ ok: false });
    },
  );

  // --- 10. Consolidated Multi-Site Evening Remote Monitoring Summary ---
  routes.get(
    '/contractor/monitoring/daily-summary',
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
      const targetDate = c.req.query('date')?.trim() || todayIstDate();

      const projectsSql = isTenantWideRole(active.roleCode)
        ? `SELECT id, code, name, name_kn, status, city FROM projects
           WHERE tenant_id = ?1 AND archived_at IS NULL AND status IN ('planning','active')
           ORDER BY updated_at DESC`
        : `SELECT p.id, p.code, p.name, p.name_kn, p.status, p.city FROM projects p
           JOIN project_memberships pm ON pm.tenant_id = p.tenant_id AND pm.project_id = p.id
           WHERE p.tenant_id = ?1 AND pm.user_id = ?2 AND pm.status = 'active'
             AND p.archived_at IS NULL AND p.status IN ('planning','active')
           ORDER BY p.updated_at DESC`;

      const [projRes, updRes, attRes] = await Promise.all([
        isTenantWideRole(active.roleCode)
          ? db.prepare(projectsSql).bind(active.tenantId).all<{
              id: string;
              code: string;
              name: string;
              name_kn: string | null;
              status: string;
              city: string;
            }>()
          : db.prepare(projectsSql).bind(active.tenantId, user.id).all<{
              id: string;
              code: string;
              name: string;
              name_kn: string | null;
              status: string;
              city: string;
            }>(),
        db
          .prepare(
            `SELECT id, project_id, title, work_completed, delays_or_issues,
                    material_shortage_note, equipment_issue_note, progress_claim_kind,
                    planned_work_qty_milli, reported_completed_qty_milli, remaining_work_qty_milli, qty_unit, status
             FROM project_updates
             WHERE tenant_id = ?1 AND update_date = ?2 AND status <> 'withdrawn'
             ORDER BY updated_at DESC`,
          )
          .bind(active.tenantId, targetDate)
          .all<{
            id: string;
            project_id: string;
            title: string;
            work_completed: string;
            delays_or_issues: string | null;
            material_shortage_note: string | null;
            equipment_issue_note: string | null;
            progress_claim_kind: string;
            planned_work_qty_milli: number | null;
            reported_completed_qty_milli: number | null;
            remaining_work_qty_milli: number | null;
            qty_unit: string | null;
            status: string;
          }>(),
        db
          .prepare(
            `SELECT project_id, COUNT(*) AS workers_present
             FROM attendance_logs
             WHERE tenant_id = ?1 AND work_date = ?2 AND shift_units_milli > 0
             GROUP BY project_id`,
          )
          .bind(active.tenantId, targetDate)
          .all<{ project_id: string; workers_present: number }>(),
      ]);

      const attByProj = new Map(
        (attRes.results ?? []).map((a) => [a.project_id, Number(a.workers_present)]),
      );
      const updByProj = new Map<string, NonNullable<typeof updRes.results>>();
      for (const u of updRes.results ?? []) {
        const list = updByProj.get(u.project_id) ?? [];
        list.push(u);
        updByProj.set(u.project_id, list);
      }

      const sites = (projRes.results ?? []).map((p) => {
        const siteUpdates = updByProj.get(p.id) ?? [];
        const latest = siteUpdates[0] ?? null;
        return {
          projectId: p.id,
          code: p.code,
          name: p.name,
          nameKn: p.name_kn,
          city: p.city,
          status: p.status,
          hasReportToday: siteUpdates.length > 0,
          reportsCountToday: siteUpdates.length,
          workersPresentToday: attByProj.get(p.id) ?? 0,
          hasMaterialShortage: siteUpdates.some((u) => Boolean(u.material_shortage_note?.trim())),
          hasEquipmentIssue: siteUpdates.some((u) => Boolean(u.equipment_issue_note?.trim())),
          hasDelayFlag: siteUpdates.some((u) => Boolean(u.delays_or_issues?.trim())),
          latestUpdate: latest
            ? {
                id: latest.id,
                title: latest.title,
                workCompleted: latest.work_completed,
                delaysOrIssues: latest.delays_or_issues,
                materialShortageNote: latest.material_shortage_note,
                equipmentIssueNote: latest.equipment_issue_note,
                progressClaimKind: latest.progress_claim_kind,
                plannedWorkQtyMilli: latest.planned_work_qty_milli,
                reportedCompletedQtyMilli: latest.reported_completed_qty_milli,
                remainingWorkQtyMilli: latest.remaining_work_qty_milli,
                qtyUnit: latest.qty_unit,
                status: latest.status,
              }
            : null,
        };
      });

      const missingReportsCount = sites.filter((s) => !s.hasReportToday).length;
      const reportedSitesCount = sites.length - missingReportsCount;

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          date: targetDate,
          totalActiveSites: sites.length,
          reportedSitesCount,
          missingReportsCount,
          sitesWithIssuesCount: sites.filter(
            (s) => s.hasMaterialShortage || s.hasEquipmentIssue || s.hasDelayFlag,
          ).length,
          sites,
        },
      });
    },
  );

  return routes;
}
