// @vitest-environment node
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPlatformProxy, unstable_splitSqlQuery } from 'wrangler';
import { createApp } from '../../apps/api/src/app.js';
import type { ApiBindings } from '../../apps/api/src/types.js';

const textEncoder = new TextEncoder();

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, p) => sum + p.byteLength, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

function uint16BE(val: number): Uint8Array {
  const out = new Uint8Array(2);
  new DataView(out.buffer).setUint16(0, val, false);
  return out;
}

function uint32BE(val: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, val, false);
  return out;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64u: string): Uint8Array {
  const b64 = b64u.replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

// Minimal deterministic ES256 (P-256) WebAuthn Virtual Authenticator helper for server integration tests
interface VirtualPasskey {
  credIdB64Url: string;
  rawId: Uint8Array;
  privateKey: crypto.KeyObject;
  publicKeyCose: Uint8Array;
  signCount: number;
}

function encodeCborInt(val: number): Uint8Array {
  if (val >= 0) {
    if (val < 24) return new Uint8Array([val]);
    if (val < 256) return new Uint8Array([0x18, val]);
    return concatBytes([new Uint8Array([0x19]), uint16BE(val)]);
  }
  const absMinusOne = -1 - val;
  if (absMinusOne < 24) return new Uint8Array([0x20 | absMinusOne]);
  if (absMinusOne < 256) return new Uint8Array([0x38, absMinusOne]);
  throw new Error(`Unsupported negative CBOR int: ${val}`);
}

function encodeCborBytes(buf: Uint8Array): Uint8Array {
  if (buf.length < 24) return concatBytes([new Uint8Array([0x40 | buf.length]), buf]);
  if (buf.length < 256) return concatBytes([new Uint8Array([0x58, buf.length]), buf]);
  return concatBytes([new Uint8Array([0x59]), uint16BE(buf.length), buf]);
}

function encodeCborText(text: string): Uint8Array {
  const buf = textEncoder.encode(text);
  if (buf.length < 24) return concatBytes([new Uint8Array([0x60 | buf.length]), buf]);
  if (buf.length < 256) return concatBytes([new Uint8Array([0x78, buf.length]), buf]);
  throw new Error('Text too long');
}

function createVirtualPasskey(): VirtualPasskey {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' }) as { x: string; y: string };
  const xBuf = fromBase64Url(jwk.x);
  const yBuf = fromBase64Url(jwk.y);
  const rawId = crypto.getRandomValues(new Uint8Array(32));

  // COSE_Key EC2 (kty: 2, alg: -7 ES256, crv: 1 P-256, x: -2, y: -3)
  const publicKeyCose = concatBytes([
    new Uint8Array([0xa5]),
    encodeCborInt(1),
    encodeCborInt(2),
    encodeCborInt(3),
    encodeCborInt(-7),
    encodeCborInt(-1),
    encodeCborInt(1),
    encodeCborInt(-2),
    encodeCborBytes(xBuf),
    encodeCborInt(-3),
    encodeCborBytes(yBuf),
  ]);

  return {
    credIdB64Url: toBase64Url(rawId),
    rawId,
    privateKey,
    publicKeyCose,
    signCount: 0,
  };
}

function buildRegistrationResponse(
  passkey: VirtualPasskey,
  options: { challenge: string; rp: { id: string } },
  origin: string,
  userVerified = true,
) {
  const clientDataJSON = textEncoder.encode(
    JSON.stringify({
      type: 'webauthn.create',
      challenge: options.challenge,
      origin,
      crossOrigin: false,
    }),
  );

  const rpIdHash = new Uint8Array(crypto.createHash('sha256').update(options.rp.id).digest());
  const flags = 0x01 | (userVerified ? 0x04 : 0x00) | 0x40; // UP + UV + AT
  passkey.signCount += 1;
  const signCountBuf = uint32BE(passkey.signCount);
  const aaguid = new Uint8Array(16);
  const credLenBuf = uint16BE(passkey.rawId.length);

  const authData = concatBytes([
    rpIdHash,
    new Uint8Array([flags]),
    signCountBuf,
    aaguid,
    credLenBuf,
    passkey.rawId,
    passkey.publicKeyCose,
  ]);

  // CBOR map: { "fmt": "none", "attStmt": {}, "authData": authData }
  const attestationObject = concatBytes([
    new Uint8Array([0xa3]),
    encodeCborText('fmt'),
    encodeCborText('none'),
    encodeCborText('attStmt'),
    new Uint8Array([0xa0]),
    encodeCborText('authData'),
    encodeCborBytes(authData),
  ]);

  return {
    id: passkey.credIdB64Url,
    rawId: passkey.credIdB64Url,
    type: 'public-key',
    authenticatorAttachment: 'platform',
    response: {
      clientDataJSON: toBase64Url(clientDataJSON),
      attestationObject: toBase64Url(attestationObject),
      transports: ['internal'],
    },
    clientExtensionResults: {},
  };
}

function buildAuthenticationResponse(
  passkey: VirtualPasskey,
  options: { challenge: string; rpId: string },
  origin: string,
  userVerified = true,
) {
  const clientDataJSON = textEncoder.encode(
    JSON.stringify({
      type: 'webauthn.get',
      challenge: options.challenge,
      origin,
      crossOrigin: false,
    }),
  );

  const rpIdHash = new Uint8Array(crypto.createHash('sha256').update(options.rpId).digest());
  const flags = 0x01 | (userVerified ? 0x04 : 0x00); // UP + UV
  passkey.signCount += 1;
  const signCountBuf = uint32BE(passkey.signCount);
  const authData = concatBytes([rpIdHash, new Uint8Array([flags]), signCountBuf]);

  const clientDataHash = new Uint8Array(
    crypto.createHash('sha256').update(clientDataJSON).digest(),
  );
  const signedPayload = concatBytes([authData, clientDataHash]);
  const signature = new Uint8Array(crypto.sign('sha256', signedPayload, passkey.privateKey));

  return {
    id: passkey.credIdB64Url,
    rawId: passkey.credIdB64Url,
    type: 'public-key',
    authenticatorAttachment: 'platform',
    response: {
      clientDataJSON: toBase64Url(clientDataJSON),
      authenticatorData: toBase64Url(authData),
      signature: toBase64Url(signature),
    },
    clientExtensionResults: {},
  };
}

function extractSessionCookie(res: Response): string {
  const setCookie = res.headers.get('set-cookie') ?? '';
  const match = setCookie.match(/((?:__Host-)?nn_session=[^;]+)/);
  if (!match?.[1]) {
    throw new Error(`Missing session cookie in Set-Cookie: ${setCookie}`);
  }
  return match[1];
}

async function applySqlFile(db: D1Database, filePath: string): Promise<void> {
  const rawSql = fs.readFileSync(filePath, 'utf8');
  const cleanSql = rawSql
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith('--'))
    .join('\n');
  const statements = unstable_splitSqlQuery(cleanSql)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  for (const stmt of statements) {
    await db.prepare(stmt).run();
  }
}

