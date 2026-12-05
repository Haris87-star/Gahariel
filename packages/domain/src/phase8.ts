import type { DependencyType, InspectionOutcome, TaskStatus } from '@gahariel/schemas';
import { DomainRuleError } from './phase3.js';

export const MAX_PROJECT_TASKS = 500;
export const MAX_PROJECT_DEPENDENCIES = 2_000;

export interface DagTaskNode {
  id: string;
  projectId: string;
  title: string;
  titleKn?: string | null;
  status: TaskStatus;
  isConcealedWork: boolean;
  inspectionRequired: boolean;
  requiredInspectionTypes?: readonly string[];
  plannedStartDate?: string | null;
  plannedEndDate?: string | null;
}

export interface DagEdge {
  id: string;
  projectId: string;
  predecessorTaskId: string;
  successorTaskId: string;
  dependencyType: DependencyType;
  requiresInspectionPass: boolean;
}

export interface TaskInspectionRecord {
  id: string;
  taskId: string;
  inspectionType?: string;
  outcome: InspectionOutcome;
  isSuperseded: boolean;
}

export interface TaskOverrideRecord {
  id: string;
  taskId: string;
  dependencyId?: string | null;
  revokedAt?: string | null;
}

export type ReadinessState =
  | 'ready_to_start'
  | 'ready_to_continue'
  | 'waiting_for_predecessor'
  | 'waiting_for_inspection'
  | 'failed_inspection'
  | 'conditional_inspection'
  | 'explicitly_paused'
  | 'cancelled_dependency_review'
  | 'authorized_override'
  | 'completed'
  | 'cancelled';

export interface TaskBlockerReason {
  code:
    | 'PREDECESSOR_NOT_COMPLETED'
    | 'PREDECESSOR_NOT_STARTED'
    | 'PREDECESSOR_CANCELLED'
    | 'INSPECTION_PENDING'
    | 'INSPECTION_FAILED'
    | 'INSPECTION_CONDITIONAL'
    | 'TASK_PAUSED';
  relatedTaskId?: string;
  messageEn: string;
  messageKn: string;
}

export interface TaskReadinessResult {
  taskId: string;
  readiness: ReadinessState;
  canStart: boolean;
  canComplete: boolean;
  blockers: TaskBlockerReason[];
}

export const ALLOWED_TASK_TRANSITIONS: Record<TaskStatus, readonly TaskStatus[]> = {
  pending: ['in_progress', 'blocked', 'cancelled'],
  blocked: ['pending', 'in_progress', 'cancelled'],
  in_progress: ['awaiting_inspection', 'completed', 'blocked', 'cancelled'],
  awaiting_inspection: ['completed', 'in_progress', 'blocked', 'cancelled'],
  completed: ['in_progress'], // Reopening requires explicit status change
  cancelled: ['pending'],
};

export function assertLegalTaskTransition(from: TaskStatus, to: TaskStatus): void {
  if (from === to) return;
  const allowed = ALLOWED_TASK_TRANSITIONS[from];
  if (!allowed.includes(to)) {
    throw new DomainRuleError(
      'ILLEGAL_TASK_TRANSITION',
      `Task cannot transition directly from ${from} to ${to}.`,
    );
  }
}

/**
 * Iterative bounded cycle detection (Kahn / BFS reachability) — never recurses deeply.
 * Returns true if adding candidate (predecessor -> successor) creates a cycle.
 */
export function wouldCreateDependencyCycle(
  existingEdges: readonly Pick<DagEdge, 'predecessorTaskId' | 'successorTaskId'>[],
  candidatePredecessorId: string,
  candidateSuccessorId: string,
): boolean {
  if (candidatePredecessorId === candidateSuccessorId) return true;

  const adj = new Map<string, string[]>();
  for (const e of existingEdges) {
    let list = adj.get(e.predecessorTaskId);
    if (!list) {
      list = [];
      adj.set(e.predecessorTaskId, list);
    }
    list.push(e.successorTaskId);
  }

  // If candidatePredecessorId is reachable from candidateSuccessorId, adding pred -> succ forms a cycle
  const visited = new Set<string>();
  const queue: string[] = [candidateSuccessorId];
  let head = 0;

  while (head < queue.length) {
    const current = queue[head++]!;
    if (current === candidatePredecessorId) return true;
    if (visited.has(current)) continue;
    visited.add(current);
    const nexts = adj.get(current);
    if (nexts) {
      for (const n of nexts) {
        if (!visited.has(n)) queue.push(n);
      }
    }
  }
  return false;
}

