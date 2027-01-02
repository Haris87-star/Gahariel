// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { getPlatformProxy, unstable_splitSqlQuery, type PlatformProxy } from 'wrangler';
import { createApp } from '../../apps/api/src/app.js';
import { sha256Hex } from '../../apps/api/src/lib/crypto.js';
import { BREVO_SMTP_EMAIL_API_URL } from '../../apps/api/src/lib/email-brevo.js';
import { readIsolatedTestRecoveryOtpForTestOnly } from '../../apps/api/src/routes/password-auth.js';
import type { ApiBindings } from '../../apps/api/src/types.js';

const ORIGIN = 'https://gahariel.gahariel-api.workers.dev';
const PILOT_CODE = 'pilot-code-test-2026';

let tmpDir: string;
let proxy: PlatformProxy<{ DB: D1Database }>;
let db: D1Database;
let pilotCodeHash: string;

function makeEnv(overrides: Partial<ApiBindings> = {}): ApiBindings {
  return {
    DB: db,
    APP_ENV: 'staging',
    APP_VERSION: '0.13.2-password-auth',
    ALLOWED_ORIGIN: ORIGIN,
    EXPECTED_ORIGIN: ORIGIN,
    RP_ID: 'gahariel.gahariel-api.workers.dev',
    RP_NAME: 'Gahariel',
    REGISTRATION_MODE: 'restricted',
    TESTER_ACCESS_CODE_SHA256: pilotCodeHash,
    ...overrides,
  };
}