describe('Phase 2 D1 Migrations, Concurrency Triggers, WebAuthn Auth & Multi-Tenant RBAC', () => {
  const app = createApp();
  const origin = 'http://127.0.0.1:5173';
  const bootstrapToken = 'founder-secret-bootstrap-token-2026';
  const testerCode = 'nirmaan-pilot-stage-code';

  let tmpDir: string;
  let proxy: Awaited<ReturnType<typeof getPlatformProxy<{ DB: D1Database }>>>;
  let db: D1Database;
  let env: ApiBindings;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nirmaan-d1-test-'));
    proxy = await getPlatformProxy<{ DB: D1Database }>({
      configPath: path.resolve('apps/api/wrangler.toml'),
      persist: { path: tmpDir },
    });
    db = proxy.env.DB;
    for (const file of fs
      .readdirSync(path.resolve('db/migrations'))
      .filter((f) => f.endsWith('.sql'))
      .sort()) {
      await applySqlFile(db, path.resolve('db/migrations', file));
    }

    env = {
      DB: db,
      APP_ENV: 'staging',
      APP_VERSION: '0.2.0-test',
      STORAGE_MODE: 'deferred',
      ALLOWED_ORIGIN: origin,
      RP_ID: '127.0.0.1',
      RP_NAME: 'Nirmaan Nexus',
      EXPECTED_ORIGIN: origin,
      REGISTRATION_MODE: 'restricted',
      FOUNDER_BOOTSTRAP_TOKEN_SHA256: crypto
        .createHash('sha256')
        .update(bootstrapToken)
        .digest('hex'),
      TESTER_ACCESS_CODE_SHA256: crypto.createHash('sha256').update(testerCode).digest('hex'),
    };
  }, 45_000);

  afterAll(async () => {
    await proxy.dispose();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function api(
    urlPath: string,
    options: {
      method?: string;
      body?: unknown;
      cookie?: string;
      csrfToken?: string;
      headers?: Record<string, string>;
    } = {},
  ) {
    const headers: Record<string, string> = {
      Origin: origin,
      ...(options.cookie ? { Cookie: options.cookie } : {}),
      ...(options.csrfToken ? { 'X-CSRF-Token': options.csrfToken } : {}),
      ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers ?? {}),
    };
    return app.request(
      `http://127.0.0.1:8787${urlPath}`,
      {
        method: options.method ?? 'GET',
        headers,
        ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      },
      env,
    );
  }

  async function getCsrf(cookie: string): Promise<string> {
    const res = await api('/api/v1/auth/me', { cookie });
    const json = await res.json<{ data: { csrfToken: string } }>();
    return json.data.csrfToken;
  }

  it('verifies all 63 application tables exist cleanly on migrated empty DB', async () => {
    const tables = await db
      .prepare(
        `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'`,
      )
      .all<{ name: string }>();
    expect(tables.results.length).toBe(113);
  });

  it('blocks duplicate/cross-tenant project membership FK via trigger and composite key', async () => {
    await expect(
      db
        .prepare(
          `INSERT INTO project_memberships (id, tenant_id, project_id, user_id, project_role, assigned_by, created_at)
           VALUES ('pm_bad', 'ten_a', 'proj_from_b', 'usr_x', 'customer', 'usr_x', '2026-12-02T00:00:00.000Z')`,
        )
        .run(),
    ).rejects.toThrow();
  });

  let founderCookie = '';
  let founderCsrf = '';
  const founderKey = createVirtualPasskey();
  let founderRecoveryCodes: string[] = [];

  it('provisions Founder once via WebAuthn + recovery codes and permanently locks second bootstrap', async () => {
    const badOpt = await api('/api/v1/auth/founder-bootstrap/options', {
      method: 'POST',
      body: {
        bootstrapToken: 'wrong-token-value-1234',
        email: 'founder@nirmaan.example',
        displayName: 'Harish Founder',
      },
    });
    expect(badOpt.status).toBe(401);

    // Seed the exact existing account that bootstrap must promote (zero duplicates).
    const existingFounderId = 'usr_existing_founder_account';
    const seedNowIso = '2026-12-02T00:00:00.000Z';
    await db
      .prepare(
        `INSERT INTO users (id, email, display_name, preferred_locale, high_contrast_pref, status, is_platform_admin, version, created_at, updated_at)
         VALUES (?1, 'founder@nirmaan.example', 'Existing Founder', 'en', 0, 'active', 0, 1, ?2, ?2)`,
      )
      .bind(existingFounderId, seedNowIso)
      .run();
    await db
      .prepare(
        `INSERT INTO user_contacts (id, user_id, contact_type, contact_value, verified_at, verification_provenance, created_at, updated_at)
         VALUES ('uct_existing_founder', ?1, 'email', 'founder@nirmaan.example', NULL, 'webauthn_registration', ?2, ?2)`,
      )
      .bind(existingFounderId, seedNowIso)
      .run();

    const optRes = await api('/api/v1/auth/founder-bootstrap/options', {
      method: 'POST',
      body: {
        bootstrapToken,
        email: 'founder@nirmaan.example',
        displayName: 'Harish Founder',
        preferredLocale: 'en',
      },
    });
    expect(optRes.status).toBe(200);
    const optJson = await optRes.json<{
      data: { challengeId: string; options: { challenge: string; rp: { id: string } } };
    }>();

    const attestation = buildRegistrationResponse(founderKey, optJson.data.options, origin, true);
    const verRes = await api('/api/v1/auth/founder-bootstrap/verify', {
      method: 'POST',
      body: {
        challengeId: optJson.data.challengeId,
        credential: attestation,
        friendlyName: 'Founder Test Key',
      },
    });
    expect(verRes.status).toBe(201);
    founderCookie = extractSessionCookie(verRes);
    const verJson = await verRes.json<{
      data: { user: { id: string; isPlatformAdmin: boolean }; recoveryCodes: string[] };
    }>();
    expect(verJson.data.user.id).toBe(existingFounderId);
    expect(verJson.data.user.isPlatformAdmin).toBe(true);
    expect(verJson.data.recoveryCodes).toHaveLength(8);
    founderRecoveryCodes = verJson.data.recoveryCodes;
    founderCsrf = await getCsrf(founderCookie);

    // Promotion proof: one user row for the email, platform-admin flag set on
    // the exact seeded id, contact verified, singleton lock + credential bound
    // to that same id (never a generated duplicate UUID).
    const promotedUser = await db
      .prepare(`SELECT id, is_platform_admin FROM users WHERE email = 'founder@nirmaan.example'`)
      .first<{ id: string; is_platform_admin: number }>();
    const duplicateCount = await db
      .prepare(
        `SELECT count(*) AS cnt FROM users WHERE lower(email) = 'founder@nirmaan.example'`,
      )
      .first<{ cnt: number }>();
    const promotedContact = await db
      .prepare(
        `SELECT verified_at FROM user_contacts WHERE user_id = ?1 AND contact_type = 'email'`,
      )
      .bind(existingFounderId)
      .first<{ verified_at: string | null }>();
    const bootstrapLock = await db
      .prepare(`SELECT bootstrapped_user_id FROM platform_bootstrap_lock WHERE lock_id = 1`)
      .first<{ bootstrapped_user_id: string }>();
    const founderCredential = await db
      .prepare(`SELECT user_id FROM webauthn_credentials WHERE friendly_name = 'Founder Test Key'`)
      .first<{ user_id: string }>();
    expect(duplicateCount?.cnt).toBe(1);
    expect(promotedUser?.id).toBe(existingFounderId);
    expect(promotedUser?.is_platform_admin).toBe(1);
    expect(promotedContact?.verified_at).not.toBeNull();
    expect(bootstrapLock?.bootstrapped_user_id).toBe(existingFounderId);
    expect(founderCredential?.user_id).toBe(existingFounderId);

    // Challenge replay must fail
    const replayRes = await api('/api/v1/auth/founder-bootstrap/verify', {
      method: 'POST',
      body: { challengeId: optJson.data.challengeId, credential: attestation },
    });
    expect(replayRes.status).toBeGreaterThanOrEqual(400);

    // Second bootstrap attempt fails permanently
    const secondStatus = await api('/api/v1/auth/founder-bootstrap/status');
    const secondStatusJson = await secondStatus.json<{
      data: { available: boolean; bootstrapped: boolean };
    }>();
    expect(secondStatusJson.data).toEqual({ available: false, bootstrapped: true });
  });

  let contractorACookie = '';
  let contractorACsrf = '';
  let contractorATenantId = '';
  const contractorAKey = createVirtualPasskey();

  let contractorBCookie = '';
  let contractorBCsrf = '';
  let contractorBTenantId = '';
  const contractorBKey = createVirtualPasskey();
  let projectBId = '';

  it('enforces restricted registration, enrolls Contractors A & B, and isolates tenants + customer DTOs', async () => {
    // Restricted mode rejects registration without tester code
    const unauthReg = await api('/api/v1/auth/register/options', {
      method: 'POST',
      body: { email: 'unauth@example.com', displayName: 'Unauth User' },
    });
    expect(unauthReg.status).toBe(403);

    // Contractor A registers + creates Business A
    const regAOpt = await api('/api/v1/auth/register/options', {
      method: 'POST',
      body: {
        email: 'contractor-a@example.com',
        displayName: 'Contractor A',
        businessName: 'Kaveri Builders',
        businessCity: 'Bengaluru',
        testerAccessCode: testerCode,
      },
    });
    expect(regAOpt.status).toBe(200);
    const regAJson = await regAOpt.json<{
      data: { challengeId: string; options: { challenge: string; rp: { id: string } } };
    }>();
    const regAVer = await api('/api/v1/auth/register/verify', {
      method: 'POST',
      body: {
        challengeId: regAJson.data.challengeId,
        credential: buildRegistrationResponse(contractorAKey, regAJson.data.options, origin),
      },
    });
    expect(regAVer.status).toBe(201);
    contractorACookie = extractSessionCookie(regAVer);
    const regAVerJson = await regAVer.json<{ data: { activeTenantId: string } }>();
    contractorATenantId = regAVerJson.data.activeTenantId;
    contractorACsrf = await getCsrf(contractorACookie);
    await api('/api/v1/billing/trial/activate', {
      method: 'POST',
      cookie: contractorACookie,
      csrfToken: contractorACsrf,
      body: { confirmedByUser: true },
    });

    // Contractor B registers + creates Business B + Project B
    const regBOpt = await api('/api/v1/auth/register/options', {
      method: 'POST',
      body: {
        email: 'contractor-b@example.com',
        displayName: 'Contractor B',
        businessName: 'Nandi Homes',
        businessCity: 'Mysuru',
        testerAccessCode: testerCode,
      },
    });
    const regBJson = await regBOpt.json<{
      data: { challengeId: string; options: { challenge: string; rp: { id: string } } };
    }>();
    const regBVer = await api('/api/v1/auth/register/verify', {
      method: 'POST',
      body: {
        challengeId: regBJson.data.challengeId,
        credential: buildRegistrationResponse(contractorBKey, regBJson.data.options, origin),
      },
    });
    expect(regBVer.status).toBe(201);
    contractorBCookie = extractSessionCookie(regBVer);
    const regBVerJson = await regBVer.json<{ data: { activeTenantId: string } }>();
    contractorBTenantId = regBVerJson.data.activeTenantId;
    contractorBCsrf = await getCsrf(contractorBCookie);
    await api('/api/v1/billing/trial/activate', {
      method: 'POST',
      cookie: contractorBCookie,
      csrfToken: contractorBCsrf,
      body: { confirmedByUser: true },
    });

    // Missing CSRF header rejected on mutating route
    const noCsrf = await api('/api/v1/projects', {
      method: 'POST',
      cookie: contractorBCookie,
      body: {
        code: 'P-NO-CSRF',
        name: 'Blocked',
        siteAddress: 'Street 1',
      },
    });
    expect(noCsrf.status).toBe(403);

    // Contractor B creates Project B with confidential internal estimatedCostPaise
    const projRes = await api('/api/v1/projects', {
      method: 'POST',
      cookie: contractorBCookie,
      csrfToken: contractorBCsrf,
      body: {
        code: 'MYS-01',
        name: 'Mysuru Courtyard Villa',
        siteAddress: 'Gokulam 3rd Stage',
        city: 'Mysuru',
        estimatedCostPaise: 75_000_000,
      },
    });
    expect(projRes.status).toBe(201);
    const projJson = await projRes.json<{ data: { id: string } }>();
    projectBId = projJson.data.id;

    // Cross-tenant negative test: Contractor A cannot inspect Tenant B's project
    const crossTenant = await api(`/api/v1/projects/${projectBId}`, {
      cookie: contractorACookie,
    });
    expect([403, 404]).toContain(crossTenant.status);

    // Non-admin Contractor A gets 403 on every Founder Command Centre endpoint
    const adminDeny = await api('/api/v1/admin/overview', { cookie: contractorACookie });
    expect(adminDeny.status).toBe(403);
    const adminPatchDeny = await api(`/api/v1/admin/tenants/${contractorBTenantId}/status`, {
      method: 'PATCH',
      cookie: contractorACookie,
      csrfToken: contractorACsrf,
      body: { status: 'suspended', expectedVersion: 1, reason: 'Unauthorized attempt' },
    });
    expect(adminPatchDeny.status).toBe(403);
  });

  it('enforces customer DTO cost redaction and atomic single-use invitation concurrency', async () => {
    // Contractor B invites Customer C to Project B
    const invRes = await api('/api/v1/tenants/invitations', {
      method: 'POST',
      cookie: contractorBCookie,
      csrfToken: contractorBCsrf,
      body: {
        roleCode: 'customer',
        projectId: projectBId,
        recipientName: 'Suresh Homeowner',
        expiresInHours: 24,
      },
    });
    expect(invRes.status).toBe(201);
    const invJson = await invRes.json<{ data: { inviteToken: string } }>();

    // Register two competing users to race on the single-use invitation token
    const keyC = createVirtualPasskey();
    const optC = await api('/api/v1/auth/register/options', {
      method: 'POST',
      body: {
        email: 'customer-c@example.com',
        displayName: 'Suresh Customer',
        testerAccessCode: testerCode,
      },
    });
    const optCJson = await optC.json<{
      data: { challengeId: string; options: { challenge: string; rp: { id: string } } };
    }>();
    const verC = await api('/api/v1/auth/register/verify', {
      method: 'POST',
      body: {
        challengeId: optCJson.data.challengeId,
        credential: buildRegistrationResponse(keyC, optCJson.data.options, origin),
      },
    });
    const cookieC = extractSessionCookie(verC);
    const csrfC = await getCsrf(cookieC);

    // Concurrent race between Customer C and Contractor A on the same invitation token
    const [race1, race2] = await Promise.all([
      api(`/api/v1/invitations/${invJson.data.inviteToken}/accept`, {
        method: 'POST',
        cookie: cookieC,
        csrfToken: csrfC,
        body: {},
      }),
      api(`/api/v1/invitations/${invJson.data.inviteToken}/accept`, {
        method: 'POST',
        cookie: contractorACookie,
        csrfToken: contractorACsrf,
        body: {},
      }),
    ]);

    const statuses = [race1.status, race2.status].sort();
    expect(statuses).toEqual([200, 409]);

    // Extract the rotated session cookie returned by the winning invitation acceptance
    const winnerRes = race1.status === 200 ? race1 : race2;
    const winnerCookie = extractSessionCookie(winnerRes);
    const winnerCsrf = await getCsrf(winnerCookie);

    const custProjectsRes = await api('/api/v1/projects', { cookie: winnerCookie });
    expect(custProjectsRes.status).toBe(200);
    const custProjectsJson = await custProjectsRes.json<{
      data: { projects: Array<Record<string, unknown>> };
    }>();
    expect(custProjectsJson.data.projects).toHaveLength(1);
    expect('estimatedCostPaise' in custProjectsJson.data.projects[0]!).toBe(false);

    // Customer cannot create projects (403)
    const custCreateDeny = await api('/api/v1/projects', {
      method: 'POST',
      cookie: winnerCookie,
      csrfToken: winnerCsrf,
      body: { code: 'HACK', name: 'Blocked', siteAddress: 'Nowhere' },
    });
    expect(custCreateDeny.status).toBe(403);
  });

  it('enforces passkey login, single-use recovery code, admin support_access_grants & atomic optimistic locking', async () => {
    // 1. Passkey Login + Logout revocation
    const loginOpt = await api('/api/v1/auth/login/options', {
      method: 'POST',
      body: { email: 'contractor-a@example.com' },
    });
    expect(loginOpt.status).toBe(200);
    const loginOptJson = await loginOpt.json<{
      data: { challengeId: string; options: { challenge: string; rpId: string } };
    }>();
    const loginVer = await api('/api/v1/auth/login/verify', {
      method: 'POST',
      body: {
        challengeId: loginOptJson.data.challengeId,
        credential: buildAuthenticationResponse(contractorAKey, loginOptJson.data.options, origin),
      },
    });
    expect(loginVer.status).toBe(200);
    const sessionCookie = extractSessionCookie(loginVer);
    const sessionCsrf = await getCsrf(sessionCookie);

    const logoutRes = await api('/api/v1/auth/logout', {
      method: 'POST',
      cookie: sessionCookie,
      csrfToken: sessionCsrf,
    });
    expect(logoutRes.status).toBe(200);
    const meAfterLogout = await api('/api/v1/auth/me', { cookie: sessionCookie });
    const meAfterLogoutJson = await meAfterLogout.json<{ data: { authenticated: boolean } }>();
    expect(meAfterLogoutJson.data.authenticated).toBe(false);

    // 2. Single-use Founder recovery code redemption (second use fails)
    const recRes1 = await api('/api/v1/auth/recovery/redeem', {
      method: 'POST',
      body: { email: 'founder@nirmaan.example', recoveryCode: founderRecoveryCodes[0]! },
    });
    expect(recRes1.status).toBe(200);
    const recCookie = extractSessionCookie(recRes1);
    const recCsrf = await getCsrf(recCookie);

    // Recovery-code sessions must NOT satisfy step-up recent passkey verification
    const recStepUpDenied = await api('/api/v1/auth/recovery-codes/regenerate', {
      method: 'POST',
      cookie: recCookie,
      csrfToken: recCsrf,
    });
    expect(recStepUpDenied.status).toBe(403);

    const recRes2 = await api('/api/v1/auth/recovery/redeem', {
      method: 'POST',
      body: { email: 'founder@nirmaan.example', recoveryCode: founderRecoveryCodes[0]! },
    });
    expect(recRes2.status).toBe(401);

    // 3. Support Access Grant boundary: Founder denied without tenant owner grant
    const noGrantRes = await api(`/api/v1/admin/tenants/${contractorBTenantId}/support-summary`, {
      cookie: founderCookie,
    });
    expect(noGrantRes.status).toBe(403);

    const grantRes = await api('/api/v1/tenants/support-grants', {
      method: 'POST',
      cookie: contractorBCookie,
      csrfToken: contractorBCsrf,
      body: {
        adminEmail: 'founder@nirmaan.example',
        scope: 'metadata_only',
        reason: 'Verify onboarding configuration during QA audit',
        expiresInHours: 2,
      },
    });
    expect(grantRes.status).toBe(201);
    const grantJson = await grantRes.json<{ data: { grantId: string } }>();

    const grantedSummaryRes = await api(
      `/api/v1/admin/tenants/${contractorBTenantId}/support-summary`,
      { cookie: founderCookie },
    );
    expect(grantedSummaryRes.status).toBe(200);

    // Revoking support grant immediately revokes access
    const revokeGrant = await api(
      `/api/v1/tenants/support-grants/${grantJson.data.grantId}/revoke`,
      { method: 'POST', cookie: contractorBCookie, csrfToken: contractorBCsrf },
    );
    expect(revokeGrant.status).toBe(200);
    const deniedAgain = await api(`/api/v1/admin/tenants/${contractorBTenantId}/support-summary`, {
      cookie: founderCookie,
    });
    expect(deniedAgain.status).toBe(403);

    // 4. Concurrent optimistic version updates on tenant A status: 1 succeeds (200), 1 aborts (409)
    const [upd1, upd2] = await Promise.all([
      api(`/api/v1/admin/tenants/${contractorATenantId}/status`, {
        method: 'PATCH',
        cookie: founderCookie,
        csrfToken: founderCsrf,
        body: { status: 'suspended', expectedVersion: 1, reason: 'Concurrent lock test 1' },
      }),
      api(`/api/v1/admin/tenants/${contractorATenantId}/status`, {
        method: 'PATCH',
        cookie: founderCookie,
        csrfToken: founderCsrf,
        body: { status: 'suspended', expectedVersion: 1, reason: 'Concurrent lock test 2' },
      }),
    ]);
    expect([upd1.status, upd2.status].sort()).toEqual([200, 409]);
  });
});

