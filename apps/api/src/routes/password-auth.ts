import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { buildOtpHmacPayload, normalizeEmailContact } from '@gahariel/domain';
import {
  constructionTradeCodeSchema,
  loginRoleSchema,
  normalizePhoneToE164,
} from '@gahariel/schemas';
import { setSessionCookie } from '../lib/cookies.js';
import {
  constantTimeEqual,
  randomTokenBase64Url,
  sha256Hex,
  slugifyBusinessName,
} from '../lib/crypto.js';
import { ApiHttpError, buildAuditInsert, executeAtomicBatch, requireDb } from '../lib/d1.js';
import { isBrevoEmailConfigured, sendBrevoOtpEmail } from '../lib/email-brevo.js';
import { buildInitialTrialStatements } from '../lib/entitlement-service.js';
import {
  loadRedeemableInvitation,
  prepareInvitationRedemptionStatements,
} from '../lib/invitations.js';
import {
  loadActiveLoginMemberships,
  resolveMembershipForLoginRole,
} from '../lib/login-role.js';
import {
  consumeDummyPasswordVerify,
  hashPassword,
  PASSWORD_HASH_ALGORITHM,
  PASSWORD_HASH_ITERATIONS,
  verifyPassword,
} from '../lib/password.js';
import { checkAndIncrementRateLimit } from '../lib/security-events.js';
import { parseValidatedJson } from '../lib/validation.js';
import {
  loadSessionContext,
  SESSION_ABSOLUTE_TTL_SECONDS,
  SESSION_IDLE_TTL_SECONDS,
} from '../middleware/auth.js';
import type { AppEnv } from '../types.js';

const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_LENGTH = 128;
const RECOVERY_OTP_TTL_SECONDS = 300;
const RECOVERY_OTP_COOLDOWN_SECONDS = 60;
const RECOVERY_OTP_MAX_ATTEMPTS = 5;

const passwordLoginSchema = z
  .object({
    identifier: z.string().trim().min(1).max(200).optional(),
    email: z.string().trim().min(1).max(200).optional(),
    phone: z.string().trim().min(1).max(32).optional(),
    password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
    selectedRole: loginRoleSchema.optional(),
  })
  .refine((v) => Boolean(v.identifier || v.email || v.phone), {
    message: 'Enter a mobile number or email address.',
  });

const passwordRegisterSchema = z
  .object({
    email: z.string().trim().email().max(200).optional(),
    phone: z.string().trim().min(7).max(24).optional(),
    password: z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH),
    displayName: z.string().trim().min(2).max(120),
    preferredLocale: z.enum(['kn', 'en']).optional(),
    highContrastPref: z.boolean().optional(),
    businessName: z.string().trim().min(2).max(120).optional(),
    businessCity: z.string().trim().min(2).max(120).optional(),
    testerAccessCode: z.string().trim().min(1).max(128).optional(),
    inviteToken: z.string().trim().min(10).max(256).optional(),
    tradeCode: constructionTradeCodeSchema.optional(),
    tradeCustomLabel: z.string().trim().max(80).optional(),
  })
  .refine((v) => Boolean(v.email || v.phone), {
    message: 'Provide either a mobile number or an email address.',
  });

const passwordResetTokenSubmitSchema = z.object({
  token: z.string().trim().min(16).max(256),
  newPassword: z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH),
});

const passwordResetRequestSchema = z.object({
  email: z.string().trim().email().max(200),
});

const passwordResetConfirmSchema = z.object({
  challengeId: z.string().trim().min(8).max(120),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/),
  newPassword: z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH),
});

function isIsolatedTestOtpAllowed(c: Context<AppEnv>): boolean {
  return c.env?.APP_ENV === 'test' && c.env?.OTP_CHANNEL_MODE === 'isolated_test';
}

function isLocalDevOtpConsoleAllowed(c: Context<AppEnv>): boolean {
  return c.env?.APP_ENV === 'development' && c.env?.LOCAL_DEV_OTP_CONSOLE === 'true';
}

function resolveOtpPepper(c: Context<AppEnv>): string {
  // The local stdout OTP sink is strictly development-only. If the flag is
  // set in any other environment (including staging/production), reject
  // unconditionally rather than falling back to a configured pepper.
  if (c.env?.LOCAL_DEV_OTP_CONSOLE === 'true' && !isLocalDevOtpConsoleAllowed(c)) {
    throw new ApiHttpError(
      503,
      'OTP_PROVIDER_DISABLED',
      'Email verification is not enabled in this environment.',
      {
        messageKn: 'ಇಮೇಲ್ ಪರಿಶೀಲನಾ ಸೇವೆ ಈ ಪರಿಸರದಲ್ಲಿ ಸಕ್ರಿಯಗೊಂಡಿಲ್ಲ.',
      },
    );
  }
  const configured = c.env?.OTP_PEPPER_SECRET?.trim() ?? '';
  if (configured.length >= 16) return configured;
  if (isLocalDevOtpConsoleAllowed(c)) return 'local-dev-only-otp-hmac-pepper-2026';
  if (isIsolatedTestOtpAllowed(c)) return 'isolated-test-only-otp-hmac-pepper-2026';
  throw new ApiHttpError(
    503,
    'OTP_PROVIDER_DISABLED',
    'Email verification is not enabled in this environment.',
    {
      messageKn: 'ಇಮೇಲ್ ಪರಿಶೀಲನಾ ಸೇವೆ ಈ ಪರಿಸರದಲ್ಲಿ ಸಕ್ರಿಯಗೊಂಡಿಲ್ಲ.',
    },
  );
}

function generateSixDigitOtp(): string {
  const buf = new Uint32Array(1);
  const limit = Math.floor(0x1_0000_0000 / 1_000_000) * 1_000_000;
  let val: number;
  do {
    crypto.getRandomValues(buf);
    val = buf[0]!;
  } while (val >= limit);
  return String(val % 1_000_000).padStart(6, '0');
}

async function computeOtpHmacHex(pepper: string, payload: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(pepper),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(payload));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('');
}

// Isolated test-only sink; never populated or readable in staging/production
const isolatedTestRecoveryOtpSink = new Map<string, string>();
export function readIsolatedTestRecoveryOtpForTestOnly(challengeId: string): string | undefined {
  return isolatedTestRecoveryOtpSink.get(challengeId);
}

