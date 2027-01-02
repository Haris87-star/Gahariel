import type { Context } from 'hono';
import {
  calculateProjectProgress,
  summarizeContractorFinances,
  type ContractorFinancialSummary,
  type ExpenseLedgerInput,
  type PaymentRecordInput,
  type WageLedgerEntryInput,
} from '@gahariel/domain';
import type { TenantRole } from '@gahariel/schemas';
import { sha256Hex } from './crypto.js';
import { ApiHttpError } from './d1.js';
import type { AppEnv } from '../types.js';

export const TENANT_WIDE_ROLES: readonly TenantRole[] = [
  'contractor_owner',
  'contractor_manager',
  'accountant',
];

export function isTenantWideRole(roleCode: TenantRole): boolean {
  return TENANT_WIDE_ROLES.includes(roleCode);
}

export function parsePagination(c: Context<AppEnv>): { limit: number; offset: number } {
  const rawLimit = Number.parseInt(c.req.query('limit') ?? '25', 10);
  const rawOffset = Number.parseInt(c.req.query('offset') ?? '0', 10);
  const limit = Number.isFinite(rawLimit) ? Math.min(50, Math.max(1, rawLimit)) : 25;
  const offset = Number.isFinite(rawOffset) ? Math.max(0, rawOffset) : 0;
  return { limit, offset };
}

export interface ProjectRow {
  id: string;
  tenant_id: string;
  code: string;
  name: string;
  name_kn: string | null;
  customer_id: string | null;
  site_address: string;
  city: string;
  construction_category: string;
  scope_summary: string | null;
  status: string;
  start_date: string | null;
  target_end_date: string | null;
  estimated_cost_paise: number;
  agreed_contract_paise: number | null;
  supervisor_user_id: string | null;
  cover_photo_url: string | null;
  archived_at: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}

export async function verifyProjectAccess(
  db: D1Database,
  tenantId: string,
  userId: string,
  roleCode: TenantRole,
  projectId: string,
): Promise<ProjectRow> {
  const project = await db
    .prepare(
      `SELECT id, tenant_id, code, name, name_kn, customer_id, site_address, city,
              construction_category, scope_summary, status, start_date, target_end_date,
              estimated_cost_paise, agreed_contract_paise, supervisor_user_id, cover_photo_url, archived_at,
              version, created_at, updated_at
       FROM projects WHERE id = ?1 AND tenant_id = ?2`,
    )
    .bind(projectId, tenantId)
    .first<ProjectRow>();

  if (!project) {
    throw new ApiHttpError(404, 'PROJECT_NOT_FOUND', 'Project not found.');
  }

  if (!isTenantWideRole(roleCode)) {
    const pm = await db
      .prepare(
        `SELECT id FROM project_memberships
         WHERE tenant_id = ?1 AND project_id = ?2 AND user_id = ?3 AND status = 'active'`,
      )
      .bind(tenantId, projectId, userId)
      .first<{ id: string }>();
    if (!pm) {
      throw new ApiHttpError(
        403,
        'PROJECT_ACCESS_DENIED',
        'You are not assigned to this construction site.',
      );
    }
  }

  return project;
}

export async function verifyCustomerInTenant(
  db: D1Database,
  tenantId: string,
  customerId: string,
): Promise<{ id: string; display_name: string; status: string }> {
  const row = await db
    .prepare(`SELECT id, display_name, status FROM customers WHERE id = ?1 AND tenant_id = ?2`)
    .bind(customerId, tenantId)
    .first<{ id: string; display_name: string; status: string }>();

  if (!row) {
    throw new ApiHttpError(
      404,
      'CUSTOMER_NOT_FOUND',
      'Customer record not found in your business workspace.',
    );
  }
  return row;
}

export async function verifyWorkerInTenant(
  db: D1Database,
  tenantId: string,
  workerId: string,
): Promise<{
  id: string;
  display_name: string;
  trade_type: string;
  daily_rate_paise: number;
  assigned_project_id: string | null;
  linked_user_id: string | null;
  status: string;
}> {
  const row = await db
    .prepare(
      `SELECT id, display_name, trade_type, daily_rate_paise, assigned_project_id, linked_user_id, status
       FROM workers WHERE id = ?1 AND tenant_id = ?2`,
    )
    .bind(workerId, tenantId)
    .first<{
      id: string;
      display_name: string;
      trade_type: string;
      daily_rate_paise: number;
      assigned_project_id: string | null;
      linked_user_id: string | null;
      status: string;
    }>();

  if (!row) {
    throw new ApiHttpError(
      404,
      'WORKER_NOT_FOUND',
      'Worker record not found in your business workspace.',
    );
  }
  return row;
}