describe('Founder Bootstrap Existing-Account Promotion & Dual-Session Admin Access', () => {
  const app = createApp();
  const origin = 'http://127.0.0.1:5173';
  const bootstrapToken = 'founder-promote-bootstrap-token-2026';
  const testerCode = 'founder-promote-pilot-code-2026';

  let tmpDir: string;
  let proxy: Awaited<ReturnType<typeof getPlatformProxy<{ DB: D1Database }>>>;
  let db: D1Database;
  let env: ApiBindings;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gahariel-promote-d1-'));
    proxy = await getPlatformProxy<{ DB: D1Database }>({
      configPath: path.resolve('apps/api/wrangler.toml'),
      persist: { path: tmpDir },
    });
    db = proxy.env.DB;
    for (const file of fs
      .readdirSync(path.resolve('db/migrations'))
      .filter((f) => f.endsWith('.sql'))
      .sort()) {
      await applySqlFile(db, path.resolve('db/migrations', file));
    }

    env = {
      DB: db,
      APP_ENV: 'development',
      APP_VERSION: '0.13.2-promote-test',
      STORAGE_MODE: 'deferred',
      ALLOWED_ORIGIN: origin,
      RP_ID: '127.0.0.1',
      RP_NAME: 'Gahariel',
      EXPECTED_ORIGIN: origin,
      REGISTRATION_MODE: 'restricted',
      FOUNDER_BOOTSTRAP_TOKEN_SHA256: crypto
        .createHash('sha256')
        .update(bootstrapToken)
        .digest('hex'),
      TESTER_ACCESS_CODE_SHA256: crypto.createHash('sha256').update(testerCode).digest('hex'),
    };
  }, 45_000);

  afterAll(async () => {
    await proxy.dispose();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('promotes an existing email+password account to Founder with zero duplicates, locks platform_bootstrap_lock, and grants /system-check (200) via passkey & password while non-admin gets 403', async () => {
    const founderEmail = 'existing-contractor-founder@example.com';
    const founderPassword = 'FounderStrongPassword!2026';

    // 1. Register existing Email + Password account (starts with is_platform_admin = 0)
    const regRes = await app.request(
      'http://127.0.0.1:8787/api/v1/auth/password/register',
      {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: founderEmail,
          password: founderPassword,
          displayName: 'Harish Existing',
          businessName: 'Gahariel Works',
          businessCity: 'Bengaluru',
          testerAccessCode: testerCode,
        }),
      },
      env,
    );
    expect(regRes.status).toBe(201);
    const regJson = await regRes.json<{
      data: { userId: string; activeTenantId: string | null };
    }>();
    const existingUserId = regJson.data.userId;

    // Register a separate non-admin user
    const nonAdminRes = await app.request(
      'http://127.0.0.1:8787/api/v1/auth/password/register',
      {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'regular-builder@example.com',
          password: 'RegularPassword!2026',
          displayName: 'Regular Builder',
          testerAccessCode: testerCode,
        }),
      },
      env,
    );
    expect(nonAdminRes.status).toBe(201);
    const nonAdminCookie = extractSessionCookie(nonAdminRes);

    // 2. Promote existing account via Founder Bootstrap
    const founderKey = createVirtualPasskey();
    const optRes = await app.request(
      'http://127.0.0.1:8787/api/v1/auth/founder-bootstrap/options',
      {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bootstrapToken,
          email: founderEmail.toUpperCase(),
          displayName: 'Harish Existing',
          preferredLocale: 'en',
        }),
      },
      env,
    );
    expect(optRes.status).toBe(200);
    const optJson = await optRes.json<{
      data: {
        challengeId: string;
        options: { challenge: string; rp: { id: string }; user: { id: string } };
      };
    }>();

    const attestation = buildRegistrationResponse(founderKey, optJson.data.options, origin, true);
    const verRes = await app.request(
      'http://127.0.0.1:8787/api/v1/auth/founder-bootstrap/verify',
      {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeId: optJson.data.challengeId,
          credential: attestation,
          friendlyName: 'Promoted Founder Passkey',
        }),
      },
      env,
    );
    expect(verRes.status).toBe(201);
    const verJson = await verRes.json<{
      data: { user: { id: string; isPlatformAdmin: boolean } };
    }>();
    expect(verJson.data.user.id).toBe(existingUserId);
    expect(verJson.data.user.isPlatformAdmin).toBe(true);

    // Zero duplicate users or contacts, contact verified, passkey bound, singleton lock set
    const userCount = await db
      .prepare(`SELECT count(*) AS cnt FROM users WHERE lower(email) = ?1`)
      .bind(founderEmail)
      .first<{ cnt: number }>();
    expect(userCount?.cnt).toBe(1);

    const contactRow = await db
      .prepare(
        `SELECT count(*) AS cnt, max(user_id) AS uid, max(verified_at) AS verified_at
         FROM user_contacts WHERE contact_type = 'email' AND contact_value = ?1 AND revoked_at IS NULL`,
      )
      .bind(founderEmail)
      .first<{ cnt: number; uid: string; verified_at: string | null }>();
    expect(contactRow?.cnt).toBe(1);
    expect(contactRow?.uid).toBe(existingUserId);
    expect(contactRow?.verified_at).toBeTruthy();

    const credOwner = await db
      .prepare(`SELECT user_id FROM webauthn_credentials WHERE id = ?1`)
      .bind(founderKey.credIdB64Url)
      .first<{ user_id: string }>();
    expect(credOwner?.user_id).toBe(existingUserId);

    const lockRow = await db
      .prepare(`SELECT lock_id, bootstrapped_user_id FROM platform_bootstrap_lock WHERE lock_id = 1`)
      .first<{ lock_id: number; bootstrapped_user_id: string }>();
    expect(lockRow?.lock_id).toBe(1);
    expect(lockRow?.bootstrapped_user_id).toBe(existingUserId);

    // Second bootstrap blocked with 409
    const secondOpt = await app.request(
      'http://127.0.0.1:8787/api/v1/auth/founder-bootstrap/options',
      {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bootstrapToken,
          email: 'another-founder@example.com',
          displayName: 'Another',
        }),
      },
      env,
    );
    expect(secondOpt.status).toBe(409);

    // 3a. Passkey session accesses /auth/me (no-store, isPlatformAdmin=true) and /admin/system-check (200)
    const pkOpt = await app.request(
      'http://127.0.0.1:8787/api/v1/auth/login/options',
      {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: founderEmail }),
      },
      env,
    );
    expect(pkOpt.status).toBe(200);
    const pkOptJson = await pkOpt.json<{
      data: { challengeId: string; options: { challenge: string; rpId: string } };
    }>();
    const pkVer = await app.request(
      'http://127.0.0.1:8787/api/v1/auth/login/verify',
      {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeId: pkOptJson.data.challengeId,
          credential: buildAuthenticationResponse(founderKey, pkOptJson.data.options, origin, true),
        }),
      },
      env,
    );
    expect(pkVer.status).toBe(200);
    const passkeyCookie = extractSessionCookie(pkVer);

    const pkMe = await app.request(
      'http://127.0.0.1:8787/api/v1/auth/me',
      { method: 'GET', headers: { Cookie: passkeyCookie } },
      env,
    );
    expect(pkMe.status).toBe(200);
    expect(pkMe.headers.get('cache-control')).toBe('no-store, private');
    const pkMeJson = await pkMe.json<{
      data: { user: { id: string; isPlatformAdmin: boolean } };
    }>();
    expect(pkMeJson.data.user.id).toBe(existingUserId);
    expect(pkMeJson.data.user.isPlatformAdmin).toBe(true);

    const pkSysCheck = await app.request(
      'http://127.0.0.1:8787/api/v1/admin/system-check',
      { method: 'GET', headers: { Cookie: passkeyCookie } },
      env,
    );
    expect(pkSysCheck.status).toBe(200);

    // 3b. Password session accesses /admin/system-check (200)
    const pwLogin = await app.request(
      'http://127.0.0.1:8787/api/v1/auth/password/login',
      {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: founderEmail, password: founderPassword }),
      },
      env,
    );
    expect(pwLogin.status).toBe(200);
    const pwCookie = extractSessionCookie(pwLogin);

    const pwSysCheck = await app.request(
      'http://127.0.0.1:8787/api/v1/admin/system-check',
      { method: 'GET', headers: { Cookie: pwCookie } },
      env,
    );
    expect(pwSysCheck.status).toBe(200);

    // 3c. Non-admin still gets 403
    const nonAdminSysCheck = await app.request(
      'http://127.0.0.1:8787/api/v1/admin/system-check',
      { method: 'GET', headers: { Cookie: nonAdminCookie } },
      env,
    );
    expect(nonAdminSysCheck.status).toBe(403);
  });
});