/**
 * Computes deterministic topological order (Kahn's algorithm) for acyclic project tasks.
 * Throws DomainRuleError('DEPENDENCY_CYCLE_DETECTED') if a cycle exists.
 */
export function topologicalSortTasks(
  tasks: readonly DagTaskNode[],
  edges: readonly DagEdge[],
): string[] {
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const t of tasks) {
    inDegree.set(t.id, 0);
    adj.set(t.id, []);
  }
  for (const e of edges) {
    if (!inDegree.has(e.predecessorTaskId) || !inDegree.has(e.successorTaskId)) continue;
    adj.get(e.predecessorTaskId)!.push(e.successorTaskId);
    inDegree.set(e.successorTaskId, (inDegree.get(e.successorTaskId) ?? 0) + 1);
  }

  const queue: string[] = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(id);
  }
  queue.sort();

  const order: string[] = [];
  let head = 0;
  while (head < queue.length) {
    const curr = queue[head++]!;
    order.push(curr);
    for (const nxt of adj.get(curr) ?? []) {
      const nextDeg = (inDegree.get(nxt) ?? 0) - 1;
      inDegree.set(nxt, nextDeg);
      if (nextDeg === 0) queue.push(nxt);
    }
  }

  if (order.length !== tasks.length) {
    throw new DomainRuleError(
      'DEPENDENCY_CYCLE_DETECTED',
      'Task dependency graph contains a cycle.',
    );
  }
  return order;
}

/**
 * Evaluates authoritative task readiness and plain-language EN/KN blockers.
 * Concealed-work inspection gates override timing rules; conditional/failed inspections never pass.
 */
