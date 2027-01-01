// @vitest-environment node
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPlatformProxy, unstable_splitSqlQuery } from 'wrangler';
import { createApp } from '../../apps/api/src/app.js';
import { executeAtomicBatch } from '../../apps/api/src/lib/d1.js';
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
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64u: string): Uint8Array {
  const b64 = b64u.replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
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

interface VirtualPasskey {
  credIdB64Url: string;
  rawId: Uint8Array;
  privateKey: crypto.KeyObject;
  publicKeyCose: Uint8Array;
  signCount: number;
}

function createVirtualPasskey(): VirtualPasskey {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' }) as { x: string; y: string };
  const xBuf = fromBase64Url(jwk.x);
  const yBuf = fromBase64Url(jwk.y);
  const rawId = crypto.getRandomValues(new Uint8Array(32));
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
  return { credIdB64Url: toBase64Url(rawId), rawId, privateKey, publicKeyCose, signCount: 0 };
}

function buildRegistrationResponse(
  passkey: VirtualPasskey,
  options: { challenge: string; rp: { id: string } },
  origin: string,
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
  passkey.signCount += 1;
  const authData = concatBytes([
    rpIdHash,
    new Uint8Array([0x45]),
    uint32BE(passkey.signCount),
    new Uint8Array(16),
    uint16BE(passkey.rawId.length),
    passkey.rawId,
    passkey.publicKeyCose,
  ]);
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

function extractSessionCookie(res: Response): string {
  const setCookie = res.headers.get('set-cookie') ?? '';
  const match = setCookie.match(/((?:__Host-)?nn_session=[^;]+)/);
  if (!match?.[1]) throw new Error(`Missing session cookie: ${setCookie}`);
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

describe('Phase 3 Contractor Business Core — Multi-Tenant Security, Immutability & Ledgers', () => {
  const app = createApp();
  const origin = 'http://127.0.0.1:5173';
  const bootstrapToken = 'founder-secret-bootstrap-token-p3';
  const testerCode = 'nirmaan-pilot-phase3-code';

  let tmpDir: string;
  let proxy: Awaited<ReturnType<typeof getPlatformProxy<{ DB: D1Database }>>>;
  let db: D1Database;
  let env: ApiBindings;

  let founderCookie = '';
  let tenantAContractorCookie = '';
  let tenantAContractorCsrf = '';
  let tenantAContractorUserId = '';
  let tenantAId = '';
  let tenantASupervisorCookie = '';
  let tenantASupervisorCsrf = '';
  let tenantASupervisorUserId = '';
  let tenantACustomerCookie = '';
  let tenantACustomerUserId = '';
  let tenantBContractorCookie = '';

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nirmaan-p3-d1-test-'));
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
      APP_VERSION: '0.3.0-test',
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

  async function getMe(cookie: string) {
    const res = await api('/api/v1/auth/me', { cookie });
    return res.json<{
      data: {
        csrfToken: string;
        user: { id: string; email: string };
        activeMembership: { tenantId: string } | null;
      };
    }>();
  }

  async function registerUser(opts: {
    email: string;
    displayName: string;
    businessName?: string;
    inviteToken?: string;
    accessCode?: string;
  }) {
    const passkey = createVirtualPasskey();
    const optRes = await api('/api/v1/auth/register/options', {
      method: 'POST',
      body: {
        email: opts.email,
        displayName: opts.displayName,
        ...(opts.accessCode ? { testerAccessCode: opts.accessCode } : {}),
        ...(opts.businessName
          ? { businessName: opts.businessName, businessCity: 'Bengaluru' }
          : {}),
      },
    });
    expect(optRes.status).toBe(200);
    const optJson = await optRes.json<{
      data: { challengeId: string; options: { challenge: string; rp: { id: string } } };
    }>();
    const verRes = await api('/api/v1/auth/register/verify', {
      method: 'POST',
      body: {
        challengeId: optJson.data.challengeId,
        credential: buildRegistrationResponse(passkey, optJson.data.options, origin),
      },
    });
    expect(verRes.status).toBe(201);
    let cookie = extractSessionCookie(verRes);
    let me = await getMe(cookie);

    if (opts.inviteToken) {
      const acceptRes = await api(`/api/v1/invitations/${opts.inviteToken}/accept`, {
        method: 'POST',
        cookie,
        csrfToken: me.data.csrfToken,
        body: {},
      });
      expect(acceptRes.status).toBe(200);
      cookie = extractSessionCookie(acceptRes);
      me = await getMe(cookie);
    } else {
      await api('/api/v1/billing/trial/activate', {
        method: 'POST',
        cookie,
        csrfToken: me.data.csrfToken,
        body: { confirmedByUser: true },
      });
    }

    return {
      cookie,
      csrf: me.data.csrfToken,
      userId: me.data.user.id,
      tenantId: me.data.activeMembership?.tenantId ?? '',
    };
  }

  it('sets up Founder, Tenant A (Contractor/Supervisor/Customer), and Tenant B (Contractor)', async () => {
    const fPasskey = createVirtualPasskey();
    const fOpt = await api('/api/v1/auth/founder-bootstrap/options', {
      method: 'POST',
      body: {
        bootstrapToken,
        email: 'founder.p3@nirmaan.example',
        displayName: 'Founder P3',
        preferredLocale: 'en',
      },
    });
    expect(fOpt.status).toBe(200);
    const fOptJson = await fOpt.json<{
      data: { challengeId: string; options: { challenge: string; rp: { id: string } } };
    }>();
    const fVer = await api('/api/v1/auth/founder-bootstrap/verify', {
      method: 'POST',
      body: {
        challengeId: fOptJson.data.challengeId,
        credential: buildRegistrationResponse(fPasskey, fOptJson.data.options, origin),
        friendlyName: 'Founder P3 Key',
      },
    });
    expect(fVer.status).toBe(201);
    founderCookie = extractSessionCookie(fVer);

    const aOwner = await registerUser({
      email: 'contractor.a@nirmaan.example',
      displayName: 'Ramesh Builders',
      businessName: 'Ramesh Infra Bengaluru',
      accessCode: testerCode,
    });
    tenantAContractorCookie = aOwner.cookie;
    tenantAContractorCsrf = aOwner.csrf;
    tenantAContractorUserId = aOwner.userId;
    tenantAId = aOwner.tenantId;

    const supInvRes = await api('/api/v1/tenants/invitations', {
      method: 'POST',
      cookie: tenantAContractorCookie,
      csrfToken: tenantAContractorCsrf,
      body: {
        recipientName: 'Karthik Supervisor',
        roleCode: 'supervisor_engineer',
        expiresInHours: 24,
      },
    });
    expect(supInvRes.status).toBe(201);
    const supInvJson = await supInvRes.json<{ data: { inviteToken: string } }>();
    const supUser = await registerUser({
      email: 'supervisor.a@nirmaan.example',
      displayName: 'Karthik Supervisor',
      inviteToken: supInvJson.data.inviteToken,
      accessCode: testerCode,
    });
    tenantASupervisorCookie = supUser.cookie;
    tenantASupervisorCsrf = supUser.csrf;
    tenantASupervisorUserId = supUser.userId;

    const custInvRes = await api('/api/v1/tenants/invitations', {
      method: 'POST',
      cookie: tenantAContractorCookie,
      csrfToken: tenantAContractorCsrf,
      body: { recipientName: 'Ananya Homeowner', roleCode: 'customer', expiresInHours: 24 },
    });
    expect(custInvRes.status).toBe(201);
    const custInvJson = await custInvRes.json<{ data: { inviteToken: string } }>();
    const custUser = await registerUser({
      email: 'customer.a@nirmaan.example',
      displayName: 'Ananya Homeowner',
      inviteToken: custInvJson.data.inviteToken,
      accessCode: testerCode,
    });
    tenantACustomerCookie = custUser.cookie;
    tenantACustomerUserId = custUser.userId;

    const bOwner = await registerUser({
      email: 'contractor.b@nirmaan.example',
      displayName: 'Mysuru Works',
      businessName: 'Mysuru Heritage Builders',
      accessCode: testerCode,
    });
    tenantBContractorCookie = bOwner.cookie;
  });

  let customerAId = '';
  let projectA1Id = '';
  let projectA2Id = '';
  let quoteA1Id = '';
  let quoteA1Rev2Id = '';
  let contractA1Id = '';
  let paymentA1PendingId = '';
  let expenseA1Id = '';
  let workerA1Id = '';
  let attendanceA1Id = '';

  it('rejects unauthenticated and CSRF-missing calls across Phase 3 routes', async () => {
    expect((await api('/api/v1/customers')).status).toBe(401);
    expect((await api('/api/v1/expenses')).status).toBe(401);
    expect((await api('/api/v1/wages/summary')).status).toBe(401);
    expect(
      (
        await api('/api/v1/customers', {
          method: 'POST',
          cookie: tenantAContractorCookie,
          body: { displayName: 'No CSRF' },
        })
      ).status,
    ).toBe(403);
  });

  it('creates Customer Directory, SiteSync Projects & Milestones, and enforces project delete guard', async () => {
    const custRes = await api('/api/v1/customers', {
      method: 'POST',
      cookie: tenantAContractorCookie,
      csrfToken: tenantAContractorCsrf,
      body: {
        displayName: 'Smt. Deepa & Sri Rajesh',
        phone: '+91 98450 22334',
        city: 'Bengaluru',
        preferredLanguage: 'kn',
        requirementsNotes: 'G+2 Indiranagar corner plot residence',
      },
    });
    expect(custRes.status).toBe(201);
    const custJson = await custRes.json<{ data: { customer: { id: string; version: number } } }>();
    customerAId = custJson.data.customer.id;

    // Stale expectedVersion conflict check
    const staleCust = await api(`/api/v1/customers/${customerAId}`, {
      method: 'PATCH',
      cookie: tenantAContractorCookie,
      csrfToken: tenantAContractorCsrf,
      body: { expectedVersion: 99, displayName: 'Wrong Version' },
    });
    expect(staleCust.status).toBe(409);

    const p1Res = await api('/api/v1/projects', {
      method: 'POST',
      cookie: tenantAContractorCookie,
      csrfToken: tenantAContractorCsrf,
      body: {
        code: 'IND-101',
        name: 'Indiranagar Residence G+2',
        customerId: customerAId,
        constructionCategory: 'residential_new',
        siteAddress: '42 12th Main, Indiranagar',
        city: 'Bengaluru',
        estimatedCostPaise: 50_00_00_000,
      },
    });
    expect(p1Res.status).toBe(201);
    projectA1Id = (await p1Res.json<{ data: { id: string } }>()).data.id;

    const p2Res = await api('/api/v1/projects', {
      method: 'POST',
      cookie: tenantAContractorCookie,
      csrfToken: tenantAContractorCsrf,
      body: {
        code: 'JYN-202',
        name: 'Jayanagar Commercial Fitout',
        constructionCategory: 'commercial',
        siteAddress: '11th Cross, Jayanagar',
        city: 'Bengaluru',
        estimatedCostPaise: 20_00_00_000,
      },
    });
    expect(p2Res.status).toBe(201);
    projectA2Id = (await p2Res.json<{ data: { id: string } }>()).data.id;

    // Assign supervisor & customer strictly to Project A1 (NOT A2)
    expect(
      (
        await api(`/api/v1/projects/${projectA1Id}/members`, {
          method: 'POST',
          cookie: tenantAContractorCookie,
          csrfToken: tenantAContractorCsrf,
          body: { userId: tenantASupervisorUserId, projectRole: 'supervisor_engineer' },
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await api(`/api/v1/projects/${projectA1Id}/members`, {
          method: 'POST',
          cookie: tenantAContractorCookie,
          csrfToken: tenantAContractorCsrf,
          body: { userId: tenantACustomerUserId, projectRole: 'customer' },
        })
      ).status,
    ).toBe(201);

    // Add 2 milestones to Project A1 (60% + 40%) and mark first completed
    const ms1 = await api(`/api/v1/projects/${projectA1Id}/milestones`, {
      method: 'POST',
      cookie: tenantAContractorCookie,
      csrfToken: tenantAContractorCsrf,
      body: { title: 'Plinth Beam & Sump', weightBps: 6000 },
    });
    expect(ms1.status).toBe(201);
    const ms1Id = (await ms1.json<{ data: { milestone: { id: string } } }>()).data.milestone.id;

    const ms2 = await api(`/api/v1/projects/${projectA1Id}/milestones`, {
      method: 'POST',
      cookie: tenantAContractorCookie,
      csrfToken: tenantAContractorCsrf,
      body: { title: 'Roof Slab Shuttering', weightBps: 4000 },
    });
    expect(ms2.status).toBe(201);

    const msComplete = await api(`/api/v1/projects/${projectA1Id}/milestones/${ms1Id}`, {
      method: 'PATCH',
      cookie: tenantASupervisorCookie,
      csrfToken: tenantASupervisorCsrf,
      body: { status: 'completed' },
    });
    expect(msComplete.status).toBe(200);
    const msList = await (
      await api(`/api/v1/projects/${projectA1Id}/milestones`, { cookie: tenantACustomerCookie })
    ).json<{ data: { progress: { progressPercent: number } } }>();
    expect(msList.data.progress.progressPercent).toBe(60);

    // Create minimal-field site with blank optional fields (auto-generated code, default city/address, ₹0 budget)
    const minimalRes = await api('/api/v1/projects', {
      method: 'POST',
      cookie: tenantAContractorCookie,
      csrfToken: tenantAContractorCsrf,
      body: {
        name: 'Koramangala Minimal Annex',
        code: '',
        siteAddress: '',
        city: '',
        customerId: '',
        estimatedCostPaise: 0,
      },
    });
    expect(minimalRes.status).toBe(201);
    const minimalJson = await minimalRes.json<{
      data: { id: string; code: string; name: string; customerId: string | null };
    }>();
    expect(minimalJson.data.name).toBe('Koramangala Minimal Annex');
    expect(minimalJson.data.code).toMatch(/^KORAMANGAL-[A-Z0-9]{6}$/);
    expect(minimalJson.data.customerId).toBeNull();

    // Non-ASCII Kannada name only (all optional fields omitted) generates ASCII site code + Bengaluru fallback
    const knMinRes = await api('/api/v1/projects', {
      method: 'POST',
      cookie: tenantAContractorCookie,
      csrfToken: tenantAContractorCsrf,
      body: { name: 'ನಮ್ಮ ಹೊಸ ಮನೆ' },
    });
    expect(knMinRes.status).toBe(201);
    const knMinJson = await knMinRes.json<{ data: { id: string; code: string } }>();
    expect(knMinJson.data.code).toMatch(/^SITE-[A-Z0-9]{6}$/);

    // Invalid short site name still returns structured field-level 400 VALIDATION_ERROR
    const badNameRes = await api('/api/v1/projects', {
      method: 'POST',
      cookie: tenantAContractorCookie,
      csrfToken: tenantAContractorCsrf,
      body: { name: 'A' },
    });
    expect(badNameRes.status).toBe(400);
    const badNameJson = await badNameRes.json<{
      ok: boolean;
      error: { code: string; details?: { issues?: Array<{ path: string; message: string }> } };
    }>();
    expect(badNameJson.ok).toBe(false);
    expect(badNameJson.error.code).toBe('VALIDATION_ERROR');
    expect(badNameJson.error.details?.issues?.some((i) => i.path === 'name')).toBe(true);

    // Clean up extra test sites so subsequent test counts stay unchanged
    for (const extraId of [minimalJson.data.id, knMinJson.data.id]) {
      expect(
        (
          await api(`/api/v1/projects/${extraId}`, {
            method: 'DELETE',
            cookie: tenantAContractorCookie,
            csrfToken: tenantAContractorCsrf,
          })
        ).status,
      ).toBe(200);
    }

    // Create blank Project A3 and safely delete it
    const p3Res = await api('/api/v1/projects', {
      method: 'POST',
      cookie: tenantAContractorCookie,
      csrfToken: tenantAContractorCsrf,
      body: { code: 'TMP-999', name: 'Blank Disposable Site', siteAddress: 'Test Rd' },
    });
    const p3Id = (await p3Res.json<{ data: { id: string } }>()).data.id;
    expect(
      (
        await api(`/api/v1/projects/${p3Id}`, {
          method: 'DELETE',
          cookie: tenantAContractorCookie,
          csrfToken: tenantAContractorCsrf,
        })
      ).status,
    ).toBe(200);
  });

  it('computes server quotation totals, enforces immutability trigger on issue, and redacts customer internal costs', async () => {
    const qRes = await api(`/api/v1/projects/${projectA1Id}/quotations`, {
      method: 'POST',
      cookie: tenantAContractorCookie,
      csrfToken: tenantAContractorCsrf,
      body: {
        customerId: customerAId,
        workDescription: 'Structural RCC + Brickwork Package',
        items: [
          {
            description: 'RCC Superstructure M25',
            unit: 'sqft',
            quantityMilli: 1000_000, // 1000 sqft
            unitRatePaise: 200_000, // ₹2,000/sqft => ₹20,00,000
            estimatedCostRatePaise: 155_000, // ₹1,550/sqft private cost
            taxBps: 1800,
          },
        ],
        labourChargesPaise: 50_00_000,
        discountPaise: 10_00_000,
        taxMode: 'exclusive_flat',
        taxBps: 1800,
      },
    });
    expect(qRes.status).toBe(201);
    const qJson = await qRes.json<{
      data: {
        quotation: { id: string; subtotalPaise: number; taxPaise: number; totalPaise: number };
      };
    }>();
    quoteA1Id = qJson.data.quotation.id;
    // 20,00,000 + 50,000 - 10,000 = 20,40,000 = 204,000,000 paise
    expect(qJson.data.quotation.subtotalPaise).toBe(204_000_000);
    expect(qJson.data.quotation.taxPaise).toBe(36_720_000);
    expect(qJson.data.quotation.totalPaise).toBe(240_720_000);

    // Issue quote -> permanently immutable
    const sendRes = await api(`/api/v1/quotations/${quoteA1Id}/send`, {
      method: 'POST',
      cookie: tenantAContractorCookie,
      csrfToken: tenantAContractorCsrf,
    });
    expect(sendRes.status).toBe(200);

    // API rejects editing issued quote
    expect(
      (
        await api(`/api/v1/quotations/${quoteA1Id}`, {
          method: 'PATCH',
          cookie: tenantAContractorCookie,
          csrfToken: tenantAContractorCsrf,
          body: { expectedVersion: 2, workDescription: 'Tamper Attempt' },
        })
      ).status,
    ).toBe(409);

    // D1 trigger blocks raw SQL tampering on issued quotation too
    await expect(
      db.prepare(`UPDATE quotations SET total_paise = 100 WHERE id = ?1`).bind(quoteA1Id).run(),
    ).rejects.toThrow();

    // Contractor sees internal cost fields
    const contractorView = await (
      await api(`/api/v1/quotations/${quoteA1Id}`, { cookie: tenantAContractorCookie })
    ).json<{
      data: {
        quotation: {
          estimatedInternalCostPaise?: number;
          items: Array<{ estimatedCostRatePaise?: number }>;
        };
      };
    }>();
    expect(contractorView.data.quotation.estimatedInternalCostPaise).toBe(160_000_000);
    expect(contractorView.data.quotation.items[0]?.estimatedCostRatePaise).toBe(155_000);

    // Customer sees quote WITHOUT internal cost fields
    const customerViewRes = await api(`/api/v1/quotations/${quoteA1Id}`, {
      cookie: tenantACustomerCookie,
    });
    expect(customerViewRes.status).toBe(200);
    const customerViewText = await customerViewRes.text();
    expect(customerViewText).not.toContain('estimatedInternalCostPaise');
    expect(customerViewText).not.toContain('estimatedCostRatePaise');

    // Supervisor cannot view quotations
    expect(
      (await api(`/api/v1/quotations/${quoteA1Id}`, { cookie: tenantASupervisorCookie })).status,
    ).toBe(403);

    // Create revision draft from issued quotation (marks quoteA1Id as superseded)
    const revRes = await api(`/api/v1/quotations/${quoteA1Id}/revise`, {
      method: 'POST',
      cookie: tenantAContractorCookie,
      csrfToken: tenantAContractorCsrf,
    });
    expect(revRes.status).toBe(201);
    const revJson = await revRes.json<{
      data: { quotationId: string; revisionNumber: number; status: string };
    }>();
    expect(revJson.data.revisionNumber).toBe(2);
    expect(revJson.data.status).toBe('draft');
    quoteA1Rev2Id = revJson.data.quotationId;
  });

  it('creates and finalizes SmartContract v1 with SHA-256 and append-only immutability', async () => {
    // Linking superseded quotation must return 409 QUOTATION_NOT_ELIGIBLE
    expect(
      (
        await api(`/api/v1/projects/${projectA1Id}/contracts`, {
          method: 'POST',
          cookie: tenantAContractorCookie,
          csrfToken: tenantAContractorCsrf,
          body: {
            sourceQuotationId: quoteA1Id,
            customerId: customerAId,
            title: 'Superseded Rejection Test',
            scopeSummary: 'Should reject superseded quotation',
            materialResponsibility: 'Contractor',
            labourResponsibility: 'Contractor',
            termsText: 'Terms',
          },
        })
      ).status,
    ).toBe(409);

    const cRes = await api(`/api/v1/projects/${projectA1Id}/contracts`, {
      method: 'POST',
      cookie: tenantAContractorCookie,
      csrfToken: tenantAContractorCsrf,
      body: {
        sourceQuotationId: quoteA1Rev2Id,
        customerId: customerAId,
        title: 'Main Residence Civil Agreement',
        scopeSummary: 'G+2 residential civil shell & masonry',
        materialResponsibility: 'Contractor supplies UltraTech cement & JSW Fe550D steel.',
        labourResponsibility: 'Contractor provides all skilled masons, centring & helpers.',
        termsText: 'Milestone-based stage payments. Variations require written change order.',
      },
    });
    expect(cRes.status).toBe(201);
    contractA1Id = (await cRes.json<{ data: { contract: { id: string } } }>()).data.contract.id;

    const finRes = await api(`/api/v1/contracts/${contractA1Id}/finalize`, {
      method: 'POST',
      cookie: tenantAContractorCookie,
      csrfToken: tenantAContractorCsrf,
      body: {
        expectedVersion: 1,
        action: 'record_external_agreement',
        provenance: 'externally_agreed_signed_copy',
        externalAcceptedByName: 'Sri Rajesh',
        externalAcceptedAt: '2026-12-03',
        provenanceNote: 'Signed paper copy filed in site binder',
      },
    });
    expect(finRes.status).toBe(200);
    const finJson = await finRes.json<{
      data: { contentSha256: string; currentVersionId: string; versionNumber: number };
    }>();
    expect(finJson.data.contentSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(finJson.data.versionNumber).toBe(1);

    // Finalized contract rejects draft edits and raw SQL mutation of contract_versions
    expect(
      (
        await api(`/api/v1/contracts/${contractA1Id}`, {
          method: 'PATCH',
          cookie: tenantAContractorCookie,
          csrfToken: tenantAContractorCsrf,
          body: { expectedVersion: 2, title: 'Altered Title' },
        })
      ).status,
    ).toBe(409);

    await expect(
      db
        .prepare(`UPDATE contract_versions SET agreed_amount_paise = 1 WHERE id = ?1`)
        .bind(finJson.data.currentVersionId)
        .run(),
    ).rejects.toThrow();

    await expect(
      db
        .prepare(`DELETE FROM contract_versions WHERE id = ?1`)
        .bind(finJson.data.currentVersionId)
        .run(),
    ).rejects.toThrow();
  });

  it('enforces Idempotency-Key, supervisor overhead block, expense/payment reversals, and safe project delete guard', async () => {
    const idemKey = '11111111-1111-4111-8111-111111111111';
    const expPayload = {
      expenseScope: 'project',
      projectId: projectA1Id,
      category: 'cement',
      description: '100 bags OPC 53 grade',
      vendorName: 'Sri Lakshmi Traders',
      paymentMethod: 'upi',
      amountPaise: 3_800_000,
      taxPaise: 0,
      expenseDate: '2026-12-03',
      paymentState: 'paid',
      confirmedByUser: true,
    };

    const e1 = await api('/api/v1/expenses', {
      method: 'POST',
      cookie: tenantAContractorCookie,
      csrfToken: tenantAContractorCsrf,
      headers: { 'Idempotency-Key': idemKey },
      body: expPayload,
    });
    expect(e1.status).toBe(201);
    const e1Json = await e1.json<{ data: { expense: { id: string } } }>();
    expenseA1Id = e1Json.data.expense.id;

    // Replay same idempotency key + payload => identical cached ID
    const eReplay = await api('/api/v1/expenses', {
      method: 'POST',
      cookie: tenantAContractorCookie,
      csrfToken: tenantAContractorCsrf,
      headers: { 'Idempotency-Key': idemKey },
      body: expPayload,
    });
    expect(eReplay.status).toBe(201);
    expect((await eReplay.json<{ data: { expense: { id: string } } }>()).data.expense.id).toBe(
      expenseA1Id,
    );

    // Same idempotency key with DIFFERENT amount => 422 IDEMPOTENCY_KEY_REUSE_MISMATCH
    const eMismatch = await api('/api/v1/expenses', {
      method: 'POST',
      cookie: tenantAContractorCookie,
      csrfToken: tenantAContractorCsrf,
      headers: { 'Idempotency-Key': idemKey },
      body: { ...expPayload, amountPaise: 4_000_000 },
    });
    expect(eMismatch.status).toBe(422);

    // Supervisor can post project expense on assigned A1, CANNOT post business overhead or unassigned A2
    expect(
      (
        await api('/api/v1/expenses', {
          method: 'POST',
          cookie: tenantASupervisorCookie,
          csrfToken: tenantASupervisorCsrf,
          body: {
            ...expPayload,
            category: 'sand',
            description: 'M-Sand 1 load',
            amountPaise: 1_500_000,
          },
        })
      ).status,
    ).toBe(201);

    expect(
      (
        await api('/api/v1/expenses', {
          method: 'POST',
          cookie: tenantASupervisorCookie,
          csrfToken: tenantASupervisorCsrf,
          body: {
            expenseScope: 'overhead',
            category: 'other',
            description: 'Office rent',
            paymentMethod: 'upi',
            amountPaise: 2_500_000,
            taxPaise: 0,
            expenseDate: '2026-12-03',
            paymentState: 'paid',
            confirmedByUser: true,
          },
        })
      ).status,
    ).toBe(403);

    expect(
      (
        await api('/api/v1/expenses', {
          method: 'POST',
          cookie: tenantASupervisorCookie,
          csrfToken: tenantASupervisorCsrf,
          body: { ...expPayload, projectId: projectA2Id },
        })
      ).status,
    ).toBe(403);

    // Safe project delete guard blocks deleting Project A1
    expect(
      (
        await api(`/api/v1/projects/${projectA1Id}`, {
          method: 'DELETE',
          cookie: tenantAContractorCookie,
          csrfToken: tenantAContractorCsrf,
        })
      ).status,
    ).toBe(409);

    // Reverse first expense safely
    expect(
      (
        await api(`/api/v1/expenses/${expenseA1Id}/reverse`, {
          method: 'POST',
          cookie: tenantAContractorCookie,
          csrfToken: tenantAContractorCsrf,
          body: { reason: 'Entered twice by mistake on paper voucher' },
        })
      ).status,
    ).toBe(200);

    // Record PayTrack pending + confirmed payments & confirm transition
    const pPending = await api(`/api/v1/projects/${projectA1Id}/payments`, {
      method: 'POST',
      cookie: tenantAContractorCookie,
      csrfToken: tenantAContractorCsrf,
      body: {
        paymentKind: 'advance',
        method: 'cheque',
        status: 'pending',
        amountPaise: 100_000_000,
        receivedAt: '2026-12-03',
      },
    });
    expect(pPending.status).toBe(201);
    paymentA1PendingId = (await pPending.json<{ data: { payment: { id: string } } }>()).data.payment
      .id;

    // Confirm cheque clears
    expect(
      (
        await api(`/api/v1/payments/${paymentA1PendingId}/transition`, {
          method: 'POST',
          cookie: tenantAContractorCookie,
          csrfToken: tenantAContractorCsrf,
          body: { action: 'confirm' },
        })
      ).status,
    ).toBe(200);

    // Pending reversal vs Supervisor blocked on payments
    expect((await api('/api/v1/payments', { cookie: tenantASupervisorCookie })).status).toBe(403);
  });

  it('tracks LabourTrack duplicate guard, historical rate snapshot preservation on attendance correction, and zero expense double counting', async () => {
    const wRes = await api('/api/v1/workers', {
      method: 'POST',
      cookie: tenantAContractorCookie,
      csrfToken: tenantAContractorCsrf,
      body: {
        displayName: 'Manjunath Mestri',
        phone: '+91 99001 11223',
        tradeType: 'mason',
        assignedProjectId: projectA1Id,
        dailyRatePaise: 90_000, // ₹900/day
      },
    });
    expect(wRes.status).toBe(201);
    workerA1Id = (await wRes.json<{ data: { worker: { id: string } } }>()).data.worker.id;

    const aRes = await api(`/api/v1/projects/${projectA1Id}/attendance`, {
      method: 'POST',
      cookie: tenantASupervisorCookie,
      csrfToken: tenantASupervisorCsrf,
      body: {
        workerId: workerA1Id,
        workDate: '2026-12-03',
        attendanceStatus: 'present',
      },
    });
    expect(aRes.status).toBe(201);
    attendanceA1Id = (await aRes.json<{ data: { attendance: { id: string } } }>()).data.attendance
      .id;

    // Duplicate same-worker same-day same-project => 409 ATTENDANCE_DUPLICATE
    expect(
      (
        await api(`/api/v1/projects/${projectA1Id}/attendance`, {
          method: 'POST',
          cookie: tenantASupervisorCookie,
          csrfToken: tenantASupervisorCsrf,
          body: {
            workerId: workerA1Id,
            workDate: '2026-12-03',
            attendanceStatus: 'half_day',
          },
        })
      ).status,
    ).toBe(409);

    // Raise worker daily rate to ₹1,100 -> historical attendance snapshot MUST stay ₹900!
    expect(
      (
        await api(`/api/v1/workers/${workerA1Id}`, {
          method: 'PATCH',
          cookie: tenantAContractorCookie,
          csrfToken: tenantAContractorCsrf,
          body: { expectedVersion: 1, dailyRatePaise: 110_000 },
        })
      ).status,
    ).toBe(200);

    const corrRes = await api(`/api/v1/attendance/${attendanceA1Id}/correct`, {
      method: 'POST',
      cookie: tenantAContractorCookie,
      csrfToken: tenantAContractorCsrf,
      body: {
        attendanceStatus: 'half_day',
        reason: 'Left at lunch due to rain stoppage',
      },
    });
    expect(corrRes.status).toBe(200);
    const corrJson = await corrRes.json<{ data: { newWagePaise: number; deltaPaise: number } }>();
    // Must be half of original ₹900 (45000), NOT ₹1,100 (55000)!
    expect(corrJson.data.newWagePaise).toBe(45_000);
    expect(corrJson.data.deltaPaise).toBe(-45_000);

    // Record wage payout ₹200 (20000 paise)
    expect(
      (
        await api('/api/v1/wages/entries', {
          method: 'POST',
          cookie: tenantAContractorCookie,
          csrfToken: tenantAContractorCsrf,
          body: {
            workerId: workerA1Id,
            projectId: projectA1Id,
            entryType: 'payout',
            amountPaise: 20_000,
            paymentMethod: 'cash',
            entryDate: '2026-12-03',
          },
        })
      ).status,
    ).toBe(201);

    // Check contractor dashboard reconciliation (zero double-counting!)
    const dashRes = await api('/api/v1/contractor/dashboard', { cookie: tenantAContractorCookie });
    expect(dashRes.status).toBe(200);
    const dashJson = await dashRes.json<{
      data: {
        summary: {
          agreedContractValuePaise: number;
          paymentsReceivedPaise: number;
          expensesPaidPaise: number;
          wagesEarnedPaise: number;
          wagesPaidPaise: number;
          outstandingWagesPaise: number;
          cashOutflowPaise: number;
        };
      };
    }>();
    expect(dashJson.data.summary.agreedContractValuePaise).toBe(240_720_000);
    expect(dashJson.data.summary.paymentsReceivedPaise).toBe(100_000_000);
    expect(dashJson.data.summary.expensesPaidPaise).toBe(1_500_000); // only the M-Sand expense
    expect(dashJson.data.summary.wagesEarnedPaise).toBe(45_000);
    expect(dashJson.data.summary.wagesPaidPaise).toBe(20_000);
    expect(dashJson.data.summary.outstandingWagesPaise).toBe(25_000);
    expect(dashJson.data.summary.cashOutflowPaise).toBe(1_520_000); // 1,500,000 + 20,000
  });

  it('enforces cross-tenant isolation, Customer/PlatformAdmin privacy, tenant suspension, and atomic batch rollback', async () => {
    // Tenant B contractor blocked from Tenant A records
    expect(
      (await api(`/api/v1/customers/${customerAId}`, { cookie: tenantBContractorCookie })).status,
    ).toBe(404);
    expect(
      (await api(`/api/v1/projects/${projectA1Id}/milestones`, { cookie: tenantBContractorCookie }))
        .status,
    ).toBe(404);
    expect(
      (await api(`/api/v1/quotations/${quoteA1Id}`, { cookie: tenantBContractorCookie })).status,
    ).toBe(404);
    expect(
      (await api(`/api/v1/contracts/${contractA1Id}`, { cookie: tenantBContractorCookie })).status,
    ).toBe(404);

    // Customer blocked from private contractor endpoints
    expect((await api('/api/v1/customers', { cookie: tenantACustomerCookie })).status).toBe(403);
    expect((await api('/api/v1/expenses', { cookie: tenantACustomerCookie })).status).toBe(403);
    expect((await api('/api/v1/wages/summary', { cookie: tenantACustomerCookie })).status).toBe(
      403,
    );
    expect(
      (await api(`/api/v1/projects/${projectA1Id}/summary`, { cookie: tenantACustomerCookie }))
        .status,
    ).toBe(403);
    expect(
      (await api('/api/v1/contractor/dashboard', { cookie: tenantACustomerCookie })).status,
    ).toBe(403);

    // Platform Admin has zero routine access to tenant financial endpoints
    expect((await api('/api/v1/customers', { cookie: founderCookie })).status).toBe(403);
    expect((await api('/api/v1/contractor/dashboard', { cookie: founderCookie })).status).toBe(403);
    expect((await api('/api/v1/expenses', { cookie: founderCookie })).status).toBe(403);
    expect((await api('/api/v1/wages/summary', { cookie: founderCookie })).status).toBe(403);

    // Atomic batch rollback verification
    await expect(
      executeAtomicBatch(db, [
        db
          .prepare(
            `INSERT INTO expense_categories (id, tenant_id, slug, label_en, created_by, created_at)
             VALUES ('cat_atomic_test', ?1, 'atomic-test', 'Atomic Test', ?2, '2026-12-03T00:00:00Z')`,
          )
          .bind(tenantAId, tenantAContractorUserId),
        db
          .prepare(
            `INSERT INTO expense_categories (id, tenant_id, slug, label_en, created_by, created_at)
             VALUES ('cat_atomic_fail', 'nonexistent_tenant', 'fail', 'Fail', ?1, '2026-12-03T00:00:00Z')`,
          )
          .bind(tenantAContractorUserId),
      ]),
    ).rejects.toThrow();

    const rolledBack = await db
      .prepare(`SELECT id FROM expense_categories WHERE id = 'cat_atomic_test'`)
      .first();
    expect(rolledBack).toBeNull();

    // Suspend Tenant A via Platform Admin (requires RecentAuth passkey step-up or recovery login - test DB suspension directly or via status check)
    await db.prepare(`UPDATE tenants SET status = 'suspended' WHERE id = ?1`).bind(tenantAId).run();
    expect((await api('/api/v1/customers', { cookie: tenantAContractorCookie })).status).toBe(403);
    expect(
      (await api('/api/v1/expenses', { method: 'GET', cookie: tenantAContractorCookie })).status,
    ).toBe(403);
    await db.prepare(`UPDATE tenants SET status = 'active' WHERE id = ?1`).bind(tenantAId).run();
    expect((await api('/api/v1/customers', { cookie: tenantAContractorCookie })).status).toBe(200);
  });

  it('exercises financial edge cases: draft edits, atomic replacement expense reversal, payment reversal/overpayment, wage advances, overflow & concurrent idempotency', async () => {
    // Customer read/update & Project update + termination protection on Project A1
    expect((await api('/api/v1/customers', { cookie: tenantAContractorCookie })).status).toBe(200);
    const cDet = await api(`/api/v1/customers/${customerAId}`, { cookie: tenantAContractorCookie });
    expect(cDet.status).toBe(200);
    expect(
      (
        await api(`/api/v1/customers/${customerAId}`, {
          method: 'PATCH',
          cookie: tenantAContractorCookie,
          csrfToken: tenantAContractorCsrf,
          body: { expectedVersion: 1, requirementsNotes: 'Updated compound wall details' },
        })
      ).status,
    ).toBe(200);

    const projDet = await (
      await api(`/api/v1/projects/${projectA1Id}`, { cookie: tenantAContractorCookie })
    ).json<{ data: { project: { version: number } } }>();
    const projVersion = projDet.data.project.version;

    // Stale version rejected cleanly
    expect(
      (
        await api(`/api/v1/projects/${projectA1Id}`, {
          method: 'PATCH',
          cookie: tenantAContractorCookie,
          csrfToken: tenantAContractorCsrf,
          body: { expectedVersion: projVersion - 1, status: 'active' },
        })
      ).status,
    ).toBe(409);

    // Current version termination blocked cleanly (has contracts/expenses/payments)
    expect(
      (
        await api(`/api/v1/projects/${projectA1Id}`, {
          method: 'PATCH',
          cookie: tenantAContractorCookie,
          csrfToken: tenantAContractorCsrf,
          body: { expectedVersion: projVersion, status: 'terminated' },
        })
      ).status,
    ).toBe(409);

    expect(
      (
        await api(`/api/v1/projects/${projectA1Id}`, {
          method: 'PATCH',
          cookie: tenantAContractorCookie,
          csrfToken: tenantAContractorCsrf,
          body: { expectedVersion: projVersion, status: 'active' },
        })
      ).status,
    ).toBe(200);

    // Edit rev2 draft quotation before issue -> test exclusive_itemized discount math
    expect(
      (
        await api(`/api/v1/quotations/${quoteA1Rev2Id}`, {
          method: 'PATCH',
          cookie: tenantAContractorCookie,
          csrfToken: tenantAContractorCsrf,
          body: {
            expectedVersion: 1,
            discountPaise: 1_000_000,
            taxMode: 'exclusive_itemized',
            items: [
              {
                description: 'Foundation Steel & Concrete',
                unit: 'sqft',
                quantityMilli: 100_000,
                unitRatePaise: 200_000,
                estimatedCostRatePaise: 150_000,
                taxBps: 1800,
              },
            ],
          },
        })
      ).status,
    ).toBe(200);
    // Stale version conflict check on rev2 draft
    expect(
      (
        await api(`/api/v1/quotations/${quoteA1Rev2Id}`, {
          method: 'PATCH',
          cookie: tenantAContractorCookie,
          csrfToken: tenantAContractorCsrf,
          body: { expectedVersion: 1, discountPaise: 0 },
        })
      ).status,
    ).toBe(409);

    // Contract list, draft update, and versions endpoint
    expect((await api('/api/v1/contracts', { cookie: tenantAContractorCookie })).status).toBe(200);
    expect(
      (
        await api(`/api/v1/projects/${projectA1Id}/contracts/${contractA1Id}/versions`, {
          cookie: tenantAContractorCookie,
        })
      ).status,
    ).toBe(200);
    const cDraftRes = await api(`/api/v1/projects/${projectA1Id}/contracts`, {
      method: 'POST',
      cookie: tenantAContractorCookie,
      csrfToken: tenantAContractorCsrf,
      body: {
        title: 'Boundary Wall Addendum Draft',
        scopeSummary: 'Compound wall masonry work',
        materialResponsibility: 'Contractor supplies blocks.',
        labourResponsibility: 'Contractor provides masons.',
        agreedAmountPaise: 5_000_000,
        termsText: 'Due on completion.',
      },
    });
    expect(cDraftRes.status).toBe(201);
    const cDraftId = (await cDraftRes.json<{ data: { contract: { id: string } } }>()).data.contract
      .id;
    expect(
      (
        await api(`/api/v1/contracts/${cDraftId}`, {
          method: 'PATCH',
          cookie: tenantAContractorCookie,
          csrfToken: tenantAContractorCsrf,
          body: { expectedVersion: 1, agreedAmountPaise: 5_500_000 },
        })
      ).status,
    ).toBe(200);

    // Custom expense category + filtered GET /expenses + atomic replacement reversal
    const catRes = await api('/api/v1/expense-categories', {
      method: 'POST',
      cookie: tenantAContractorCookie,
      csrfToken: tenantAContractorCsrf,
      body: { labelEn: 'Waterproofing Chemicals', labelKn: 'ಜಲನಿರೋಧಕ ರಾಸಾಯನಿಕ' },
    });
    expect(catRes.status).toBe(201);
    const customCatId = (await catRes.json<{ data: { category: { id: string } } }>()).data.category
      .id;
    expect(
      (await api('/api/v1/expense-categories', { cookie: tenantAContractorCookie })).status,
    ).toBe(200);

    const custExpRes = await api('/api/v1/expenses', {
      method: 'POST',
      cookie: tenantAContractorCookie,
      csrfToken: tenantAContractorCsrf,
      body: {
        expenseScope: 'project',
        projectId: projectA1Id,
        category: 'custom',
        customCategoryId: customCatId,
        description: 'Dr Fixit waterproofing drum',
        amountPaise: 900_000,
        taxPaise: 0,
        expenseDate: '2026-12-03',
        paymentMethod: 'upi',
        paymentState: 'paid',
        confirmedByUser: true,
      },
    });
    expect(custExpRes.status).toBe(201);
    const custExpId = (await custExpRes.json<{ data: { expense: { id: string } } }>()).data.expense
      .id;

    // Reverse with atomic replacement expense
    const repRevRes = await api(`/api/v1/expenses/${custExpId}/reverse`, {
      method: 'POST',
      cookie: tenantAContractorCookie,
      csrfToken: tenantAContractorCsrf,
      body: {
        reason: 'Correct amount from 9,000 to 8,500',
        replacementExpense: {
          expenseScope: 'project',
          projectId: projectA1Id,
          category: 'custom',
          customCategoryId: customCatId,
          description: 'Dr Fixit waterproofing drum corrected',
          amountPaise: 850_000,
          taxPaise: 0,
          expenseDate: '2026-12-03',
          paymentMethod: 'upi',
          paymentState: 'paid',
          confirmedByUser: true,
        },
      },
    });
    expect(repRevRes.status).toBe(200);
    expect(
      (
        await api(`/api/v1/expenses?projectId=${projectA1Id}&scope=project&month=2026-12&q=fixit`, {
          cookie: tenantAContractorCookie,
        })
      ).status,
    ).toBe(200);

    // Concurrent idempotent expense submissions: same Idempotency-Key in Promise.all
    const concurrentKey = '22222222-2222-4222-8222-222222222222';
    const concBody = {
      expenseScope: 'project',
      projectId: projectA1Id,
      category: 'bricks_blocks',
      description: 'Concurrent brick load check',
      amountPaise: 1_200_000,
      taxPaise: 0,
      expenseDate: '2026-12-03',
      paymentMethod: 'cash',
      paymentState: 'paid',
      confirmedByUser: true,
    };
    const [c1, c2] = await Promise.all([
      api('/api/v1/expenses', {
        method: 'POST',
        cookie: tenantAContractorCookie,
        csrfToken: tenantAContractorCsrf,
        headers: { 'Idempotency-Key': concurrentKey },
        body: concBody,
      }),
      api('/api/v1/expenses', {
        method: 'POST',
        cookie: tenantAContractorCookie,
        csrfToken: tenantAContractorCsrf,
        headers: { 'Idempotency-Key': concurrentKey },
        body: concBody,
      }),
    ]);
    expect([c1.status, c2.status]).toContain(201);
    const concCount = await db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM expenses WHERE tenant_id = ?1 AND description = 'Concurrent brick load check'`,
      )
      .bind(tenantAId)
      .first<{ cnt: number }>();
    expect(concCount?.cnt).toBe(1);

    // Integer overflow & invalid negative inputs rejected cleanly
    expect(
      (
        await api('/api/v1/expenses', {
          method: 'POST',
          cookie: tenantAContractorCookie,
          csrfToken: tenantAContractorCsrf,
          body: { ...concBody, amountPaise: 1_000_000_000_001 },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await api('/api/v1/expenses', {
          method: 'POST',
          cookie: tenantAContractorCookie,
          csrfToken: tenantAContractorCsrf,
          body: { ...concBody, amountPaise: -500 },
        })
      ).status,
    ).toBe(400);

    // Overpayment, reversal validation, & double-reversal rejection
    const overPay = await api(`/api/v1/projects/${projectA1Id}/payments`, {
      method: 'POST',
      cookie: tenantAContractorCookie,
      csrfToken: tenantAContractorCsrf,
      body: {
        paymentKind: 'final',
        method: 'bank_transfer',
        status: 'confirmed',
        amountPaise: 200_000_000,
        receivedAt: '2026-12-03',
      },
    });
    expect(overPay.status).toBe(201);
    const overPayId = (await overPay.json<{ data: { payment: { id: string } } }>()).data.payment.id;
    const payList = await (
      await api(`/api/v1/payments?projectId=${projectA1Id}`, { cookie: tenantAContractorCookie })
    ).json<{
      data: {
        summary: { customerOverpaymentCreditPaise: number; unallocatedPaymentsPaise: number };
      };
    }>();
    expect(payList.data.summary.customerOverpaymentCreditPaise).toBeGreaterThan(0);
    expect(payList.data.summary.unallocatedPaymentsPaise).toBeGreaterThan(0);

    expect(
      (
        await api(`/api/v1/payments/${overPayId}/transition`, {
          method: 'POST',
          cookie: tenantAContractorCookie,
          csrfToken: tenantAContractorCsrf,
          body: { action: 'reverse' }, // missing reason -> 400
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await api(`/api/v1/payments/${overPayId}/transition`, {
          method: 'POST',
          cookie: tenantAContractorCookie,
          csrfToken: tenantAContractorCsrf,
          body: { action: 'reverse', reason: 'Bank cheque bounced' },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await api(`/api/v1/payments/${overPayId}/transition`, {
          method: 'POST',
          cookie: tenantAContractorCookie,
          csrfToken: tenantAContractorCsrf,
          body: { action: 'reverse', reason: 'Retry' },
        })
      ).status,
    ).toBe(409);

    // Wage advance & negative/zero invalid checks + GET workers/attendance/wages/summary
    expect(
      (
        await api('/api/v1/wages/entries', {
          method: 'POST',
          cookie: tenantAContractorCookie,
          csrfToken: tenantAContractorCsrf,
          body: {
            workerId: workerA1Id,
            projectId: projectA1Id,
            entryType: 'advance',
            amountPaise: 15_000,
            paymentMethod: 'cash',
            entryDate: '2026-12-03',
          },
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await api('/api/v1/wages/entries', {
          method: 'POST',
          cookie: tenantAContractorCookie,
          csrfToken: tenantAContractorCsrf,
          body: {
            workerId: workerA1Id,
            entryType: 'advance',
            amountPaise: -500,
            entryDate: '2026-12-03',
          },
        })
      ).status,
    ).toBe(422);
    expect(
      (
        await api('/api/v1/wages/entries', {
          method: 'POST',
          cookie: tenantAContractorCookie,
          csrfToken: tenantAContractorCsrf,
          body: {
            workerId: workerA1Id,
            entryType: 'adjustment',
            amountPaise: 0,
            entryDate: '2026-12-03',
          },
        })
      ).status,
    ).toBe(422);
    expect((await api('/api/v1/workers', { cookie: tenantAContractorCookie })).status).toBe(200);
    expect((await api('/api/v1/attendance', { cookie: tenantAContractorCookie })).status).toBe(200);
    expect((await api('/api/v1/wages/summary', { cookie: tenantAContractorCookie })).status).toBe(
      200,
    );
  });

  it('reconciles the deterministic worked example (₹5L contract, ₹1L received, ₹25k expense, 5x₹800 wages, ₹2k paid) across D1, APIs & dashboard', async () => {
    const ownerC = await registerUser({
      email: 'worked.owner@nirmaan.example',
      displayName: 'Shivakumar Worked Owner',
      businessName: 'Worked Reconciliation Builders',
      accessCode: testerCode,
    });

    const pRes = await api('/api/v1/projects', {
      method: 'POST',
      cookie: ownerC.cookie,
      csrfToken: ownerC.csrf,
      body: {
        code: 'WRK-500',
        name: 'Worked Example Residence',
        siteAddress: '10th Cross, Malleswaram',
        city: 'Bengaluru',
      },
    });
    expect(pRes.status).toBe(201);
    const pId = (await pRes.json<{ data: { id: string } }>()).data.id;

    // Agreed contract value: ₹5,00,000 (50,000,000 paise)
    const ctrRes = await api(`/api/v1/projects/${pId}/contracts`, {
      method: 'POST',
      cookie: ownerC.cookie,
      csrfToken: ownerC.csrf,
      body: {
        title: 'Fixed Residential Package',
        scopeSummary: 'Worked reconciliation civil works',
        materialResponsibility: 'Contractor supplies core materials.',
        labourResponsibility: 'Contractor provides site crew.',
        agreedAmountPaise: 50_000_000,
        termsText: 'Agreed milestone schedule.',
      },
    });
    expect(ctrRes.status).toBe(201);
    const ctrId = (await ctrRes.json<{ data: { contract: { id: string } } }>()).data.contract.id;
    expect(
      (
        await api(`/api/v1/contracts/${ctrId}/finalize`, {
          method: 'POST',
          cookie: ownerC.cookie,
          csrfToken: ownerC.csrf,
          body: {
            expectedVersion: 1,
            action: 'record_external_agreement',
            provenance: 'externally_agreed_signed_copy',
            externalAcceptedByName: 'Client Worked',
            externalAcceptedAt: '2026-11-25',
          },
        })
      ).status,
    ).toBe(200);

    // Confirmed customer payment: ₹1,00,000 (10,000,000 paise)
    expect(
      (
        await api(`/api/v1/projects/${pId}/payments`, {
          method: 'POST',
          cookie: ownerC.cookie,
          csrfToken: ownerC.csrf,
          body: {
            paymentKind: 'advance',
            method: 'bank_transfer',
            status: 'confirmed',
            amountPaise: 10_000_000,
            receivedAt: '2026-11-26',
          },
        })
      ).status,
    ).toBe(201);

    // Paid non-wage expenses: ₹25,000 (2,500,000 paise)
    expect(
      (
        await api(`/api/v1/projects/${pId}/expenses`, {
          method: 'POST',
          cookie: ownerC.cookie,
          csrfToken: ownerC.csrf,
          body: {
            expenseScope: 'project',
            projectId: pId,
            category: 'cement',
            description: 'Non-wage material purchase',
            paymentMethod: 'upi',
            amountPaise: 2_500_000,
            taxPaise: 0,
            expenseDate: '2026-11-26',
            paymentState: 'paid',
            confirmedByUser: true,
          },
        })
      ).status,
    ).toBe(201);

    // Worker ₹800/day -> 5 full days (5 x 80,000 = 400,000 paise = ₹4,000) -> ₹2,000 payout
    const wRes = await api('/api/v1/workers', {
      method: 'POST',
      cookie: ownerC.cookie,
      csrfToken: ownerC.csrf,
      body: {
        displayName: 'Shankar Worked Mason',
        tradeType: 'mason',
        assignedProjectId: pId,
        dailyRatePaise: 80_000,
      },
    });
    expect(wRes.status).toBe(201);
    const wId = (await wRes.json<{ data: { worker: { id: string } } }>()).data.worker.id;

    for (const day of ['2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30']) {
      expect(
        (
          await api(`/api/v1/projects/${pId}/attendance`, {
            method: 'POST',
            cookie: ownerC.cookie,
            csrfToken: ownerC.csrf,
            body: { workerId: wId, workDate: day, attendanceStatus: 'present' },
          })
        ).status,
      ).toBe(201);
    }

    expect(
      (
        await api('/api/v1/wages/entries', {
          method: 'POST',
          cookie: ownerC.cookie,
          csrfToken: ownerC.csrf,
          body: {
            workerId: wId,
            projectId: pId,
            entryType: 'payout',
            amountPaise: 200_000,
            paymentMethod: 'cash',
            entryDate: '2026-11-30',
          },
        })
      ).status,
    ).toBe(201);

    // Verify stored D1 rows directly
    const storedExpenses = await db
      .prepare(`SELECT COALESCE(SUM(total_paise), 0) AS total FROM expenses WHERE tenant_id = ?1`)
      .bind(ownerC.tenantId)
      .first<{ total: number }>();
    expect(storedExpenses?.total).toBe(2_500_000); // Zero wage payout double-counted into expenses!

    // Verify Project Summary endpoint
    const projSummaryRes = await api(`/api/v1/projects/${pId}/summary`, { cookie: ownerC.cookie });
    expect(projSummaryRes.status).toBe(200);
    const projSummaryText = await projSummaryRes.text();
    expect(projSummaryText.toLowerCase()).not.toContain('"profit');
    const projSummary = JSON.parse(projSummaryText) as {
      data: {
        summary: {
          agreedContractValuePaise: number;
          paymentsReceivedPaise: number;
          outstandingCustomerBalancePaise: number;
          expensesPaidPaise: number;
          wagesEarnedPaise: number;
          wagesPaidPaise: number;
          outstandingWagesPaise: number;
          cashOutflowPaise: number;
          netOperatingCashMovementPaise: number;
        };
      };
    };
    expect(projSummary.data.summary.agreedContractValuePaise).toBe(50_000_000);
    expect(projSummary.data.summary.paymentsReceivedPaise).toBe(10_000_000);
    expect(projSummary.data.summary.outstandingCustomerBalancePaise).toBe(40_000_000);
    expect(projSummary.data.summary.expensesPaidPaise).toBe(2_500_000);
    expect(projSummary.data.summary.wagesEarnedPaise).toBe(400_000);
    expect(projSummary.data.summary.wagesPaidPaise).toBe(200_000);
    expect(projSummary.data.summary.outstandingWagesPaise).toBe(200_000);
    expect(projSummary.data.summary.cashOutflowPaise).toBe(2_700_000);
    expect(projSummary.data.summary.netOperatingCashMovementPaise).toBe(7_300_000);

    // Verify Contractor Dashboard endpoint & Wages Summary endpoint match identically
    const dashRes = await api('/api/v1/contractor/dashboard', { cookie: ownerC.cookie });
    expect(dashRes.status).toBe(200);
    const dashJson = await dashRes.json<{
      data: {
        summary: typeof projSummary.data.summary;
      };
    }>();
    expect(dashJson.data.summary.outstandingCustomerBalancePaise).toBe(40_000_000);
    expect(dashJson.data.summary.wagesEarnedPaise).toBe(400_000);
    expect(dashJson.data.summary.outstandingWagesPaise).toBe(200_000);
    expect(dashJson.data.summary.cashOutflowPaise).toBe(2_700_000);
    expect(dashJson.data.summary.netOperatingCashMovementPaise).toBe(7_300_000);

    const wageSumRes = await api('/api/v1/wages/summary', { cookie: ownerC.cookie });
    const wageSum = await wageSumRes.json<{
      data: {
        totals: { wagesEarnedPaise: number; payoutsPaise: number; outstandingWagesPaise: number };
      };
    }>();
    expect(wageSum.data.totals.wagesEarnedPaise).toBe(400_000);
    expect(wageSum.data.totals.payoutsPaise).toBe(200_000);
    expect(wageSum.data.totals.outstandingWagesPaise).toBe(200_000);
  });
});
