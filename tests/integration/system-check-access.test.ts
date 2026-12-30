// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPlatformProxy, unstable_splitSqlQuery, type PlatformProxy } from 'wrangler';
import { createApp } from '../../apps/api/src/app.js';
import { getSessionCookieName } from '../../apps/api/src/lib/cookies.js';
import { randomTokenBase64Url, sha256Hex } from '../../apps/api/src/lib/crypto.js';
import type { ApiBindings } from '../../apps/api/src/types.js';

const ORIGIN = 'https://gahariel.gahariel-api.workers.dev';

let tmpDir: string;
let proxy: PlatformProxy<{ DB: D1Database }>;
let db: D1Database;

function makeEnv(): ApiBindings {
  return {
    DB: db,
    APP_ENV: 'staging',
    APP_VERSION: '0.13.2-system-check',
    ALLOWED_ORIGIN: ORIGIN,
    EXPECTED_ORIGIN: ORIGIN,
    RP_ID: 'gahariel.gahariel-api.workers.dev',
    RP_NAME: 'Gahariel',
    REGISTRATION_MODE: 'restricted',
    STORAGE_MODE: 'deferred',
  };
}

async function createSessionForUser(params: {
  userId: string;
  email: string;
  isPlatformAdmin: 0 | 1;
  tenantId?: string;
  roleCode?: string;
  authMethod?: 'passkey' | 'password' | 'otp_email';
  skipUserInsert?: boolean;
}): Promise<string> {
  const nowIso = new Date().toISOString();
  const expiresIso = new Date(Date.now() + 3600_000).toISOString();
  const rawToken = randomTokenBase64Url(32);
  const [tokenHash, csrfHash] = await Promise.all([
    sha256Hex(rawToken),
    sha256Hex(randomTokenBase64Url(32)),
  ]);

  if (!params.skipUserInsert) {
    await db
      .prepare(
        `INSERT INTO users (id, email, display_name, is_platform_admin, status, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, 'active', ?5, ?5)`,
      )
      .bind(params.userId, params.email, params.userId, params.isPlatformAdmin, nowIso)
      .run();
  }

  if (params.tenantId && params.roleCode) {
    await db
      .prepare(
        `INSERT OR IGNORE INTO tenants (id, slug, name, owner_user_id, created_at, updated_at)
         VALUES (?1, ?1, ?1, ?2, ?3, ?3)`,
      )
      .bind(params.tenantId, params.userId, nowIso)
      .run();

    await db
      .prepare(
        `INSERT INTO tenant_memberships (id, tenant_id, user_id, role_code, status, joined_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, 'active', ?5, ?5)`,
      )
      .bind(`tm_${crypto.randomUUID()}`, params.tenantId, params.userId, params.roleCode, nowIso)
      .run();
  }

  await db
    .prepare(
      `INSERT INTO sessions (
        id, user_id, token_hash, csrf_secret_hash, active_tenant_id,
        auth_method, recent_auth_at, idle_expires_at, expires_at, created_at
      ) VALUES (?1, ?2, ?3, ?4, ?5, ?8, ?6, ?7, ?7, ?6)`,
    )
    .bind(
      `ses_${crypto.randomUUID()}`,
      params.userId,
      tokenHash,
      csrfHash,
      params.tenantId ?? null,
      nowIso,
      expiresIso,
      params.authMethod ?? 'passkey',
    )
    .run();

  return `${getSessionCookieName(makeEnv())}=${rawToken}`;
}