export function computeTaskReadiness(
  task: DagTaskNode,
  allTasksById: ReadonlyMap<string, DagTaskNode>,
  incomingEdges: readonly DagEdge[],
  inspectionsByTaskId: ReadonlyMap<string, readonly TaskInspectionRecord[]>,
  activeOverridesForTask: readonly TaskOverrideRecord[],
): TaskReadinessResult {
  if (task.status === 'completed') {
    return {
      taskId: task.id,
      readiness: 'completed',
      canStart: false,
      canComplete: false,
      blockers: [],
    };
  }
  if (task.status === 'cancelled') {
    return {
      taskId: task.id,
      readiness: 'cancelled',
      canStart: false,
      canComplete: false,
      blockers: [],
    };
  }

  const blockers: TaskBlockerReason[] = [];
  let hasStartBlocker = false;
  let hasCompleteBlocker = false;
  let hasCancelledDep = false;

  const activeOverrideDepIds = new Set(
    activeOverridesForTask
      .filter((o) => !o.revokedAt && o.dependencyId)
      .map((o) => o.dependencyId!),
  );
  const hasTaskWideOverride = activeOverridesForTask.some((o) => !o.revokedAt && !o.dependencyId);

  for (const edge of incomingEdges) {
    if (edge.successorTaskId !== task.id) continue;
    const pred = allTasksById.get(edge.predecessorTaskId);
    if (!pred) {
      hasStartBlocker = true;
      hasCompleteBlocker = true;
      blockers.push({
        code: 'PREDECESSOR_NOT_COMPLETED',
        relatedTaskId: edge.predecessorTaskId,
        messageEn: `${task.title} is blocked because prerequisite record "${edge.predecessorTaskId}" is missing.`,
        messageKn: `ಹಿಂದಿನ ಕೆಲಸದ ದಾಖಲೆ ಲಭ್ಯವಿಲ್ಲದ ಕಾರಣ "${task.titleKn ?? task.title}" ತಡೆಯಲ್ಪಟ್ಟಿದೆ.`,
      });
      continue;
    }

    const overridden = hasTaskWideOverride || activeOverrideDepIds.has(edge.id);

    if (pred.status === 'cancelled') {
      hasCancelledDep = true;
      hasStartBlocker = true;
      hasCompleteBlocker = true;
      blockers.push({
        code: 'PREDECESSOR_CANCELLED',
        relatedTaskId: pred.id,
        messageEn: `${task.title} needs review because prerequisite "${pred.title}" was cancelled.`,
        messageKn: `"${pred.titleKn ?? pred.title}" ರದ್ದಾಗಿರುವುದರಿಂದ "${task.titleKn ?? task.title}" ಪರಿಶೀಲನೆ ಅಗತ್ಯವಿದೆ.`,
      });
      continue;
    }

    const isSafetyCriticalDep =
      edge.requiresInspectionPass || pred.isConcealedWork || pred.inspectionRequired;

    if (!overridden || isSafetyCriticalDep) {
      if ((edge.dependencyType === 'FS' || isSafetyCriticalDep) && pred.status !== 'completed') {
        hasStartBlocker = true;
        hasCompleteBlocker = true;
        blockers.push({
          code: 'PREDECESSOR_NOT_COMPLETED',
          relatedTaskId: pred.id,
          messageEn: `${task.title} is waiting for "${pred.title}" to finish.`,
          messageKn: `"${pred.titleKn ?? pred.title}" ಪೂರ್ಣಗೊಳ್ಳುವವರೆಗೆ "${task.titleKn ?? task.title}" ಕಾಯುತ್ತಿದೆ.`,
        });
      } else if (
        edge.dependencyType === 'SS' &&
        pred.status !== 'in_progress' &&
        pred.status !== 'awaiting_inspection' &&
        pred.status !== 'completed'
      ) {
        hasStartBlocker = true;
        blockers.push({
          code: 'PREDECESSOR_NOT_STARTED',
          relatedTaskId: pred.id,
          messageEn: `${task.title} cannot start until "${pred.title}" has started.`,
          messageKn: `"${pred.titleKn ?? pred.title}" ಪ್ರಾರಂಭವಾಗುವವರೆಗೆ "${task.titleKn ?? task.title}" ಶುರು ಮಾಡಲು ಸಾಧ್ಯವಿಲ್ಲ.`,
        });
      } else if (edge.dependencyType === 'FF' && pred.status !== 'completed') {
        hasCompleteBlocker = true;
        blockers.push({
          code: 'PREDECESSOR_NOT_COMPLETED',
          relatedTaskId: pred.id,
          messageEn: `${task.title} cannot be completed until "${pred.title}" is completed.`,
          messageKn: `"${pred.titleKn ?? pred.title}" ಪೂರ್ಣಗೊಳ್ಳುವವರೆಗೆ "${task.titleKn ?? task.title}" ಮುಗಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ.`,
        });
      }
    }

    // Concealed-work / required inspection lock on predecessor (NEVER bypassable by workflow override)
    if (isSafetyCriticalDep) {
      const predInspections = (inspectionsByTaskId.get(pred.id) ?? []).filter(
        (ins) => !ins.isSuperseded,
      );
      const hasFailed = predInspections.some((ins) => ins.outcome === 'failed');
      const hasConditional = predInspections.some((ins) => ins.outcome === 'conditional');
      const predRequiredTypes = pred.requiredInspectionTypes ?? [];
      const hasPassed =
        predRequiredTypes.length > 0
          ? predRequiredTypes.every((cat) =>
              predInspections.some(
                (ins) => (ins.inspectionType ?? 'general') === cat && ins.outcome === 'passed',
              ),
            )
          : predInspections.some((ins) => ins.outcome === 'passed');

      if (hasFailed) {
        hasStartBlocker = true;
        hasCompleteBlocker = true;
        blockers.push({
          code: 'INSPECTION_FAILED',
          relatedTaskId: pred.id,
          messageEn: `${task.title} is blocked because "${pred.title}" failed inspection.`,
          messageKn: `"${pred.titleKn ?? pred.title}" ಪರಿಶೀಲನೆ ವಿಫಲವಾದ್ದರಿಂದ "${task.titleKn ?? task.title}" ತಡೆಯಲ್ಪಟ್ಟಿದೆ.`,
        });
      } else if (hasConditional) {
        hasStartBlocker = true;
        hasCompleteBlocker = true;
        blockers.push({
          code: 'INSPECTION_CONDITIONAL',
          relatedTaskId: pred.id,
          messageEn: `${task.title} is blocked because "${pred.title}" has a conditional inspection.`,
          messageKn: `"${pred.titleKn ?? pred.title}" ಷರತ್ತುಬದ್ಧ ಪರಿಶೀಲನೆಯಲ್ಲಿರುವುದರಿಂದ "${task.titleKn ?? task.title}" ತಡೆಯಲ್ಪಟ್ಟಿದೆ.`,
        });
      } else if (!hasPassed) {
        hasStartBlocker = true;
        hasCompleteBlocker = true;
        blockers.push({
          code: 'INSPECTION_PENDING',
          relatedTaskId: pred.id,
          messageEn: `${task.title} is blocked because "${pred.title}" inspection is pending.`,
          messageKn: `"${pred.titleKn ?? pred.title}" ಪರಿಶೀಲನೆ ಬಾಕಿ ಇರುವುದರಿಂದ "${task.titleKn ?? task.title}" ತಡೆಯಲ್ಪಟ್ಟಿದೆ.`,
        });
      }
    }
  }

  // Own task inspection gate before completion (all active/required inspection categories must pass)
  if (task.isConcealedWork || task.inspectionRequired) {
    const ownActive = (inspectionsByTaskId.get(task.id) ?? []).filter((i) => !i.isSuperseded);
    const requiredTypes = new Set<string>(task.requiredInspectionTypes ?? []);
    for (const i of ownActive) {
      if (i.inspectionType) requiredTypes.add(i.inspectionType);
    }

    const hasFailed = ownActive.some((i) => i.outcome === 'failed');
    const hasConditional = ownActive.some((i) => i.outcome === 'conditional');
    const missingCategory =
      requiredTypes.size > 0
        ? Array.from(requiredTypes).some(
            (cat) =>
              !ownActive.some(
                (i) => (i.inspectionType ?? 'general') === cat && i.outcome === 'passed',
              ),
          )
        : !ownActive.some((i) => i.outcome === 'passed');

    if (hasFailed || hasConditional || missingCategory) {
      hasCompleteBlocker = true;
      blockers.push({
        code: hasFailed
          ? 'INSPECTION_FAILED'
          : hasConditional
            ? 'INSPECTION_CONDITIONAL'
            : 'INSPECTION_PENDING',
        relatedTaskId: task.id,
        messageEn: `${task.title} requires a passed inspection before completion.`,
        messageKn: `"${task.titleKn ?? task.title}" ಪೂರ್ಣಗೊಳಿಸಲು ಅಂಗೀಕೃತ ಪರಿಶೀಲನೆ ಅಗತ್ಯವಿದೆ.`,
      });
    }
  }

  if (task.status === 'blocked' && blockers.length === 0) {
    hasStartBlocker = true;
    blockers.push({
      code: 'TASK_PAUSED',
      messageEn: `${task.title} is explicitly paused.`,
      messageKn: `"${task.titleKn ?? task.title}" ತಾತ್ಕಾಲಿಕವಾಗಿ ನಿಲ್ಲಿಸಲಾಗಿದೆ.`,
    });
  }

  let readiness: ReadinessState;
  if (hasCancelledDep) readiness = 'cancelled_dependency_review';
  else if (blockers.some((b) => b.code === 'INSPECTION_FAILED')) readiness = 'failed_inspection';
  else if (blockers.some((b) => b.code === 'INSPECTION_CONDITIONAL'))
    readiness = 'conditional_inspection';
  else if (blockers.some((b) => b.code === 'INSPECTION_PENDING'))
    readiness = 'waiting_for_inspection';
  else if (
    blockers.some(
      (b) => b.code === 'PREDECESSOR_NOT_COMPLETED' || b.code === 'PREDECESSOR_NOT_STARTED',
    )
  ) {
    readiness = 'waiting_for_predecessor';
  } else if (task.status === 'blocked') readiness = 'explicitly_paused';
  else if (activeOverridesForTask.some((o) => !o.revokedAt)) readiness = 'authorized_override';
  else if (task.status === 'in_progress' || task.status === 'awaiting_inspection')
    readiness = 'ready_to_continue';
  else readiness = 'ready_to_start';

  return {
    taskId: task.id,
    readiness,
    canStart: !hasStartBlocker && (task.status === 'pending' || task.status === 'blocked'),
    canComplete:
      !hasCompleteBlocker &&
      (task.status === 'in_progress' || task.status === 'awaiting_inspection'),
    blockers,
  };
}

/**
 * Calculates compatible-unit daily progress percentage (integer bps 0..10000).
 * Returns null if units are missing or incompatible rather than fabricating a fake %.
 */
export function calculateCompatibleTaskProgressBps(
  plannedQtyMilli: number,
  completedQtyMilli: number,
): number | null {
  if (plannedQtyMilli <= 0) return null;
  const clamped = Math.min(plannedQtyMilli, Math.max(0, completedQtyMilli));
  return Math.round((clamped * 10_000) / plannedQtyMilli);
}