describe('Email + Password Authentication & Email OTP Recovery', () => {
  beforeAll(async () => {
    pilotCodeHash = await sha256Hex(PILOT_CODE);
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gahariel-pw-auth-'));
    proxy = await getPlatformProxy<{ DB: D1Database }>({
      configPath: path.resolve('apps/api/wrangler.toml'),
      persist: { path: tmpDir },
    });
    db = proxy.env.DB;

    const migDir = path.resolve('db/migrations');
    const migFiles = fs
      .readdirSync(migDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    for (const file of migFiles) {
      const sql = fs.readFileSync(path.join(migDir, file), 'utf8');
      const statements = unstable_splitSqlQuery(sql)
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
      if (statements.length > 0) {
        await db.batch(statements.map((s) => db.prepare(s)));
      }
    }
  }, 30_000);

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await proxy.dispose();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('registers with Email + Password, enforces pilot code, logs in, rejects wrong password & unknown email identically, and leaks zero secrets', async () => {
    const app = createApp();
    const env = makeEnv();

    // Missing pilot code rejected in restricted mode
    const noCodeRes = await app.request(
      `${ORIGIN}/api/v1/auth/password/register`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'builder@example.com',
          password: 'StrongPassword!2026',
          displayName: 'Builder One',
          businessName: 'Builder Co',
        }),
      },
      env,
    );
    expect(noCodeRes.status).toBe(403);

    // Valid registration
    const regRes = await app.request(
      `${ORIGIN}/api/v1/auth/password/register`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'builder@example.com',
          password: 'StrongPassword!2026',
          displayName: 'Builder One',
          businessName: 'Builder Co',
          businessCity: 'Bengaluru',
          testerAccessCode: PILOT_CODE,
        }),
      },
      env,
    );
    expect(regRes.status).toBe(201);
    const regText = await regRes.text();
    expect(regText).not.toContain('StrongPassword!2026');
    const regJson = JSON.parse(regText) as {
      data: { userId: string; activeTenantId: string | null; csrfToken: string };
    };
    expect(regJson.data.activeTenantId).toBeTruthy();

    // Newly registered user MUST be able to sign in with their own password
    // immediately (even before separate email verification) — no lockout,
    // and wrong password still returns generic 401 INVALID_CREDENTIALS.
    const immediateLoginRes = await app.request(
      `${ORIGIN}/api/v1/auth/password/login`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'builder@example.com',
          password: 'StrongPassword!2026',
        }),
      },
      env,
    );
    expect(immediateLoginRes.status).toBe(200);

    // Duplicate registration rejected
    const dupRes = await app.request(
      `${ORIGIN}/api/v1/auth/password/register`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'builder@example.com',
          password: 'AnotherStrongPassword!2026',
          displayName: 'Builder Dup',
          testerAccessCode: PILOT_CODE,
        }),
      },
      env,
    );
    expect(dupRes.status).toBe(409);

    // Correct password login
    const loginRes = await app.request(
      `${ORIGIN}/api/v1/auth/password/login`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'builder@example.com',
          password: 'StrongPassword!2026',
        }),
      },
      env,
    );
    expect(loginRes.status).toBe(200);
    const loginText = await loginRes.text();
    expect(loginText).not.toContain('StrongPassword!2026');
    const loginJson = JSON.parse(loginText) as {
      data: { authenticated: boolean; csrfToken: string; activeTenantId: string | null };
    };
    expect(loginJson.data.authenticated).toBe(true);
    expect(loginJson.data.activeTenantId).toBe(regJson.data.activeTenantId);
    const cookie = (loginRes.headers.get('set-cookie') ?? '').split(';')[0]!;
    expect(cookie).toContain('__Host-nn_session=');

    // CSRF enforcement on authenticated mutation
    const noCsrf = await app.request(
      `${ORIGIN}/api/v1/auth/preferences`,
      {
        method: 'PATCH',
        headers: { Origin: ORIGIN, Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ preferredLocale: 'en' }),
      },
      env,
    );
    expect(noCsrf.status).toBe(403);

    const withCsrf = await app.request(
      `${ORIGIN}/api/v1/auth/preferences`,
      {
        method: 'PATCH',
        headers: {
          Origin: ORIGIN,
          Cookie: cookie,
          'X-CSRF-Token': loginJson.data.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ preferredLocale: 'en' }),
      },
      env,
    );
    expect(withCsrf.status).toBe(200);

    // Wrong password vs unknown email return identical generic 401 INVALID_CREDENTIALS
    const wrongPwRes = await app.request(
      `${ORIGIN}/api/v1/auth/password/login`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'builder@example.com',
          password: 'WrongPassword!123',
        }),
      },
      env,
    );
    const unknownRes = await app.request(
      `${ORIGIN}/api/v1/auth/password/login`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'nobody@example.com',
          password: 'WrongPassword!123',
        }),
      },
      env,
    );
    expect(wrongPwRes.status).toBe(401);
    expect(unknownRes.status).toBe(401);
    const wrongJson = await wrongPwRes.json<{ error: { code: string; message: string } }>();
    const unknownJson = await unknownRes.json<{ error: { code: string; message: string } }>();
    expect(wrongJson.error.code).toBe('INVALID_CREDENTIALS');
    expect(unknownJson.error.code).toBe('INVALID_CREDENTIALS');
    expect(wrongJson.error.message).toBe(unknownJson.error.message);
  });

  it('enforces password reset via Email OTP, supports legacy password enrolment, revokes ALL prior sessions, and blocks OTP replay', async () => {
    const app = createApp();
    const env = makeEnv({
      APP_ENV: 'test',
      OTP_CHANNEL_MODE: 'isolated_test',
      OTP_PEPPER_SECRET: 'test-only-otp-pepper-secret-0123456789',
    });

    const legacyEmail = 'legacy-pw-enrol@example.com';
    const legacyUserId = 'usr_legacy_pw_enrol';
    const tenantId = 'ten_legacy_pw_enrol';
    const nowIso = new Date().toISOString();
    await db
      .prepare(
        `INSERT INTO users (id, email, display_name, preferred_locale, high_contrast_pref, status, is_platform_admin, version, created_at, updated_at)
         VALUES (?, ?, 'Legacy User', 'en', 0, 'active', 0, 1, ?, ?)`,
      )
      .bind(legacyUserId, legacyEmail, nowIso, nowIso)
      .run();
    await db
      .prepare(
        `INSERT INTO tenants (id, name, slug, status, owner_user_id, created_at, updated_at)
         VALUES (?, 'Legacy Biz', 'legacy-biz', 'active', ?, ?, ?)`,
      )
      .bind(tenantId, legacyUserId, nowIso, nowIso)
      .run();
    await db
      .prepare(
        `INSERT INTO tenant_memberships (id, tenant_id, user_id, role_code, status, joined_at, updated_at)
         VALUES ('tm_legacy_pw', ?, ?, 'contractor_owner', 'active', ?, ?)`,
      )
      .bind(tenantId, legacyUserId, nowIso, nowIso)
      .run();

    // Seed an existing active session that MUST be revoked on password reset/enrolment
    const oldTokenRaw = 'old-session-raw-token-0123456789abcdef';
    const oldTokenHash = await sha256Hex(oldTokenRaw);
    await db
      .prepare(
        `INSERT INTO sessions (id, user_id, token_hash, csrf_secret_hash, active_tenant_id, auth_method, recent_auth_at, idle_expires_at, expires_at, created_at)
         VALUES ('ses_old_to_revoke', ?, ?, 'csrf_old', ?, 'passkey', ?, ?, ?, ?)`,
      )
      .bind(
        legacyUserId,
        oldTokenHash,
        tenantId,
        nowIso,
        new Date(Date.now() + 3600_000).toISOString(),
        new Date(Date.now() + 86400_000).toISOString(),
        nowIso,
      )
      .run();

    // Request recovery OTP
    const reqRes = await app.request(
      `${ORIGIN}/api/v1/auth/password/reset/request`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: legacyEmail }),
      },
      env,
    );
    expect(reqRes.status).toBe(202);
    const reqJson = await reqRes.json<{ data: { challenge_id: string } }>();
    const challengeId = reqJson.data.challenge_id;
    const otpCode = readIsolatedTestRecoveryOtpForTestOnly(challengeId)!;
    expect(otpCode).toMatch(/^\d{6}$/);

    // Confirm recovery OTP & set new password
    const confirmRes = await app.request(
      `${ORIGIN}/api/v1/auth/password/reset/confirm`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeId,
          code: otpCode,
          newPassword: 'EnrolledPassword!2026',
        }),
      },
      env,
    );
    expect(confirmRes.status).toBe(200);
    const confirmText = await confirmRes.text();
    expect(confirmText).not.toContain('EnrolledPassword!2026');
    expect(confirmText).not.toContain(otpCode);
    const confirmJson = JSON.parse(confirmText) as {
      data: { authenticated: boolean; passwordSet: boolean; activeTenantId: string | null };
    };
    expect(confirmJson.data.authenticated).toBe(true);
    expect(confirmJson.data.passwordSet).toBe(true);
    expect(confirmJson.data.activeTenantId).toBe(tenantId);

    // Prior session MUST be revoked
    const oldSessionRow = await db
      .prepare(`SELECT revoked_at FROM sessions WHERE id = 'ses_old_to_revoke'`)
      .first<{ revoked_at: string | null }>();
    expect(oldSessionRow?.revoked_at).not.toBeNull();

    // OTP replay rejected
    const replayRes = await app.request(
      `${ORIGIN}/api/v1/auth/password/reset/confirm`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeId,
          code: otpCode,
          newPassword: 'ReplayPassword!2026',
        }),
      },
      env,
    );
    expect(replayRes.status).toBe(401);

    // Legacy user can now log in with the enrolled password
    const pwLogin = await app.request(
      `${ORIGIN}/api/v1/auth/password/login`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: legacyEmail,
          password: 'EnrolledPassword!2026',
        }),
      },
      env,
    );
    expect(pwLogin.status).toBe(200);
  });

  it('rejects duplicate email ownership conflict on password reset with 409 ACCOUNT_CONFLICT and zero side effects', async () => {
    const captured: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url === BREVO_SMTP_EMAIL_API_URL) {
        const rawBody = typeof init?.body === 'string' ? init.body : '{}';
        const body = JSON.parse(rawBody) as { textContent?: string };
        const match = /\b(\d{6})\b/.exec(body.textContent ?? '');
        if (match?.[1]) captured.push(match[1]);
        return Promise.resolve(
          new Response(JSON.stringify({ messageId: '<msg-pw-conflict>' }), {
            status: 201,
            headers: { 'content-type': 'application/json' },
          }),
        );
      }
      return Promise.resolve(new Response('unexpected', { status: 500 }));
    });

    const app = createApp();
    const env = makeEnv({
      BREVO_API_KEY: 'xkeysib-test-only-placeholder-key-000000',
      BREVO_SENDER_EMAIL: 'noreply@example.com',
      OTP_PEPPER_SECRET: 'test-only-otp-pepper-secret-0123456789',
    });

    const sharedEmail = 'pw-conflict@example.com';
    const nowIso = new Date().toISOString();
    await db
      .prepare(
        `INSERT INTO users (id, email, display_name, preferred_locale, high_contrast_pref, status, is_platform_admin, version, created_at, updated_at)
         VALUES ('usr_pw_conflict_a', ?, 'Conflict A', 'en', 0, 'active', 0, 1, ?, ?)`,
      )
      .bind(sharedEmail, nowIso, nowIso)
      .run();
    await db
      .prepare(
        `INSERT INTO users (id, email, display_name, preferred_locale, high_contrast_pref, status, is_platform_admin, version, created_at, updated_at)
         VALUES ('usr_pw_conflict_b', 'other-pw-b@example.com', 'Conflict B', 'en', 0, 'active', 0, 1, ?, ?)`,
      )
      .bind(nowIso, nowIso)
      .run();
    await db
      .prepare(
        `INSERT INTO user_contacts (id, user_id, contact_type, contact_value, verified_at, verification_provenance, created_at, updated_at)
         VALUES ('uct_pw_conflict_b', 'usr_pw_conflict_b', 'email', ?, ?, 'webauthn_registration', ?, ?)`,
      )
      .bind(sharedEmail, nowIso, nowIso, nowIso)
      .run();

    const reqRes = await app.request(
      `${ORIGIN}/api/v1/auth/password/reset/request`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: sharedEmail }),
      },
      env,
    );
    expect(reqRes.status).toBe(202);
    const reqJson = await reqRes.json<{ data: { challenge_id: string } }>();

    const confirmRes = await app.request(
      `${ORIGIN}/api/v1/auth/password/reset/confirm`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeId: reqJson.data.challenge_id,
          code: captured[0]!,
          newPassword: 'ConflictPassword!2026',
        }),
      },
      env,
    );
    expect(confirmRes.status).toBe(409);
    expect(confirmRes.headers.get('set-cookie')).toBeNull();
    const errJson = await confirmRes.json<{ error: { code: string } }>();
    expect(errJson.error.code).toBe('ACCOUNT_CONFLICT');
  });

  it('enforces brute-force rate limiting on password login (429 RATE_LIMITED)', async () => {
    const app = createApp();
    const env = makeEnv();

    let lastStatus = 0;
    for (let i = 0; i < 6; i += 1) {
      const res = await app.request(
        `${ORIGIN}/api/v1/auth/password/login`,
        {
          method: 'POST',
          headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: 'ratelimit-target@example.com',
            password: 'WrongPassword!123',
          }),
        },
        env,
      );
      lastStatus = res.status;
    }
    expect(lastStatus).toBe(429);
  });

  it('blocks normal login_email OTP in non-test environments with 403 OTP_LOGIN_DISABLED', async () => {
    const app = createApp();
    const env = makeEnv({
      BREVO_API_KEY: 'xkeysib-test-only-placeholder-key-000000',
      BREVO_SENDER_EMAIL: 'noreply@example.com',
      OTP_PEPPER_SECRET: 'test-only-otp-pepper-secret-0123456789',
    });

    const res = await app.request(
      `${ORIGIN}/api/v1/auth/otp/request`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel: 'email',
          destination: 'someone@example.com',
          purpose: 'login_email',
        }),
      },
      env,
    );
    expect(res.status).toBe(403);
    const json = await res.json<{ error: { code: string } }>();
    expect(json.error.code).toBe('OTP_LOGIN_DISABLED');
  });

  it('rejects LOCAL_DEV_OTP_CONSOLE outside development and only sinks OTP locally in development', async () => {
    const app = createApp();
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);

    const localDevEnv = makeEnv({
      APP_ENV: 'development',
      LOCAL_DEV_OTP_CONSOLE: 'true',
    });

    const devTargetEmail = 'local-dev-otp@example.com';
    const regRes = await app.request(
      `${ORIGIN}/api/v1/auth/password/register`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: devTargetEmail,
          password: 'InitialDevPassword!2026',
          displayName: 'Local Dev User',
          testerAccessCode: PILOT_CODE,
        }),
      },
      localDevEnv,
    );
    expect(regRes.status).toBe(201);

    const devMe = await app.request(`${ORIGIN}/api/v1/auth/me`, {}, localDevEnv);
    expect(devMe.status).toBe(200);
    const devMeJson = await devMe.json<{ data: { authChannels: { emailRecovery: boolean } } }>();
    expect(devMeJson.data.authChannels.emailRecovery).toBe(true);

    const allowed = await app.request(
      `${ORIGIN}/api/v1/auth/password/reset/request`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: devTargetEmail }),
      },
      localDevEnv,
    );
    expect(allowed.status).toBe(202);
    const allowedText = await allowed.text();
    const allowedChallengeId = (JSON.parse(allowedText) as { data: { challenge_id: string } })
      .data.challenge_id;
    expect(consoleSpy).toHaveBeenCalledWith(
      expect.stringMatching(/^\[LOCAL-DEV-ONLY\] Password recovery OTP for .*?: \d{6}$/),
    );
    const devLog = consoleSpy.mock.calls
      .map((args) => args.map(String).join(' '))
      .find((line) => line.includes('[LOCAL-DEV-ONLY]'));
    const otpCode = /\b(\d{6})\b/.exec(devLog ?? '')?.[1] ?? '';
    expect(otpCode).toMatch(/^\d{6}$/);
    expect(allowedText).not.toContain(otpCode);

    // Reject unconditionally outside development (staging/production/test) on both request and confirm
    for (const appEnv of ['staging', 'production', 'test']) {
      consoleSpy.mockClear();
      const rejectedEnv = makeEnv({
        APP_ENV: appEnv,
        LOCAL_DEV_OTP_CONSOLE: 'true',
        OTP_PEPPER_SECRET: 'test-only-otp-pepper-secret-0123456789',
        BREVO_API_KEY: 'xkeysib-test-only-placeholder-key-000000',
        BREVO_SENDER_EMAIL: 'noreply@example.com',
      });
      const rejected = await app.request(
        `${ORIGIN}/api/v1/auth/password/reset/request`,
        {
          method: 'POST',
          headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'builder@example.com' }),
        },
        rejectedEnv,
      );
      expect(rejected.status).toBe(503);
      const rejectedJson = await rejected.json<{ error: { code: string } }>();
      expect(rejectedJson.error.code).toBe('OTP_PROVIDER_DISABLED');
      expect(consoleSpy).not.toHaveBeenCalledWith(expect.stringContaining('[LOCAL-DEV-ONLY]'));

      const rejectedConfirm = await app.request(
        `${ORIGIN}/api/v1/auth/password/reset/confirm`,
        {
          method: 'POST',
          headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            challengeId: allowedChallengeId,
            code: otpCode,
            newPassword: 'BlockedConfirm!2026',
          }),
        },
        rejectedEnv,
      );
      expect(rejectedConfirm.status).toBe(503);
      const rejectedConfirmJson = await rejectedConfirm.json<{ error: { code: string } }>();
      expect(rejectedConfirmJson.error.code).toBe('OTP_PROVIDER_DISABLED');
    }

    // Confirm works locally in development using the stdout OTP
    const devConfirm = await app.request(
      `${ORIGIN}/api/v1/auth/password/reset/confirm`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeId: allowedChallengeId,
          code: otpCode,
          newPassword: 'UpdatedDevPassword!2026',
        }),
      },
      localDevEnv,
    );
    expect(devConfirm.status).toBe(200);
  });

  it('provisions an active 30-day trial on Email + Password registration and heals pre-existing password tenants on login so POST /api/v1/projects succeeds immediately', async () => {
    const app = createApp();
    const env = makeEnv({ REGISTRATION_MODE: 'open' });

    const regRes = await app.request(
      `${ORIGIN}/api/v1/auth/password/register`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'fresh-contractor@example.com',
          password: 'FreshPassword!2026',
          displayName: 'Fresh Contractor',
          businessName: 'Auto Trial Constructions',
          businessCity: 'Bengaluru',
          preferredLocale: 'en',
        }),
      },
      env,
    );
    expect(regRes.status).toBe(201);
    const regJson = await regRes.json<{
      data: { userId: string; activeTenantId: string; csrfToken: string };
    }>();
    expect(regJson.data.activeTenantId).toBeTruthy();
    const regCookie = (regRes.headers.get('set-cookie') ?? '').split(';')[0]!;

    const entRes = await app.request(
      `${ORIGIN}/api/v1/billing/entitlements`,
      {
        method: 'GET',
        headers: { Origin: ORIGIN, Cookie: regCookie },
      },
      env,
    );
    expect(entRes.status).toBe(200);
    const entJson = await entRes.json<{
      data: {
        effective_state: string;
        can_write_mutations: boolean;
        can_create_or_reactivate_project: boolean;
        requiresPayment: boolean;
        amountDuePaise: number;
        compTier: string | null;
      };
    }>();
    expect(entJson.data.effective_state).toBe('trial');
    expect(entJson.data.can_write_mutations).toBe(true);
    expect(entJson.data.can_create_or_reactivate_project).toBe(true);
    expect(entJson.data.requiresPayment).toBe(false);
    expect(entJson.data.amountDuePaise).toBe(0);
    expect(entJson.data.compTier).toBeNull();

    const createProjRes = await app.request(
      `${ORIGIN}/api/v1/projects`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          Cookie: regCookie,
          'X-CSRF-Token': regJson.data.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: 'Indiranagar New Site',
          constructionCategory: 'residential_new',
        }),
      },
      env,
    );
    expect(createProjRes.status).toBe(201);

    // Pre-existing password tenant missing trial row (before creating any project) heals on password login
    const stuckRegRes = await app.request(
      `${ORIGIN}/api/v1/auth/password/register`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'stuck-contractor@example.com',
          password: 'StuckPassword!2026',
          displayName: 'Stuck Contractor',
          businessName: 'Legacy Password Builders',
          businessCity: 'Bengaluru',
          preferredLocale: 'en',
        }),
      },
      env,
    );
    expect(stuckRegRes.status).toBe(201);
    const stuckRegJson = await stuckRegRes.json<{ data: { activeTenantId: string } }>();

    await db
      .prepare(`DELETE FROM subscription_entitlements WHERE tenant_id = ?`)
      .bind(stuckRegJson.data.activeTenantId)
      .run();
    await db
      .prepare(`DELETE FROM subscription_trial_history WHERE tenant_id = ?`)
      .bind(stuckRegJson.data.activeTenantId)
      .run();

    const loginRes = await app.request(
      `${ORIGIN}/api/v1/auth/password/login`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'stuck-contractor@example.com',
          password: 'StuckPassword!2026',
        }),
      },
      env,
    );
    expect(loginRes.status).toBe(200);
    const loginJson = await loginRes.json<{ data: { csrfToken: string } }>();
    const loginCookie = (loginRes.headers.get('set-cookie') ?? '').split(';')[0]!;

    const secondProjRes = await app.request(
      `${ORIGIN}/api/v1/projects`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          Cookie: loginCookie,
          'X-CSRF-Token': loginJson.data.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: 'Koramangala Second Site',
          constructionCategory: 'residential_new',
        }),
      },
      env,
    );
    expect(secondProjRes.status).toBe(201);
  });

  it('allows invited supervisor_engineer and customer to register via Email + Password with inviteToken under restricted mode without creating a stray contractor tenant', async () => {
    const app = createApp();
    const openEnv = makeEnv({ REGISTRATION_MODE: 'open' });
    const restrictedEnv = makeEnv({ REGISTRATION_MODE: 'restricted' });

    const hostReg = await app.request(
      `${ORIGIN}/api/v1/auth/password/register`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.71',
        },
        body: JSON.stringify({
          email: 'host-contractor@example.com',
          password: 'HostPassword!2026',
          displayName: 'Host Contractor',
          businessName: 'Sri Sai Builders',
          businessCity: 'Bengaluru',
          preferredLocale: 'en',
        }),
      },
      openEnv,
    );
    expect(hostReg.status).toBe(201);
    const hostCookie = (hostReg.headers.get('set-cookie') ?? '').split(';')[0]!;
    const hostJson = await hostReg.json<{
      data: { activeTenantId: string; csrfToken: string };
    }>();
    const hostTenantId = hostJson.data.activeTenantId;

    const projRes = await app.request(
      `${ORIGIN}/api/v1/projects`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          Cookie: hostCookie,
          'X-CSRF-Token': hostJson.data.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: 'Malleshwaram Residence',
          constructionCategory: 'residential_new',
        }),
      },
      openEnv,
    );
    expect(projRes.status).toBe(201);
    const projJson = await projRes.json<{ data: { id: string } }>();
    const projectId = projJson.data.id;

    // Create Supervisor & Customer invitations
    const supInvRes = await app.request(
      `${ORIGIN}/api/v1/tenants/invitations`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          Cookie: hostCookie,
          'X-CSRF-Token': hostJson.data.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          roleCode: 'supervisor_engineer',
          projectId,
          targetEmail: 'invited-sup@example.com',
          recipientName: 'Raju Supervisor',
        }),
      },
      openEnv,
    );
    expect(supInvRes.status).toBe(201);
    const supInviteToken = (await supInvRes.json<{ data: { inviteToken: string } }>()).data
      .inviteToken;

    const custInvRes = await app.request(
      `${ORIGIN}/api/v1/tenants/invitations`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          Cookie: hostCookie,
          'X-CSRF-Token': hostJson.data.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          roleCode: 'customer',
          projectId,
          targetEmail: 'invited-cust@example.com',
          recipientName: 'Meera Homeowner',
        }),
      },
      openEnv,
    );
    expect(custInvRes.status).toBe(201);
    const custInviteToken = (await custInvRes.json<{ data: { inviteToken: string } }>()).data
      .inviteToken;

    // Preview returns targetEmail for prefilling
    const previewRes = await app.request(
      `${ORIGIN}/api/v1/invitations/${encodeURIComponent(supInviteToken)}`,
      { method: 'GET', headers: { Origin: ORIGIN } },
      restrictedEnv,
    );
    expect(previewRes.status).toBe(200);
    const previewJson = await previewRes.json<{
      data: { roleCode: string; targetEmail: string | null };
    }>();
    expect(previewJson.data.roleCode).toBe('supervisor_engineer');
    expect(previewJson.data.targetEmail).toBe('invited-sup@example.com');

    // Reject wrong email before creating any user row
    const mismatchRes = await app.request(
      `${ORIGIN}/api/v1/auth/password/register`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.72',
        },
        body: JSON.stringify({
          email: 'wrong-person@example.com',
          password: 'SupPassword!2026',
          displayName: 'Wrong Person',
          inviteToken: supInviteToken,
        }),
      },
      restrictedEnv,
    );
    expect(mismatchRes.status).toBe(403);
    const leakedUser = await db
      .prepare(`SELECT id FROM users WHERE lower(email) = 'wrong-person@example.com'`)
      .first();
    expect(leakedUser).toBeNull();

    // Register Supervisor via Email + Password with inviteToken even under restricted mode
    const supRegRes = await app.request(
      `${ORIGIN}/api/v1/auth/password/register`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.73',
        },
        body: JSON.stringify({
          email: 'invited-sup@example.com',
          password: 'SupPassword!2026',
          displayName: 'Raju Supervisor',
          preferredLocale: 'en',
          inviteToken: supInviteToken,
        }),
      },
      restrictedEnv,
    );
    expect(supRegRes.status).toBe(201);
    const supRegJson = await supRegRes.json<{
      data: {
        userId: string;
        activeTenantId: string | null;
        tenantId: string | null;
        roleCode: string | null;
        projectId: string | null;
      };
    }>();
    expect(supRegJson.data.tenantId).toBe(hostTenantId);
    expect(supRegJson.data.activeTenantId).toBe(hostTenantId);
    expect(supRegJson.data.roleCode).toBe('supervisor_engineer');
    expect(supRegJson.data.projectId).toBe(projectId);

    const straySupTenant = await db
      .prepare(`SELECT id FROM tenants WHERE owner_user_id = ?`)
      .bind(supRegJson.data.userId)
      .first();
    expect(straySupTenant).toBeNull();

    const supCookie = (supRegRes.headers.get('set-cookie') ?? '').split(';')[0]!;
    const supProjRead = await app.request(
      `${ORIGIN}/api/v1/projects`,
      { method: 'GET', headers: { Origin: ORIGIN, Cookie: supCookie } },
      restrictedEnv,
    );
    expect(supProjRead.status).toBe(200);
    const supProjJson = await supProjRead.json<{ data: { projects: Array<{ id: string }> } }>();
    expect(supProjJson.data.projects.map((p) => p.id)).toContain(projectId);

    // Register Customer via Email + Password with inviteToken and open customer overview
    const custRegRes = await app.request(
      `${ORIGIN}/api/v1/auth/password/register`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.74',
        },
        body: JSON.stringify({
          email: 'invited-cust@example.com',
          password: 'CustPassword!2026',
          displayName: 'Meera Homeowner',
          preferredLocale: 'en',
          inviteToken: custInviteToken,
        }),
      },
      restrictedEnv,
    );
    expect(custRegRes.status).toBe(201);
    const custRegJson = await custRegRes.json<{
      data: { userId: string; roleCode: string | null; tenantId: string | null; projectId: string | null };
    }>();
    expect(custRegJson.data.roleCode).toBe('customer');
    expect(custRegJson.data.tenantId).toBe(hostTenantId);
    expect(custRegJson.data.projectId).toBe(projectId);

    const custCookie = (custRegRes.headers.get('set-cookie') ?? '').split(';')[0]!;
    const custOverview = await app.request(
      `${ORIGIN}/api/v1/customer/overview`,
      { method: 'GET', headers: { Origin: ORIGIN, Cookie: custCookie } },
      restrictedEnv,
    );
    expect(custOverview.status).toBe(200);
    const custOverviewJson = await custOverview.json<{
      data: { projects: Array<{ id: string }> };
    }>();
    expect(custOverviewJson.data.projects.map((p) => p.id)).toContain(projectId);

    // Invitation token cannot be replayed
    const replayRes = await app.request(
      `${ORIGIN}/api/v1/auth/password/register`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.75',
        },
        body: JSON.stringify({
          email: 'another-sup@example.com',
          password: 'SupPassword!2026',
          displayName: 'Replay Attempt',
          inviteToken: supInviteToken,
        }),
      },
      restrictedEnv,
    );
    expect(replayRes.status).toBe(409);

    // Role-gated login tests on registered contractor & invited supervisor_engineer
    // A. Contractor with selectedRole: 'contractor' -> 200, redirectTo: '/app/contractor'
    const contractorOk = await app.request(
      `${ORIGIN}/api/v1/auth/password/login`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.76',
        },
        body: JSON.stringify({
          email: 'host-contractor@example.com',
          password: 'HostPassword!2026',
          selectedRole: 'contractor',
        }),
      },
      restrictedEnv,
    );
    expect(contractorOk.status).toBe(200);
    const contractorOkJson = await contractorOk.json<{
      data: { authenticated: boolean; selectedRole?: string; redirectTo?: string };
    }>();
    expect(contractorOkJson.data.authenticated).toBe(true);
    expect(contractorOkJson.data.selectedRole).toBe('contractor');
    expect(contractorOkJson.data.redirectTo).toBe('/app/contractor');

    // B. Contractor selecting selectedRole: 'customer' -> 403 ROLE_MISMATCH, no session cookie
    const contractorMismatch = await app.request(
      `${ORIGIN}/api/v1/auth/password/login`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.77',
        },
        body: JSON.stringify({
          email: 'host-contractor@example.com',
          password: 'HostPassword!2026',
          selectedRole: 'customer',
        }),
      },
      restrictedEnv,
    );
    expect(contractorMismatch.status).toBe(403);
    expect(contractorMismatch.headers.get('set-cookie')).toBeNull();
    const mismatchPayload = await contractorMismatch.json<{
      error: { code: string; message: string };
    }>();
    expect(mismatchPayload.error.code).toBe('ROLE_MISMATCH');
    expect(mismatchPayload.error.message).toBe(
      'This account does not have access to the selected role. Please choose your assigned role to sign in.',
    );

    // C. Supervisor selecting 'supervisor_engineer' -> 200 '/app/supervisor'; selecting 'contractor' -> 403 ROLE_MISMATCH
    const supOk = await app.request(
      `${ORIGIN}/api/v1/auth/password/login`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.78',
        },
        body: JSON.stringify({
          email: 'invited-sup@example.com',
          password: 'SupPassword!2026',
          selectedRole: 'supervisor_engineer',
        }),
      },
      restrictedEnv,
    );
    expect(supOk.status).toBe(200);
    const supOkJson = await supOk.json<{
      data: { selectedRole?: string; redirectTo?: string };
    }>();
    expect(supOkJson.data.selectedRole).toBe('supervisor_engineer');
    expect(supOkJson.data.redirectTo).toBe('/app/supervisor');

    const supMismatch = await app.request(
      `${ORIGIN}/api/v1/auth/password/login`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.79',
        },
        body: JSON.stringify({
          email: 'invited-sup@example.com',
          password: 'SupPassword!2026',
          selectedRole: 'contractor',
        }),
      },
      restrictedEnv,
    );
    expect(supMismatch.status).toBe(403);
    expect(supMismatch.headers.get('set-cookie')).toBeNull();
    const supMismatchJson = await supMismatch.json<{ error: { code: string } }>();
    expect(supMismatchJson.error.code).toBe('ROLE_MISMATCH');

    // D. Wrong password with any selectedRole MUST return 401 (never leak ROLE_MISMATCH)
    const badPwMismatchRole = await app.request(
      `${ORIGIN}/api/v1/auth/password/login`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.80',
        },
        body: JSON.stringify({
          email: 'host-contractor@example.com',
          password: 'DefinitelyWrongPassword!',
          selectedRole: 'customer',
        }),
      },
      restrictedEnv,
    );
    expect(badPwMismatchRole.status).toBe(401);
    const badPwJson = await badPwMismatchRole.json<{ error: { code: string } }>();
    expect(badPwJson.error.code).toBe('INVALID_CREDENTIALS');

    // E. Logout revokes session in D1, clears cookie cleanly, and rejects subsequent authenticated API calls with 401
    const supCookieHeader = (supOk.headers.get('set-cookie') ?? '').split(';')[0]!;
    const supOkFull = supOkJson as {
      data: { csrfToken?: string };
    };
    const supCsrfToken = supOkFull.data.csrfToken!;
    expect(supCsrfToken).toBeTruthy();

    const beforeLogoutMe = await app.request(
      `${ORIGIN}/api/v1/auth/me`,
      { method: 'GET', headers: { Origin: ORIGIN, Cookie: supCookieHeader } },
      restrictedEnv,
    );
    expect(beforeLogoutMe.status).toBe(200);
    const beforeLogoutJson = await beforeLogoutMe.json<{ data: { authenticated: boolean } }>();
    expect(beforeLogoutJson.data.authenticated).toBe(true);

    const logoutRes = await app.request(
      `${ORIGIN}/api/v1/auth/logout`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          Cookie: supCookieHeader,
          'X-CSRF-Token': supCsrfToken,
        },
      },
      restrictedEnv,
    );
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.headers.get('cache-control')).toBe('no-store, private');
    expect(logoutRes.headers.get('set-cookie') ?? '').toContain('Max-Age=0');

    const meAfterLogout = await app.request(
      `${ORIGIN}/api/v1/auth/me`,
      { method: 'GET', headers: { Origin: ORIGIN, Cookie: supCookieHeader } },
      restrictedEnv,
    );
    expect(meAfterLogout.status).toBe(200);
    const meAfterLogoutJson = await meAfterLogout.json<{
      data: { authenticated: boolean; user: unknown };
    }>();
    expect(meAfterLogoutJson.data.authenticated).toBe(false);
    expect(meAfterLogoutJson.data.user).toBeNull();

    const projectsAfterLogout = await app.request(
      `${ORIGIN}/api/v1/projects`,
      { method: 'GET', headers: { Origin: ORIGIN, Cookie: supCookieHeader } },
      restrictedEnv,
    );
    expect(projectsAfterLogout.status).toBe(401);
  });

  it('allows contractors to create site invites, list active workspace members + pending invites, revoke pending invites, and blocks non-contractors with 403', async () => {
    const app = createApp();
    const openEnv = makeEnv({ REGISTRATION_MODE: 'open' });
    const regRes = await app.request(
      `${ORIGIN}/api/v1/auth/password/register`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.91',
        },
        body: JSON.stringify({
          email: 'team-hub-owner@example.com',
          password: 'OwnerPass!2027',
          displayName: 'Kavya Contractor',
          businessName: 'Kavya Homes',
          businessCity: 'Bengaluru',
        }),
      },
      openEnv,
    );
    expect(regRes.status).toBe(201);
    const ownerCookie = (regRes.headers.get('set-cookie') ?? '').split(';')[0]!;
    const regJson = await regRes.json<{ data: { activeTenantId: string; csrfToken: string } }>();
    const ownerCsrf = regJson.data.csrfToken;
    const tenantId = regJson.data.activeTenantId;

    const projRes = await app.request(
      `${ORIGIN}/api/v1/projects`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          Cookie: ownerCookie,
          'X-CSRF-Token': ownerCsrf,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: 'Jayanagar Courtyard',
          constructionCategory: 'residential_new',
        }),
      },
      openEnv,
    );
    expect(projRes.status).toBe(201);
    const projectId = (await projRes.json<{ data: { id: string } }>()).data.id;

    // Issue one site-bound open invite (no targetEmail) and one email-bound invite to revoke
    const openInvRes = await app.request(
      `${ORIGIN}/api/v1/tenants/invitations`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          Cookie: ownerCookie,
          'X-CSRF-Token': ownerCsrf,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          roleCode: 'supervisor_engineer',
          projectId,
          recipientName: 'Mahesh Site Lead',
        }),
      },
      openEnv,
    );
    expect(openInvRes.status).toBe(201);
    const openInvJson = await openInvRes.json<{
      data: { id: string; inviteToken: string; projectName: string | null };
    }>();
    expect(openInvJson.data.projectName).toBe('Jayanagar Courtyard');

    const toRevokeRes = await app.request(
      `${ORIGIN}/api/v1/tenants/invitations`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          Cookie: ownerCookie,
          'X-CSRF-Token': ownerCsrf,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          roleCode: 'customer',
          projectId,
          targetEmail: 'revoke-client@example.com',
        }),
      },
      openEnv,
    );
    expect(toRevokeRes.status).toBe(201);
    const revokeInvId = (await toRevokeRes.json<{ data: { id: string } }>()).data.id;

    // Invited supervisor signs up using the open invite link
    const supJoinRes = await app.request(
      `${ORIGIN}/api/v1/auth/password/register`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.92',
        },
        body: JSON.stringify({
          email: 'mahesh-sup@example.com',
          password: 'SupPass!2027',
          displayName: 'Mahesh Site Lead',
          inviteToken: openInvJson.data.inviteToken,
        }),
      },
      openEnv,
    );
    expect(supJoinRes.status).toBe(201);
    const supCookie = (supJoinRes.headers.get('set-cookie') ?? '').split(';')[0]!;
    const supCsrf = (await supJoinRes.json<{ data: { csrfToken: string } }>()).data.csrfToken;

    // Contractor lists active workspace members and sees Owner + Supervisor assigned to Jayanagar Courtyard
    const membersRes = await app.request(
      `${ORIGIN}/api/v1/workspaces/members`,
      { method: 'GET', headers: { Origin: ORIGIN, Cookie: ownerCookie } },
      openEnv,
    );
    expect(membersRes.status).toBe(200);
    const membersJson = await membersRes.json<{
      data: {
        members: Array<{
          email: string | null;
          roleCode: string;
          status: string;
          assignedSites: Array<{ projectId: string; projectName: string }>;
        }>;
      };
    }>();
    expect(membersJson.data.members).toHaveLength(2);
    const supMember = membersJson.data.members.find((m) => m.roleCode === 'supervisor_engineer');
    expect(supMember?.email).toBe('mahesh-sup@example.com');
    expect(supMember?.assignedSites[0]?.projectName).toBe('Jayanagar Courtyard');

    // Contractor revokes the pending customer invitation
    const revokeRes = await app.request(
      `${ORIGIN}/api/v1/tenants/invitations/${revokeInvId}/revoke`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, Cookie: ownerCookie, 'X-CSRF-Token': ownerCsrf },
        body: '{}',
      },
      openEnv,
    );
    expect(revokeRes.status).toBe(200);

    // Contractor lists pending/issued invitations and verifies project_name + revoked_at + accepted_at
    const invListRes = await app.request(
      `${ORIGIN}/api/v1/tenants/invitations`,
      { method: 'GET', headers: { Origin: ORIGIN, Cookie: ownerCookie } },
      openEnv,
    );
    expect(invListRes.status).toBe(200);
    const invListJson = await invListRes.json<{
      data: {
        invitations: Array<{
          id: string;
          project_name: string | null;
          accepted_at: string | null;
          revoked_at: string | null;
        }>;
      };
    }>();
    const revokedRow = invListJson.data.invitations.find((i) => i.id === revokeInvId);
    expect(revokedRow?.revoked_at).toBeTruthy();
    expect(revokedRow?.project_name).toBe('Jayanagar Courtyard');
    const acceptedRow = invListJson.data.invitations.find((i) => i.id === openInvJson.data.id);
    expect(acceptedRow?.accepted_at).toBeTruthy();

    // Non-contractor (supervisor_engineer) gets 403 on all team/invitation endpoints
    const nonContractorChecks = await Promise.all([
      app.request(
        `${ORIGIN}/api/v1/workspaces/members`,
        { method: 'GET', headers: { Origin: ORIGIN, Cookie: supCookie } },
        openEnv,
      ),
      app.request(
        `${ORIGIN}/api/v1/tenants/invitations`,
        { method: 'GET', headers: { Origin: ORIGIN, Cookie: supCookie } },
        openEnv,
      ),
      app.request(
        `${ORIGIN}/api/v1/tenants/invitations`,
        {
          method: 'POST',
          headers: {
            Origin: ORIGIN,
            Cookie: supCookie,
            'X-CSRF-Token': supCsrf,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ roleCode: 'worker_subcontractor', projectId }),
        },
        openEnv,
      ),
      app.request(
        `${ORIGIN}/api/v1/tenants/invitations/${revokeInvId}/revoke`,
        {
          method: 'POST',
          headers: { Origin: ORIGIN, Cookie: supCookie, 'X-CSRF-Token': supCsrf },
          body: '{}',
        },
        openEnv,
      ),
    ]);
    for (const denied of nonContractorChecks) {
      expect(denied.status).toBe(403);
    }

    // Expired/unentitled tenant is blocked by assertTenantWriteEntitled when creating invitations
    await db
      .prepare(
        `UPDATE subscription_entitlements SET entitlement_state = 'expired_readonly', trial_ends_at = '2020-01-01T00:00:00.000Z' WHERE tenant_id = ?1`,
      )
      .bind(tenantId)
      .run();
    const expiredInvRes = await app.request(
      `${ORIGIN}/api/v1/tenants/invitations`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          Cookie: ownerCookie,
          'X-CSRF-Token': ownerCsrf,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ roleCode: 'customer', projectId }),
      },
      openEnv,
    );
    expect(expiredInvRes.status).toBe(403);
    expect((await expiredInvRes.json<{ error: { code: string } }>()).error.code).toBe(
      'FEATURE_NOT_ENTITLED',
    );
  });

  it('routes contractor_manager to /app/contractor, auto-links worker & customer invites to sites, allows contractor + customer material requests, and supports 1-click assign-site', async () => {
    const app = createApp();
    const openEnv = makeEnv({ REGISTRATION_MODE: 'open' });

    const ownerRes = await app.request(
      `${ORIGIN}/api/v1/auth/password/register`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.95',
        },
        body: JSON.stringify({
          email: 'sprint711-owner@example.com',
          password: 'OwnerPass!2027',
          displayName: 'Harish Builder',
          businessName: 'Gahariel Estates',
          businessCity: 'Bengaluru',
        }),
      },
      openEnv,
    );
    expect(ownerRes.status).toBe(201);
    const ownerCookie = (ownerRes.headers.get('set-cookie') ?? '').split(';')[0]!;
    const ownerCsrf = (await ownerRes.json<{ data: { csrfToken: string } }>()).data.csrfToken;

    const projRes = await app.request(
      `${ORIGIN}/api/v1/projects`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          Cookie: ownerCookie,
          'X-CSRF-Token': ownerCsrf,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: 'Sadashivanagar Villa',
          constructionCategory: 'residential_new',
        }),
      },
      openEnv,
    );
    expect(projRes.status).toBe(201);
    const projectId = (await projRes.json<{ data: { id: string } }>()).data.id;

    // 1. Invite Operations Manager (contractor_manager) + Worker + Customer
    async function makeInvite(roleCode: string, withSite: boolean, recipientName: string) {
      const res = await app.request(
        `${ORIGIN}/api/v1/tenants/invitations`,
        {
          method: 'POST',
          headers: {
            Origin: ORIGIN,
            Cookie: ownerCookie,
            'X-CSRF-Token': ownerCsrf,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            roleCode,
            ...(withSite ? { projectId } : {}),
            recipientName,
          }),
        },
        openEnv,
      );
      expect(res.status).toBe(201);
      return (await res.json<{ data: { inviteToken: string } }>()).data.inviteToken;
    }

    const mgrToken = await makeInvite('contractor_manager', false, 'Arjun Ops Mgr');
    const wrkToken = await makeInvite('worker_subcontractor', true, 'Shankar Carpenter');
    const custToken = await makeInvite('customer', true, 'Deepa Homeowner');

    // Register all three via Email + Password inviteToken
    const mgrReg = await app.request(
      `${ORIGIN}/api/v1/auth/password/register`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.96',
        },
        body: JSON.stringify({
          email: 'ops-mgr@example.com',
          password: 'MgrPass!2027',
          displayName: 'Arjun Ops Mgr',
          inviteToken: mgrToken,
        }),
      },
      openEnv,
    );
    expect(mgrReg.status).toBe(201);
    expect((await mgrReg.json<{ data: { roleCode: string } }>()).data.roleCode).toBe(
      'contractor_manager',
    );

    // Ops Manager logs in with selectedRole='contractor' -> /app/contractor; supervisor_engineer -> 403
    const mgrLoginOk = await app.request(
      `${ORIGIN}/api/v1/auth/password/login`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.96',
        },
        body: JSON.stringify({
          email: 'ops-mgr@example.com',
          password: 'MgrPass!2027',
          selectedRole: 'contractor',
        }),
      },
      openEnv,
    );
    expect(mgrLoginOk.status).toBe(200);
    const mgrLoginJson = await mgrLoginOk.json<{ data: { redirectTo: string } }>();
    expect(mgrLoginJson.data.redirectTo).toBe('/app/contractor');

    const mgrAsSup = await app.request(
      `${ORIGIN}/api/v1/auth/password/login`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.96',
        },
        body: JSON.stringify({
          email: 'ops-mgr@example.com',
          password: 'MgrPass!2027',
          selectedRole: 'supervisor_engineer',
        }),
      },
      openEnv,
    );
    expect(mgrAsSup.status).toBe(403);

    // 2. Worker invite redemption auto-links/creates workers row -> GET /worker/overview returns linkedProfile immediately
    const wrkReg = await app.request(
      `${ORIGIN}/api/v1/auth/password/register`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.97',
        },
        body: JSON.stringify({
          email: 'shankar-worker@example.com',
          password: 'WrkPass!2027',
          displayName: 'Shankar Carpenter',
          inviteToken: wrkToken,
        }),
      },
      openEnv,
    );
    expect(wrkReg.status).toBe(201);
    const wrkCookie = (wrkReg.headers.get('set-cookie') ?? '').split(';')[0]!;

    const wrkOvRes = await app.request(
      `${ORIGIN}/api/v1/worker/overview`,
      { method: 'GET', headers: { Origin: ORIGIN, Cookie: wrkCookie } },
      openEnv,
    );
    expect(wrkOvRes.status).toBe(200);
    const wrkOvJson = await wrkOvRes.json<{
      data: { linkedProfile: { id: string; displayName: string } | null };
    }>();
    expect(wrkOvJson.data.linkedProfile).not.toBeNull();
    expect(wrkOvJson.data.linkedProfile?.displayName).toBe('Shankar Carpenter');

    // 3. Customer invite redemption with projectId auto-binds project immediately in /customer/overview
    const custReg = await app.request(
      `${ORIGIN}/api/v1/auth/password/register`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.98',
        },
        body: JSON.stringify({
          email: 'deepa-homeowner@example.com',
          password: 'CustPass!2027',
          displayName: 'Deepa Homeowner',
          inviteToken: custToken,
        }),
      },
      openEnv,
    );
    expect(custReg.status).toBe(201);
    const custCookie = (custReg.headers.get('set-cookie') ?? '').split(';')[0]!;
    const custCsrf = (await custReg.json<{ data: { csrfToken: string } }>()).data.csrfToken;

    const custOvRes = await app.request(
      `${ORIGIN}/api/v1/customer/overview`,
      { method: 'GET', headers: { Origin: ORIGIN, Cookie: custCookie } },
      openEnv,
    );
    expect(custOvRes.status).toBe(200);
    const custOvJson = await custOvRes.json<{
      data: { projects: Array<{ id: string; name: string }> };
    }>();
    expect(custOvJson.data.projects).toHaveLength(1);
    expect(custOvJson.data.projects[0]?.id).toBe(projectId);

    // 4. Both Customer and Contractor submit material requests for the site
    const custReqRes = await app.request(
      `${ORIGIN}/api/v1/material-requests`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          Cookie: custCookie,
          'X-CSRF-Token': custCsrf,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          projectId,
          materialName: 'Kajaria Matte Bathroom Tiles',
          unit: 'boxes',
          requestedQtyMilli: 12_000,
          reason: 'Guest bathroom selection',
          clientMutationId: `mr_cust_${crypto.randomUUID()}`,
        }),
      },
      openEnv,
    );
    expect(custReqRes.status).toBe(201);

    const contReqRes = await app.request(
      `${ORIGIN}/api/v1/material-requests`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          Cookie: ownerCookie,
          'X-CSRF-Token': ownerCsrf,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          projectId,
          materialName: 'OPC 53 Cement',
          unit: 'bags',
          requestedQtyMilli: 50_000,
          clientMutationId: `mr_own_${crypto.randomUUID()}`,
        }),
      },
      openEnv,
    );
    expect(contReqRes.status).toBe(201);

    // Contractor sees both requests + requester role; Customer sees only customer's own request
    const contMatList = await app.request(
      `${ORIGIN}/api/v1/material-requests?projectId=${projectId}`,
      { method: 'GET', headers: { Origin: ORIGIN, Cookie: ownerCookie } },
      openEnv,
    );
    expect(contMatList.status).toBe(200);
    const contMatJson = await contMatList.json<{
      data: {
        requests: Array<{
          material_name: string;
          requested_by_role: string | null;
        }>;
      };
    }>();
    expect(contMatJson.data.requests).toHaveLength(2);
    expect(
      contMatJson.data.requests.find((r) => r.material_name === 'Kajaria Matte Bathroom Tiles')
        ?.requested_by_role,
    ).toBe('customer');

    const custMatList = await app.request(
      `${ORIGIN}/api/v1/material-requests?projectId=${projectId}`,
      { method: 'GET', headers: { Origin: ORIGIN, Cookie: custCookie } },
      openEnv,
    );
    expect(custMatList.status).toBe(200);
    const custMatJson = await custMatList.json<{
      data: { requests: Array<{ material_name: string }> };
    }>();
    expect(custMatJson.data.requests).toHaveLength(1);
    expect(custMatJson.data.requests[0]?.material_name).toBe('Kajaria Matte Bathroom Tiles');

    // 5. Contractor assigns site to Operations Manager in 1 click via /workspaces/members/:id/assign-site
    const listMembersRes = await app.request(
      `${ORIGIN}/api/v1/workspaces/members`,
      { method: 'GET', headers: { Origin: ORIGIN, Cookie: ownerCookie } },
      openEnv,
    );
    const listMembersJson = await listMembersRes.json<{
      data: { members: Array<{ id: string; roleCode: string; assignedSites: unknown[] }> };
    }>();
    const mgrMember = listMembersJson.data.members.find(
      (m) => m.roleCode === 'contractor_manager',
    )!;
    const assignRes = await app.request(
      `${ORIGIN}/api/v1/workspaces/members/${mgrMember.id}/assign-site`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          Cookie: ownerCookie,
          'X-CSRF-Token': ownerCsrf,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ projectId }),
      },
      openEnv,
    );
    expect(assignRes.status).toBe(200);
  });

  it('supports +91 mobile signup, duplicate phone rejection, phone-only invited worker auto-link, role-gated phone login, and WhatsApp password reset links', async () => {
    const app = createApp();
    const openEnv = makeEnv({ REGISTRATION_MODE: 'open' });

    // 1. Contractor registers with Indian 10-digit mobile number (no email)
    const phoneOwnerReg = await app.request(
      `${ORIGIN}/api/v1/auth/password/register`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.101',
        },
        body: JSON.stringify({
          phone: '9876543210',
          password: 'PhoneOwner!2027',
          displayName: 'Manjunath Contractor',
          businessName: 'Basava Constructions',
          businessCity: 'Hubballi',
        }),
      },
      openEnv,
    );
    expect(phoneOwnerReg.status).toBe(201);
    const ownerCookie = (phoneOwnerReg.headers.get('set-cookie') ?? '').split(';')[0]!;
    const ownerCsrf = (await phoneOwnerReg.json<{ data: { csrfToken: string } }>()).data.csrfToken;

    // Duplicate formatted phone registration rejected with 409 PHONE_ALREADY_REGISTERED
    const dupPhoneReg = await app.request(
      `${ORIGIN}/api/v1/auth/password/register`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.102',
        },
        body: JSON.stringify({
          phone: '+91 98765-43210',
          password: 'AnotherPass!2027',
          displayName: 'Dup Builder',
        }),
      },
      openEnv,
    );
    expect(dupPhoneReg.status).toBe(409);
    expect((await dupPhoneReg.json<{ error: { code: string } }>()).error.code).toBe(
      'PHONE_ALREADY_REGISTERED',
    );

    // Owner logs in via formatted Indian phone identifier + selectedRole='contractor' -> 200
    const phoneLoginOk = await app.request(
      `${ORIGIN}/api/v1/auth/password/login`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.101',
        },
        body: JSON.stringify({
          identifier: '+91 98765 43210',
          password: 'PhoneOwner!2027',
          selectedRole: 'contractor',
        }),
      },
      openEnv,
    );
    expect(phoneLoginOk.status).toBe(200);
    const phoneLoginJson = await phoneLoginOk.json<{
      data: { redirectTo: string; user: { email: string | null; phoneE164: string | null } };
    }>();
    expect(phoneLoginJson.data.redirectTo).toBe('/app/contractor');
    expect(phoneLoginJson.data.user.email).toBeNull();
    expect(phoneLoginJson.data.user.phoneE164).toBe('+919876543210');

    // Owner creates project and invites a phone-only worker
    const projRes = await app.request(
      `${ORIGIN}/api/v1/projects`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          Cookie: ownerCookie,
          'X-CSRF-Token': ownerCsrf,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: 'Vidyanagar Residence',
          constructionCategory: 'residential_new',
        }),
      },
      openEnv,
    );
    expect(projRes.status).toBe(201);
    const projectId = (await projRes.json<{ data: { id: string } }>()).data.id;

    const wrkInvRes = await app.request(
      `${ORIGIN}/api/v1/tenants/invitations`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          Cookie: ownerCookie,
          'X-CSRF-Token': ownerCsrf,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          roleCode: 'worker_subcontractor',
          projectId,
          recipientName: 'Mallesh Mason',
          targetPhone: '9845012345',
        }),
      },
      openEnv,
    );
    expect(wrkInvRes.status).toBe(201);
    const wrkInvJson = await wrkInvRes.json<{
      data: { inviteToken: string; targetPhone: string | null };
    }>();
    expect(wrkInvJson.data.targetPhone).toBe('+919845012345');

    // Invited worker registers via phone-only (09845012345 -> +919845012345, no email)
    const wrkRegRes = await app.request(
      `${ORIGIN}/api/v1/auth/password/register`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.103',
        },
        body: JSON.stringify({
          phone: '09845012345',
          password: 'WorkerInitial!2027',
          displayName: 'Mallesh Mason',
          inviteToken: wrkInvJson.data.inviteToken,
        }),
      },
      openEnv,
    );
    expect(wrkRegRes.status).toBe(201);
    const wrkCookie = (wrkRegRes.headers.get('set-cookie') ?? '').split(';')[0]!;

    // Verify auto-linked worker profile loads cleanly on GET /worker/overview
    const wrkOverview = await app.request(
      `${ORIGIN}/api/v1/worker/overview`,
      { method: 'GET', headers: { Origin: ORIGIN, Cookie: wrkCookie } },
      openEnv,
    );
    expect(wrkOverview.status).toBe(200);
    const wrkOverviewJson = await wrkOverview.json<{
      data: { linkedProfile: { displayName: string } | null };
    }>();
    expect(wrkOverviewJson.data.linkedProfile?.displayName).toBe('Mallesh Mason');

    // Role-gated phone login: allowed on worker_subcontractor -> 200, blocked on contractor -> 403
    const wrkRoleOk = await app.request(
      `${ORIGIN}/api/v1/auth/password/login`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.103',
        },
        body: JSON.stringify({
          identifier: '98450 12345',
          password: 'WorkerInitial!2027',
          selectedRole: 'worker_subcontractor',
        }),
      },
      openEnv,
    );
    expect(wrkRoleOk.status).toBe(200);

    const wrkWrongRole = await app.request(
      `${ORIGIN}/api/v1/auth/password/login`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.103',
        },
        body: JSON.stringify({
          identifier: '9845012345',
          password: 'WorkerInitial!2027',
          selectedRole: 'contractor',
        }),
      },
      openEnv,
    );
    expect(wrkWrongRole.status).toBe(403);
    expect((await wrkWrongRole.json<{ error: { code: string } }>()).error.code).toBe(
      'ROLE_MISMATCH',
    );

    // Contractor issues a 15-minute WhatsApp reset link for phone-only worker
    const memListRes = await app.request(
      `${ORIGIN}/api/v1/workspaces/members`,
      { method: 'GET', headers: { Origin: ORIGIN, Cookie: ownerCookie } },
      openEnv,
    );
    const memListJson = await memListRes.json<{
      data: {
        members: Array<{
          id: string;
          roleCode: string;
          phoneE164: string | null;
        }>;
      };
    }>();
    const wrkMember = memListJson.data.members.find((m) => m.roleCode === 'worker_subcontractor')!;
    expect(wrkMember.phoneE164).toBe('+919845012345');

    const resetLinkRes = await app.request(
      `${ORIGIN}/api/v1/workspaces/members/${wrkMember.id}/reset-link`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, Cookie: ownerCookie, 'X-CSRF-Token': ownerCsrf },
        body: '{}',
      },
      openEnv,
    );
    expect(resetLinkRes.status).toBe(201);
    const resetLinkJson = await resetLinkRes.json<{
      data: { resetToken: string; resetPath: string; phoneE164: string | null };
    }>();
    expect(resetLinkJson.data.phoneE164).toBe('+919845012345');

    // Preview reset token & submit new password cleanly
    const previewReset = await app.request(
      `${ORIGIN}/api/v1/auth/password/reset-token/${encodeURIComponent(resetLinkJson.data.resetToken)}`,
      { method: 'GET', headers: { Origin: ORIGIN } },
      openEnv,
    );
    expect(previewReset.status).toBe(200);

    const completeReset = await app.request(
      `${ORIGIN}/api/v1/auth/password/reset`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: resetLinkJson.data.resetToken,
          newPassword: 'WorkerUpdated!2027',
        }),
      },
      openEnv,
    );
    expect(completeReset.status).toBe(200);

    // Token cannot be replayed a second time
    const replayReset = await app.request(
      `${ORIGIN}/api/v1/auth/password/reset`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: resetLinkJson.data.resetToken,
          newPassword: 'ReplayPass!2027',
        }),
      },
      openEnv,
    );
    expect(replayReset.status).toBe(409);

    // Worker signs in with updated password
    const newPwLogin = await app.request(
      `${ORIGIN}/api/v1/auth/password/login`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.104',
        },
        body: JSON.stringify({
          identifier: '+919845012345',
          password: 'WorkerUpdated!2027',
          selectedRole: 'worker_subcontractor',
        }),
      },
      openEnv,
    );
    expect(newPwLogin.status).toBe(200);
  });

  it('supports registration, login, Secure cookies, strict origin CSRF, and blocks dev OTP sinks under APP_ENV="production"', async () => {
    const app = createApp();
    const prodEnv = makeEnv({
      APP_ENV: 'production',
      APP_VERSION: '1.0.0-web',
      REGISTRATION_MODE: 'open',
      LOCAL_DEV_OTP_CONSOLE: 'true',
      OTP_CHANNEL_MODE: 'isolated_test',
    });

    const regRes = await app.request(
      `${ORIGIN}/api/v1/auth/password/register`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.145',
        },
        body: JSON.stringify({
          displayName: 'Prod Cutover Contractor',
          businessName: 'Cutover Builders',
          phone: '+919886677889',
          password: 'ProdCutover!2027',
        }),
      },
      prodEnv,
    );
    expect(regRes.status).toBe(201);
    const setCookieHeader = regRes.headers.get('set-cookie') ?? '';
    expect(setCookieHeader).toContain('__Host-nn_session=');
    expect(setCookieHeader).toContain('; Secure');

    const loginRes = await app.request(
      `${ORIGIN}/api/v1/auth/password/login`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.146',
        },
        body: JSON.stringify({
          identifier: '9886677889',
          password: 'ProdCutover!2027',
          selectedRole: 'contractor',
        }),
      },
      prodEnv,
    );
    expect(loginRes.status).toBe(200);
    const loginSetCookie = loginRes.headers.get('set-cookie') ?? '';
    expect(loginSetCookie).toContain('__Host-nn_session=');
    expect(loginSetCookie).toContain('; Secure');
    const cookie = loginSetCookie.split(';')[0]!;
    const loginJson = await loginRes.json<{ data: { csrfToken: string } }>();

    const meRes = await app.request(
      `${ORIGIN}/api/v1/auth/me`,
      {
        method: 'GET',
        headers: { Origin: ORIGIN, Cookie: cookie },
      },
      prodEnv,
    );
    expect(meRes.status).toBe(200);
    const meJson = await meRes.json<{ data: { authChannels: { emailRecovery: boolean } } }>();
    expect(meJson.data.authChannels.emailRecovery).toBe(false);

    const devOriginMutation = await app.request(
      `${ORIGIN}/api/v1/auth/logout`,
      {
        method: 'POST',
        headers: {
          Origin: 'http://localhost:5173',
          Cookie: cookie,
          'X-CSRF-Token': loginJson.data.csrfToken,
        },
      },
      prodEnv,
    );
    expect(devOriginMutation.status).toBe(403);

    const resetReq = await app.request(
      `${ORIGIN}/api/v1/auth/password/reset/request`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.147',
        },
        body: JSON.stringify({ email: 'prod-cutover@example.com' }),
      },
      prodEnv,
    );
    expect(resetReq.status).toBe(503);
  });

  it('persists worker trade specialization through invitations, signup, Team & Access, worker overview, and material requests (including trade updates)', async () => {
    const app = createApp();
    const openEnv = makeEnv({ REGISTRATION_MODE: 'open' });

    const contractorReg = await app.request(
      `${ORIGIN}/api/v1/auth/password/register`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.150',
        },
        body: JSON.stringify({
          phone: '+919844112233',
          password: 'TradeOwner!2027',
          displayName: 'Basava Owner',
          businessName: 'Basava Civil Studio',
        }),
      },
      openEnv,
    );
    expect(contractorReg.status).toBe(201);
    const contractorCookie = (contractorReg.headers.get('set-cookie') ?? '').split(';')[0]!;
    const contractorRegJson = await contractorReg.json<{
      data: { csrfToken: string; activeTenantId: string };
    }>();
    const contractorCsrf = contractorRegJson.data.csrfToken;
    const tenantId = contractorRegJson.data.activeTenantId;

    const projRes = await app.request(
      `${ORIGIN}/api/v1/projects`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          Cookie: contractorCookie,
          'X-CSRF-Token': contractorCsrf,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: 'Kothrud Villa Phase 2',
          constructionCategory: 'residential_new',
        }),
      },
      openEnv,
    );
    expect(projRes.status).toBe(201);
    const projectId = (await projRes.json<{ data: { id: string } }>()).data.id;

    // 1. Contractor invites Bar Bender with tradeCode pre-set
    const barBenderInvRes = await app.request(
      `${ORIGIN}/api/v1/tenants/invitations`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          Cookie: contractorCookie,
          'X-CSRF-Token': contractorCsrf,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          roleCode: 'worker_subcontractor',
          projectId,
          recipientName: 'Ramesh Steel',
          tradeCode: 'bar_bender',
        }),
      },
      openEnv,
    );
    expect(barBenderInvRes.status).toBe(201);
    const barBenderInvJson = await barBenderInvRes.json<{
      data: { inviteToken: string; tradeCode: string | null };
    }>();
    expect(barBenderInvJson.data.tradeCode).toBe('bar_bender');

    // Public preview includes tradeCode
    const previewRes = await app.request(
      `${ORIGIN}/api/v1/invitations/${encodeURIComponent(barBenderInvJson.data.inviteToken)}`,
      { method: 'GET', headers: { Origin: ORIGIN } },
      openEnv,
    );
    expect(previewRes.status).toBe(200);
    const previewJson = await previewRes.json<{
      data: { tradeCode: string | null; roleCode: string };
    }>();
    expect(previewJson.data.tradeCode).toBe('bar_bender');

    // 2. Worker signs up via inviteToken without overriding tradeCode
    const workerReg = await app.request(
      `${ORIGIN}/api/v1/auth/password/register`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.151',
        },
        body: JSON.stringify({
          phone: '+919844112244',
          password: 'RameshPass!2027',
          displayName: 'Ramesh Steel',
          inviteToken: barBenderInvJson.data.inviteToken,
        }),
      },
      openEnv,
    );
    expect(workerReg.status).toBe(201);
    const workerCookie = (workerReg.headers.get('set-cookie') ?? '').split(';')[0]!;
    const workerRegJson = await workerReg.json<{
      data: { userId: string; csrfToken: string };
    }>();

    // Check persisted workers row (legacy trade_type + trade_code)
    const workerRow = await db
      .prepare(
        `SELECT trade_type, trade_code, custom_trade_label
         FROM workers WHERE tenant_id = ?1 AND linked_user_id = ?2`,
      )
      .bind(tenantId, workerRegJson.data.userId)
      .first<{
        trade_type: string;
        trade_code: string | null;
        custom_trade_label: string | null;
      }>();
    expect(workerRow?.trade_code).toBe('bar_bender');
    expect(workerRow?.trade_type).toBe('steel_fixer');

    // Check Worker overview includes bar_bender
    const workerOverview = await app.request(
      `${ORIGIN}/api/v1/worker/overview`,
      { method: 'GET', headers: { Origin: ORIGIN, Cookie: workerCookie } },
      openEnv,
    );
    expect(workerOverview.status).toBe(200);
    const overviewJson = await workerOverview.json<{
      data: {
        linkedProfile: {
          tradeCode: string | null;
          tradeType: string;
          tradeCustomLabel: string | null;
        } | null;
      };
    }>();
    expect(overviewJson.data.linkedProfile?.tradeCode).toBe('bar_bender');
    expect(overviewJson.data.linkedProfile?.tradeType).toBe('bar_bender');

    // Worker creates material request -> contractor GET /material-requests returns requested_by_trade
    const matReqRes = await app.request(
      `${ORIGIN}/api/v1/material-requests`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          Cookie: workerCookie,
          'X-CSRF-Token': workerRegJson.data.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          projectId,
          materialName: '12mm TMT Binding Wire',
          unit: 'kg',
          requestedQtyMilli: 15_000,
          urgency: 'urgent',
          clientMutationId: crypto.randomUUID(),
        }),
      },
      openEnv,
    );
    expect(matReqRes.status).toBe(201);

    const listMatReq = await app.request(
      `${ORIGIN}/api/v1/material-requests?projectId=${encodeURIComponent(projectId)}`,
      { method: 'GET', headers: { Origin: ORIGIN, Cookie: contractorCookie } },
      openEnv,
    );
    expect(listMatReq.status).toBe(200);
    const matReqListJson = await listMatReq.json<{
      data: {
        requests: Array<{
          requested_by_name: string | null;
          requested_by_trade: string | null;
        }>;
      };
    }>();
    expect(matReqListJson.data.requests[0]?.requested_by_name).toBe('Ramesh Steel');
    expect(matReqListJson.data.requests[0]?.requested_by_trade).toBe('bar_bender');

    // Contractor Team & Access returns tradeCode and supports updating to custom trade
    const membersRes = await app.request(
      `${ORIGIN}/api/v1/workspaces/members`,
      { method: 'GET', headers: { Origin: ORIGIN, Cookie: contractorCookie } },
      openEnv,
    );
    expect(membersRes.status).toBe(200);
    const membersJson = await membersRes.json<{
      data: {
        members: Array<{
          id: string;
          userId: string;
          roleCode: string;
          tradeCode: string | null;
          tradeCustomLabel: string | null;
        }>;
      };
    }>();
    const rameshMember = membersJson.data.members.find(
      (m) => m.userId === workerRegJson.data.userId,
    )!;
    expect(rameshMember.tradeCode).toBe('bar_bender');

    const updateTradeRes = await app.request(
      `${ORIGIN}/api/v1/workspaces/members/${rameshMember.id}/trade`,
      {
        method: 'PATCH',
        headers: {
          Origin: ORIGIN,
          Cookie: contractorCookie,
          'X-CSRF-Token': contractorCsrf,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          tradeCode: 'other',
          tradeCustomLabel: 'Waterproofing Specialist',
        }),
      },
      openEnv,
    );
    expect(updateTradeRes.status).toBe(200);

    // Worker selects trade at signup when invite left trade unset
    const unsetTradeInvRes = await app.request(
      `${ORIGIN}/api/v1/tenants/invitations`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          Cookie: contractorCookie,
          'X-CSRF-Token': contractorCsrf,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          roleCode: 'worker_subcontractor',
          projectId,
          recipientName: 'Suresh Carpenter',
        }),
      },
      openEnv,
    );
    expect(unsetTradeInvRes.status).toBe(201);
    const unsetToken = (await unsetTradeInvRes.json<{ data: { inviteToken: string } }>()).data
      .inviteToken;

    const carpReg = await app.request(
      `${ORIGIN}/api/v1/auth/password/register`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.152',
        },
        body: JSON.stringify({
          phone: '+919844112255',
          password: 'SureshPass!2027',
          displayName: 'Suresh Carpenter',
          inviteToken: unsetToken,
          tradeCode: 'carpenter',
        }),
      },
      openEnv,
    );
    expect(carpReg.status).toBe(201);

    const refreshedMembers = await app.request(
      `${ORIGIN}/api/v1/workspaces/members`,
      { method: 'GET', headers: { Origin: ORIGIN, Cookie: contractorCookie } },
      openEnv,
    );
    expect(refreshedMembers.status).toBe(200);
    const refreshedJson = await refreshedMembers.json<{
      data: {
        members: Array<{
          displayName: string;
          tradeCode: string | null;
          tradeCustomLabel: string | null;
        }>;
      };
    }>();
    const rameshAfter = refreshedJson.data.members.find((m) => m.displayName === 'Ramesh Steel')!;
    const sureshAfter = refreshedJson.data.members.find(
      (m) => m.displayName === 'Suresh Carpenter',
    )!;
    expect(rameshAfter.tradeCode).toBe('other');
    expect(rameshAfter.tradeCustomLabel).toBe('Waterproofing Specialist');
    expect(sureshAfter.tradeCode).toBe('carpenter');
  });
});