describe('System Check Founder-Only Access Control', () => {
  const app = createApp();

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gahariel-syscheck-'));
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
      for (const stmt of statements) {
        await db.prepare(stmt).run();
      }
    }
  });

  afterAll(async () => {
    await proxy.dispose();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('rejects unauthenticated requests to System Check and storage status with 401', async () => {
    const env = makeEnv();
    for (const endpoint of ['/api/v1/admin/system-check', '/api/v1/storage/status']) {
      const res = await app.request(endpoint, { method: 'GET' }, env);
      expect(res.status).toBe(401);
    }
  });

  it('rejects contractor, customer, supervisor, and worker sessions with 403', async () => {
    const env = makeEnv();
    const roles: Array<{ userId: string; email: string; roleCode: string }> = [
      { userId: 'usr_contractor', email: 'contractor@example.com', roleCode: 'contractor_owner' },
      { userId: 'usr_customer', email: 'customer@example.com', roleCode: 'customer' },
      {
        userId: 'usr_supervisor',
        email: 'supervisor@example.com',
        roleCode: 'supervisor_engineer',
      },
      { userId: 'usr_worker', email: 'worker@example.com', roleCode: 'worker_subcontractor' },
    ];

    for (const r of roles) {
      const cookie = await createSessionForUser({
        userId: r.userId,
        email: r.email,
        isPlatformAdmin: 0,
        tenantId: 'ten_syscheck_qa',
        roleCode: r.roleCode,
      });

      for (const endpoint of ['/api/v1/admin/system-check', '/api/v1/storage/status']) {
        const res = await app.request(endpoint, { method: 'GET', headers: { cookie } }, env);
        expect(res.status).toBe(403);
      }
    }
  });

  it('allows Founder (is_platform_admin=1) and logs SYSTEM_CHECK_ACCESSED audit event', async () => {
    const env = makeEnv();
    const founderCookie = await createSessionForUser({
      userId: 'usr_founder',
      email: 'founder@example.com',
      isPlatformAdmin: 1,
    });

    const sysRes = await app.request(
      '/api/v1/admin/system-check',
      { method: 'GET', headers: { cookie: founderCookie } },
      env,
    );
    expect(sysRes.status).toBe(200);
    expect(sysRes.headers.get('cache-control')).toBe('no-store, private');
    const body = await sysRes.json<{
      ok: boolean;
      data: {
        health: { service: string; status: string };
        version: { version: string };
        storage: { mode: string };
      };
    }>();
    expect(body.ok).toBe(true);
    expect(body.data.health.service).toBe('gahariel-api');
    expect(body.data.version.version).toBe('0.13.2-system-check');
    expect(body.data.storage.mode).toBe('deferred');

    const storageRes = await app.request(
      '/api/v1/storage/status',
      { method: 'GET', headers: { cookie: founderCookie } },
      env,
    );
    expect(storageRes.status).toBe(200);

    const auditRow = await db
      .prepare(
        `SELECT action, actor_user_id FROM audit_logs WHERE action = 'SYSTEM_CHECK_ACCESSED' LIMIT 1`,
      )
      .first<{ action: string; actor_user_id: string }>();
    expect(auditRow?.action).toBe('SYSTEM_CHECK_ACCESSED');
    expect(auditRow?.actor_user_id).toBe('usr_founder');
  });

  it('allows is_platform_admin via both passkey and password sessions, rejects non-admin password session', async () => {
    const env = makeEnv();
    const promotedPasskeyCookie = await createSessionForUser({
      userId: 'usr_promoted_founder',
      email: 'promoted-founder@example.com',
      isPlatformAdmin: 1,
      authMethod: 'passkey',
    });
    const promotedPasswordCookie = await createSessionForUser({
      userId: 'usr_promoted_founder',
      email: 'promoted-founder@example.com',
      isPlatformAdmin: 1,
      authMethod: 'password',
      skipUserInsert: true,
    });
    const nonAdminPasswordCookie = await createSessionForUser({
      userId: 'usr_non_admin_password',
      email: 'non-admin-password@example.com',
      isPlatformAdmin: 0,
      tenantId: 'ten_syscheck_qa',
      roleCode: 'contractor_owner',
      authMethod: 'password',
    });

    for (const cookie of [promotedPasskeyCookie, promotedPasswordCookie]) {
      const res = await app.request(
        '/api/v1/admin/system-check',
        { method: 'GET', headers: { cookie } },
        env,
      );
      expect(res.status).toBe(200);
    }

    const denied = await app.request(
      '/api/v1/admin/system-check',
      { method: 'GET', headers: { cookie: nonAdminPasswordCookie } },
      env,
    );
    expect(denied.status).toBe(403);

    const otpFounderCookie = await createSessionForUser({
      userId: 'usr_promoted_founder',
      email: 'promoted-founder@example.com',
      isPlatformAdmin: 1,
      authMethod: 'otp_email',
      skipUserInsert: true,
    });
    const otpDenied = await app.request(
      '/api/v1/admin/system-check',
      { method: 'GET', headers: { cookie: otpFounderCookie } },
      env,
    );
    expect(otpDenied.status).toBe(403);
    const otpDeniedJson = await otpDenied.json<{ error: { code: string } }>();
    expect(otpDeniedJson.error.code).toBe('OTP_SESSION_NOT_PERMITTED');
  });
});
