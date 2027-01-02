import { Hono } from 'hono';
import {
  attendanceCorrectionDecisionSchema,
  attendanceCorrectionRequestCreateSchema,
  leaveDecisionSchema,
  leaveRequestCreateSchema,
  multiShiftAttendanceCreateSchema,
  shiftAckSchema,
  shiftAssignmentCreateSchema,
  shiftReplaceSchema,
  shiftTransferSchema,
  siteHolidayCreateSchema,
  weeklySettlementCreateSchema,
  workerAvailabilityCreateSchema,
  workerLinkAccountSchema,
  workerProfilePhase6PatchSchema,
} from '@gahariel/schemas';
import {
  assertSafePaise,
  calculateAttendanceCorrectionDelta,
  calculateWeeklySettlementSnapshot,
  computeShiftWindow,
  mulDivHalfUp,
  summarizeWorkerWages,
} from '@gahariel/domain';
import { ApiHttpError, buildAuditInsert, executeAtomicBatch, requireDb } from '../lib/d1.js';
import { buildNotificationInsert } from '../lib/notifications.js';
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

interface WorkerPhase6Row {
  id: string;
  tenant_id: string;
  display_name: string;
  phone: string | null;
  trade_type: string;
  assigned_project_id: string | null;
  daily_rate_paise: number;
  linked_user_id: string | null;
  engagement_type: string;
  is_head_worker: number;
  overtime_rate_bps: number;
  night_allowance_paise: number;
  hourly_rate_paise: number | null;
  status: string;
  version: number;
}

