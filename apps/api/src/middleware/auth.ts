import type { MiddlewareHandler } from 'hono';
import type { MembershipSummary, TenantRole, UserProfile } from '@gahariel/schemas';
import { getSessionCookieName, parseCookieHeader } from '../lib/cookies.js';
import { constantTimeEqual, sha256Hex } from '../lib/crypto.js';
import { ApiHttpError, requireDb } from '../lib/d1.js';
import { assertTenantWriteEntitled } from '../lib/entitlement-service.js';
import type { AppEnv, SessionContext } from '../types.js';

export const SESSION_ABSOLUTE_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days
export const SESSION_IDLE_TTL_SECONDS = 4 * 60 * 60; // 4 hours
export const RECENT_AUTH_MAX_AGE_SECONDS = 15 * 60; // 15 minutes

interface SessionUserRow {
  session_id: string;
  user_id: string;
  active_tenant_id: string | null;
  auth_method: SessionContext['authMethod'];
  recent_auth_at: string;
  idle_expires_at: string;
  expires_at: string;
  csrf_secret_hash: string;
  email: string | null;
  phone_e164: string | null;
  display_name: string;
  preferred_locale: 'kn' | 'en';
  high_contrast_pref: number;
  user_status: UserProfile['status'];
  is_platform_admin: number;
}

interface MembershipRow {
  tenant_id: string;
  tenant_name: string;
  tenant_slug: string;
  tenant_status: 'active' | 'suspended' | 'pending_deletion';
  role_code: TenantRole;
  trade_type: string | null;
}

export async function loadSessionContext(
  db: D1Database,
  rawToken: string,
): Promise<{
  user: UserProfile;
  session: SessionContext;
  memberships: MembershipSummary[];
  activeMembership: MembershipSummary | null;
} | null> {
  const tokenHash = await sha256Hex(rawToken);
  const nowIso = new Date().toISOString();

  const row = await db
    .prepare(
      `SELECT
         s.id AS session_id,
         s.user_id,
         s.active_tenant_id,
         s.auth_method,
         s.recent_auth_at,
         s.idle_expires_at,
         s.expires_at,
         s.csrf_secret_hash,
         u.email,
         u.phone_e164,
         u.display_name,
         u.preferred_locale,
         u.high_contrast_pref,
         u.status AS user_status,
         u.is_platform_admin
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?1
         AND s.revoked_at IS NULL
         AND s.expires_at > ?2
         AND s.idle_expires_at > ?2`,
    )
    .bind(tokenHash, nowIso)
    .first<SessionUserRow>();

  if (!row) {
    return null;
  }

  if (row.user_status !== 'active') {
    return null;
  }

  const membershipRes = await db
    .prepare(
      `SELECT
         tm.tenant_id,
         t.name AS tenant_name,
         t.slug AS tenant_slug,
         t.status AS tenant_status,
         tm.role_code,
         tm.trade_type
       FROM tenant_memberships tm
       JOIN tenants t ON t.id = tm.tenant_id
       WHERE tm.user_id = ?1
         AND tm.status = 'active'
       ORDER BY tm.joined_at ASC`,
    )
    .bind(row.user_id)
    .all<MembershipRow>();

  const memberships: MembershipSummary[] = (membershipRes.results ?? []).map((m) => ({
    tenantId: m.tenant_id,
    tenantName: m.tenant_name,
    tenantSlug: m.tenant_slug,
    tenantStatus: m.tenant_status,
    roleCode: m.role_code,
    tradeType: m.trade_type,
  }));

  const activeMembership = memberships.find((m) => m.tenantId === row.active_tenant_id) ?? null;

  // Slide idle timeout cleanly
  const nextIdleExpiresAt = new Date(Date.now() + SESSION_IDLE_TTL_SECONDS * 1000).toISOString();
  await db
    .prepare(`UPDATE sessions SET idle_expires_at = ?1 WHERE id = ?2`)
    .bind(nextIdleExpiresAt, row.session_id)
    .run();

  return {
    user: {
      id: row.user_id,
      email: row.email,
      phoneE164: row.phone_e164,
      displayName: row.display_name,
      preferredLocale: row.preferred_locale,
      highContrastPref: row.high_contrast_pref === 1,
      status: row.user_status,
      isPlatformAdmin: row.is_platform_admin === 1,
    },
    session: {
      id: row.session_id,
      userId: row.user_id,
      activeTenantId: row.active_tenant_id,
      authMethod: row.auth_method,
      recentAuthAt: row.recent_auth_at,
      idleExpiresAt: nextIdleExpiresAt,
      expiresAt: row.expires_at,
      csrfSecretHash: row.csrf_secret_hash,
    },
    memberships,
    activeMembership,
  };
}

