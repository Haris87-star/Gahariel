import Dexie, { type Table } from 'dexie';
import type { OfflineSyncOp } from '@gahariel/schemas';

export type OfflineQueueStatus =
  | 'draft'
  | 'awaiting_confirmation'
  | 'queued'
  | 'syncing'
  | 'synced'
  | 'conflict'
  | 'auth_required'
  | 'revoked_or_expired'
  | 'retry'
  | 'permanent_rejection'
  | 'cancelled';

export interface OutboxMutationRecord {
  localId?: number;
  clientMutationId: string;
  userId: string;
  tenantId: string;
  projectId: string;
  operation: OfflineSyncOp;
  schemaVersion: number;
  businessDate: string;
  expectedVersion?: number;
  dependsOnMutationId?: string;
  confirmedByUser: boolean;
  payload: Record<string, unknown>;
  status: OfflineQueueStatus;
  attemptCount: number;
  nextRetryAt: string | null;
  lastError: string | null;
  serverId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CachedReadModelRecord {
  key: string;
  tenantId: string;
  kind: 'projects' | 'workers' | 'suppliers' | 'contracts';
  dataJson: string;
  cachedAt: string;
}

class GaharielOfflineDb extends Dexie {
  outboxMutations!: Table<OutboxMutationRecord, number>;
  cachedReadModels!: Table<CachedReadModelRecord, string>;

  constructor(dbName: string) {
    super(dbName);
    this.version(1).stores({
      outboxMutations:
        '++localId, &clientMutationId, [tenantId+status], [userId+tenantId], createdAt',
      cachedReadModels: '&key, [tenantId+kind], cachedAt',
    });
  }
}

const dbInstances = new Map<string, GaharielOfflineDb>();

async function shortPartitionHash(userId: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(userId));
    return Array.from(new Uint8Array(buf))
      .slice(0, 8)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return userId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16) || 'default';
}

export async function openUserOfflineDb(userId: string): Promise<GaharielOfflineDb> {
  const hash = await shortPartitionHash(userId);
  const dbName = `nirmaan_nexus_v1_${hash}`;
  let db = dbInstances.get(dbName);
  if (!db) {
    db = new GaharielOfflineDb(dbName);
    dbInstances.set(dbName, db);
  }
  return db;
}

export async function enqueueOfflineMutation(
  input: Omit<
    OutboxMutationRecord,
    | 'localId'
    | 'attemptCount'
    | 'nextRetryAt'
    | 'lastError'
    | 'serverId'
    | 'createdAt'
    | 'updatedAt'
  >,
): Promise<OutboxMutationRecord> {
  const db = await openUserOfflineDb(input.userId);
  const nowIso = new Date().toISOString();
  const record: OutboxMutationRecord = {
    ...input,
    attemptCount: 0,
    nextRetryAt: null,
    lastError: null,
    serverId: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  const localId = await db.outboxMutations.add(record);
  return { ...record, localId };
}

export async function listPendingOutboxMutations(
  userId: string,
  tenantId: string,
): Promise<OutboxMutationRecord[]> {
  const db = await openUserOfflineDb(userId);
  const rows = await db.outboxMutations
    .where('[userId+tenantId]')
    .equals([userId, tenantId])
    .toArray();
  return rows.filter(
    (r) =>
      r.status === 'queued' ||
      r.status === 'retry' ||
      r.status === 'syncing' ||
      r.status === 'conflict' ||
      r.status === 'draft' ||
      r.status === 'awaiting_confirmation',
  );
}

export async function listAllOutboxMutations(
  userId: string,
  tenantId: string,
): Promise<OutboxMutationRecord[]> {
  const db = await openUserOfflineDb(userId);
  const rows = await db.outboxMutations
    .where('[userId+tenantId]')
    .equals([userId, tenantId])
    .toArray();
  return rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function confirmOutboxMutation(userId: string, localId: number): Promise<void> {
  const db = await openUserOfflineDb(userId);
  await db.outboxMutations.update(localId, {
    status: 'queued',
    updatedAt: new Date().toISOString(),
  });
}

export async function discardOutboxMutation(userId: string, localId: number): Promise<void> {
  const db = await openUserOfflineDb(userId);
  await db.outboxMutations.update(localId, {
    status: 'cancelled',
    updatedAt: new Date().toISOString(),
  });
}

export function isOfflineNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (err instanceof TypeError) return true;
  const msg = err instanceof Error ? err.message.toLowerCase() : '';
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed')
  );
}

export async function recoverStuckSyncingMutations(userId: string): Promise<number> {
  const db = await openUserOfflineDb(userId);
  const cutoffIso = new Date(Date.now() - 60_000).toISOString();
  const stuck = await db.outboxMutations
    .filter((r) => r.status === 'syncing' && r.updatedAt < cutoffIso)
    .toArray();
  const nowIso = new Date().toISOString();
  for (const row of stuck) {
    if (row.localId !== undefined) {
      await db.outboxMutations.update(row.localId, { status: 'queued', updatedAt: nowIso });
    }
  }
  return stuck.length;
}

export function computeBoundedBackoffMs(
  attemptCount: number,
  retryAfterHeader?: string | null,
): number {
  if (retryAfterHeader) {
    const secs = Number(retryAfterHeader);
    if (Number.isFinite(secs) && secs > 0) {
      return Math.min(secs * 1000, 300_000);
    }
  }
  const schedule = [5_000, 15_000, 45_000, 120_000, 300_000];
  const base = schedule[Math.min(attemptCount, schedule.length - 1)] ?? 300_000;
  const jitter = Math.floor(Math.random() * 1000);
  return base + jitter;
}

