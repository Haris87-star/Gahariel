import { sha256Hex } from './crypto.js';

export interface SecurityEventInput {
  eventType: string;
  severity: 'info' | 'warn' | 'critical';
  tenantId?: string | null;
  actorUserId?: string | null;
  route: string;
  ip?: string | null;
  details?: Record<string, string | number | boolean | null>;
  createdAt?: string;
}

/**
 * Records a redacted security event to D1 without ever logging secrets, OTPs, transcripts,
 * session tokens, or private financial payloads. Fails open if logging itself errors.
 */
export async function recordSecurityEvent(
  db: D1Database | undefined,
  input: SecurityEventInput,
): Promise<void> {
  if (!db) return;
  try {
    const id = `sec_${crypto.randomUUID()}`;
    const ipHash = input.ip ? (await sha256Hex(input.ip)).slice(0, 16) : null;
    await db
      .prepare(
        `INSERT INTO security_events (
          id, event_type, severity, tenant_id, actor_user_id, route, ip_hash, details_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        input.eventType,
        input.severity,
        input.tenantId ?? null,
        input.actorUserId ?? null,
        input.route,
        ipHash,
        JSON.stringify(input.details ?? {}),
        input.createdAt ?? new Date().toISOString(),
      )
      .run();
  } catch {
    // Non-fatal observability write
  }
}

/**
 * Proportionate sliding-window rate limiter backed by auth_rate_limits.
 * Rejects with 429 RATE_LIMIT_EXCEEDED when threshold is exceeded within windowSeconds.
 */
export async function checkAndIncrementRateLimit(
  db: D1Database,
  bucketKey: string,
  maxAttempts: number,
  windowSeconds: number,
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const now = new Date();
  const nowIso = now.toISOString();
  const windowCutoffIso = new Date(now.getTime() - windowSeconds * 1000).toISOString();

  const existing = await db
    .prepare(
      `SELECT attempt_count, window_started_at, blocked_until FROM auth_rate_limits WHERE bucket_key = ?`,
    )
    .bind(bucketKey)
    .first<{ attempt_count: number; window_started_at: string; blocked_until: string | null }>();

  if (!existing || existing.window_started_at < windowCutoffIso) {
    await db
      .prepare(
        `INSERT INTO auth_rate_limits (bucket_key, attempt_count, window_started_at, blocked_until)
         VALUES (?, 1, ?, NULL)
         ON CONFLICT(bucket_key) DO UPDATE SET
           attempt_count = 1,
           window_started_at = excluded.window_started_at,
           blocked_until = NULL`,
      )
      .bind(bucketKey, nowIso)
      .run();
    return { allowed: true, retryAfterSeconds: 0 };
  }

  if (existing.blocked_until && existing.blocked_until > nowIso) {
    const retryAfter = Math.max(
      1,
      Math.ceil((Date.parse(existing.blocked_until) - now.getTime()) / 1000),
    );
    return { allowed: false, retryAfterSeconds: retryAfter };
  }

  const nextCount = existing.attempt_count + 1;
  if (nextCount > maxAttempts) {
    const blockedUntil = new Date(now.getTime() + windowSeconds * 1000).toISOString();
    await db
      .prepare(
        `UPDATE auth_rate_limits SET attempt_count = ?, blocked_until = ? WHERE bucket_key = ?`,
      )
      .bind(nextCount, blockedUntil, bucketKey)
      .run();
    return { allowed: false, retryAfterSeconds: windowSeconds };
  }

  await db
    .prepare(`UPDATE auth_rate_limits SET attempt_count = ? WHERE bucket_key = ?`)
    .bind(nextCount, bucketKey)
    .run();
  return { allowed: true, retryAfterSeconds: 0 };
}
