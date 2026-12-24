// @vitest-environment node
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPlatformProxy, unstable_splitSqlQuery, type PlatformProxy } from 'wrangler';
import { createApp } from '../../apps/api/src/app.js';

async function applySqlFile(db: D1Database, filePath: string): Promise<void> {
  const raw = fs.readFileSync(filePath, 'utf8');
  for (const stmt of unstable_splitSqlQuery(raw)) {
    const trimmed = stmt.trim();
    if (!trimmed || trimmed.toUpperCase().startsWith('PRAGMA')) continue;
    await db.prepare(trimmed).run();
  }
}

function toBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}
function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  return Uint8Array.from(atob(padded), (ch) => ch.charCodeAt(0));
}
function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}
function uint32BE(n: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n, false);
  return b;
}
function uint16BE(n: number): Uint8Array {
  const b = new Uint8Array(2);
  new DataView(b.buffer).setUint16(0, n, false);
  return b;
}

function createVirtualPasskey() {
  const textEncoder = new TextEncoder();
  const keyPair = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = keyPair.publicKey.export({ format: 'jwk' }) as { x: string; y: string };
  const credentialId = crypto.randomBytes(32);
  const cosePublicKey = new Uint8Array([
    0xa5,
    0x01,
    0x02,
    0x03,
    0x26,
    0x20,
    0x01,
    0x21,
    0x58,
    0x20,
    ...fromBase64Url(jwk.x),
    0x22,
    0x58,
    0x20,
    ...fromBase64Url(jwk.y),
  ]);
  let signCount = 1;
  return {
    buildRegistrationResponse(challenge: string, origin: string) {
      const rpIdHash = new Uint8Array(
        crypto.createHash('sha256').update(new URL(origin).hostname).digest(),
      );
      const authData = concatBytes([
        rpIdHash,
        new Uint8Array([0x45]),
        uint32BE(signCount++),
        new Uint8Array(16),
        uint16BE(credentialId.length),
        credentialId,
        cosePublicKey,
      ]);
      const clientDataJSON = textEncoder.encode(
        JSON.stringify({ type: 'webauthn.create', challenge, origin, crossOrigin: false }),
      );
      return {
        id: toBase64Url(credentialId),
        rawId: toBase64Url(credentialId),
        type: 'public-key' as const,
        response: {
          clientDataJSON: toBase64Url(clientDataJSON),
          attestationObject: toBase64Url(
            concatBytes([
              new Uint8Array([0xa3, 0x63]),
              textEncoder.encode('fmt'),
              new Uint8Array([0x64]),
              textEncoder.encode('none'),
              new Uint8Array([0x67]),
              textEncoder.encode('attStmt'),
              new Uint8Array([0xa0, 0x68]),
              textEncoder.encode('authData'),
              new Uint8Array([0x58, authData.length]),
              authData,
            ]),
          ),
          transports: ['internal'],
        },
        clientExtensionResults: {},
      };
    },
  };
}

function extractSessionCookie(res: Response): string {
  const setCookie = res.headers.get('set-cookie') ?? '';
  const first = setCookie.split(';')[0] ?? '';
  return first.includes('=') ? first : '';
}

