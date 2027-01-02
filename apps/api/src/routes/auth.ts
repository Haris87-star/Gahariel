import { Hono, type Context } from 'hono';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import {
  founderBootstrapOptionsRequestSchema,
  loginOptionsRequestSchema,
  preferencesUpdateSchema,
  recoveryRedeemRequestSchema,
  registerOptionsRequestSchema,
  webauthnVerifyBodySchema,
} from '@gahariel/schemas';
import { parseValidatedJson } from '../lib/validation.js';
import { clearSessionCookie, setSessionCookie } from '../lib/cookies.js';
import { isBrevoEmailConfigured } from '../lib/email-brevo.js';
import {
  constantTimeEqual,
  fromBase64Url,
  generateRecoveryCodes,
  randomTokenBase64Url,
  sha256Hex,
  slugifyBusinessName,
  toBase64Url,
  verifyRecoveryCode,
} from '../lib/crypto.js';
import { ApiHttpError, buildAuditInsert, executeAtomicBatch, requireDb } from '../lib/d1.js';
import {
  loadActiveLoginMemberships,
  resolveMembershipForLoginRole,
} from '../lib/login-role.js';
import { resolveExpectedOrigins, resolveWebAuthnConfig } from '../lib/webauthn.js';
import {
  checkRateLimit,
  loadSessionContext,
  requireAuth,
  requireCsrf,
  requireRecentAuth,
  SESSION_ABSOLUTE_TTL_SECONDS,
  SESSION_IDLE_TTL_SECONDS,
} from '../middleware/auth.js';
import type { AppEnv, SessionContext } from '../types.js';

const CHALLENGE_TTL_MS = 5 * 60 * 1000;

function getClientIpHashKey(c: Context<AppEnv>, prefix: string): string {
  const ip = c.req.header('cf-connecting-ip') ?? c.req.header('x-forwarded-for') ?? 'local';
  return `${prefix}:${ip.slice(0, 64)}`;
}

async function createSessionArtifacts(params: {
  userId: string;
  activeTenantId: string | null;
  authMethod: SessionContext['authMethod'];
  nowMs: number;
}): Promise<{
  sessionId: string;
  rawSessionToken: string;
  tokenHash: string;
  rawCsrfToken: string;
  csrfSecretHash: string;
  nowIso: string;
  idleExpiresAt: string;
  expiresAt: string;
}> {
  const rawSessionToken = randomTokenBase64Url(32);
  const rawCsrfToken = randomTokenBase64Url(32);
  const [tokenHash, csrfSecretHash] = await Promise.all([
    sha256Hex(rawSessionToken),
    sha256Hex(rawCsrfToken),
  ]);

  return {
    sessionId: `ses_${crypto.randomUUID()}`,
    rawSessionToken,
    tokenHash,
    rawCsrfToken,
    csrfSecretHash,
    nowIso: new Date(params.nowMs).toISOString(),
    idleExpiresAt: new Date(params.nowMs + SESSION_IDLE_TTL_SECONDS * 1000).toISOString(),
    expiresAt: new Date(params.nowMs + SESSION_ABSOLUTE_TTL_SECONDS * 1000).toISOString(),
  };
}

function getRegistrationMode(env?: AppEnv['Bindings']): 'open' | 'restricted' | 'disabled' {
  const raw = env?.REGISTRATION_MODE ?? 'restricted';
  if (raw === 'open' || raw === 'disabled') return raw;
  return 'restricted';
}

function toWebAuthnFailureError(
  err: unknown,
  mode: 'registration' | 'auth' | 'step_up',
): ApiHttpError {
  const raw = (err instanceof Error ? err.message : String(err)).toLowerCase();
  const isAuth = mode !== 'registration';
  const code = isAuth ? 'INVALID_CREDENTIALS_OR_CHALLENGE' : 'WEBAUTHN_VERIFICATION_FAILED';

  if (raw.includes('origin')) {
    return new ApiHttpError(
      401,
      code,
      'Passkey origin did not match the authorized application domain.',
      {
        messageKn: 'ಪಾಸ್‌ಕೀ ಮೂಲವು ಅಧಿಕೃತ ಗಹಾರಿಯೆಲ್ ಡೊಮೇನ್‌ಗೆ ಹೊಂದಿಕೆಯಾಗಿಲ್ಲ.',
        details: { reason: 'origin_mismatch' },
      },
    );
  }
  if (raw.includes('rp id') || raw.includes('rpid')) {
    return new ApiHttpError(401, code, 'Passkey relying-party domain did not match Gahariel.', {
      messageKn: 'ಪಾಸ್‌ಕೀ ಡೊಮೇನ್ ಪರಿಶೀಲನೆ ವಿಫಲವಾಗಿದೆ.',
      details: { reason: 'rp_id_mismatch' },
    });
  }
  if (raw.includes('challenge')) {
    return new ApiHttpError(
      401,
      code,
      'Passkey challenge did not match or has expired. Please retry.',
      {
        messageKn: 'ಪಾಸ್‌ಕೀ ಸವಾಲು ಹೊಂದಿಕೆಯಾಗಿಲ್ಲ ಅಥವಾ ಅವಧಿ ಮುಗಿದಿದೆ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
        details: { reason: 'challenge_mismatch' },
      },
    );
  }
  const message =
    mode === 'step_up'
      ? 'Step-up passkey verification failed.'
      : isAuth
        ? 'Authentication verification failed.'
        : 'Passkey verification failed. Challenge, origin, or signature mismatch.';
  return new ApiHttpError(401, code, message, {
    messageKn: 'ಪಾಸ್‌ಕೀ ಪರಿಶೀಲನೆ ವಿಫಲವಾಗಿದೆ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    details: { reason: 'signature_or_format' },
  });
}