export async function resolveIdempotency(params: {
  db: D1Database;
  tenantId: string;
  userId: string;
  endpoint: string;
  clientMutationId: string | undefined;
  headerKey: string | undefined;
  payload: unknown;
}): Promise<{
  key: string | null;
  requestSha256: string | null;
  cached: { status: number; body: Record<string, unknown> } | null;
}> {
  const key = params.headerKey?.trim() || params.clientMutationId?.trim() || '' || null;
  if (!key) {
    return { key: null, requestSha256: null, cached: null };
  }
  if (key.length < 8 || key.length > 80) {
    throw new ApiHttpError(
      400,
      'INVALID_IDEMPOTENCY_KEY',
      'Idempotency key must be between 8 and 80 characters.',
    );
  }

  const requestSha256 = await sha256Hex(JSON.stringify(params.payload));
  const existing = await params.db
    .prepare(
      `SELECT request_sha256, response_status, response_body_json
       FROM idempotency_keys
       WHERE tenant_id = ?1 AND user_id = ?2 AND client_mutation_id = ?3 AND endpoint = ?4`,
    )
    .bind(params.tenantId, params.userId, key, params.endpoint)
    .first<{ request_sha256: string; response_status: number; response_body_json: string }>();

  if (!existing) {
    // Cross-channel idempotency: if the same client_mutation_id was already executed
    // via online API or offline /sync/batch, deduplicate instead of double-executing.
    const crossChannel = await params.db
      .prepare(
        `SELECT response_status, response_body_json
         FROM idempotency_keys
         WHERE tenant_id = ?1 AND user_id = ?2 AND client_mutation_id = ?3
         LIMIT 1`,
      )
      .bind(params.tenantId, params.userId, key)
      .first<{ response_status: number; response_body_json: string }>();
    if (crossChannel) {
      return {
        key,
        requestSha256,
        cached: {
          status: crossChannel.response_status,
          body: JSON.parse(crossChannel.response_body_json) as Record<string, unknown>,
        },
      };
    }
    return { key, requestSha256, cached: null };
  }

  if (existing.request_sha256 !== requestSha256) {
    throw new ApiHttpError(
      422,
      'IDEMPOTENCY_KEY_REUSE_MISMATCH',
      'This offline confirmation ID was already used for a different request.',
    );
  }

  return {
    key,
    requestSha256,
    cached: {
      status: existing.response_status,
      body: JSON.parse(existing.response_body_json) as Record<string, unknown>,
    },
  };
}

