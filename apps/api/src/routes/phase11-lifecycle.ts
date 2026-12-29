import { Hono } from 'hono';
import {
  buildingCreateSchema,
  buildingEngagementCreateSchema,
  projectCompleteSchema,
  projectHandoverSchema,
  warrantyDefectCreateSchema,
} from '@gahariel/schemas';
import {
  computeProjectLifecycleStates,
  summarizeBuildingEngagements,
  summarizeProjectPayments,
  summarizeWorkerWages,
  type PaymentRecordInput,
  type WageLedgerEntryInput,
} from '@gahariel/domain';
import { ApiHttpError, buildAuditInsert, executeAtomicBatch, requireDb } from '../lib/d1.js';
import { prepareProjectQuotaReservationStatements } from '../lib/entitlement-service.js';
import {
  buildIdempotencyInsert,
  resolveIdempotency,
  verifyCustomerInTenant,
  verifyProjectAccess,
} from '../lib/phase3-helpers.js';
import { parseValidatedJson } from '../lib/validation.js';
import {
  requireAuth,
  requireCsrf,
  requireEntitledTenantRole,
  requireTenantRole,
} from '../middleware/auth.js';
import type { AppEnv } from '../types.js';

const NON_GOVERNMENT_HANDOVER_DISCLAIMER = {
  en: 'Digital handover in Gahariel records construction completion and participant acknowledgements only. It is NOT a government completion certificate, occupancy certificate, licensed structural engineering certification, or legal transfer of property title.',
  kn: 'ಗಹಾರಿಯೆಲ್ ಡಿಜಿಟಲ್ ಹಸ್ತಾಂತರವು ಕಾಮಗಾರಿ ಪೂರ್ಣಗೊಳಿಸುವಿಕೆ ಮತ್ತು ಒಪ್ಪಿಗೆಯನ್ನು ಮಾತ್ರ ದಾಖಲಿಸುತ್ತದೆ. ಇದು ಸರ್ಕಾರಿ ಕಂಪ್ಲೀಷನ್ ಪ್ರಮಾಣಪತ್ರ, ಆಕ್ಯುಪೆನ್ಸಿ ಪ್ರಮಾಣಪತ್ರ, ಪರವಾನಗಿ ಪಡೆದ ಎಂಜಿನಿಯರಿಂಗ್ ಪ್ರಮಾಣೀಕರಣ ಅಥವಾ ಕಾನೂನುಬದ್ಧ ಆಸ್ತಿ ಹಕ್ಕು ವರ್ಗಾವಣೆಯಲ್ಲ.',
};

