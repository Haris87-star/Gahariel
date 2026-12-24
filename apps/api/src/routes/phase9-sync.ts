import { Hono } from 'hono';
import { z } from 'zod';
import {
  allocateOldestOutstandingFirst,
  assertSafePaise,
  calculateWageAccrualPaise,
  resolveShiftUnitsMilli,
  summarizeSupplierLedger,
} from '@gahariel/domain';
import { offlineSyncBatchRequestSchema, type TenantRole } from '@gahariel/schemas';
import { sha256Hex } from '../lib/crypto.js';
import { ApiHttpError, buildAuditInsert, executeAtomicBatch, requireDb } from '../lib/d1.js';
import { assertTenantWriteEntitled } from '../lib/entitlement-service.js';
import {
  buildIdempotencyInsert,
  resolveIdempotency,
  verifyCustomerInTenant,
  verifyProjectAccess,
} from '../lib/phase3-helpers.js';
import { checkAndIncrementRateLimit, recordSecurityEvent } from '../lib/security-events.js';
import { parseValidatedJson } from '../lib/validation.js';
import { requireAuth, requireCsrf, requireTenantRole } from '../middleware/auth.js';
import type { AppEnv } from '../types.js';

const SYNC_ALLOWED_ROLES: TenantRole[] = [
  'contractor_owner',
  'contractor_manager',
  'supervisor_engineer',
  'accountant',
];

/**
 * Per-operation role matrix aligned strictly with online authoritative endpoints.
 * Ensures no role (e.g. accountant or supervisor_engineer) gains extra permissions via /sync/batch.
 */
const SYNC_OPERATION_ROLES: Record<string, readonly TenantRole[]> = {
  expense_create: ['contractor_owner', 'contractor_manager', 'supervisor_engineer', 'accountant'],
  worker_advance_create: ['contractor_owner', 'contractor_manager', 'accountant'],
  attendance_record: ['contractor_owner', 'contractor_manager', 'supervisor_engineer'],
  customer_receipt_create: ['contractor_owner', 'contractor_manager', 'accountant'],
  site_progress_create: ['contractor_owner', 'contractor_manager', 'supervisor_engineer'],
  supplier_purchase_create: ['contractor_owner', 'contractor_manager', 'accountant'],
  supplier_payment_create: ['contractor_owner', 'contractor_manager', 'accountant'],
};

function strField(payload: Record<string, unknown>, key: string, fallback = ''): string {
  const v = payload[key];
  return typeof v === 'string' ? v.trim() : fallback;
}