export function createPhase6WorkforceRoutes() {
  const routes = new Hono<AppEnv>();

  // --- 1. Worker Profile Phase 6 Extensions & Canonical Account Linking ---
  routes.patch(
    '/workers/:workerId/phase6',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const workerId = c.req.param('workerId');
      const body = await parseValidatedJson(c, workerProfilePhase6PatchSchema);

      const existing = await db
        .prepare(`SELECT * FROM workers WHERE id = ?1 AND tenant_id = ?2`)
        .bind(workerId, active.tenantId)
        .first<WorkerPhase6Row>();
      if (!existing) {
        throw new ApiHttpError(404, 'WORKER_NOT_FOUND', 'Worker profile not found.');
      }
      if (existing.version !== body.expectedVersion) {
        throw new ApiHttpError(409, 'VERSION_CONFLICT', 'Worker profile version mismatch.');
      }

      const nowIso = new Date().toISOString();
      const nextVer = existing.version + 1;
      await executeAtomicBatch(db, [
        db
          .prepare(
            `UPDATE workers
             SET engagement_type = ?1,
                 is_head_worker = ?2,
                 payment_arrangement_note = COALESCE(?3, payment_arrangement_note),
                 overtime_rate_bps = ?4,
                 night_allowance_paise = ?5,
                 hourly_rate_paise = ?6,
                 version = ?7,
                 updated_at = ?8
             WHERE id = ?9 AND tenant_id = ?10 AND version = ?11`,
          )
          .bind(
            body.engagementType ?? existing.engagement_type,
            body.isHeadWorker !== undefined ? (body.isHeadWorker ? 1 : 0) : existing.is_head_worker,
            body.paymentArrangementNote ?? null,
            body.overtimeRateBps ?? existing.overtime_rate_bps,
            body.nightAllowancePaise ?? existing.night_allowance_paise,
            body.hourlyRatePaise !== undefined ? body.hourlyRatePaise : existing.hourly_rate_paise,
            nextVer,
            nowIso,
            workerId,
            active.tenantId,
            existing.version,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'WORKER_ARRANGEMENT_UPDATED',
          entityType: 'worker',
          entityId: workerId,
          correlationId: c.get('requestId'),
          details: { engagementType: body.engagementType ?? existing.engagement_type },
          createdAt: nowIso,
        }),
      ]);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { workerId, version: nextVer },
      });
    },
  );

  routes.post(
    '/workers/:workerId/link-account',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const workerId = c.req.param('workerId');
      const body = await parseValidatedJson(c, workerLinkAccountSchema);

      const [existing, membership, existingLinked] = await Promise.all([
        db
          .prepare(`SELECT * FROM workers WHERE id = ?1 AND tenant_id = ?2`)
          .bind(workerId, active.tenantId)
          .first<WorkerPhase6Row>(),
        db
          .prepare(
            `SELECT id FROM tenant_memberships
             WHERE tenant_id = ?1 AND user_id = ?2 AND role_code = 'worker_subcontractor' AND status = 'active'`,
          )
          .bind(active.tenantId, body.linkedUserId)
          .first<{ id: string }>(),
        db
          .prepare(
            `SELECT id, linked_provenance
             FROM workers
             WHERE tenant_id = ?1 AND linked_user_id = ?2 AND status = 'active' AND id != ?3
             LIMIT 1`,
          )
          .bind(active.tenantId, body.linkedUserId, workerId)
          .first<{ id: string; linked_provenance: string | null }>(),
      ]);

      if (!existing) {
        throw new ApiHttpError(404, 'WORKER_NOT_FOUND', 'Worker profile not found.');
      }
      if (existing.version !== body.expectedVersion) {
        throw new ApiHttpError(409, 'VERSION_CONFLICT', 'Worker profile version mismatch.');
      }
      if (!membership) {
        throw new ApiHttpError(
          409,
          'WORKER_ACCOUNT_NOT_MEMBER',
          'Target account must first accept a worker invitation in this business before linking.',
        );
      }

      const nowIso = new Date().toISOString();
      const replaceAutoLinkedStatements: D1PreparedStatement[] = [];
      if (existingLinked) {
        if (existingLinked.linked_provenance === 'invite_redemption') {
          const [attCnt, shiftCnt, leaveCnt, wageCnt] = await Promise.all([
            db
              .prepare(`SELECT count(*) AS cnt FROM attendance_logs WHERE tenant_id = ?1 AND worker_id = ?2`)
              .bind(active.tenantId, existingLinked.id)
              .first<{ cnt: number }>(),
            db
              .prepare(`SELECT count(*) AS cnt FROM shift_assignments WHERE tenant_id = ?1 AND worker_id = ?2`)
              .bind(active.tenantId, existingLinked.id)
              .first<{ cnt: number }>(),
            db
              .prepare(`SELECT count(*) AS cnt FROM leave_requests WHERE tenant_id = ?1 AND worker_id = ?2`)
              .bind(active.tenantId, existingLinked.id)
              .first<{ cnt: number }>(),
            db
              .prepare(`SELECT count(*) AS cnt FROM wage_ledgers WHERE tenant_id = ?1 AND worker_id = ?2`)
              .bind(active.tenantId, existingLinked.id)
              .first<{ cnt: number }>(),
          ]);
          const hasActivity =
            (attCnt?.cnt ?? 0) > 0 ||
            (shiftCnt?.cnt ?? 0) > 0 ||
            (leaveCnt?.cnt ?? 0) > 0 ||
            (wageCnt?.cnt ?? 0) > 0;
          if (!hasActivity) {
            replaceAutoLinkedStatements.push(
              db
                .prepare(
                  `UPDATE workers
                   SET linked_user_id = NULL, status = 'archived', unlinked_at = ?1, updated_at = ?1
                   WHERE id = ?2 AND tenant_id = ?3`,
                )
                .bind(nowIso, existingLinked.id, active.tenantId),
            );
          } else {
            throw new ApiHttpError(
              409,
              'WORKER_USER_ALREADY_LINKED',
              'This worker account is already linked to an active worker profile with recorded history.',
            );
          }
        } else {
          throw new ApiHttpError(
            409,
            'WORKER_USER_ALREADY_LINKED',
            'This worker account is already linked to another active worker profile.',
          );
        }
      }

      const nextVer = existing.version + 1;
      await executeAtomicBatch(db, [
        ...replaceAutoLinkedStatements,
        db
          .prepare(
            `UPDATE workers
             SET linked_user_id = ?1, linked_provenance = ?2, unlinked_at = NULL,
                 version = ?3, updated_at = ?4
             WHERE id = ?5 AND tenant_id = ?6 AND version = ?7`,
          )
          .bind(
            body.linkedUserId,
            body.provenanceNote ?? `Linked by ${active.roleCode} via verified membership.`,
            nextVer,
            nowIso,
            workerId,
            active.tenantId,
            existing.version,
          ),
        db
          .prepare(
            `UPDATE shift_assignments SET linked_user_id = ?1 WHERE tenant_id = ?2 AND worker_id = ?3 AND status IN ('scheduled','active')`,
          )
          .bind(body.linkedUserId, active.tenantId, workerId),
        db
          .prepare(
            `UPDATE schedule_conflict_locks SET linked_user_id = ?1 WHERE tenant_id = ?2 AND worker_id = ?3`,
          )
          .bind(body.linkedUserId, active.tenantId, workerId),
        db
          .prepare(
            `UPDATE leave_requests SET linked_user_id = ?1 WHERE tenant_id = ?2 AND worker_id = ?3 AND status IN ('pending','approved')`,
          )
          .bind(body.linkedUserId, active.tenantId, workerId),
        db
          .prepare(
            `UPDATE worker_availability SET linked_user_id = ?1 WHERE tenant_id = ?2 AND worker_id = ?3`,
          )
          .bind(body.linkedUserId, active.tenantId, workerId),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'WORKER_ACCOUNT_LINKED',
          entityType: 'worker',
          entityId: workerId,
          correlationId: c.get('requestId'),
          details: { linkedUserId: body.linkedUserId },
          createdAt: nowIso,
        }),
      ]);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { workerId, linkedUserId: body.linkedUserId, version: nextVer },
      });
    },
  );

  routes.post(
    '/workers/:workerId/unlink-account',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const workerId = c.req.param('workerId');

      const existing = await db
        .prepare(`SELECT id, version FROM workers WHERE id = ?1 AND tenant_id = ?2`)
        .bind(workerId, active.tenantId)
        .first<{ id: string; version: number }>();
      if (!existing) {
        throw new ApiHttpError(404, 'WORKER_NOT_FOUND', 'Worker profile not found.');
      }
      const nowIso = new Date().toISOString();
      const nextVer = existing.version + 1;
      await executeAtomicBatch(db, [
        db
          .prepare(
            `UPDATE workers SET linked_user_id = NULL, unlinked_at = ?1, version = ?2, updated_at = ?1
             WHERE id = ?3 AND tenant_id = ?4`,
          )
          .bind(nowIso, nextVer, workerId, active.tenantId),
        db
          .prepare(
            `UPDATE shift_assignments SET linked_user_id = NULL WHERE tenant_id = ?1 AND worker_id = ?2 AND status IN ('scheduled','active')`,
          )
          .bind(active.tenantId, workerId),
        db
          .prepare(
            `UPDATE schedule_conflict_locks SET linked_user_id = NULL WHERE tenant_id = ?1 AND worker_id = ?2`,
          )
          .bind(active.tenantId, workerId),
        db
          .prepare(
            `UPDATE leave_requests SET linked_user_id = NULL WHERE tenant_id = ?1 AND worker_id = ?2`,
          )
          .bind(active.tenantId, workerId),
        db
          .prepare(
            `UPDATE worker_availability SET linked_user_id = NULL WHERE tenant_id = ?1 AND worker_id = ?2`,
          )
          .bind(active.tenantId, workerId),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'WORKER_ACCOUNT_UNLINKED',
          entityType: 'worker',
          entityId: workerId,
          correlationId: c.get('requestId'),
          details: {},
          createdAt: nowIso,
        }),
      ]);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { workerId, linkedUserId: null, version: nextVer },
      });
    },
  );

  // --- 2. Worker Availability & Shift Scheduling ---
  routes.get(
    '/availability',
    requireAuth,
    requireTenantRole([
      'contractor_owner',
      'contractor_manager',
      'supervisor_engineer',
      'worker_subcontractor',
    ]),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const workerId = c.req.query('workerId');

      const conditions = ['wa.tenant_id = ?1'];
      const binds: unknown[] = [active.tenantId];
      if (active.roleCode === 'worker_subcontractor') {
        binds.push(user.id);
        conditions.push(`w.linked_user_id = ?${binds.length}`);
      } else if (workerId) {
        binds.push(workerId);
        conditions.push(`wa.worker_id = ?${binds.length}`);
      }

      const rows = await db
        .prepare(
          `SELECT wa.*, w.display_name AS worker_name
           FROM worker_availability wa
           JOIN workers w ON w.id = wa.worker_id AND w.tenant_id = wa.tenant_id
           WHERE ${conditions.join(' AND ')}
           ORDER BY wa.updated_at DESC LIMIT 100`,
        )
        .bind(...binds)
        .all();

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { availability: rows.results ?? [] },
      });
    },
  );

  routes.post(
    '/availability',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole([
      'contractor_owner',
      'contractor_manager',
      'supervisor_engineer',
      'worker_subcontractor',
    ]),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const body = await parseValidatedJson(c, workerAvailabilityCreateSchema);

      const worker = await db
        .prepare(`SELECT id, linked_user_id FROM workers WHERE id = ?1 AND tenant_id = ?2`)
        .bind(body.workerId, active.tenantId)
        .first<{ id: string; linked_user_id: string | null }>();
      if (!worker) {
        throw new ApiHttpError(404, 'WORKER_NOT_FOUND', 'Worker profile not found.');
      }
      if (active.roleCode === 'worker_subcontractor' && worker.linked_user_id !== user.id) {
        throw new ApiHttpError(403, 'FORBIDDEN', 'Workers may manage only their own availability.');
      }

      const id = `wav_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      await executeAtomicBatch(db, [
        db
          .prepare(
            `INSERT INTO worker_availability
             (id, tenant_id, worker_id, linked_user_id, entry_kind, weekday, start_time_local,
              end_time_local, start_at_utc, end_at_utc, status, reason, created_by, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?14)`,
          )
          .bind(
            id,
            active.tenantId,
            worker.id,
            worker.linked_user_id,
            body.entryKind,
            body.weekday ?? null,
            body.startTimeLocal ?? null,
            body.endTimeLocal ?? null,
            body.startAtUtc ?? null,
            body.endAtUtc ?? null,
            body.status,
            body.reason ?? null,
            user.id,
            nowIso,
          ),
      ]);

      return c.json({ ok: true, request_id: c.get('requestId'), data: { id } }, 201);
    },
  );

  routes.get(
    '/shifts',
    requireAuth,
    requireTenantRole([
      'contractor_owner',
      'contractor_manager',
      'supervisor_engineer',
      'worker_subcontractor',
      'accountant',
    ]),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.query('projectId');
      const workerId = c.req.query('workerId');
      const date = c.req.query('date');
      const { limit, offset } = parsePagination(c);

      if (projectId) {
        await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);
      }

      const conditions = ['sa.tenant_id = ?1'];
      const binds: unknown[] = [active.tenantId];
      if (active.roleCode === 'worker_subcontractor') {
        binds.push(user.id);
        conditions.push(
          `sa.linked_user_id = ?${binds.length} AND EXISTS (SELECT 1 FROM project_memberships pm WHERE pm.tenant_id = sa.tenant_id AND pm.project_id = sa.project_id AND pm.user_id = ?${binds.length} AND pm.status = 'active')`,
        );
      } else if (!isTenantWideRole(active.roleCode)) {
        binds.push(user.id);
        conditions.push(
          `EXISTS (SELECT 1 FROM project_memberships pm WHERE pm.tenant_id = sa.tenant_id AND pm.project_id = sa.project_id AND pm.user_id = ?${binds.length} AND pm.status = 'active')`,
        );
      }
      if (projectId) {
        binds.push(projectId);
        conditions.push(`sa.project_id = ?${binds.length}`);
      }
      if (workerId) {
        binds.push(workerId);
        conditions.push(`sa.worker_id = ?${binds.length}`);
      }
      if (date) {
        binds.push(date);
        conditions.push(`sa.scheduled_date = ?${binds.length}`);
      }

      const rows = await db
        .prepare(
          `SELECT sa.*, w.display_name AS worker_name, w.trade_type, p.name AS project_name, p.code AS project_code
           FROM shift_assignments sa
           JOIN workers w ON w.id = sa.worker_id AND w.tenant_id = sa.tenant_id
           JOIN projects p ON p.id = sa.project_id AND p.tenant_id = sa.tenant_id
           WHERE ${conditions.join(' AND ')}
           ORDER BY sa.start_at_utc DESC LIMIT ?${binds.length + 1} OFFSET ?${binds.length + 2}`,
        )
        .bind(...binds, limit, offset)
        .all();

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { shifts: rows.results ?? [], pagination: { limit, offset } },
      });
    },
  );

  routes.post(
    '/shifts',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager', 'supervisor_engineer']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const body = await parseValidatedJson(c, shiftAssignmentCreateSchema);

      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, body.projectId);

      const endpoint = '/api/v1/shifts';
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

      const worker = await db
        .prepare(
          `SELECT id, display_name, linked_user_id, status FROM workers WHERE id = ?1 AND tenant_id = ?2`,
        )
        .bind(body.workerId, active.tenantId)
        .first<{
          id: string;
          display_name: string;
          linked_user_id: string | null;
          status: string;
        }>();
      if (!worker || worker.status !== 'active') {
        throw new ApiHttpError(404, 'WORKER_NOT_FOUND', 'Active worker profile not found.');
      }

      const baseWindow = computeShiftWindow({
        startAtUtc: body.startAtUtc,
        endAtUtc: body.endAtUtc,
        restBufferMinutes: body.restBufferMinutes,
        travelBufferMinutes: body.travelBufferMinutes,
      });

      const createdIds: string[] = [];
      const batch: D1PreparedStatement[] = [];
      const nowIso = new Date().toISOString();

      for (let dayOffset = 0; dayOffset < body.repeatDaysCount; dayOffset += 1) {
        const startMs = Date.parse(body.startAtUtc) + dayOffset * 86_400_000;
        const endMs = Date.parse(body.endAtUtc) + dayOffset * 86_400_000;
        const dayWin = computeShiftWindow({
          startAtUtc: new Date(startMs).toISOString(),
          endAtUtc: new Date(endMs).toISOString(),
          restBufferMinutes: body.restBufferMinutes,
          travelBufferMinutes: body.travelBufferMinutes,
        });
        const schedDateMs =
          Date.parse(`${body.scheduledDate}T00:00:00.000Z`) + dayOffset * 86_400_000;
        const schedDate = new Date(schedDateMs).toISOString().slice(0, 10);

        // Check declared unavailability blocks (tenant-isolated + linked canonical worker without disclosing foreign business)
        const unavail = await db
          .prepare(
            `SELECT id FROM worker_availability
             WHERE ((tenant_id = ?1 AND worker_id = ?2) OR (?3 IS NOT NULL AND linked_user_id = ?3))
               AND entry_kind = 'date_unavailability' AND status = 'unavailable'
               AND start_at_utc < ?4 AND ?5 < end_at_utc
             LIMIT 1`,
          )
          .bind(
            active.tenantId,
            worker.id,
            worker.linked_user_id,
            dayWin.bufferedEndUtc,
            dayWin.bufferedStartUtc,
          )
          .first<{ id: string }>();
        if (unavail) {
          throw new ApiHttpError(
            409,
            'WORKER_UNAVAILABLE',
            'Worker unavailable for the proposed time window.',
          );
        }

        const shiftId = `shf_${crypto.randomUUID()}`;
        const lockId = `scl_${crypto.randomUUID()}`;
        createdIds.push(shiftId);

        batch.push(
          db
            .prepare(
              `INSERT INTO shift_assignments
               (id, tenant_id, project_id, worker_id, linked_user_id, shift_type, shift_slot,
                scheduled_date, start_at_utc, end_at_utc, duration_minutes, is_cross_midnight,
                rest_buffer_minutes, travel_buffer_minutes, work_description, worker_ack_status,
                status, version, created_by, created_at, updated_at)
               VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, 'scheduled', 1, ?16, ?17, ?17)`,
            )
            .bind(
              shiftId,
              active.tenantId,
              body.projectId,
              worker.id,
              worker.linked_user_id,
              body.shiftType,
              schedDate,
              new Date(startMs).toISOString(),
              new Date(endMs).toISOString(),
              dayWin.durationMinutes,
              dayWin.isCrossMidnight ? 1 : 0,
              body.restBufferMinutes,
              body.travelBufferMinutes,
              body.workDescription ?? null,
              worker.linked_user_id ? 'awaiting' : 'not_applicable',
              user.id,
              nowIso,
            ),
          db
            .prepare(
              `INSERT INTO schedule_conflict_locks
               (id, tenant_id, worker_id, linked_user_id, assignment_id, start_at_utc, end_at_utc,
                buffered_start_utc, buffered_end_utc, created_at)
               VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
            )
            .bind(
              lockId,
              active.tenantId,
              worker.id,
              worker.linked_user_id,
              shiftId,
              new Date(startMs).toISOString(),
              new Date(endMs).toISOString(),
              dayWin.bufferedStartUtc,
              dayWin.bufferedEndUtc,
              nowIso,
            ),
        );

        if (worker.linked_user_id) {
          batch.push(
            buildNotificationInsert({
              db,
              tenantId: active.tenantId,
              userId: worker.linked_user_id,
              projectId: body.projectId,
              eventKey: 'shift.assigned',
              title: `New Shift Assigned (${schedDate})`,
              titleKn: `ಹೊಸ ಶಿಫ್ಟ್ ನಿಯೋಜಿಸಲಾಗಿದೆ (${schedDate})`,
              body: body.workDescription ?? `${body.shiftType} shift scheduled`,
              bodyKn: body.workDescription ?? `${body.shiftType} ಶಿಫ್ಟ್ ನಿಯೋಜಿಸಲಾಗಿದೆ`,
              entityType: 'shift_assignment',
              entityId: shiftId,
              dedupKey: `shf_asg_${shiftId}`,
              createdAt: nowIso,
            }),
          );
        }
      }

      batch.push(
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'SHIFT_ASSIGNED',
          entityType: 'shift_assignment',
          entityId: createdIds[0]!,
          correlationId: c.get('requestId'),
          details: {
            projectId: body.projectId,
            workerId: worker.id,
            count: createdIds.length,
            durationMinutes: baseWindow.durationMinutes,
            isCrossMidnight: baseWindow.isCrossMidnight,
          },
          createdAt: nowIso,
        }),
      );

      const responsePayload = {
        ok: true as const,
        request_id: c.get('requestId'),
        data: {
          shiftIds: createdIds,
          durationMinutes: baseWindow.durationMinutes,
          isCrossMidnight: baseWindow.isCrossMidnight,
          crossBusinessConflictProtected: Boolean(worker.linked_user_id),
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

  routes.post(
    '/shifts/:shiftId/transfer',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const shiftId = c.req.param('shiftId');
      const body = await parseValidatedJson(c, shiftTransferSchema);

      await verifyProjectAccess(
        db,
        active.tenantId,
        user.id,
        active.roleCode,
        body.targetProjectId,
      );

      const existing = await db
        .prepare(`SELECT * FROM shift_assignments WHERE id = ?1 AND tenant_id = ?2`)
        .bind(shiftId, active.tenantId)
        .first<{
          id: string;
          project_id: string;
          worker_id: string;
          linked_user_id: string | null;
          shift_type: string;
          scheduled_date: string;
          start_at_utc: string;
          end_at_utc: string;
          rest_buffer_minutes: number;
          travel_buffer_minutes: number;
          work_description: string | null;
          status: string;
          version: number;
        }>();
      if (!existing) {
        throw new ApiHttpError(404, 'SHIFT_NOT_FOUND', 'Shift assignment not found.');
      }
      if (existing.version !== body.expectedVersion) {
        throw new ApiHttpError(409, 'VERSION_CONFLICT', 'Shift version mismatch.');
      }
      if (existing.status !== 'scheduled' && existing.status !== 'active') {
        throw new ApiHttpError(
          409,
          'SHIFT_NOT_TRANSFERRABLE',
          'Only scheduled or active shifts can transfer.',
        );
      }

      const nextStart = body.startAtUtc ?? existing.start_at_utc;
      const nextEnd = body.endAtUtc ?? existing.end_at_utc;
      const nextRest = body.restBufferMinutes ?? existing.rest_buffer_minutes;
      const nextTravel = body.travelBufferMinutes ?? existing.travel_buffer_minutes;
      const win = computeShiftWindow({
        startAtUtc: nextStart,
        endAtUtc: nextEnd,
        restBufferMinutes: nextRest,
        travelBufferMinutes: nextTravel,
      });

      const newShiftId = `shf_${crypto.randomUUID()}`;
      const newLockId = `scl_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();

      await executeAtomicBatch(db, [
        db
          .prepare(
            `DELETE FROM schedule_conflict_locks WHERE assignment_id = ?1 AND tenant_id = ?2`,
          )
          .bind(shiftId, active.tenantId),
        db
          .prepare(
            `UPDATE shift_assignments
             SET status = 'transferred', transfer_reason = ?1, version = ?2, updated_at = ?3
             WHERE id = ?4 AND tenant_id = ?5 AND version = ?6`,
          )
          .bind(
            body.transferReason,
            existing.version + 1,
            nowIso,
            shiftId,
            active.tenantId,
            existing.version,
          ),
        db
          .prepare(
            `INSERT INTO shift_assignments
             (id, tenant_id, project_id, worker_id, linked_user_id, shift_type, shift_slot,
              scheduled_date, start_at_utc, end_at_utc, duration_minutes, is_cross_midnight,
              rest_buffer_minutes, travel_buffer_minutes, work_description, transferred_from_project_id,
              transfer_reason, worker_ack_status, status, version, created_by, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, 'scheduled', 1, ?18, ?19, ?19)`,
          )
          .bind(
            newShiftId,
            active.tenantId,
            body.targetProjectId,
            existing.worker_id,
            existing.linked_user_id,
            existing.shift_type,
            existing.scheduled_date,
            nextStart,
            nextEnd,
            win.durationMinutes,
            win.isCrossMidnight ? 1 : 0,
            nextRest,
            nextTravel,
            existing.work_description,
            existing.project_id,
            body.transferReason,
            existing.linked_user_id ? 'awaiting' : 'not_applicable',
            user.id,
            nowIso,
          ),
        db
          .prepare(
            `INSERT INTO schedule_conflict_locks
             (id, tenant_id, worker_id, linked_user_id, assignment_id, start_at_utc, end_at_utc,
              buffered_start_utc, buffered_end_utc, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
          )
          .bind(
            newLockId,
            active.tenantId,
            existing.worker_id,
            existing.linked_user_id,
            newShiftId,
            nextStart,
            nextEnd,
            win.bufferedStartUtc,
            win.bufferedEndUtc,
            nowIso,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'SHIFT_TRANSFERRED',
          entityType: 'shift_assignment',
          entityId: newShiftId,
          correlationId: c.get('requestId'),
          details: {
            fromShiftId: shiftId,
            fromProjectId: existing.project_id,
            toProjectId: body.targetProjectId,
          },
          createdAt: nowIso,
        }),
      ]);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { previousShiftId: shiftId, newShiftId, status: 'scheduled' },
      });
    },
  );

  routes.post(
    '/shifts/:shiftId/replace',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager', 'supervisor_engineer']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const shiftId = c.req.param('shiftId');
      const body = await parseValidatedJson(c, shiftReplaceSchema);

      const [existing, replacement] = await Promise.all([
        db
          .prepare(`SELECT * FROM shift_assignments WHERE id = ?1 AND tenant_id = ?2`)
          .bind(shiftId, active.tenantId)
          .first<{
            id: string;
            project_id: string;
            worker_id: string;
            shift_type: string;
            scheduled_date: string;
            start_at_utc: string;
            end_at_utc: string;
            duration_minutes: number;
            is_cross_midnight: number;
            rest_buffer_minutes: number;
            travel_buffer_minutes: number;
            work_description: string | null;
            version: number;
          }>(),
        db
          .prepare(
            `SELECT id, linked_user_id, status FROM workers WHERE id = ?1 AND tenant_id = ?2`,
          )
          .bind(body.replacementWorkerId, active.tenantId)
          .first<{ id: string; linked_user_id: string | null; status: string }>(),
      ]);
      if (!existing) {
        throw new ApiHttpError(404, 'SHIFT_NOT_FOUND', 'Original shift assignment not found.');
      }
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, existing.project_id);
      if (existing.version !== body.expectedVersion) {
        throw new ApiHttpError(409, 'VERSION_CONFLICT', 'Shift version mismatch.');
      }
      if (!replacement || replacement.status !== 'active') {
        throw new ApiHttpError(
          404,
          'REPLACEMENT_WORKER_NOT_FOUND',
          'Active replacement worker not found.',
        );
      }

      const win = computeShiftWindow({
        startAtUtc: existing.start_at_utc,
        endAtUtc: existing.end_at_utc,
        restBufferMinutes: existing.rest_buffer_minutes,
        travelBufferMinutes: existing.travel_buffer_minutes,
      });
      const newShiftId = `shf_${crypto.randomUUID()}`;
      const newLockId = `scl_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();

      await executeAtomicBatch(db, [
        db
          .prepare(
            `DELETE FROM schedule_conflict_locks WHERE assignment_id = ?1 AND tenant_id = ?2`,
          )
          .bind(shiftId, active.tenantId),
        db
          .prepare(
            `UPDATE shift_assignments SET status = 'cancelled', transfer_reason = ?1, version = ?2, updated_at = ?3
             WHERE id = ?4 AND tenant_id = ?5 AND version = ?6`,
          )
          .bind(
            body.reason,
            existing.version + 1,
            nowIso,
            shiftId,
            active.tenantId,
            existing.version,
          ),
        db
          .prepare(
            `INSERT INTO shift_assignments
             (id, tenant_id, project_id, worker_id, linked_user_id, shift_type, shift_slot,
              scheduled_date, start_at_utc, end_at_utc, duration_minutes, is_cross_midnight,
              rest_buffer_minutes, travel_buffer_minutes, work_description, replaces_assignment_id,
              worker_ack_status, status, version, created_by, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, 'scheduled', 1, ?17, ?18, ?18)`,
          )
          .bind(
            newShiftId,
            active.tenantId,
            existing.project_id,
            replacement.id,
            replacement.linked_user_id,
            existing.shift_type,
            existing.scheduled_date,
            existing.start_at_utc,
            existing.end_at_utc,
            existing.duration_minutes,
            existing.is_cross_midnight,
            existing.rest_buffer_minutes,
            existing.travel_buffer_minutes,
            existing.work_description,
            shiftId,
            replacement.linked_user_id ? 'awaiting' : 'not_applicable',
            user.id,
            nowIso,
          ),
        db
          .prepare(
            `INSERT INTO schedule_conflict_locks
             (id, tenant_id, worker_id, linked_user_id, assignment_id, start_at_utc, end_at_utc,
              buffered_start_utc, buffered_end_utc, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
          )
          .bind(
            newLockId,
            active.tenantId,
            replacement.id,
            replacement.linked_user_id,
            newShiftId,
            existing.start_at_utc,
            existing.end_at_utc,
            win.bufferedStartUtc,
            win.bufferedEndUtc,
            nowIso,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'SHIFT_WORKER_REPLACED',
          entityType: 'shift_assignment',
          entityId: newShiftId,
          correlationId: c.get('requestId'),
          details: { replacedShiftId: shiftId, replacementWorkerId: replacement.id },
          createdAt: nowIso,
        }),
      ]);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { cancelledShiftId: shiftId, replacementShiftId: newShiftId },
      });
    },
  );

  routes.post(
    '/shifts/:shiftId/acknowledge',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['worker_subcontractor']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const shiftId = c.req.param('shiftId');
      const body = await parseValidatedJson(c, shiftAckSchema);

      const existing = await db
        .prepare(
          `SELECT id, linked_user_id, version FROM shift_assignments WHERE id = ?1 AND tenant_id = ?2`,
        )
        .bind(shiftId, active.tenantId)
        .first<{ id: string; linked_user_id: string | null; version: number }>();
      if (!existing || existing.linked_user_id !== user.id) {
        throw new ApiHttpError(
          403,
          'FORBIDDEN',
          'Only the assigned worker can acknowledge this shift.',
        );
      }
      if (existing.version !== body.expectedVersion) {
        throw new ApiHttpError(409, 'VERSION_CONFLICT', 'Shift version mismatch.');
      }

      const nowIso = new Date().toISOString();
      await db
        .prepare(
          `UPDATE shift_assignments SET worker_ack_status = ?1, worker_ack_at = ?2, version = ?3, updated_at = ?2
           WHERE id = ?4 AND tenant_id = ?5`,
        )
        .bind(body.decision, nowIso, existing.version + 1, shiftId, active.tenantId)
        .run();

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { shiftId, status: body.decision },
      });
    },
  );

  // --- 3. Leave Management & Holidays ---
  routes.get(
    '/leaves',
    requireAuth,
    requireTenantRole([
      'contractor_owner',
      'contractor_manager',
      'supervisor_engineer',
      'worker_subcontractor',
      'accountant',
    ]),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;

      const where =
        active.roleCode === 'worker_subcontractor'
          ? `lr.tenant_id = ?1 AND lr.linked_user_id = ?2`
          : `lr.tenant_id = ?1`;
      const stmt =
        active.roleCode === 'worker_subcontractor'
          ? db
              .prepare(
                `SELECT lr.*, w.display_name AS worker_name
                 FROM leave_requests lr
                 JOIN workers w ON w.id = lr.worker_id AND w.tenant_id = lr.tenant_id
                 WHERE ${where} ORDER BY lr.created_at DESC LIMIT 80`,
              )
              .bind(active.tenantId, user.id)
          : db
              .prepare(
                `SELECT lr.*, w.display_name AS worker_name
                 FROM leave_requests lr
                 JOIN workers w ON w.id = lr.worker_id AND w.tenant_id = lr.tenant_id
                 WHERE ${where} ORDER BY lr.created_at DESC LIMIT 80`,
              )
              .bind(active.tenantId);
      const rows = await stmt.all();

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { leaves: rows.results ?? [] },
      });
    },
  );

  routes.post(
    '/leaves',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole([
      'contractor_owner',
      'contractor_manager',
      'supervisor_engineer',
      'worker_subcontractor',
    ]),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const body = await parseValidatedJson(c, leaveRequestCreateSchema);

      const worker = await db
        .prepare(`SELECT id, linked_user_id FROM workers WHERE id = ?1 AND tenant_id = ?2`)
        .bind(body.workerId, active.tenantId)
        .first<{ id: string; linked_user_id: string | null }>();
      if (!worker) {
        throw new ApiHttpError(404, 'WORKER_NOT_FOUND', 'Worker profile not found.');
      }
      if (active.roleCode === 'worker_subcontractor' && worker.linked_user_id !== user.id) {
        throw new ApiHttpError(403, 'FORBIDDEN', 'Workers may request leave only for themselves.');
      }
      if (body.projectId) {
        await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, body.projectId);
      }

      const leaveId = `lvr_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      const submittedMode =
        active.roleCode === 'worker_subcontractor'
          ? 'worker_self'
          : active.roleCode === 'supervisor_engineer'
            ? 'supervisor_on_behalf'
            : 'contractor_on_behalf';

      await executeAtomicBatch(db, [
        db
          .prepare(
            `INSERT INTO leave_requests
             (id, tenant_id, project_id, worker_id, linked_user_id, leave_kind, pay_mode,
              start_date, end_date, start_at_utc, end_at_utc, reason, submitted_by_mode,
              status, version, created_by, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 'pending', 1, ?14, ?15, ?15)`,
          )
          .bind(
            leaveId,
            active.tenantId,
            body.projectId ?? null,
            worker.id,
            worker.linked_user_id,
            body.leaveKind,
            body.payMode,
            body.startDate,
            body.endDate,
            body.startAtUtc,
            body.endAtUtc,
            body.reason ?? null,
            submittedMode,
            user.id,
            nowIso,
          ),
      ]);

      return c.json(
        {
          ok: true,
          request_id: c.get('requestId'),
          data: { id: leaveId, status: 'pending', submittedByMode: submittedMode },
        },
        201,
      );
    },
  );

  routes.post(
    '/leaves/:leaveId/decide',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const leaveId = c.req.param('leaveId');
      const body = await parseValidatedJson(c, leaveDecisionSchema);

      const leave = await db
        .prepare(`SELECT * FROM leave_requests WHERE id = ?1 AND tenant_id = ?2`)
        .bind(leaveId, active.tenantId)
        .first<{
          id: string;
          project_id: string | null;
          worker_id: string;
          leave_kind: string;
          pay_mode: string;
          start_date: string;
          start_at_utc: string;
          end_at_utc: string;
          status: string;
          wage_ledger_id: string | null;
          version: number;
        }>();
      if (!leave) {
        throw new ApiHttpError(404, 'LEAVE_NOT_FOUND', 'Leave request not found.');
      }
      if (leave.version !== body.expectedVersion) {
        throw new ApiHttpError(409, 'VERSION_CONFLICT', 'Leave request version mismatch.');
      }
      if (leave.status !== 'pending' && body.decision !== 'cancelled') {
        throw new ApiHttpError(409, 'LEAVE_ALREADY_DECIDED', 'Leave request was already decided.');
      }

      if (body.decision === 'approved') {
        const overlappingShift = await db
          .prepare(
            `SELECT id FROM shift_assignments
             WHERE tenant_id = ?1 AND worker_id = ?2 AND status IN ('scheduled','active')
               AND start_at_utc < ?3 AND ?4 < end_at_utc
             LIMIT 1`,
          )
          .bind(active.tenantId, leave.worker_id, leave.end_at_utc, leave.start_at_utc)
          .first<{ id: string }>();
        if (overlappingShift) {
          throw new ApiHttpError(
            409,
            'SHIFT_CONFLICT_REQUIRES_RESOLUTION',
            'Leave overlaps an active shift assignment; transfer or replace the shift before approving.',
          );
        }
      }

      const effectivePayMode = body.payMode ?? leave.pay_mode;
      const nowIso = new Date().toISOString();
      const batch: D1PreparedStatement[] = [];
      let ledgerId = leave.wage_ledger_id;

      if (body.decision === 'approved' && effectivePayMode === 'paid_configured' && !ledgerId) {
        const worker = await db
          .prepare(
            `SELECT daily_rate_paise, linked_user_id FROM workers WHERE id = ?1 AND tenant_id = ?2`,
          )
          .bind(leave.worker_id, active.tenantId)
          .first<{ daily_rate_paise: number; linked_user_id: string | null }>();
        const unitsMilli = leave.leave_kind === 'half_day' ? 500 : 1000;
        const paidLeavePaise = mulDivHalfUp(worker?.daily_rate_paise ?? 0, unitsMilli, 1000);
        if (paidLeavePaise > 0) {
          ledgerId = `wlg_${crypto.randomUUID()}`;
          batch.push(
            db
              .prepare(
                `INSERT INTO wage_ledgers
                 (id, tenant_id, project_id, worker_id, worker_user_id, entry_type, amount_paise,
                  leave_request_id, entry_date, notes, recorded_by, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, 'accrual', ?6, ?7, ?8, ?9, ?10, ?11)`,
              )
              .bind(
                ledgerId,
                active.tenantId,
                leave.project_id,
                leave.worker_id,
                worker?.linked_user_id ?? null,
                paidLeavePaise,
                leaveId,
                leave.start_date,
                `Configured paid ${leave.leave_kind} leave`,
                user.id,
                nowIso,
              ),
          );
        }
      }

      batch.push(
        db
          .prepare(
            `UPDATE leave_requests
             SET status = ?1, pay_mode = ?2, reviewed_by = ?3, reviewed_at = ?4,
                 wage_ledger_id = ?5, version = ?6, updated_at = ?4
             WHERE id = ?7 AND tenant_id = ?8 AND version = ?9`,
          )
          .bind(
            body.decision,
            effectivePayMode,
            user.id,
            nowIso,
            ledgerId,
            leave.version + 1,
            leaveId,
            active.tenantId,
            leave.version,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: `LEAVE_${body.decision.toUpperCase()}`,
          entityType: 'leave_request',
          entityId: leaveId,
          correlationId: c.get('requestId'),
          details: { payMode: effectivePayMode, ledgerId },
          createdAt: nowIso,
        }),
      );

      await executeAtomicBatch(db, batch);
      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { leaveId, status: body.decision, payMode: effectivePayMode, wageLedgerId: ledgerId },
      });
    },
  );

  routes.get(
    '/holidays',
    requireAuth,
    requireTenantRole([
      'contractor_owner',
      'contractor_manager',
      'supervisor_engineer',
      'worker_subcontractor',
      'accountant',
    ]),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const active = c.get('activeMembership')!;
      const rows = await db
        .prepare(
          `SELECT * FROM site_holidays WHERE tenant_id = ?1 ORDER BY created_at DESC LIMIT 80`,
        )
        .bind(active.tenantId)
        .all();
      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { holidays: rows.results ?? [] },
      });
    },
  );

  routes.post(
    '/holidays',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const body = await parseValidatedJson(c, siteHolidayCreateSchema);
      if (body.projectId) {
        await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, body.projectId);
      }
      const id = `hol_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      await executeAtomicBatch(db, [
        db
          .prepare(
            `INSERT INTO site_holidays
             (id, tenant_id, project_id, holiday_kind, weekday, holiday_date, title, title_kn,
              is_paid_configured, created_by, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)`,
          )
          .bind(
            id,
            active.tenantId,
            body.projectId ?? null,
            body.holidayKind,
            body.weekday ?? null,
            body.holidayDate ?? null,
            body.title,
            body.titleKn ?? null,
            body.isPaidConfigured ? 1 : 0,
            user.id,
            nowIso,
          ),
      ]);
      return c.json({ ok: true, request_id: c.get('requestId'), data: { id } }, 201);
    },
  );

  // --- 4. Multi-Shift Attendance, Correction Requests & Saturday Weekly Settlements ---
  routes.post(
    '/projects/:projectId/attendance/multi-shift',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager', 'supervisor_engineer']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);
      const body = await parseValidatedJson(c, multiShiftAttendanceCreateSchema);

      const endpoint = `/api/v1/projects/${projectId}/attendance/multi-shift`;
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

      const worker = await db
        .prepare(
          `SELECT id, daily_rate_paise, engagement_type, overtime_rate_bps, night_allowance_paise,
                  linked_user_id, status
           FROM workers WHERE id = ?1 AND tenant_id = ?2`,
        )
        .bind(body.workerId, active.tenantId)
        .first<{
          id: string;
          daily_rate_paise: number;
          engagement_type: string;
          overtime_rate_bps: number;
          night_allowance_paise: number;
          linked_user_id: string | null;
          status: string;
        }>();
      if (!worker || worker.status !== 'active') {
        throw new ApiHttpError(404, 'WORKER_NOT_FOUND', 'Active worker profile not found.');
      }

      // Enforce status <-> shiftUnitsMilli consistency
      if (body.attendanceStatus === 'absent' && body.shiftUnitsMilli !== 0) {
        throw new ApiHttpError(
          422,
          'INVALID_ATTENDANCE_UNITS',
          'Absent attendance must have 0 shift units and 0 wage accrual.',
        );
      }
      if (body.attendanceStatus === 'half_day' && body.shiftUnitsMilli !== 500) {
        throw new ApiHttpError(
          422,
          'INVALID_ATTENDANCE_UNITS',
          'Half-day attendance must have 500 milli-units (0.5 day).',
        );
      }
      if (body.attendanceStatus === 'present' && body.shiftUnitsMilli < 1000) {
        throw new ApiHttpError(
          422,
          'INVALID_ATTENDANCE_UNITS',
          'Present attendance requires at least 1000 milli-units (1.0 day).',
        );
      }

      // Block unintended daily-rate accrual for measured piecework / subcontractor unless authorized override
      if (
        (worker.engagement_type === 'measured_piecework' ||
          worker.engagement_type === 'subcontractor') &&
        body.shiftUnitsMilli > 0 &&
        !body.overrideArrangement
      ) {
        throw new ApiHttpError(
          422,
          'ARRANGEMENT_REQUIRES_OVERRIDE',
          'Measured piecework or subcontractor profiles do not accrue daily wages without an explicit authorized override.',
        );
      }
      if (body.overrideArrangement || body.overrideAllowance) {
        if (active.roleCode !== 'contractor_owner' && active.roleCode !== 'contractor_manager') {
          throw new ApiHttpError(
            403,
            'FORBIDDEN',
            'Only contractor owners or managers may authorize wage policy overrides.',
          );
        }
        if (!body.overrideReason) {
          throw new ApiHttpError(
            422,
            'OVERRIDE_REASON_REQUIRED',
            'An explicit reason is required when overriding configured wage or allowance policies.',
          );
        }
      }

      // Prevent duplicate pay if approved paid_configured leave already exists on workDate
      if (body.shiftUnitsMilli > 0) {
        const paidLeave = await db
          .prepare(
            `SELECT id FROM leave_requests
             WHERE tenant_id = ?1 AND worker_id = ?2 AND status = 'approved' AND pay_mode = 'paid_configured'
               AND start_date <= ?3 AND end_date >= ?3
             LIMIT 1`,
          )
          .bind(active.tenantId, worker.id, body.workDate)
          .first<{ id: string }>();
        if (paidLeave) {
          throw new ApiHttpError(
            409,
            'PAID_LEAVE_ALREADY_ACCRUED',
            'Worker already has an approved paid leave on this date.',
          );
        }

        // Prevent cross-endpoint duplication with legacy unscheduled attendance on the same site/date
        if (body.shiftSlot !== 'unscheduled') {
          const legacyDup = await db
            .prepare(
              `SELECT id FROM attendance_logs
               WHERE tenant_id = ?1 AND project_id = ?2 AND worker_id = ?3 AND work_date = ?4 AND shift_slot = 'unscheduled'
               LIMIT 1`,
            )
            .bind(active.tenantId, projectId, worker.id, body.workDate)
            .first<{ id: string }>();
          if (legacyDup) {
            throw new ApiHttpError(
              409,
              'ATTENDANCE_DUPLICATE',
              'Daily attendance is already recorded for this worker and site date.',
            );
          }
        }
      }

      if (body.shiftAssignmentId) {
        const shift = await db
          .prepare(
            `SELECT id, project_id, worker_id, status FROM shift_assignments WHERE id = ?1 AND tenant_id = ?2`,
          )
          .bind(body.shiftAssignmentId, active.tenantId)
          .first<{ id: string; project_id: string; worker_id: string; status: string }>();
        if (!shift || shift.project_id !== projectId || shift.worker_id !== worker.id) {
          throw new ApiHttpError(
            409,
            'SHIFT_MISMATCH',
            'Referenced shift assignment does not match this project and worker.',
          );
        }
        if (shift.status === 'cancelled' || shift.status === 'transferred') {
          throw new ApiHttpError(
            409,
            'SHIFT_CANCELLED_OR_TRANSFERRED',
            'Cannot log attendance against a cancelled or transferred shift.',
          );
        }
      }

      // Server-side validation of overtime and night allowances against configured worker policy
      const configuredMaxOvertime =
        body.shiftUnitsMilli > 1000
          ? mulDivHalfUp(
              mulDivHalfUp(worker.daily_rate_paise, body.shiftUnitsMilli - 1000, 1000),
              worker.overtime_rate_bps > 0 ? worker.overtime_rate_bps : 10_000,
              10_000,
            )
          : 0;
      const effectiveOvertime =
        body.attendanceStatus === 'absent'
          ? 0
          : body.overrideAllowance
            ? body.overtimePaise
            : Math.min(body.overtimePaise, configuredMaxOvertime);
      if (
        body.attendanceStatus !== 'absent' &&
        !body.overrideAllowance &&
        body.overtimePaise > configuredMaxOvertime
      ) {
        throw new ApiHttpError(
          422,
          'OVERTIME_EXCEEDS_CONFIGURED_POLICY',
          'Overtime exceeds configured shift policy; authorize an explicit override with reason.',
        );
      }
      const effectiveNightAllowance =
        body.attendanceStatus === 'absent'
          ? 0
          : body.overrideAllowance
            ? body.nightAllowancePaise
            : body.shiftSlot === 'night' || body.shiftSlot === 'overnight'
              ? Math.min(body.nightAllowancePaise, worker.night_allowance_paise)
              : 0;
      if (
        body.attendanceStatus !== 'absent' &&
        !body.overrideAllowance &&
        body.nightAllowancePaise >
          (body.shiftSlot === 'night' || body.shiftSlot === 'overnight'
            ? worker.night_allowance_paise
            : 0)
      ) {
        throw new ApiHttpError(
          422,
          'NIGHT_ALLOWANCE_EXCEEDS_POLICY',
          'Night allowance exceeds configured worker policy; authorize an explicit override with reason.',
        );
      }

      const baseAccrual =
        body.attendanceStatus === 'absent'
          ? 0
          : mulDivHalfUp(worker.daily_rate_paise, body.shiftUnitsMilli, 1000);
      const totalAccrual = assertSafePaise(
        baseAccrual + effectiveOvertime + effectiveNightAllowance,
        'multi_shift_wage_accrued_paise',
      );
      const attId = `att_${crypto.randomUUID()}`;
      const ledgerId = `wlg_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();

      const responsePayload = {
        ok: true as const,
        request_id: c.get('requestId'),
        data: {
          attendanceId: attId,
          wageAccruedPaise: totalAccrual,
          dailyRateSnapshotPaise: worker.daily_rate_paise,
        },
      };

      const batch: D1PreparedStatement[] = [
        db
          .prepare(
            `INSERT INTO attendance_logs
             (id, tenant_id, project_id, worker_id, worker_user_id, shift_assignment_id, shift_slot,
              work_date, attendance_status, shift_units_milli, daily_rate_snapshot_paise,
              overtime_paise, night_allowance_paise, wage_accrued_paise, notes, source, recorded_by, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18)`,
          )
          .bind(
            attId,
            active.tenantId,
            projectId,
            worker.id,
            worker.linked_user_id,
            body.shiftAssignmentId ?? null,
            body.shiftSlot,
            body.workDate,
            body.attendanceStatus,
            body.shiftUnitsMilli,
            worker.daily_rate_paise,
            body.overtimePaise,
            body.nightAllowancePaise,
            totalAccrual,
            body.notes ?? null,
            body.source,
            user.id,
            nowIso,
          ),
      ];

      if (totalAccrual > 0) {
        batch.push(
          db
            .prepare(
              `INSERT INTO wage_ledgers
               (id, tenant_id, project_id, worker_id, worker_user_id, entry_type, amount_paise,
                reference_attendance_id, entry_date, notes, recorded_by, created_at)
               VALUES (?1, ?2, ?3, ?4, ?5, 'accrual', ?6, ?7, ?8, ?9, ?10, ?11)`,
            )
            .bind(
              ledgerId,
              active.tenantId,
              projectId,
              worker.id,
              worker.linked_user_id,
              totalAccrual,
              attId,
              body.workDate,
              `Shift (${body.shiftSlot}) wage accrual`,
              user.id,
              nowIso,
            ),
        );
      }
      if (body.shiftAssignmentId) {
        batch.push(
          db
            .prepare(
              `UPDATE shift_assignments SET status = 'completed', updated_at = ?1
               WHERE id = ?2 AND tenant_id = ?3 AND status IN ('scheduled','active')`,
            )
            .bind(nowIso, body.shiftAssignmentId, active.tenantId),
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

  routes.get(
    '/attendance/correction-requests',
    requireAuth,
    requireTenantRole([
      'contractor_owner',
      'contractor_manager',
      'supervisor_engineer',
      'worker_subcontractor',
      'accountant',
    ]),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const where =
        active.roleCode === 'worker_subcontractor'
          ? `cr.tenant_id = ?1 AND w.linked_user_id = ?2`
          : `cr.tenant_id = ?1`;
      const stmt =
        active.roleCode === 'worker_subcontractor'
          ? db
              .prepare(
                `SELECT cr.*, w.display_name AS worker_name
                 FROM attendance_correction_requests cr
                 JOIN workers w ON w.id = cr.worker_id AND w.tenant_id = cr.tenant_id
                 WHERE ${where} ORDER BY cr.created_at DESC LIMIT 80`,
              )
              .bind(active.tenantId, user.id)
          : db
              .prepare(
                `SELECT cr.*, w.display_name AS worker_name
                 FROM attendance_correction_requests cr
                 JOIN workers w ON w.id = cr.worker_id AND w.tenant_id = cr.tenant_id
                 WHERE ${where} ORDER BY cr.created_at DESC LIMIT 80`,
              )
              .bind(active.tenantId);
      const rows = await stmt.all();
      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { correctionRequests: rows.results ?? [] },
      });
    },
  );

  routes.post(
    '/attendance/correction-requests',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole([
      'contractor_owner',
      'contractor_manager',
      'supervisor_engineer',
      'worker_subcontractor',
    ]),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const body = await parseValidatedJson(c, attendanceCorrectionRequestCreateSchema);

      const att = await db
        .prepare(
          `SELECT a.id, a.project_id, a.worker_id, w.linked_user_id
           FROM attendance_logs a
           JOIN workers w ON w.id = a.worker_id AND w.tenant_id = a.tenant_id
           WHERE a.id = ?1 AND a.tenant_id = ?2`,
        )
        .bind(body.attendanceId, active.tenantId)
        .first<{
          id: string;
          project_id: string;
          worker_id: string;
          linked_user_id: string | null;
        }>();
      if (!att) {
        throw new ApiHttpError(404, 'ATTENDANCE_NOT_FOUND', 'Attendance record not found.');
      }
      if (active.roleCode === 'worker_subcontractor' && att.linked_user_id !== user.id) {
        throw new ApiHttpError(
          403,
          'FORBIDDEN',
          'Workers may submit correction requests only for own attendance.',
        );
      }
      if (active.roleCode === 'supervisor_engineer') {
        await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, att.project_id);
      }

      const reqId = `acr_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      await executeAtomicBatch(db, [
        db
          .prepare(
            `INSERT INTO attendance_correction_requests
             (id, tenant_id, project_id, attendance_id, worker_id, requested_status,
              requested_shift_units_milli, reason, requested_by, requested_by_role, status,
              version, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'pending', 1, ?11, ?11)`,
          )
          .bind(
            reqId,
            active.tenantId,
            att.project_id,
            att.id,
            att.worker_id,
            body.requestedStatus,
            body.requestedShiftUnitsMilli,
            body.reason,
            user.id,
            active.roleCode,
            nowIso,
          ),
      ]);

      return c.json(
        { ok: true, request_id: c.get('requestId'), data: { id: reqId, status: 'pending' } },
        201,
      );
    },
  );

  routes.post(
    '/attendance/correction-requests/:reqId/decide',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager', 'accountant']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const reqId = c.req.param('reqId');
      const body = await parseValidatedJson(c, attendanceCorrectionDecisionSchema);

      const corr = await db
        .prepare(`SELECT * FROM attendance_correction_requests WHERE id = ?1 AND tenant_id = ?2`)
        .bind(reqId, active.tenantId)
        .first<{
          id: string;
          project_id: string;
          attendance_id: string;
          worker_id: string;
          requested_status: string;
          requested_shift_units_milli: number;
          reason: string;
          status: string;
          version: number;
        }>();
      if (!corr) {
        throw new ApiHttpError(
          404,
          'CORRECTION_REQUEST_NOT_FOUND',
          'Correction request not found.',
        );
      }
      if (corr.version !== body.expectedVersion) {
        throw new ApiHttpError(409, 'VERSION_CONFLICT', 'Correction request version mismatch.');
      }
      if (corr.status !== 'pending') {
        throw new ApiHttpError(
          409,
          'ALREADY_DECIDED',
          'Correction request has already been decided.',
        );
      }

      const nowIso = new Date().toISOString();
      const batch: D1PreparedStatement[] = [];
      let deltaPaise = 0;
      let ledgerId: string | null = null;

      if (body.decision === 'approved') {
        const att = await db
          .prepare(`SELECT * FROM attendance_logs WHERE id = ?1 AND tenant_id = ?2`)
          .bind(corr.attendance_id, active.tenantId)
          .first<{
            id: string;
            work_date: string;
            attendance_status: string;
            shift_units_milli: number;
            daily_rate_snapshot_paise: number;
            overtime_paise: number;
            night_allowance_paise: number;
            wage_accrued_paise: number;
            worker_user_id: string | null;
          }>();
        if (!att) {
          throw new ApiHttpError(404, 'ATTENDANCE_NOT_FOUND', 'Target attendance record missing.');
        }
        const calc = calculateAttendanceCorrectionDelta({
          dailyRateSnapshotPaise: att.daily_rate_snapshot_paise,
          originalShiftUnitsMilli: att.shift_units_milli,
          requestedShiftUnitsMilli: corr.requested_shift_units_milli,
        });
        deltaPaise = calc.deltaPaise;
        const newAccrued = assertSafePaise(
          calc.newWagePaise + att.overtime_paise + att.night_allowance_paise,
          'corrected_wage_paise',
        );
        if (deltaPaise !== 0) {
          ledgerId = `wlg_${crypto.randomUUID()}`;
          batch.push(
            db
              .prepare(
                `INSERT INTO wage_ledgers
                 (id, tenant_id, project_id, worker_id, worker_user_id, entry_type, amount_paise,
                  reference_attendance_id, entry_date, notes, recorded_by, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, 'adjustment', ?6, ?7, ?8, ?9, ?10, ?11)`,
              )
              .bind(
                ledgerId,
                active.tenantId,
                corr.project_id,
                corr.worker_id,
                att.worker_user_id,
                deltaPaise,
                att.id,
                att.work_date,
                `Approved correction: ${corr.reason}`,
                user.id,
                nowIso,
              ),
          );
        }
        batch.push(
          db
            .prepare(
              `INSERT INTO attendance_corrections
               (id, tenant_id, attendance_id, previous_status, new_status, previous_shift_units_milli,
                new_shift_units_milli, previous_wage_paise, new_wage_paise, reason, corrected_by, created_at)
               VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)`,
            )
            .bind(
              `atc_${crypto.randomUUID()}`,
              active.tenantId,
              att.id,
              att.attendance_status,
              corr.requested_status,
              att.shift_units_milli,
              corr.requested_shift_units_milli,
              att.wage_accrued_paise,
              newAccrued,
              corr.reason,
              user.id,
              nowIso,
            ),
          db
            .prepare(
              `UPDATE attendance_logs
               SET attendance_status = ?1, shift_units_milli = ?2, wage_accrued_paise = ?3, updated_at = ?4
               WHERE id = ?5 AND tenant_id = ?6`,
            )
            .bind(
              corr.requested_status,
              corr.requested_shift_units_milli,
              newAccrued,
              nowIso,
              att.id,
              active.tenantId,
            ),
        );
      }

      batch.push(
        db
          .prepare(
            `UPDATE attendance_correction_requests
             SET status = ?1, delta_wage_paise = ?2, wage_ledger_id = ?3, reviewed_by = ?4,
                 reviewed_at = ?5, decision_note = ?6, version = ?7, updated_at = ?5
             WHERE id = ?8 AND tenant_id = ?9 AND version = ?10`,
          )
          .bind(
            body.decision,
            deltaPaise,
            ledgerId,
            user.id,
            nowIso,
            body.decisionNote ?? null,
            corr.version + 1,
            reqId,
            active.tenantId,
            corr.version,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: `ATTENDANCE_CORRECTION_${body.decision.toUpperCase()}`,
          entityType: 'attendance_correction_request',
          entityId: reqId,
          correlationId: c.get('requestId'),
          details: { deltaPaise, ledgerId },
          createdAt: nowIso,
        }),
      );

      await executeAtomicBatch(db, batch);
      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { reqId, status: body.decision, deltaWagePaise: deltaPaise, wageLedgerId: ledgerId },
      });
    },
  );

  routes.get(
    '/wages/weekly-settlements',
    requireAuth,
    requireTenantRole([
      'contractor_owner',
      'contractor_manager',
      'accountant',
      'worker_subcontractor',
    ]),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const rows =
        active.roleCode === 'worker_subcontractor'
          ? await db
              .prepare(
                `SELECT ws.*, w.display_name AS worker_name
                 FROM weekly_settlements ws
                 JOIN workers w ON w.id = ws.worker_id AND w.tenant_id = ws.tenant_id
                 WHERE ws.tenant_id = ?1 AND w.linked_user_id = ?2
                 ORDER BY ws.settlement_date DESC, ws.created_at DESC LIMIT 80`,
              )
              .bind(active.tenantId, user.id)
              .all()
          : await db
              .prepare(
                `SELECT ws.*, w.display_name AS worker_name
                 FROM weekly_settlements ws
                 JOIN workers w ON w.id = ws.worker_id AND w.tenant_id = ws.tenant_id
                 WHERE ws.tenant_id = ?1
                 ORDER BY ws.settlement_date DESC, ws.created_at DESC LIMIT 80`,
              )
              .bind(active.tenantId)
              .all();
      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { settlements: rows.results ?? [] },
      });
    },
  );

  routes.post(
    '/wages/weekly-settlements',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(['contractor_owner', 'contractor_manager', 'accountant']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const body = await parseValidatedJson(c, weeklySettlementCreateSchema);

      if (body.projectId) {
        await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, body.projectId);
      }

      const endpoint = '/api/v1/wages/weekly-settlements';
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

      if (body.periodStartDate > body.periodEndDate) {
        throw new ApiHttpError(
          422,
          'INVALID_SETTLEMENT_PERIOD',
          'Settlement period start date must be on or before end date.',
        );
      }

      const seenWorkers = new Set<string>();
      for (const item of body.items) {
        if (seenWorkers.has(item.workerId)) {
          throw new ApiHttpError(
            422,
            'DUPLICATE_WORKER_IN_SETTLEMENT',
            'Each worker may appear at most once per weekly settlement batch.',
          );
        }
        seenWorkers.add(item.workerId);
      }

      const nowIso = new Date().toISOString();
      const batch: D1PreparedStatement[] = [];
      const settledResults: Array<{
        settlementId: string;
        workerId: string;
        payoutPaise: number;
        closingOutstandingPaise: number;
        closingAdvancePaise: number;
      }> = [];

      for (const item of body.items) {
        const ledgerQuery = body.projectId
          ? db
              .prepare(
                `SELECT entry_type, amount_paise, entry_date
                 FROM wage_ledgers WHERE tenant_id = ?1 AND worker_id = ?2 AND project_id = ?3`,
              )
              .bind(active.tenantId, item.workerId, body.projectId)
          : db
              .prepare(
                `SELECT entry_type, amount_paise, entry_date
                 FROM wage_ledgers WHERE tenant_id = ?1 AND worker_id = ?2`,
              )
              .bind(active.tenantId, item.workerId);

        const [workerBatch, ledgersRes] = await db.batch([
          db
            .prepare(
              `SELECT id, linked_user_id, settlement_version FROM workers WHERE id = ?1 AND tenant_id = ?2`,
            )
            .bind(item.workerId, active.tenantId),
          ledgerQuery,
        ]);
        const worker = (workerBatch?.results?.[0] ?? null) as {
          id: string;
          linked_user_id: string | null;
          settlement_version: number;
        } | null;
        if (!worker) {
          throw new ApiHttpError(404, 'WORKER_NOT_FOUND', `Worker ${item.workerId} not found.`);
        }
        const ledgerResults = (ledgersRes?.results ?? []) as Array<{
          entry_type: string;
          amount_paise: number;
          entry_date: string;
        }>;

        const priorRows = ledgerResults.filter((l) => l.entry_date < body.periodStartDate);
        const periodRows = ledgerResults.filter(
          (l) => l.entry_date >= body.periodStartDate && l.entry_date <= body.periodEndDate,
        );

        const priorSummary = summarizeWorkerWages(
          priorRows.map((r) => ({
            entryType: r.entry_type as 'accrual',
            amountPaise: r.amount_paise,
          })),
        );
        const periodSummary = summarizeWorkerWages(
          periodRows.map((r) => ({
            entryType: r.entry_type as 'accrual',
            amountPaise: r.amount_paise,
          })),
        );
        const overallSummary = summarizeWorkerWages(
          ledgerResults.map((r) => ({
            entryType: r.entry_type as 'accrual',
            amountPaise: r.amount_paise,
          })),
        );

        const calc = calculateWeeklySettlementSnapshot({
          openingOutstandingPaise: priorSummary.outstandingWagesPaise,
          openingAdvancePaise: priorSummary.advanceCreditBalancePaise,
          periodEarnedPaise: periodSummary.wagesEarnedPaise,
          periodPaidPaise: periodSummary.wagesPaidTotalPaise,
          proposedPayoutPaise: item.payoutPaise,
        });

        const netPayableBeforePayout = Math.min(
          Math.max(
            0,
            calc.openingOutstandingPaise +
              calc.periodEarnedPaise -
              calc.openingAdvancePaise -
              calc.periodPaidPaise,
          ),
          overallSummary.outstandingWagesPaise,
        );
        if (item.payoutPaise > netPayableBeforePayout && !item.allowExcessAdvance) {
          throw new ApiHttpError(
            422,
            'EXCESS_SETTLEMENT_REQUIRES_CONFIRMATION',
            'Settlement payout exceeds outstanding wages (including later payouts). Explicitly confirm excess advance or retry with refreshed balances.',
          );
        }
        if (item.allowExcessAdvance && !item.excessAdvanceReason) {
          throw new ApiHttpError(
            422,
            'EXCESS_ADVANCE_REASON_REQUIRED',
            'An explicit reason is required when confirming an excess wage advance.',
          );
        }

        const settlementId = `wst_${crypto.randomUUID()}`;
        const currentSettlementVer = Number(worker.settlement_version ?? 1);
        const nextSettlementVer = currentSettlementVer + 1;
        batch.push(
          db
            .prepare(
              `INSERT INTO worker_settlement_version_locks
               (tenant_id, worker_id, settlement_version, settlement_id, locked_at)
               VALUES (?1, ?2, ?3, ?4, ?5)`,
            )
            .bind(active.tenantId, item.workerId, nextSettlementVer, settlementId, nowIso),
          db
            .prepare(
              `UPDATE workers SET settlement_version = ?1, updated_at = ?2
               WHERE id = ?3 AND tenant_id = ?4 AND settlement_version = ?5`,
            )
            .bind(nextSettlementVer, nowIso, item.workerId, active.tenantId, currentSettlementVer),
        );
        let ledgerId: string | null = null;
        if (item.payoutPaise > 0) {
          ledgerId = `wlg_${crypto.randomUUID()}`;
          batch.push(
            db
              .prepare(
                `INSERT INTO wage_ledgers
                 (id, tenant_id, project_id, worker_id, worker_user_id, entry_type, amount_paise,
                  payment_method, reference_no, settlement_id, entry_date, notes, recorded_by, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, 'payout', ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)`,
              )
              .bind(
                ledgerId,
                active.tenantId,
                body.projectId ?? null,
                item.workerId,
                worker.linked_user_id,
                item.payoutPaise,
                item.paymentMethod ?? null,
                item.referenceNo ?? null,
                settlementId,
                body.settlementDate,
                item.notes ??
                  `Weekly settlement (${body.periodStartDate} to ${body.periodEndDate})`,
                user.id,
                nowIso,
              ),
          );
        }

        batch.push(
          db
            .prepare(
              `INSERT INTO weekly_settlements
               (id, tenant_id, project_id, worker_id, period_start_date, period_end_date,
                settlement_date, opening_outstanding_paise, opening_advance_paise, period_earned_paise,
                period_paid_paise, closing_outstanding_paise, closing_advance_paise, payout_paise,
                payment_method, reference_no, wage_ledger_id, notes, settled_by, created_at)
               VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20)`,
            )
            .bind(
              settlementId,
              active.tenantId,
              body.projectId ?? null,
              item.workerId,
              body.periodStartDate,
              body.periodEndDate,
              body.settlementDate,
              calc.openingOutstandingPaise,
              calc.openingAdvancePaise,
              calc.periodEarnedPaise,
              calc.periodPaidPaise,
              calc.closingOutstandingPaise,
              calc.closingAdvancePaise,
              item.payoutPaise,
              item.paymentMethod ?? null,
              item.referenceNo ?? null,
              ledgerId,
              item.notes ?? null,
              user.id,
              nowIso,
            ),
        );
        settledResults.push({
          settlementId,
          workerId: item.workerId,
          payoutPaise: item.payoutPaise,
          closingOutstandingPaise: calc.closingOutstandingPaise,
          closingAdvancePaise: calc.closingAdvancePaise,
        });
      }

      batch.push(
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'WEEKLY_SETTLEMENTS_RECORDED',
          entityType: 'weekly_settlement',
          entityId: settledResults[0]!.settlementId,
          correlationId: c.get('requestId'),
          details: { count: settledResults.length, settlementDate: body.settlementDate },
          createdAt: nowIso,
        }),
      );

      const responsePayload = {
        ok: true as const,
        request_id: c.get('requestId'),
        data: { settlements: settledResults },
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

  // --- 5. Dedicated Tenant-Isolated Worker Self-Service Overview ---
  routes.get(
    '/worker/overview',
    requireAuth,
    requireTenantRole(['worker_subcontractor']),
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;

      const workerProfile = await db
        .prepare(
          `SELECT id, display_name, trade_type, trade_code, custom_trade_label,
                  engagement_type, daily_rate_paise, status
           FROM workers WHERE tenant_id = ?1 AND linked_user_id = ?2 AND status = 'active'`,
        )
        .bind(active.tenantId, user.id)
        .first<{
          id: string;
          display_name: string;
          trade_type: string;
          trade_code: string | null;
          custom_trade_label: string | null;
          engagement_type: string;
          daily_rate_paise: number;
          status: string;
        }>();

      if (!workerProfile) {
        return c.json({
          ok: true,
          request_id: c.get('requestId'),
          data: {
            linkedProfile: null,
            shifts: [],
            leaves: [],
            attendance: [],
            settlements: [],
            wageSummary: {
              earnedWagesPaise: 0,
              paidTotalPaise: 0,
              outstandingWagesPaise: 0,
              unadjustedAdvancePaise: 0,
            },
          },
        });
      }

      const [shiftsRes, leavesRes, attRes, ledgersRes, settRes] = await Promise.all([
        db
          .prepare(
            `SELECT sa.id, sa.project_id, p.name AS project_name, sa.shift_type, sa.scheduled_date,
                    sa.start_at_utc, sa.end_at_utc, sa.duration_minutes, sa.is_cross_midnight,
                    sa.work_description, sa.worker_ack_status, sa.status, sa.version
             FROM shift_assignments sa
             JOIN projects p ON p.id = sa.project_id AND p.tenant_id = sa.tenant_id
             WHERE sa.tenant_id = ?1 AND sa.worker_id = ?2
               AND EXISTS (
                 SELECT 1 FROM project_memberships pm
                 WHERE pm.tenant_id = sa.tenant_id AND pm.project_id = sa.project_id
                   AND pm.user_id = ?3 AND pm.status = 'active'
               )
             ORDER BY sa.start_at_utc DESC LIMIT 20`,
          )
          .bind(active.tenantId, workerProfile.id, user.id)
          .all(),
        db
          .prepare(
            `SELECT id, leave_kind, pay_mode, start_date, end_date, status, reason, created_at
             FROM leave_requests WHERE tenant_id = ?1 AND worker_id = ?2
             ORDER BY created_at DESC LIMIT 20`,
          )
          .bind(active.tenantId, workerProfile.id)
          .all(),
        db
          .prepare(
            `SELECT a.id, a.project_id, p.name AS project_name, a.work_date, a.shift_slot,
                    a.attendance_status, a.shift_units_milli, a.wage_accrued_paise
             FROM attendance_logs a
             JOIN projects p ON p.id = a.project_id AND p.tenant_id = a.tenant_id
             WHERE a.tenant_id = ?1 AND a.worker_id = ?2
             ORDER BY a.work_date DESC LIMIT 20`,
          )
          .bind(active.tenantId, workerProfile.id)
          .all(),
        db
          .prepare(
            `SELECT entry_type, amount_paise FROM wage_ledgers WHERE tenant_id = ?1 AND worker_id = ?2`,
          )
          .bind(active.tenantId, workerProfile.id)
          .all<{ entry_type: string; amount_paise: number }>(),
        db
          .prepare(
            `SELECT id, period_start_date, period_end_date, settlement_date, payout_paise,
                    closing_outstanding_paise, closing_advance_paise
             FROM weekly_settlements WHERE tenant_id = ?1 AND worker_id = ?2
             ORDER BY settlement_date DESC LIMIT 12`,
          )
          .bind(active.tenantId, workerProfile.id)
          .all(),
      ]);

      const wageSummary = summarizeWorkerWages(
        (ledgersRes.results ?? []).map((r) => ({
          entryType: r.entry_type as 'accrual',
          amountPaise: r.amount_paise,
        })),
      );

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          linkedProfile: {
            id: workerProfile.id,
            displayName: workerProfile.display_name,
            tradeType: workerProfile.trade_code ?? workerProfile.trade_type,
            tradeCode: workerProfile.trade_code ?? workerProfile.trade_type,
            tradeCustomLabel: workerProfile.custom_trade_label ?? null,
            engagementType: workerProfile.engagement_type,
            dailyRatePaise: workerProfile.daily_rate_paise,
          },
          shifts: shiftsRes.results ?? [],
          leaves: leavesRes.results ?? [],
          attendance: attRes.results ?? [],
          settlements: settRes.results ?? [],
          wageSummary,
        },
      });
    },
  );

  return routes;
}