async function resolveFirstActiveTenantId(db: D1Database, userId: string): Promise<string | null> {
  const row = await db
    .prepare(
      `SELECT tenant_id FROM tenant_memberships
       WHERE user_id = ?1 AND status = 'active'
       ORDER BY joined_at ASC, tenant_id ASC LIMIT 1`,
    )
    .bind(userId)
    .first<{ tenant_id: string }>();
  return row?.tenant_id ?? null;
}

async function resolveUniqueActiveUserByEmail(
  db: D1Database,
  email: string,
  options: { requireVerifiedContact?: boolean } = {},
): Promise<string | null> {
  const requireVerifiedContact = options.requireVerifiedContact ?? true;
  const contact = await db
    .prepare(
      `SELECT user_id, verified_at FROM user_contacts
       WHERE contact_type = 'email' AND contact_value = ?1 AND revoked_at IS NULL`,
    )
    .bind(email)
    .first<{ user_id: string; verified_at: string | null }>();

  if (contact) {
    if (requireVerifiedContact && !contact.verified_at) {
      throw new ApiHttpError(
        403,
        'UNVERIFIED_CONTACT_BLOCKED',
        'Unverified email cannot be used for authentication.',
      );
    }
    const conflict = await db
      .prepare(
        `SELECT id FROM users
         WHERE lower(email) = ?1 AND status = 'active' AND id != ?2
         LIMIT 1`,
      )
      .bind(email, contact.user_id)
      .first<{ id: string }>();
    if (conflict) {
      throw new ApiHttpError(
        409,
        'ACCOUNT_CONFLICT',
        'Multiple accounts match this email address. Please contact support.',
        {
          messageKn: 'ಈ ಇಮೇಲ್ ವಿಳಾಸಕ್ಕೆ ಹಲವು ಖಾತೆಗಳು ಹೊಂದಿಕೆಯಾಗುತ್ತಿವೆ. ದಯವಿಟ್ಟು ಬೆಂಬಲ ತಂಡವನ್ನು ಸಂಪರ್ಕಿಸಿ.',
        },
      );
    }
    return contact.user_id;
  }

  const legacyUsers = await db
    .prepare(
      `SELECT id FROM users
       WHERE lower(email) = ?1 AND status = 'active'
       LIMIT 2`,
    )
    .bind(email)
    .all<{ id: string }>();
  const matches = legacyUsers.results ?? [];
  if (matches.length > 1) {
    throw new ApiHttpError(
      409,
      'ACCOUNT_CONFLICT',
      'Multiple accounts match this email address. Please contact support.',
      {
        messageKn: 'ಈ ಇಮೇಲ್ ವಿಳಾಸಕ್ಕೆ ಹಲವು ಖಾತೆಗಳು ಹೊಂದಿಕೆಯಾಗುತ್ತಿವೆ. ದಯವಿಟ್ಟು ಬೆಂಬಲ ತಂಡವನ್ನು ಸಂಪರ್ಕಿಸಿ.',
      },
    );
  }
  return matches.length === 1 ? matches[0]!.id : null;
}

async function resolveUniqueActiveUserByPhone(
  db: D1Database,
  phoneE164: string,
): Promise<string | null> {
  const contact = await db
    .prepare(
      `SELECT user_id FROM user_contacts
       WHERE contact_type = 'phone' AND contact_value = ?1 AND revoked_at IS NULL`,
    )
    .bind(phoneE164)
    .first<{ user_id: string }>();

  if (contact) {
    const conflict = await db
      .prepare(
        `SELECT id FROM users
         WHERE phone_e164 = ?1 AND status = 'active' AND id != ?2
         LIMIT 1`,
      )
      .bind(phoneE164, contact.user_id)
      .first<{ id: string }>();
    if (conflict) {
      throw new ApiHttpError(
        409,
        'ACCOUNT_CONFLICT',
        'Multiple accounts match this mobile number. Please contact support.',
      );
    }
    return contact.user_id;
  }

  const usersByPhone = await db
    .prepare(
      `SELECT id FROM users
       WHERE phone_e164 = ?1 AND status = 'active'
       LIMIT 2`,
    )
    .bind(phoneE164)
    .all<{ id: string }>();
  const matches = usersByPhone.results ?? [];
  if (matches.length > 1) {
    throw new ApiHttpError(
      409,
      'ACCOUNT_CONFLICT',
      'Multiple accounts match this mobile number. Please contact support.',
    );
  }
  return matches.length === 1 ? matches[0]!.id : null;
}

