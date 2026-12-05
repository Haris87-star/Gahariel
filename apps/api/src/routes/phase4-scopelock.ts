import { Hono } from 'hono';
import {
  calculateScopeLockSettlement,
  isScopeLockTerminalState,
  sha256HexCanonical,
  summarizeMaterialRecoveries,
  summarizeProjectPayments,
  validateScopeLockTransition,
  type PaymentRecordInput,
  type ScopeLockActorRole,
  type ScopeLockState,
} from '@gahariel/domain';
import {
  createChangeRequestSchema,
  createMaterialRecoverySchema,
  rebaseChangeRequestSchema,
  recordRefundOrCreditSchema,
  transitionChangeRequestSchema,
  updateChangeRequestSchema,
  verifyMaterialRecoverySchema,
  type ChangeRequestItemInput,
} from '@gahariel/schemas';
import { ApiHttpError, buildAuditInsert, executeAtomicBatch, requireDb } from '../lib/d1.js';
import {
  buildNotificationInsert,
  listProjectCustomerUserIds,
  listTenantManagerUserIds,
} from '../lib/notifications.js';
import {
  buildIdempotencyInsert,
  isTenantWideRole,
  parsePagination,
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

interface ChangeRequestRow {
  id: string;
  tenant_id: string;
  project_id: string;
  contract_id: string;
  base_contract_version_id: string;
  cr_number: string;
  change_type:
    | 'add_work'
    | 'modify_spec'
    | 'modify_dimensions'
    | 'replace_work'
    | 'cancel_unstarted'
    | 'cancel_partial'
    | 'cancel_demolition'
    | 'temporary_suspension'
    | 'project_termination'
    | 'defect_rework';
  title: string;
  title_kn: string | null;
  description: string;
  state: ScopeLockState;
  requested_by_user_id: string;
  requested_by_role: string;
  original_work_value_paise: number;
  revised_work_value_paise: number;
  completed_work_value_paise: number;
  remaining_work_value_paise: number;
  material_purchases_paise: number;
  recoverable_material_credit_paise: number;
  labour_commitments_paise: number;
  demolition_rework_paise: number;
  additional_eligible_expenses_paise: number;
  tax_delta_paise: number;
  net_customer_delta_paise: number;
  contractor_profit_impact_paise: number;
  contractor_internal_cost_delta_paise: number;
  tax_basis_note: string | null;
  mixed_scope_approved: number;
  schedule_impact_days: number;
  affected_workers_summary: string | null;
  settlement_notes: string | null;
  contractor_approved_by: string | null;
  contractor_approved_at: string | null;
  customer_approved_by: string | null;
  customer_approved_at: string | null;
  approved_snapshot_sha256: string | null;
  resulting_contract_version_id: string | null;
  implementation_credit_payment_id: string | null;
  superseded_by_cr_id: string | null;
  rebased_from_version_id: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}

interface ChangeRequestItemRow {
  id: string;
  action: 'add' | 'modify' | 'replace' | 'cancel';
  target_contract_item_ref: string | null;
  description: string;
  unit: string;
  delta_quantity_milli: number;
  unit_rate_paise: number;
  tax_bps: number;
  net_line_delta_paise: number;
  estimated_internal_cost_delta_paise: number;
  item_notes: string | null;
}

interface MaterialRecoveryRow {
  id: string;
  project_id: string;
  change_request_id: string;
  material_reference_key: string | null;
  material_name: string;
  unit: string;
  quantity_milli: number;
  recovery_type:
    | 'supplier_return'
    | 'same_project_reuse'
    | 'approved_project_transfer'
    | 'non_recoverable'
    | 'partial_recovery'
    | 'restocking_charge';
  original_purchase_paise: number;
  estimated_recovery_paise: number;
  verified_recovery_paise: number | null;
  restocking_charge_paise: number;
  destination_project_id: string | null;
  status: 'estimated' | 'verified' | 'credited' | 'cancelled';
  notes: string | null;
  created_at: string;
  updated_at: string;
}

interface ContractHeaderRow {
  id: string;
  project_id: string;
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
  acceptance_provenance: string;
  source_quotation_id: string | null;
  version: number;
}

const CUSTOMER_VISIBLE_CR_STATES = new Set<ScopeLockState>([
  'clarification_requested',
  'contractor_approved',
  'customer_approved',
  'implemented',
  'rejected',
  'disputed',
  'superseded',
]);

function mapChangeRequestDto(
  cr: ChangeRequestRow,
  currentContractVersionId: string | null,
  includeInternalCost: boolean,
) {
  const nonRecoverableMaterialPaise = Math.max(
    0,
    cr.material_purchases_paise - cr.recoverable_material_credit_paise,
  );
  const base = {
    id: cr.id,
    projectId: cr.project_id,
    contractId: cr.contract_id,
    baseContractVersionId: cr.base_contract_version_id,
    isBaseVersionCurrent: currentContractVersionId === cr.base_contract_version_id,
    crNumber: cr.cr_number,
    changeType: cr.change_type,
    title: cr.title,
    titleKn: cr.title_kn,
    description: cr.description,
    state: cr.state,
    requestedByUserId: cr.requested_by_user_id,
    requestedByRole: cr.requested_by_role,
    originalWorkValuePaise: cr.original_work_value_paise,
    revisedWorkValuePaise: cr.revised_work_value_paise,
    completedWorkValuePaise: cr.completed_work_value_paise,
    remainingWorkValuePaise: cr.remaining_work_value_paise,
    materialPurchasesPaise: cr.material_purchases_paise,
    recoverableMaterialCreditPaise: cr.recoverable_material_credit_paise,
    nonRecoverableMaterialPaise,
    labourCommitmentsPaise: cr.labour_commitments_paise,
    demolitionReworkPaise: cr.demolition_rework_paise,
    additionalEligibleExpensesPaise: cr.additional_eligible_expenses_paise,
    taxDeltaPaise: cr.tax_delta_paise,
    netCustomerDeltaPaise: cr.net_customer_delta_paise,
    taxBasisNote: cr.tax_basis_note,
    mixedScopeApproved: cr.mixed_scope_approved === 1,
    scheduleImpactDays: cr.schedule_impact_days,
    affectedWorkersSummary: includeInternalCost ? cr.affected_workers_summary : null,
    settlementNotes: cr.settlement_notes,
    contractorApprovedAt: cr.contractor_approved_at,
    customerApprovedAt: cr.customer_approved_at,
    approvedSnapshotSha256: cr.approved_snapshot_sha256,
    resultingContractVersionId: cr.resulting_contract_version_id,
    implementationCreditPaymentId: cr.implementation_credit_payment_id,
    rebasedFromVersionId: cr.rebased_from_version_id,
    version: cr.version,
    createdAt: cr.created_at,
    updatedAt: cr.updated_at,
  };

  if (!includeInternalCost) {
    return base;
  }

  return {
    ...base,
    contractorInternalCostDeltaPaise: cr.contractor_internal_cost_delta_paise,
    contractorProfitImpactPaise: cr.contractor_profit_impact_paise,
  };
}

function mapCrItemDto(row: ChangeRequestItemRow, includeInternalCost: boolean) {
  const base = {
    id: row.id,
    action: row.action,
    targetContractItemRef: row.target_contract_item_ref,
    description: row.description,
    unit: row.unit,
    deltaQuantityMilli: row.delta_quantity_milli,
    unitRatePaise: row.unit_rate_paise,
    taxBps: row.tax_bps,
    netLineDeltaPaise: row.net_line_delta_paise,
    itemNotes: row.item_notes,
  };
  if (!includeInternalCost) return base;
  return {
    ...base,
    estimatedInternalCostDeltaPaise: row.estimated_internal_cost_delta_paise,
  };
}

async function computeApprovalSnapshotDigest(
  cr: ChangeRequestRow,
  items: readonly ChangeRequestItemRow[],
): Promise<string> {
  return sha256HexCanonical({
    contractId: cr.contract_id,
    baseContractVersionId: cr.base_contract_version_id,
    changeType: cr.change_type,
    title: cr.title,
    description: cr.description,
    originalWorkValuePaise: cr.original_work_value_paise,
    revisedWorkValuePaise: cr.revised_work_value_paise,
    completedWorkValuePaise: cr.completed_work_value_paise,
    materialPurchasesPaise: cr.material_purchases_paise,
    recoverableMaterialCreditPaise: cr.recoverable_material_credit_paise,
    labourCommitmentsPaise: cr.labour_commitments_paise,
    demolitionReworkPaise: cr.demolition_rework_paise,
    additionalEligibleExpensesPaise: cr.additional_eligible_expenses_paise,
    taxDeltaPaise: cr.tax_delta_paise,
    netCustomerDeltaPaise: cr.net_customer_delta_paise,
    scheduleImpactDays: cr.schedule_impact_days,
    mixedScopeApproved: cr.mixed_scope_approved === 1,
    items: items.map((i) => ({
      action: i.action,
      description: i.description,
      unit: i.unit,
      deltaQuantityMilli: i.delta_quantity_milli,
      unitRatePaise: i.unit_rate_paise,
      taxBps: i.tax_bps,
      netLineDeltaPaise: i.net_line_delta_paise,
    })),
  });
}

async function loadCrWithAccess(params: {
  db: D1Database;
  tenantId: string;
  userId: string;
  roleCode:
    | 'contractor_owner'
    | 'contractor_manager'
    | 'supervisor_engineer'
    | 'customer'
    | 'accountant'
    | 'worker_subcontractor'
    | 'supplier';
  crId: string;
}) {
  const cr = await params.db
    .prepare(`SELECT * FROM change_requests WHERE id = ?1 AND tenant_id = ?2`)
    .bind(params.crId, params.tenantId)
    .first<ChangeRequestRow>();

  if (!cr) {
    throw new ApiHttpError(404, 'CHANGE_REQUEST_NOT_FOUND', 'Change request not found.', {
      messageKn: 'ಕೆಲಸದ ಬದಲಾವಣೆ ವಿನಂತಿ ಕಂಡುಬಂದಿಲ್ಲ.',
    });
  }

  const project = await verifyProjectAccess(
    params.db,
    params.tenantId,
    params.userId,
    params.roleCode,
    cr.project_id,
  );

  if (params.roleCode === 'customer' && !CUSTOMER_VISIBLE_CR_STATES.has(cr.state)) {
    throw new ApiHttpError(
      403,
      'CHANGE_REQUEST_NOT_SHARED',
      'Draft change requests are visible only inside the contractor workspace.',
      {
        messageKn: 'ಕರಡು ಬದಲಾವಣೆಗಳು ಮನೆ ಮಾಲೀಕರಿಗೆ ಇನ್ನೂ ಹಂಚಿಕೆಯಾಗಿಲ್ಲ.',
      },
    );
  }

  const contract = await params.db
    .prepare(`SELECT * FROM contracts WHERE id = ?1 AND tenant_id = ?2`)
    .bind(cr.contract_id, params.tenantId)
    .first<ContractHeaderRow>();

  if (!contract) {
    throw new ApiHttpError(404, 'CONTRACT_NOT_FOUND', 'Linked agreement not found.');
  }

  const [itemsRes, recRes, evRes] = await Promise.all([
    params.db
      .prepare(
        `SELECT * FROM change_request_items WHERE tenant_id = ?1 AND change_request_id = ?2 ORDER BY id ASC`,
      )
      .bind(params.tenantId, cr.id)
      .all<ChangeRequestItemRow>(),
    params.db
      .prepare(
        `SELECT * FROM change_request_material_recoveries WHERE tenant_id = ?1 AND change_request_id = ?2 ORDER BY created_at ASC`,
      )
      .bind(params.tenantId, cr.id)
      .all<MaterialRecoveryRow>(),
    params.db
      .prepare(
        `SELECT cre.*, u.display_name AS actor_name
         FROM change_request_events cre
         JOIN users u ON u.id = cre.actor_user_id
         WHERE cre.tenant_id = ?1 AND cre.change_request_id = ?2
         ORDER BY cre.created_at ASC`,
      )
      .bind(params.tenantId, cr.id)
      .all<{
        id: string;
        from_state: string | null;
        to_state: string;
        actor_user_id: string;
        actor_role: string;
        actor_name: string;
        comment: string | null;
        snapshot_hash: string;
        created_at: string;
      }>(),
  ]);

  return {
    cr,
    project,
    contract,
    items: itemsRes.results ?? [],
    recoveries: recRes.results ?? [],
    events: evRes.results ?? [],
  };
}

export function createPhase4ScopeLockRoutes(): Hono<AppEnv> {
  const routes = new Hono<AppEnv>();

  // 1. List Change Requests (tenant-scoped & role-scoped; customers see presented items only without internal costs)
  routes.get(
    '/change-requests',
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
      const { limit, offset } = parsePagination(c);
      const projectId = c.req.query('projectId')?.trim() || null;
      const stateFilter = c.req.query('state')?.trim() || null;

      if (projectId) {
        await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);
      }

      const conditions: string[] = ['cr.tenant_id = ?1'];
      const binds: unknown[] = [active.tenantId];

      if (!isTenantWideRole(active.roleCode)) {
        binds.push(user.id);
        conditions.push(
          `EXISTS (SELECT 1 FROM project_memberships pm WHERE pm.tenant_id = cr.tenant_id AND pm.project_id = cr.project_id AND pm.user_id = ?${binds.length} AND pm.status = 'active')`,
        );
      }
      if (projectId) {
        binds.push(projectId);
        conditions.push(`cr.project_id = ?${binds.length}`);
      }
      if (stateFilter) {
        binds.push(stateFilter);
        conditions.push(`cr.state = ?${binds.length}`);
      }
      if (active.roleCode === 'customer') {
        conditions.push(
          `cr.state IN ('clarification_requested','contractor_approved','customer_approved','implemented','rejected','disputed','superseded')`,
        );
      }

      const includeInternal = isTenantWideRole(active.roleCode);
      const rows = await db
        .prepare(
          `SELECT cr.*, c.current_version_id AS contract_current_version_id, c.contract_number, p.name AS project_name
           FROM change_requests cr
           JOIN contracts c ON c.id = cr.contract_id AND c.tenant_id = cr.tenant_id
           JOIN projects p ON p.id = cr.project_id AND p.tenant_id = cr.tenant_id
           WHERE ${conditions.join(' AND ')}
           ORDER BY cr.created_at DESC
           LIMIT ?${binds.length + 1} OFFSET ?${binds.length + 2}`,
        )
        .bind(...binds, limit, offset)
        .all<
          ChangeRequestRow & {
            contract_current_version_id: string | null;
            contract_number: string;
            project_name: string;
          }
        >();

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          changeRequests: (rows.results ?? []).map((r) => ({
            ...mapChangeRequestDto(r, r.contract_current_version_id, includeInternal),
            contractNumber: r.contract_number,
            projectName: r.project_name,
          })),
          pagination: { limit, offset },
        },
      });
    },
  );

  // 2. Project-scoped convenience list
  routes.get(
    '/projects/:projectId/change-requests',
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

      const conditions: string[] = ['cr.tenant_id = ?1', 'cr.project_id = ?2'];
      if (active.roleCode === 'customer') {
        conditions.push(
          `cr.state IN ('clarification_requested','contractor_approved','customer_approved','implemented','rejected','disputed','superseded')`,
        );
      }

      const includeInternal = isTenantWideRole(active.roleCode);
      const rows = await db
        .prepare(
          `SELECT cr.*, c.current_version_id AS contract_current_version_id, c.contract_number
           FROM change_requests cr
           JOIN contracts c ON c.id = cr.contract_id AND c.tenant_id = cr.tenant_id
           WHERE ${conditions.join(' AND ')}
           ORDER BY cr.created_at DESC`,
        )
        .bind(active.tenantId, projectId)
        .all<
          ChangeRequestRow & {
            contract_current_version_id: string | null;
            contract_number: string;
          }
        >();

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          changeRequests: (rows.results ?? []).map((r) => ({
            ...mapChangeRequestDto(r, r.contract_current_version_id, includeInternal),
            contractNumber: r.contract_number,
          })),
        },
      });
    },
  );

  // 3. Create ScopeLock Change Request (draft created on current finalized contract version)
  routes.post(
    '/projects/:projectId/change-requests',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager', 'supervisor_engineer']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);

      const body = await parseValidatedJson(c, createChangeRequestSchema);
      const endpoint = `/api/v1/projects/${projectId}/change-requests`;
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

      const contract = body.contractId
        ? await db
            .prepare(`SELECT * FROM contracts WHERE id = ?1 AND tenant_id = ?2 AND project_id = ?3`)
            .bind(body.contractId, active.tenantId, projectId)
            .first<ContractHeaderRow>()
        : await db
            .prepare(
              `SELECT * FROM contracts
               WHERE tenant_id = ?1 AND project_id = ?2
                 AND contract_stage IN ('issued','accepted_in_app','externally_agreed')
               ORDER BY created_at DESC LIMIT 1`,
            )
            .bind(active.tenantId, projectId)
            .first<ContractHeaderRow>();

      if (!contract || !contract.current_version_id || contract.contract_stage === 'draft') {
        throw new ApiHttpError(
          409,
          'CONTRACT_NOT_FINALIZED',
          'Issue or record SmartContract v1 before creating ScopeLock change requests.',
          {
            messageKn: 'ಕೆಲಸದ ಬದಲಾವಣೆಗಳನ್ನು ರಚಿಸುವ ಮೊದಲು ಒಪ್ಪಂದ v1 ಅನ್ನು ಬಿಡುಗಡೆ ಮಾಡಿ.',
          },
        );
      }

      const settlement = calculateScopeLockSettlement({
        changeType: body.changeType,
        originalWorkValuePaise: body.originalWorkValuePaise,
        revisedWorkValuePaise: body.revisedWorkValuePaise,
        completedWorkValuePaise: body.completedWorkValuePaise,
        materialPurchasesPaise: body.materialPurchasesPaise,
        recoverableMaterialCreditPaise: body.recoverableMaterialCreditPaise,
        labourCommitmentsPaise: body.labourCommitmentsPaise,
        demolitionReworkPaise: body.demolitionReworkPaise,
        additionalEligibleExpensesPaise: body.additionalEligibleExpensesPaise,
        taxDeltaPaise: body.taxDeltaPaise,
        contractorInternalCostDeltaPaise: body.contractorInternalCostDeltaPaise,
        mixedScopeApproved: body.mixedScopeApproved,
        items: body.items,
      });

      const countRow = await db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM change_requests WHERE tenant_id = ?1 AND project_id = ?2`,
        )
        .bind(active.tenantId, projectId)
        .first<{ cnt: number }>();

      const crId = `cr_${crypto.randomUUID()}`;
      const crNumber = `CR-${String((countRow?.cnt ?? 0) + 1).padStart(3, '0')}`;
      const nowIso = new Date().toISOString();

      const itemRows: ChangeRequestItemRow[] = body.items.map((item, idx) => {
        const calcItem = settlement.itemBreakdown[idx]!;
        return {
          id: `cri_${crypto.randomUUID()}`,
          action: item.action,
          target_contract_item_ref: item.targetContractItemRef ?? null,
          description: item.description,
          unit: item.unit,
          delta_quantity_milli: item.deltaQuantityMilli,
          unit_rate_paise: item.unitRatePaise,
          tax_bps: item.taxBps,
          net_line_delta_paise: calcItem.netLineDeltaPaise,
          estimated_internal_cost_delta_paise: calcItem.estimatedInternalCostDeltaPaise,
          item_notes: item.itemNotes ?? null,
        };
      });

      const snapshotHash = await sha256HexCanonical({
        crId,
        contractId: contract.id,
        baseContractVersionId: contract.current_version_id,
        netCustomerDeltaPaise: settlement.netCustomerDeltaPaise,
        state: 'draft',
      });

      const includeInternal = isTenantWideRole(active.roleCode);
      const responsePayload = {
        ok: true as const,
        request_id: c.get('requestId'),
        data: {
          changeRequest: {
            id: crId,
            projectId,
            contractId: contract.id,
            baseContractVersionId: contract.current_version_id,
            crNumber,
            changeType: body.changeType,
            title: body.title,
            state: 'draft' as const,
            netCustomerDeltaPaise: settlement.netCustomerDeltaPaise,
            nonRecoverableMaterialPaise: settlement.nonRecoverableMaterialPaise,
            ...(includeInternal
              ? {
                  contractorInternalCostDeltaPaise: settlement.contractorInternalCostDeltaPaise,
                  contractorProfitImpactPaise: settlement.contractorProfitImpactPaise,
                }
              : {}),
            version: 1,
          },
        },
      };

      const batch: D1PreparedStatement[] = [
        db
          .prepare(
            `INSERT INTO change_requests
             (id, tenant_id, project_id, contract_id, base_contract_version_id, cr_number,
              change_type, title, title_kn, description, state, requested_by_user_id, requested_by_role,
              original_work_value_paise, revised_work_value_paise, completed_work_value_paise,
              remaining_work_value_paise, material_purchases_paise, recoverable_material_credit_paise,
              labour_commitments_paise, demolition_rework_paise, additional_eligible_expenses_paise,
              tax_delta_paise, net_customer_delta_paise, contractor_profit_impact_paise,
              contractor_internal_cost_delta_paise, tax_basis_note, mixed_scope_approved,
              schedule_impact_days, affected_workers_summary, settlement_notes, version, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'draft', ?11, ?12,
                     ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25, ?26, ?27,
                     ?28, ?29, ?30, 1, ?31, ?31)`,
          )
          .bind(
            crId,
            active.tenantId,
            projectId,
            contract.id,
            contract.current_version_id,
            crNumber,
            body.changeType,
            body.title,
            body.titleKn ?? null,
            body.description,
            user.id,
            active.roleCode,
            settlement.originalWorkValuePaise,
            settlement.revisedWorkValuePaise,
            settlement.completedWorkValuePaise,
            settlement.remainingWorkValuePaise,
            settlement.materialPurchasesPaise,
            settlement.recoverableMaterialCreditPaise,
            settlement.labourCommitmentsPaise,
            settlement.demolitionReworkPaise,
            settlement.additionalEligibleExpensesPaise,
            settlement.taxDeltaPaise,
            settlement.netCustomerDeltaPaise,
            settlement.contractorProfitImpactPaise,
            settlement.contractorInternalCostDeltaPaise,
            body.taxBasisNote ?? null,
            body.mixedScopeApproved ? 1 : 0,
            body.scheduleImpactDays,
            body.affectedWorkersSummary ?? null,
            body.settlementNotes ?? null,
            nowIso,
          ),
        ...itemRows.map((item) =>
          db
            .prepare(
              `INSERT INTO change_request_items
               (id, tenant_id, change_request_id, action, target_contract_item_ref, description,
                unit, delta_quantity_milli, unit_rate_paise, tax_bps, net_line_delta_paise,
                estimated_internal_cost_delta_paise, item_notes)
               VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)`,
            )
            .bind(
              item.id,
              active.tenantId,
              crId,
              item.action,
              item.target_contract_item_ref,
              item.description,
              item.unit,
              item.delta_quantity_milli,
              item.unit_rate_paise,
              item.tax_bps,
              item.net_line_delta_paise,
              item.estimated_internal_cost_delta_paise,
              item.item_notes,
            ),
        ),
        db
          .prepare(
            `INSERT INTO change_request_events
             (id, tenant_id, change_request_id, from_state, to_state, actor_user_id, actor_role, comment, snapshot_hash, created_at)
             VALUES (?1, ?2, ?3, NULL, 'draft', ?4, ?5, ?6, ?7, ?8)`,
          )
          .bind(
            `cre_${crypto.randomUUID()}`,
            active.tenantId,
            crId,
            user.id,
            active.roleCode,
            'Change request drafted.',
            snapshotHash,
            nowIso,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'SCOPELOCK_CR_CREATED',
          entityType: 'change_request',
          entityId: crId,
          correlationId: c.get('requestId'),
          details: {
            projectId,
            contractId: contract.id,
            crNumber,
            changeType: body.changeType,
            netCustomerDeltaPaise: settlement.netCustomerDeltaPaise,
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

  // 4. Get full Change Request Detail (with role-based redaction for customers)
  routes.get(
    '/change-requests/:crId',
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
      const crId = c.req.param('crId');

      const { cr, project, contract, items, recoveries, events } = await loadCrWithAccess({
        db,
        tenantId: active.tenantId,
        userId: user.id,
        roleCode: active.roleCode,
        crId,
      });

      const includeInternal = isTenantWideRole(active.roleCode);
      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          changeRequest: mapChangeRequestDto(cr, contract.current_version_id, includeInternal),
          contract: {
            id: contract.id,
            contractNumber: contract.contract_number,
            currentVersionId: contract.current_version_id,
            contractStage: contract.contract_stage,
            agreedAmountPaise: contract.agreed_amount_paise,
          },
          project: {
            id: project.id,
            code: project.code,
            name: project.name,
            city: project.city,
          },
          items: items.map((i) => mapCrItemDto(i, includeInternal)),
          materialRecoveries: recoveries.map((r) => ({
            id: r.id,
            materialReferenceKey: r.material_reference_key,
            materialName: r.material_name,
            unit: r.unit,
            quantityMilli: r.quantity_milli,
            recoveryType: r.recovery_type,
            originalPurchasePaise: r.original_purchase_paise,
            estimatedRecoveryPaise: r.estimated_recovery_paise,
            verifiedRecoveryPaise: r.verified_recovery_paise,
            restockingChargePaise: r.restocking_charge_paise,
            destinationProjectId: r.destination_project_id,
            status: r.status,
            notes: r.notes,
            createdAt: r.created_at,
          })),
          events: events.map((ev) => ({
            id: ev.id,
            fromState: ev.from_state,
            toState: ev.to_state,
            actorRole: ev.actor_role,
            actorName: ev.actor_name,
            comment: ev.comment,
            snapshotHash: ev.snapshot_hash,
            createdAt: ev.created_at,
          })),
        },
      });
    },
  );

  // 5. Edit Change Request & Invalidate Prior Approvals Automatically When Pricing/Scope Mutates
  routes.patch(
    '/change-requests/:crId',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager', 'supervisor_engineer']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const crId = c.req.param('crId');
      const body = await parseValidatedJson(c, updateChangeRequestSchema);

      const { cr, items: existingItems } = await loadCrWithAccess({
        db,
        tenantId: active.tenantId,
        userId: user.id,
        roleCode: active.roleCode,
        crId,
      });

      if (isScopeLockTerminalState(cr.state)) {
        throw new ApiHttpError(
          409,
          'SCOPELOCK_TERMINAL_STATE',
          'Closed, rejected, withdrawn, superseded, or implemented change requests cannot be edited.',
        );
      }

      if (active.roleCode === 'supervisor_engineer' && cr.state !== 'draft') {
        throw new ApiHttpError(
          403,
          'FORBIDDEN',
          'Supervisors may only edit change requests while in draft.',
        );
      }

      const nextItemsInput: ChangeRequestItemInput[] =
        body.items !== undefined
          ? body.items
          : existingItems.map((i) => ({
              action: i.action,
              ...(i.target_contract_item_ref
                ? { targetContractItemRef: i.target_contract_item_ref }
                : {}),
              description: i.description,
              unit: i.unit,
              deltaQuantityMilli: i.delta_quantity_milli,
              unitRatePaise: i.unit_rate_paise,
              taxBps: i.tax_bps,
              estimatedInternalCostDeltaPaise: i.estimated_internal_cost_delta_paise,
              ...(i.item_notes ? { itemNotes: i.item_notes } : {}),
            }));

      const nextChangeType = body.changeType ?? cr.change_type;
      const nextMixedApproved =
        body.mixedScopeApproved !== undefined
          ? body.mixedScopeApproved
          : cr.mixed_scope_approved === 1;

      const settlement = calculateScopeLockSettlement({
        changeType: nextChangeType,
        originalWorkValuePaise: body.originalWorkValuePaise ?? cr.original_work_value_paise,
        revisedWorkValuePaise: body.revisedWorkValuePaise ?? cr.revised_work_value_paise,
        completedWorkValuePaise: body.completedWorkValuePaise ?? cr.completed_work_value_paise,
        materialPurchasesPaise: body.materialPurchasesPaise ?? cr.material_purchases_paise,
        recoverableMaterialCreditPaise:
          body.recoverableMaterialCreditPaise ?? cr.recoverable_material_credit_paise,
        labourCommitmentsPaise: body.labourCommitmentsPaise ?? cr.labour_commitments_paise,
        demolitionReworkPaise: body.demolitionReworkPaise ?? cr.demolition_rework_paise,
        additionalEligibleExpensesPaise:
          body.additionalEligibleExpensesPaise ?? cr.additional_eligible_expenses_paise,
        taxDeltaPaise: body.taxDeltaPaise ?? cr.tax_delta_paise,
        contractorInternalCostDeltaPaise:
          body.contractorInternalCostDeltaPaise ?? cr.contractor_internal_cost_delta_paise,
        mixedScopeApproved: nextMixedApproved,
        items: nextItemsInput,
      });

      const approvalsInvalidated = cr.state !== 'draft';
      const nextState: ScopeLockState = approvalsInvalidated ? 'draft' : cr.state;
      const nowIso = new Date().toISOString();
      const nextVersion = body.expectedVersion + 1;

      const nextItemRows: ChangeRequestItemRow[] = nextItemsInput.map((item, idx) => ({
        id: `cri_${crypto.randomUUID()}`,
        action: item.action,
        target_contract_item_ref: item.targetContractItemRef ?? null,
        description: item.description,
        unit: item.unit,
        delta_quantity_milli: item.deltaQuantityMilli,
        unit_rate_paise: item.unitRatePaise,
        tax_bps: item.taxBps,
        net_line_delta_paise: settlement.itemBreakdown[idx]!.netLineDeltaPaise,
        estimated_internal_cost_delta_paise:
          settlement.itemBreakdown[idx]!.estimatedInternalCostDeltaPaise,
        item_notes: item.itemNotes ?? null,
      }));

      const snapshotHash = await sha256HexCanonical({
        crId,
        nextState,
        netCustomerDeltaPaise: settlement.netCustomerDeltaPaise,
        nextVersion,
      });

      const batch: D1PreparedStatement[] = [
        db
          .prepare(
            `INSERT INTO entity_version_locks (entity_type, entity_id, version_number, locked_at)
             VALUES ('change_request', ?1, ?2, ?3)`,
          )
          .bind(crId, nextVersion, nowIso),
        db
          .prepare(
            `UPDATE change_requests
             SET change_type = ?1, title = ?2, title_kn = ?3, description = ?4, state = ?5,
                 original_work_value_paise = ?6, revised_work_value_paise = ?7,
                 completed_work_value_paise = ?8, remaining_work_value_paise = ?9,
                 material_purchases_paise = ?10, recoverable_material_credit_paise = ?11,
                 labour_commitments_paise = ?12, demolition_rework_paise = ?13,
                 additional_eligible_expenses_paise = ?14, tax_delta_paise = ?15,
                 net_customer_delta_paise = ?16, contractor_profit_impact_paise = ?17,
                 contractor_internal_cost_delta_paise = ?18, tax_basis_note = ?19,
                 mixed_scope_approved = ?20, schedule_impact_days = ?21,
                 affected_workers_summary = ?22, settlement_notes = ?23,
                 contractor_approved_by = NULL, contractor_approved_at = NULL,
                 customer_approved_by = NULL, customer_approved_at = NULL,
                 approved_snapshot_sha256 = NULL, version = ?24, updated_at = ?25
             WHERE id = ?26 AND tenant_id = ?27 AND version = ?28`,
          )
          .bind(
            nextChangeType,
            body.title ?? cr.title,
            body.titleKn !== undefined ? body.titleKn : cr.title_kn,
            body.description ?? cr.description,
            nextState,
            settlement.originalWorkValuePaise,
            settlement.revisedWorkValuePaise,
            settlement.completedWorkValuePaise,
            settlement.remainingWorkValuePaise,
            settlement.materialPurchasesPaise,
            settlement.recoverableMaterialCreditPaise,
            settlement.labourCommitmentsPaise,
            settlement.demolitionReworkPaise,
            settlement.additionalEligibleExpensesPaise,
            settlement.taxDeltaPaise,
            settlement.netCustomerDeltaPaise,
            settlement.contractorProfitImpactPaise,
            settlement.contractorInternalCostDeltaPaise,
            body.taxBasisNote !== undefined ? body.taxBasisNote : cr.tax_basis_note,
            nextMixedApproved ? 1 : 0,
            body.scheduleImpactDays ?? cr.schedule_impact_days,
            body.affectedWorkersSummary !== undefined
              ? body.affectedWorkersSummary
              : cr.affected_workers_summary,
            body.settlementNotes !== undefined ? body.settlementNotes : cr.settlement_notes,
            nextVersion,
            nowIso,
            crId,
            active.tenantId,
            body.expectedVersion,
          ),
      ];

      if (body.items !== undefined) {
        batch.push(
          db
            .prepare(
              `DELETE FROM change_request_items WHERE tenant_id = ?1 AND change_request_id = ?2`,
            )
            .bind(active.tenantId, crId),
          ...nextItemRows.map((item) =>
            db
              .prepare(
                `INSERT INTO change_request_items
                 (id, tenant_id, change_request_id, action, target_contract_item_ref, description,
                  unit, delta_quantity_milli, unit_rate_paise, tax_bps, net_line_delta_paise,
                  estimated_internal_cost_delta_paise, item_notes)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)`,
              )
              .bind(
                item.id,
                active.tenantId,
                crId,
                item.action,
                item.target_contract_item_ref,
                item.description,
                item.unit,
                item.delta_quantity_milli,
                item.unit_rate_paise,
                item.tax_bps,
                item.net_line_delta_paise,
                item.estimated_internal_cost_delta_paise,
                item.item_notes,
              ),
          ),
        );
      }

      if (approvalsInvalidated) {
        batch.push(
          db
            .prepare(
              `INSERT INTO change_request_events
               (id, tenant_id, change_request_id, from_state, to_state, actor_user_id, actor_role, comment, snapshot_hash, created_at)
               VALUES (?1, ?2, ?3, ?4, 'draft', ?5, ?6, ?7, ?8, ?9)`,
            )
            .bind(
              `cre_${crypto.randomUUID()}`,
              active.tenantId,
              crId,
              cr.state,
              user.id,
              active.roleCode,
              'Edited pricing or scope details; prior approvals reset cleanly.',
              snapshotHash,
              nowIso,
            ),
        );
      }

      batch.push(
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: approvalsInvalidated ? 'SCOPELOCK_CR_EDITED_AND_RESET' : 'SCOPELOCK_CR_UPDATED',
          entityType: 'change_request',
          entityId: crId,
          correlationId: c.get('requestId'),
          details: {
            previousState: cr.state,
            nextState,
            netCustomerDeltaPaise: settlement.netCustomerDeltaPaise,
            nextVersion,
          },
          createdAt: nowIso,
        }),
      );

      await executeAtomicBatch(db, batch);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          changeRequestId: crId,
          state: nextState,
          approvalsInvalidated,
          netCustomerDeltaPaise: settlement.netCustomerDeltaPaise,
          version: nextVersion,
        },
      });
    },
  );

  // 6. Rebase stale CR onto latest Contract Version
  routes.post(
    '/change-requests/:crId/rebase',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const crId = c.req.param('crId');
      const body = await parseValidatedJson(c, rebaseChangeRequestSchema);

      const { cr, contract } = await loadCrWithAccess({
        db,
        tenantId: active.tenantId,
        userId: user.id,
        roleCode: active.roleCode,
        crId,
      });

      if (isScopeLockTerminalState(cr.state)) {
        throw new ApiHttpError(
          409,
          'SCOPELOCK_TERMINAL_STATE',
          'Terminal change requests cannot be rebased.',
        );
      }
      if (!contract.current_version_id) {
        throw new ApiHttpError(409, 'CONTRACT_NOT_FINALIZED', 'No active contract version found.');
      }
      if (cr.base_contract_version_id === contract.current_version_id) {
        throw new ApiHttpError(
          409,
          'ALREADY_ON_LATEST_VERSION',
          'This change request already targets the latest contract version.',
        );
      }

      const nextState: ScopeLockState =
        cr.state === 'customer_approved' || cr.state === 'contractor_approved'
          ? 'under_review'
          : cr.state;
      const nowIso = new Date().toISOString();
      const nextVersion = body.expectedVersion + 1;
      const snapHash = await sha256HexCanonical({
        crId,
        rebasedOnto: contract.current_version_id,
        fromBase: cr.base_contract_version_id,
        nextState,
      });

      await executeAtomicBatch(db, [
        db
          .prepare(
            `INSERT INTO entity_version_locks (entity_type, entity_id, version_number, locked_at)
             VALUES ('change_request', ?1, ?2, ?3)`,
          )
          .bind(crId, nextVersion, nowIso),
        db
          .prepare(
            `UPDATE change_requests
             SET rebased_from_version_id = base_contract_version_id,
                 base_contract_version_id = ?1,
                 state = ?2,
                 contractor_approved_by = NULL,
                 contractor_approved_at = NULL,
                 customer_approved_by = NULL,
                 customer_approved_at = NULL,
                 approved_snapshot_sha256 = NULL,
                 version = ?3,
                 updated_at = ?4
             WHERE id = ?5 AND tenant_id = ?6 AND version = ?7`,
          )
          .bind(
            contract.current_version_id,
            nextState,
            nextVersion,
            nowIso,
            crId,
            active.tenantId,
            body.expectedVersion,
          ),
        db
          .prepare(
            `INSERT INTO change_request_events
             (id, tenant_id, change_request_id, from_state, to_state, actor_user_id, actor_role, comment, snapshot_hash, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
          )
          .bind(
            `cre_${crypto.randomUUID()}`,
            active.tenantId,
            crId,
            cr.state,
            nextState,
            user.id,
            active.roleCode,
            body.comment ?? 'Rebased onto latest contract version; re-approval required.',
            snapHash,
            nowIso,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'SCOPELOCK_CR_REBASED',
          entityType: 'change_request',
          entityId: crId,
          correlationId: c.get('requestId'),
          details: {
            previousBaseVersionId: cr.base_contract_version_id,
            newBaseVersionId: contract.current_version_id,
            nextState,
          },
          createdAt: nowIso,
        }),
      ]);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          changeRequestId: crId,
          baseContractVersionId: contract.current_version_id,
          state: nextState,
          version: nextVersion,
        },
      });
    },
  );

  // 7. Transition Change Request (FSM, Customer Sign-off Boundary, & Atomic Contract Version Creation)
  routes.post(
    '/change-requests/:crId/transition',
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
      const crId = c.req.param('crId');
      const body = await parseValidatedJson(c, transitionChangeRequestSchema);

      const { cr, contract, items } = await loadCrWithAccess({
        db,
        tenantId: active.tenantId,
        userId: user.id,
        roleCode: active.roleCode,
        crId,
      });

      const isBaseCurrent = contract.current_version_id === cr.base_contract_version_id;
      validateScopeLockTransition({
        fromState: cr.state,
        toState: body.targetState,
        actorRole: active.roleCode as ScopeLockActorRole,
        isBaseVersionCurrent: isBaseCurrent,
      });

      const currentDigest = await computeApprovalSnapshotDigest(cr, items);
      if (body.targetState === 'customer_approved') {
        if (
          !cr.approved_snapshot_sha256 ||
          cr.approved_snapshot_sha256 !== currentDigest ||
          !cr.contractor_approved_by
        ) {
          throw new ApiHttpError(
            409,
            'APPROVAL_SNAPSHOT_MISMATCH',
            'Change request must be contractor-approved on the exact current snapshot before homeowner approval.',
          );
        }
      }

      const nowIso = new Date().toISOString();
      const nextCrVersion = body.expectedVersion + 1;

      // Atomic Contract Version Revision Path: customer_approved -> implemented
      if (body.targetState === 'implemented') {
        if (
          cr.state !== 'customer_approved' ||
          !cr.customer_approved_by ||
          !cr.contractor_approved_by
        ) {
          throw new ApiHttpError(
            409,
            'CUSTOMER_APPROVAL_REQUIRED',
            'Explicit homeowner approval is required before implementing a change request.',
          );
        }

        const newAgreedAmountPaise = Math.max(
          0,
          contract.agreed_amount_paise + cr.net_customer_delta_paise,
        );

        const maxVerRow = await db
          .prepare(
            `SELECT COALESCE(MAX(version_number), 0) AS max_ver
             FROM contract_versions WHERE tenant_id = ?1 AND contract_id = ?2`,
          )
          .bind(active.tenantId, contract.id)
          .first<{ max_ver: number }>();

        const nextVersionNumber = (maxVerRow?.max_ver ?? 0) + 1;
        const newVersionId = `ctv_${crypto.randomUUID()}`;
        const updatedScopeSummary =
          `${contract.scope_summary ?? ''}\n[${cr.cr_number}] ${cr.title} (${cr.net_customer_delta_paise >= 0 ? '+' : ''}₹${(cr.net_customer_delta_paise / 100).toFixed(2)})`.trim();

        const scopeSnapshot = {
          title: contract.title,
          scopeSummary: updatedScopeSummary,
          materialResponsibility: contract.material_responsibility,
          labourResponsibility: contract.labour_responsibility,
          exclusions: contract.exclusions,
          appliedChangeRequest: {
            crId: cr.id,
            crNumber: cr.cr_number,
            changeType: cr.change_type,
            title: cr.title,
            netCustomerDeltaPaise: cr.net_customer_delta_paise,
          },
        };
        const termsSnapshot = {
          termsText: contract.terms_text,
          paymentSchedule: JSON.parse(contract.payment_schedule_json || '[]') as unknown[],
          startDate: contract.start_date,
          targetEndDate: contract.target_end_date,
          settlementNotes: cr.settlement_notes,
          provenance: 'in_app_customer_approved',
        };
        const contentSha256 = await sha256HexCanonical({
          contractId: contract.id,
          versionNumber: nextVersionNumber,
          parentVersionId: contract.current_version_id,
          sourceChangeRequestId: cr.id,
          originalValuePaise: contract.agreed_amount_paise,
          revisedValuePaise: newAgreedAmountPaise,
          scopeSnapshot,
          termsSnapshot,
        });

        let creditPaymentId: string | null = null;
        const batch: D1PreparedStatement[] = [
          db
            .prepare(
              `INSERT INTO entity_version_locks (entity_type, entity_id, version_number, locked_at)
               VALUES ('change_request', ?1, ?2, ?3)`,
            )
            .bind(crId, nextCrVersion, nowIso),
          db
            .prepare(
              `INSERT INTO contract_implementation_locks
               (tenant_id, contract_id, base_contract_version_id, implementing_change_request_id, created_at)
               VALUES (?1, ?2, ?3, ?4, ?5)`,
            )
            .bind(active.tenantId, contract.id, cr.base_contract_version_id, crId, nowIso),
          db
            .prepare(
              `INSERT INTO contract_versions
               (id, tenant_id, contract_id, version_number, parent_version_id, source_quotation_id,
                source_change_request_id, scope_snapshot_json, terms_json, original_value_paise,
                revised_value_paise, contractor_approved_by, contractor_approved_at,
                customer_approved_by, customer_approved_at, provenance_status, provenance_note,
                content_sha256, created_at)
               VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, 'in_app_customer_approved', ?16, ?17, ?18)`,
            )
            .bind(
              newVersionId,
              active.tenantId,
              contract.id,
              nextVersionNumber,
              cr.base_contract_version_id,
              contract.source_quotation_id,
              cr.id,
              JSON.stringify(scopeSnapshot),
              JSON.stringify(termsSnapshot),
              contract.agreed_amount_paise,
              newAgreedAmountPaise,
              cr.contractor_approved_by,
              cr.contractor_approved_at,
              cr.customer_approved_by,
              cr.customer_approved_at,
              `ScopeLock ${cr.cr_number} (${cr.change_type}) implemented cleanly.`,
              contentSha256,
              nowIso,
            ),
          db
            .prepare(
              `UPDATE contracts
               SET current_version_id = ?1,
                   agreed_amount_paise = ?2,
                   scope_summary = ?3,
                   contract_stage = CASE WHEN contract_stage = 'issued' THEN 'accepted_in_app' ELSE contract_stage END,
                   acceptance_provenance = CASE WHEN acceptance_provenance = 'pending' THEN 'in_app_customer_approved' ELSE acceptance_provenance END,
                   version = version + 1,
                   updated_at = ?4
               WHERE id = ?5 AND tenant_id = ?6 AND current_version_id = ?7`,
            )
            .bind(
              newVersionId,
              newAgreedAmountPaise,
              updatedScopeSummary,
              nowIso,
              contract.id,
              active.tenantId,
              cr.base_contract_version_id,
            ),
        ];

        if (
          cr.net_customer_delta_paise < 0 &&
          body.rebalancePaymentAction === 'record_credit_adjustment'
        ) {
          creditPaymentId = `pay_${crypto.randomUUID()}`;
          const creditPaise = Math.abs(cr.net_customer_delta_paise);
          const todayIst = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(
            new Date(),
          );
          batch.push(
            db
              .prepare(
                `INSERT INTO payment_transactions
                 (id, tenant_id, project_id, change_request_id, linked_contract_version_id,
                  direction, payment_kind, method, description, status, amount_paise,
                  received_at, confirmed_at, recorded_by, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, 'scopelock_credit', 'progress', 'credit_adjustment', ?6, 'confirmed', ?7, ?8, ?9, ?10, ?9)`,
              )
              .bind(
                creditPaymentId,
                active.tenantId,
                cr.project_id,
                cr.id,
                newVersionId,
                `ScopeLock ${cr.cr_number} credit adjustment`,
                creditPaise,
                todayIst,
                nowIso,
                user.id,
              ),
          );
        }

        batch.push(
          db
            .prepare(
              `UPDATE project_budgets
               SET approved_cr_cost_delta_paise = approved_cr_cost_delta_paise + ?1,
                   version = version + 1,
                   updated_at = ?2
               WHERE tenant_id = ?3 AND project_id = ?4`,
            )
            .bind(cr.contractor_internal_cost_delta_paise, nowIso, active.tenantId, cr.project_id),
          db
            .prepare(
              `UPDATE change_requests
               SET state = 'implemented',
                   resulting_contract_version_id = ?1,
                   implementation_credit_payment_id = ?2,
                   version = ?3,
                   updated_at = ?4
               WHERE id = ?5 AND tenant_id = ?6 AND version = ?7`,
            )
            .bind(
              newVersionId,
              creditPaymentId,
              nextCrVersion,
              nowIso,
              crId,
              active.tenantId,
              body.expectedVersion,
            ),
          db
            .prepare(
              `INSERT INTO change_request_events
               (id, tenant_id, change_request_id, from_state, to_state, actor_user_id, actor_role, comment, snapshot_hash, created_at)
               VALUES (?1, ?2, ?3, 'customer_approved', 'implemented', ?4, ?5, ?6, ?7, ?8)`,
            )
            .bind(
              `cre_${crypto.randomUUID()}`,
              active.tenantId,
              crId,
              user.id,
              active.roleCode,
              body.comment ?? `Implemented into contract v${nextVersionNumber}.`,
              contentSha256,
              nowIso,
            ),
          buildAuditInsert(db, {
            tenantId: active.tenantId,
            actorUserId: user.id,
            actorRole: active.roleCode,
            action: 'SCOPELOCK_CR_IMPLEMENTED',
            entityType: 'change_request',
            entityId: crId,
            correlationId: c.get('requestId'),
            details: {
              contractId: contract.id,
              previousVersionId: cr.base_contract_version_id,
              newVersionId,
              versionNumber: nextVersionNumber,
              previousAgreedPaise: contract.agreed_amount_paise,
              newAgreedAmountPaise,
              creditPaymentId,
            },
            createdAt: nowIso,
          }),
        );

        const implCustomerIds = await listProjectCustomerUserIds(
          db,
          active.tenantId,
          cr.project_id,
        );
        for (const custUid of implCustomerIds) {
          batch.push(
            buildNotificationInsert({
              db,
              tenantId: active.tenantId,
              userId: custUid,
              projectId: cr.project_id,
              eventKey: 'scopelock.implemented',
              title: `Contract v${nextVersionNumber} implemented`,
              titleKn: `ಒಪ್ಪಂದ v${nextVersionNumber} ಜಾರಿಯಾಗಿದೆ`,
              body: `Approved change ${cr.cr_number} (${cr.title}) updated your contract.`,
              bodyKn: `ಅನುಮೋದಿತ ಬದಲಾವಣೆ ${cr.cr_number} (${cr.title}) ಒಪ್ಪಂದಕ್ಕೆ ಸೇರಿದೆ.`,
              entityType: 'change_request',
              entityId: crId,
              dedupKey: `cr_impl_${crId}_v${nextCrVersion}`,
              createdAt: nowIso,
            }),
          );
        }

        await executeAtomicBatch(db, batch);

        return c.json({
          ok: true,
          request_id: c.get('requestId'),
          data: {
            changeRequestId: crId,
            state: 'implemented',
            contractId: contract.id,
            resultingContractVersionId: newVersionId,
            resultingVersionNumber: nextVersionNumber,
            revisedContractAmountPaise: newAgreedAmountPaise,
            implementationCreditPaymentId: creditPaymentId,
            contentSha256,
            version: nextCrVersion,
          },
        });
      }

      // Non-implementation state transitions
      let setSql = `state = ?1, version = ?2, updated_at = ?3`;
      const extraBinds: unknown[] = [body.targetState, nextCrVersion, nowIso];
      let snapshotForEvent = currentDigest;

      if (body.targetState === 'contractor_approved') {
        setSql += `, contractor_approved_by = ?4, contractor_approved_at = ?5, approved_snapshot_sha256 = ?6`;
        extraBinds.push(user.id, nowIso, currentDigest);
      } else if (body.targetState === 'customer_approved') {
        setSql += `, customer_approved_by = ?4, customer_approved_at = ?5`;
        extraBinds.push(user.id, nowIso);
        snapshotForEvent = cr.approved_snapshot_sha256!;
      }

      const whereIdxStart = extraBinds.length + 1;
      const notifTargets =
        body.targetState === 'contractor_approved'
          ? await listProjectCustomerUserIds(db, active.tenantId, cr.project_id)
          : body.targetState === 'customer_approved' ||
              body.targetState === 'disputed' ||
              body.targetState === 'clarification_requested'
            ? await listTenantManagerUserIds(db, active.tenantId)
            : [];

      const transitionNotifs = notifTargets.map((uid) =>
        buildNotificationInsert({
          db,
          tenantId: active.tenantId,
          userId: uid,
          projectId: cr.project_id,
          eventKey: `scopelock.${body.targetState}`,
          title: `Change ${cr.cr_number}: ${cr.title}`,
          titleKn: `ಬದಲಾವಣೆ ${cr.cr_number}: ${cr.title}`,
          body:
            body.targetState === 'contractor_approved'
              ? 'Ready for your homeowner review and approval.'
              : `Status updated to ${body.targetState}.`,
          bodyKn:
            body.targetState === 'contractor_approved'
              ? 'ನಿಮ್ಮ ಪರಿಶೀಲನೆ ಮತ್ತು ಒಪ್ಪಿಗೆಗಾಗಿ ಸಿದ್ಧವಾಗಿದೆ.'
              : `ಬದಲಾವಣೆ ಸ್ಥಿತಿ ನವೀಕರಿಸಲಾಗಿದೆ.`,
          entityType: 'change_request',
          entityId: crId,
          dedupKey: `cr_${crId}_${body.targetState}_v${nextCrVersion}`,
          createdAt: nowIso,
        }),
      );

      await executeAtomicBatch(db, [
        db
          .prepare(
            `INSERT INTO entity_version_locks (entity_type, entity_id, version_number, locked_at)
             VALUES ('change_request', ?1, ?2, ?3)`,
          )
          .bind(crId, nextCrVersion, nowIso),
        db
          .prepare(
            `UPDATE change_requests SET ${setSql}
             WHERE id = ?${whereIdxStart} AND tenant_id = ?${whereIdxStart + 1} AND version = ?${whereIdxStart + 2}`,
          )
          .bind(...extraBinds, crId, active.tenantId, body.expectedVersion),
        db
          .prepare(
            `INSERT INTO change_request_events
             (id, tenant_id, change_request_id, from_state, to_state, actor_user_id, actor_role, comment, snapshot_hash, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
          )
          .bind(
            `cre_${crypto.randomUUID()}`,
            active.tenantId,
            crId,
            cr.state,
            body.targetState,
            user.id,
            active.roleCode,
            body.comment ?? `Transitioned to ${body.targetState}.`,
            snapshotForEvent,
            nowIso,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: `SCOPELOCK_CR_${body.targetState.toUpperCase()}`,
          entityType: 'change_request',
          entityId: crId,
          correlationId: c.get('requestId'),
          details: {
            fromState: cr.state,
            toState: body.targetState,
            comment: body.comment ?? null,
          },
          createdAt: nowIso,
        }),
        ...transitionNotifs,
      ]);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          changeRequestId: crId,
          state: body.targetState,
          approvedSnapshotSha256:
            body.targetState === 'contractor_approved'
              ? currentDigest
              : body.targetState === 'customer_approved'
                ? cr.approved_snapshot_sha256
                : null,
          version: nextCrVersion,
        },
      });
    },
  );

  // 8. Material Recovery Records (supplier returns, reuse, approved transfer with duplicate credit prevention)
  routes.post(
    '/change-requests/:crId/material-recoveries',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const crId = c.req.param('crId');
      const body = await parseValidatedJson(c, createMaterialRecoverySchema);

      const { cr, recoveries } = await loadCrWithAccess({
        db,
        tenantId: active.tenantId,
        userId: user.id,
        roleCode: active.roleCode,
        crId,
      });

      if (isScopeLockTerminalState(cr.state)) {
        throw new ApiHttpError(
          409,
          'SCOPELOCK_TERMINAL_STATE',
          'Cannot add material recoveries to a terminal change request.',
        );
      }

      if (body.destinationProjectId) {
        await verifyProjectAccess(
          db,
          active.tenantId,
          user.id,
          active.roleCode,
          body.destinationProjectId,
        );
      }

      const nextRecoveries = [
        ...recoveries.map((r) => ({
          recoveryType: r.recovery_type,
          originalPurchasePaise: r.original_purchase_paise,
          estimatedRecoveryPaise: r.estimated_recovery_paise,
          verifiedRecoveryPaise: r.verified_recovery_paise,
          restockingChargePaise: r.restocking_charge_paise,
          status: r.status,
        })),
        {
          recoveryType: body.recoveryType,
          originalPurchasePaise: body.originalPurchasePaise,
          estimatedRecoveryPaise: body.estimatedRecoveryPaise,
          verifiedRecoveryPaise: null,
          restockingChargePaise: body.restockingChargePaise,
          status: 'estimated' as const,
        },
      ];

      const recSummary = summarizeMaterialRecoveries(nextRecoveries);
      const effectivePurchases = Math.max(
        cr.material_purchases_paise,
        recSummary.totalOriginalPurchasePaise,
      );
      const settled = calculateScopeLockSettlement({
        changeType: cr.change_type,
        originalWorkValuePaise: cr.original_work_value_paise,
        revisedWorkValuePaise: cr.revised_work_value_paise,
        completedWorkValuePaise: cr.completed_work_value_paise,
        materialPurchasesPaise: effectivePurchases,
        recoverableMaterialCreditPaise: recSummary.effectiveRecoveryCreditPaise,
        labourCommitmentsPaise: cr.labour_commitments_paise,
        demolitionReworkPaise: cr.demolition_rework_paise,
        additionalEligibleExpensesPaise: cr.additional_eligible_expenses_paise,
        taxDeltaPaise: cr.tax_delta_paise,
        contractorInternalCostDeltaPaise: cr.contractor_internal_cost_delta_paise,
        mixedScopeApproved: cr.mixed_scope_approved === 1,
      });

      const recId = `mrec_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      const resetApproval = cr.state === 'contractor_approved' || cr.state === 'customer_approved';
      const nextState: ScopeLockState = resetApproval ? 'under_review' : cr.state;

      await executeAtomicBatch(db, [
        db
          .prepare(
            `INSERT INTO change_request_material_recoveries
             (id, tenant_id, project_id, change_request_id, material_reference_key, material_name,
              unit, quantity_milli, recovery_type, original_purchase_paise, estimated_recovery_paise,
              verified_recovery_paise, restocking_charge_paise, destination_project_id, status,
              notes, recorded_by, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, NULL, ?12, ?13, 'estimated', ?14, ?15, ?16, ?16)`,
          )
          .bind(
            recId,
            active.tenantId,
            cr.project_id,
            crId,
            body.materialReferenceKey ?? null,
            body.materialName,
            body.unit,
            body.quantityMilli,
            body.recoveryType,
            body.originalPurchasePaise,
            body.estimatedRecoveryPaise,
            body.restockingChargePaise,
            body.destinationProjectId ?? null,
            body.notes ?? null,
            user.id,
            nowIso,
          ),
        db
          .prepare(
            `UPDATE change_requests
             SET material_purchases_paise = ?1,
                 recoverable_material_credit_paise = ?2,
                 net_customer_delta_paise = ?3,
                 contractor_profit_impact_paise = ?4,
                 state = ?5,
                 contractor_approved_by = CASE WHEN ?6 THEN NULL ELSE contractor_approved_by END,
                 contractor_approved_at = CASE WHEN ?6 THEN NULL ELSE contractor_approved_at END,
                 customer_approved_by = CASE WHEN ?6 THEN NULL ELSE customer_approved_by END,
                 customer_approved_at = CASE WHEN ?6 THEN NULL ELSE customer_approved_at END,
                 approved_snapshot_sha256 = CASE WHEN ?6 THEN NULL ELSE approved_snapshot_sha256 END,
                 version = version + 1,
                 updated_at = ?7
             WHERE id = ?8 AND tenant_id = ?9`,
          )
          .bind(
            effectivePurchases,
            recSummary.effectiveRecoveryCreditPaise,
            settled.netCustomerDeltaPaise,
            settled.contractorProfitImpactPaise,
            nextState,
            resetApproval ? 1 : 0,
            nowIso,
            crId,
            active.tenantId,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'SCOPELOCK_MATERIAL_RECOVERY_ADDED',
          entityType: 'change_request',
          entityId: crId,
          correlationId: c.get('requestId'),
          details: {
            recoveryId: recId,
            recoveryType: body.recoveryType,
            effectiveRecoveryCreditPaise: recSummary.effectiveRecoveryCreditPaise,
            netCustomerDeltaPaise: settled.netCustomerDeltaPaise,
          },
          createdAt: nowIso,
        }),
      ]);

      return c.json(
        {
          ok: true,
          request_id: c.get('requestId'),
          data: {
            recoveryId: recId,
            effectiveRecoveryCreditPaise: recSummary.effectiveRecoveryCreditPaise,
            netCustomerDeltaPaise: settled.netCustomerDeltaPaise,
          },
        },
        201,
      );
    },
  );

  // 9. Verify / Credit / Cancel Material Recovery
  routes.patch(
    '/change-requests/:crId/material-recoveries/:recoveryId',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const crId = c.req.param('crId');
      const recoveryId = c.req.param('recoveryId');
      const body = await parseValidatedJson(c, verifyMaterialRecoverySchema);

      const { cr, recoveries } = await loadCrWithAccess({
        db,
        tenantId: active.tenantId,
        userId: user.id,
        roleCode: active.roleCode,
        crId,
      });

      if (isScopeLockTerminalState(cr.state)) {
        throw new ApiHttpError(
          409,
          'SCOPELOCK_TERMINAL_STATE',
          'Terminal change requests cannot update material recoveries.',
        );
      }

      const target = recoveries.find((r) => r.id === recoveryId);
      if (!target) {
        throw new ApiHttpError(404, 'RECOVERY_NOT_FOUND', 'Material recovery record not found.');
      }

      const nextRecoveries = recoveries.map((r) =>
        r.id === recoveryId
          ? {
              recoveryType: r.recovery_type,
              originalPurchasePaise: r.original_purchase_paise,
              estimatedRecoveryPaise: r.estimated_recovery_paise,
              verifiedRecoveryPaise:
                body.verifiedRecoveryPaise !== undefined
                  ? body.verifiedRecoveryPaise
                  : r.verified_recovery_paise,
              restockingChargePaise: body.restockingChargePaise ?? r.restocking_charge_paise,
              status: body.status,
            }
          : {
              recoveryType: r.recovery_type,
              originalPurchasePaise: r.original_purchase_paise,
              estimatedRecoveryPaise: r.estimated_recovery_paise,
              verifiedRecoveryPaise: r.verified_recovery_paise,
              restockingChargePaise: r.restocking_charge_paise,
              status: r.status,
            },
      );

      const recSummary = summarizeMaterialRecoveries(nextRecoveries);
      const settled = calculateScopeLockSettlement({
        changeType: cr.change_type,
        originalWorkValuePaise: cr.original_work_value_paise,
        revisedWorkValuePaise: cr.revised_work_value_paise,
        completedWorkValuePaise: cr.completed_work_value_paise,
        materialPurchasesPaise: cr.material_purchases_paise,
        recoverableMaterialCreditPaise: recSummary.effectiveRecoveryCreditPaise,
        labourCommitmentsPaise: cr.labour_commitments_paise,
        demolitionReworkPaise: cr.demolition_rework_paise,
        additionalEligibleExpensesPaise: cr.additional_eligible_expenses_paise,
        taxDeltaPaise: cr.tax_delta_paise,
        contractorInternalCostDeltaPaise: cr.contractor_internal_cost_delta_paise,
        mixedScopeApproved: cr.mixed_scope_approved === 1,
      });

      const nowIso = new Date().toISOString();
      const resetApproval = cr.state === 'contractor_approved' || cr.state === 'customer_approved';

      await executeAtomicBatch(db, [
        db
          .prepare(
            `UPDATE change_request_material_recoveries
             SET status = ?1,
                 verified_recovery_paise = ?2,
                 restocking_charge_paise = ?3,
                 notes = ?4,
                 verified_by = ?5,
                 updated_at = ?6
             WHERE id = ?7 AND tenant_id = ?8 AND change_request_id = ?9`,
          )
          .bind(
            body.status,
            body.verifiedRecoveryPaise !== undefined
              ? body.verifiedRecoveryPaise
              : target.verified_recovery_paise,
            body.restockingChargePaise ?? target.restocking_charge_paise,
            body.notes !== undefined ? body.notes : target.notes,
            user.id,
            nowIso,
            recoveryId,
            active.tenantId,
            crId,
          ),
        db
          .prepare(
            `UPDATE change_requests
             SET recoverable_material_credit_paise = ?1,
                 net_customer_delta_paise = ?2,
                 contractor_profit_impact_paise = ?3,
                 state = CASE WHEN ?4 THEN 'under_review' ELSE state END,
                 contractor_approved_by = CASE WHEN ?4 THEN NULL ELSE contractor_approved_by END,
                 contractor_approved_at = CASE WHEN ?4 THEN NULL ELSE contractor_approved_at END,
                 customer_approved_by = CASE WHEN ?4 THEN NULL ELSE customer_approved_by END,
                 customer_approved_at = CASE WHEN ?4 THEN NULL ELSE customer_approved_at END,
                 approved_snapshot_sha256 = CASE WHEN ?4 THEN NULL ELSE approved_snapshot_sha256 END,
                 version = version + 1,
                 updated_at = ?5
             WHERE id = ?6 AND tenant_id = ?7`,
          )
          .bind(
            recSummary.effectiveRecoveryCreditPaise,
            settled.netCustomerDeltaPaise,
            settled.contractorProfitImpactPaise,
            resetApproval ? 1 : 0,
            nowIso,
            crId,
            active.tenantId,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'SCOPELOCK_MATERIAL_RECOVERY_UPDATED',
          entityType: 'change_request',
          entityId: crId,
          correlationId: c.get('requestId'),
          details: {
            recoveryId,
            status: body.status,
            effectiveRecoveryCreditPaise: recSummary.effectiveRecoveryCreditPaise,
          },
          createdAt: nowIso,
        }),
      ]);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          recoveryId,
          status: body.status,
          effectiveRecoveryCreditPaise: recSummary.effectiveRecoveryCreditPaise,
          netCustomerDeltaPaise: settled.netCustomerDeltaPaise,
        },
      });
    },
  );

  // 10. PayTrack ScopeLock Refund or Credit Adjustment (never exceeds confirmed customer receipts)
  routes.post(
    '/projects/:projectId/payments/scopelock-adjustment',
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
      const body = await parseValidatedJson(c, recordRefundOrCreditSchema);

      const endpoint = `/api/v1/projects/${projectId}/payments/scopelock-adjustment`;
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

      if (body.changeRequestId) {
        const crCheck = await db
          .prepare(
            `SELECT id FROM change_requests WHERE id = ?1 AND tenant_id = ?2 AND project_id = ?3`,
          )
          .bind(body.changeRequestId, active.tenantId, projectId)
          .first<{ id: string }>();
        if (!crCheck) {
          throw new ApiHttpError(
            404,
            'CHANGE_REQUEST_NOT_FOUND',
            'Linked change request not found on this site.',
          );
        }
      }

      const [contractSum, allPay] = await Promise.all([
        db
          .prepare(
            `SELECT COALESCE(SUM(agreed_amount_paise), 0) AS total_agreed
             FROM contracts WHERE tenant_id = ?1 AND project_id = ?2
               AND contract_stage IN ('issued','accepted_in_app','externally_agreed')`,
          )
          .bind(active.tenantId, projectId)
          .first<{ total_agreed: number }>(),
        db
          .prepare(
            `SELECT direction, status, amount_paise, invoice_id FROM payment_transactions
             WHERE tenant_id = ?1 AND project_id = ?2`,
          )
          .bind(active.tenantId, projectId)
          .all<{
            direction: 'customer_payment' | 'customer_refund' | 'scopelock_credit';
            status: 'pending' | 'confirmed' | 'reversed';
            amount_paise: number;
            invoice_id: string | null;
          }>(),
      ]);

      const paySummary = summarizeProjectPayments(
        contractSum?.total_agreed ?? 0,
        (allPay.results ?? []).map((r): PaymentRecordInput => ({
          direction: r.direction,
          status: r.status,
          amountPaise: r.amount_paise,
          invoiceId: r.invoice_id,
        })),
      );

      if (
        body.direction === 'customer_refund' &&
        body.amountPaise > paySummary.paymentsReceivedPaise
      ) {
        throw new ApiHttpError(
          422,
          'OVERPAYMENT_OR_REFUND_EXCEEDS_RECEIPTS',
          'Refund amount cannot exceed net confirmed customer receipts.',
        );
      }

      const paymentId = `pay_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      const responsePayload = {
        ok: true as const,
        request_id: c.get('requestId'),
        data: {
          payment: {
            id: paymentId,
            projectId,
            direction: body.direction,
            method: body.method,
            amountPaise: body.amountPaise,
            receivedAt: body.receivedAt,
            status: 'confirmed',
          },
        },
      };

      const batch: D1PreparedStatement[] = [
        db
          .prepare(
            `INSERT INTO payment_transactions
             (id, tenant_id, project_id, customer_id, change_request_id, direction, payment_kind,
              method, reference_no, description, status, amount_paise, received_at, confirmed_at, recorded_by, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'final', ?7, ?8, ?9, 'confirmed', ?10, ?11, ?12, ?13, ?12)`,
          )
          .bind(
            paymentId,
            active.tenantId,
            projectId,
            project.customer_id ?? null,
            body.changeRequestId ?? null,
            body.direction,
            body.method,
            body.referenceNo ?? null,
            body.description,
            body.amountPaise,
            body.receivedAt,
            nowIso,
            user.id,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action:
            body.direction === 'customer_refund'
              ? 'CUSTOMER_REFUND_RECORDED'
              : 'SCOPELOCK_CREDIT_RECORDED',
          entityType: 'payment',
          entityId: paymentId,
          correlationId: c.get('requestId'),
          details: { projectId, amountPaise: body.amountPaise, direction: body.direction },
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
