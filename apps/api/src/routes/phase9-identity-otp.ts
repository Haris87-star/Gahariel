import { Hono, type Context } from 'hono';
import { buildOtpHmacPayload, normalizeE164Phone, normalizeEmailContact } from '@gahariel/domain';
import {
  contactLinkRequestSchema,
  contactLinkVerifySchema,
  otpRequestSchema,
  otpVerifySchema,
} from '@gahariel/schemas';
import { setSessionCookie } from '../lib/cookies.js';
import { isBrevoEmailConfigured, sendBrevoOtpEmail } from '../lib/email-brevo.js';
import { constantTimeEqual, randomTokenBase64Url, sha256Hex } from '../lib/crypto.js';
import { ApiHttpError, buildAuditInsert, executeAtomicBatch, requireDb } from '../lib/d1.js';
import { checkAndIncrementRateLimit, recordSecurityEvent } from '../lib/security-events.js';
import { parseValidatedJson } from '../lib/validation.js';
import {
  requireAuth,
  requireCsrf,
  requireRecentAuth,
  SESSION_ABSOLUTE_TTL_SECONDS,
  SESSION_IDLE_TTL_SECONDS,
} from '../middleware/auth.js';
import type { AppEnv } from '../types.js';

const OTP_TTL_SECONDS = 300; // 5 minutes
const OTP_RESEND_COOLDOWN_SECONDS = 60;
const OTP_MAX_ATTEMPTS = 5;

function isIsolatedTestOtpAllowed(c: Context<AppEnv>): boolean {
  return c.env?.APP_ENV === 'test' && c.env?.OTP_CHANNEL_MODE === 'isolated_test';
}