export function buildIdempotencyInsert(params: {
  db: D1Database;
  tenantId: string;
  userId: string;
  key: string;
  endpoint: string;
  requestSha256: string;
  responseStatus: number;
  responseBody: unknown;
  nowIso: string;
}): D1PreparedStatement {
  const expiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
  return params.db
    .prepare(
      `INSERT INTO idempotency_keys
       (id, tenant_id, user_id, client_mutation_id, endpoint, request_sha256, response_status, response_body_json, created_at, expires_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
    )
    .bind(
      `idm_${crypto.randomUUID()}`,
      params.tenantId,
      params.userId,
      params.key,
      params.endpoint,
      params.requestSha256,
      params.responseStatus,
      JSON.stringify(params.responseBody),
      params.nowIso,
      expiresAt,
    );
}

export async function getProjectMilestoneProgress(
  db: D1Database,
  tenantId: string,
  projectId: string,
) {
  const msRes = await db
    .prepare(
      `SELECT status, weight_bps FROM project_milestones WHERE tenant_id = ?1 AND project_id = ?2`,
    )
    .bind(tenantId, projectId)
    .all<{ status: 'pending' | 'in_progress' | 'completed'; weight_bps: number }>();

  return calculateProjectProgress(
    (msRes.results ?? []).map((r) => ({ status: r.status, weightBps: r.weight_bps })),
  );
}

export async function computeFinancialSummaryForScope(
  db: D1Database,
  tenantId: string,
  projectId?: string,
): Promise<ContractorFinancialSummary> {
  const quoteSql = projectId
    ? `SELECT COALESCE(SUM(total_paise), 0) AS total_quoted
       FROM (
         SELECT total_paise FROM quotations
         WHERE tenant_id = ?1 AND project_id = ?2 AND status IN ('sent','customer_approved')
         ORDER BY revision_number DESC, created_at DESC LIMIT 1
       )`
    : `SELECT COALESCE(SUM(q.total_paise), 0) AS total_quoted
       FROM quotations q
       WHERE q.tenant_id = ?1
         AND q.status IN ('sent','customer_approved')
         AND q.id = (
           SELECT q2.id FROM quotations q2
           WHERE q2.tenant_id = q.tenant_id AND q2.project_id = q.project_id
             AND q2.status IN ('sent','customer_approved')
           ORDER BY q2.revision_number DESC, q2.created_at DESC LIMIT 1
         )`;

  const contractSql = projectId
    ? `SELECT COALESCE(SUM(agreed_amount_paise), 0) AS total_agreed
       FROM contracts
       WHERE tenant_id = ?1 AND project_id = ?2
         AND contract_stage IN ('issued','accepted_in_app','externally_agreed')`
    : `SELECT COALESCE(SUM(agreed_amount_paise), 0) AS total_agreed
       FROM contracts
       WHERE tenant_id = ?1
         AND contract_stage IN ('issued','accepted_in_app','externally_agreed')`;

  const paymentSql = projectId
    ? `SELECT direction, status, amount_paise, invoice_id
       FROM payment_transactions WHERE tenant_id = ?1 AND project_id = ?2`
    : `SELECT direction, status, amount_paise, invoice_id
       FROM payment_transactions WHERE tenant_id = ?1`;

  const expenseSql = projectId
    ? `SELECT total_paise, payment_state, approval_status
       FROM expenses WHERE tenant_id = ?1 AND project_id = ?2`
    : `SELECT total_paise, payment_state, approval_status
       FROM expenses WHERE tenant_id = ?1`;

  const wageSql = projectId
    ? `SELECT worker_id, entry_type, amount_paise FROM wage_ledgers WHERE tenant_id = ?1 AND project_id = ?2`
    : `SELECT worker_id, entry_type, amount_paise FROM wage_ledgers WHERE tenant_id = ?1`;

  const bindArgs = projectId ? [tenantId, projectId] : [tenantId];

  const [quoteRow, contractRow, payRows, expRows, wageRows] = await Promise.all([
    db
      .prepare(quoteSql)
      .bind(...bindArgs)
      .first<{ total_quoted: number }>(),
    db
      .prepare(contractSql)
      .bind(...bindArgs)
      .first<{ total_agreed: number }>(),
    db
      .prepare(paymentSql)
      .bind(...bindArgs)
      .all<{
        direction: PaymentRecordInput['direction'];
        status: PaymentRecordInput['status'];
        amount_paise: number;
        invoice_id: string | null;
      }>(),
    db
      .prepare(expenseSql)
      .bind(...bindArgs)
      .all<{
        total_paise: number;
        payment_state: ExpenseLedgerInput['paymentState'];
        approval_status: ExpenseLedgerInput['approvalStatus'];
      }>(),
    db
      .prepare(wageSql)
      .bind(...bindArgs)
      .all<{
        worker_id: string;
        entry_type: WageLedgerEntryInput['entryType'];
        amount_paise: number;
      }>(),
  ]);

  return summarizeContractorFinances({
    quotedAmountPaise: quoteRow?.total_quoted ?? 0,
    agreedContractValuePaise: contractRow?.total_agreed ?? 0,
    payments: (payRows.results ?? []).map((r) => ({
      direction: r.direction,
      status: r.status,
      amountPaise: r.amount_paise,
      invoiceId: r.invoice_id,
    })),
    expenses: (expRows.results ?? []).map((r) => ({
      totalPaise: r.total_paise,
      paymentState: r.payment_state,
      approvalStatus: r.approval_status,
    })),
    wageEntries: (wageRows.results ?? []).map((r) => ({
      workerId: r.worker_id,
      entryType: r.entry_type,
      amountPaise: r.amount_paise,
    })),
  });
}