async function computeProjectObligations(db: D1Database, tenantId: string, projectId: string) {
  const [contractsRes, paymentsRes, supPurRes, supAllocRes, wageRes] = await Promise.all([
    db
      .prepare(
        `SELECT COALESCE(SUM(COALESCE(NULLIF(c.agreed_amount_paise, 0), cv.revised_value_paise, 0)), 0) AS contracted_paise
         FROM contracts c
         LEFT JOIN contract_versions cv ON cv.id = c.current_version_id AND cv.tenant_id = c.tenant_id
         WHERE c.tenant_id = ?1 AND c.project_id = ?2 AND c.status != 'terminated'
           AND c.contract_stage IN ('issued','accepted_in_app','externally_agreed')`,
      )
      .bind(tenantId, projectId)
      .first<{ contracted_paise: number }>(),
    db
      .prepare(
        `SELECT direction, amount_paise, status
         FROM payment_transactions
         WHERE tenant_id = ?1 AND project_id = ?2`,
      )
      .bind(tenantId, projectId)
      .all<{ direction: string; amount_paise: number; status: string }>(),
    db
      .prepare(
        `SELECT id, total_amount_paise, paid_at_purchase_paise, advance_applied_paise, credit_note_paise
         FROM supplier_purchases
         WHERE tenant_id = ?1 AND project_id = ?2 AND status != 'cancelled'`,
      )
      .bind(tenantId, projectId)
      .all<{
        id: string;
        total_amount_paise: number;
        paid_at_purchase_paise: number;
        advance_applied_paise: number;
        credit_note_paise: number;
      }>(),
    db
      .prepare(
        `SELECT a.purchase_id, a.allocated_paise
         FROM supplier_payment_allocations a
         JOIN supplier_purchases p ON p.id = a.purchase_id AND p.tenant_id = a.tenant_id
         WHERE a.tenant_id = ?1 AND p.project_id = ?2`,
      )
      .bind(tenantId, projectId)
      .all<{ purchase_id: string; allocated_paise: number }>(),
    db
      .prepare(
        `SELECT worker_id, entry_type, amount_paise
         FROM wage_ledgers
         WHERE tenant_id = ?1 AND project_id = ?2`,
      )
      .bind(tenantId, projectId)
      .all<{ worker_id: string; entry_type: string; amount_paise: number }>(),
  ]);

  const contractedPaise = Number(contractsRes?.contracted_paise ?? 0);
  const confirmedPayments: PaymentRecordInput[] = (paymentsRes.results ?? [])
    .filter((p) => p.status === 'confirmed')
    .map((p) => ({
      direction: p.direction as PaymentRecordInput['direction'],
      amountPaise: p.amount_paise,
      status: 'confirmed',
      invoiceId: null,
    }));
  const paySummary = summarizeProjectPayments(contractedPaise, confirmedPayments);

  const allocByPurchase = new Map<string, number>();
  for (const a of supAllocRes.results ?? []) {
    allocByPurchase.set(
      a.purchase_id,
      (allocByPurchase.get(a.purchase_id) ?? 0) + a.allocated_paise,
    );
  }
  let supplierOutstandingPaise = 0;
  for (const p of supPurRes.results ?? []) {
    const settled =
      p.paid_at_purchase_paise +
      p.advance_applied_paise +
      p.credit_note_paise +
      (allocByPurchase.get(p.id) ?? 0);
    if (p.total_amount_paise > settled) {
      supplierOutstandingPaise += p.total_amount_paise - settled;
    }
  }

  const wagesByWorker = new Map<string, WageLedgerEntryInput[]>();
  for (const w of wageRes.results ?? []) {
    const list = wagesByWorker.get(w.worker_id) ?? [];
    list.push({
      entryType: w.entry_type as WageLedgerEntryInput['entryType'],
      amountPaise: w.amount_paise,
    });
    wagesByWorker.set(w.worker_id, list);
  }
  let workerOutstandingPaise = 0;
  for (const entries of wagesByWorker.values()) {
    workerOutstandingPaise += summarizeWorkerWages(entries).outstandingWagesPaise;
  }

  return {
    contractedPaise,
    receivedPaise: paySummary.paymentsReceivedPaise,
    supplierOutstandingPaise,
    workerOutstandingPaise,
  };
}