function generateSixDigitCsprngOtp(): string {
  const buf = new Uint32Array(1);
  // Rejection sampling to avoid modulo bias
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

function resolveOtpPepper(c: Context<AppEnv>): string {
  const configured = c.env?.OTP_PEPPER_SECRET?.trim() ?? '';
  if (configured.length >= 16) {
    return configured;
  }
  if (isIsolatedTestOtpAllowed(c)) {
    return 'isolated-test-only-otp-hmac-pepper-2026';
  }
  throw new ApiHttpError(
    503,
    'OTP_PROVIDER_DISABLED',
    'OTP channels are disabled in this environment.',
  );
}

// Isolated test-only sink hook (never populated or readable in staging/production)
const isolatedTestOtpSink = new Map<string, string>();
export function readIsolatedTestOtpForTestOnly(challengeId: string): string | undefined {
  return isolatedTestOtpSink.get(challengeId);
}

export function createPhase9IdentityOtpRoutes(): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  // 1. List Canonical Verified & Pending Contacts for Authenticated User
  router.get('/auth/contacts', requireAuth, async (c) => {
    c.header('Cache-Control', 'no-store, private');
    const db = requireDb(c.env?.DB);
    const user = c.get('user')!;
    const rows = await db
      .prepare(
        `SELECT id, contact_type, contact_value, verified_at, verification_provenance, created_at
         FROM user_contacts
         WHERE user_id = ? AND revoked_at IS NULL
         ORDER BY created_at ASC`,
      )
      .bind(user.id)
      .all();

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: {
        otp_channels_enabled: false,
        contacts: rows.results ?? [],
      },
    });
  });

  // 2. Disabled OTP Request Endpoint (live staging returns 503; isolated_test runs full security flow)
  router.post('/auth/otp/request', async (c) => {
    c.header('Cache-Control', 'no-store, private');
    const db = requireDb(c.env?.DB);

    const isolatedTest = isIsolatedTestOtpAllowed(c);
    const brevoEmailEnabled = isBrevoEmailConfigured(c.env);

    if (!isolatedTest && !brevoEmailEnabled) {
      await recordSecurityEvent(db, {
        eventType: 'DISABLED_OTP_REQUEST_ATTEMPT',
        severity: 'info',
        route: '/api/v1/auth/otp/request',
        ip: c.req.header('cf-connecting-ip') ?? null,
      });
      throw new ApiHttpError(
        503,
        'OTP_PROVIDER_DISABLED',
        'One-time verification codes (Email, Mobile SMS, WhatsApp) are not enabled yet in this environment. Please sign in with your passkey or recover your account.',
        {
          messageKn:
            'ಇಮೇಲ್, ಮೊಬೈಲ್ SMS ಮತ್ತು WhatsApp ಪರಿಶೀಲನಾ ಕೋಡ್‌ಗಳು ಈ ಪರಿಸರದಲ್ಲಿ ಇನ್ನೂ ಸಕ್ರಿಯಗೊಂಡಿಲ್ಲ. ದಯವಿಟ್ಟು ಪಾಸ್‌ಕೀ ಬಳಸಿ ಸೈನ್ ಇನ್ ಮಾಡಿ ಅಥವಾ ಖಾತೆಯನ್ನು ಮರುಪಡೆಯಿರಿ.',
        },
      );
    }

    const body = await parseValidatedJson(c, otpRequestSchema);
    // Email OTP is restricted to password recovery/enrolment and contact
    // verification; normal login uses Email + Password or Passkey.
    if (!isolatedTest && (body.purpose === 'login_email' || body.purpose === 'login_phone')) {
      throw new ApiHttpError(
        403,
        'OTP_LOGIN_DISABLED',
        'Sign in with your email and password, or use your passkey. Email codes are for password recovery and verification.',
        {
          messageKn:
            'ಇಮೇಲ್ ಮತ್ತು ಪಾಸ್‌ವರ್ಡ್ ಅಥವಾ ಪಾಸ್‌ಕೀ ಮೂಲಕ ಲಾಗಿನ್ ಮಾಡಿ. ಇಮೇಲ್ ಕೋಡ್ ಪಾಸ್‌ವರ್ಡ್ ಮರುಹೊಂದಿಸಲು ಮತ್ತು ಪರಿಶೀಲನೆಗೆ ಮಾತ್ರ.',
        },
      );
    }
    const isEmailChannel = body.channel === 'email';
    if (!isolatedTest && !isEmailChannel) {
      throw new ApiHttpError(
        503,
        'OTP_PROVIDER_DISABLED',
        'SMS and WhatsApp verification codes are not enabled yet in this environment. Please use Passkey or Email.',
        {
          messageKn:
            'SMS ಮತ್ತು WhatsApp ಪರಿಶೀಲನಾ ಕೋಡ್‌ಗಳು ಇನ್ನೂ ಸಕ್ರಿಯಗೊಂಡಿಲ್ಲ. ದಯವಿಟ್ಟು ಪಾಸ್‌ಕೀ ಅಥವಾ ಇಮೇಲ್ ಬಳಸಿ.',
        },
      );
    }
    if (
      (isEmailChannel &&
        (body.purpose === 'login_phone' || body.purpose === 'register_phone')) ||
      (!isEmailChannel &&
        (body.purpose === 'login_email' || body.purpose === 'register_email'))
    ) {
      throw new ApiHttpError(
        400,
        'OTP_CHANNEL_PURPOSE_MISMATCH',
        'Please enter a matching contact for the chosen verification method.',
        {
          messageKn: 'ಆಯ್ಕೆ ಮಾಡಿದ ಪರಿಶೀಲನಾ ವಿಧಾನಕ್ಕೆ ಸರಿಯಾದ ಇಮೇಲ್ ಅಥವಾ ಮೊಬೈಲ್ ಸಂಖ್ಯೆಯನ್ನು ನಮೂದಿಸಿ.',
        },
      );
    }
    const normalizedDest = isEmailChannel
      ? normalizeEmailContact(body.destination)
      : normalizeE164Phone(body.destination);

    const now = new Date();
    const nowIso = now.toISOString();

    // Multi-dimensional rate limits (destination + IP + global)
    const ip = c.req.header('cf-connecting-ip') ?? 'local';
    for (const [bucket, max, win] of [
      [`otp:dest:${body.channel}:${normalizedDest}`, 5, 300],
      [`otp:ip:${ip}`, 15, 300],
      [`otp:global`, 200, 3600],
    ] as const) {
      const rl = await checkAndIncrementRateLimit(db, bucket, max, win);
      if (!rl.allowed) {
        c.header('Retry-After', String(rl.retryAfterSeconds));
        throw new ApiHttpError(
          429,
          'RATE_LIMIT_EXCEEDED',
          'Too many verification attempts. Please wait before requesting another code.',
        );
      }
    }

    // Resend cooldown check (60s)
    const recent = await db
      .prepare(
        `SELECT resend_available_at FROM otp_challenges
         WHERE channel = ? AND destination = ? AND purpose = ? AND consumed_at IS NULL
         ORDER BY created_at DESC LIMIT 1`,
      )
      .bind(body.channel, normalizedDest, body.purpose)
      .first<{ resend_available_at: string }>();

    if (recent && recent.resend_available_at > nowIso) {
      c.header('Retry-After', String(OTP_RESEND_COOLDOWN_SECONDS));
      throw new ApiHttpError(
        429,
        'OTP_RESEND_COOLDOWN',
        'Please wait 60 seconds before requesting a new verification code.',
      );
    }

    const challengeId = `otpc_${crypto.randomUUID()}`;
    const code = generateSixDigitCsprngOtp();
    const pepper = resolveOtpPepper(c);
    const hmacHex = await computeOtpHmacHex(
      pepper,
      buildOtpHmacPayload(challengeId, body.purpose, normalizedDest, code),
    );
    const expiresAt = new Date(now.getTime() + OTP_TTL_SECONDS * 1000).toISOString();
    const resendAvailableAt = new Date(
      now.getTime() + OTP_RESEND_COOLDOWN_SECONDS * 1000,
    ).toISOString();

    // Supersede any prior unconsumed OTP challenge for this destination & purpose
    // across channels so only the single user-chosen channel has an active code.
    await executeAtomicBatch(db, [
      db
        .prepare(
          `UPDATE otp_challenges SET consumed_at = ?
           WHERE destination = ? AND purpose = ? AND consumed_at IS NULL`,
        )
        .bind(nowIso, normalizedDest, body.purpose),
      db
        .prepare(
          `INSERT INTO otp_challenges (
            id, user_id, channel, destination, purpose, code_hmac_sha256,
            attempt_count, max_attempts, resend_available_at, expires_at, created_at
          ) VALUES (?, NULL, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
        )
        .bind(
          challengeId,
          body.channel,
          normalizedDest,
          body.purpose,
          hmacHex,
          OTP_MAX_ATTEMPTS,
          resendAvailableAt,
          expiresAt,
          nowIso,
        ),
    ]);

    if (isolatedTest) {
      // Isolated test-only sink; NEVER logged or returned in HTTP responses
      isolatedTestOtpSink.set(challengeId, code);
    } else if (isEmailChannel && brevoEmailEnabled) {
      try {
        await sendBrevoOtpEmail({
          env: c.env,
          toEmail: normalizedDest,
          code,
          ttlMinutes: Math.floor(OTP_TTL_SECONDS / 60),
          purpose: body.purpose,
        });
      } catch (err) {
        // Invalidate the challenge immediately if provider delivery fails so
        // no undelivered code can remain active.
        await db
          .prepare(`UPDATE otp_challenges SET consumed_at = ? WHERE id = ?`)
          .bind(new Date().toISOString(), challengeId)
          .run();
        throw err;
      }
    }

    // Generic anti-enumeration response — reports strictly the single chosen channel
    return c.json(
      {
        ok: true,
        request_id: c.get('requestId'),
        data: {
          challenge_id: challengeId,
          channel: body.channel,
          expires_in_seconds: OTP_TTL_SECONDS,
          resend_cooldown_seconds: OTP_RESEND_COOLDOWN_SECONDS,
          message: 'If eligible, a verification code has been issued.',
        },
      },
      202,
    );
  });

  // 3. Disabled OTP Verification Endpoint (Atomic single-use, constant-time, zero auto-merge)
  router.post('/auth/otp/verify', async (c) => {
    c.header('Cache-Control', 'no-store, private');
    const db = requireDb(c.env?.DB);

    const isolatedTest = isIsolatedTestOtpAllowed(c);
    const brevoEmailEnabled = isBrevoEmailConfigured(c.env);
    if (!isolatedTest && !brevoEmailEnabled) {
      throw new ApiHttpError(
        503,
        'OTP_PROVIDER_DISABLED',
        'One-time verification codes are not enabled yet in this environment.',
        {
          messageKn: 'ಪರಿಶೀಲನಾ ಕೋಡ್ ಸೇವೆ ಈ ಪರಿಸರದಲ್ಲಿ ಇನ್ನೂ ಸಕ್ರಿಯಗೊಂಡಿಲ್ಲ.',
        },
      );
    }

    const body = await parseValidatedJson(c, otpVerifySchema);
    if (!isolatedTest && (body.purpose === 'login_email' || body.purpose === 'login_phone')) {
      throw new ApiHttpError(
        403,
        'OTP_LOGIN_DISABLED',
        'Sign in with your email and password, or use your passkey.',
        {
          messageKn: 'ಇಮೇಲ್ ಮತ್ತು ಪಾಸ್‌ವರ್ಡ್ ಅಥವಾ ಪಾಸ್‌ಕೀ ಮೂಲಕ ಲಾಗಿನ್ ಮಾಡಿ.',
        },
      );
    }
    const now = new Date();
    const nowIso = now.toISOString();

    const ch = await db
      .prepare(`SELECT * FROM otp_challenges WHERE id = ?`)
      .bind(body.challengeId)
      .first<{
        id: string;
        user_id: string | null;
        channel: 'email' | 'sms' | 'whatsapp';
        destination: string;
        purpose: string;
        code_hmac_sha256: string;
        attempt_count: number;
        max_attempts: number;
        expires_at: string;
        consumed_at: string | null;
      }>();

    if (!ch || ch.consumed_at !== null || ch.expires_at <= nowIso || ch.purpose !== body.purpose) {
      throw new ApiHttpError(
        401,
        'OTP_INVALID_OR_EXPIRED',
        'Verification code is invalid, expired, or does not match this action.',
      );
    }

    if (!isolatedTest && ch.channel !== 'email') {
      throw new ApiHttpError(
        503,
        'OTP_PROVIDER_DISABLED',
        'SMS and WhatsApp verification codes are not enabled yet in this environment.',
      );
    }

    if (ch.attempt_count >= ch.max_attempts) {
      throw new ApiHttpError(
        429,
        'OTP_ATTEMPTS_EXCEEDED',
        'Maximum verification attempts exceeded. Request a new code.',
      );
    }

    const pepper = resolveOtpPepper(c);
    const candidateHmac = await computeOtpHmacHex(
      pepper,
      buildOtpHmacPayload(ch.id, body.purpose, ch.destination, body.code),
    );
    if (!constantTimeEqual(candidateHmac, ch.code_hmac_sha256)) {
      await db
        .prepare(`UPDATE otp_challenges SET attempt_count = attempt_count + 1 WHERE id = ?`)
        .bind(ch.id)
        .run();
      throw new ApiHttpError(401, 'OTP_INVALID_OR_EXPIRED', 'Invalid verification code.');
    }

    const contactType = ch.channel === 'email' ? 'email' : 'phone';
    const existingContact = await db
      .prepare(
        `SELECT user_id, verified_at FROM user_contacts
         WHERE contact_type = ? AND contact_value = ? AND revoked_at IS NULL`,
      )
      .bind(contactType, ch.destination)
      .first<{ user_id: string; verified_at: string | null }>();

    if (existingContact && !existingContact.verified_at) {
      throw new ApiHttpError(
        403,
        'UNVERIFIED_CONTACT_BLOCKED',
        'Unverified contacts cannot authenticate or merge accounts.',
      );
    }

    let targetUserId = existingContact?.user_id ?? null;
    const extraStmts: D1PreparedStatement[] = [];
    let isLegacyContactBackfill = false;

    // Cross-table conflict guard: if an active user_contacts row exists for this
    // normalized email, verify no OTHER active user row in `users` claims the
    // same email. Never silently pick one user or merge accounts.
    if (targetUserId && contactType === 'email') {
      const otherLegacyOwner = await db
        .prepare(
          `SELECT id FROM users
           WHERE lower(email) = ? AND status = 'active' AND id != ?
           LIMIT 1`,
        )
        .bind(ch.destination, targetUserId)
        .first<{ id: string }>();
      if (otherLegacyOwner) {
        throw new ApiHttpError(
          409,
          'ACCOUNT_CONFLICT',
          'Multiple accounts match this email address. Please contact support to resolve your account.',
          {
            messageKn:
              'ಈ ಇಮೇಲ್ ವಿಳಾಸಕ್ಕೆ ಹಲವು ಖಾತೆಗಳು ಹೊಂದಿಕೆಯಾಗುತ್ತಿವೆ. ದಯವಿಟ್ಟು ಬೆಂಬಲ ತಂಡವನ್ನು ಸಂಪರ್ಕಿಸಿ.',
          },
        );
      }
    }

    // Legacy account resolution (strictly AFTER HMAC verification succeeds):
    // If an active user exists in `users.email` without a `user_contacts` row,
    // link that exact user atomically ONLY when there is a single unambiguous owner.
    // Uses plain INSERT (never INSERT OR IGNORE) so any concurrent unique-index
    // conflict rolls back the entire D1 batch (OTP consumption + session creation).
    if (!targetUserId && contactType === 'email' && body.purpose === 'login_email') {
      const legacyUsers = await db
        .prepare(
          `SELECT id FROM users
           WHERE lower(email) = ? AND status = 'active'
           LIMIT 2`,
        )
        .bind(ch.destination)
        .all<{ id: string }>();

      const matches = legacyUsers.results ?? [];
      if (matches.length > 1) {
        throw new ApiHttpError(
          409,
          'ACCOUNT_CONFLICT',
          'Multiple accounts match this email address. Please contact support to resolve your account.',
          {
            messageKn:
              'ಈ ಇಮೇಲ್ ವಿಳಾಸಕ್ಕೆ ಹಲವು ಖಾತೆಗಳು ಹೊಂದಿಕೆಯಾಗುತ್ತಿವೆ. ದಯವಿಟ್ಟು ಬೆಂಬಲ ತಂಡವನ್ನು ಸಂಪರ್ಕಿಸಿ.',
          },
        );
      }

      if (matches.length === 1) {
        const legacyUserId = matches[0]!.id;
        targetUserId = legacyUserId;
        isLegacyContactBackfill = true;
        extraStmts.push(
          db
            .prepare(
              `INSERT INTO user_contacts (
                id, user_id, contact_type, contact_value, verified_at, verification_provenance, created_at, updated_at
              ) VALUES (?, ?, 'email', ?, ?, 'otp_email', ?, ?)`,
            )
            .bind(`uct_${crypto.randomUUID()}`, legacyUserId, ch.destination, nowIso, nowIso, nowIso),
        );
      }
    }

    if (!targetUserId) {
      if (body.purpose === 'login_email') {
        throw new ApiHttpError(
          401,
          'ACCOUNT_NOT_FOUND',
          'No Gahariel account is linked to this email yet. Create an account first.',
          {
            messageKn:
              'ಈ ಇಮೇಲ್‌ಗೆ ಇನ್ನೂ ಯಾವುದೇ ಗಹಾರಿಯೆಲ್ ಖಾತೆ ಲಿಂಕ್ ಆಗಿಲ್ಲ. ದಯವಿಟ್ಟು ಮೊದಲು ಹೊಸ ಖಾತೆ ತೆರೆಯಿರಿ.',
          },
        );
      }
      if (body.purpose !== 'register_phone' && body.purpose !== 'register_email') {
        throw new ApiHttpError(401, 'OTP_INVALID_OR_EXPIRED', 'Invalid verification code.');
      }
      targetUserId = `usr_${crypto.randomUUID()}`;
      const displayName =
        body.displayName ?? (contactType === 'phone' ? 'Gahariel User' : ch.destination);
      extraStmts.push(
        db
          .prepare(
            `INSERT INTO users (
              id, email, phone_e164, display_name, preferred_locale, high_contrast_pref,
              status, is_platform_admin, version, created_at, updated_at
            ) VALUES (?, ?, ?, ?, 'kn', 0, 'active', 0, 1, ?, ?)`,
          )
          .bind(
            targetUserId,
            contactType === 'email' ? ch.destination : null,
            contactType === 'phone' ? ch.destination : null,
            displayName,
            nowIso,
            nowIso,
          ),
        db
          .prepare(
            `INSERT INTO user_contacts (
              id, user_id, contact_type, contact_value, verified_at, verification_provenance, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            `uct_${crypto.randomUUID()}`,
            targetUserId,
            contactType,
            ch.destination,
            nowIso,
            ch.channel === 'email'
              ? 'otp_email'
              : ch.channel === 'whatsapp'
                ? 'otp_whatsapp'
                : 'otp_sms',
            nowIso,
            nowIso,
          ),
      );
    }

    const sessionId = `ses_${crypto.randomUUID()}`;
    const rawSessionToken = randomTokenBase64Url(32);
    const tokenHash = await sha256Hex(rawSessionToken);
    const csrfSecretHash = await sha256Hex(randomTokenBase64Url(24));
    const authMethod =
      ch.channel === 'email'
        ? 'otp_email'
        : ch.channel === 'whatsapp'
          ? 'otp_whatsapp'
          : 'otp_sms';
    const expiresAt = new Date(now.getTime() + SESSION_ABSOLUTE_TTL_SECONDS * 1000).toISOString();
    const idleExpiresAt = new Date(now.getTime() + SESSION_IDLE_TTL_SECONDS * 1000).toISOString();

    // Match passkey login tenant selection: select only an active membership
    // belonging to the authenticated user, ordered deterministically.
    const firstMembership = await db
      .prepare(
        `SELECT tenant_id FROM tenant_memberships
         WHERE user_id = ?1 AND status = 'active'
         ORDER BY joined_at ASC, tenant_id ASC LIMIT 1`,
      )
      .bind(targetUserId)
      .first<{ tenant_id: string }>();
    const activeTenantId = firstMembership?.tenant_id ?? null;

    try {
      await executeAtomicBatch(db, [
        db
          .prepare(`INSERT INTO otp_consumptions (challenge_id, consumed_at) VALUES (?, ?)`)
          .bind(ch.id, nowIso),
        db
          .prepare(`UPDATE otp_challenges SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL`)
          .bind(nowIso, ch.id),
        ...extraStmts,
        db
          .prepare(
            `INSERT INTO sessions (
              id, user_id, token_hash, csrf_secret_hash, active_tenant_id,
              auth_method, recent_auth_at, idle_expires_at, expires_at, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            sessionId,
            targetUserId,
            tokenHash,
            csrfSecretHash,
            activeTenantId,
            authMethod,
            nowIso,
            idleExpiresAt,
            expiresAt,
            nowIso,
          ),
      ]);
    } catch (err) {
      if (isLegacyContactBackfill) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.toLowerCase().includes('unique')) {
          throw new ApiHttpError(
            409,
            'ACCOUNT_CONFLICT',
            'This email address is already linked to another account. Please contact support to resolve your account.',
            {
              messageKn:
                'ಈ ಇಮೇಲ್ ವಿಳಾಸವು ಈಗಾಗಲೇ ಬೇರೆ ಖಾತೆಗೆ ಲಿಂಕ್ ಆಗಿದೆ. ದಯವಿಟ್ಟು ಬೆಂಬಲ ತಂಡವನ್ನು ಸಂಪರ್ಕಿಸಿ.',
            },
          );
        }
      }
      throw err;
    }

    isolatedTestOtpSink.delete(ch.id);
    setSessionCookie(c, rawSessionToken, SESSION_ABSOLUTE_TTL_SECONDS);
    const csrfToken = await sha256Hex(`${sessionId}:${csrfSecretHash}`);

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: {
        user_id: targetUserId,
        active_tenant_id: activeTenantId,
        auth_method: authMethod,
        channel: ch.channel,
        session_rotated: true,
        csrfToken,
      },
    });
  });

  // 4. Link Verified Contact to Existing Authenticated Account (Requires Passkey Step-Up)
  router.post(
    '/auth/contacts/link/request',
    requireAuth,
    requireRecentAuth,
    requireCsrf,
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      if (!isIsolatedTestOtpAllowed(c)) {
        throw new ApiHttpError(
          503,
          'OTP_PROVIDER_DISABLED',
          'Contact OTP verification is disabled in this environment.',
        );
      }

      const body = await parseValidatedJson(c, contactLinkRequestSchema);
      const normalized =
        body.contactType === 'email'
          ? normalizeEmailContact(body.contactValue)
          : normalizeE164Phone(body.contactValue);

      const conflict = await db
        .prepare(
          `SELECT user_id FROM user_contacts WHERE contact_type = ? AND contact_value = ? AND revoked_at IS NULL`,
        )
        .bind(body.contactType, normalized)
        .first<{ user_id: string }>();
      if (conflict && conflict.user_id !== user.id) {
        throw new ApiHttpError(
          409,
          'CONTACT_ALREADY_CLAIMED',
          'This contact identifier is already linked to another verified account.',
        );
      }

      const now = new Date();
      const nowIso = now.toISOString();
      const challengeId = `otpc_${crypto.randomUUID()}`;
      const code = generateSixDigitCsprngOtp();
      const pepper = resolveOtpPepper(c);
      const channel = body.contactType === 'email' ? 'email' : 'sms';
      const hmacHex = await computeOtpHmacHex(
        pepper,
        buildOtpHmacPayload(challengeId, 'link_contact', normalized, code),
      );

      await db
        .prepare(
          `INSERT INTO otp_challenges (
            id, user_id, channel, destination, purpose, code_hmac_sha256,
            attempt_count, max_attempts, resend_available_at, expires_at, created_at
          ) VALUES (?, ?, ?, ?, 'link_contact', ?, 0, ?, ?, ?, ?)`,
        )
        .bind(
          challengeId,
          user.id,
          channel,
          normalized,
          hmacHex,
          OTP_MAX_ATTEMPTS,
          new Date(now.getTime() + OTP_RESEND_COOLDOWN_SECONDS * 1000).toISOString(),
          new Date(now.getTime() + OTP_TTL_SECONDS * 1000).toISOString(),
          nowIso,
        )
        .run();

      isolatedTestOtpSink.set(challengeId, code);
      return c.json(
        {
          ok: true,
          request_id: c.get('requestId'),
          data: { challenge_id: challengeId, expires_in_seconds: OTP_TTL_SECONDS },
        },
        202,
      );
    },
  );

  router.post(
    '/auth/contacts/link/verify',
    requireAuth,
    requireRecentAuth,
    requireCsrf,
    async (c) => {
      c.header('Cache-Control', 'no-store, private');
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      if (!isIsolatedTestOtpAllowed(c)) {
        throw new ApiHttpError(
          503,
          'OTP_PROVIDER_DISABLED',
          'Contact OTP verification is disabled in this environment.',
        );
      }

      const body = await parseValidatedJson(c, contactLinkVerifySchema);
      const nowIso = new Date().toISOString();
      const ch = await db
        .prepare(
          `SELECT * FROM otp_challenges WHERE id = ? AND user_id = ? AND purpose = 'link_contact'`,
        )
        .bind(body.challengeId, user.id)
        .first<{
          id: string;
          channel: 'email' | 'sms' | 'whatsapp';
          destination: string;
          code_hmac_sha256: string;
          attempt_count: number;
          max_attempts: number;
          expires_at: string;
          consumed_at: string | null;
        }>();

      if (!ch || ch.consumed_at !== null || ch.expires_at <= nowIso) {
        throw new ApiHttpError(
          401,
          'OTP_INVALID_OR_EXPIRED',
          'Verification code invalid or expired.',
        );
      }
      if (ch.attempt_count >= ch.max_attempts) {
        throw new ApiHttpError(429, 'OTP_ATTEMPTS_EXCEEDED', 'Maximum attempts exceeded.');
      }

      const pepper = resolveOtpPepper(c);
      const candidateHmac = await computeOtpHmacHex(
        pepper,
        buildOtpHmacPayload(ch.id, 'link_contact', ch.destination, body.code),
      );
      if (!constantTimeEqual(candidateHmac, ch.code_hmac_sha256)) {
        await db
          .prepare(`UPDATE otp_challenges SET attempt_count = attempt_count + 1 WHERE id = ?`)
          .bind(ch.id)
          .run();
        throw new ApiHttpError(401, 'OTP_INVALID_OR_EXPIRED', 'Invalid verification code.');
      }

      const contactType = ch.channel === 'email' ? 'email' : 'phone';
      const contactId = `uct_${crypto.randomUUID()}`;
      await executeAtomicBatch(db, [
        db
          .prepare(`INSERT INTO otp_consumptions (challenge_id, consumed_at) VALUES (?, ?)`)
          .bind(ch.id, nowIso),
        db
          .prepare(`UPDATE otp_challenges SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL`)
          .bind(nowIso, ch.id),
        db
          .prepare(
            `INSERT INTO user_contacts (
              id, user_id, contact_type, contact_value, verified_at, verification_provenance, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            contactId,
            user.id,
            contactType,
            ch.destination,
            nowIso,
            ch.channel === 'email'
              ? 'otp_email'
              : ch.channel === 'whatsapp'
                ? 'otp_whatsapp'
                : 'otp_sms',
            nowIso,
            nowIso,
          ),
        buildAuditInsert(db, {
          tenantId: c.get('activeMembership')?.tenantId ?? 'platform',
          actorUserId: user.id,
          actorRole: c.get('activeMembership')?.roleCode ?? 'platform_admin',
          action: 'VERIFIED_CONTACT_LINKED',
          entityType: 'user_contact',
          entityId: contactId,
          correlationId: c.get('requestId'),
          details: { contactType },
          createdAt: nowIso,
        }),
      ]);

      isolatedTestOtpSink.delete(ch.id);
      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { linked: true, contact_type: contactType, contact_value: ch.destination },
      });
    },
  );

  return router;
}