export async function syncOutboxBatch(params: {
  userId: string;
  tenantId: string;
  csrfToken: string;
}): Promise<{ synced: number; conflicts: number; failed: number }> {
  const db = await openUserOfflineDb(params.userId);
  await recoverStuckSyncingMutations(params.userId);
  const nowIso = new Date().toISOString();

  const candidates = (
    await db.outboxMutations
      .where('[userId+tenantId]')
      .equals([params.userId, params.tenantId])
      .toArray()
  )
    .filter(
      (r) =>
        r.confirmedByUser &&
        (r.status === 'queued' ||
          (r.status === 'retry' && (!r.nextRetryAt || r.nextRetryAt <= nowIso))),
    )
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .slice(0, 20);

  if (candidates.length === 0) {
    return { synced: 0, conflicts: 0, failed: 0 };
  }

  for (const c of candidates) {
    if (c.localId !== undefined) {
      await db.outboxMutations.update(c.localId, { status: 'syncing', updatedAt: nowIso });
    }
  }

  const res = await fetch('/api/v1/sync/batch', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRF-Token': params.csrfToken,
    },
    body: JSON.stringify({
      items: candidates.map((c) => ({
        clientMutationId: c.clientMutationId,
        projectId: c.projectId,
        operation: c.operation,
        schemaVersion: c.schemaVersion,
        businessDate: c.businessDate,
        ...(c.expectedVersion !== undefined ? { expectedVersion: c.expectedVersion } : {}),
        ...(c.dependsOnMutationId ? { dependsOnMutationId: c.dependsOnMutationId } : {}),
        confirmedByUser: true,
        payload: c.payload,
      })),
    }),
  });

  if (res.status === 401) {
    for (const c of candidates) {
      if (c.localId !== undefined) {
        await db.outboxMutations.update(c.localId, {
          status: 'auth_required',
          lastError: 'Session expired. Sign in again to sync.',
          updatedAt: new Date().toISOString(),
        });
      }
    }
    return { synced: 0, conflicts: 0, failed: candidates.length };
  }

  if (res.status === 403) {
    for (const c of candidates) {
      if (c.localId !== undefined) {
        await db.outboxMutations.update(c.localId, {
          status: 'revoked_or_expired',
          lastError: 'Workspace access or subscription entitlement is inactive.',
          updatedAt: new Date().toISOString(),
        });
      }
    }
    return { synced: 0, conflicts: 0, failed: candidates.length };
  }

  if (!res.ok) {
    const retryAfter = res.headers.get('Retry-After');
    for (const c of candidates) {
      if (c.localId !== undefined) {
        const nextAttempt = c.attemptCount + 1;
        await db.outboxMutations.update(c.localId, {
          status: nextAttempt >= 10 ? 'permanent_rejection' : 'retry',
          attemptCount: nextAttempt,
          nextRetryAt: new Date(
            Date.now() + computeBoundedBackoffMs(nextAttempt, retryAfter),
          ).toISOString(),
          lastError: `HTTP ${String(res.status)}`,
          updatedAt: new Date().toISOString(),
        });
      }
    }
    return { synced: 0, conflicts: 0, failed: candidates.length };
  }

  const json = (await res.json()) as {
    data: {
      results: Array<{
        clientMutationId: string;
        status: 'synced' | 'conflict' | 'permanent_rejected' | 'blocked_by_dependency';
        serverId: string | null;
        errorCode: string | null;
        message: string;
      }>;
    };
  };

  let synced = 0;
  let conflicts = 0;
  let failed = 0;

  for (const r of json.data.results) {
    const match = candidates.find((c) => c.clientMutationId === r.clientMutationId);
    if (!match || match.localId === undefined) continue;
    if (r.status === 'synced') {
      synced += 1;
      await db.outboxMutations.update(match.localId, {
        status: 'synced',
        serverId: r.serverId,
        lastError: null,
        updatedAt: new Date().toISOString(),
      });
    } else if (r.status === 'conflict') {
      conflicts += 1;
      await db.outboxMutations.update(match.localId, {
        status: 'conflict',
        lastError: r.message,
        updatedAt: new Date().toISOString(),
      });
    } else {
      failed += 1;
      await db.outboxMutations.update(match.localId, {
        status: 'permanent_rejection',
        lastError: r.message,
        updatedAt: new Date().toISOString(),
      });
    }
  }

  return { synced, conflicts, failed };
}

export async function clearAllOfflineOutboxDatabases(userId?: string): Promise<void> {
  for (const [name, instance] of dbInstances.entries()) {
    try {
      instance.close();
    } catch {
      // Ignore
    }
    await Dexie.delete(name).catch(() => undefined);
  }
  dbInstances.clear();
  if (userId) {
    const hash = await shortPartitionHash(userId);
    await Dexie.delete(`nirmaan_nexus_v1_${hash}`).catch(() => undefined);
  }
  if (typeof indexedDB !== 'undefined' && typeof indexedDB.databases === 'function') {
    try {
      const dbs = await indexedDB.databases();
      for (const d of dbs) {
        if (d.name && d.name.startsWith('nirmaan_nexus_')) {
          await Dexie.delete(d.name).catch(() => undefined);
        }
      }
    } catch {
      // Ignore unsupported indexedDB.databases()
    }
  }
}
