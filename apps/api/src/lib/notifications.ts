export interface NotifyRecipientParams {
  db: D1Database;
  tenantId: string;
  userId: string;
  projectId?: string | null;
  eventKey: string;
  title: string;
  titleKn: string;
  body: string;
  bodyKn: string;
  entityType?: string | null;
  entityId?: string | null;
  params?: Record<string, string | number | null>;
  dedupKey?: string | null;
  createdAt?: string;
}

/**
 * Inserts a tenant/user-scoped notification with optional deduplication key so
 * idempotent retries never produce duplicate inbox alerts.
 */
export function buildNotificationInsert(input: NotifyRecipientParams): D1PreparedStatement {
  const nowIso = input.createdAt ?? new Date().toISOString();
  return input.db
    .prepare(
      `INSERT OR IGNORE INTO notifications
       (id, tenant_id, user_id, project_id, event_key, title, title_kn, body, body_kn,
        entity_type, entity_id, params_json, dedup_key, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)`,
    )
    .bind(
      `ntf_${crypto.randomUUID()}`,
      input.tenantId,
      input.userId,
      input.projectId ?? null,
      input.eventKey,
      input.title,
      input.titleKn,
      input.body,
      input.bodyKn,
      input.entityType ?? null,
      input.entityId ?? null,
      input.params ? JSON.stringify(input.params) : null,
      input.dedupKey ?? null,
      nowIso,
    );
}

/**
 * Resolves active contractor owners & managers in a tenant for targeted notifications.
 */
export async function listTenantManagerUserIds(
  db: D1Database,
  tenantId: string,
): Promise<string[]> {
  const rows = await db
    .prepare(
      `SELECT DISTINCT user_id FROM tenant_memberships
       WHERE tenant_id = ?1 AND status = 'active' AND role_code IN ('contractor_owner','contractor_manager')`,
    )
    .bind(tenantId)
    .all<{ user_id: string }>();
  return (rows.results ?? []).map((r) => r.user_id);
}

/**
 * Resolves active customer user IDs explicitly holding active project membership.
 */
export async function listProjectCustomerUserIds(
  db: D1Database,
  tenantId: string,
  projectId: string,
): Promise<string[]> {
  const rows = await db
    .prepare(
      `SELECT DISTINCT user_id FROM project_memberships
       WHERE tenant_id = ?1 AND project_id = ?2 AND project_role = 'customer' AND status = 'active'`,
    )
    .bind(tenantId, projectId)
    .all<{ user_id: string }>();
  return (rows.results ?? []).map((r) => r.user_id);
}