export function createPhase11LifecycleRoutes(): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  // 1. Get Project Lifecycle States (physical, handover, receivables, payables, financial closure)
  router.get(
    '/projects/:projectId/lifecycle',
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
      const projectId = c.req.param('projectId');

      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);

      const project = await db
        .prepare(
          `SELECT id, name, status, building_id, engagement_category, parent_project_id,
                  construction_completed_at, handover_status, handover_reported_at,
                  handover_acknowledged_at, financial_closure_status, financial_closed_at,
                  completion_notes, version
           FROM projects WHERE id = ?1 AND tenant_id = ?2`,
        )
        .bind(projectId, active.tenantId)
        .first<{
          id: string;
          name: string;
          status: string;
          building_id: string | null;
          engagement_category: string;
          parent_project_id: string | null;
          construction_completed_at: string | null;
          handover_status: 'not_started' | 'contractor_reported' | 'customer_acknowledged';
          handover_reported_at: string | null;
          handover_acknowledged_at: string | null;
          financial_closure_status: string;
          financial_closed_at: string | null;
          completion_notes: string | null;
          version: number;
        }>();
      if (!project) {
        throw new ApiHttpError(404, 'PROJECT_NOT_FOUND', 'Project not found.');
      }

      const obligations = await computeProjectObligations(db, active.tenantId, projectId);
      const states = computeProjectLifecycleStates({
        projectStatus: project.status,
        handoverStatus: project.handover_status,
        contractedPaise: obligations.contractedPaise,
        receivedPaise: obligations.receivedPaise,
        supplierOutstandingPaise: obligations.supplierOutstandingPaise,
        workerOutstandingPaise: obligations.workerOutstandingPaise,
      });

      const warrantyRows = await db
        .prepare(
          `SELECT id, record_kind, description, customer_charge_paise, contractor_cost_paise, recorded_date, notes, created_at
           FROM warranty_defect_records
           WHERE tenant_id = ?1 AND project_id = ?2
           ORDER BY recorded_date DESC, created_at DESC`,
        )
        .bind(active.tenantId, projectId)
        .all();

      const isCustomer = active.roleCode === 'customer';
      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          project: {
            id: project.id,
            name: project.name,
            buildingId: project.building_id,
            engagementCategory: project.engagement_category,
            parentProjectId: project.parent_project_id,
            constructionCompletedAt: project.construction_completed_at,
            handoverReportedAt: project.handover_reported_at,
            handoverAcknowledgedAt: project.handover_acknowledged_at,
            completionNotes: project.completion_notes,
            version: project.version,
          },
          states: isCustomer
            ? {
                physicalConstruction: states.physicalConstruction,
                customerHandover: states.customerHandover,
                customerReceivables: states.customerReceivables,
                customerOutstandingPaise: states.customerOutstandingPaise,
              }
            : {
                ...states,
                supplierOutstandingPaise: obligations.supplierOutstandingPaise,
                workerOutstandingPaise: obligations.workerOutstandingPaise,
              },
          warrantyDefectRecords: isCustomer ? [] : (warrantyRows.results ?? []),
          disclaimer: NON_GOVERNMENT_HANDOVER_DISCLAIMER,
        },
      });
    },
  );

  // 2. Mark Construction Completed (releases active quota; preserves pending receivables/liabilities)
  router.post(
    '/projects/:projectId/complete',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      const body = await parseValidatedJson(c, projectCompleteSchema);

      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);

      const endpoint = `/api/v1/projects/${projectId}/complete`;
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

      const project = await db
        .prepare(
          `SELECT id, status, version, handover_status FROM projects WHERE id = ?1 AND tenant_id = ?2`,
        )
        .bind(projectId, active.tenantId)
        .first<{ id: string; status: string; version: number; handover_status: string }>();
      if (!project) {
        throw new ApiHttpError(404, 'PROJECT_NOT_FOUND', 'Project not found.');
      }
      if (project.version !== body.expectedVersion) {
        throw new ApiHttpError(409, 'VERSION_CONFLICT', 'Project was updated concurrently.');
      }
      if (project.status === 'completed') {
        throw new ApiHttpError(
          409,
          'PROJECT_ALREADY_COMPLETED',
          'Project construction is already completed.',
        );
      }

      // Enforce mandatory safety/concealed-work inspections before completion
      const incompleteInspTasks = await db
        .prepare(
          `SELECT id, title FROM work_tasks
           WHERE tenant_id = ?1 AND project_id = ?2
             AND (is_concealed_work = 1 OR inspection_required = 1)
             AND status NOT IN ('completed', 'cancelled')`,
        )
        .bind(active.tenantId, projectId)
        .all<{ id: string; title: string }>();
      if ((incompleteInspTasks.results ?? []).length > 0) {
        throw new ApiHttpError(
          422,
          'REQUIRED_INSPECTIONS_INCOMPLETE',
          'Complete or resolve all required concealed-work and safety inspections before marking construction completed.',
          {
            messageKn:
              'ಕಾಮಗಾರಿ ಪೂರ್ಣಗೊಳಿಸುವ ಮೊದಲು ಎಲ್ಲಾ ಅಗತ್ಯ ಸುರಕ್ಷತಾ ಮತ್ತು ಗುಪ್ತ-ಕೆಲಸದ ತಪಾಸಣೆಗಳನ್ನು ಪೂರ್ಣಗೊಳಿಸಿ.',
          },
        );
      }

      const obligations = await computeProjectObligations(db, active.tenantId, projectId);
      const nextHandoverStatus = body.reportHandoverNow
        ? 'contractor_reported'
        : project.handover_status;
      const lifecycleStates = computeProjectLifecycleStates({
        projectStatus: 'completed',
        handoverStatus: nextHandoverStatus as
          'not_started' | 'contractor_reported' | 'customer_acknowledged',
        contractedPaise: obligations.contractedPaise,
        receivedPaise: obligations.receivedPaise,
        supplierOutstandingPaise: obligations.supplierOutstandingPaise,
        workerOutstandingPaise: obligations.workerOutstandingPaise,
      });

      const nowIso = new Date().toISOString();
      const nextVersion = project.version + 1;
      const responsePayload = {
        ok: true as const,
        request_id: c.get('requestId'),
        data: {
          projectId,
          status: 'completed',
          handoverStatus: nextHandoverStatus,
          financialClosureStatus: lifecycleStates.overallFinancialClosure,
          customerOutstandingPaise: lifecycleStates.customerOutstandingPaise,
          version: nextVersion,
          disclaimer: NON_GOVERNMENT_HANDOVER_DISCLAIMER,
        },
      };

      const batch: D1PreparedStatement[] = [
        db
          .prepare(
            `INSERT INTO entity_version_locks (entity_type, entity_id, version_number, locked_at)
             VALUES ('project', ?1, ?2, ?3)`,
          )
          .bind(projectId, nextVersion, nowIso),
        db
          .prepare(
            `UPDATE projects
             SET status = 'completed',
                 construction_completed_at = ?1,
                 construction_completed_by = ?2,
                 handover_status = ?3,
                 handover_reported_at = CASE WHEN ?4 = 1 THEN ?1 ELSE handover_reported_at END,
                 handover_reported_by = CASE WHEN ?4 = 1 THEN ?2 ELSE handover_reported_by END,
                 financial_closure_status = ?5,
                 financial_closed_at = CASE WHEN ?5 = 'closed' THEN ?1 ELSE NULL END,
                 financial_closed_by = CASE WHEN ?5 = 'closed' THEN ?2 ELSE NULL END,
                 completion_notes = COALESCE(?6, completion_notes),
                 version = ?7,
                 updated_at = ?1
             WHERE id = ?8 AND tenant_id = ?9 AND version = ?10`,
          )
          .bind(
            nowIso,
            user.id,
            nextHandoverStatus,
            body.reportHandoverNow ? 1 : 0,
            lifecycleStates.overallFinancialClosure,
            body.completionNotes ?? null,
            nextVersion,
            projectId,
            active.tenantId,
            body.expectedVersion,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'PROJECT_CONSTRUCTION_COMPLETED',
          entityType: 'project',
          entityId: projectId,
          correlationId: c.get('requestId'),
          details: {
            handoverStatus: nextHandoverStatus,
            financialClosureStatus: lifecycleStates.overallFinancialClosure,
            customerOutstandingPaise: lifecycleStates.customerOutstandingPaise,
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
            responseStatus: 200,
            responseBody: responsePayload,
            nowIso,
          }),
        );
      }

      await executeAtomicBatch(db, batch);
      return c.json(responsePayload, 200);
    },
  );

  // 3a. Contractor Reports Handover (distinct from customer_acknowledged)
  router.post(
    '/projects/:projectId/handover/report',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      const body = await parseValidatedJson(c, projectHandoverSchema);

      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);

      const project = await db
        .prepare(
          `SELECT id, status, handover_status, version FROM projects WHERE id = ?1 AND tenant_id = ?2`,
        )
        .bind(projectId, active.tenantId)
        .first<{ id: string; status: string; handover_status: string; version: number }>();
      if (!project) {
        throw new ApiHttpError(404, 'PROJECT_NOT_FOUND', 'Project not found.');
      }
      if (project.version !== body.expectedVersion) {
        throw new ApiHttpError(409, 'VERSION_CONFLICT', 'Project was updated concurrently.');
      }
      if (project.status !== 'completed') {
        throw new ApiHttpError(
          422,
          'CONSTRUCTION_NOT_COMPLETED',
          'Mark physical construction completed before reporting handover to the customer.',
        );
      }
      if (project.handover_status === 'customer_acknowledged') {
        throw new ApiHttpError(
          409,
          'HANDOVER_ALREADY_ACKNOWLEDGED',
          'Customer has already acknowledged handover.',
        );
      }

      const nowIso = new Date().toISOString();
      const nextVersion = project.version + 1;
      await executeAtomicBatch(db, [
        db
          .prepare(
            `INSERT INTO entity_version_locks (entity_type, entity_id, version_number, locked_at)
             VALUES ('project', ?1, ?2, ?3)`,
          )
          .bind(projectId, nextVersion, nowIso),
        db
          .prepare(
            `UPDATE projects
             SET handover_status = 'contractor_reported',
                 handover_reported_at = ?1,
                 handover_reported_by = ?2,
                 version = ?3,
                 updated_at = ?1
             WHERE id = ?4 AND tenant_id = ?5 AND version = ?6`,
          )
          .bind(nowIso, user.id, nextVersion, projectId, active.tenantId, body.expectedVersion),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'PROJECT_HANDOVER_REPORTED',
          entityType: 'project',
          entityId: projectId,
          correlationId: c.get('requestId'),
          details: { notes: body.notes ?? null },
          createdAt: nowIso,
        }),
      ]);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          projectId,
          handoverStatus: 'contractor_reported',
          handoverReportedAt: nowIso,
          version: nextVersion,
          disclaimer: NON_GOVERNMENT_HANDOVER_DISCLAIMER,
        },
      });
    },
  );

  // 3b. Customer Handover Acknowledgement (strictly customer-only; distinct from contractor_reported)
  router.post(
    '/projects/:projectId/handover/acknowledge',
    requireAuth,
    requireCsrf,
    requireTenantRole(['customer']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      const body = await parseValidatedJson(c, projectHandoverSchema);

      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);

      const project = await db
        .prepare(
          `SELECT id, status, handover_status, version FROM projects WHERE id = ?1 AND tenant_id = ?2`,
        )
        .bind(projectId, active.tenantId)
        .first<{ id: string; status: string; handover_status: string; version: number }>();
      if (!project) {
        throw new ApiHttpError(404, 'PROJECT_NOT_FOUND', 'Project not found.');
      }
      if (project.version !== body.expectedVersion) {
        throw new ApiHttpError(409, 'VERSION_CONFLICT', 'Project was updated concurrently.');
      }

      const nowIso = new Date().toISOString();
      const nextVersion = project.version + 1;
      await executeAtomicBatch(db, [
        db
          .prepare(
            `INSERT INTO entity_version_locks (entity_type, entity_id, version_number, locked_at)
             VALUES ('project', ?1, ?2, ?3)`,
          )
          .bind(projectId, nextVersion, nowIso),
        db
          .prepare(
            `UPDATE projects
             SET handover_status = 'customer_acknowledged',
                 handover_acknowledged_at = ?1,
                 handover_acknowledged_by = ?2,
                 version = ?3,
                 updated_at = ?1
             WHERE id = ?4 AND tenant_id = ?5 AND version = ?6`,
          )
          .bind(nowIso, user.id, nextVersion, projectId, active.tenantId, body.expectedVersion),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'PROJECT_HANDOVER_ACKNOWLEDGED',
          entityType: 'project',
          entityId: projectId,
          correlationId: c.get('requestId'),
          details: { notes: body.notes ?? null },
          createdAt: nowIso,
        }),
      ]);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          projectId,
          handoverStatus: 'customer_acknowledged',
          handoverAcknowledgedAt: nowIso,
          version: nextVersion,
          disclaimer: NON_GOVERNMENT_HANDOVER_DISCLAIMER,
        },
      });
    },
  );

  // 4. Customer-Safe Handover Package
  router.get(
    '/projects/:projectId/handover-package',
    requireAuth,
    requireTenantRole(['contractor_owner', 'contractor_manager', 'accountant', 'customer']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');

      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);

      const [
        project,
        contractsRes,
        paymentsRes,
        inspectionsRes,
        hiddenRes,
        passportRes,
        warrantyRes,
        tenantRes,
      ] = await Promise.all([
        db
          .prepare(`SELECT * FROM projects WHERE id = ?1 AND tenant_id = ?2`)
          .bind(projectId, active.tenantId)
          .first<Record<string, unknown>>(),
        db
          .prepare(
            `SELECT c.id, c.contract_number, cv.version_number, cv.revised_value_paise, cv.created_at
               FROM contracts c
               LEFT JOIN contract_versions cv ON cv.id = c.current_version_id AND cv.tenant_id = c.tenant_id
               WHERE c.tenant_id = ?1 AND c.project_id = ?2`,
          )
          .bind(active.tenantId, projectId)
          .all(),
        db
          .prepare(
            `SELECT id, direction, payment_kind, method, status, amount_paise, received_at, reference_no
               FROM payment_transactions
               WHERE tenant_id = ?1 AND project_id = ?2 AND status = 'confirmed'
               ORDER BY received_at DESC`,
          )
          .bind(active.tenantId, projectId)
          .all(),
        db
          .prepare(
            `SELECT id, task_id, outcome, notes, created_at
               FROM inspections WHERE tenant_id = ?1 AND project_id = ?2 ORDER BY created_at DESC`,
          )
          .bind(active.tenantId, projectId)
          .all(),
        db
          .prepare(
            `SELECT id, category, zone_label, notes, verified_at, created_at
               FROM hidden_work_records WHERE tenant_id = ?1 AND project_id = ?2 ORDER BY created_at DESC`,
          )
          .bind(active.tenantId, projectId)
          .all(),
        db
          .prepare(
            `SELECT id, property_name, property_address, handover_status
               FROM building_passports WHERE tenant_id = ?1 AND project_id = ?2`,
          )
          .bind(active.tenantId, projectId)
          .first(),
        db
          .prepare(
            `SELECT id, record_kind, description, customer_charge_paise, recorded_date
               FROM warranty_defect_records WHERE tenant_id = ?1 AND project_id = ?2 ORDER BY recorded_date DESC`,
          )
          .bind(active.tenantId, projectId)
          .all(),
        db
          .prepare(`SELECT name, city FROM tenants WHERE id = ?1`)
          .bind(active.tenantId)
          .first<{ name: string; city: string }>(),
      ]);

      if (!project) {
        throw new ApiHttpError(404, 'PROJECT_NOT_FOUND', 'Project not found.');
      }

      const obligations = await computeProjectObligations(db, active.tenantId, projectId);
      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          project: {
            id: project.id,
            name: project.name,
            siteAddress: project.site_address,
            city: project.city,
            status: project.status,
            handoverStatus: project.handover_status,
            constructionCompletedAt: project.construction_completed_at,
          },
          contractorContact: tenantRes,
          agreements: contractsRes.results ?? [],
          financialSummary: {
            contractedPaise: obligations.contractedPaise,
            receivedPaise: obligations.receivedPaise,
            outstandingPaise: Math.max(0, obligations.contractedPaise - obligations.receivedPaise),
          },
          receipts: paymentsRes.results ?? [],
          inspections: inspectionsRes.results ?? [],
          concealedWorkRecords: hiddenRes.results ?? [],
          buildingPassport: passportRes ?? null,
          warrantyAndMaintenance: warrantyRes.results ?? [],
          mediaAndDocumentStatus: {
            cloudMediaStorageMode: 'deferred',
            note: 'Original site photographs and scanned paper receipts remain on the recording device; cloud binary storage is deferred.',
          },
          disclaimer: NON_GOVERNMENT_HANDOVER_DISCLAIMER,
        },
      });
    },
  );

  // 5. Permanent Building Identity Registry (Create & List)
  router.get(
    '/buildings',
    requireAuth,
    requireTenantRole(['contractor_owner', 'contractor_manager', 'accountant', 'customer']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const isCustomer = active.roleCode === 'customer';
      const rows = isCustomer
        ? await db
            .prepare(
              `SELECT b.*,
                      (SELECT COUNT(*) FROM projects p WHERE p.tenant_id = b.tenant_id AND p.building_id = b.id) AS engagement_count
               FROM buildings b
               WHERE b.tenant_id = ?1
                 AND EXISTS (
                   SELECT 1 FROM projects p
                   JOIN project_memberships pm ON pm.tenant_id = p.tenant_id AND pm.project_id = p.id
                   WHERE p.tenant_id = b.tenant_id AND p.building_id = b.id
                     AND pm.user_id = ?2 AND pm.status = 'active'
                 )
               ORDER BY b.created_at DESC LIMIT 100`,
            )
            .bind(active.tenantId, user.id)
            .all()
        : await db
            .prepare(
              `SELECT b.*,
                      (SELECT COUNT(*) FROM projects p WHERE p.tenant_id = b.tenant_id AND p.building_id = b.id) AS engagement_count
               FROM buildings b
               WHERE b.tenant_id = ?1
               ORDER BY b.created_at DESC LIMIT 100`,
            )
            .bind(active.tenantId)
            .all();
      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { buildings: rows.results ?? [] },
      });
    },
  );

  router.post(
    '/buildings',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const body = await parseValidatedJson(c, buildingCreateSchema);

      if (body.customerId) {
        await verifyCustomerInTenant(db, active.tenantId, body.customerId);
      }

      const buildingId = `bld_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      const batch: D1PreparedStatement[] = [
        db
          .prepare(
            `INSERT INTO buildings
             (id, tenant_id, customer_id, building_name, building_name_kn, address_text, city, created_by, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9)`,
          )
          .bind(
            buildingId,
            active.tenantId,
            body.customerId ?? null,
            body.buildingName,
            body.buildingNameKn ?? null,
            body.addressText,
            body.city,
            user.id,
            nowIso,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'BUILDING_CREATED',
          entityType: 'building',
          entityId: buildingId,
          correlationId: c.get('requestId'),
          details: { buildingName: body.buildingName },
          createdAt: nowIso,
        }),
      ];

      if (body.initialProjectId) {
        await verifyProjectAccess(
          db,
          active.tenantId,
          user.id,
          active.roleCode,
          body.initialProjectId,
        );
        batch.push(
          db
            .prepare(
              `UPDATE projects SET building_id = ?1, updated_at = ?2 WHERE id = ?3 AND tenant_id = ?4`,
            )
            .bind(buildingId, nowIso, body.initialProjectId, active.tenantId),
        );
      }

      await executeAtomicBatch(db, batch);
      return c.json(
        {
          ok: true,
          request_id: c.get('requestId'),
          data: {
            building: {
              id: buildingId,
              buildingName: body.buildingName,
              customerId: body.customerId ?? null,
              addressText: body.addressText,
              city: body.city,
            },
          },
        },
        201,
      );
    },
  );

  // 6. Add New Work Engagement on an Existing Permanent Building (consumes 1 active quota slot)
  router.post(
    '/buildings/:buildingId/engagements',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const buildingId = c.req.param('buildingId');
      const body = await parseValidatedJson(c, buildingEngagementCreateSchema);

      const building = await db
        .prepare(
          `SELECT id, customer_id, address_text, city FROM buildings WHERE id = ?1 AND tenant_id = ?2`,
        )
        .bind(buildingId, active.tenantId)
        .first<{ id: string; customer_id: string | null; address_text: string; city: string }>();
      if (!building) {
        throw new ApiHttpError(404, 'BUILDING_NOT_FOUND', 'Permanent building record not found.');
      }

      const nowIso = new Date().toISOString();
      const quotaPrep = await prepareProjectQuotaReservationStatements(db, {
        tenantId: active.tenantId,
        userId: user.id,
        route: `/api/v1/buildings/${buildingId}/engagements`,
        nowIso,
      });

      const projectId = `prj_${crypto.randomUUID()}`;
      const batch: D1PreparedStatement[] = [
        ...quotaPrep.statements,
        db
          .prepare(
            `INSERT INTO projects
             (id, tenant_id, code, name, name_kn, site_address, city, status, building_id,
              engagement_category, parent_project_id, start_date, target_end_date,
              estimated_cost_paise, version, created_by, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'active', ?8, ?9, ?10, ?11, ?12, ?13, 1, ?14, ?15, ?15)`,
          )
          .bind(
            projectId,
            active.tenantId,
            body.code,
            body.name,
            body.nameKn ?? null,
            building.address_text,
            building.city,
            buildingId,
            body.engagementCategory,
            body.parentProjectId ?? null,
            body.startDate ?? null,
            body.targetEndDate ?? null,
            body.estimatedCostPaise,
            user.id,
            nowIso,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'BUILDING_ENGAGEMENT_CREATED',
          entityType: 'project',
          entityId: projectId,
          correlationId: c.get('requestId'),
          details: { buildingId, engagementCategory: body.engagementCategory },
          createdAt: nowIso,
        }),
      ];

      await executeAtomicBatch(db, batch);
      return c.json(
        {
          ok: true,
          request_id: c.get('requestId'),
          data: {
            project: {
              id: projectId,
              buildingId,
              code: body.code,
              name: body.name,
              engagementCategory: body.engagementCategory,
              status: 'active',
            },
          },
        },
        201,
      );
    },
  );

  // 7. Building-Level Lifetime Summary (aggregates independent engagement ledgers without mixing them)
  router.get(
    '/buildings/:buildingId/summary',
    requireAuth,
    requireTenantRole(['contractor_owner', 'contractor_manager', 'accountant', 'customer']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const buildingId = c.req.param('buildingId');

      const building = await db
        .prepare(`SELECT * FROM buildings WHERE id = ?1 AND tenant_id = ?2`)
        .bind(buildingId, active.tenantId)
        .first<Record<string, unknown>>();
      if (!building) {
        throw new ApiHttpError(404, 'BUILDING_NOT_FOUND', 'Building not found.');
      }

      if (active.roleCode === 'customer') {
        const access = await db
          .prepare(
            `SELECT 1 AS ok FROM projects p
             JOIN project_memberships pm ON pm.tenant_id = p.tenant_id AND pm.project_id = p.id
             WHERE p.tenant_id = ?1 AND p.building_id = ?2
               AND pm.user_id = ?3 AND pm.status = 'active'
             LIMIT 1`,
          )
          .bind(active.tenantId, buildingId, user.id)
          .first<{ ok: number }>();
        if (!access) {
          throw new ApiHttpError(
            403,
            'PROJECT_ACCESS_DENIED',
            'You are not assigned to any engagement on this building.',
          );
        }
      }

      const projectsRes = await db
        .prepare(
          `SELECT id, code, name, status, engagement_category, construction_completed_at, handover_status
           FROM projects WHERE tenant_id = ?1 AND building_id = ?2 ORDER BY created_at ASC`,
        )
        .bind(active.tenantId, buildingId)
        .all<{
          id: string;
          code: string;
          name: string;
          status: string;
          engagement_category: string;
          construction_completed_at: string | null;
          handover_status: string;
        }>();

      const engagements = [];
      for (const p of projectsRes.results ?? []) {
        const obligations = await computeProjectObligations(db, active.tenantId, p.id);
        const expSum =
          (
            await db
              .prepare(
                `SELECT COALESCE(SUM(total_paise), 0) AS s FROM expenses
               WHERE tenant_id = ?1 AND project_id = ?2 AND approval_status = 'confirmed'`,
              )
              .bind(active.tenantId, p.id)
              .first<{ s: number }>()
          )?.s ?? 0;
        const warSum =
          (
            await db
              .prepare(
                `SELECT COALESCE(SUM(contractor_cost_paise), 0) AS s FROM warranty_defect_records
               WHERE tenant_id = ?1 AND project_id = ?2`,
              )
              .bind(active.tenantId, p.id)
              .first<{ s: number }>()
          )?.s ?? 0;

        engagements.push({
          projectId: p.id,
          code: p.code,
          name: p.name,
          status: p.status,
          engagementCategory: p.engagement_category,
          handoverStatus: p.handover_status,
          constructionCompletedAt: p.construction_completed_at,
          contractedPaise: obligations.contractedPaise,
          receivedPaise: obligations.receivedPaise,
          outstandingPaise: Math.max(0, obligations.contractedPaise - obligations.receivedPaise),
          contractorCostPaise: Number(expSum),
          warrantyDefectCostPaise: Number(warSum),
        });
      }

      const totals = summarizeBuildingEngagements(
        engagements.map((e) => ({
          projectId: e.projectId,
          status: e.status,
          engagementCategory: e.engagementCategory,
          contractedPaise: e.contractedPaise,
          receivedPaise: e.receivedPaise,
          contractorCostPaise: e.contractorCostPaise,
          warrantyDefectCostPaise: e.warrantyDefectCostPaise,
        })),
      );

      const isCustomer = active.roleCode === 'customer';
      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          building,
          totals: isCustomer
            ? {
                totalContractedPaise: totals.totalContractedPaise,
                totalReceivedPaise: totals.totalReceivedPaise,
                totalOutstandingPaise: totals.totalOutstandingPaise,
                completedEngagementCount: totals.completedEngagementCount,
              }
            : totals,
          engagements: isCustomer
            ? engagements.map(
                ({ contractorCostPaise: _c, warrantyDefectCostPaise: _w, ...pub }) => pub,
              )
            : engagements,
        },
      });
    },
  );

  // 8. Record Warranty / Contractor Defect Correction (adjusts contractor cost without inventing customer revenue)
  router.post(
    '/projects/:projectId/warranty-defects',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager', 'accountant']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      const body = await parseValidatedJson(c, warrantyDefectCreateSchema);

      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);

      if (
        (body.recordKind === 'warranty_obligation' ||
          body.recordKind === 'contractor_defect_correction') &&
        body.customerChargePaise !== 0
      ) {
        throw new ApiHttpError(
          422,
          'WARRANTY_CUSTOMER_CHARGE_MUST_BE_ZERO',
          'Non-chargeable warranty and contractor defect corrections must have customerChargePaise = 0.',
        );
      }

      const project = await db
        .prepare(`SELECT id, building_id FROM projects WHERE id = ?1 AND tenant_id = ?2`)
        .bind(projectId, active.tenantId)
        .first<{ id: string; building_id: string | null }>();
      if (!project) {
        throw new ApiHttpError(404, 'PROJECT_NOT_FOUND', 'Project not found.');
      }

      const recordId = `wdf_${crypto.randomUUID()}`;
      const expenseId = body.contractorCostPaise > 0 ? `exp_${crypto.randomUUID()}` : null;
      const nowIso = new Date().toISOString();

      const batch: D1PreparedStatement[] = [
        db
          .prepare(
            `INSERT INTO warranty_defect_records
             (id, tenant_id, project_id, building_id, record_kind, description,
              customer_charge_paise, contractor_cost_paise, expense_id, recorded_date,
              notes, created_by, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)`,
          )
          .bind(
            recordId,
            active.tenantId,
            projectId,
            project.building_id,
            body.recordKind,
            body.description,
            body.customerChargePaise,
            body.contractorCostPaise,
            expenseId,
            body.recordedDate,
            body.notes ?? null,
            user.id,
            nowIso,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'WARRANTY_DEFECT_RECORDED',
          entityType: 'warranty_defect_record',
          entityId: recordId,
          correlationId: c.get('requestId'),
          details: {
            projectId,
            recordKind: body.recordKind,
            customerChargePaise: body.customerChargePaise,
            contractorCostPaise: body.contractorCostPaise,
          },
          createdAt: nowIso,
        }),
      ];

      if (expenseId) {
        batch.push(
          db
            .prepare(
              `INSERT INTO expenses
               (id, tenant_id, project_id, expense_scope, category, description,
                payment_method, amount_paise, tax_paise, total_paise, expense_date,
                payment_state, approval_status, created_by, created_at)
               VALUES (?1, ?2, ?3, 'project', 'other', ?4, ?5, ?6, 0, ?6, ?7, 'paid', 'confirmed', ?8, ?9)`,
            )
            .bind(
              expenseId,
              active.tenantId,
              projectId,
              `[${body.recordKind}] ${body.description}`,
              body.paymentMethod,
              body.contractorCostPaise,
              body.recordedDate,
              user.id,
              nowIso,
            ),
        );
      }

      await executeAtomicBatch(db, batch);
      return c.json(
        {
          ok: true,
          request_id: c.get('requestId'),
          data: {
            record: {
              id: recordId,
              projectId,
              recordKind: body.recordKind,
              customerChargePaise: body.customerChargePaise,
              contractorCostPaise: body.contractorCostPaise,
              expenseId,
            },
          },
        },
        201,
      );
    },
  );

  return router;
}
