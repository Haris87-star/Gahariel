// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { getPlatformProxy, unstable_splitSqlQuery, type PlatformProxy } from 'wrangler';
import { createApp } from '../../apps/api/src/app.js';
import { BREVO_SMTP_EMAIL_API_URL } from '../../apps/api/src/lib/email-brevo.js';
import { readIsolatedTestOtpForTestOnly } from '../../apps/api/src/routes/phase9-identity-otp.js';
import type { ApiBindings } from '../../apps/api/src/types.js';

const ORIGIN = 'https://gahariel.gahariel-api.workers.dev';

let tmpDir: string;
let proxy: PlatformProxy<{ DB: D1Database }>;
let db: D1Database;

function makeEnv(overrides: Partial<ApiBindings> = {}): ApiBindings {
  return {
    DB: db,
    APP_ENV: 'staging',
    APP_VERSION: '0.11.0-phase11',
    ALLOWED_ORIGIN: ORIGIN,
    EXPECTED_ORIGIN: ORIGIN,
    RP_ID: 'gahariel.gahariel-api.workers.dev',
    RP_NAME: 'Gahariel',
    REGISTRATION_MODE: 'restricted',
    ...overrides,
  };
}

describe('Brevo Transactional Email HTTP API OTP Integration', () => {
  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gahariel-brevo-otp-'));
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

  it('keeps emailOtp=false and returns 503 when Brevo secrets are absent', async () => {
    const app = createApp();
    const env = makeEnv();

    const meRes = await app.request(`${ORIGIN}/api/v1/auth/me`, {}, env);
    expect(meRes.status).toBe(200);
    const meJson = await meRes.json<{
      data: {
        authChannels: {
          passkey: boolean;
          emailOtp: boolean;
          smsOtp: boolean;
          whatsappOtp: boolean;
        };
      };
    }>();
    expect(meJson.data.authChannels).toEqual({
      password: true,
      passkey: true,
      emailOtp: false,
      emailRecovery: false,
      smsOtp: false,
      whatsappOtp: false,
    });

    const reqRes = await app.request(
      `${ORIGIN}/api/v1/auth/otp/request`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel: 'email',
          destination: 'contractor@example.com',
          purpose: 'login_email',
        }),
      },
      env,
    );
    expect(reqRes.status).toBe(503);
  });

  it('sends OTP via Brevo API, enforces cooldown, replay block, and keeps SMS/WhatsApp disabled', async () => {
    const capturedEmails: Array<{ url: string; apiKey: string | null; text: string }> = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url === BREVO_SMTP_EMAIL_API_URL) {
        const headers = new Headers(init?.headers);
        const rawBody = typeof init?.body === 'string' ? init.body : '{}';
        const body = JSON.parse(rawBody) as { textContent?: string };
        capturedEmails.push({
          url,
          apiKey: headers.get('api-key'),
          text: body.textContent ?? '',
        });
        return Promise.resolve(
          new Response(JSON.stringify({ messageId: '<msg-test-1>' }), {
            status: 201,
            headers: { 'content-type': 'application/json' },
          }),
        );
      }
      return Promise.resolve(new Response('unexpected fetch', { status: 500 }));
    });

    const app = createApp();
    const env = makeEnv({
      BREVO_API_KEY: 'xkeysib-test-only-placeholder-key-000000',
      BREVO_SENDER_EMAIL: 'noreply@example.com',
      BREVO_SENDER_NAME: 'Gahariel',
      OTP_PEPPER_SECRET: 'test-only-otp-pepper-secret-0123456789',
    });

    // 1. /auth/me advertises password=true, passkey=true, emailOtp=false (login disabled), emailRecovery=true, smsOtp=false, whatsappOtp=false
    const meRes = await app.request(`${ORIGIN}/api/v1/auth/me`, {}, env);
    const meJson = await meRes.json<{
      data: {
        authChannels: {
          password: boolean;
          passkey: boolean;
          emailOtp: boolean;
          emailRecovery: boolean;
          smsOtp: boolean;
          whatsappOtp: boolean;
        };
      };
    }>();
    expect(meJson.data.authChannels).toEqual({
      password: true,
      passkey: true,
      emailOtp: false,
      emailRecovery: true,
      smsOtp: false,
      whatsappOtp: false,
    });

    // 1b. Normal login_email is rejected with 403 OTP_LOGIN_DISABLED in non-test environments
    const blockedLoginRes = await app.request(
      `${ORIGIN}/api/v1/auth/otp/request`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel: 'email',
          destination: 'contractor@example.com',
          purpose: 'login_email',
        }),
      },
      env,
    );
    expect(blockedLoginRes.status).toBe(403);
    const blockedLoginJson = await blockedLoginRes.json<{ error: { code: string } }>();
    expect(blockedLoginJson.error.code).toBe('OTP_LOGIN_DISABLED');

    // 2. SMS and WhatsApp stay disabled
    for (const blockedChannel of ['sms', 'whatsapp'] as const) {
      const blockedRes = await app.request(
        `${ORIGIN}/api/v1/auth/otp/request`,
        {
          method: 'POST',
          headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            channel: blockedChannel,
            destination: '+919876543210',
            purpose: 'register_phone',
          }),
        },
        env,
      );
      expect(blockedRes.status).toBe(503);
    }

    // 3. Request Email OTP for registration (new user)
    const reqRes = await app.request(
      `${ORIGIN}/api/v1/auth/otp/request`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel: 'email',
          destination: 'owner@example.com',
          purpose: 'register_email',
        }),
      },
      env,
    );
    expect(reqRes.status).toBe(202);
    const reqText = await reqRes.text();
    expect(capturedEmails.length).toBe(1);
    expect(capturedEmails[0]!.url).toBe(BREVO_SMTP_EMAIL_API_URL);
    expect(capturedEmails[0]!.apiKey).toBe('xkeysib-test-only-placeholder-key-000000');

    const codeMatch = /\b(\d{6})\b/.exec(capturedEmails[0]!.text);
    expect(codeMatch).not.toBeNull();
    const otpCode = codeMatch![1]!;
    expect(reqText).not.toContain(otpCode);

    const reqJson = JSON.parse(reqText) as { data: { challenge_id: string } };
    const challengeId = reqJson.data.challenge_id;

    // 4. Resend cooldown enforced
    const cooldownRes = await app.request(
      `${ORIGIN}/api/v1/auth/otp/request`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel: 'email',
          destination: 'owner@example.com',
          purpose: 'register_email',
        }),
      },
      env,
    );
    expect(cooldownRes.status).toBe(429);

    // 5. Valid OTP verifies, creates session cookie, and returns csrfToken
    const verifyRes = await app.request(
      `${ORIGIN}/api/v1/auth/otp/verify`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeId,
          purpose: 'register_email',
          code: otpCode,
          displayName: 'Test Owner',
        }),
      },
      env,
    );
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.headers.get('set-cookie')).toContain('__Host-nn_session=');
    const verifyJson = await verifyRes.json<{
      data: { auth_method: string; csrfToken: string; session_rotated: boolean };
    }>();
    expect(verifyJson.data.auth_method).toBe('otp_email');
    expect(verifyJson.data.session_rotated).toBe(true);
    expect(verifyJson.data.csrfToken.length).toBeGreaterThanOrEqual(32);

    // 6. Replay prevention
    const replayRes = await app.request(
      `${ORIGIN}/api/v1/auth/otp/verify`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeId,
          purpose: 'register_email',
          code: otpCode,
        }),
      },
      env,
    );
    expect(replayRes.status).toBe(401);
  });

  it('invalidates the challenge and returns 503 if Brevo API delivery fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('provider error', { status: 500 }),
    );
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
          destination: 'fail@example.com',
          purpose: 'register_email',
        }),
      },
      env,
    );
    expect(res.status).toBe(503);

    const row = await db
      .prepare(`SELECT consumed_at FROM otp_challenges WHERE destination = 'fail@example.com'`)
      .first<{ consumed_at: string | null }>();
    expect(row?.consumed_at).not.toBeNull();
  });

  it('logs in an existing legacy account missing user_contacts, trims pepper, and enforces CSRF + replay block', async () => {
    const app = createApp();
    // Intentionally pad pepper with whitespace to verify consistent .trim()
    const env = makeEnv({
      APP_ENV: 'test',
      OTP_CHANNEL_MODE: 'isolated_test',
      OTP_PEPPER_SECRET: '  test-only-otp-pepper-secret-0123456789  ',
    });

    const legacyEmail = 'legacy-owner@example.com';
    const legacyUserId = 'usr_legacy_owner_001';
    const nowIso = new Date().toISOString();
    await db
      .prepare(
        `INSERT INTO users (
          id, email, display_name, preferred_locale, high_contrast_pref,
          status, is_platform_admin, version, created_at, updated_at
        ) VALUES (?, ?, 'Legacy Owner', 'en', 0, 'active', 0, 1, ?, ?)`,
      )
      .bind(legacyUserId, legacyEmail, nowIso, nowIso)
      .run();

    const reqRes = await app.request(
      `${ORIGIN}/api/v1/auth/otp/request`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel: 'email',
          destination: legacyEmail,
          purpose: 'login_email',
        }),
      },
      env,
    );
    expect(reqRes.status).toBe(202);
    const reqJson = await reqRes.json<{ data: { challenge_id: string } }>();
    const challengeId = reqJson.data.challenge_id;
    const otpCode = readIsolatedTestOtpForTestOnly(challengeId)!;

    const verifyRes = await app.request(
      `${ORIGIN}/api/v1/auth/otp/verify`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ challengeId, purpose: 'login_email', code: otpCode }),
      },
      env,
    );
    expect(verifyRes.status).toBe(200);
    const verifyJson = await verifyRes.json<{
      data: { user_id: string; auth_method: string; csrfToken: string };
    }>();
    expect(verifyJson.data.user_id).toBe(legacyUserId);
    expect(verifyJson.data.auth_method).toBe('otp_email');

    // Backfilled verified user_contacts row created atomically for legacy account
    const contactRow = await db
      .prepare(
        `SELECT user_id, verified_at, verification_provenance
         FROM user_contacts WHERE contact_type = 'email' AND contact_value = ?`,
      )
      .bind(legacyEmail)
      .first<{ user_id: string; verified_at: string | null; verification_provenance: string }>();
    expect(contactRow?.user_id).toBe(legacyUserId);
    expect(contactRow?.verified_at).not.toBeNull();
    expect(contactRow?.verification_provenance).toBe('otp_email');

    // Replay rejected
    const replayRes = await app.request(
      `${ORIGIN}/api/v1/auth/otp/verify`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ challengeId, purpose: 'login_email', code: otpCode }),
      },
      env,
    );
    expect(replayRes.status).toBe(401);

    // Session + CSRF enforcement on protected mutation
    const rawCookie = (verifyRes.headers.get('set-cookie') ?? '').split(';')[0]!;
    expect(rawCookie).toContain('__Host-nn_session=');

    const noCsrfRes = await app.request(
      `${ORIGIN}/api/v1/auth/preferences`,
      {
        method: 'PATCH',
        headers: { Origin: ORIGIN, Cookie: rawCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ preferredLocale: 'kn' }),
      },
      env,
    );
    expect(noCsrfRes.status).toBe(403);

    const withCsrfRes = await app.request(
      `${ORIGIN}/api/v1/auth/preferences`,
      {
        method: 'PATCH',
        headers: {
          Origin: ORIGIN,
          Cookie: rawCookie,
          'X-CSRF-Token': verifyJson.data.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ preferredLocale: 'kn' }),
      },
      env,
    );
    expect(withCsrfRes.status).toBe(200);
  });

  it('returns ACCOUNT_NOT_FOUND with EN/KN messages for verified unregistered email on login_email while preserving request anti-enumeration', async () => {
    const app = createApp();
    const env = makeEnv({
      APP_ENV: 'test',
      OTP_CHANNEL_MODE: 'isolated_test',
      OTP_PEPPER_SECRET: 'test-only-otp-pepper-secret-0123456789',
    });

    const reqRes = await app.request(
      `${ORIGIN}/api/v1/auth/otp/request`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel: 'email',
          destination: 'unregistered@example.com',
          purpose: 'login_email',
        }),
      },
      env,
    );
    // Generic anti-enumeration response on request
    expect(reqRes.status).toBe(202);
    const reqJson = await reqRes.json<{ data: { challenge_id: string } }>();

    const verifyRes = await app.request(
      `${ORIGIN}/api/v1/auth/otp/verify`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeId: reqJson.data.challenge_id,
          purpose: 'login_email',
          code: readIsolatedTestOtpForTestOnly(reqJson.data.challenge_id)!,
        }),
      },
      env,
    );
    expect(verifyRes.status).toBe(401);
    const errJson = await verifyRes.json<{
      error: { code: string; message: string; message_kn: string };
    }>();
    expect(errJson.error.code).toBe('ACCOUNT_NOT_FOUND');
    expect(errJson.error.message).toContain('Create an account first');
    expect(errJson.error.message_kn.length).toBeGreaterThan(0);
  });

  it('logs in an existing normal user who already has a verified user_contacts row', async () => {
    const app = createApp();
    const env = makeEnv({
      APP_ENV: 'test',
      OTP_CHANNEL_MODE: 'isolated_test',
      OTP_PEPPER_SECRET: 'test-only-otp-pepper-secret-0123456789',
    });

    const normalEmail = 'normal-verified@example.com';
    const normalUserId = 'usr_normal_verified_001';
    const nowIso = new Date().toISOString();
    await db
      .prepare(
        `INSERT INTO users (
          id, email, display_name, preferred_locale, high_contrast_pref,
          status, is_platform_admin, version, created_at, updated_at
        ) VALUES (?, ?, 'Normal User', 'en', 0, 'active', 0, 1, ?, ?)`,
      )
      .bind(normalUserId, normalEmail, nowIso, nowIso)
      .run();
    await db
      .prepare(
        `INSERT INTO user_contacts (
          id, user_id, contact_type, contact_value, verified_at, verification_provenance, created_at, updated_at
        ) VALUES ('uct_normal_001', ?, 'email', ?, ?, 'webauthn_registration', ?, ?)`,
      )
      .bind(normalUserId, normalEmail, nowIso, nowIso, nowIso)
      .run();

    const reqRes = await app.request(
      `${ORIGIN}/api/v1/auth/otp/request`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel: 'email',
          destination: normalEmail,
          purpose: 'login_email',
        }),
      },
      env,
    );
    expect(reqRes.status).toBe(202);
    const reqJson = await reqRes.json<{ data: { challenge_id: string } }>();

    const verifyRes = await app.request(
      `${ORIGIN}/api/v1/auth/otp/verify`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeId: reqJson.data.challenge_id,
          purpose: 'login_email',
          code: readIsolatedTestOtpForTestOnly(reqJson.data.challenge_id)!,
        }),
      },
      env,
    );
    expect(verifyRes.status).toBe(200);
    const verifyJson = await verifyRes.json<{ data: { user_id: string; csrfToken: string } }>();
    expect(verifyJson.data.user_id).toBe(normalUserId);
    expect(verifyJson.data.csrfToken.length).toBeGreaterThanOrEqual(32);
  });

  it('returns 409 ACCOUNT_CONFLICT and never auto-merges duplicate legacy accounts', async () => {
    const app = createApp();
    const env = makeEnv({
      APP_ENV: 'test',
      OTP_CHANNEL_MODE: 'isolated_test',
      OTP_PEPPER_SECRET: 'test-only-otp-pepper-secret-0123456789',
    });

    const nowIso = new Date().toISOString();
    // Temporarily seed two active legacy accounts differing only by case
    await db
      .prepare(
        `INSERT INTO users (
          id, email, display_name, preferred_locale, high_contrast_pref,
          status, is_platform_admin, version, created_at, updated_at
        ) VALUES ('usr_dup_a', 'dup-conflict@example.com', 'Dup A', 'en', 0, 'active', 0, 1, ?, ?)`,
      )
      .bind(nowIso, nowIso)
      .run();
    await db
      .prepare(
        `INSERT INTO users (
          id, email, display_name, preferred_locale, high_contrast_pref,
          status, is_platform_admin, version, created_at, updated_at
        ) VALUES ('usr_dup_b', 'DUP-CONFLICT@example.com', 'Dup B', 'en', 0, 'active', 0, 1, ?, ?)`,
      )
      .bind(nowIso, nowIso)
      .run();

    const reqRes = await app.request(
      `${ORIGIN}/api/v1/auth/otp/request`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel: 'email',
          destination: 'dup-conflict@example.com',
          purpose: 'login_email',
        }),
      },
      env,
    );
    expect(reqRes.status).toBe(202);
    const reqJson = await reqRes.json<{ data: { challenge_id: string } }>();

    const verifyRes = await app.request(
      `${ORIGIN}/api/v1/auth/otp/verify`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeId: reqJson.data.challenge_id,
          purpose: 'login_email',
          code: readIsolatedTestOtpForTestOnly(reqJson.data.challenge_id)!,
        }),
      },
      env,
    );
    expect(verifyRes.status).toBe(409);
    const errJson = await verifyRes.json<{ error: { code: string } }>();
    expect(errJson.error.code).toBe('ACCOUNT_CONFLICT');
  });

  it('blocks legacy User A login when User B already owns the normalized email in active user_contacts with zero side effects', async () => {
    const app = createApp();
    const env = makeEnv({
      APP_ENV: 'test',
      OTP_CHANNEL_MODE: 'isolated_test',
      OTP_PEPPER_SECRET: 'test-only-otp-pepper-secret-0123456789',
    });

    const sharedEmail = 'ownership-conflict@example.com';
    const userAId = 'usr_legacy_conflict_a';
    const userBId = 'usr_contact_owner_b';
    const nowIso = new Date().toISOString();

    // User A: active legacy account with users.email = sharedEmail (no user_contacts row)
    await db
      .prepare(
        `INSERT INTO users (
          id, email, display_name, preferred_locale, high_contrast_pref,
          status, is_platform_admin, version, created_at, updated_at
        ) VALUES (?, ?, 'Legacy User A', 'en', 0, 'active', 0, 1, ?, ?)`,
      )
      .bind(userAId, sharedEmail, nowIso, nowIso)
      .run();

    // User B: active account that owns sharedEmail in active user_contacts
    await db
      .prepare(
        `INSERT INTO users (
          id, email, display_name, preferred_locale, high_contrast_pref,
          status, is_platform_admin, version, created_at, updated_at
        ) VALUES (?, 'other-email-b@example.com', 'Owner User B', 'en', 0, 'active', 0, 1, ?, ?)`,
      )
      .bind(userBId, nowIso, nowIso)
      .run();
    await db
      .prepare(
        `INSERT INTO user_contacts (
          id, user_id, contact_type, contact_value, verified_at, verification_provenance, created_at, updated_at
        ) VALUES ('uct_owner_b', ?, 'email', ?, ?, 'webauthn_registration', ?, ?)`,
      )
      .bind(userBId, sharedEmail, nowIso, nowIso, nowIso)
      .run();

    const reqRes = await app.request(
      `${ORIGIN}/api/v1/auth/otp/request`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel: 'email',
          destination: sharedEmail,
          purpose: 'login_email',
        }),
      },
      env,
    );
    expect(reqRes.status).toBe(202);
    const reqJson = await reqRes.json<{ data: { challenge_id: string } }>();
    const challengeId = reqJson.data.challenge_id;

    const verifyRes = await app.request(
      `${ORIGIN}/api/v1/auth/otp/verify`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeId,
          purpose: 'login_email',
          code: readIsolatedTestOtpForTestOnly(challengeId)!,
        }),
      },
      env,
    );

    // Must fail with 409 ACCOUNT_CONFLICT and NO session cookie
    expect(verifyRes.status).toBe(409);
    expect(verifyRes.headers.get('set-cookie')).toBeNull();
    const errJson = await verifyRes.json<{ error: { code: string } }>();
    expect(errJson.error.code).toBe('ACCOUNT_CONFLICT');

    // No session created for User A or User B
    const sessionCount = await db
      .prepare(`SELECT COUNT(*) AS cnt FROM sessions WHERE user_id IN (?, ?)`)
      .bind(userAId, userBId)
      .first<{ cnt: number }>();
    expect(sessionCount?.cnt).toBe(0);

    // User B still solely owns the contact; no overwrite or duplicate row
    const contactRows = await db
      .prepare(
        `SELECT user_id FROM user_contacts WHERE contact_type = 'email' AND contact_value = ? AND revoked_at IS NULL`,
      )
      .bind(sharedEmail)
      .all<{ user_id: string }>();
    expect(contactRows.results?.length).toBe(1);
    expect(contactRows.results?.[0]?.user_id).toBe(userBId);

    // No OTP consumption side effect
    const consumedRow = await db
      .prepare(`SELECT COUNT(*) AS cnt FROM otp_consumptions WHERE challenge_id = ?`)
      .bind(challengeId)
      .first<{ cnt: number }>();
    expect(consumedRow?.cnt).toBe(0);
    const chRow = await db
      .prepare(`SELECT consumed_at FROM otp_challenges WHERE id = ?`)
      .bind(challengeId)
      .first<{ consumed_at: string | null }>();
    expect(chRow?.consumed_at).toBeNull();
  });

  it('AUTH-01: selects active membership deterministically, ignores inactive/other-user tenants, and handles no membership safely', async () => {
    const app = createApp();
    const env = makeEnv({
      APP_ENV: 'test',
      OTP_CHANNEL_MODE: 'isolated_test',
      OTP_PEPPER_SECRET: 'test-only-otp-pepper-secret-0123456789',
    });

    const nowIso = new Date().toISOString();
    const tEarly = 'ten_otp_early';
    const tLate = 'ten_otp_late';
    const tInactive = 'ten_otp_inactive';
    const tOtherUser = 'ten_otp_other_user';

    const contractorId = 'usr_otp_tenant_multi';
    const contractorEmail = 'multi-tenant@example.com';
    const otherOwnerId = 'usr_other_owner';

    // Insert users first so tenants.owner_user_id FK is satisfied
    await db
      .prepare(
        `INSERT INTO users (id, email, display_name, preferred_locale, high_contrast_pref, status, is_platform_admin, version, created_at, updated_at)
         VALUES (?, ?, 'Multi Contractor', 'en', 0, 'active', 0, 1, ?, ?)`,
      )
      .bind(contractorId, contractorEmail, nowIso, nowIso)
      .run();
    await db
      .prepare(
        `INSERT INTO users (id, email, display_name, preferred_locale, high_contrast_pref, status, is_platform_admin, version, created_at, updated_at)
         VALUES (?, 'other-owner@example.com', 'Other Owner', 'en', 0, 'active', 0, 1, ?, ?)`,
      )
      .bind(otherOwnerId, nowIso, nowIso)
      .run();

    for (const [id, name, ownerId] of [
      [tEarly, 'Early Tenant', contractorId],
      [tLate, 'Late Tenant', contractorId],
      [tInactive, 'Inactive Tenant', contractorId],
      [tOtherUser, 'Other User Tenant', otherOwnerId],
    ] as const) {
      await db
        .prepare(
          `INSERT INTO tenants (id, name, slug, status, owner_user_id, created_at, updated_at)
           VALUES (?, ?, ?, 'active', ?, ?, ?)`,
        )
        .bind(id, name, id.replace(/_/g, '-'), ownerId, nowIso, nowIso)
        .run();
    }

    await db
      .prepare(
        `INSERT INTO user_contacts (id, user_id, contact_type, contact_value, verified_at, verification_provenance, created_at, updated_at)
         VALUES ('uct_multi_001', ?, 'email', ?, ?, 'webauthn_registration', ?, ?)`,
      )
      .bind(contractorId, contractorEmail, nowIso, nowIso, nowIso)
      .run();
    // Inactive earliest membership must NOT be selected
    await db
      .prepare(
        `INSERT INTO tenant_memberships (id, tenant_id, user_id, role_code, status, joined_at, updated_at)
         VALUES ('tm_inactive', ?, ?, 'contractor_owner', 'suspended', '2026-01-01T00:00:00.000Z', ?)`,
      )
      .bind(tInactive, contractorId, nowIso)
      .run();
    // Active later membership
    await db
      .prepare(
        `INSERT INTO tenant_memberships (id, tenant_id, user_id, role_code, status, joined_at, updated_at)
         VALUES ('tm_late', ?, ?, 'supervisor_engineer', 'active', '2026-03-01T00:00:00.000Z', ?)`,
      )
      .bind(tLate, contractorId, nowIso)
      .run();
    // Active earliest membership -> MUST be selected deterministically
    await db
      .prepare(
        `INSERT INTO tenant_memberships (id, tenant_id, user_id, role_code, status, joined_at, updated_at)
         VALUES ('tm_early', ?, ?, 'contractor_owner', 'active', '2026-02-01T00:00:00.000Z', ?)`,
      )
      .bind(tEarly, contractorId, nowIso)
      .run();

    // Another user owns tOtherUser — must NEVER be selected for contractorId
    await db
      .prepare(
        `INSERT INTO tenant_memberships (id, tenant_id, user_id, role_code, status, joined_at, updated_at)
         VALUES ('tm_other', ?, ?, 'contractor_owner', 'active', '2025-01-01T00:00:00.000Z', ?)`,
      )
      .bind(tOtherUser, otherOwnerId, nowIso)
      .run();

    const r1 = await app.request(
      `${ORIGIN}/api/v1/auth/otp/request`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel: 'email',
          destination: contractorEmail,
          purpose: 'login_email',
        }),
      },
      env,
    );
    expect(r1.status).toBe(202);
    const r1Json = await r1.json<{ data: { challenge_id: string } }>();
    const v1 = await app.request(
      `${ORIGIN}/api/v1/auth/otp/verify`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeId: r1Json.data.challenge_id,
          purpose: 'login_email',
          code: readIsolatedTestOtpForTestOnly(r1Json.data.challenge_id)!,
        }),
      },
      env,
    );
    expect(v1.status).toBe(200);
    const v1Json = await v1.json<{ data: { active_tenant_id: string | null } }>();
    expect(v1Json.data.active_tenant_id).toBe(tEarly);

    const cookie1 = (v1.headers.get('set-cookie') ?? '').split(';')[0]!;
    const me1 = await app.request(
      `${ORIGIN}/api/v1/auth/me`,
      { headers: { Cookie: cookie1 } },
      env,
    );
    const me1Json = await me1.json<{
      data: { activeMembership: { tenantId: string; roleCode: string } | null };
    }>();
    expect(me1Json.data.activeMembership?.tenantId).toBe(tEarly);
    expect(me1Json.data.activeMembership?.roleCode).toBe('contractor_owner');

    // User with NO active memberships -> safe session with active_tenant_id = null
    const orphanId = 'usr_otp_no_tenant';
    const orphanEmail = 'no-tenant@example.com';
    await db
      .prepare(
        `INSERT INTO users (id, email, display_name, preferred_locale, high_contrast_pref, status, is_platform_admin, version, created_at, updated_at)
         VALUES (?, ?, 'No Tenant User', 'en', 0, 'active', 0, 1, ?, ?)`,
      )
      .bind(orphanId, orphanEmail, nowIso, nowIso)
      .run();
    await db
      .prepare(
        `INSERT INTO user_contacts (id, user_id, contact_type, contact_value, verified_at, verification_provenance, created_at, updated_at)
         VALUES ('uct_orphan_001', ?, 'email', ?, ?, 'webauthn_registration', ?, ?)`,
      )
      .bind(orphanId, orphanEmail, nowIso, nowIso, nowIso)
      .run();

    const r2 = await app.request(
      `${ORIGIN}/api/v1/auth/otp/request`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel: 'email',
          destination: orphanEmail,
          purpose: 'login_email',
        }),
      },
      env,
    );
    expect(r2.status).toBe(202);
    const r2Json = await r2.json<{ data: { challenge_id: string } }>();
    const v2 = await app.request(
      `${ORIGIN}/api/v1/auth/otp/verify`,
      {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeId: r2Json.data.challenge_id,
          purpose: 'login_email',
          code: readIsolatedTestOtpForTestOnly(r2Json.data.challenge_id)!,
        }),
      },
      env,
    );
    expect(v2.status).toBe(200);
    const v2Json = await v2.json<{ data: { active_tenant_id: string | null } }>();
    expect(v2Json.data.active_tenant_id).toBeNull();
  });
});