describe('Phase 9 Final Closure, Data Freedom & Commercial Integrity — Real Miniflare D1', () => {
  const app = createApp();
  const origin = 'http://localhost:5173';
  let proxy: PlatformProxy<{ DB: D1Database }>;
  let persistDir = '';

  let contractorCookie = '';
  let contractorCsrf = '';
  let supervisorCookie = '';
  let supervisorCsrf = '';
  let accountantCookie = '';
  let accountantCsrf = '';
  let customerUserId = '';
  let customerId = '';
  let projectId = '';
  let workerId = '';
  let supplierId = '';

  async function api(
    method: string,
    reqPath: string,
    opts?: { cookie?: string; csrf?: string; body?: unknown },
  ) {
    const headers: Record<string, string> = { Origin: origin };
    if (opts?.cookie) headers['Cookie'] = opts.cookie;
    if (opts?.csrf) headers['X-CSRF-Token'] = opts.csrf;
    if (opts?.body !== undefined) headers['Content-Type'] = 'application/json';
    return app.request(
      reqPath,
      {
        method,
        headers,
        ...(opts?.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
      },
      {
        DB: proxy.env.DB,
        APP_ENV: 'test',
        APP_VERSION: '0.9.0-phase9',
        STORAGE_MODE: 'deferred',
        RP_ID: 'localhost',
        RP_NAME: 'Gahariel',
        ALLOWED_ORIGIN: origin,
        EXPECTED_ORIGIN: origin,
        REGISTRATION_MODE: 'open',
        TEST_BYPASS_ATTESTATION: 'true',
      },
    );
  }

  async function registerInvitedUser(params: {
    email: string;
    displayName: string;
    roleCode: string;
    projectIds?: string[];
  }) {
    const inv = await api('POST', '/api/v1/tenants/invitations', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: {
        targetEmail: params.email,
        roleCode: params.roleCode,
        ...(params.projectIds?.[0] ? { projectId: params.projectIds[0] } : {}),
      },
    });
    expect(inv.status).toBe(201);
    const invJson = await inv.json<{ data: { inviteToken: string } }>();
    const key = createVirtualPasskey();
    const opt = await (
      await api('POST', '/api/v1/auth/register/options', {
        body: {
          email: params.email,
          displayName: params.displayName,
        },
      })
    ).json<{ data: { challengeId: string; options: { challenge: string } } }>();
    const ver = await api('POST', '/api/v1/auth/register/verify', {
      body: {
        challengeId: opt.data.challengeId,
        credential: key.buildRegistrationResponse(opt.data.options.challenge, origin),
      },
    });
    expect(ver.status).toBe(201);
    let cookie = extractSessionCookie(ver);
    let me = await (
      await api('GET', '/api/v1/auth/me', { cookie })
    ).json<{ data: { user: { id: string }; csrfToken: string } }>();
    const acc = await api('POST', `/api/v1/invitations/${invJson.data.inviteToken}/accept`, {
      cookie,
      csrf: me.data.csrfToken,
      body: {},
    });
    expect(acc.status).toBe(200);
    cookie = extractSessionCookie(acc) || cookie;
    me = await (
      await api('GET', '/api/v1/auth/me', { cookie })
    ).json<{ data: { user: { id: string }; csrfToken: string } }>();
    return {
      cookie,
      csrf: me.data.csrfToken,
      userId: me.data.user.id,
    };
  }

  beforeAll(async () => {
    persistDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nn-p9c-d1-'));
    proxy = await getPlatformProxy({
      configPath: path.resolve('apps/api/wrangler.toml'),
      persist: { path: persistDir },
    });
    for (const file of fs
      .readdirSync(path.resolve('db/migrations'))
      .filter((f) => f.endsWith('.sql'))
      .sort()) {
      await applySqlFile(proxy.env.DB, path.join(path.resolve('db/migrations'), file));
    }

    const key = createVirtualPasskey();
    const opt = await (
      await api('POST', '/api/v1/auth/register/options', {
        body: {
          email: 'cont.p9c@example.com',
          displayName: 'Contractor Closure',
          businessName: 'Gahariel Closure Builders',
          businessCity: 'Bengaluru',
        },
      })
    ).json<{ data: { challengeId: string; options: { challenge: string } } }>();
    const ver = await api('POST', '/api/v1/auth/register/verify', {
      body: {
        challengeId: opt.data.challengeId,
        credential: key.buildRegistrationResponse(opt.data.options.challenge, origin),
        businessName: 'Gahariel Closure Builders',
        businessCity: 'Bengaluru',
      },
    });
    expect(ver.status).toBe(201);
    contractorCookie = extractSessionCookie(ver);
    const cMe = await (
      await api('GET', '/api/v1/auth/me', { cookie: contractorCookie })
    ).json<{ data: { csrfToken: string } }>();
    contractorCsrf = cMe.data.csrfToken;
  });

  afterAll(async () => {
    await proxy.dispose();
    if (persistDir) fs.rmSync(persistDir, { recursive: true, force: true });
  });

  it('enforces server-authoritative entitlement across operational mutations while preserving Data Freedom exports', async () => {
    const expBlocked = await api('POST', '/api/v1/expenses', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: {
        expenseScope: 'overhead',
        category: 'other',
        description: 'Should block unentitled',
        paymentMethod: 'cash',
        amountPaise: 10_000,
        taxPaise: 0,
        expenseDate: '2026-12-05',
        confirmedByUser: true,
        clientMutationId: 'p9c-unent-exp-1',
      },
    });
    expect(expBlocked.status).toBe(403);
    expect((await expBlocked.json<{ error: { code: string } }>()).error.code).toBe(
      'FEATURE_NOT_ENTITLED',
    );

    const voiceBlocked = await api('POST', '/api/v1/voice/interpret', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: {
        transcriptText: 'ಸಿಮೆಂಟ್ ಖರ್ಚು 500 ರೂಪಾಯಿ',
        locale: 'kn',
        inputMode: 'text_fallback',
      },
    });
    expect(voiceBlocked.status).toBe(403);

    const exportWhileUnentitled = await api('POST', '/api/v1/exports/generate', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: { category: 'full_business_bundle', format: 'json', locale: 'en', period: 'weekly' },
    });
    expect(exportWhileUnentitled.status).toBe(200);

    const trialRes = await api('POST', '/api/v1/billing/trial/activate', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: { confirmedByUser: true, clientMutationId: 'p9c-trial-activate' },
    });
    expect(trialRes.status).toBe(201);

    const custRes = await api('POST', '/api/v1/customers', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: { displayName: 'Smt. Kavitha', phone: '+919845099887', city: 'Bengaluru' },
    });
    expect(custRes.status).toBe(201);
    customerId = (await custRes.json<{ data: { customer: { id: string } } }>()).data.customer.id;

    const prjRes = await api('POST', '/api/v1/projects', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: {
        code: 'P9C-01',
        name: 'Jayanagar Residence',
        customerId,
        siteAddress: '4th Block Jayanagar',
        city: 'Bengaluru',
      },
    });
    expect(prjRes.status).toBe(201);
    projectId = (await prjRes.json<{ data: { id: string } }>()).data.id;

    const wrkRes = await api('POST', '/api/v1/workers', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: {
        displayName: 'Ramesh Mason',
        tradeType: 'mason',
        dailyRatePaise: 90_000,
      },
    });
    expect(wrkRes.status).toBe(201);
    workerId = (await wrkRes.json<{ data: { id: string } }>()).data.id;

    const supRes = await api('POST', '/api/v1/suppliers', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: { displayName: 'Shree Cement Mart', phone: '+919845011223' },
    });
    expect(supRes.status).toBe(201);
    supplierId = (await supRes.json<{ data: { supplier: { id: string } } }>()).data.supplier.id;

    const supUser = await registerInvitedUser({
      email: 'sup.p9c@example.com',
      displayName: 'Suresh Supervisor',
      roleCode: 'supervisor_engineer',
      projectIds: [projectId],
    });
    supervisorCookie = supUser.cookie;
    supervisorCsrf = supUser.csrf;

    const accUser = await registerInvitedUser({
      email: 'acc.p9c@example.com',
      displayName: 'Anita Accountant',
      roleCode: 'accountant',
    });
    accountantCookie = accUser.cookie;
    accountantCsrf = accUser.csrf;

    const custUser = await registerInvitedUser({
      email: 'cust.p9c@example.com',
      displayName: 'Kavitha Owner',
      roleCode: 'customer',
      projectIds: [projectId],
    });
    customerUserId = custUser.userId;
  });

  it('enforces per-operation sync roles, cross-channel idempotency, supplier allocations, and dependency order', async () => {
    const accAttSync = await api('POST', '/api/v1/sync/batch', {
      cookie: accountantCookie,
      csrf: accountantCsrf,
      body: {
        items: [
          {
            clientMutationId: 'p9c-acc-att-blocked',
            operation: 'attendance_record',
            projectId,
            businessDate: '2026-12-05',
            confirmedByUser: true,
            payload: { workerId, status: 'present' },
          },
        ],
      },
    });
    expect(accAttSync.status).toBe(200);
    const accAttJson = await accAttSync.json<{
      data: { results: Array<{ status: string; errorCode: string }> };
    }>();
    expect(accAttJson.data.results[0]?.status).toBe('permanent_rejected');
    expect(accAttJson.data.results[0]?.errorCode).toBe('INSUFFICIENT_ROLE_PERMISSION');

    const supAdvSync = await api('POST', '/api/v1/sync/batch', {
      cookie: supervisorCookie,
      csrf: supervisorCsrf,
      body: {
        items: [
          {
            clientMutationId: 'p9c-sup-adv-blocked',
            operation: 'worker_advance_create',
            projectId,
            businessDate: '2026-12-05',
            confirmedByUser: true,
            payload: { workerId, amountPaise: 50_000, paymentMethod: 'cash' },
          },
        ],
      },
    });
    const supAdvJson = await supAdvSync.json<{
      data: { results: Array<{ status: string; errorCode: string }> };
    }>();
    expect(supAdvJson.data.results[0]?.status).toBe('permanent_rejected');
    expect(supAdvJson.data.results[0]?.errorCode).toBe('INSUFFICIENT_ROLE_PERMISSION');

    const sharedMutationId = 'p9c-cross-chan-exp-001';
    const onlineExp = await api('POST', '/api/v1/expenses', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: {
        expenseScope: 'project',
        projectId,
        category: 'cement',
        description: 'Cross-channel cement bags',
        paymentMethod: 'cash',
        amountPaise: 250_000,
        taxPaise: 0,
        expenseDate: '2026-12-05',
        confirmedByUser: true,
        clientMutationId: sharedMutationId,
      },
    });
    expect(onlineExp.status).toBe(201);

    const replaySync = await api('POST', '/api/v1/sync/batch', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: {
        items: [
          {
            clientMutationId: sharedMutationId,
            operation: 'expense_create',
            projectId,
            businessDate: '2026-12-05',
            confirmedByUser: true,
            payload: {
              category: 'cement',
              description: 'Cross-channel cement bags',
              paymentMethod: 'cash',
              amountPaise: 250_000,
            },
          },
          {
            clientMutationId: 'p9c-missing-dep-002',
            operation: 'site_progress_create',
            projectId,
            businessDate: '2026-12-05',
            confirmedByUser: true,
            dependsOnMutationId: 'nonexistent-parent-999',
            payload: { summary: 'Should block on missing dependency' },
          },
        ],
      },
    });
    expect(replaySync.status).toBe(200);
    const replayJson = await replaySync.json<{
      data: { results: Array<{ status: string; deduplicated: boolean; errorCode: string | null }> };
    }>();
    expect(replayJson.data.results[0]?.status).toBe('synced');
    expect(replayJson.data.results[0]?.deduplicated).toBe(true);
    expect(replayJson.data.results[1]?.status).toBe('blocked_by_dependency');
    expect(replayJson.data.results[1]?.errorCode).toBe('DEPENDENCY_NOT_SATISFIED');

    const supBatch = await api('POST', '/api/v1/sync/batch', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: {
        items: [
          {
            clientMutationId: 'p9c-sup-pur-001',
            operation: 'supplier_purchase_create',
            projectId,
            businessDate: '2026-12-05',
            confirmedByUser: true,
            payload: {
              supplierId,
              totalAmountPaise: 500_000,
              paidAtPurchasePaise: 100_000,
              description: '50 bags OPC',
            },
          },
          {
            clientMutationId: 'p9c-sup-pay-001',
            operation: 'supplier_payment_create',
            projectId,
            businessDate: '2026-12-05',
            confirmedByUser: true,
            dependsOnMutationId: 'p9c-sup-pur-001',
            payload: {
              supplierId,
              amountPaise: 200_000,
              paymentMethod: 'upi',
            },
          },
        ],
      },
    });
    expect(supBatch.status).toBe(200);
    const supBatchJson = await supBatch.json<{ data: { succeeded_count: number } }>();
    expect(supBatchJson.data.succeeded_count).toBe(2);

    const supList = await api('GET', '/api/v1/suppliers', { cookie: contractorCookie });
    const supListJson = await supList.json<{
      data: { suppliers: Array<{ id: string; summary: { outstandingPayablePaise: number } }> };
    }>();
    const targetSup = supListJson.data.suppliers.find((s) => s.id === supplierId);
    expect(targetSup?.summary.outstandingPayablePaise).toBe(200_000);
  });

  it('enforces privacy authorization (policy digest, media server consent, handover project auth) and construction safeguards', async () => {
    const badPolicy = await api('POST', '/api/v1/privacy/policies/accept', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: {
        policyKey: 'privacy_notice',
        locale: 'en',
        policyVersion: '99.9.9-fake',
        contentSha256: 'a'.repeat(64),
      },
    });
    expect(badPolicy.status).toBe(422);

    const t1 = await api('POST', `/api/v1/projects/${projectId}/tasks`, {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: {
        title: 'RCC Column Casting',
        isConcealedWork: true,
        inspectionRequired: true,
        requiredInspectionTypes: ['structural', 'electrical'],
        plannedQtyMilli: 10_000,
        qtyUnit: 'cum',
      },
    });
    expect(t1.status).toBe(201);
    const task1Id = (await t1.json<{ data: { id: string } }>()).data.id;

    const genInsp = await api('POST', `/api/v1/projects/${projectId}/inspections`, {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: {
        taskId: task1Id,
        inspectionType: 'general',
        outcome: 'passed',
        notes: 'General check only',
        confirmedByUser: true,
        clientMutationId: 'p9c-insp-gen-001',
      },
    });
    expect(genInsp.status).toBe(201);
    const genInspId = (await genInsp.json<{ data: { id: string } }>()).data.id;

    const t2 = await api('POST', `/api/v1/projects/${projectId}/tasks`, {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: {
        title: 'Plastering Incompatible Unit',
        plannedQtyMilli: 20_000,
        qtyUnit: 'sqm',
      },
    });
    expect(t2.status).toBe(201);

    const graphRes = await api('GET', `/api/v1/projects/${projectId}/tasks`, {
      cookie: contractorCookie,
    });
    expect(graphRes.status).toBe(200);
    const graphJson = await graphRes.json<{
      data: {
        compatible_progress_bps: number | null;
        progress_unit_status: string;
        readiness: Array<{ taskId: string; canComplete: boolean }>;
      };
    }>();
    expect(graphJson.data.progress_unit_status).toBe('incompatible_units');
    expect(graphJson.data.compatible_progress_bps).toBeNull();
    const r1 = graphJson.data.readiness.find((r) => r.taskId === task1Id);
    expect(r1?.canComplete).toBe(false);

    const jpegBase64 = btoa(
      String.fromCharCode(
        0xff,
        0xd8,
        0xff,
        0xe1,
        0x00,
        0x06,
        0x45,
        0x78,
        0x69,
        0x66,
        0xff,
        0xc0,
        0x00,
        0x0b,
        0x08,
        0x00,
        0x10,
        0x00,
        0x20,
        0x01,
        0x01,
        0x11,
        0x00,
        0xff,
        0xda,
        0x11,
        0xff,
        0xd9,
      ),
    );
    const spoofedMedia = await api('POST', '/api/v1/media/register', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: {
        projectId,
        linkedEntityType: 'inspection',
        linkedEntityId: genInspId,
        mimeType: 'image/jpeg',
        visibility: 'customer_shared',
        consentRecorded: true,
        consentPurpose: 'site_progress_sharing',
        contentBase64: jpegBase64,
      },
    });
    expect(spoofedMedia.status).toBe(422);
    expect((await spoofedMedia.json<{ error: { code: string } }>()).error.code).toBe(
      'MEDIA_CONSENT_NOT_VERIFIED',
    );

    const consentRes = await api('POST', '/api/v1/privacy/consents', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: {
        subjectType: 'customer',
        subjectId: customerId,
        consentScope: 'customer_property_media',
        purpose: 'site_progress_sharing',
        audience: 'customer',
        locale: 'en',
        policyVersion: '1.0.0',
        policyDigest: 'b'.repeat(64),
      },
    });
    expect(consentRes.status).toBe(201);

    const validMedia = await api('POST', '/api/v1/media/register', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: {
        projectId,
        linkedEntityType: 'inspection',
        linkedEntityId: genInspId,
        mimeType: 'image/jpeg',
        visibility: 'customer_shared',
        consentRecorded: true,
        consentPurpose: 'site_progress_sharing',
        contentBase64: jpegBase64,
      },
    });
    expect(validMedia.status).toBe(201);

    const ppRes = await api('POST', `/api/v1/projects/${projectId}/passport`, {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: {
        propertyName: 'Jayanagar Home',
        propertyAddress: '4th Block',
      },
    });
    expect(ppRes.status).toBe(201);
    const passportId = (await ppRes.json<{ data: { id: string } }>()).data.id;

    const accMe = await api('GET', '/api/v1/auth/me', { cookie: accountantCookie });
    const accUserId = (await accMe.json<{ data: { user: { id: string } } }>()).data.user.id;

    const markReady = await api('PATCH', `/api/v1/passports/${passportId}/handover`, {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: {
        expectedVersion: 1,
        handoverStatus: 'ready',
        handoverChecklist: [{ item: 'Verified', checked: true }],
        confirmedByUser: true,
        clientMutationId: 'p9c-handover-ready-1',
      },
    });
    expect(markReady.status).toBe(200);

    const badTransfer = await api('PATCH', `/api/v1/passports/${passportId}/handover`, {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: {
        expectedVersion: 2,
        handoverStatus: 'transferred',
        handoverChecklist: [{ item: 'Verified', checked: true }],
        transferredToUserId: accUserId,
        confirmedByUser: true,
        clientMutationId: 'p9c-handover-bad-1',
      },
    });
    expect(badTransfer.status).toBe(422);

    const goodTransfer = await api('PATCH', `/api/v1/passports/${passportId}/handover`, {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: {
        expectedVersion: 2,
        handoverStatus: 'transferred',
        handoverChecklist: [{ item: 'Verified', checked: true }],
        transferredToUserId: customerUserId,
        confirmedByUser: true,
        clientMutationId: 'p9c-handover-good-1',
      },
    });
    expect(goodTransfer.status).toBe(200);

    // Create a second customer-scoped request & verify export confidentiality + Saturday opening balance
    const satSupRes = await api('POST', '/api/v1/suppliers', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: { displayName: 'Kaveri Steel Depot', phone: '+919845055443' },
    });
    expect(satSupRes.status).toBe(201);
    const satSupId = (await satSupRes.json<{ data: { supplier: { id: string } } }>()).data.supplier
      .id;

    // Previous purchase: Rs.35,000, initial payment: Rs.15,000
    const prevPur = await api('POST', '/api/v1/suppliers/purchases', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: {
        projectId,
        supplierId: satSupId,
        purchaseDate: '2026-11-20',
        totalAmountPaise: 3_500_000,
        paidAtPurchasePaise: 1_500_000,
        description: 'TMT Steel 500kg',
        clientMutationId: 'p9c-sat-prev-pur-1',
      },
    });
    expect(prevPur.status).toBe(201);

    // Previous-period subsequent payment: Rs.10,000
    const prevPay = await api('POST', '/api/v1/suppliers/payments', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: {
        supplierId: satSupId,
        projectId,
        paymentDate: '2026-11-25',
        paymentMethod: 'upi',
        amountPaise: 1_000_000,
        paymentKind: 'purchase_settlement',
        allocationMode: 'oldest_first',
        expectedSupplierVersion: 2,
        clientMutationId: 'p9c-sat-prev-pay-1',
      },
    });
    expect(prevPay.status).toBe(201);

    // Opening outstanding for 2026-12-01..2026-12-07 MUST be Rs.10,000 (1_000_000 paise)
    const satRepRes = await api(
      'GET',
      `/api/v1/accounts/saturday-report?period=custom&startDate=2026-12-01&endDate=2026-12-07&supplierId=${satSupId}`,
      { cookie: contractorCookie },
    );
    expect(satRepRes.status).toBe(200);
    const satRepJson = await satRepRes.json<{
      data: {
        balances: { opening_supplier_due_paise: number; closing_supplier_due_paise: number };
      };
    }>();
    expect(satRepJson.data.balances.opening_supplier_due_paise).toBe(1_000_000);
    expect(satRepJson.data.balances.closing_supplier_due_paise).toBe(1_000_000);

    // Same-tenant cross-project export confidentiality: Project 2 is NOT assigned to supervisor or customer
    const prj2Res = await api('POST', '/api/v1/projects', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: {
        code: 'P9C-02',
        name: 'Private Unassigned Site 2',
        siteAddress: 'Whitefield',
        city: 'Bengaluru',
      },
    });
    expect(prj2Res.status).toBe(201);
    const project2Id = (await prj2Res.json<{ data: { id: string } }>()).data.id;

    const prj2Pay = await api('POST', `/api/v1/projects/${project2Id}/payments`, {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: {
        direction: 'customer_payment',
        paymentKind: 'advance',
        method: 'upi',
        status: 'confirmed',
        amountPaise: 5_000_000,
        receivedAt: '2026-12-05',
        clientMutationId: 'p9c-prj2-pay-1',
      },
    });
    expect(prj2Pay.status).toBe(201);

    // Supervisor omitting projectId must NOT receive Project 2's payment
    const supExp = await api('POST', '/api/v1/exports/generate', {
      cookie: supervisorCookie,
      csrf: supervisorCsrf,
      body: {
        category: 'customer_receipts',
        format: 'json',
        locale: 'en',
        period: 'custom',
        startDate: '2026-11-20',
        endDate: '2026-12-07',
      },
    });
    expect(supExp.status).toBe(403);

    // Supervisor on category 'worker_settlements' is also blocked from business ledgers; check customer omitting projectId on full_business_bundle
    // Customer omitting projectId on full_business_bundle must NEVER receive Project 2 payments or contractor expenses/purchases
    const custUserObj = await registerInvitedUser({
      email: 'cust2.p9c@example.com',
      displayName: 'Kavitha Viewer',
      roleCode: 'customer',
      projectIds: [projectId],
    });
    const custExp = await api('POST', '/api/v1/exports/generate', {
      cookie: custUserObj.cookie,
      csrf: custUserObj.csrf,
      body: {
        category: 'full_business_bundle',
        format: 'json',
        locale: 'en',
        period: 'custom',
        startDate: '2026-11-20',
        endDate: '2026-12-07',
      },
    });
    expect(custExp.status).toBe(200);
    const custExpJson = await custExp.json<{
      data: {
        data: {
          purchases: unknown[];
          expenses: unknown[];
          wages: unknown[];
          payments: Array<{ project_id: string }>;
        };
      };
    }>();
    expect(custExpJson.data.data.purchases).toEqual([]);
    expect(custExpJson.data.data.expenses).toEqual([]);
    expect(custExpJson.data.data.wages).toEqual([]);
    expect(custExpJson.data.data.payments.some((p) => p.project_id === project2Id)).toBe(false);

    // Customer requesting unassigned projectId directly is rejected (403)
    const custCrossPrj = await api('POST', '/api/v1/exports/generate', {
      cookie: custUserObj.cookie,
      csrf: custUserObj.csrf,
      body: {
        category: 'customer_receipts',
        format: 'json',
        locale: 'en',
        period: 'custom',
        startDate: '2026-11-20',
        endDate: '2026-12-07',
        projectId: project2Id,
      },
    });
    expect(custCrossPrj.status).toBe(403);

    const expGen = await api('POST', '/api/v1/exports/generate', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: {
        category: 'full_business_bundle',
        format: 'json',
        locale: 'en',
        period: 'custom',
        startDate: '2026-11-20',
        endDate: '2026-12-07',
      },
    });
    expect(expGen.status).toBe(200);
    const expJson = await expGen.json<{
      data: { pagination: { total_count: number; returned_count: number; has_more: boolean } };
    }>();
    expect(expJson.data.pagination.total_count).toBeGreaterThanOrEqual(2);
    expect(expJson.data.pagination.has_more).toBe(false);
  });
});
