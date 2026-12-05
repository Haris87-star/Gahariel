import {
  assertLegalTaskTransition,
  calculateCompatibleTaskProgressBps,
  computeTaskReadiness,
  topologicalSortTasks,
  type DagEdge,
  type DagTaskNode,
  type TaskInspectionRecord,
  type TaskOverrideRecord,
  type TaskReadinessResult,
} from '@gahariel/domain';
import type { TaskStatus } from '@gahariel/schemas';
import { ApiHttpError, buildAuditInsert, executeAtomicBatch } from './d1.js';

export interface WorkTaskRow {
  id: string;
  tenant_id: string;
  project_id: string;
  title: string;
  title_kn: string | null;
  nickname: string | null;
  nickname_kn: string | null;
  trade_type: string | null;
  location_label: string | null;
  status: TaskStatus;
  is_concealed_work: number;
  inspection_required: number;
  planned_start_date: string | null;
  planned_end_date: string | null;
  actual_completed_at: string | null;
  planned_qty_milli: number;
  reported_qty_milli: number;
  verified_qty_milli: number;
  qty_unit: string | null;
  required_inspection_types_json?: string | null;
  assigned_user_id: string | null;
  notes: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface DependencyRow {
  id: string;
  tenant_id: string;
  project_id: string;
  predecessor_task_id: string;
  successor_task_id: string;
  dependency_type: 'FS' | 'SS' | 'FF';
  requires_inspection_pass: number;
  created_at: string | null;
}

export interface InspectionRow {
  id: string;
  tenant_id: string;
  project_id: string;
  task_id: string;
  inspection_type: string;
  outcome: 'passed' | 'failed' | 'conditional';
  inspector_user_id: string;
  qualification_note: string | null;
  notes: string;
  inspected_at: string | null;
  supersedes_inspection_id: string | null;
  is_superseded: number;
  hidden_work_record_id: string | null;
  media_asset_id: string | null;
  created_at: string;
}

export interface OverrideRow {
  id: string;
  tenant_id: string;
  task_id: string;
  dependency_id: string | null;
  overridden_by_user_id: string;
  overridden_by_role: string;
  reason: string;
  revoked_at: string | null;
  created_at: string;
}

export async function loadProjectGraphState(db: D1Database, tenantId: string, projectId: string) {
  const [tasksRes, depsRes, inspRes, overridesRes, projectGraphRow] = await Promise.all([
    db
      .prepare(
        `SELECT id, tenant_id, project_id, title, title_kn, nickname, nickname_kn,
                trade_type, location_label, status, is_concealed_work, inspection_required,
                planned_start_date, planned_end_date, actual_completed_at,
                planned_qty_milli, reported_qty_milli, verified_qty_milli, qty_unit,
                required_inspection_types_json, assigned_user_id, notes, version, created_at, updated_at
         FROM work_tasks
         WHERE tenant_id = ? AND project_id = ?
         ORDER BY created_at ASC`,
      )
      .bind(tenantId, projectId)
      .all<WorkTaskRow>(),
    db
      .prepare(
        `SELECT id, tenant_id, project_id, predecessor_task_id, successor_task_id,
                dependency_type, requires_inspection_pass, created_at
         FROM task_dependencies
         WHERE tenant_id = ? AND project_id = ?`,
      )
      .bind(tenantId, projectId)
      .all<DependencyRow>(),
    db
      .prepare(
        `SELECT id, tenant_id, project_id, task_id, inspection_type, outcome,
                inspector_user_id, qualification_note, notes, inspected_at,
                supersedes_inspection_id, is_superseded, hidden_work_record_id,
                media_asset_id, created_at
         FROM inspections
         WHERE tenant_id = ? AND project_id = ?
         ORDER BY created_at DESC`,
      )
      .bind(tenantId, projectId)
      .all<InspectionRow>(),
    db
      .prepare(
        `SELECT o.id, o.tenant_id, o.task_id, o.dependency_id, o.overridden_by_user_id,
                o.overridden_by_role, o.reason, o.revoked_at, o.created_at
         FROM task_overrides o
         INNER JOIN work_tasks t ON t.id = o.task_id AND t.tenant_id = o.tenant_id
         WHERE o.tenant_id = ? AND t.project_id = ?
         ORDER BY o.created_at DESC`,
      )
      .bind(tenantId, projectId)
      .all<OverrideRow>(),
    db
      .prepare(
        `SELECT COALESCE(graph_version, 1) AS graph_version FROM projects WHERE id = ? AND tenant_id = ?`,
      )
      .bind(projectId, tenantId)
      .first<{ graph_version: number }>(),
  ]);

  const tasks = tasksRes.results ?? [];
  const dependencies = depsRes.results ?? [];
  const inspections = inspRes.results ?? [];
  const overrides = overridesRes.results ?? [];

  const dagTasks: DagTaskNode[] = tasks.map((t) => {
    let requiredInspectionTypes: string[] = [];
    if (t.required_inspection_types_json) {
      try {
        const parsed = JSON.parse(t.required_inspection_types_json) as unknown;
        if (Array.isArray(parsed)) {
          requiredInspectionTypes = parsed.filter((v): v is string => typeof v === 'string');
        }
      } catch {
        requiredInspectionTypes = [];
      }
    }
    return {
      id: t.id,
      projectId: t.project_id,
      title: t.title,
      titleKn: t.title_kn,
      status: t.status,
      isConcealedWork: t.is_concealed_work === 1,
      inspectionRequired: t.inspection_required === 1,
      requiredInspectionTypes,
      plannedStartDate: t.planned_start_date,
      plannedEndDate: t.planned_end_date,
    };
  });

  const dagEdges: DagEdge[] = dependencies.map((d) => ({
    id: d.id,
    projectId: d.project_id,
    predecessorTaskId: d.predecessor_task_id,
    successorTaskId: d.successor_task_id,
    dependencyType: d.dependency_type,
    requiresInspectionPass: d.requires_inspection_pass === 1,
  }));

  const allTasksById = new Map<string, DagTaskNode>();
  for (const t of dagTasks) allTasksById.set(t.id, t);

  const inspectionsByTaskId = new Map<string, TaskInspectionRecord[]>();
  for (const i of inspections) {
    const arr = inspectionsByTaskId.get(i.task_id) ?? [];
    arr.push({
      id: i.id,
      taskId: i.task_id,
      outcome: i.outcome,
      isSuperseded: i.is_superseded === 1,
    });
    inspectionsByTaskId.set(i.task_id, arr);
    arr[arr.length - 1]!.inspectionType = i.inspection_type;
  }

  const overridesByTaskId = new Map<string, TaskOverrideRecord[]>();
  for (const o of overrides) {
    const arr = overridesByTaskId.get(o.task_id) ?? [];
    arr.push({
      id: o.id,
      taskId: o.task_id,
      dependencyId: o.dependency_id,
      revokedAt: o.revoked_at,
    });
    overridesByTaskId.set(o.task_id, arr);
  }

  const readiness: TaskReadinessResult[] = dagTasks.map((t) =>
    computeTaskReadiness(
      t,
      allTasksById,
      dagEdges,
      inspectionsByTaskId,
      overridesByTaskId.get(t.id) ?? [],
    ),
  );

  const qtyTasks = tasks.filter((t) => t.planned_qty_milli > 0);
  const distinctUnits = new Set(
    qtyTasks.map((t) => (t.qty_unit ? t.qty_unit.trim().toLowerCase() : '')).filter(Boolean),
  );
  const hasMissingUnit = qtyTasks.some((t) => !t.qty_unit || !t.qty_unit.trim());
  const progressUnitStatus =
    qtyTasks.length === 0
      ? 'no_planned_quantities'
      : hasMissingUnit
        ? 'missing_units'
        : distinctUnits.size > 1
          ? 'incompatible_units'
          : 'compatible';

  const totalPlannedMilli =
    progressUnitStatus === 'compatible'
      ? qtyTasks.reduce((sum, t) => sum + t.planned_qty_milli, 0)
      : 0;
  const totalVerifiedMilli =
    progressUnitStatus === 'compatible'
      ? qtyTasks.reduce((sum, t) => sum + t.verified_qty_milli, 0)
      : 0;
  const totalReportedMilli =
    progressUnitStatus === 'compatible'
      ? qtyTasks.reduce((sum, t) => sum + t.reported_qty_milli, 0)
      : 0;
  const compatibleProgressBps =
    progressUnitStatus === 'compatible'
      ? calculateCompatibleTaskProgressBps(totalPlannedMilli, totalVerifiedMilli)
      : null;
  const compatibleReportedProgressBps =
    progressUnitStatus === 'compatible'
      ? calculateCompatibleTaskProgressBps(totalPlannedMilli, totalReportedMilli)
      : null;

  return {
    graphVersion: projectGraphRow?.graph_version ?? 1,
    tasks,
    dependencies,
    inspections,
    overrides,
    dagTasks,
    dagEdges,
    readiness,
    topologicalOrder: topologicalSortTasks(dagTasks, dagEdges),
    compatibleProgressBps,
    compatibleReportedProgressBps,
    progressUnitStatus,
  };
}

export async function prepareGuardedTaskMutationStatements(
  db: D1Database,
  params: {
    tenantId: string;
    userId: string;
    roleCode: string;
    requestId: string;
    task: WorkTaskRow;
    expectedVersion: number;
    expectedGraphVersion?: number;
    status?: TaskStatus;
    reportedQtyMilli?: number;
    verifiedQtyMilli?: number;
    notes?: string;
    extraBatchStatements?: D1PreparedStatement[];
  },
): Promise<{
  statements: D1PreparedStatement[];
  status: TaskStatus;
  version: number;
  updatedAt: string;
}> {
  if (params.expectedVersion !== params.task.version) {
    throw new ApiHttpError(
      409,
      'VERSION_CONFLICT',
      'Task was updated concurrently. Refresh and retry.',
    );
  }

  const targetStatus = params.status ?? params.task.status;
  if (params.status && params.status !== params.task.status) {
    assertLegalTaskTransition(params.task.status, params.status);
  }

  const state = await loadProjectGraphState(db, params.tenantId, params.task.project_id);
  if (
    params.expectedGraphVersion !== undefined &&
    params.expectedGraphVersion !== state.graphVersion
  ) {
    throw new ApiHttpError(
      409,
      'VERSION_CONFLICT',
      'Project dependency graph changed concurrently. Refresh and retry.',
    );
  }

  if (targetStatus === 'in_progress' || targetStatus === 'completed') {
    const taskReadiness = state.readiness.find((r) => r.taskId === params.task.id);
    if (
      targetStatus === 'in_progress' &&
      taskReadiness &&
      !taskReadiness.canStart &&
      params.task.status !== 'in_progress'
    ) {
      throw new ApiHttpError(
        422,
        'TASK_BLOCKED',
        taskReadiness.blockers[0]?.messageEn ?? 'Task is blocked by prerequisite dependencies.',
        {
          messageKn:
            taskReadiness.blockers[0]?.messageKn ??
            'ಹಿಂದಿನ ಕೆಲಸ ಬಾಕಿ ಇರುವುದರಿಂದ ಈ ಕೆಲಸವನ್ನು ಶುರು ಮಾಡಲು ಸಾಧ್ಯವಿಲ್ಲ.',
          details: { blockers: taskReadiness.blockers },
        },
      );
    }

    if (targetStatus === 'completed' && taskReadiness && !taskReadiness.canComplete) {
      throw new ApiHttpError(
        422,
        'TASK_COMPLETION_BLOCKED',
        taskReadiness.blockers[0]?.messageEn ??
          'This task requires prerequisites or a passed inspection before completion.',
        {
          messageKn:
            taskReadiness.blockers[0]?.messageKn ??
            'ಈ ಕೆಲಸವನ್ನು ಪೂರ್ಣಗೊಳಿಸುವ ಮೊದಲು ತಪಾಸಣೆ ಅಥವಾ ಹಿಂದಿನ ಕೆಲಸ ಪೂರ್ಣವಾಗಿರಬೇಕು.',
          details: { blockers: taskReadiness.blockers },
        },
      );
    }
  }

  const nowIso = new Date().toISOString();
  const actualCompletedAt = targetStatus === 'completed' ? nowIso : null;

  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO task_version_locks (tenant_id, task_id, task_version, locked_at)
         VALUES (?, ?, ?, ?)`,
      )
      .bind(params.tenantId, params.task.id, params.expectedVersion, nowIso),
    db
      .prepare(
        `INSERT INTO project_graph_version_locks (tenant_id, project_id, graph_version, locked_at)
         VALUES (?, ?, ?, ?)`,
      )
      .bind(params.tenantId, params.task.project_id, state.graphVersion, nowIso),
    db
      .prepare(
        `UPDATE projects
         SET graph_version = graph_version + 1, updated_at = ?
         WHERE id = ? AND tenant_id = ? AND COALESCE(graph_version, 1) = ?`,
      )
      .bind(nowIso, params.task.project_id, params.tenantId, state.graphVersion),
    db
      .prepare(
        `UPDATE work_tasks
         SET status = ?,
             reported_qty_milli = COALESCE(?, reported_qty_milli),
             verified_qty_milli = COALESCE(?, verified_qty_milli),
             notes = COALESCE(?, notes),
             actual_completed_at = COALESCE(?, actual_completed_at),
             version = version + 1,
             updated_at = ?
         WHERE id = ? AND tenant_id = ? AND version = ?`,
      )
      .bind(
        targetStatus,
        params.reportedQtyMilli ?? null,
        params.verifiedQtyMilli ?? null,
        params.notes ?? null,
        actualCompletedAt,
        nowIso,
        params.task.id,
        params.tenantId,
        params.expectedVersion,
      ),
    buildAuditInsert(db, {
      tenantId: params.tenantId,
      actorUserId: params.userId,
      actorRole: params.roleCode,
      action: 'WORK_TASK_UPDATED',
      entityType: 'work_task',
      entityId: params.task.id,
      correlationId: params.requestId,
      details: { status: targetStatus, graphVersion: state.graphVersion + 1 },
      createdAt: nowIso,
    }),
    ...(params.extraBatchStatements ?? []),
  ];

  return {
    statements,
    status: targetStatus,
    version: params.expectedVersion + 1,
    updatedAt: nowIso,
  };
}

export async function executeGuardedTaskMutation(
  db: D1Database,
  params: Parameters<typeof prepareGuardedTaskMutationStatements>[1],
): Promise<{ status: TaskStatus; version: number; updatedAt: string }> {
  const prepared = await prepareGuardedTaskMutationStatements(db, params);
  await executeAtomicBatch(db, prepared.statements);
  return { status: prepared.status, version: prepared.version, updatedAt: prepared.updatedAt };
}