export const attachOptionalSession: MiddlewareHandler<AppEnv> = async (c, next) => {
  const db = c.env?.DB;
  if (db) {
    const cookieName = getSessionCookieName(c.env);
    const rawToken = parseCookieHeader(c.req.header('cookie'), cookieName);
    if (rawToken) {
      const loaded = await loadSessionContext(db, rawToken);
      if (loaded) {
        c.set('user', loaded.user);
        c.set('session', loaded.session);
        c.set('memberships', loaded.memberships);
        c.set('activeMembership', loaded.activeMembership);
      }
    }
  }
  await next();
};

export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.header('Cache-Control', 'no-store, private');
  requireDb(c.env?.DB);
  const user = c.get('user');
  const session = c.get('session');
  if (!user || !session) {
    throw new ApiHttpError(401, 'UNAUTHENTICATED', 'Authentication is required.');
  }
  await next();
};

function isPrivateDevHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (lower === 'localhost' || lower === '127.0.0.1' || lower === '::1' || lower === '[::1]') {
    return true;
  }
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  if (a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

export const requireCsrf: MiddlewareHandler<AppEnv> = async (c, next) => {
  const method = c.req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    await next();
    return;
  }

  const session = c.get('session');
  if (!session) {
    throw new ApiHttpError(401, 'UNAUTHENTICATED', 'Authentication is required.', {
      messageKn: 'ದಯವಿಟ್ಟು ಮೊದಲು ಲಾಗಿನ್ ಮಾಡಿ.',
    });
  }

  const origin = c.req.header('origin');
  const expectedOrigin = c.env?.EXPECTED_ORIGIN ?? 'http://127.0.0.1:5173';
  const allowedOrigin = c.env?.ALLOWED_ORIGIN ?? expectedOrigin;
  const isHostedEnv = c.env?.APP_ENV === 'staging' || c.env?.APP_ENV === 'production';

  let allowedLocalDevSameOrigin = false;
  if (!isHostedEnv && origin) {
    try {
      const reqUrl = new URL(c.req.url);
      if (origin === reqUrl.origin && isPrivateDevHost(reqUrl.hostname)) {
        allowedLocalDevSameOrigin = true;
      }
    } catch {
      allowedLocalDevSameOrigin = false;
    }
  }

  if (
    origin &&
    origin !== expectedOrigin &&
    origin !== allowedOrigin &&
    !allowedLocalDevSameOrigin &&
    (isHostedEnv || origin !== 'http://localhost:5173')
  ) {
    throw new ApiHttpError(403, 'CSRF_ORIGIN_MISMATCH', 'Cross-origin request rejected.', {
      messageKn: 'ಅನಧಿಕೃತ ಮೂಲದಿಂದ ಬಂದ ವಿನಂತಿಯನ್ನು ತಿರಸ್ಕರಿಸಲಾಗಿದೆ.',
    });
  }

  const csrfToken = c.req.header('x-csrf-token');
  if (!csrfToken) {
    throw new ApiHttpError(403, 'CSRF_TOKEN_MISSING', 'Missing CSRF protection token.', {
      messageKn: 'ಭದ್ರತಾ ಟೋಕನ್ ಕಾಣುತ್ತಿಲ್ಲ. ದಯವಿಟ್ಟು ಪುಟವನ್ನು ಮರುಲೋಡ್ ಮಾಡಿ.',
    });
  }

  const expectedCsrfToken = await sha256Hex(`${session.id}:${session.csrfSecretHash}`);
  if (!constantTimeEqual(csrfToken, expectedCsrfToken)) {
    throw new ApiHttpError(403, 'CSRF_TOKEN_INVALID', 'Invalid CSRF protection token.', {
      messageKn: 'ಭದ್ರತಾ ಟೋಕನ್ ಅಮಾನ್ಯವಾಗಿದೆ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಲಾಗಿನ್ ಮಾಡಿ.',
    });
  }

  await next();
};

export const requireRecentAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const session = c.get('session');
  if (!session) {
    throw new ApiHttpError(401, 'UNAUTHENTICATED', 'Authentication is required.');
  }
  const recentMs = Date.parse(session.recentAuthAt);
  if (
    session.authMethod === 'recovery_code' ||
    session.authMethod === 'otp_sms' ||
    session.authMethod === 'otp_whatsapp' ||
    session.authMethod === 'otp_email' ||
    Number.isNaN(recentMs) ||
    Date.now() - recentMs > RECENT_AUTH_MAX_AGE_SECONDS * 1000
  ) {
    throw new ApiHttpError(
      403,
      'RECENT_AUTH_REQUIRED',
      'Please re-verify your passkey to perform this sensitive action.',
    );
  }
  await next();
};