function numField(payload: Record<string, unknown>, key: string): number | undefined {
  const v = payload[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

export interface SyncBatchItemResult {
  clientMutationId: string;
  operation: string;
  status: 'synced' | 'conflict' | 'permanent_rejected' | 'blocked_by_dependency';
  serverId: string | null;
  deduplicated: boolean;
  errorCode: string | null;
  message: string;
}

export function createPhase9SyncRoutes(): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  const reconcileSchema = z.object({
    clientMutationIds: z.array(z.string().trim().min(8).max(128)).min(1).max(100),
  });

  router.post(
    '/sync/reconcile',
    requireAuth,
    requireCsrf,
    requireTenantRole(SYNC_ALLOWED_ROLES),
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const body = await parseValidatedJson(c, reconcileSchema);
      const placeholders = body.clientMutationIds.map((_, idx) => `?${idx + 3}`).join(', ');
      const rows = await db
        .prepare(
          `SELECT DISTINCT client_mutation_id
           FROM idempotency_keys
           WHERE tenant_id = ?1 AND user_id = ?2
             AND response_status BETWEEN 200 AND 299
             AND client_mutation_id IN (${placeholders})`,
        )
        .bind(active.tenantId, user.id, ...body.clientMutationIds)
        .all<{ client_mutation_id: string }>();
      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          reconciledIds: (rows.results ?? []).map((r) => r.client_mutation_id),
        },
      });
    },
  );

  router.post(
    '/sync/batch',
    requireAuth,
    requireCsrf,
    requireTenantRole(SYNC_ALLOWED_ROLES),
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const body = await parseValidatedJson(c, offlineSyncBatchRequestSchema);
      const nowIso = new Date().toISOString();

      // Proportionate rate limit per tenant+user for offline sync bursts
      const rl = await checkAndIncrementRateLimit(db, `sync:${active.tenantId}:${user.id}`, 30, 60);
      if (!rl.allowed) {
        c.header('Retry-After', String(rl.retryAfterSeconds));
        await recordSecurityEvent(db, {
          eventType: 'SYNC_RATE_LIMITED',
          severity: 'warn',
          tenantId: active.tenantId,
          actorUserId: user.id,
          route: '/api/v1/sync/batch',
        });
        throw new ApiHttpError(
          429,
          'RATE_LIMIT_EXCEEDED',
          'Too many sync requests. Please wait before retrying.',
        );
      }

      // Server revalidates current entitlement before executing queued offline mutations
      await assertTenantWriteEntitled(db, {
        tenantId: active.tenantId,
        userId: user.id,
        route: '/api/v1/sync/batch',
        nowIso,
      });

      const results: SyncBatchItemResult[] = [];
      const succeededIds = new Set<string>();
      const failedIds = new Set<string>();

      for (const item of body.items) {
        if (item.dependsOnMutationId) {
          let depSatisfied = succeededIds.has(item.dependsOnMutationId);
          if (!depSatisfied && !failedIds.has(item.dependsOnMutationId)) {
            const prevDep = await db
              .prepare(
                `SELECT id FROM idempotency_keys
                 WHERE tenant_id = ?1 AND user_id = ?2 AND client_mutation_id = ?3
                 LIMIT 1`,
              )
              .bind(active.tenantId, user.id, item.dependsOnMutationId)
              .first<{ id: string }>();
            depSatisfied = Boolean(prevDep);
          }
          if (!depSatisfied) {
            failedIds.add(item.clientMutationId);
            results.push({
              clientMutationId: item.clientMutationId,
              operation: item.operation,
              status: 'blocked_by_dependency',
              serverId: null,
              deduplicated: false,
              errorCode: 'DEPENDENCY_NOT_SATISFIED',
              message:
                'Blocked because the prerequisite offline mutation is missing, out of order, or failed.',
            });
            continue;
          }
        }

        const endpoint = `POST:/api/v1/sync/batch:${item.operation}`;
        try {
          // Enforce operation-specific role permissions matching online routes
          const allowedOpRoles = SYNC_OPERATION_ROLES[item.operation] ?? [];
          if (!allowedOpRoles.includes(active.roleCode)) {
            throw new ApiHttpError(
              403,
              'INSUFFICIENT_ROLE_PERMISSION',
              `Your workspace role (${active.roleCode}) is not permitted to sync ${item.operation}.`,
            );
          }

          const idem = await resolveIdempotency({
            db,
            tenantId: active.tenantId,
            userId: user.id,
            endpoint,
            clientMutationId: item.clientMutationId,
            headerKey: undefined,
            payload: item,
          });
          if (idem.cached) {
            const cachedData = idem.cached.body as {
              data?: { serverId?: string; id?: string };
            };
            succeededIds.add(item.clientMutationId);
            results.push({
              clientMutationId: item.clientMutationId,
              operation: item.operation,
              status: 'synced',
              serverId: cachedData.data?.serverId ?? cachedData.data?.id ?? null,
              deduplicated: true,
              errorCode: null,
              message: 'Already synced on server.',
            });
            continue;
          }

          // Cross-endpoint idempotency check: prevent duplicate ledger rows when an online mutation
          // with the same clientMutationId is later replayed from a legacy SQLite outbox.
          const priorDirect = await db
            .prepare(
              `SELECT response_body_json FROM idempotency_keys
               WHERE tenant_id = ?1 AND user_id = ?2 AND client_mutation_id = ?3
                 AND response_status BETWEEN 200 AND 299
               LIMIT 1`,
            )
            .bind(active.tenantId, user.id, item.clientMutationId)
            .first<{ response_body_json: string }>();
          if (priorDirect) {
            let priorId: string | null = null;
            try {
              const parsed = JSON.parse(priorDirect.response_body_json) as {
                data?: {
                  id?: string;
                  serverId?: string;
                  expense?: { id?: string };
                  payment?: { id?: string };
                  attendance?: { id?: string };
                };
              };
              priorId =
                parsed.data?.serverId ??
                parsed.data?.id ??
                parsed.data?.expense?.id ??
                parsed.data?.payment?.id ??
                parsed.data?.attendance?.id ??
                null;
            } catch {
              // ignore non-JSON fallback
            }
            succeededIds.add(item.clientMutationId);
            results.push({
              clientMutationId: item.clientMutationId,
              operation: item.operation,
              status: 'synced',
              serverId: priorId,
              deduplicated: true,
              errorCode: null,
              message: 'Reconciled with existing server record.',
            });
            continue;
          }

          const project = await verifyProjectAccess(
            db,
            active.tenantId,
            user.id,
            active.roleCode,
            item.projectId,
          );
          const requestSha = await sha256Hex(JSON.stringify(item));
          let serverId = '';
          const stmts: D1PreparedStatement[] = [];

          if (item.operation === 'expense_create') {
            const amountPaise = Number(item.payload['amountPaise']);
            const taxPaise = Number(item.payload['taxPaise'] ?? 0);
            const category = strField(item.payload, 'category', 'other');
            const description = strField(item.payload, 'description', 'Offline site expense').slice(
              0,
              240,
            );
            const paymentMethod = strField(item.payload, 'paymentMethod', 'cash');
            const commitmentId = strField(item.payload, 'commitmentId');
            if (
              !Number.isInteger(amountPaise) ||
              amountPaise <= 0 ||
              !Number.isInteger(taxPaise) ||
              taxPaise < 0
            ) {
              throw new ApiHttpError(
                422,
                'INVALID_AMOUNT',
                'Expense amountPaise must be positive and taxPaise non-negative.',
              );
            }
            const totalPaise = assertSafePaise(amountPaise + taxPaise);
            if (commitmentId) {
              const comm = await db
                .prepare(
                  `SELECT id, status FROM project_commitments
                   WHERE id = ?1 AND tenant_id = ?2 AND project_id = ?3`,
                )
                .bind(commitmentId, active.tenantId, item.projectId)
                .first<{ id: string; status: string }>();
              if (!comm || comm.status === 'cancelled') {
                throw new ApiHttpError(
                  422,
                  'COMMITMENT_NOT_ACTIVE',
                  'Selected commitment is not active for this project.',
                );
              }
            }
            serverId = `exp_${crypto.randomUUID()}`;
            stmts.push(
              db
                .prepare(
                  `INSERT INTO expenses (
                    id, tenant_id, project_id, expense_scope, category, description,
                    payment_method, amount_paise, tax_paise, total_paise, expense_date,
                    payment_state, approval_status, commitment_id, created_by, created_at
                  ) VALUES (?, ?, ?, 'project', ?, ?, ?, ?, ?, ?, ?, 'paid', 'confirmed', ?, ?, ?)`,
                )
                .bind(
                  serverId,
                  active.tenantId,
                  item.projectId,
                  category,
                  description,
                  paymentMethod,
                  amountPaise,
                  taxPaise,
                  totalPaise,
                  item.businessDate,
                  commitmentId || null,
                  user.id,
                  nowIso,
                ),
            );
            if (commitmentId) {
              stmts.push(
                db
                  .prepare(
                    `UPDATE project_commitments
                     SET incurred_consumed_paise = incurred_consumed_paise + ?1,
                         updated_at = ?2
                     WHERE id = ?3 AND tenant_id = ?4`,
                  )
                  .bind(totalPaise, nowIso, commitmentId, active.tenantId),
              );
            }
          } else if (item.operation === 'worker_advance_create') {
            const workerId = strField(item.payload, 'workerId');
            const amountPaise = Number(item.payload['amountPaise']);
            const paymentMethod = strField(item.payload, 'paymentMethod', 'cash');
            if (!workerId || !Number.isInteger(amountPaise) || amountPaise <= 0) {
              throw new ApiHttpError(
                422,
                'INVALID_ADVANCE',
                'Worker ID and positive integer amountPaise are required.',
              );
            }
            assertSafePaise(amountPaise);
            const worker = await db
              .prepare(
                `SELECT id, linked_user_id, settlement_version
                 FROM workers WHERE id = ?1 AND tenant_id = ?2 AND status = 'active'`,
              )
              .bind(workerId, active.tenantId)
              .first<{ id: string; linked_user_id: string | null; settlement_version: number }>();
            if (!worker) {
              throw new ApiHttpError(404, 'WORKER_NOT_FOUND', 'Active worker not found.');
            }
            if (
              item.expectedVersion !== undefined &&
              worker.settlement_version !== item.expectedVersion
            ) {
              throw new ApiHttpError(
                409,
                'WORKER_CONCURRENCY_CONFLICT',
                'Worker settlement state changed on server before offline sync.',
              );
            }
            serverId = `wl_${crypto.randomUUID()}`;
            const nextSettlementVer = worker.settlement_version + 1;
            stmts.push(
              db
                .prepare(
                  `INSERT INTO worker_settlement_version_locks (
                    tenant_id, worker_id, settlement_version, settlement_id, locked_at
                  ) VALUES (?1, ?2, ?3, ?4, ?5)`,
                )
                .bind(active.tenantId, worker.id, nextSettlementVer, serverId, nowIso),
              db
                .prepare(
                  `UPDATE workers
                   SET settlement_version = ?1, updated_at = ?2
                   WHERE id = ?3 AND tenant_id = ?4 AND settlement_version = ?5`,
                )
                .bind(
                  nextSettlementVer,
                  nowIso,
                  worker.id,
                  active.tenantId,
                  worker.settlement_version,
                ),
              db
                .prepare(
                  `INSERT INTO wage_ledgers (
                    id, tenant_id, project_id, worker_id, worker_user_id, entry_type,
                    amount_paise, payment_method, entry_date, notes, recorded_by, created_at
                  ) VALUES (?, ?, ?, ?, ?, 'advance', ?, ?, ?, ?, ?, ?)`,
                )
                .bind(
                  serverId,
                  active.tenantId,
                  item.projectId,
                  worker.id,
                  worker.linked_user_id,
                  amountPaise,
                  paymentMethod,
                  item.businessDate,
                  'Synced offline advance',
                  user.id,
                  nowIso,
                ),
            );
          } else if (item.operation === 'attendance_record') {
            const workerId = strField(item.payload, 'workerId');
            const status = strField(item.payload, 'status', 'present') as
              'present' | 'half_day' | 'absent';
            const worker = await db
              .prepare(
                `SELECT id, linked_user_id, daily_rate_paise, engagement_type
                 FROM workers WHERE id = ?1 AND tenant_id = ?2 AND status = 'active'`,
              )
              .bind(workerId, active.tenantId)
              .first<{
                id: string;
                linked_user_id: string | null;
                daily_rate_paise: number;
                engagement_type: string;
              }>();
            if (!worker) {
              throw new ApiHttpError(404, 'WORKER_NOT_FOUND', 'Active worker not found.');
            }
            if (
              worker.engagement_type === 'measured_piecework' ||
              worker.engagement_type === 'subcontractor'
            ) {
              throw new ApiHttpError(
                422,
                'PIECEWORK_ATTENDANCE_BLOCKED',
                'Piecework or subcontractor workers cannot be billed via daily attendance.',
              );
            }
            const [existingAttendance, paidLeave] = await Promise.all([
              db
                .prepare(
                  `SELECT id FROM attendance_logs
                   WHERE tenant_id = ?1 AND worker_id = ?2 AND work_date = ?3`,
                )
                .bind(active.tenantId, worker.id, item.businessDate)
                .first<{ id: string }>(),
              db
                .prepare(
                  `SELECT id FROM leave_requests
                   WHERE tenant_id = ?1 AND worker_id = ?2
                     AND start_date <= ?3 AND end_date >= ?3
                     AND status = 'approved' AND pay_mode = 'paid_configured'`,
                )
                .bind(active.tenantId, worker.id, item.businessDate)
                .first<{ id: string }>(),
            ]);
            if (existingAttendance) {
              throw new ApiHttpError(
                409,
                'DUPLICATE_ATTENDANCE',
                'Attendance already recorded for this worker on this date.',
              );
            }
            if (paidLeave) {
              throw new ApiHttpError(
                409,
                'PAID_LEAVE_ALREADY_ACCRUED',
                'Worker already has approved paid leave on this date.',
              );
            }
            const shiftUnitsMilli = resolveShiftUnitsMilli(status);
            const wageAccruedPaise = calculateWageAccrualPaise(
              worker.daily_rate_paise,
              shiftUnitsMilli,
            );
            serverId = `att_${crypto.randomUUID()}`;
            stmts.push(
              db
                .prepare(
                  `INSERT INTO attendance_logs (
                    id, tenant_id, project_id, worker_id, worker_user_id, work_date,
                    attendance_status, shift_units_milli, daily_rate_snapshot_paise,
                    wage_accrued_paise, source, recorded_by, created_at, updated_at
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'offline_sync', ?, ?, ?)`,
                )
                .bind(
                  serverId,
                  active.tenantId,
                  item.projectId,
                  worker.id,
                  worker.linked_user_id,
                  item.businessDate,
                  status,
                  shiftUnitsMilli,
                  worker.daily_rate_paise,
                  wageAccruedPaise,
                  user.id,
                  nowIso,
                  nowIso,
                ),
            );
            if (wageAccruedPaise > 0) {
              stmts.push(
                db
                  .prepare(
                    `INSERT INTO wage_ledgers (
                      id, tenant_id, project_id, worker_id, worker_user_id, entry_type,
                      amount_paise, reference_attendance_id, entry_date, notes, recorded_by, created_at
                    ) VALUES (?, ?, ?, ?, ?, 'accrual', ?, ?, ?, 'Synced offline attendance', ?, ?)`,
                  )
                  .bind(
                    `wl_${crypto.randomUUID()}`,
                    active.tenantId,
                    item.projectId,
                    worker.id,
                    worker.linked_user_id,
                    wageAccruedPaise,
                    serverId,
                    item.businessDate,
                    user.id,
                    nowIso,
                  ),
              );
            }
          } else if (item.operation === 'customer_receipt_create') {
            const amountPaise = Number(item.payload['amountPaise']);
            const method = strField(item.payload, 'method', 'upi');
            const customerId = strField(item.payload, 'customerId') || project.customer_id || '';
            if (!Number.isInteger(amountPaise) || amountPaise <= 0) {
              throw new ApiHttpError(
                422,
                'INVALID_AMOUNT',
                'Receipt amountPaise must be a positive integer.',
              );
            }
            assertSafePaise(amountPaise);
            if (customerId) {
              await verifyCustomerInTenant(db, active.tenantId, customerId);
            }
            serverId = `pay_${crypto.randomUUID()}`;
            stmts.push(
              db
                .prepare(
                  `INSERT INTO payment_transactions (
                    id, tenant_id, project_id, customer_id, direction, payment_kind, method,
                    status, amount_paise, received_at, recorded_by, confirmed_at, created_at
                  ) VALUES (?, ?, ?, ?, 'customer_payment', 'progress', ?, 'confirmed', ?, ?, ?, ?, ?)`,
                )
                .bind(
                  serverId,
                  active.tenantId,
                  item.projectId,
                  customerId || null,
                  method,
                  amountPaise,
                  item.businessDate,
                  user.id,
                  nowIso,
                  nowIso,
                ),
            );
          } else if (item.operation === 'site_progress_create') {
            const title = strField(item.payload, 'title', 'Offline Site Update').slice(0, 140);
            const workCompleted = strField(
              item.payload,
              'summary',
              strField(item.payload, 'workCompleted', 'Offline site progress update'),
            ).slice(0, 500);
            const currentActivity = strField(item.payload, 'currentActivity', workCompleted).slice(
              0,
              300,
            );
            serverId = `upd_${crypto.randomUUID()}`;
            stmts.push(
              db
                .prepare(
                  `INSERT INTO project_updates (
                    id, tenant_id, project_id, update_date, title, work_completed, current_activity,
                    progress_claim_kind, status, version, created_by, created_at, updated_at
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, 'contractor_reported', 'draft', 1, ?, ?, ?)`,
                )
                .bind(
                  serverId,
                  active.tenantId,
                  item.projectId,
                  item.businessDate,
                  title,
                  workCompleted,
                  currentActivity,
                  user.id,
                  nowIso,
                  nowIso,
                ),
            );
          } else if (item.operation === 'supplier_purchase_create') {
            const supplierId = strField(item.payload, 'supplierId');
            const totalPaise = Number(item.payload['totalAmountPaise']);
            const paidPaise = Number(item.payload['paidAtPurchasePaise'] ?? 0);
            const applyAdvancePaise = Number(item.payload['applyAdvancePaise'] ?? 0);
            const description = strField(
              item.payload,
              'description',
              'Offline material purchase',
            ).slice(0, 240);
            if (
              !supplierId ||
              !Number.isInteger(totalPaise) ||
              totalPaise <= 0 ||
              !Number.isInteger(paidPaise) ||
              paidPaise < 0 ||
              !Number.isInteger(applyAdvancePaise) ||
              applyAdvancePaise < 0 ||
              paidPaise + applyAdvancePaise > totalPaise
            ) {
              throw new ApiHttpError(
                422,
                'INVALID_SUPPLIER_PURCHASE',
                'Invalid supplier purchase payload.',
              );
            }
            assertSafePaise(totalPaise);
            const sup = await db
              .prepare(
                `SELECT id, version FROM suppliers WHERE id = ?1 AND tenant_id = ?2 AND status = 'active'`,
              )
              .bind(supplierId, active.tenantId)
              .first<{ id: string; version: number }>();
            if (!sup) {
              throw new ApiHttpError(404, 'SUPPLIER_NOT_FOUND', 'Active supplier not found.');
            }
            if (item.expectedVersion !== undefined && sup.version !== item.expectedVersion) {
              throw new ApiHttpError(
                409,
                'SUPPLIER_CONCURRENCY_CONFLICT',
                'Supplier ledger version changed before offline sync.',
              );
            }
            if (applyAdvancePaise > 0) {
              const [purchasesRes, paymentsRes, allocRes] = await Promise.all([
                db
                  .prepare(
                    `SELECT id, supplier_id, project_id, purchase_date, total_amount_paise,
                            paid_at_purchase_paise, advance_applied_paise, credit_note_paise, status
                     FROM supplier_purchases WHERE tenant_id = ?1 AND supplier_id = ?2`,
                  )
                  .bind(active.tenantId, supplierId)
                  .all<{
                    id: string;
                    supplier_id: string;
                    project_id: string;
                    purchase_date: string;
                    total_amount_paise: number;
                    paid_at_purchase_paise: number;
                    advance_applied_paise: number;
                    credit_note_paise: number;
                    status: 'open' | 'partially_paid' | 'settled' | 'cancelled';
                  }>(),
                db
                  .prepare(
                    `SELECT id, supplier_id, amount_paise, payment_kind, status
                     FROM supplier_payments WHERE tenant_id = ?1 AND supplier_id = ?2`,
                  )
                  .bind(active.tenantId, supplierId)
                  .all<{
                    id: string;
                    supplier_id: string;
                    amount_paise: number;
                    payment_kind: 'purchase_settlement' | 'advance' | 'refund_reversal';
                    status: 'confirmed' | 'reversed';
                  }>(),
                db
                  .prepare(
                    `SELECT spa.purchase_id, spa.allocated_paise, spa.allocation_type
                     FROM supplier_payment_allocations spa
                     INNER JOIN supplier_purchases sp ON sp.id = spa.purchase_id AND sp.tenant_id = spa.tenant_id
                     WHERE spa.tenant_id = ?1 AND sp.supplier_id = ?2`,
                  )
                  .bind(active.tenantId, supplierId)
                  .all<{
                    purchase_id: string;
                    allocated_paise: number;
                    allocation_type: 'cash_payment' | 'advance_application' | 'credit_note';
                  }>(),
              ]);
              const ledger = summarizeSupplierLedger(
                supplierId,
                (purchasesRes.results ?? []).map((p) => ({
                  id: p.id,
                  supplierId: p.supplier_id,
                  projectId: p.project_id,
                  purchaseDate: p.purchase_date,
                  totalAmountPaise: p.total_amount_paise,
                  paidAtPurchasePaise: p.paid_at_purchase_paise,
                  advanceAppliedPaise: p.advance_applied_paise,
                  creditNotePaise: p.credit_note_paise,
                  status: p.status,
                })),
                (paymentsRes.results ?? []).map((p) => ({
                  id: p.id,
                  supplierId: p.supplier_id,
                  amountPaise: p.amount_paise,
                  paymentKind: p.payment_kind,
                  status: p.status,
                })),
                (allocRes.results ?? []).map((a) => ({
                  purchaseId: a.purchase_id,
                  allocatedPaise: a.allocated_paise,
                  allocationType: a.allocation_type,
                })),
              );
              if (applyAdvancePaise > ledger.unadjustedAdvancePaise) {
                throw new ApiHttpError(
                  422,
                  'INSUFFICIENT_SUPPLIER_ADVANCE',
                  'Insufficient unallocated supplier advance credit for this purchase.',
                );
              }
            }
            serverId = `spu_${crypto.randomUUID()}`;
            const nextSupplierVer = sup.version + 1;
            const settledTotal = paidPaise + applyAdvancePaise;
            const status =
              settledTotal >= totalPaise ? 'settled' : settledTotal > 0 ? 'partially_paid' : 'open';
            stmts.push(
              db
                .prepare(
                  `INSERT INTO supplier_version_locks (
                    tenant_id, supplier_id, version_number, locked_at
                  ) VALUES (?1, ?2, ?3, ?4)`,
                )
                .bind(active.tenantId, sup.id, nextSupplierVer, nowIso),
              db
                .prepare(
                  `UPDATE suppliers SET version = ?1, updated_at = ?2
                   WHERE id = ?3 AND tenant_id = ?4 AND version = ?5`,
                )
                .bind(nextSupplierVer, nowIso, sup.id, active.tenantId, sup.version),
              db
                .prepare(
                  `INSERT INTO supplier_purchases (
                    id, tenant_id, project_id, supplier_id, purchase_date,
                    total_amount_paise, paid_at_purchase_paise, advance_applied_paise,
                    status, description, recording_pathway, document_origin,
                    version, created_by, created_at, updated_at
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual', 'gahariel_generated_purchase_summary', 1, ?, ?, ?)`,
                )
                .bind(
                  serverId,
                  active.tenantId,
                  item.projectId,
                  supplierId,
                  item.businessDate,
                  totalPaise,
                  paidPaise,
                  applyAdvancePaise,
                  status,
                  description,
                  user.id,
                  nowIso,
                  nowIso,
                ),
            );
          } else if (item.operation === 'supplier_payment_create') {
            const supplierId = strField(item.payload, 'supplierId');
            const amountPaise = Number(item.payload['amountPaise']);
            const paymentMethod = strField(item.payload, 'paymentMethod', 'cash');
            const paymentKind = strField(item.payload, 'paymentKind', 'purchase_settlement') as
              'purchase_settlement' | 'advance';
            if (!supplierId || !Number.isInteger(amountPaise) || amountPaise <= 0) {
              throw new ApiHttpError(
                422,
                'INVALID_SUPPLIER_PAYMENT',
                'Invalid supplier payment payload.',
              );
            }
            assertSafePaise(amountPaise);
            const sup = await db
              .prepare(
                `SELECT id, version FROM suppliers WHERE id = ?1 AND tenant_id = ?2 AND status = 'active'`,
              )
              .bind(supplierId, active.tenantId)
              .first<{ id: string; version: number }>();
            if (!sup) {
              throw new ApiHttpError(404, 'SUPPLIER_NOT_FOUND', 'Active supplier not found.');
            }
            if (item.expectedVersion !== undefined && sup.version !== item.expectedVersion) {
              throw new ApiHttpError(
                409,
                'SUPPLIER_CONCURRENCY_CONFLICT',
                'Supplier ledger version changed before offline sync.',
              );
            }
            serverId = `spy_${crypto.randomUUID()}`;
            const nextSupplierVer = sup.version + 1;
            stmts.push(
              db
                .prepare(
                  `INSERT INTO supplier_version_locks (
                    tenant_id, supplier_id, version_number, locked_at
                  ) VALUES (?1, ?2, ?3, ?4)`,
                )
                .bind(active.tenantId, sup.id, nextSupplierVer, nowIso),
              db
                .prepare(
                  `UPDATE suppliers SET version = ?1, updated_at = ?2
                   WHERE id = ?3 AND tenant_id = ?4 AND version = ?5`,
                )
                .bind(nextSupplierVer, nowIso, sup.id, active.tenantId, sup.version),
            );
            if (paymentKind === 'purchase_settlement') {
              const [purchasesRes, allocRes, creditRes] = await Promise.all([
                db
                  .prepare(
                    `SELECT id, total_amount_paise, paid_at_purchase_paise, purchase_date
                     FROM supplier_purchases
                     WHERE tenant_id = ?1 AND supplier_id = ?2 AND status != 'settled'
                     ORDER BY purchase_date ASC, created_at ASC`,
                  )
                  .bind(active.tenantId, supplierId)
                  .all<{
                    id: string;
                    total_amount_paise: number;
                    paid_at_purchase_paise: number;
                    purchase_date: string;
                  }>(),
                db
                  .prepare(
                    `SELECT spa.purchase_id, SUM(spa.allocated_paise) AS allocated_paise
                     FROM supplier_payment_allocations spa
                     INNER JOIN supplier_purchases sp ON sp.id = spa.purchase_id AND sp.tenant_id = spa.tenant_id
                     WHERE spa.tenant_id = ?1 AND sp.supplier_id = ?2
                     GROUP BY spa.purchase_id`,
                  )
                  .bind(active.tenantId, supplierId)
                  .all<{ purchase_id: string; allocated_paise: number }>(),
                db
                  .prepare(
                    `SELECT scn.purchase_id, SUM(scn.credit_amount_paise) AS credit_amount_paise
                     FROM supplier_credit_notes scn
                     INNER JOIN supplier_purchases sp ON sp.id = scn.purchase_id AND sp.tenant_id = scn.tenant_id
                     WHERE scn.tenant_id = ?1 AND sp.supplier_id = ?2
                     GROUP BY scn.purchase_id`,
                  )
                  .bind(active.tenantId, supplierId)
                  .all<{ purchase_id: string; credit_amount_paise: number }>(),
              ]);
              const allocMap = new Map(
                (allocRes.results ?? []).map((r) => [
                  r.purchase_id,
                  Number(r.allocated_paise ?? 0),
                ]),
              );
              const creditMap = new Map(
                (creditRes.results ?? []).map((r) => [
                  r.purchase_id,
                  Number(r.credit_amount_paise ?? 0),
                ]),
              );
              const fifo = allocateOldestOutstandingFirst(
                (purchasesRes.results ?? []).map((p) => {
                  const remainingPayablePaise = Math.max(
                    0,
                    p.total_amount_paise -
                      p.paid_at_purchase_paise -
                      (allocMap.get(p.id) ?? 0) -
                      (creditMap.get(p.id) ?? 0),
                  );
                  return {
                    purchaseId: p.id,
                    purchaseDate: p.purchase_date,
                    remainingPayablePaise,
                  };
                }),
                amountPaise,
              );
              if (fifo.unallocatedExcessPaise > 0) {
                throw new ApiHttpError(
                  422,
                  'EXCESS_PAYMENT_REQUIRES_ADVANCE',
                  'Payment exceeds open supplier balance; record excess as a supplier advance.',
                );
              }
              stmts.push(
                db
                  .prepare(
                    `INSERT INTO supplier_payments (
                      id, tenant_id, supplier_id, project_id, payment_date, payment_method,
                      amount_paise, payment_kind, status, notes, recorded_by, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'purchase_settlement', 'confirmed', 'Synced offline payment', ?, ?)`,
                  )
                  .bind(
                    serverId,
                    active.tenantId,
                    supplierId,
                    item.projectId,
                    item.businessDate,
                    paymentMethod,
                    amountPaise,
                    user.id,
                    nowIso,
                  ),
              );
              for (const alloc of fifo.allocations) {
                stmts.push(
                  db
                    .prepare(
                      `INSERT INTO supplier_payment_allocations (
                        id, tenant_id, payment_id, purchase_id, allocated_paise, allocation_type, created_at
                      ) VALUES (?, ?, ?, ?, ?, 'cash_payment', ?)`,
                    )
                    .bind(
                      `spa_${crypto.randomUUID()}`,
                      active.tenantId,
                      serverId,
                      alloc.purchaseId,
                      alloc.allocatedPaise,
                      nowIso,
                    ),
                );
              }
            } else {
              stmts.push(
                db
                  .prepare(
                    `INSERT INTO supplier_payments (
                      id, tenant_id, supplier_id, project_id, payment_date, payment_method,
                      amount_paise, payment_kind, status, notes, recorded_by, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'advance', 'confirmed', 'Synced offline supplier advance', ?, ?)`,
                  )
                  .bind(
                    serverId,
                    active.tenantId,
                    supplierId,
                    item.projectId,
                    item.businessDate,
                    paymentMethod,
                    amountPaise,
                    user.id,
                    nowIso,
                  ),
              );
            }
          }

          const itemResponseBody = { ok: true, data: { serverId, operation: item.operation } };
          stmts.unshift(
            buildIdempotencyInsert({
              db,
              tenantId: active.tenantId,
              userId: user.id,
              key: item.clientMutationId,
              endpoint,
              requestSha256: requestSha,
              responseStatus: 201,
              responseBody: itemResponseBody,
              nowIso,
            }),
          );
          stmts.push(
            buildAuditInsert(db, {
              tenantId: active.tenantId,
              actorUserId: user.id,
              actorRole: active.roleCode,
              action: `OFFLINE_SYNC_${item.operation.toUpperCase()}`,
              entityType: item.operation,
              entityId: serverId,
              correlationId: c.get('requestId'),
              details: {
                clientMutationId: item.clientMutationId,
                projectId: item.projectId,
                ...(numField(item.payload, 'amountPaise') !== undefined
                  ? { amountPaise: numField(item.payload, 'amountPaise') }
                  : {}),
              },
              createdAt: nowIso,
            }),
          );

          await executeAtomicBatch(db, stmts);
          succeededIds.add(item.clientMutationId);
          results.push({
            clientMutationId: item.clientMutationId,
            operation: item.operation,
            status: 'synced',
            serverId,
            deduplicated: false,
            errorCode: null,
            message: 'Synced and confirmed by server.',
          });
        } catch (err) {
          failedIds.add(item.clientMutationId);
          const apiErr = err instanceof ApiHttpError ? err : null;
          if (!apiErr) {
            console.error(
              '[sync_batch_err]',
              item.operation,
              err instanceof Error ? err.message : String(err),
            );
          }
          const isConflict =
            apiErr?.status === 409 ||
            apiErr?.code === 'IDEMPOTENCY_KEY_REUSE_MISMATCH' ||
            apiErr?.code === 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD' ||
            apiErr?.code === 'IDEMPOTENCY_PAYLOAD_CONFLICT';
          results.push({
            clientMutationId: item.clientMutationId,
            operation: item.operation,
            status: isConflict ? 'conflict' : 'permanent_rejected',
            serverId: null,
            deduplicated: false,
            errorCode: apiErr?.code ?? 'SYNC_ITEM_FAILED',
            message: apiErr?.message ?? 'Unable to sync offline mutation.',
          });
        }
      }

      const succeededCount = results.filter((r) => r.status === 'synced').length;
      const conflictCount = results.filter((r) => r.status === 'conflict').length;
      const failedCount = results.length - succeededCount - conflictCount;

      await db
        .prepare(
          `INSERT INTO offline_sync_batches (
            id, tenant_id, user_id, batch_size, succeeded_count, conflict_count, failed_count, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          `osb_${crypto.randomUUID()}`,
          active.tenantId,
          user.id,
          results.length,
          succeededCount,
          conflictCount,
          failedCount,
          nowIso,
        )
        .run();

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          batch_size: results.length,
          succeeded_count: succeededCount,
          conflict_count: conflictCount,
          failed_count: failedCount,
          results,
        },
      });
    },
  );

  return router;
}