export function createPasswordAuthRoutes(): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  // 1. Primary Login: Mobile Number or Email + Password
  router.post('/password/login', async (c) => {
    c.header('Cache-Control', 'no-store, private');
    const db = requireDb(c.env?.DB);
    const body = await parseValidatedJson(c, passwordLoginSchema);
    const rawIdentifier = (body.identifier ?? body.email ?? body.phone ?? '').trim();
    const isEmailIdentifier = rawIdentifier.includes('@');
    let lookupKey = '';
    let email: string | null = null;
    let phoneE164: string | null = null;

    if (isEmailIdentifier) {
      const emailCheck = z.string().email().max(200).safeParse(rawIdentifier);
      if (!emailCheck.success) {
        throw new ApiHttpError(400, 'VALIDATION_ERROR', 'Enter a valid email address.', {
          messageKn: 'ದಯವಿಟ್ಟು ಮಾನ್ಯ ಇಮೇಲ್ ವಿಳಾಸವನ್ನು ನಮೂದಿಸಿ.',
        });
      }
      email = normalizeEmailContact(emailCheck.data);
      lookupKey = `email:${email}`;
    } else {
      phoneE164 = normalizePhoneToE164(rawIdentifier);
      if (!phoneE164) {
        throw new ApiHttpError(
          400,
          'INVALID_PHONE',
          'Enter a valid 10-digit Indian mobile number (+91) or email address.',
          {
            messageKn: 'ದಯವಿಟ್ಟು ಮಾನ್ಯ 10-ಅಂಕಿಯ ಮೊಬೈಲ್ ಸಂಖ್ಯೆ ಅಥವಾ ಇಮೇಲ್ ನಮೂದಿಸಿ.',
          },
        );
      }
      lookupKey = `phone:${phoneE164}`;
    }

    const ip = c.req.header('cf-connecting-ip') ?? 'local';

    for (const [bucket, max, win] of [
      [`pw_login:${lookupKey}`, 5, 900],
      [`pw_login:ip:${ip.slice(0, 64)}`, 20, 300],
    ] as const) {
      const rl = await checkAndIncrementRateLimit(db, bucket, max, win);
      if (!rl.allowed) {
        c.header('Retry-After', String(rl.retryAfterSeconds));
        throw new ApiHttpError(
          429,
          'RATE_LIMITED',
          'Too many sign-in attempts. Please wait before trying again.',
          {
            messageKn: 'ಹಲವು ಬಾರಿ ಪ್ರಯತ್ನಿಸಲಾಗಿದೆ. ದಯವಿಟ್ಟು ಸ್ವಲ್ಪ ಸಮಯದ ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
          },
        );
      }
    }

    const userId = email
      ? await resolveUniqueActiveUserByEmail(db, email, {
          requireVerifiedContact: false,
        })
      : await resolveUniqueActiveUserByPhone(db, phoneE164!);
    const pwRow = userId
      ? await db
          .prepare(`SELECT password_hash FROM user_passwords WHERE user_id = ?1`)
          .bind(userId)
          .first<{ password_hash: string }>()
      : null;

    if (!userId || !pwRow) {
      await consumeDummyPasswordVerify(body.password);
      throw new ApiHttpError(401, 'INVALID_CREDENTIALS', 'Invalid credentials or password.', {
        messageKn: 'ಮೊಬೈಲ್/ಇಮೇಲ್ ಅಥವಾ ಪಾಸ್‌ವರ್ಡ್ ತಪ್ಪಾಗಿದೆ.',
      });
    }

    const ok = await verifyPassword(body.password, pwRow.password_hash);
    if (!ok) {
      throw new ApiHttpError(401, 'INVALID_CREDENTIALS', 'Invalid credentials or password.', {
        messageKn: 'ಮೊಬೈಲ್/ಇಮೇಲ್ ಅಥವಾ ಪಾಸ್‌ವರ್ಡ್ ತಪ್ಪಾಗಿದೆ.',
      });
    }

    const [userMeta, memberships] = await Promise.all([
      db
        .prepare(`SELECT is_platform_admin FROM users WHERE id = ?1`)
        .bind(userId)
        .first<{ is_platform_admin: number }>(),
      loadActiveLoginMemberships(db, userId),
    ]);

    const roleResolution = resolveMembershipForLoginRole(
      { is_platform_admin: userMeta?.is_platform_admin ?? 0 },
      memberships,
      body.selectedRole,
    );
    const activeTenantId = roleResolution.activeTenantId;
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const sessionId = `ses_${crypto.randomUUID()}`;
    const rawSessionToken = randomTokenBase64Url(32);
    const [tokenHash, csrfSecretHash, ownerTenantMissingTrial] = await Promise.all([
      sha256Hex(rawSessionToken),
      sha256Hex(randomTokenBase64Url(32)),
      activeTenantId
        ? db
            .prepare(
              `SELECT tm.tenant_id
               FROM tenant_memberships tm
               JOIN tenants t ON t.id = tm.tenant_id
               LEFT JOIN subscription_entitlements se ON se.tenant_id = tm.tenant_id
               LEFT JOIN subscription_trial_history sth ON sth.tenant_id = tm.tenant_id
               WHERE tm.user_id = ?1
                 AND tm.tenant_id = ?2
                 AND tm.role_code = 'contractor_owner'
                 AND tm.status = 'active'
                 AND t.status = 'active'
                 AND se.tenant_id IS NULL
                 AND sth.tenant_id IS NULL
               LIMIT 1`,
            )
            .bind(userId, activeTenantId)
            .first<{ tenant_id: string }>()
        : Promise.resolve(null),
    ]);

    const priorSession = c.get('session');
    const stmts: D1PreparedStatement[] = [
      db
        .prepare(
          `INSERT INTO sessions (
            id, user_id, token_hash, csrf_secret_hash, active_tenant_id,
            auth_method, recent_auth_at, idle_expires_at, expires_at, created_at
          ) VALUES (?1, ?2, ?3, ?4, ?5, 'password', ?6, ?7, ?8, ?6)`,
        )
        .bind(
          sessionId,
          userId,
          tokenHash,
          csrfSecretHash,
          activeTenantId,
          nowIso,
          new Date(nowMs + SESSION_IDLE_TTL_SECONDS * 1000).toISOString(),
          new Date(nowMs + SESSION_ABSOLUTE_TTL_SECONDS * 1000).toISOString(),
        ),
    ];
    if (ownerTenantMissingTrial) {
      stmts.push(
        ...buildInitialTrialStatements(db, {
          tenantId: ownerTenantMissingTrial.tenant_id,
          userId,
          nowIso,
          correlationId: c.get('requestId'),
          reason: 'Automatic 30-day card-free trial backfill on password sign-in',
        }),
      );
    }
    if (priorSession) {
      stmts.push(
        db
          .prepare(`UPDATE sessions SET revoked_at = ?1 WHERE id = ?2`)
          .bind(nowIso, priorSession.id),
      );
    }
    await executeAtomicBatch(db, stmts);

    setSessionCookie(c, rawSessionToken, SESSION_ABSOLUTE_TTL_SECONDS);
    const csrfToken = await sha256Hex(`${sessionId}:${csrfSecretHash}`);
    const loaded = await loadSessionContext(db, rawSessionToken);

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: {
        authenticated: true,
        csrfToken,
        activeTenantId,
        ...(roleResolution.selectedRole ? { selectedRole: roleResolution.selectedRole } : {}),
        redirectTo: roleResolution.redirectTo,
        user: loaded?.user ?? null,
        activeMembership: loaded?.activeMembership ?? null,
      },
    });
  });

  // 2. Email + Password Registration
  router.post('/password/register', async (c) => {
    c.header('Cache-Control', 'no-store, private');
    const db = requireDb(c.env?.DB);
    const ip = c.req.header('cf-connecting-ip') ?? 'local';
    const rl = await checkAndIncrementRateLimit(db, `pw_reg:ip:${ip.slice(0, 64)}`, 10, 600);
    if (!rl.allowed) {
      c.header('Retry-After', String(rl.retryAfterSeconds));
      throw new ApiHttpError(429, 'RATE_LIMITED', 'Too many registration attempts.');
    }

    const body = await parseValidatedJson(c, passwordRegisterSchema);
    const regMode = c.env?.REGISTRATION_MODE ?? 'open';
    if (regMode === 'disabled' && !body.inviteToken) {
      throw new ApiHttpError(
        403,
        'REGISTRATION_DISABLED',
        'New registration is currently unavailable.',
        {
          messageKn: 'ಹೊಸ ನೋಂದಣಿ ಪ್ರಸ್ತುತ ಲಭ್ಯವಿಲ್ಲ.',
        },
      );
    }

    if (regMode === 'restricted' && !body.inviteToken) {
      const configuredHash = c.env?.TESTER_ACCESS_CODE_SHA256?.trim().toLowerCase() ?? '';
      if (!body.testerAccessCode) {
        throw new ApiHttpError(
          403,
          'RESTRICTED_REGISTRATION',
          'A valid Private Pilot Access Code is required to register.',
          {
            messageKn: 'ನೋಂದಣಿಗೆ ಮಾನ್ಯ ಖಾಸಗಿ ಪೈಲಟ್ ಪ್ರವೇಶ ಕೋಡ್ ಅಗತ್ಯವಿದೆ.',
          },
        );
      }
      const candidateHash = await sha256Hex(body.testerAccessCode);
      if (!configuredHash || !constantTimeEqual(candidateHash, configuredHash)) {
        throw new ApiHttpError(403, 'INVALID_TESTER_CODE', 'Invalid Private Pilot Access Code.', {
          messageKn: 'ನಮೂದಿಸಿದ ಪ್ರವೇಶ ಕೋಡ್ ತಪ್ಪಾಗಿದೆ.',
        });
      }
    }

    const email = body.email ? normalizeEmailContact(body.email) : null;
    let phoneE164: string | null = null;
    if (body.phone) {
      phoneE164 = normalizePhoneToE164(body.phone);
      if (!phoneE164) {
        throw new ApiHttpError(
          400,
          'INVALID_PHONE',
          'Enter a valid 10-digit Indian mobile number (+91) or international number.',
          {
            messageKn: 'ದಯವಿಟ್ಟು ಮಾನ್ಯ 10-ಅಂಕಿಯ ಮೊಬೈಲ್ ಸಂಖ್ಯೆಯನ್ನು ನಮೂದಿಸಿ (+91).',
          },
        );
      }
    }
    if (!email && !phoneE164) {
      throw new ApiHttpError(
        400,
        'INVALID_PHONE',
        'Provide either a valid mobile number or an email address.',
        {
          messageKn: 'ದಯವಿಟ್ಟು ಮಾನ್ಯ ಮೊಬೈಲ್ ಸಂಖ್ಯೆ ಅಥವಾ ಇಮೇಲ್ ವಿಳಾಸವನ್ನು ನಮೂದಿಸಿ.',
        },
      );
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    // Validate invitation BEFORE checking/creating user rows so expired or mismatched tokens fail fast.
    const invitation = body.inviteToken
      ? await loadRedeemableInvitation(db, {
          rawToken: body.inviteToken,
          userEmail: email,
          userPhoneE164: phoneE164,
          nowIso,
        })
      : null;

    if (email) {
      const existingUser = await db
        .prepare(`SELECT id FROM users WHERE lower(email) = ?1 LIMIT 1`)
        .bind(email)
        .first<{ id: string }>();
      const existingContact = await db
        .prepare(
          `SELECT user_id FROM user_contacts WHERE contact_type = 'email' AND contact_value = ?1 AND revoked_at IS NULL LIMIT 1`,
        )
        .bind(email)
        .first<{ user_id: string }>();
      if (existingUser || existingContact) {
        throw new ApiHttpError(
          409,
          'ACCOUNT_EXISTS',
          'An account with this email already exists. Sign in or reset your password.',
          {
            messageKn:
              'ಈ ಇಮೇಲ್‌ನಿಂದ ಈಗಾಗಲೇ ಖಾತೆ ಇದೆ. ದಯವಿಟ್ಟು ಲಾಗಿನ್ ಮಾಡಿ ಅಥವಾ ಪಾಸ್‌ವರ್ಡ್ ಮರುಹೊಂದಿಸಿ.',
          },
        );
      }
    }

    if (phoneE164) {
      const existingPhoneUser = await db
        .prepare(`SELECT id FROM users WHERE phone_e164 = ?1 LIMIT 1`)
        .bind(phoneE164)
        .first<{ id: string }>();
      const existingPhoneContact = await db
        .prepare(
          `SELECT user_id FROM user_contacts WHERE contact_type = 'phone' AND contact_value = ?1 AND revoked_at IS NULL LIMIT 1`,
        )
        .bind(phoneE164)
        .first<{ user_id: string }>();
      if (existingPhoneUser || existingPhoneContact) {
        throw new ApiHttpError(
          409,
          'PHONE_ALREADY_REGISTERED',
          'An account with this mobile number already exists. Sign in instead.',
          {
            messageKn: 'ಈ ಮೊಬೈಲ್ ಸಂಖ್ಯೆಯಿಂದ ಈಗಾಗಲೇ ಖಾತೆ ಇದೆ. ದಯವಿಟ್ಟು ಸೈನ್ ಇನ್ ಮಾಡಿ.',
          },
        );
      }
    }

    const userId = `usr_${crypto.randomUUID()}`;
    const pw = await hashPassword(body.password);
    const activeTenantId = invitation
      ? invitation.tenant_id
      : body.businessName
        ? `ten_${crypto.randomUUID()}`
        : null;
    const sessionId = `ses_${crypto.randomUUID()}`;
    const rawSessionToken = randomTokenBase64Url(32);
    const [tokenHash, csrfSecretHash] = await Promise.all([
      sha256Hex(rawSessionToken),
      sha256Hex(randomTokenBase64Url(32)),
    ]);

    const stmts: D1PreparedStatement[] = [
      db
        .prepare(
          `INSERT INTO users (
            id, email, phone_e164, display_name, preferred_locale, high_contrast_pref,
            status, is_platform_admin, version, created_at, updated_at
          ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'active', 0, 1, ?7, ?7)`,
        )
        .bind(
          userId,
          email,
          phoneE164,
          body.displayName.trim(),
          body.preferredLocale ?? 'kn',
          body.highContrastPref ? 1 : 0,
          nowIso,
        ),
      db
        .prepare(
          `INSERT INTO user_passwords (user_id, password_hash, algorithm, iterations, created_at, updated_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?5)`,
        )
        .bind(userId, pw.encoded, pw.algorithm, pw.iterations, nowIso),
    ];

    if (email) {
      stmts.push(
        db
          .prepare(
            `INSERT INTO user_contacts (
              id, user_id, contact_type, contact_value, verified_at, verification_provenance, created_at, updated_at
            ) VALUES (?1, ?2, 'email', ?3, NULL, NULL, ?4, ?4)`,
          )
          .bind(`uct_${crypto.randomUUID()}`, userId, email, nowIso),
      );
    }

    if (phoneE164) {
      stmts.push(
        db
          .prepare(
            `INSERT INTO user_contacts (
              id, user_id, contact_type, contact_value, verified_at, verification_provenance, created_at, updated_at
            ) VALUES (?1, ?2, 'phone', ?3, NULL, NULL, ?4, ?4)`,
          )
          .bind(`uct_${crypto.randomUUID()}`, userId, phoneE164, nowIso),
      );
    }

    if (invitation) {
      const redemptionStatements = await prepareInvitationRedemptionStatements(db, {
        invitation,
        userId,
        userDisplayName: body.displayName.trim(),
        userEmail: email,
        tradeCode: body.tradeCode,
        tradeCustomLabel: body.tradeCustomLabel,
        nowIso,
        correlationId: c.get('requestId'),
      });
      stmts.push(...redemptionStatements);
    } else if (activeTenantId && body.businessName) {
      const slug = `${slugifyBusinessName(body.businessName)}-${activeTenantId.slice(4, 10)}`;
      stmts.push(
        db
          .prepare(
            `INSERT INTO tenants (id, name, slug, city, status, owner_user_id, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, 'active', ?5, ?6, ?6)`,
          )
          .bind(
            activeTenantId,
            body.businessName.trim(),
            slug,
            body.businessCity?.trim() ?? 'Bengaluru',
            userId,
            nowIso,
          ),
        db
          .prepare(
            `INSERT INTO tenant_memberships (id, tenant_id, user_id, role_code, status, joined_at, updated_at)
             VALUES (?1, ?2, ?3, 'contractor_owner', 'active', ?4, ?4)`,
          )
          .bind(`tm_${crypto.randomUUID()}`, activeTenantId, userId, nowIso),
        ...buildInitialTrialStatements(db, {
          tenantId: activeTenantId,
          userId,
          nowIso,
          correlationId: c.get('requestId'),
        }),
      );
    }

    stmts.push(
      db
        .prepare(
          `INSERT INTO sessions (
            id, user_id, token_hash, csrf_secret_hash, active_tenant_id,
            auth_method, recent_auth_at, idle_expires_at, expires_at, created_at
          ) VALUES (?1, ?2, ?3, ?4, ?5, 'password', ?6, ?7, ?8, ?6)`,
        )
        .bind(
          sessionId,
          userId,
          tokenHash,
          csrfSecretHash,
          activeTenantId,
          nowIso,
          new Date(nowMs + SESSION_IDLE_TTL_SECONDS * 1000).toISOString(),
          new Date(nowMs + SESSION_ABSOLUTE_TTL_SECONDS * 1000).toISOString(),
        ),
    );

    await executeAtomicBatch(db, stmts);
    setSessionCookie(c, rawSessionToken, SESSION_ABSOLUTE_TTL_SECONDS);
    const csrfToken = await sha256Hex(`${sessionId}:${csrfSecretHash}`);

    return c.json(
      {
        ok: true,
        request_id: c.get('requestId'),
        data: {
          userId,
          activeTenantId,
          tenantId: activeTenantId,
          roleCode: invitation ? invitation.role_code : activeTenantId ? 'contractor_owner' : null,
          projectId: invitation ? invitation.project_id : null,
          csrfToken,
        },
      },
      201,
    );
  });

  // 3. Password Reset / Legacy Enrolment — Request Email OTP
  router.post('/password/reset/request', async (c) => {
    c.header('Cache-Control', 'no-store, private');
    const db = requireDb(c.env?.DB);
    const isolatedTest = isIsolatedTestOtpAllowed(c);
    const brevoEnabled = isBrevoEmailConfigured(c.env);
    const localDevOtpConsole = isLocalDevOtpConsoleAllowed(c);
    if (c.env?.LOCAL_DEV_OTP_CONSOLE === 'true' && !localDevOtpConsole) {
      throw new ApiHttpError(
        503,
        'OTP_PROVIDER_DISABLED',
        'Password recovery emails are not available right now. Please use your passkey or contact support.',
        {
          messageKn:
            'ಪಾಸ್‌ವರ್ಡ್ ಮರುಹೊಂದಿಸುವ ಇಮೇಲ್ ಸೇವೆ ಪ್ರಸ್ತುತ ಲಭ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ಪಾಸ್‌ಕೀ ಬಳಸಿ ಅಥವಾ ಬೆಂಬಲ ತಂಡವನ್ನು ಸಂಪರ್ಕಿಸಿ.',
        },
      );
    }

    if (!isolatedTest && !brevoEnabled && !localDevOtpConsole) {
      throw new ApiHttpError(
        503,
        'OTP_PROVIDER_DISABLED',
        'Password recovery emails are not available right now. Please use your passkey or contact support.',
        {
          messageKn:
            'ಪಾಸ್‌ವರ್ಡ್ ಮರುಹೊಂದಿಸುವ ಇಮೇಲ್ ಸೇವೆ ಪ್ರಸ್ತುತ ಲಭ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ಪಾಸ್‌ಕೀ ಬಳಸಿ ಅಥವಾ ಬೆಂಬಲ ತಂಡವನ್ನು ಸಂಪರ್ಕಿಸಿ.',
        },
      );
    }

    const body = await parseValidatedJson(c, passwordResetRequestSchema);
    const email = normalizeEmailContact(body.email);
    const now = new Date();
    const nowIso = now.toISOString();
    const ip = c.req.header('cf-connecting-ip') ?? 'local';

    for (const [bucket, max, win] of [
      [`pw_reset:dest:${email}`, 5, 300],
      [`pw_reset:ip:${ip.slice(0, 64)}`, 15, 300],
    ] as const) {
      const rl = await checkAndIncrementRateLimit(db, bucket, max, win);
      if (!rl.allowed) {
        c.header('Retry-After', String(rl.retryAfterSeconds));
        throw new ApiHttpError(
          429,
          'RATE_LIMIT_EXCEEDED',
          'Too many recovery requests. Please wait before trying again.',
          {
            messageKn: 'ಹಲವು ಬಾರಿ ಪ್ರಯತ್ನಿಸಲಾಗಿದೆ. ದಯವಿಟ್ಟು ಸ್ವಲ್ಪ ಸಮಯ ಕಾಯಿರಿ.',
          },
        );
      }
    }

    const recent = await db
      .prepare(
        `SELECT resend_available_at FROM otp_challenges
         WHERE channel = 'email' AND destination = ?1 AND purpose = 'recovery' AND consumed_at IS NULL
         ORDER BY created_at DESC LIMIT 1`,
      )
      .bind(email)
      .first<{ resend_available_at: string }>();

    if (recent && recent.resend_available_at > nowIso) {
      c.header('Retry-After', String(RECOVERY_OTP_COOLDOWN_SECONDS));
      throw new ApiHttpError(
        429,
        'OTP_RESEND_COOLDOWN',
        'Please wait 60 seconds before requesting a new code.',
        {
          messageKn: 'ಹೊಸ ಕೋಡ್ ಕೇಳುವ ಮೊದಲು ದಯವಿಟ್ಟು 60 ಸೆಕೆಂಡ್ ಕಾಯಿರಿ.',
        },
      );
    }

    const challengeId = `otpc_${crypto.randomUUID()}`;
    const code = generateSixDigitOtp();
    const pepper = resolveOtpPepper(c);
    const hmacHex = await computeOtpHmacHex(
      pepper,
      buildOtpHmacPayload(challengeId, 'recovery', email, code),
    );
    const expiresAt = new Date(now.getTime() + RECOVERY_OTP_TTL_SECONDS * 1000).toISOString();
    const resendAvailableAt = new Date(
      now.getTime() + RECOVERY_OTP_COOLDOWN_SECONDS * 1000,
    ).toISOString();

    await executeAtomicBatch(db, [
      db
        .prepare(
          `UPDATE otp_challenges SET consumed_at = ?1
           WHERE destination = ?2 AND purpose = 'recovery' AND consumed_at IS NULL`,
        )
        .bind(nowIso, email),
      db
        .prepare(
          `INSERT INTO otp_challenges (
            id, user_id, channel, destination, purpose, code_hmac_sha256,
            attempt_count, max_attempts, resend_available_at, expires_at, created_at
          ) VALUES (?1, NULL, 'email', ?2, 'recovery', ?3, 0, ?4, ?5, ?6, ?7)`,
        )
        .bind(
          challengeId,
          email,
          hmacHex,
          RECOVERY_OTP_MAX_ATTEMPTS,
          resendAvailableAt,
          expiresAt,
          nowIso,
        ),
    ]);

    if (localDevOtpConsole) {
      console.log(`[LOCAL-DEV-ONLY] Password recovery OTP for ${email}: ${code}`);
    } else if (isolatedTest) {
      isolatedTestRecoveryOtpSink.set(challengeId, code);
    } else if (brevoEnabled) {
      try {
        await sendBrevoOtpEmail({
          env: c.env,
          toEmail: email,
          code,
          ttlMinutes: Math.floor(RECOVERY_OTP_TTL_SECONDS / 60),
          purpose: 'recovery',
        });
      } catch (err) {
        await db
          .prepare(`UPDATE otp_challenges SET consumed_at = ?1 WHERE id = ?2`)
          .bind(new Date().toISOString(), challengeId)
          .run();
        throw err;
      }
    }

    return c.json(
      {
        ok: true,
        request_id: c.get('requestId'),
        data: {
          challenge_id: challengeId,
          expires_in_seconds: RECOVERY_OTP_TTL_SECONDS,
          resend_cooldown_seconds: RECOVERY_OTP_COOLDOWN_SECONDS,
          message: 'If an account matches this email, a verification code has been sent.',
        },
      },
      202,
    );
  });

  // 4. Password Reset / Legacy Enrolment — Confirm OTP & Set Password (revokes all prior sessions)
  router.post('/password/reset/confirm', async (c) => {
    c.header('Cache-Control', 'no-store, private');
    const db = requireDb(c.env?.DB);
    const body = await parseValidatedJson(c, passwordResetConfirmSchema);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    const ch = await db
      .prepare(`SELECT * FROM otp_challenges WHERE id = ?1`)
      .bind(body.challengeId)
      .first<{
        id: string;
        channel: string;
        destination: string;
        purpose: string;
        code_hmac_sha256: string;
        attempt_count: number;
        max_attempts: number;
        expires_at: string;
        consumed_at: string | null;
      }>();

    if (
      !ch ||
      ch.channel !== 'email' ||
      ch.purpose !== 'recovery' ||
      ch.consumed_at !== null ||
      ch.expires_at <= nowIso
    ) {
      throw new ApiHttpError(
        401,
        'OTP_INVALID_OR_EXPIRED',
        'Verification code is invalid or expired. Request a new code.',
        {
          messageKn: 'ಪರಿಶೀಲನಾ ಕೋಡ್ ತಪ್ಪಾಗಿದೆ ಅಥವಾ ಅವಧಿ ಮುಗಿದಿದೆ. ಹೊಸ ಕೋಡ್ ಕೇಳಿ.',
        },
      );
    }

    if (ch.attempt_count >= ch.max_attempts) {
      throw new ApiHttpError(
        429,
        'OTP_ATTEMPTS_EXCEEDED',
        'Too many incorrect attempts. Request a new code.',
        {
          messageKn: 'ಹಲವು ಬಾರಿ ತಪ್ಪು ಕೋಡ್ ನಮೂದಿಸಲಾಗಿದೆ. ಹೊಸ ಕೋಡ್ ಕೇಳಿ.',
        },
      );
    }

    const pepper = resolveOtpPepper(c);
    const candidateHmac = await computeOtpHmacHex(
      pepper,
      buildOtpHmacPayload(ch.id, 'recovery', ch.destination, body.code),
    );
    if (!constantTimeEqual(candidateHmac, ch.code_hmac_sha256)) {
      await db
        .prepare(`UPDATE otp_challenges SET attempt_count = attempt_count + 1 WHERE id = ?1`)
        .bind(ch.id)
        .run();
      throw new ApiHttpError(401, 'OTP_INVALID_OR_EXPIRED', 'Invalid verification code.', {
        messageKn: 'ಪರಿಶೀಲನಾ ಕೋಡ್ ತಪ್ಪಾಗಿದೆ.',
      });
    }

    // Resolve unique owner cleanly (supports legacy accounts missing user_contacts)
    const existingContact = await db
      .prepare(
        `SELECT user_id, verified_at FROM user_contacts
         WHERE contact_type = 'email' AND contact_value = ?1 AND revoked_at IS NULL`,
      )
      .bind(ch.destination)
      .first<{ user_id: string; verified_at: string | null }>();

    let userId: string | null = existingContact?.user_id ?? null;
    const extraStmts: D1PreparedStatement[] = [];
    let isLegacyBackfill = false;

    if (userId) {
      const otherOwner = await db
        .prepare(
          `SELECT id FROM users
           WHERE lower(email) = ?1 AND status = 'active' AND id != ?2
           LIMIT 1`,
        )
        .bind(ch.destination, userId)
        .first<{ id: string }>();
      if (otherOwner) {
        throw new ApiHttpError(
          409,
          'ACCOUNT_CONFLICT',
          'Multiple accounts match this email address. Please contact support.',
        );
      }
      if (!existingContact?.verified_at) {
        extraStmts.push(
          db
            .prepare(
              `UPDATE user_contacts SET verified_at = ?1, verification_provenance = 'otp_email', updated_at = ?1
               WHERE user_id = ?2 AND contact_type = 'email' AND contact_value = ?3 AND revoked_at IS NULL`,
            )
            .bind(nowIso, userId, ch.destination),
        );
      }
    } else {
      const legacyUsers = await db
        .prepare(`SELECT id FROM users WHERE lower(email) = ?1 AND status = 'active' LIMIT 2`)
        .bind(ch.destination)
        .all<{ id: string }>();
      const matches = legacyUsers.results ?? [];
      if (matches.length > 1) {
        throw new ApiHttpError(
          409,
          'ACCOUNT_CONFLICT',
          'Multiple accounts match this email address. Please contact support.',
        );
      }
      if (matches.length === 1) {
        userId = matches[0]!.id;
        isLegacyBackfill = true;
        extraStmts.push(
          db
            .prepare(
              `INSERT INTO user_contacts (
                id, user_id, contact_type, contact_value, verified_at, verification_provenance, created_at, updated_at
              ) VALUES (?1, ?2, 'email', ?3, ?4, 'otp_email', ?4, ?4)`,
            )
            .bind(`uct_${crypto.randomUUID()}`, userId, ch.destination, nowIso),
        );
      }
    }

    if (!userId) {
      throw new ApiHttpError(
        401,
        'ACCOUNT_NOT_FOUND',
        'No Gahariel account is linked to this email yet. Create an account first.',
        {
          messageKn: 'ಈ ಇಮೇಲ್‌ಗೆ ಇನ್ನೂ ಯಾವುದೇ ಗಹಾರಿಯೆಲ್ ಖಾತೆ ಲಿಂಕ್ ಆಗಿಲ್ಲ. ದಯವಿಟ್ಟು ಮೊದಲು ಹೊಸ ಖಾತೆ ತೆರೆಯಿರಿ.',
        },
      );
    }

    const pw = await hashPassword(body.newPassword);
    const activeTenantId = await resolveFirstActiveTenantId(db, userId);
    const sessionId = `ses_${crypto.randomUUID()}`;
    const rawSessionToken = randomTokenBase64Url(32);
    const [tokenHash, csrfSecretHash] = await Promise.all([
      sha256Hex(rawSessionToken),
      sha256Hex(randomTokenBase64Url(32)),
    ]);

    try {
      await executeAtomicBatch(db, [
        db
          .prepare(`INSERT INTO otp_consumptions (challenge_id, consumed_at) VALUES (?1, ?2)`)
          .bind(ch.id, nowIso),
        db
          .prepare(
            `UPDATE otp_challenges SET consumed_at = ?1 WHERE id = ?2 AND consumed_at IS NULL`,
          )
          .bind(nowIso, ch.id),
        db
          .prepare(
            `UPDATE otp_challenges SET consumed_at = ?1
             WHERE destination = ?2 AND purpose = 'recovery' AND consumed_at IS NULL AND id != ?3`,
          )
          .bind(nowIso, ch.destination, ch.id),
        ...extraStmts,
        db
          .prepare(
            `INSERT INTO user_passwords (user_id, password_hash, algorithm, iterations, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?5)
             ON CONFLICT(user_id) DO UPDATE SET
               password_hash = excluded.password_hash,
               algorithm = excluded.algorithm,
               iterations = excluded.iterations,
               updated_at = excluded.updated_at`,
          )
          .bind(userId, pw.encoded, PASSWORD_HASH_ALGORITHM, PASSWORD_HASH_ITERATIONS, nowIso),
        // Revoke ALL prior sessions on password reset/enrolment
        db
          .prepare(`UPDATE sessions SET revoked_at = ?1 WHERE user_id = ?2 AND revoked_at IS NULL`)
          .bind(nowIso, userId),
        db
          .prepare(
            `INSERT INTO sessions (
              id, user_id, token_hash, csrf_secret_hash, active_tenant_id,
              auth_method, recent_auth_at, idle_expires_at, expires_at, created_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, 'password', ?6, ?7, ?8, ?6)`,
          )
          .bind(
            sessionId,
            userId,
            tokenHash,
            csrfSecretHash,
            activeTenantId,
            nowIso,
            new Date(nowMs + SESSION_IDLE_TTL_SECONDS * 1000).toISOString(),
            new Date(nowMs + SESSION_ABSOLUTE_TTL_SECONDS * 1000).toISOString(),
          ),
        buildAuditInsert(db, {
          tenantId: activeTenantId ?? 'platform',
          actorUserId: userId,
          actorRole: 'user',
          action: 'PASSWORD_RESET_COMPLETED',
          entityType: 'user_password',
          entityId: userId,
          correlationId: c.get('requestId'),
          createdAt: nowIso,
        }),
      ]);
    } catch (err) {
      if (isLegacyBackfill) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.toLowerCase().includes('unique')) {
          throw new ApiHttpError(
            409,
            'ACCOUNT_CONFLICT',
            'This email address is already linked to another account.',
          );
        }
      }
      throw err;
    }

    isolatedTestRecoveryOtpSink.delete(ch.id);
    setSessionCookie(c, rawSessionToken, SESSION_ABSOLUTE_TTL_SECONDS);
    const csrfToken = await sha256Hex(`${sessionId}:${csrfSecretHash}`);

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: {
        authenticated: true,
        passwordSet: true,
        csrfToken,
        activeTenantId,
      },
    });
  });

  // 5. WhatsApp Reset Link Preview & Single-Use Token Password Reset
  router.get('/password/reset-token/:token', async (c) => {
    c.header('Cache-Control', 'no-store, private');
    const db = requireDb(c.env?.DB);
    const tokenHash = await sha256Hex(c.req.param('token'));
    const nowIso = new Date().toISOString();

    const row = await db
      .prepare(
        `SELECT r.expires_at, r.consumed_at, u.display_name, u.email, u.phone_e164
         FROM password_reset_links r
         JOIN users u ON u.id = r.user_id
         WHERE r.token_hash = ?1 AND u.status = 'active'`,
      )
      .bind(tokenHash)
      .first<{
        expires_at: string;
        consumed_at: string | null;
        display_name: string;
        email: string | null;
        phone_e164: string | null;
      }>();

    if (!row || row.consumed_at || row.expires_at <= nowIso) {
      throw new ApiHttpError(
        404,
        'RESET_LINK_UNAVAILABLE',
        'This password reset link is invalid, expired, or has already been used.',
        {
          messageKn: 'ಈ ಪಾಸ್‌ವರ್ಡ್ ಮರುಹೊಂದಿಸುವ ಲಿಂಕ್ ಅಮಾನ್ಯವಾಗಿದೆ, ಅವಧಿ ಮುಗಿದಿದೆ ಅಥವಾ ಈಗಾಗಲೇ ಬಳಸಲಾಗಿದೆ.',
        },
      );
    }

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: {
        valid: true,
        displayName: row.display_name,
        contactLabel: row.phone_e164 ?? row.email ?? row.display_name,
        expiresAt: row.expires_at,
      },
    });
  });

  router.post('/password/reset', async (c) => {
    c.header('Cache-Control', 'no-store, private');
    const db = requireDb(c.env?.DB);
    const body = await parseValidatedJson(c, passwordResetTokenSubmitSchema);
    const tokenHash = await sha256Hex(body.token);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    const link = await db
      .prepare(
        `SELECT r.id, r.tenant_id, r.user_id, r.expires_at, r.consumed_at, u.is_platform_admin
         FROM password_reset_links r
         JOIN users u ON u.id = r.user_id
         WHERE r.token_hash = ?1 AND u.status = 'active'`,
      )
      .bind(tokenHash)
      .first<{
        id: string;
        tenant_id: string;
        user_id: string;
        expires_at: string;
        consumed_at: string | null;
        is_platform_admin: number;
      }>();

    if (!link || link.consumed_at || link.expires_at <= nowIso) {
      throw new ApiHttpError(
        409,
        'RESET_LINK_UNAVAILABLE',
        'This password reset link is invalid, expired, or has already been used.',
        {
          messageKn: 'ಈ ಪಾಸ್‌ವರ್ಡ್ ಮರುಹೊಂದಿಸುವ ಲಿಂಕ್ ಅಮಾನ್ಯವಾಗಿದೆ, ಅವಧಿ ಮುಗಿದಿದೆ ಅಥವಾ ಈಗಾಗಲೇ ಬಳಸಲಾಗಿದೆ.',
        },
      );
    }

    // Consume the token atomically first to block replay races
    const consumeRes = await db
      .prepare(
        `UPDATE password_reset_links SET consumed_at = ?1
         WHERE id = ?2 AND consumed_at IS NULL AND expires_at > ?1`,
      )
      .bind(nowIso, link.id)
      .run();

    if ((consumeRes.meta.changes ?? 0) === 0) {
      throw new ApiHttpError(
        409,
        'RESET_LINK_UNAVAILABLE',
        'This password reset link has already been used.',
      );
    }

    const pw = await hashPassword(body.newPassword);
    const memberships = await loadActiveLoginMemberships(db, link.user_id);
    const roleResolution = resolveMembershipForLoginRole(
      { is_platform_admin: link.is_platform_admin },
      memberships,
    );
    const activeTenantId =
      memberships.find((m) => m.tenant_id === link.tenant_id)?.tenant_id ??
      roleResolution.activeTenantId;

    const sessionId = `ses_${crypto.randomUUID()}`;
    const rawSessionToken = randomTokenBase64Url(32);
    const [sesHash, csrfSecretHash] = await Promise.all([
      sha256Hex(rawSessionToken),
      sha256Hex(randomTokenBase64Url(32)),
    ]);

    await executeAtomicBatch(db, [
      db
        .prepare(
          `INSERT INTO user_passwords (user_id, password_hash, algorithm, iterations, created_at, updated_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?5)
           ON CONFLICT(user_id) DO UPDATE SET
             password_hash = excluded.password_hash,
             algorithm = excluded.algorithm,
             iterations = excluded.iterations,
             updated_at = excluded.updated_at`,
        )
        .bind(link.user_id, pw.encoded, pw.algorithm, pw.iterations, nowIso),
      db
        .prepare(`UPDATE sessions SET revoked_at = ?1 WHERE user_id = ?2 AND revoked_at IS NULL`)
        .bind(nowIso, link.user_id),
      db
        .prepare(
          `INSERT INTO sessions (
            id, user_id, token_hash, csrf_secret_hash, active_tenant_id,
            auth_method, recent_auth_at, idle_expires_at, expires_at, created_at
          ) VALUES (?1, ?2, ?3, ?4, ?5, 'password', ?6, ?7, ?8, ?6)`,
        )
        .bind(
          sessionId,
          link.user_id,
          sesHash,
          csrfSecretHash,
          activeTenantId,
          nowIso,
          new Date(nowMs + SESSION_IDLE_TTL_SECONDS * 1000).toISOString(),
          new Date(nowMs + SESSION_ABSOLUTE_TTL_SECONDS * 1000).toISOString(),
        ),
      buildAuditInsert(db, {
        tenantId: link.tenant_id,
        actorUserId: link.user_id,
        actorRole: 'user',
        action: 'WHATSAPP_PASSWORD_RESET_COMPLETED',
        entityType: 'user_password',
        entityId: link.user_id,
        correlationId: c.get('requestId'),
        createdAt: nowIso,
      }),
    ]);

    setSessionCookie(c, rawSessionToken, SESSION_ABSOLUTE_TTL_SECONDS);
    const csrfToken = await sha256Hex(`${sessionId}:${csrfSecretHash}`);

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: {
        authenticated: true,
        passwordSet: true,
        csrfToken,
        activeTenantId,
        redirectTo: roleResolution.redirectTo,
      },
    });
  });

  return router;
}