export const requirePlatformAdmin: MiddlewareHandler<AppEnv> = async (c, next) => {
  const user = c.get('user');
  const session = c.get('session');
  if (!user || !session) {
    throw new ApiHttpError(401, 'UNAUTHENTICATED', 'Authentication is required.');
  }
  if (
    session.authMethod === 'otp_sms' ||
    session.authMethod === 'otp_whatsapp' ||
    session.authMethod === 'otp_email'
  ) {
    throw new ApiHttpError(
      403,
      'OTP_SESSION_NOT_PERMITTED',
      'OTP-only sessions cannot access Founder Command Centre or privileged operations.',
    );
  }
  if (!user.isPlatformAdmin) {
    throw new ApiHttpError(
      403,
      'PLATFORM_ADMIN_REQUIRED',
      'Founder Command Centre access requires an authorized platform administrator account.',
    );
  }
  await next();
};

export function requireTenantRole(allowedRoles: readonly TenantRole[]): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const active = c.get('activeMembership');
    if (!active) {
      throw new ApiHttpError(
        403,
        'NO_ACTIVE_WORKSPACE',
        'Select an active authorized business workspace first.',
      );
    }
    if (active.tenantStatus !== 'active') {
      throw new ApiHttpError(
        403,
        'TENANT_SUSPENDED',
        'This business workspace is currently suspended.',
      );
    }
    if (!allowedRoles.includes(active.roleCode)) {
      throw new ApiHttpError(
        403,
        'INSUFFICIENT_ROLE_PERMISSION',
        'Your workspace role is not permitted to perform this action.',
      );
    }
    await next();
  };
}

/**
 * Enforces both workspace role authorization (independent of subscription) AND
 * server-authoritative write entitlement (trial / paid / complimentary / grace).
 */
export function requireEntitledTenantRole(
  allowedRoles: readonly TenantRole[],
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const active = c.get('activeMembership');
    const user = c.get('user');
    if (!active || !user) {
      throw new ApiHttpError(
        403,
        'NO_ACTIVE_WORKSPACE',
        'Select an active authorized business workspace first.',
      );
    }
    if (active.tenantStatus !== 'active') {
      throw new ApiHttpError(
        403,
        'TENANT_SUSPENDED',
        'This business workspace is currently suspended.',
      );
    }
    if (!allowedRoles.includes(active.roleCode)) {
      throw new ApiHttpError(
        403,
        'INSUFFICIENT_ROLE_PERMISSION',
        'Your workspace role is not permitted to perform this action.',
      );
    }
    await assertTenantWriteEntitled(requireDb(c.env?.DB), {
      tenantId: active.tenantId,
      userId: user.id,
      route: c.req.path,
    });
    await next();
  };
}

export async function checkRateLimit(
  db: D1Database,
  bucketKey: string,
  maxAttempts: number,
  windowSeconds: number,
): Promise<void> {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const existing = await db
    .prepare(
      `SELECT attempt_count, window_started_at, blocked_until FROM auth_rate_limits WHERE bucket_key = ?1`,
    )
    .bind(bucketKey)
    .first<{ attempt_count: number; window_started_at: string; blocked_until: string | null }>();

  if (existing?.blocked_until && existing.blocked_until > nowIso) {
    throw new ApiHttpError(
      429,
      'RATE_LIMITED',
      'Too many authentication attempts. Please wait before trying again.',
    );
  }

  const windowStartMs = existing ? Date.parse(existing.window_started_at) : 0;
  const expiredWindow =
    !existing || Number.isNaN(windowStartMs) || nowMs - windowStartMs > windowSeconds * 1000;

  const nextCount = expiredWindow ? 1 : existing.attempt_count + 1;
  const nextWindowStart = expiredWindow ? nowIso : existing.window_started_at;
  const blockedUntil =
    nextCount > maxAttempts ? new Date(nowMs + windowSeconds * 1000).toISOString() : null;

  await db
    .prepare(
      `INSERT INTO auth_rate_limits (bucket_key, attempt_count, window_started_at, blocked_until)
       VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT(bucket_key) DO UPDATE SET
         attempt_count = excluded.attempt_count,
         window_started_at = excluded.window_started_at,
         blocked_until = excluded.blocked_until`,
    )
    .bind(bucketKey, nextCount, nextWindowStart, blockedUntil)
    .run();

  if (blockedUntil) {
    throw new ApiHttpError(
      429,
      'RATE_LIMITED',
      'Too many authentication attempts. Please wait before trying again.',
    );
  }
}
