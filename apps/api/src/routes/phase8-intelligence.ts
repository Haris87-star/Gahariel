import { Hono } from 'hono';
import {
  MAX_PROJECT_DEPENDENCIES,
  MAX_PROJECT_TASKS,
  wouldCreateDependencyCycle,
} from '@gahariel/domain';
import {
  hiddenWorkCreateSchema,
  inspectionCreateSchema,
  taskDependencyCreateSchema,
  taskOverrideCreateSchema,
  workTaskCreateSchema,
  workTaskPatchSchema,
  type TenantRole,
} from '@gahariel/schemas';
import { ApiHttpError, buildAuditInsert, executeAtomicBatch, requireDb } from '../lib/d1.js';
import {
  buildIdempotencyInsert,
  resolveIdempotency,
  verifyProjectAccess,
} from '../lib/phase3-helpers.js';
import {
  executeGuardedTaskMutation,
  loadProjectGraphState,
  type DependencyRow,
  type InspectionRow,
  type WorkTaskRow,
} from '../lib/phase8-service.js';
import { parseValidatedJson } from '../lib/validation.js';
import {
  requireAuth,
  requireCsrf,
  requireTenantRole,
  requireEntitledTenantRole,
} from '../middleware/auth.js';
import type { AppEnv } from '../types.js';

const PLANNING_READ_ROLES: TenantRole[] = [
  'contractor_owner',
  'contractor_manager',
  'supervisor_engineer',
  'accountant',
  'worker_subcontractor',
];

const PLANNING_WRITE_ROLES: TenantRole[] = [
  'contractor_owner',
  'contractor_manager',
  'supervisor_engineer',
];

const OVERRIDE_AND_INSPECTION_ROLES: TenantRole[] = ['contractor_owner', 'supervisor_engineer'];