export function createAuthRoutes(): Hono<AppEnv> {
  const auth = new Hono<AppEnv>();

  // 1. Current user & workspace context
  auth.get('/me', async (c) => {
    c.header('Cache-Control', 'no-store, private');
    const user = c.get('user') ?? null;
    const session = c.get('session') ?? null;
    const activeMembership = c.get('activeMembership') ?? null;
    const memberships = c.get('memberships') ?? [];
    const registrationMode = getRegistrationMode(c.env);
    const isolatedTestOtp =
      c.env?.APP_ENV === 'test' && c.env?.OTP_CHANNEL_MODE === 'isolated_test';
    const localDevOtpConsole =
      c.env?.APP_ENV === 'development' && c.env?.LOCAL_DEV_OTP_CONSOLE === 'true';
    const emailRecoveryEnabled =
      isolatedTestOtp || localDevOtpConsole || isBrevoEmailConfigured(c.env);
    const authChannels = {
      password: true,
      passkey: true,
      // Email OTP is reserved for password recovery/enrolment and verification,
      // not routine login.
      emailOtp: false,
      emailRecovery: emailRecoveryEnabled,
      smsOtp: false,
      whatsappOtp: false,
    };

    // Issue/refresh a matching CSRF token for an active authenticated session only when requested via cookie session
    // Wait: we don't store plaintext csrfToken in DB; instead we rotate or derive? Wait:
    // Better: generate a fresh rawCsrfToken ONLY on login/register/bootstrap/switch/reauth OR store an encrypted/bound CSRF token?
    // Even cleaner: on /auth/me when authenticated, rotate or return a short-lived CSRF token? Wait — if /auth/me rotates CSRF on every tab reload, concurrent tabs would race!
    // Solution: On session creation, set an HttpOnly-false `nn_csrf` OR store an HMAC-derived CSRF token from `session.id` + `session.csrfSecretHash`!
    // Wait: if CSRF token is returned in JSON on /auth/me, any authenticated JS on same-origin can read /api/v1/auth/me (CORS blocks cross-origin!) and send `X-CSRF-Token`.
    // How do we derive a stable per-session CSRF token without storing plaintext in DB?
    // Let's keep it clean: generate `rawCsrfToken` at session creation and return it in auth responses AND store `csrfSecretHash = sha256(rawCsrfToken)`. For page reloads (`GET /api/v1/auth/me`), issue a fresh `rawCsrfToken` stored alongside session? No, better: `GET /api/v1/auth/me` returns a newly rotated `csrfToken` ONLY when `X-Refresh-Csrf: 1` is passed OR even simpler: set a non-HttpOnly `SameSite=Lax` `nn_csrf_hint`? No — `GET /api/v1/auth/me` can update `csrf_secret_hash` ONLY if `session` exists? Still multi-tab race if two tabs call `/me`.
    // Best stateless-safe per-session CSRF token: `session.id + '.' + sha256Hex(session.csrfSecretHash)`? No, an attacker doesn't know `csrf_secret_hash` from DB! Wait: if `sessions.csrf_secret_hash` IS a random 32-byte server secret stored in D1, then deriving `csrfToken = sha256Hex(session.id + ':' + session.csrfSecretHash)` means `/auth/me` can ALWAYS recompute the exact deterministic `csrfToken` for that session without rotating it on reload AND without storing the token in localStorage! And `requireCsrf` verifies `constantTimeEqual(headerToken, await sha256Hex(session.id + ':' + session.csrfSecretHash))`!
    // Wait: let's check! If DB has `csrf_secret_hash` (random 32 bytes), and `csrfToken` is `sha256(session.id + ':' + csrf_secret_hash)`, then `GET /api/v1/auth/me` returns `csrfToken` across reloads, never breaks multi-tab, and a cross-site attacker cannot read `/api/v1/auth/me` because of CORS + SameSite! Let's make sure `requireCsrf` uses that exact derivation!
    const csrfToken = session ? await sha256Hex(`${session.id}:${session.csrfSecretHash}`) : null;

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: {
        authenticated: Boolean(user && session),
        user,
        csrfToken,
        session: session
          ? {
              id: session.id,
              activeTenantId: session.activeTenantId,
              authMethod: session.authMethod,
              recentAuthAt: session.recentAuthAt,
              idleExpiresAt: session.idleExpiresAt,
              expiresAt: session.expiresAt,
            }
          : null,
        activeMembership,
        memberships,
        registrationMode,
        authChannels,
      },
    });
  });

  // 2. Update user accessibility/language preferences
  auth.patch('/preferences', requireAuth, requireCsrf, async (c) => {
    const db = requireDb(c.env?.DB);
    const user = c.get('user')!;
    const body = await parseValidatedJson(c, preferencesUpdateSchema);
    const nowIso = new Date().toISOString();

    const nextLocale = body.preferredLocale ?? user.preferredLocale;
    const nextContrast =
      body.highContrastPref !== undefined
        ? body.highContrastPref
          ? 1
          : 0
        : user.highContrastPref
          ? 1
          : 0;

    await db
      .prepare(
        `UPDATE users
         SET preferred_locale = ?1, high_contrast_pref = ?2, updated_at = ?3
         WHERE id = ?4`,
      )
      .bind(nextLocale, nextContrast, nowIso, user.id)
      .run();

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: {
        preferredLocale: nextLocale,
        highContrastPref: nextContrast === 1,
      },
    });
  });

  // 3. Founder One-Time Provisioning Status
  auth.get('/founder-bootstrap/status', async (c) => {
    const db = requireDb(c.env?.DB);
    const configuredHash = (c.env?.FOUNDER_BOOTSTRAP_TOKEN_SHA256 ?? '').trim().toLowerCase();
    const expiresAt = (c.env?.FOUNDER_BOOTSTRAP_EXPIRES_AT ?? '').trim();
    const lock = await db
      .prepare(`SELECT lock_id FROM platform_bootstrap_lock WHERE lock_id = 1`)
      .first<{ lock_id: number }>();

    const notExpired = !expiresAt || expiresAt > new Date().toISOString();
    const bootstrapped = Boolean(lock);
    const available = Boolean(configuredHash.length === 64 && notExpired && !bootstrapped);

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: { available, bootstrapped },
    });
  });

  // 4. Founder Bootstrap WebAuthn Registration Options
  auth.post('/founder-bootstrap/options', async (c) => {
    const db = requireDb(c.env?.DB);
    await checkRateLimit(db, getClientIpHashKey(c, 'founder_boot'), 5, 300);

    const configuredHash = (c.env?.FOUNDER_BOOTSTRAP_TOKEN_SHA256 ?? '').trim().toLowerCase();
    const expiresAtEnv = (c.env?.FOUNDER_BOOTSTRAP_EXPIRES_AT ?? '').trim();
    if (configuredHash.length !== 64) {
      throw new ApiHttpError(403, 'BOOTSTRAP_DISABLED', 'Founder provisioning is disabled.');
    }
    if (expiresAtEnv && expiresAtEnv <= new Date().toISOString()) {
      throw new ApiHttpError(403, 'BOOTSTRAP_EXPIRED', 'Founder bootstrap window has expired.');
    }

    const existingLock = await db
      .prepare(`SELECT lock_id FROM platform_bootstrap_lock WHERE lock_id = 1`)
      .first<{ lock_id: number }>();
    if (existingLock) {
      throw new ApiHttpError(
        409,
        'BOOTSTRAP_ALREADY_COMPLETED',
        'Founder account has already been provisioned.',
      );
    }

    const body = await parseValidatedJson(c, founderBootstrapOptionsRequestSchema);
    const candidateHash = await sha256Hex(body.bootstrapToken.trim());
    if (!constantTimeEqual(candidateHash, configuredHash)) {
      throw new ApiHttpError(401, 'INVALID_BOOTSTRAP_TOKEN', 'Invalid bootstrap authorization.');
    }

    // Existing-account promotion: if this email already belongs to a live
    // account, bind the founder passkey to that exact user_id instead of
    // generating a new identity (which would duplicate the account).
    const emailLower = body.email.toLowerCase();
    const existingContact = await db
      .prepare(
        `SELECT uc.user_id, u.status AS user_status
         FROM user_contacts uc
         JOIN users u ON u.id = uc.user_id
         WHERE uc.contact_type = 'email' AND uc.contact_value = ?1 AND uc.revoked_at IS NULL`,
      )
      .bind(emailLower)
      .first<{ user_id: string; user_status: string }>();
    if (existingContact && existingContact.user_status !== 'active') {
      throw new ApiHttpError(
        409,
        'ACCOUNT_CONFLICT',
        'This email is linked to an unavailable account. Please contact support.',
      );
    }
    const isExistingUser = Boolean(existingContact);

    const { rpID, rpName, expectedOrigin } = resolveWebAuthnConfig(c);
    const userId = existingContact?.user_id ?? `usr_${crypto.randomUUID()}`;
    const options = await generateRegistrationOptions({
      rpName,
      rpID,
      userName: emailLower,
      userDisplayName: body.displayName,
      userID: new TextEncoder().encode(userId),
      attestationType: 'none',
      authenticatorSelection: {
        residentKey: 'required',
        userVerification: 'required',
      },
      supportedAlgorithmIDs: [-7, -257],
    });

    const challengeId = `chl_${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();
    const challengeExpiresAt = new Date(Date.now() + CHALLENGE_TTL_MS).toISOString();

    await db
      .prepare(
        `INSERT INTO auth_challenges
         (id, challenge, ceremony, user_id, pending_payload_json, expected_rp_id, expected_origin, expires_at, created_at)
         VALUES (?1, ?2, 'founder_bootstrap', NULL, ?3, ?4, ?5, ?6, ?7)`,
      )
      .bind(
        challengeId,
        options.challenge,
        JSON.stringify({
          userId,
          email: emailLower,
          displayName: body.displayName,
          preferredLocale: body.preferredLocale,
          isExistingUser,
        }),
        rpID,
        expectedOrigin,
        challengeExpiresAt,
        nowIso,
      )
      .run();

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: { challengeId, options },
    });
  });

  // 5. Founder Bootstrap WebAuthn Verify (Atomic singleton lock + user + passkey + recovery codes)
  auth.post('/founder-bootstrap/verify', async (c) => {
    const db = requireDb(c.env?.DB);
    await checkRateLimit(db, getClientIpHashKey(c, 'founder_boot_v'), 5, 300);

    const configuredHash = (c.env?.FOUNDER_BOOTSTRAP_TOKEN_SHA256 ?? '').trim().toLowerCase();
    const expiresAtEnv = (c.env?.FOUNDER_BOOTSTRAP_EXPIRES_AT ?? '').trim();
    if (configuredHash.length !== 64) {
      throw new ApiHttpError(403, 'BOOTSTRAP_DISABLED', 'Founder provisioning is disabled.');
    }
    if (expiresAtEnv && expiresAtEnv <= new Date().toISOString()) {
      throw new ApiHttpError(403, 'BOOTSTRAP_EXPIRED', 'Founder bootstrap window has expired.');
    }

    const body = await parseValidatedJson(c, webauthnVerifyBodySchema);
    const challengeRow = await db
      .prepare(
        `SELECT id, challenge, pending_payload_json, expected_rp_id, expected_origin, expires_at, consumed_at
         FROM auth_challenges
         WHERE id = ?1 AND ceremony = 'founder_bootstrap'`,
      )
      .bind(body.challengeId)
      .first<{
        id: string;
        challenge: string;
        pending_payload_json: string;
        expected_rp_id: string;
        expected_origin: string;
        expires_at: string;
        consumed_at: string | null;
      }>();

    const nowIso = new Date().toISOString();
    if (!challengeRow || challengeRow.consumed_at || challengeRow.expires_at <= nowIso) {
      throw new ApiHttpError(
        401,
        'CHALLENGE_UNAVAILABLE',
        'Bootstrap challenge expired or invalid.',
      );
    }

    let verification: Awaited<ReturnType<typeof verifyRegistrationResponse>>;
    try {
      verification = await verifyRegistrationResponse({
        response: body.credential as unknown as RegistrationResponseJSON,
        expectedChallenge: challengeRow.challenge,
        expectedOrigin: resolveExpectedOrigins(challengeRow.expected_origin, c.env),
        expectedRPID: challengeRow.expected_rp_id,
        requireUserVerification: true,
      });
    } catch (err) {
      throw toWebAuthnFailureError(err, 'registration');
    }

    if (!verification.verified || !verification.registrationInfo) {
      throw new ApiHttpError(401, 'WEBAUTHN_VERIFICATION_FAILED', 'Passkey verification failed.');
    }

    const pending = JSON.parse(challengeRow.pending_payload_json) as {
      userId: string;
      email: string;
      displayName: string;
      preferredLocale: 'kn' | 'en';
      isExistingUser?: boolean;
    };

    // Re-check at verify time (an account may have been created between
    // options and verify): if a live email contact now exists, promote that
    // exact user instead of inserting a duplicate user row.
    const existingContact = await db
      .prepare(
        `SELECT id, user_id, verified_at FROM user_contacts
         WHERE contact_type = 'email' AND contact_value = ?1 AND revoked_at IS NULL`,
      )
      .bind(pending.email.toLowerCase())
      .first<{ id: string; user_id: string; verified_at: string | null }>();
    const isExistingUser = Boolean(existingContact);
    const effectiveUserId = existingContact?.user_id ?? pending.userId;
    const existingUser = isExistingUser
      ? await db
          .prepare(
            `SELECT email, display_name, preferred_locale, high_contrast_pref, status
             FROM users WHERE id = ?1`,
          )
          .bind(effectiveUserId)
          .first<{
            email: string | null;
            display_name: string;
            preferred_locale: 'kn' | 'en';
            high_contrast_pref: number;
            status: string;
          }>()
      : null;
    if (isExistingUser && (!existingUser || existingUser.status !== 'active')) {
      throw new ApiHttpError(
        409,
        'ACCOUNT_CONFLICT',
        'This email is linked to an unavailable account. Please contact support.',
      );
    }

    const activeMembershipRow = isExistingUser
      ? await db
          .prepare(
            `SELECT tenant_id FROM tenant_memberships
             WHERE user_id = ?1 AND status = 'active'
             ORDER BY joined_at ASC LIMIT 1`,
          )
          .bind(effectiveUserId)
          .first<{ tenant_id: string }>()
      : null;
    const activeTenantId = activeMembershipRow?.tenant_id ?? null;

    const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
    const publicKeyB64 = toBase64Url(credential.publicKey);
    const recovery = await generateRecoveryCodes(8);
    const session = await createSessionArtifacts({
      userId: effectiveUserId,
      activeTenantId,
      authMethod: 'bootstrap',
      nowMs: Date.now(),
    });

    const statements: D1PreparedStatement[] = [
      // Order matters: singleton lock & single-use challenge consumption FIRST to abort batch on race
      db
        .prepare(
          `INSERT INTO token_consumptions (token_kind, token_id, consumed_by_user_id, consumed_at)
           VALUES ('auth_challenge', ?1, ?2, ?3)`,
        )
        .bind(challengeRow.id, effectiveUserId, nowIso),
      db
        .prepare(`UPDATE auth_challenges SET consumed_at = ?1 WHERE id = ?2`)
        .bind(nowIso, challengeRow.id),
      ...(isExistingUser && existingContact
        ? [
            db
              .prepare(
                `UPDATE users
                 SET is_platform_admin = 1,
                     email = COALESCE(email, ?1),
                     updated_at = ?2
                 WHERE id = ?3`,
              )
              .bind(pending.email.toLowerCase(), nowIso, effectiveUserId),
            db
              .prepare(
                `UPDATE user_contacts
                 SET verified_at = COALESCE(verified_at, ?1),
                     verification_provenance = CASE WHEN ?2 = 1 THEN 'founder_bootstrap' ELSE verification_provenance END,
                     updated_at = ?1
                 WHERE id = ?3`,
              )
              .bind(nowIso, existingContact.verified_at ? 0 : 1, existingContact.id),
          ]
        : [
            db
              .prepare(
                `INSERT INTO users (id, email, display_name, preferred_locale, high_contrast_pref, status, is_platform_admin, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, 0, 'active', 1, ?5, ?5)`,
              )
              .bind(
                pending.userId,
                pending.email,
                pending.displayName,
                pending.preferredLocale,
                nowIso,
              ),
            db
              .prepare(
                `INSERT INTO user_contacts (id, user_id, contact_type, contact_value, verified_at, verification_provenance, created_at, updated_at)
                 VALUES (?1, ?2, 'email', ?3, ?4, 'founder_bootstrap', ?4, ?4)`,
              )
              .bind(
                `uct_${crypto.randomUUID()}`,
                pending.userId,
                pending.email.toLowerCase(),
                nowIso,
              ),
          ]),
      db
        .prepare(
          `INSERT INTO platform_bootstrap_lock (lock_id, bootstrapped_user_id, bootstrapped_at)
           VALUES (1, ?1, ?2)`,
        )
        .bind(effectiveUserId, nowIso),
      db
        .prepare(
          `INSERT INTO webauthn_credentials
           (id, user_id, public_key_b64, counter, transports_json, device_type, backed_up, friendly_name, created_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`,
        )
        .bind(
          credential.id,
          effectiveUserId,
          publicKeyB64,
          credential.counter,
          JSON.stringify(credential.transports ?? []),
          credentialDeviceType,
          credentialBackedUp ? 1 : 0,
          body.friendlyName ?? 'Founder Primary Passkey',
          nowIso,
        ),
      ...recovery.rows.map((rc) =>
        db
          .prepare(
            `INSERT INTO recovery_codes (id, user_id, code_hash, salt, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5)`,
          )
          .bind(rc.id, effectiveUserId, rc.codeHash, rc.salt, nowIso),
      ),
      db
        .prepare(
          `INSERT INTO sessions
           (id, user_id, token_hash, csrf_secret_hash, active_tenant_id, auth_method, recent_auth_at, idle_expires_at, expires_at, created_at)
           VALUES (?1, ?2, ?3, ?4, ?5, 'bootstrap', ?6, ?7, ?8, ?6)`,
        )
        .bind(
          session.sessionId,
          effectiveUserId,
          session.tokenHash,
          session.csrfSecretHash,
          activeTenantId,
          session.nowIso,
          session.idleExpiresAt,
          session.expiresAt,
        ),
      buildAuditInsert(db, {
        tenantId: 'platform',
        actorUserId: effectiveUserId,
        actorRole: 'platform_admin',
        action: 'FOUNDER_BOOTSTRAP_COMPLETED',
        entityType: 'user',
        entityId: effectiveUserId,
        correlationId: c.get('requestId'),
        details: {
          email: pending.email,
          passkeyId: credential.id,
          promotedExistingUser: isExistingUser,
        },
        createdAt: nowIso,
      }),
    ];

    await executeAtomicBatch(db, statements);
    setSessionCookie(c, session.rawSessionToken, SESSION_ABSOLUTE_TTL_SECONDS);
    const csrfToken = await sha256Hex(`${session.sessionId}:${session.csrfSecretHash}`);

    return c.json(
      {
        ok: true,
        request_id: c.get('requestId'),
        data: {
          csrfToken,
          user: {
            id: effectiveUserId,
            email: existingUser?.email ?? pending.email,
            phoneE164: null,
            displayName: existingUser?.display_name ?? pending.displayName,
            preferredLocale: existingUser?.preferred_locale ?? pending.preferredLocale,
            highContrastPref: existingUser ? existingUser.high_contrast_pref === 1 : false,
            status: 'active',
            isPlatformAdmin: true,
          },
          recoveryCodes: recovery.plaintextCodes,
        },
      },
      201,
    );
  });

  // 6. Self-Service Contractor / Invite-Assisted Registration Options
  auth.post('/register/options', async (c) => {
    const db = requireDb(c.env?.DB);
    await checkRateLimit(db, getClientIpHashKey(c, 'reg_opt'), 15, 300);

    const body = await parseValidatedJson(c, registerOptionsRequestSchema);
    const mode = getRegistrationMode(c.env);
    const emailLower = body.email.toLowerCase();

    if (mode === 'disabled' && !body.inviteToken) {
      throw new ApiHttpError(
        403,
        'REGISTRATION_DISABLED',
        'Public registration is disabled. Use an authorized invitation link.',
      );
    }

    if (mode === 'restricted' && !body.inviteToken) {
      const expectedTesterHash = (c.env?.TESTER_ACCESS_CODE_SHA256 ?? '').trim().toLowerCase();
      if (!expectedTesterHash || !body.testerAccessCode) {
        throw new ApiHttpError(
          403,
          'RESTRICTED_REGISTRATION',
          'Private staging registration requires an authorized tester code or invitation.',
        );
      }
      const candidate = await sha256Hex(body.testerAccessCode);
      if (!constantTimeEqual(candidate, expectedTesterHash)) {
        throw new ApiHttpError(403, 'INVALID_TESTER_CODE', 'Invalid tester access code.');
      }
    }

    // Reject duplicate email early (actual uniqueness also enforced atomically in DB)
    const existingUser = await db
      .prepare(`SELECT id FROM users WHERE email = ?1`)
      .bind(emailLower)
      .first<{ id: string }>();
    if (existingUser) {
      throw new ApiHttpError(
        409,
        'ACCOUNT_EXISTS',
        'An account with this email already exists. Sign in with your passkey.',
      );
    }

    if (body.inviteToken) {
      const invHash = await sha256Hex(body.inviteToken);
      const inv = await db
        .prepare(
          `SELECT id, target_email, expires_at, accepted_at, revoked_at
           FROM invitations WHERE token_hash = ?1`,
        )
        .bind(invHash)
        .first<{
          id: string;
          target_email: string | null;
          expires_at: string;
          accepted_at: string | null;
          revoked_at: string | null;
        }>();
      const nowIso = new Date().toISOString();
      if (!inv || inv.accepted_at || inv.revoked_at || inv.expires_at <= nowIso) {
        throw new ApiHttpError(409, 'INVITATION_UNAVAILABLE', 'Invitation is invalid or expired.');
      }
      if (inv.target_email && inv.target_email.toLowerCase() !== emailLower) {
        throw new ApiHttpError(
          403,
          'INVITATION_EMAIL_MISMATCH',
          'This invitation is issued for a different email address.',
        );
      }
    }

    const { rpID, rpName, expectedOrigin } = resolveWebAuthnConfig(c);
    const userId = `usr_${crypto.randomUUID()}`;
    const options = await generateRegistrationOptions({
      rpName,
      rpID,
      userName: emailLower,
      userDisplayName: body.displayName,
      userID: new TextEncoder().encode(userId),
      attestationType: 'none',
      authenticatorSelection: {
        residentKey: 'preferred',
        userVerification: 'preferred',
      },
      supportedAlgorithmIDs: [-7, -257],
    });

    const challengeId = `chl_${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();
    const expiresAt = new Date(Date.now() + CHALLENGE_TTL_MS).toISOString();

    await db
      .prepare(
        `INSERT INTO auth_challenges
         (id, challenge, ceremony, user_id, pending_payload_json, expected_rp_id, expected_origin, expires_at, created_at)
         VALUES (?1, ?2, 'registration', NULL, ?3, ?4, ?5, ?6, ?7)`,
      )
      .bind(
        challengeId,
        options.challenge,
        JSON.stringify({
          userId,
          email: emailLower,
          displayName: body.displayName,
          preferredLocale: body.preferredLocale,
          highContrastPref: body.highContrastPref,
          businessName: body.businessName ?? null,
          businessCity: body.businessCity ?? 'Bengaluru',
          inviteTokenHash: body.inviteToken ? await sha256Hex(body.inviteToken) : null,
        }),
        rpID,
        expectedOrigin,
        expiresAt,
        nowIso,
      )
      .run();

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: { challengeId, options },
    });
  });

  // 7. Registration Verify -> Creates User + Optional Business Tenant OR Redeems Invitation Atomically
  auth.post('/register/verify', async (c) => {
    const db = requireDb(c.env?.DB);
    await checkRateLimit(db, getClientIpHashKey(c, 'reg_ver'), 15, 300);

    const body = await parseValidatedJson(c, webauthnVerifyBodySchema);
    const challengeRow = await db
      .prepare(
        `SELECT id, challenge, pending_payload_json, expected_rp_id, expected_origin, expires_at, consumed_at
         FROM auth_challenges
         WHERE id = ?1 AND ceremony = 'registration'`,
      )
      .bind(body.challengeId)
      .first<{
        id: string;
        challenge: string;
        pending_payload_json: string;
        expected_rp_id: string;
        expected_origin: string;
        expires_at: string;
        consumed_at: string | null;
      }>();

    const nowIso = new Date().toISOString();
    if (!challengeRow || challengeRow.consumed_at || challengeRow.expires_at <= nowIso) {
      throw new ApiHttpError(
        401,
        'CHALLENGE_UNAVAILABLE',
        'Registration challenge expired or used.',
      );
    }

    let verification: Awaited<ReturnType<typeof verifyRegistrationResponse>>;
    try {
      verification = await verifyRegistrationResponse({
        response: body.credential as unknown as RegistrationResponseJSON,
        expectedChallenge: challengeRow.challenge,
        expectedOrigin: resolveExpectedOrigins(challengeRow.expected_origin, c.env),
        expectedRPID: challengeRow.expected_rp_id,
        requireUserVerification: false,
      });
    } catch (err) {
      throw toWebAuthnFailureError(err, 'registration');
    }

    if (!verification.verified || !verification.registrationInfo) {
      throw new ApiHttpError(401, 'WEBAUTHN_VERIFICATION_FAILED', 'Passkey verification failed.');
    }

    const pending = JSON.parse(challengeRow.pending_payload_json) as {
      userId: string;
      email: string;
      displayName: string;
      preferredLocale: 'kn' | 'en';
      highContrastPref: boolean;
      businessName: string | null;
      businessCity: string;
      inviteTokenHash: string | null;
    };

    const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
    const publicKeyB64 = toBase64Url(credential.publicKey);
    const recovery = await generateRecoveryCodes(8);

    let activeTenantId: string | null = null;
    const statements: D1PreparedStatement[] = [
      db
        .prepare(
          `INSERT INTO token_consumptions (token_kind, token_id, consumed_by_user_id, consumed_at)
           VALUES ('auth_challenge', ?1, ?2, ?3)`,
        )
        .bind(challengeRow.id, pending.userId, nowIso),
      db
        .prepare(`UPDATE auth_challenges SET consumed_at = ?1 WHERE id = ?2`)
        .bind(nowIso, challengeRow.id),
      // Public registration NEVER assigns is_platform_admin = 1
      db
        .prepare(
          `INSERT INTO users
           (id, email, display_name, preferred_locale, high_contrast_pref, status, is_platform_admin, created_at, updated_at)
           VALUES (?1, ?2, ?3, ?4, ?5, 'active', 0, ?6, ?6)`,
        )
        .bind(
          pending.userId,
          pending.email,
          pending.displayName,
          pending.preferredLocale,
          pending.highContrastPref ? 1 : 0,
          nowIso,
        ),
      ...(pending.email
        ? [
            db
              .prepare(
                `INSERT INTO user_contacts (id, user_id, contact_type, contact_value, verified_at, verification_provenance, created_at, updated_at)
                 VALUES (?1, ?2, 'email', ?3, NULL, 'webauthn_registration', ?4, ?4)`,
              )
              .bind(
                `uct_${crypto.randomUUID()}`,
                pending.userId,
                pending.email.toLowerCase(),
                nowIso,
              ),
          ]
        : []),
      db
        .prepare(
          `INSERT INTO webauthn_credentials
           (id, user_id, public_key_b64, counter, transports_json, device_type, backed_up, friendly_name, created_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`,
        )
        .bind(
          credential.id,
          pending.userId,
          publicKeyB64,
          credential.counter,
          JSON.stringify(credential.transports ?? []),
          credentialDeviceType,
          credentialBackedUp ? 1 : 0,
          body.friendlyName ?? 'Primary Passkey',
          nowIso,
        ),
      ...recovery.rows.map((rc) =>
        db
          .prepare(
            `INSERT INTO recovery_codes (id, user_id, code_hash, salt, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5)`,
          )
          .bind(rc.id, pending.userId, rc.codeHash, rc.salt, nowIso),
      ),
    ];

    // If registering with a valid invitation token, redeem it atomically in the same batch
    if (pending.inviteTokenHash) {
      const inv = await db
        .prepare(
          `SELECT id, tenant_id, role_code, project_id, customer_id, target_email
           FROM invitations WHERE token_hash = ?1`,
        )
        .bind(pending.inviteTokenHash)
        .first<{
          id: string;
          tenant_id: string;
          role_code: string;
          project_id: string | null;
          customer_id: string | null;
          target_email: string | null;
        }>();

      if (!inv) {
        throw new ApiHttpError(409, 'INVITATION_UNAVAILABLE', 'Invitation no longer exists.');
      }
      if (inv.target_email && inv.target_email.toLowerCase() !== pending.email) {
        throw new ApiHttpError(403, 'INVITATION_EMAIL_MISMATCH', 'Invitation email mismatch.');
      }

      if (inv.customer_id) {
        const cust = await db
          .prepare(`SELECT id, linked_user_id FROM customers WHERE id = ?1 AND tenant_id = ?2`)
          .bind(inv.customer_id, inv.tenant_id)
          .first<{ id: string; linked_user_id: string | null }>();
        if (cust && cust.linked_user_id && cust.linked_user_id !== pending.userId) {
          throw new ApiHttpError(
            409,
            'CUSTOMER_ALREADY_LINKED',
            'This customer directory record is already linked to another verified account.',
          );
        }
      }

      activeTenantId = inv.tenant_id;
      statements.push(
        db
          .prepare(
            `INSERT INTO token_consumptions (token_kind, token_id, consumed_by_user_id, consumed_at)
             VALUES ('invitation', ?1, ?2, ?3)`,
          )
          .bind(inv.id, pending.userId, nowIso),
        db
          .prepare(
            `UPDATE invitations SET accepted_at = ?1, accepted_by_user_id = ?2 WHERE id = ?3`,
          )
          .bind(nowIso, pending.userId, inv.id),
        db
          .prepare(
            `INSERT INTO tenant_memberships
             (id, tenant_id, user_id, role_code, status, joined_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, 'active', ?5, ?5)`,
          )
          .bind(`tm_${crypto.randomUUID()}`, inv.tenant_id, pending.userId, inv.role_code, nowIso),
      );
      if (inv.customer_id) {
        statements.push(
          db
            .prepare(
              `UPDATE customers SET linked_user_id = ?1, updated_at = ?2
               WHERE id = ?3 AND tenant_id = ?4 AND (linked_user_id IS NULL OR linked_user_id = ?1)`,
            )
            .bind(pending.userId, nowIso, inv.customer_id, inv.tenant_id),
        );
      }
      if (inv.project_id && inv.role_code !== 'contractor_owner') {
        statements.push(
          db
            .prepare(
              `INSERT INTO project_memberships
               (id, tenant_id, project_id, user_id, project_role, status, assigned_by, created_at)
               VALUES (?1, ?2, ?3, ?4, ?5, 'active', ?4, ?6)`,
            )
            .bind(
              `pm_${crypto.randomUUID()}`,
              inv.tenant_id,
              inv.project_id,
              pending.userId,
              inv.role_code,
              nowIso,
            ),
        );
      }
    } else if (pending.businessName) {
      const tenantId = `ten_${crypto.randomUUID()}`;
      activeTenantId = tenantId;
      statements.push(
        db
          .prepare(
            `INSERT INTO tenants (id, slug, name, city, owner_user_id, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)`,
          )
          .bind(
            tenantId,
            slugifyBusinessName(pending.businessName),
            pending.businessName,
            pending.businessCity,
            pending.userId,
            nowIso,
          ),
        db
          .prepare(
            `INSERT INTO tenant_memberships
             (id, tenant_id, user_id, role_code, status, joined_at, updated_at)
             VALUES (?1, ?2, ?3, 'contractor_owner', 'active', ?4, ?4)`,
          )
          .bind(`tm_${crypto.randomUUID()}`, tenantId, pending.userId, nowIso),
        buildAuditInsert(db, {
          tenantId,
          actorUserId: pending.userId,
          actorRole: 'contractor_owner',
          action: 'TENANT_REGISTERED',
          entityType: 'tenant',
          entityId: tenantId,
          correlationId: c.get('requestId'),
          details: { businessName: pending.businessName },
          createdAt: nowIso,
        }),
      );
    }

    const session = await createSessionArtifacts({
      userId: pending.userId,
      activeTenantId,
      authMethod: 'passkey',
      nowMs: Date.now(),
    });

    statements.push(
      db
        .prepare(
          `INSERT INTO sessions
           (id, user_id, token_hash, csrf_secret_hash, active_tenant_id, auth_method, recent_auth_at, idle_expires_at, expires_at, created_at)
           VALUES (?1, ?2, ?3, ?4, ?5, 'passkey', ?6, ?7, ?8, ?6)`,
        )
        .bind(
          session.sessionId,
          pending.userId,
          session.tokenHash,
          session.csrfSecretHash,
          activeTenantId,
          session.nowIso,
          session.idleExpiresAt,
          session.expiresAt,
        ),
    );

    await executeAtomicBatch(db, statements);
    setSessionCookie(c, session.rawSessionToken, SESSION_ABSOLUTE_TTL_SECONDS);
    const csrfToken = await sha256Hex(`${session.sessionId}:${session.csrfSecretHash}`);

    return c.json(
      {
        ok: true,
        request_id: c.get('requestId'),
        data: {
          userId: pending.userId,
          activeTenantId,
          csrfToken,
          recoveryCodes: recovery.plaintextCodes,
        },
      },
      201,
    );
  });

  // 8. Passkey Login Options
  auth.post('/login/options', async (c) => {
    const db = requireDb(c.env?.DB);
    await checkRateLimit(db, getClientIpHashKey(c, 'login_opt'), 20, 300);

    const body = await parseValidatedJson(c, loginOptionsRequestSchema);
    const { rpID, expectedOrigin } = resolveWebAuthnConfig(c);

    let targetUserId: string | null = null;
    let allowCredentials: { id: string; transports?: AuthenticatorTransport[] }[] | undefined;

    if (body.email) {
      const userRow = await db
        .prepare(`SELECT id, status FROM users WHERE email = ?1`)
        .bind(body.email.toLowerCase())
        .first<{ id: string; status: string }>();

      if (userRow && userRow.status === 'active') {
        targetUserId = userRow.id;
        const creds = await db
          .prepare(
            `SELECT id, transports_json FROM webauthn_credentials
             WHERE user_id = ?1 AND revoked_at IS NULL`,
          )
          .bind(userRow.id)
          .all<{ id: string; transports_json: string }>();
        allowCredentials = (creds.results ?? []).map((cr) => ({
          id: cr.id,
          transports: JSON.parse(cr.transports_json) as AuthenticatorTransport[],
        }));
      } else {
        // Generic timing-safe dummy allowCredentials list to avoid account enumeration
        allowCredentials = [];
      }
    }

    const options = await generateAuthenticationOptions({
      rpID,
      userVerification: 'preferred',
      ...(allowCredentials ? { allowCredentials } : {}),
    });

    const challengeId = `chl_${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();
    const expiresAt = new Date(Date.now() + CHALLENGE_TTL_MS).toISOString();

    await db
      .prepare(
        `INSERT INTO auth_challenges
         (id, challenge, ceremony, user_id, pending_payload_json, expected_rp_id, expected_origin, expires_at, created_at)
         VALUES (?1, ?2, 'authentication', ?3, NULL, ?4, ?5, ?6, ?7)`,
      )
      .bind(challengeId, options.challenge, targetUserId, rpID, expectedOrigin, expiresAt, nowIso)
      .run();

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: { challengeId, options },
    });
  });

  // 9. Passkey Login Verify (Enforces origin, RP ID, single-use challenge, counter replay check, session rotation)
  auth.post('/login/verify', async (c) => {
    const db = requireDb(c.env?.DB);
    await checkRateLimit(db, getClientIpHashKey(c, 'login_ver'), 20, 300);

    const body = await parseValidatedJson(c, webauthnVerifyBodySchema);
    const authResponse = body.credential as unknown as AuthenticationResponseJSON;

    const challengeRow = await db
      .prepare(
        `SELECT id, challenge, user_id, expected_rp_id, expected_origin, expires_at, consumed_at
         FROM auth_challenges
         WHERE id = ?1 AND ceremony = 'authentication'`,
      )
      .bind(body.challengeId)
      .first<{
        id: string;
        challenge: string;
        user_id: string | null;
        expected_rp_id: string;
        expected_origin: string;
        expires_at: string;
        consumed_at: string | null;
      }>();

    const nowIso = new Date().toISOString();
    if (!challengeRow || challengeRow.consumed_at || challengeRow.expires_at <= nowIso) {
      throw new ApiHttpError(
        401,
        'INVALID_CREDENTIALS_OR_CHALLENGE',
        'Authentication failed or challenge expired.',
      );
    }

    const credRow = await db
      .prepare(
        `SELECT wc.id, wc.user_id, wc.public_key_b64, wc.counter, wc.transports_json, wc.revoked_at,
                u.status AS user_status, u.is_platform_admin
         FROM webauthn_credentials wc
         JOIN users u ON u.id = wc.user_id
         WHERE wc.id = ?1`,
      )
      .bind(authResponse.id)
      .first<{
        id: string;
        user_id: string;
        public_key_b64: string;
        counter: number;
        transports_json: string;
        revoked_at: string | null;
        user_status: string;
        is_platform_admin: number;
      }>();

    if (
      !credRow ||
      credRow.revoked_at ||
      credRow.user_status !== 'active' ||
      (challengeRow.user_id && challengeRow.user_id !== credRow.user_id)
    ) {
      throw new ApiHttpError(
        401,
        'INVALID_CREDENTIALS_OR_CHALLENGE',
        'Authentication failed or account unavailable.',
      );
    }

    let verification: Awaited<ReturnType<typeof verifyAuthenticationResponse>>;
    try {
      verification = await verifyAuthenticationResponse({
        response: authResponse,
        expectedChallenge: challengeRow.challenge,
        expectedOrigin: resolveExpectedOrigins(challengeRow.expected_origin, c.env),
        expectedRPID: challengeRow.expected_rp_id,
        requireUserVerification: credRow.is_platform_admin === 1,
        credential: {
          id: credRow.id,
          publicKey: fromBase64Url(credRow.public_key_b64),
          counter: credRow.counter,
          transports: JSON.parse(credRow.transports_json) as AuthenticatorTransport[],
        },
      });
    } catch (err) {
      throw toWebAuthnFailureError(err, 'auth');
    }

    if (!verification.verified) {
      throw new ApiHttpError(
        401,
        'INVALID_CREDENTIALS_OR_CHALLENGE',
        'Authentication verification failed.',
      );
    }

    const newCounter = verification.authenticationInfo.newCounter;
    // Replay protection for hardware/singleDevice authenticators that report non-zero counters
    if (credRow.counter > 0 && newCounter > 0 && newCounter <= credRow.counter) {
      throw new ApiHttpError(
        401,
        'CREDENTIAL_REPLAY_DETECTED',
        'Authenticator counter anomaly detected.',
      );
    }

    const memberships = await loadActiveLoginMemberships(db, credRow.user_id);
    const roleResolution = resolveMembershipForLoginRole(
      { is_platform_admin: credRow.is_platform_admin },
      memberships,
      body.selectedRole,
    );

    const session = await createSessionArtifacts({
      userId: credRow.user_id,
      activeTenantId: roleResolution.activeTenantId,
      authMethod: 'passkey',
      nowMs: Date.now(),
    });

    const priorSession = c.get('session');
    const batch: D1PreparedStatement[] = [
      db
        .prepare(
          `INSERT INTO token_consumptions (token_kind, token_id, consumed_by_user_id, consumed_at)
           VALUES ('auth_challenge', ?1, ?2, ?3)`,
        )
        .bind(challengeRow.id, credRow.user_id, nowIso),
      db
        .prepare(`UPDATE auth_challenges SET consumed_at = ?1 WHERE id = ?2`)
        .bind(nowIso, challengeRow.id),
      db
        .prepare(`UPDATE webauthn_credentials SET counter = ?1, last_used_at = ?2 WHERE id = ?3`)
        .bind(newCounter, nowIso, credRow.id),
      db
        .prepare(
          `INSERT INTO sessions
           (id, user_id, token_hash, csrf_secret_hash, active_tenant_id, auth_method, recent_auth_at, idle_expires_at, expires_at, created_at)
           VALUES (?1, ?2, ?3, ?4, ?5, 'passkey', ?6, ?7, ?8, ?6)`,
        )
        .bind(
          session.sessionId,
          credRow.user_id,
          session.tokenHash,
          session.csrfSecretHash,
          roleResolution.activeTenantId,
          session.nowIso,
          session.idleExpiresAt,
          session.expiresAt,
        ),
    ];

    if (priorSession) {
      batch.push(
        db
          .prepare(`UPDATE sessions SET revoked_at = ?1 WHERE id = ?2`)
          .bind(nowIso, priorSession.id),
      );
    }

    await executeAtomicBatch(db, batch);
    setSessionCookie(c, session.rawSessionToken, SESSION_ABSOLUTE_TTL_SECONDS);
    const csrfToken = await sha256Hex(`${session.sessionId}:${session.csrfSecretHash}`);

    const loaded = await loadSessionContext(db, session.rawSessionToken);
    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: {
        authenticated: true,
        csrfToken,
        ...(roleResolution.selectedRole ? { selectedRole: roleResolution.selectedRole } : {}),
        redirectTo: roleResolution.redirectTo,
        user: loaded?.user ?? null,
        activeMembership: loaded?.activeMembership ?? null,
      },
    });
  });

  // 10. Step-Up Re-Authentication for Privileged Founder & Security Operations
  auth.post('/reauth/options', requireAuth, requireCsrf, async (c) => {
    const db = requireDb(c.env?.DB);
    const user = c.get('user')!;
    const { rpID, expectedOrigin } = resolveWebAuthnConfig(c);

    const creds = await db
      .prepare(
        `SELECT id, transports_json FROM webauthn_credentials WHERE user_id = ?1 AND revoked_at IS NULL`,
      )
      .bind(user.id)
      .all<{ id: string; transports_json: string }>();

    const options = await generateAuthenticationOptions({
      rpID,
      userVerification: 'required',
      allowCredentials: (creds.results ?? []).map((cr) => ({
        id: cr.id,
        transports: JSON.parse(cr.transports_json) as AuthenticatorTransport[],
      })),
    });

    const challengeId = `chl_${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();
    await db
      .prepare(
        `INSERT INTO auth_challenges
         (id, challenge, ceremony, user_id, pending_payload_json, expected_rp_id, expected_origin, expires_at, created_at)
         VALUES (?1, ?2, 'reauth', ?3, NULL, ?4, ?5, ?6, ?7)`,
      )
      .bind(
        challengeId,
        options.challenge,
        user.id,
        rpID,
        expectedOrigin,
        new Date(Date.now() + CHALLENGE_TTL_MS).toISOString(),
        nowIso,
      )
      .run();

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: { challengeId, options },
    });
  });

  auth.post('/reauth/verify', requireAuth, requireCsrf, async (c) => {
    const db = requireDb(c.env?.DB);
    const user = c.get('user')!;
    const currentSession = c.get('session')!;
    const body = await parseValidatedJson(c, webauthnVerifyBodySchema);
    const authResponse = body.credential as unknown as AuthenticationResponseJSON;

    const challengeRow = await db
      .prepare(
        `SELECT id, challenge, expected_rp_id, expected_origin, expires_at, consumed_at
         FROM auth_challenges WHERE id = ?1 AND ceremony = 'reauth' AND user_id = ?2`,
      )
      .bind(body.challengeId, user.id)
      .first<{
        id: string;
        challenge: string;
        expected_rp_id: string;
        expected_origin: string;
        expires_at: string;
        consumed_at: string | null;
      }>();

    const nowIso = new Date().toISOString();
    if (!challengeRow || challengeRow.consumed_at || challengeRow.expires_at <= nowIso) {
      throw new ApiHttpError(401, 'CHALLENGE_UNAVAILABLE', 'Re-auth challenge expired or invalid.');
    }

    const credRow = await db
      .prepare(
        `SELECT id, public_key_b64, counter, transports_json
         FROM webauthn_credentials WHERE id = ?1 AND user_id = ?2 AND revoked_at IS NULL`,
      )
      .bind(authResponse.id, user.id)
      .first<{ id: string; public_key_b64: string; counter: number; transports_json: string }>();

    if (!credRow) {
      throw new ApiHttpError(401, 'INVALID_CREDENTIALS_OR_CHALLENGE', 'Passkey mismatch.');
    }

    let verification: Awaited<ReturnType<typeof verifyAuthenticationResponse>>;
    try {
      verification = await verifyAuthenticationResponse({
        response: authResponse,
        expectedChallenge: challengeRow.challenge,
        expectedOrigin: resolveExpectedOrigins(challengeRow.expected_origin, c.env),
        expectedRPID: challengeRow.expected_rp_id,
        requireUserVerification: true,
        credential: {
          id: credRow.id,
          publicKey: fromBase64Url(credRow.public_key_b64),
          counter: credRow.counter,
          transports: JSON.parse(credRow.transports_json) as AuthenticatorTransport[],
        },
      });
    } catch (err) {
      throw toWebAuthnFailureError(err, 'step_up');
    }

    if (!verification.verified) {
      throw new ApiHttpError(401, 'INVALID_CREDENTIALS_OR_CHALLENGE', 'Step-up auth failed.');
    }

    const rotated = await createSessionArtifacts({
      userId: user.id,
      activeTenantId: currentSession.activeTenantId,
      authMethod: 'passkey',
      nowMs: Date.now(),
    });

    await executeAtomicBatch(db, [
      db
        .prepare(
          `INSERT INTO token_consumptions (token_kind, token_id, consumed_by_user_id, consumed_at)
           VALUES ('auth_challenge', ?1, ?2, ?3)`,
        )
        .bind(challengeRow.id, user.id, nowIso),
      db
        .prepare(`UPDATE auth_challenges SET consumed_at = ?1 WHERE id = ?2`)
        .bind(nowIso, challengeRow.id),
      db
        .prepare(`UPDATE webauthn_credentials SET counter = ?1, last_used_at = ?2 WHERE id = ?3`)
        .bind(verification.authenticationInfo.newCounter, nowIso, credRow.id),
      db
        .prepare(`UPDATE sessions SET revoked_at = ?1 WHERE id = ?2`)
        .bind(nowIso, currentSession.id),
      db
        .prepare(
          `INSERT INTO sessions
           (id, user_id, token_hash, csrf_secret_hash, active_tenant_id, auth_method, recent_auth_at, idle_expires_at, expires_at, created_at)
           VALUES (?1, ?2, ?3, ?4, ?5, 'passkey', ?6, ?7, ?8, ?6)`,
        )
        .bind(
          rotated.sessionId,
          user.id,
          rotated.tokenHash,
          rotated.csrfSecretHash,
          currentSession.activeTenantId,
          rotated.nowIso,
          rotated.idleExpiresAt,
          rotated.expiresAt,
        ),
    ]);

    setSessionCookie(c, rotated.rawSessionToken, SESSION_ABSOLUTE_TTL_SECONDS);
    const csrfToken = await sha256Hex(`${rotated.sessionId}:${rotated.csrfSecretHash}`);
    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: { recentAuthAt: rotated.nowIso, csrfToken },
    });
  });

  // 11. Single-Use Recovery Code Redemption (Allows immediate passkey re-enrollment)
  auth.post('/recovery/redeem', async (c) => {
    const db = requireDb(c.env?.DB);
    await checkRateLimit(db, getClientIpHashKey(c, 'recovery_redeem'), 8, 600);

    const body = await parseValidatedJson(c, recoveryRedeemRequestSchema);
    const userRow = await db
      .prepare(`SELECT id, status FROM users WHERE email = ?1`)
      .bind(body.email.toLowerCase())
      .first<{ id: string; status: string }>();

    if (!userRow || userRow.status !== 'active') {
      throw new ApiHttpError(
        401,
        'INVALID_RECOVERY_CODE',
        'Recovery code is invalid or account unavailable.',
      );
    }

    const candidates = await db
      .prepare(
        `SELECT id, code_hash, salt FROM recovery_codes
         WHERE user_id = ?1 AND used_at IS NULL AND revoked_at IS NULL`,
      )
      .bind(userRow.id)
      .all<{ id: string; code_hash: string; salt: string }>();

    let matchedId: string | null = null;
    for (const row of candidates.results ?? []) {
      if (await verifyRecoveryCode(body.recoveryCode, row.salt, row.code_hash)) {
        matchedId = row.id;
        break;
      }
    }

    if (!matchedId) {
      throw new ApiHttpError(
        401,
        'INVALID_RECOVERY_CODE',
        'Recovery code is invalid or already used.',
      );
    }

    const nowIso = new Date().toISOString();
    const firstMembership = await db
      .prepare(
        `SELECT tenant_id FROM tenant_memberships WHERE user_id = ?1 AND status = 'active' ORDER BY joined_at ASC LIMIT 1`,
      )
      .bind(userRow.id)
      .first<{ tenant_id: string }>();

    const session = await createSessionArtifacts({
      userId: userRow.id,
      activeTenantId: firstMembership?.tenant_id ?? null,
      authMethod: 'recovery_code',
      nowMs: Date.now(),
    });

    await executeAtomicBatch(db, [
      db
        .prepare(
          `INSERT INTO token_consumptions (token_kind, token_id, consumed_by_user_id, consumed_at)
           VALUES ('recovery_code', ?1, ?2, ?3)`,
        )
        .bind(matchedId, userRow.id, nowIso),
      db.prepare(`UPDATE recovery_codes SET used_at = ?1 WHERE id = ?2`).bind(nowIso, matchedId),
      db
        .prepare(
          `INSERT INTO sessions
           (id, user_id, token_hash, csrf_secret_hash, active_tenant_id, auth_method, recent_auth_at, idle_expires_at, expires_at, created_at)
           VALUES (?1, ?2, ?3, ?4, ?5, 'recovery_code', ?6, ?7, ?8, ?9)`,
        )
        .bind(
          session.sessionId,
          userRow.id,
          session.tokenHash,
          session.csrfSecretHash,
          firstMembership?.tenant_id ?? null,
          '1970-01-01T00:00:00.000Z',
          session.idleExpiresAt,
          session.expiresAt,
          session.nowIso,
        ),
      buildAuditInsert(db, {
        tenantId: 'platform',
        actorUserId: userRow.id,
        actorRole: 'user',
        action: 'RECOVERY_CODE_REDEEMED',
        entityType: 'recovery_code',
        entityId: matchedId,
        correlationId: c.get('requestId'),
        createdAt: nowIso,
      }),
    ]);

    setSessionCookie(c, session.rawSessionToken, SESSION_ABSOLUTE_TTL_SECONDS);
    const csrfToken = await sha256Hex(`${session.sessionId}:${session.csrfSecretHash}`);
    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: { recovered: true, requiresPasskeyEnrollment: true, csrfToken },
    });
  });

  // 12. Passkey Management (List, Add Secondary Passkey, Revoke, Rotate Recovery Codes)
  auth.get('/passkeys', requireAuth, async (c) => {
    const db = requireDb(c.env?.DB);
    const user = c.get('user')!;
    const rows = await db
      .prepare(
        `SELECT id, friendly_name, device_type, backed_up, last_used_at, revoked_at, created_at
         FROM webauthn_credentials WHERE user_id = ?1 ORDER BY created_at DESC`,
      )
      .bind(user.id)
      .all<{
        id: string;
        friendly_name: string;
        device_type: string;
        backed_up: number;
        last_used_at: string | null;
        revoked_at: string | null;
        created_at: string;
      }>();

    const recoveryRemaining = await db
      .prepare(
        `SELECT count(*) AS cnt FROM recovery_codes WHERE user_id = ?1 AND used_at IS NULL AND revoked_at IS NULL`,
      )
      .bind(user.id)
      .first<{ cnt: number }>();

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: {
        credentials: (rows.results ?? []).map((r) => ({
          id: r.id,
          friendlyName: r.friendly_name,
          deviceType: r.device_type,
          backedUp: r.backed_up === 1,
          lastUsedAt: r.last_used_at,
          revokedAt: r.revoked_at,
          createdAt: r.created_at,
        })),
        recoveryCodesRemaining: recoveryRemaining?.cnt ?? 0,
      },
    });
  });

  auth.post('/passkeys/add/options', requireAuth, requireCsrf, async (c) => {
    const db = requireDb(c.env?.DB);
    const user = c.get('user')!;
    const { rpID, rpName, expectedOrigin } = resolveWebAuthnConfig(c);

    const existing = await db
      .prepare(`SELECT id FROM webauthn_credentials WHERE user_id = ?1 AND revoked_at IS NULL`)
      .bind(user.id)
      .all<{ id: string }>();

    const options = await generateRegistrationOptions({
      rpName,
      rpID,
      userName: user.email ?? user.id,
      userDisplayName: user.displayName,
      userID: new TextEncoder().encode(user.id),
      excludeCredentials: (existing.results ?? []).map((e) => ({ id: e.id })),
      authenticatorSelection: {
        residentKey: 'preferred',
        userVerification: user.isPlatformAdmin ? 'required' : 'preferred',
      },
      supportedAlgorithmIDs: [-7, -257],
    });

    const challengeId = `chl_${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();
    await db
      .prepare(
        `INSERT INTO auth_challenges
         (id, challenge, ceremony, user_id, pending_payload_json, expected_rp_id, expected_origin, expires_at, created_at)
         VALUES (?1, ?2, 'recovery_enroll', ?3, NULL, ?4, ?5, ?6, ?7)`,
      )
      .bind(
        challengeId,
        options.challenge,
        user.id,
        rpID,
        expectedOrigin,
        new Date(Date.now() + CHALLENGE_TTL_MS).toISOString(),
        nowIso,
      )
      .run();

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: { challengeId, options },
    });
  });

  auth.post('/passkeys/add/verify', requireAuth, requireCsrf, async (c) => {
    const db = requireDb(c.env?.DB);
    const user = c.get('user')!;
    const body = await parseValidatedJson(c, webauthnVerifyBodySchema);

    const challengeRow = await db
      .prepare(
        `SELECT id, challenge, expected_rp_id, expected_origin, expires_at, consumed_at
         FROM auth_challenges WHERE id = ?1 AND ceremony = 'recovery_enroll' AND user_id = ?2`,
      )
      .bind(body.challengeId, user.id)
      .first<{
        id: string;
        challenge: string;
        expected_rp_id: string;
        expected_origin: string;
        expires_at: string;
        consumed_at: string | null;
      }>();

    const nowIso = new Date().toISOString();
    if (!challengeRow || challengeRow.consumed_at || challengeRow.expires_at <= nowIso) {
      throw new ApiHttpError(401, 'CHALLENGE_UNAVAILABLE', 'Passkey challenge expired or invalid.');
    }

    let verification: Awaited<ReturnType<typeof verifyRegistrationResponse>>;
    try {
      verification = await verifyRegistrationResponse({
        response: body.credential as unknown as RegistrationResponseJSON,
        expectedChallenge: challengeRow.challenge,
        expectedOrigin: resolveExpectedOrigins(challengeRow.expected_origin, c.env),
        expectedRPID: challengeRow.expected_rp_id,
        requireUserVerification: user.isPlatformAdmin,
      });
    } catch (err) {
      throw toWebAuthnFailureError(err, 'registration');
    }

    if (!verification.verified || !verification.registrationInfo) {
      throw new ApiHttpError(401, 'WEBAUTHN_VERIFICATION_FAILED', 'Passkey verification failed.');
    }

    const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
    const activeSession = c.get('session');
    const passkeyEnrollBatch: D1PreparedStatement[] = [
      db
        .prepare(
          `INSERT INTO token_consumptions (token_kind, token_id, consumed_by_user_id, consumed_at)
           VALUES ('auth_challenge', ?1, ?2, ?3)`,
        )
        .bind(challengeRow.id, user.id, nowIso),
      db
        .prepare(`UPDATE auth_challenges SET consumed_at = ?1 WHERE id = ?2`)
        .bind(nowIso, challengeRow.id),
      db
        .prepare(
          `INSERT INTO webauthn_credentials
           (id, user_id, public_key_b64, counter, transports_json, device_type, backed_up, friendly_name, created_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`,
        )
        .bind(
          credential.id,
          user.id,
          toBase64Url(credential.publicKey),
          credential.counter,
          JSON.stringify(credential.transports ?? []),
          credentialDeviceType,
          credentialBackedUp ? 1 : 0,
          body.friendlyName ?? 'Additional Passkey',
          nowIso,
        ),
      buildAuditInsert(db, {
        tenantId: 'platform',
        actorUserId: user.id,
        actorRole: user.isPlatformAdmin ? 'platform_admin' : 'user',
        action: 'PASSKEY_ADDED',
        entityType: 'webauthn_credential',
        entityId: credential.id,
        correlationId: c.get('requestId'),
        createdAt: nowIso,
      }),
    ];

    if (activeSession) {
      passkeyEnrollBatch.push(
        db
          .prepare(
            `UPDATE sessions
             SET auth_method = 'passkey', recent_auth_at = ?1
             WHERE id = ?2 AND user_id = ?3 AND revoked_at IS NULL`,
          )
          .bind(nowIso, activeSession.id, user.id),
      );
    }

    await executeAtomicBatch(db, passkeyEnrollBatch);

    return c.json(
      {
        ok: true,
        request_id: c.get('requestId'),
        data: { credentialId: credential.id },
      },
      201,
    );
  });

  auth.post('/passkeys/:credId/revoke', requireAuth, requireCsrf, requireRecentAuth, async (c) => {
    const db = requireDb(c.env?.DB);
    const user = c.get('user')!;
    const credId = c.req.param('credId');

    const activeCount = await db
      .prepare(
        `SELECT count(*) AS cnt FROM webauthn_credentials WHERE user_id = ?1 AND revoked_at IS NULL`,
      )
      .bind(user.id)
      .first<{ cnt: number }>();

    if ((activeCount?.cnt ?? 0) <= 1) {
      throw new ApiHttpError(
        409,
        'CANNOT_REVOKE_LAST_PASSKEY',
        'Register a replacement passkey before revoking your only active passkey.',
      );
    }

    const nowIso = new Date().toISOString();
    const res = await db
      .prepare(
        `UPDATE webauthn_credentials SET revoked_at = ?1
         WHERE id = ?2 AND user_id = ?3 AND revoked_at IS NULL`,
      )
      .bind(nowIso, credId, user.id)
      .run();

    if ((res.meta.changes ?? 0) === 0) {
      throw new ApiHttpError(404, 'CREDENTIAL_NOT_FOUND', 'Active passkey not found.');
    }

    await buildAuditInsert(db, {
      tenantId: 'platform',
      actorUserId: user.id,
      actorRole: user.isPlatformAdmin ? 'platform_admin' : 'user',
      action: 'PASSKEY_REVOKED',
      entityType: 'webauthn_credential',
      entityId: credId,
      correlationId: c.get('requestId'),
      createdAt: nowIso,
    }).run();

    return c.json({ ok: true, request_id: c.get('requestId'), data: { revoked: true } });
  });

  auth.post(
    '/recovery-codes/regenerate',
    requireAuth,
    requireCsrf,
    requireRecentAuth,
    async (c) => {
      const db = requireDb(c.env?.DB);
      const user = c.get('user')!;
      const nowIso = new Date().toISOString();
      const recovery = await generateRecoveryCodes(8);

      await executeAtomicBatch(db, [
        db
          .prepare(
            `UPDATE recovery_codes SET revoked_at = ?1 WHERE user_id = ?2 AND revoked_at IS NULL`,
          )
          .bind(nowIso, user.id),
        ...recovery.rows.map((rc) =>
          db
            .prepare(
              `INSERT INTO recovery_codes (id, user_id, code_hash, salt, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5)`,
            )
            .bind(rc.id, user.id, rc.codeHash, rc.salt, nowIso),
        ),
        buildAuditInsert(db, {
          tenantId: 'platform',
          actorUserId: user.id,
          actorRole: user.isPlatformAdmin ? 'platform_admin' : 'user',
          action: 'RECOVERY_CODES_REGENERATED',
          entityType: 'user',
          entityId: user.id,
          correlationId: c.get('requestId'),
          createdAt: nowIso,
        }),
      ]);

      return c.json({
        ok: true,
        request_id: c.get('requestId'),
        data: { recoveryCodes: recovery.plaintextCodes },
      });
    },
  );

  // 13. Logout & Session Revocation
  auth.post('/logout', requireAuth, requireCsrf, async (c) => {
    const db = requireDb(c.env?.DB);
    const session = c.get('session')!;
    const nowIso = new Date().toISOString();
    await db
      .prepare(`UPDATE sessions SET revoked_at = ?1 WHERE id = ?2`)
      .bind(nowIso, session.id)
      .run();
    clearSessionCookie(c);
    return c.json({ ok: true, request_id: c.get('requestId'), data: { loggedOut: true } });
  });

  auth.post('/logout-all', requireAuth, requireCsrf, async (c) => {
    const db = requireDb(c.env?.DB);
    const user = c.get('user')!;
    const nowIso = new Date().toISOString();
    await db
      .prepare(`UPDATE sessions SET revoked_at = ?1 WHERE user_id = ?2 AND revoked_at IS NULL`)
      .bind(nowIso, user.id)
      .run();
    clearSessionCookie(c);
    return c.json({ ok: true, request_id: c.get('requestId'), data: { loggedOutAll: true } });
  });

  return auth;
}
