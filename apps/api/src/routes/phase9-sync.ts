import { Hono } from 'hono';
import { resolveShiftUnitsMilli } from '@nirmaan/domain';
import { offlineSyncBatchRequestSchema, type TenantRole } from '@nirmaan/schemas';
import { sha256Hex } from '../lib/crypto.js';
import { ApiHttpError, buildAuditInsert, executeAtomicBatch, requireDb } from '../lib/d1.js';
import { assertTenantWriteEntitled } from '../lib/entitlement-service.js';
import {
  buildIdempotencyInsert,
  resolveIdempotency,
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

function strField(payload: Record<string, unknown>, key: string, fallback = ''): string {
  const v = payload[key];
  return typeof v === 'string' ? v : fallback;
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
        if (item.dependsOnMutationId && failedIds.has(item.dependsOnMutationId)) {
          failedIds.add(item.clientMutationId);
          results.push({
            clientMutationId: item.clientMutationId,
            operation: item.operation,
            status: 'blocked_by_dependency',
            serverId: null,
            deduplicated: false,
            errorCode: 'DEPENDENCY_FAILED',
            message: 'Blocked because an earlier dependent offline mutation failed.',
          });
          continue;
        }

        const endpoint = `POST:/api/v1/sync/batch:${item.operation}`;
        try {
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
            const cachedData = idem.cached.body as { data?: { serverId?: string } };
            succeededIds.add(item.clientMutationId);
            results.push({
              clientMutationId: item.clientMutationId,
              operation: item.operation,
              status: 'synced',
              serverId: cachedData.data?.serverId ?? null,
              deduplicated: true,
              errorCode: null,
              message: 'Already synced on server.',
            });
            continue;
          }

          await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, item.projectId);
          const requestSha = await sha256Hex(JSON.stringify(item));
          let serverId = '';
          const stmts: D1PreparedStatement[] = [];

          if (item.operation === 'expense_create') {
            const amountPaise = Number(item.payload['amountPaise']);
            const category = strField(item.payload, 'category', 'other');
            const description = strField(item.payload, 'description', 'Offline site expense').slice(
              0,
              240,
            );
            const paymentMethod = strField(item.payload, 'paymentMethod', 'cash');
            if (!Number.isInteger(amountPaise) || amountPaise <= 0) {
              throw new ApiHttpError(
                422,
                'INVALID_AMOUNT',
                'Expense amountPaise must be a positive integer.',
              );
            }
            serverId = `exp_${crypto.randomUUID()}`;
            stmts.push(
              db
                .prepare(
                  `INSERT INTO expenses (
                    id, tenant_id, project_id, expense_scope, category, description,
                    payment_method, amount_paise, tax_paise, total_paise, expense_date,
                    payment_state, approval_status, created_by, created_at
                  ) VALUES (?, ?, ?, 'project', ?, ?, ?, ?, 0, ?, ?, 'paid', 'confirmed', ?, ?)`,
                )
                .bind(
                  serverId,
                  active.tenantId,
                  item.projectId,
                  category,
                  description,
                  paymentMethod,
                  amountPaise,
                  amountPaise,
                  item.businessDate,
                  user.id,
                  nowIso,
                ),
            );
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
            const worker = await db
              .prepare(
                `SELECT id, linked_user_id FROM workers WHERE id = ? AND tenant_id = ? AND status = 'active'`,
              )
              .bind(workerId, active.tenantId)
              .first<{ id: string; linked_user_id: string | null }>();
            if (!worker) {
              throw new ApiHttpError(404, 'WORKER_NOT_FOUND', 'Active worker not found.');
            }
            serverId = `wl_${crypto.randomUUID()}`;
            stmts.push(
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
                `SELECT id, linked_user_id, daily_rate_paise FROM workers WHERE id = ? AND tenant_id = ? AND status = 'active'`,
              )
              .bind(workerId, active.tenantId)
              .first<{ id: string; linked_user_id: string | null; daily_rate_paise: number }>();
            if (!worker) {
              throw new ApiHttpError(404, 'WORKER_NOT_FOUND', 'Active worker not found.');
            }
            const shiftUnitsMilli = resolveShiftUnitsMilli(status);
            const wageAccruedPaise = Math.round((worker.daily_rate_paise * shiftUnitsMilli) / 1000);
            serverId = `att_${crypto.randomUUID()}`;
            stmts.push(
              db
                .prepare(
                  `INSERT INTO attendance_logs (
                    id, tenant_id, project_id, worker_id, work_date, status,
                    shift_units_milli, daily_rate_snapshot_paise, wage_accrued_paise,
                    recorded_by, created_at
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                )
                .bind(
                  serverId,
                  active.tenantId,
                  item.projectId,
                  worker.id,
                  item.businessDate,
                  status,
                  shiftUnitsMilli,
                  worker.daily_rate_paise,
                  wageAccruedPaise,
                  user.id,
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
            if (!Number.isInteger(amountPaise) || amountPaise <= 0) {
              throw new ApiHttpError(
                422,
                'INVALID_AMOUNT',
                'Receipt amountPaise must be a positive integer.',
              );
            }
            const receiptStatus =
              active.roleCode === 'supervisor_engineer' ? 'pending' : 'confirmed';
            serverId = `pay_${crypto.randomUUID()}`;
            stmts.push(
              db
                .prepare(
                  `INSERT INTO payment_transactions (
                    id, tenant_id, project_id, direction, payment_kind, method, status,
                    amount_paise, received_at, recorded_by, confirmed_at, created_at
                  ) VALUES (?, ?, ?, 'customer_payment', 'progress', ?, ?, ?, ?, ?, ?, ?)`,
                )
                .bind(
                  serverId,
                  active.tenantId,
                  item.projectId,
                  method,
                  receiptStatus,
                  amountPaise,
                  item.businessDate,
                  user.id,
                  receiptStatus === 'confirmed' ? nowIso : null,
                  nowIso,
                ),
            );
          } else if (item.operation === 'site_progress_create') {
            const summary = strField(item.payload, 'summary', 'Offline site update').slice(0, 500);
            serverId = `upd_${crypto.randomUUID()}`;
            stmts.push(
              db
                .prepare(
                  `INSERT INTO project_updates (
                    id, tenant_id, project_id, update_date, summary, progress_claim_kind,
                    created_by, created_at
                  ) VALUES (?, ?, ?, ?, ?, 'contractor_reported', ?, ?)`,
                )
                .bind(
                  serverId,
                  active.tenantId,
                  item.projectId,
                  item.businessDate,
                  summary,
                  user.id,
                  nowIso,
                ),
            );
          } else if (item.operation === 'supplier_purchase_create') {
            const supplierId = strField(item.payload, 'supplierId');
            const totalPaise = Number(item.payload['totalAmountPaise']);
            const paidPaise = Number(item.payload['paidAtPurchasePaise'] ?? 0);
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
              paidPaise > totalPaise
            ) {
              throw new ApiHttpError(
                422,
                'INVALID_SUPPLIER_PURCHASE',
                'Invalid supplier purchase payload.',
              );
            }
            const sup = await db
              .prepare(
                `SELECT id FROM suppliers WHERE id = ? AND tenant_id = ? AND status = 'active'`,
              )
              .bind(supplierId, active.tenantId)
              .first<{ id: string }>();
            if (!sup) {
              throw new ApiHttpError(404, 'SUPPLIER_NOT_FOUND', 'Active supplier not found.');
            }
            serverId = `spu_${crypto.randomUUID()}`;
            const status =
              paidPaise === totalPaise ? 'settled' : paidPaise > 0 ? 'partially_paid' : 'open';
            stmts.push(
              db
                .prepare(
                  `INSERT INTO supplier_purchases (
                    id, tenant_id, project_id, supplier_id, purchase_date,
                    total_amount_paise, paid_at_purchase_paise, status, description, created_by, created_at, updated_at
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                )
                .bind(
                  serverId,
                  active.tenantId,
                  item.projectId,
                  supplierId,
                  item.businessDate,
                  totalPaise,
                  paidPaise,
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
            if (!supplierId || !Number.isInteger(amountPaise) || amountPaise <= 0) {
              throw new ApiHttpError(
                422,
                'INVALID_SUPPLIER_PAYMENT',
                'Invalid supplier payment payload.',
              );
            }
            const sup = await db
              .prepare(
                `SELECT id FROM suppliers WHERE id = ? AND tenant_id = ? AND status = 'active'`,
              )
              .bind(supplierId, active.tenantId)
              .first<{ id: string }>();
            if (!sup) {
              throw new ApiHttpError(404, 'SUPPLIER_NOT_FOUND', 'Active supplier not found.');
            }
            serverId = `spy_${crypto.randomUUID()}`;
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
              details: { clientMutationId: item.clientMutationId, projectId: item.projectId },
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