export function createPhase8IntelligenceRoutes(): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  // 1. List project tasks, dependencies & readiness
  router.get(
    '/projects/:projectId/tasks',
    requireAuth,
    requireTenantRole(PLANNING_READ_ROLES),
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);

      const state = await loadProjectGraphState(db, active.tenantId, projectId);
      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          graph_version: state.graphVersion,
          tasks: state.tasks,
          dependencies: state.dependencies,
          readiness: state.readiness,
          topological_order: state.topologicalOrder,
          compatible_progress_bps: state.compatibleProgressBps,
          compatible_reported_progress_bps: state.compatibleReportedProgressBps,
          progress_unit_status: state.progressUnitStatus,
        },
      });
    },
  );

  // 2. Create work task
  router.post(
    '/projects/:projectId/tasks',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(PLANNING_WRITE_ROLES),
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);

      const body = await parseValidatedJson(c, workTaskCreateSchema);
      const endpoint = `/api/v1/projects/${projectId}/tasks`;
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

      const countRow = await db
        .prepare(`SELECT COUNT(*) AS cnt FROM work_tasks WHERE tenant_id = ? AND project_id = ?`)
        .bind(active.tenantId, projectId)
        .first<{ cnt: number }>();
      if ((countRow?.cnt ?? 0) >= MAX_PROJECT_TASKS) {
        throw new ApiHttpError(
          422,
          'TASK_LIMIT_REACHED',
          `Maximum ${MAX_PROJECT_TASKS} tasks per project reached.`,
        );
      }

      const taskId = `tsk_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      const responseBody = {
        ok: true,
        request_id: c.get('requestId'),
        data: {
          id: taskId,
          project_id: projectId,
          title: body.title,
          title_kn: body.titleKn ?? null,
          trade_type: body.tradeType ?? null,
          status: 'pending',
          is_concealed_work: body.isConcealedWork ? 1 : 0,
          inspection_required: body.inspectionRequired ? 1 : 0,
          version: 1,
          created_at: nowIso,
        },
      };

      const stmts: D1PreparedStatement[] = [
        db
          .prepare(
            `INSERT INTO work_tasks (
              id, tenant_id, project_id, title, title_kn, nickname, nickname_kn,
              trade_type, location_label, status, is_concealed_work, inspection_required,
              required_inspection_types_json, planned_start_date, planned_end_date, planned_qty_milli, qty_unit,
              assigned_user_id, assigned_worker_id, contract_version_id, notes,
              version, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
          )
          .bind(
            taskId,
            active.tenantId,
            projectId,
            body.title,
            body.titleKn ?? null,
            body.nickname ?? null,
            body.nicknameKn ?? null,
            body.tradeType ?? null,
            body.locationLabel ?? null,
            body.isConcealedWork ? 1 : 0,
            body.inspectionRequired ? 1 : 0,
            JSON.stringify(body.requiredInspectionTypes),
            body.plannedStartDate ?? null,
            body.plannedEndDate ?? null,
            body.plannedQtyMilli,
            body.qtyUnit ?? null,
            body.assignedUserId ?? null,
            body.assignedWorkerId ?? null,
            body.contractVersionId ?? null,
            body.notes ?? null,
            nowIso,
            nowIso,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'WORK_TASK_CREATED',
          entityType: 'work_task',
          entityId: taskId,
          correlationId: c.get('requestId'),
          details: { projectId, title: body.title, tradeType: body.tradeType ?? null },
          createdAt: nowIso,
        }),
      ];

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

  // 3. Update work task via shared guarded mutation service
  router.patch(
    '/tasks/:taskId',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(PLANNING_WRITE_ROLES),
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const taskId = c.req.param('taskId');

      const existing = await db
        .prepare(
          `SELECT id, tenant_id, project_id, title, title_kn, nickname, nickname_kn,
                trade_type, location_label, status, is_concealed_work, inspection_required,
                planned_start_date, planned_end_date, actual_completed_at,
                planned_qty_milli, reported_qty_milli, verified_qty_milli, qty_unit,
                assigned_user_id, notes, version, created_at, updated_at
         FROM work_tasks
         WHERE id = ? AND tenant_id = ?`,
        )
        .bind(taskId, active.tenantId)
        .first<WorkTaskRow>();
      if (!existing) {
        throw new ApiHttpError(404, 'TASK_NOT_FOUND', 'Work task not found.');
      }
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, existing.project_id);

      const body = await parseValidatedJson(c, workTaskPatchSchema);
      const result = await executeGuardedTaskMutation(db, {
        tenantId: active.tenantId,
        userId: user.id,
        roleCode: active.roleCode,
        requestId: c.get('requestId'),
        task: existing,
        expectedVersion: body.expectedVersion,
        ...(body.expectedGraphVersion !== undefined
          ? { expectedGraphVersion: body.expectedGraphVersion }
          : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
        ...(body.reportedQtyMilli !== undefined ? { reportedQtyMilli: body.reportedQtyMilli } : {}),
        ...(body.verifiedQtyMilli !== undefined ? { verifiedQtyMilli: body.verifiedQtyMilli } : {}),
        ...(body.notes !== undefined ? { notes: body.notes } : {}),
      });

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          id: taskId,
          status: result.status,
          version: result.version,
          updated_at: result.updatedAt,
        },
      });
    },
  );

  // 4. Add task dependency with atomic graph_version lock & DAG cycle rejection
  router.post(
    '/projects/:projectId/dependencies',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(PLANNING_WRITE_ROLES),
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);

      const body = await parseValidatedJson(c, taskDependencyCreateSchema);
      const state = await loadProjectGraphState(db, active.tenantId, projectId);

      if (state.dependencies.length >= MAX_PROJECT_DEPENDENCIES) {
        throw new ApiHttpError(
          422,
          'DEPENDENCY_LIMIT_REACHED',
          `Maximum ${MAX_PROJECT_DEPENDENCIES} dependencies per project reached.`,
        );
      }

      const predExists = state.tasks.some((t) => t.id === body.predecessorTaskId);
      const succExists = state.tasks.some((t) => t.id === body.successorTaskId);
      if (!predExists || !succExists) {
        throw new ApiHttpError(
          404,
          'TASK_NOT_FOUND',
          'Predecessor or successor task does not belong to this project.',
        );
      }

      if (body.expectedGraphVersion !== state.graphVersion) {
        throw new ApiHttpError(
          409,
          'VERSION_CONFLICT',
          'Project dependency graph changed concurrently. Refresh and retry.',
        );
      }

      if (
        wouldCreateDependencyCycle(state.dagEdges, body.predecessorTaskId, body.successorTaskId)
      ) {
        throw new ApiHttpError(
          422,
          'DEPENDENCY_CYCLE_DETECTED',
          'Cannot add dependency because it creates a circular loop between tasks.',
          {
            messageKn: 'ಈ ಅವಲಂಬನೆ ಸೇರಿಸಿದರೆ ಕೆಲಸಗಳ ನಡುವೆ ಚಕ್ರಾಕಾರದ ತಡೆ ಉಂಟಾಗುತ್ತದೆ. ದಯವಿಟ್ಟು ಸರಿಪಡಿಸಿ.',
          },
        );
      }

      const depId = `dep_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();

      await executeAtomicBatch(db, [
        db
          .prepare(
            `INSERT INTO project_graph_version_locks (tenant_id, project_id, graph_version, locked_at)
             VALUES (?, ?, ?, ?)`,
          )
          .bind(active.tenantId, projectId, body.expectedGraphVersion, nowIso),
        db
          .prepare(
            `UPDATE projects
             SET graph_version = graph_version + 1, updated_at = ?
             WHERE id = ? AND tenant_id = ? AND COALESCE(graph_version, 1) = ?`,
          )
          .bind(nowIso, projectId, active.tenantId, body.expectedGraphVersion),
        db
          .prepare(
            `INSERT INTO task_dependencies (
              id, tenant_id, project_id, predecessor_task_id, successor_task_id,
              dependency_type, requires_inspection_pass, created_by, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            depId,
            active.tenantId,
            projectId,
            body.predecessorTaskId,
            body.successorTaskId,
            body.dependencyType,
            body.requiresInspectionPass ? 1 : 0,
            user.id,
            nowIso,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'TASK_DEPENDENCY_CREATED',
          entityType: 'task_dependency',
          entityId: depId,
          correlationId: c.get('requestId'),
          details: {
            projectId,
            predecessorTaskId: body.predecessorTaskId,
            successorTaskId: body.successorTaskId,
            dependencyType: body.dependencyType,
          },
          createdAt: nowIso,
        }),
      ]);

      return c.json(
        {
          ok: true,
          request_id: c.get('requestId'),
          data: {
            id: depId,
            project_id: projectId,
            predecessor_task_id: body.predecessorTaskId,
            successor_task_id: body.successorTaskId,
            dependency_type: body.dependencyType,
            requires_inspection_pass: body.requiresInspectionPass ? 1 : 0,
            graph_version: body.expectedGraphVersion + 1,
          },
        },
        201,
      );
    },
  );

  // 5. Remove dependency
  router.delete(
    '/dependencies/:depId',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(PLANNING_WRITE_ROLES),
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const depId = c.req.param('depId');

      const dep = await db
        .prepare(
          `SELECT id, tenant_id, project_id, predecessor_task_id, successor_task_id
           FROM task_dependencies WHERE id = ? AND tenant_id = ?`,
        )
        .bind(depId, active.tenantId)
        .first<DependencyRow>();
      if (!dep) {
        throw new ApiHttpError(404, 'DEPENDENCY_NOT_FOUND', 'Task dependency not found.');
      }
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, dep.project_id);

      const proj = await db
        .prepare(
          `SELECT COALESCE(graph_version, 1) AS graph_version FROM projects WHERE id = ? AND tenant_id = ?`,
        )
        .bind(dep.project_id, active.tenantId)
        .first<{ graph_version: number }>();
      const lockVersion = proj?.graph_version ?? 1;
      const nowIso = new Date().toISOString();

      await executeAtomicBatch(db, [
        db
          .prepare(
            `INSERT INTO project_graph_version_locks (tenant_id, project_id, graph_version, locked_at)
             VALUES (?, ?, ?, ?)`,
          )
          .bind(active.tenantId, dep.project_id, lockVersion, nowIso),
        db
          .prepare(
            `UPDATE projects SET graph_version = graph_version + 1, updated_at = ?
             WHERE id = ? AND tenant_id = ? AND COALESCE(graph_version, 1) = ?`,
          )
          .bind(nowIso, dep.project_id, active.tenantId, lockVersion),
        db
          .prepare(`DELETE FROM task_dependencies WHERE id = ? AND tenant_id = ?`)
          .bind(depId, active.tenantId),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'TASK_DEPENDENCY_DELETED',
          entityType: 'task_dependency',
          entityId: depId,
          correlationId: c.get('requestId'),
          details: {
            projectId: dep.project_id,
            predecessorTaskId: dep.predecessor_task_id,
            successorTaskId: dep.successor_task_id,
          },
          createdAt: nowIso,
        }),
      ]);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { deleted: true, id: depId, graph_version: lockVersion + 1 },
      });
    },
  );

  // 6. Readiness & plain-language blockers summary
  router.get(
    '/projects/:projectId/readiness',
    requireAuth,
    requireTenantRole(PLANNING_READ_ROLES),
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);

      const state = await loadProjectGraphState(db, active.tenantId, projectId);
      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: {
          graph_version: state.graphVersion,
          compatible_progress_bps: state.compatibleProgressBps,
          topological_order: state.topologicalOrder,
          summary: {
            ready_count: state.readiness.filter(
              (r) => r.readiness === 'ready_to_start' || r.readiness === 'ready_to_continue',
            ).length,
            blocked_count: state.readiness.filter(
              (r) => !r.canStart && r.readiness !== 'completed' && r.readiness !== 'cancelled',
            ).length,
            completed_count: state.readiness.filter((r) => r.readiness === 'completed').length,
          },
          tasks: state.readiness,
        },
      });
    },
  );

  // 7. Create explicit auditable task override (owner/supervisor only, with idempotency + version lock)
  router.post(
    '/projects/:projectId/overrides',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(OVERRIDE_AND_INSPECTION_ROLES),
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);

      const body = await parseValidatedJson(c, taskOverrideCreateSchema);
      const endpoint = `/api/v1/projects/${projectId}/overrides`;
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

      const [taskRow, projRow] = await Promise.all([
        db
          .prepare(
            `SELECT id, title, version FROM work_tasks WHERE id = ? AND tenant_id = ? AND project_id = ?`,
          )
          .bind(body.taskId, active.tenantId, projectId)
          .first<{ id: string; title: string; version: number }>(),
        db
          .prepare(
            `SELECT COALESCE(graph_version, 1) AS graph_version FROM projects WHERE id = ? AND tenant_id = ?`,
          )
          .bind(projectId, active.tenantId)
          .first<{ graph_version: number }>(),
      ]);
      if (!taskRow) {
        throw new ApiHttpError(404, 'TASK_NOT_FOUND', 'Target task not found in project.');
      }
      if (
        body.expectedTaskVersion !== taskRow.version ||
        body.expectedGraphVersion !== (projRow?.graph_version ?? 1)
      ) {
        throw new ApiHttpError(
          409,
          'VERSION_CONFLICT',
          'Task or dependency graph changed concurrently. Refresh and retry.',
        );
      }

      if (body.dependencyId) {
        const depRow = await db
          .prepare(
            `SELECT id FROM task_dependencies
             WHERE id = ? AND tenant_id = ? AND project_id = ? AND successor_task_id = ?`,
          )
          .bind(body.dependencyId, active.tenantId, projectId, body.taskId)
          .first<{ id: string }>();
        if (!depRow) {
          throw new ApiHttpError(
            422,
            'INVALID_DEPENDENCY_OVERRIDE',
            'Dependency does not target the specified task.',
          );
        }
      }

      const overrideId = `ovr_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      const responseBody = {
        ok: true,
        request_id: c.get('requestId'),
        data: {
          id: overrideId,
          task_id: body.taskId,
          dependency_id: body.dependencyId ?? null,
          reason: body.reason,
          created_at: nowIso,
        },
      };

      const stmts: D1PreparedStatement[] = [
        db
          .prepare(
            `INSERT INTO project_graph_version_locks (tenant_id, project_id, graph_version, locked_at)
             VALUES (?, ?, ?, ?)`,
          )
          .bind(active.tenantId, projectId, body.expectedGraphVersion, nowIso),
        db
          .prepare(
            `UPDATE projects SET graph_version = graph_version + 1, updated_at = ?
             WHERE id = ? AND tenant_id = ? AND COALESCE(graph_version, 1) = ?`,
          )
          .bind(nowIso, projectId, active.tenantId, body.expectedGraphVersion),
        db
          .prepare(
            `INSERT INTO task_overrides (
              id, tenant_id, task_id, dependency_id, overridden_by_user_id,
              overridden_by_role, reason, graph_version, task_version, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            overrideId,
            active.tenantId,
            body.taskId,
            body.dependencyId ?? null,
            user.id,
            active.roleCode,
            body.reason,
            body.expectedGraphVersion,
            body.expectedTaskVersion,
            nowIso,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'TASK_OVERRIDE_CREATED',
          entityType: 'task_override',
          entityId: overrideId,
          correlationId: c.get('requestId'),
          details: {
            projectId,
            taskId: body.taskId,
            dependencyId: body.dependencyId ?? null,
            reason: body.reason,
          },
          createdAt: nowIso,
        }),
      ];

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

  // 8. List & create inspections (failed inspections preserved; re-inspections supersede same task+type; idempotent + graph locked)
  router.get(
    '/projects/:projectId/inspections',
    requireAuth,
    requireTenantRole(PLANNING_READ_ROLES),
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);

      const rows = await db
        .prepare(
          `SELECT id, tenant_id, project_id, task_id, inspection_type, outcome,
                inspector_user_id, qualification_note, notes, inspected_at,
                supersedes_inspection_id, is_superseded, hidden_work_record_id,
                media_asset_id, created_at
         FROM inspections
         WHERE tenant_id = ? AND project_id = ?
         ORDER BY created_at DESC`,
        )
        .bind(active.tenantId, projectId)
        .all<InspectionRow>();

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { inspections: rows.results ?? [] },
      });
    },
  );

  router.post(
    '/projects/:projectId/inspections',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(OVERRIDE_AND_INSPECTION_ROLES),
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);

      const body = await parseValidatedJson(c, inspectionCreateSchema);
      const endpoint = `/api/v1/projects/${projectId}/inspections`;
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

      const [taskRow, projRow] = await Promise.all([
        db
          .prepare(
            `SELECT id, version FROM work_tasks WHERE id = ? AND tenant_id = ? AND project_id = ?`,
          )
          .bind(body.taskId, active.tenantId, projectId)
          .first<{ id: string; version: number }>(),
        db
          .prepare(
            `SELECT COALESCE(graph_version, 1) AS graph_version FROM projects WHERE id = ? AND tenant_id = ?`,
          )
          .bind(projectId, active.tenantId)
          .first<{ graph_version: number }>(),
      ]);
      if (!taskRow) {
        throw new ApiHttpError(404, 'TASK_NOT_FOUND', 'Task not found in this project.');
      }

      if (body.supersedesInspectionId) {
        const prev = await db
          .prepare(
            `SELECT id, task_id, inspection_type FROM inspections
             WHERE id = ? AND tenant_id = ? AND project_id = ?`,
          )
          .bind(body.supersedesInspectionId, active.tenantId, projectId)
          .first<{ id: string; task_id: string; inspection_type: string }>();
        if (!prev) {
          throw new ApiHttpError(
            404,
            'INSPECTION_NOT_FOUND',
            'Superseded inspection record not found.',
          );
        }
        if (prev.task_id !== body.taskId || prev.inspection_type !== body.inspectionType) {
          throw new ApiHttpError(
            422,
            'INSPECTION_SUPERSESSION_MISMATCH',
            'Re-inspection must match the same task and inspection type as the superseded record.',
          );
        }
      }

      if (body.hiddenWorkRecordId) {
        const hwRow = await db
          .prepare(
            `SELECT id FROM hidden_work_records WHERE id = ? AND tenant_id = ? AND project_id = ?`,
          )
          .bind(body.hiddenWorkRecordId, active.tenantId, projectId)
          .first<{ id: string }>();
        if (!hwRow) {
          throw new ApiHttpError(
            422,
            'INVALID_HIDDEN_WORK_REF',
            'HiddenWork record not found in project.',
          );
        }
      }

      if (body.mediaAssetId) {
        const medRow = await db
          .prepare(`SELECT id FROM media_assets WHERE id = ? AND tenant_id = ? AND project_id = ?`)
          .bind(body.mediaAssetId, active.tenantId, projectId)
          .first<{ id: string }>();
        if (!medRow) {
          throw new ApiHttpError(422, 'INVALID_MEDIA_REF', 'Media asset not found in project.');
        }
      }

      const inspId = `insp_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      const inspectedAt = body.inspectedAt ?? nowIso;
      const currentGraphVersion = projRow?.graph_version ?? 1;
      const responseBody = {
        ok: true,
        request_id: c.get('requestId'),
        data: {
          id: inspId,
          project_id: projectId,
          task_id: body.taskId,
          inspection_type: body.inspectionType,
          outcome: body.outcome,
          supersedes_inspection_id: body.supersedesInspectionId ?? null,
          inspected_at: inspectedAt,
          created_at: nowIso,
        },
      };

      const stmts: D1PreparedStatement[] = [
        db
          .prepare(
            `INSERT INTO project_graph_version_locks (tenant_id, project_id, graph_version, locked_at)
             VALUES (?, ?, ?, ?)`,
          )
          .bind(active.tenantId, projectId, currentGraphVersion, nowIso),
        db
          .prepare(
            `UPDATE projects SET graph_version = graph_version + 1, updated_at = ?
             WHERE id = ? AND tenant_id = ? AND COALESCE(graph_version, 1) = ?`,
          )
          .bind(nowIso, projectId, active.tenantId, currentGraphVersion),
        db
          .prepare(
            `INSERT INTO inspections (
              id, tenant_id, project_id, task_id, inspection_type, outcome,
              inspector_user_id, qualification_note, notes, checklist_json, defects_json,
              inspected_at, supersedes_inspection_id, is_superseded,
              hidden_work_record_id, media_asset_id, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
          )
          .bind(
            inspId,
            active.tenantId,
            projectId,
            body.taskId,
            body.inspectionType,
            body.outcome,
            user.id,
            body.qualificationNote ?? null,
            body.notes,
            JSON.stringify(body.checklist),
            JSON.stringify(body.defects),
            inspectedAt,
            body.supersedesInspectionId ?? null,
            body.hiddenWorkRecordId ?? null,
            body.mediaAssetId ?? null,
            nowIso,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'INSPECTION_RECORDED',
          entityType: 'inspection',
          entityId: inspId,
          correlationId: c.get('requestId'),
          details: {
            projectId,
            taskId: body.taskId,
            inspectionType: body.inspectionType,
            outcome: body.outcome,
            supersedesInspectionId: body.supersedesInspectionId ?? null,
          },
          createdAt: nowIso,
        }),
      ];

      if (body.supersedesInspectionId) {
        stmts.push(
          db
            .prepare(`UPDATE inspections SET is_superseded = 1 WHERE id = ? AND tenant_id = ?`)
            .bind(body.supersedesInspectionId, active.tenantId),
        );
      }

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

  // 9. HiddenWorks Vault (strict role-based provenance & validated references)
  router.get(
    '/projects/:projectId/hidden-works',
    requireAuth,
    requireTenantRole(PLANNING_READ_ROLES),
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);

      const rows = await db
        .prepare(
          `SELECT id, tenant_id, project_id, task_id, category, zone_label,
                floor_label, room_label, surface_label, notes, provenance_status,
                inspection_id, media_asset_id, supersedes_record_id, created_by,
                version, created_at, updated_at
         FROM hidden_work_records
         WHERE tenant_id = ? AND project_id = ?
         ORDER BY created_at DESC`,
        )
        .bind(active.tenantId, projectId)
        .all();

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { hidden_works: rows.results ?? [] },
      });
    },
  );

  router.post(
    '/projects/:projectId/hidden-works',
    requireAuth,
    requireCsrf,
    requireEntitledTenantRole(PLANNING_READ_ROLES),
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const active = c.get('activeMembership')!;
      const projectId = c.req.param('projectId');
      await verifyProjectAccess(db, active.tenantId, user.id, active.roleCode, projectId);

      const body = await parseValidatedJson(c, hiddenWorkCreateSchema);
      const endpoint = `/api/v1/projects/${projectId}/hidden-works`;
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

      if (body.taskId) {
        const taskRow = await db
          .prepare(`SELECT id FROM work_tasks WHERE id = ? AND tenant_id = ? AND project_id = ?`)
          .bind(body.taskId, active.tenantId, projectId)
          .first<{ id: string }>();
        if (!taskRow) {
          throw new ApiHttpError(404, 'TASK_NOT_FOUND', 'Task not found in project.');
        }
      }

      if (body.inspectionId) {
        const inspRow = await db
          .prepare(
            `SELECT id, task_id, outcome, is_superseded FROM inspections
             WHERE id = ? AND tenant_id = ? AND project_id = ?`,
          )
          .bind(body.inspectionId, active.tenantId, projectId)
          .first<{ id: string; task_id: string; outcome: string; is_superseded: number }>();
        if (!inspRow || inspRow.is_superseded === 1) {
          throw new ApiHttpError(
            422,
            'INVALID_INSPECTION_REF',
            'Referenced inspection does not exist in this project or is superseded.',
          );
        }
        if (body.taskId && inspRow.task_id !== body.taskId) {
          throw new ApiHttpError(
            422,
            'INSPECTION_TASK_MISMATCH',
            'Referenced inspection does not belong to the linked task.',
          );
        }
      }

      if (body.mediaAssetId) {
        const medRow = await db
          .prepare(`SELECT id FROM media_assets WHERE id = ? AND tenant_id = ? AND project_id = ?`)
          .bind(body.mediaAssetId, active.tenantId, projectId)
          .first<{ id: string }>();
        if (!medRow) {
          throw new ApiHttpError(422, 'INVALID_MEDIA_REF', 'Media asset not found in project.');
        }
      }

      if (body.supersedesRecordId) {
        const prevHw = await db
          .prepare(
            `SELECT id FROM hidden_work_records WHERE id = ? AND tenant_id = ? AND project_id = ?`,
          )
          .bind(body.supersedesRecordId, active.tenantId, projectId)
          .first<{ id: string }>();
        if (!prevHw) {
          throw new ApiHttpError(
            422,
            'INVALID_HIDDEN_WORK_REF',
            'Superseded HiddenWork record not found.',
          );
        }
      }

      // Provenance reflects actual actor role — never blindly elevated to human_verified
      const provenanceStatus =
        active.roleCode === 'worker_subcontractor'
          ? 'worker_reported'
          : active.roleCode === 'supervisor_engineer'
            ? 'supervisor_reported'
            : 'contractor_recorded';

      const hwId = `hw_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      const responseBody = {
        ok: true,
        request_id: c.get('requestId'),
        data: {
          id: hwId,
          project_id: projectId,
          category: body.category,
          zone_label: body.zoneLabel,
          provenance_status: provenanceStatus,
          created_at: nowIso,
        },
      };

      const stmts: D1PreparedStatement[] = [
        db
          .prepare(
            `INSERT INTO hidden_work_records (
              id, tenant_id, project_id, task_id, category, zone_label,
              floor_label, room_label, surface_label, notes, provenance_status,
              inspection_id, media_asset_id, supersedes_record_id, created_by,
              version, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
          )
          .bind(
            hwId,
            active.tenantId,
            projectId,
            body.taskId ?? null,
            body.category,
            body.zoneLabel,
            body.floorLabel ?? null,
            body.roomLabel ?? null,
            body.surfaceLabel ?? null,
            body.notes ?? null,
            provenanceStatus,
            body.inspectionId ?? null,
            body.mediaAssetId ?? null,
            body.supersedesRecordId ?? null,
            user.id,
            nowIso,
            nowIso,
          ),
        buildAuditInsert(db, {
          tenantId: active.tenantId,
          actorUserId: user.id,
          actorRole: active.roleCode,
          action: 'HIDDEN_WORK_RECORDED',
          entityType: 'hidden_work',
          entityId: hwId,
          correlationId: c.get('requestId'),
          details: {
            projectId,
            category: body.category,
            zoneLabel: body.zoneLabel,
            provenanceStatus,
          },
          createdAt: nowIso,
        }),
      ];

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

  // 10. Reusable task templates
  router.get('/task-templates', requireAuth, requireTenantRole(PLANNING_READ_ROLES), async (c) => {
    c.header('Cache-Control', 'no-store, private');
    const db = requireDb(c.env?.DB);
    const active = c.get('activeMembership')!;
    const rows = await db
      .prepare(
        `SELECT id, tenant_id, name, name_kn, construction_category, template_tasks_json,
                template_dependencies_json, created_at
         FROM task_templates
         WHERE tenant_id = ?
         ORDER BY created_at DESC`,
      )
      .bind(active.tenantId)
      .all();

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: { templates: rows.results ?? [] },
    });
  });

  return router;
}
