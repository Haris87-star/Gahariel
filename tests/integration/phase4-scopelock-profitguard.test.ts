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
  return concatBytes([new Uint8Array([0x39]), uint16BE(absMinusOne)]);
}

function encodeCborBytes(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 24) return concatBytes([new Uint8Array([0x40 | bytes.length]), bytes]);
  if (bytes.length < 256) return concatBytes([new Uint8Array([0x58, bytes.length]), bytes]);
  return concatBytes([new Uint8Array([0x59]), uint16BE(bytes.length), bytes]);
}

function encodeCborText(text: string): Uint8Array {
  const utf8 = textEncoder.encode(text);
  if (utf8.length < 24) return concatBytes([new Uint8Array([0x60 | utf8.length]), utf8]);
  return concatBytes([new Uint8Array([0x78, utf8.length]), utf8]);
}

interface VirtualPasskey {
  credIdB64Url: string;
  rawId: Uint8Array;
  privateKey: crypto.KeyObject;
  publicKeyCose: Uint8Array;
}

function createVirtualPasskey(): VirtualPasskey {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' });
  const x = fromBase64Url(jwk.x!);
  const y = fromBase64Url(jwk.y!);
  const rawId = crypto.randomBytes(32);

  const publicKeyCose = concatBytes([
    new Uint8Array([0xa5]),
    encodeCborInt(1),
    encodeCborInt(2),
    encodeCborInt(3),
    encodeCborInt(-7),
    encodeCborInt(-1),
    encodeCborInt(1),
    encodeCborInt(-2),
    encodeCborBytes(x),
    encodeCborInt(-3),
    encodeCborBytes(y),
  ]);

  return { credIdB64Url: toBase64Url(rawId), rawId, privateKey, publicKeyCose };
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
  const rpIdHash = crypto.createHash('sha256').update(options.rp.id).digest();
  const aaguid = new Uint8Array(16);
  const authData = concatBytes([
    rpIdHash,
    new Uint8Array([0x45]),
    uint32BE(1),
    aaguid,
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

describe('Phase 4 ScopeLock & ProfitGuard — Full D1 Transactions, Concurrency, Security & Reconciliation', () => {
  const app = createApp();
  const origin = 'http://127.0.0.1:5173';
  const bootstrapToken = 'founder-secret-bootstrap-token-p4';
  const testerCode = 'nirmaan-pilot-phase4-code';

  let tmpDir: string;
  let proxy: Awaited<ReturnType<typeof getPlatformProxy<{ DB: D1Database }>>>;
  let db: D1Database;
  let env: ApiBindings;

  let founderCookie = '';
  let contractorACookie = '';
  let contractorACsrf = '';
  let supervisorACookie = '';
  let supervisorACsrf = '';
  let customerACookie = '';
  let customerACsrf = '';
  let workerACookie = '';
  let contractorBCookie = '';

  let projectAId = '';
  let projectB2Id = '';
  let contractAId = '';
  let contractV1Id = '';

  async function api(
    method: string,
    urlPath: string,
    opts: { cookie?: string; csrf?: string; body?: unknown; idempotencyKey?: string } = {},
  ) {
    const headers: Record<string, string> = { Origin: origin };
    if (opts.cookie) headers['Cookie'] = opts.cookie;
    if (opts.csrf) headers['X-CSRF-Token'] = opts.csrf;
    if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';

    return app.request(
      `http://127.0.0.1:8787${urlPath}`,
      {
        method,
        headers,
        ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
      },
      env,
    );
  }

  async function getMe(cookie: string) {
    const res = await api('GET', '/api/v1/auth/me', { cookie });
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
  }) {
    const key = createVirtualPasskey();
    const optRes = await api('POST', '/api/v1/auth/register/options', {
      body: {
        email: opts.email,
        displayName: opts.displayName,
        testerAccessCode: testerCode,
        ...(opts.businessName
          ? { businessName: opts.businessName, businessCity: 'Bengaluru' }
          : {}),
      },
    });
    expect(optRes.status).toBe(200);
    const optJson = await optRes.json<{
      data: { challengeId: string; options: { challenge: string; rp: { id: string } } };
    }>();
    const verRes = await api('POST', '/api/v1/auth/register/verify', {
      body: {
        challengeId: optJson.data.challengeId,
        credential: buildRegistrationResponse(key, optJson.data.options, origin),
      },
    });
    expect(verRes.status).toBe(201);
    let cookie = extractSessionCookie(verRes);
    let me = await getMe(cookie);

    if (opts.inviteToken) {
      const acceptRes = await api('POST', `/api/v1/invitations/${opts.inviteToken}/accept`, {
        cookie,
        csrf: me.data.csrfToken,
        body: {},
      });
      expect(acceptRes.status).toBe(200);
      cookie = extractSessionCookie(acceptRes);
      me = await getMe(cookie);
    }

    return { cookie, csrf: me.data.csrfToken };
  }

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nirmaan-p4-d1-test-'));
    proxy = await getPlatformProxy<{ DB: D1Database }>({
      configPath: path.resolve('apps/api/wrangler.toml'),
      persist: { path: tmpDir },
    });
    db = proxy.env.DB;
    await applySqlFile(db, path.resolve('db/migrations/0001_init.sql'));
    await applySqlFile(db, path.resolve('db/migrations/0002_phase2_auth_and_guards.sql'));
    await applySqlFile(db, path.resolve('db/migrations/0003_phase3_contractor_core.sql'));
    await applySqlFile(db, path.resolve('db/migrations/0004_phase4_scopelock_profitguard.sql'));
    await applySqlFile(db, path.resolve('db/migrations/0005_phase5_clientconnect_leadconnect.sql'));
    await applySqlFile(db, path.resolve('db/migrations/0006_phase5_extensions.sql'));
    await applySqlFile(db, path.resolve('db/migrations/0007_phase6_workforce_materialpulse.sql'));
    await applySqlFile(db, path.resolve('db/migrations/0008_phase6_closure_guards.sql'));

    env = {
      DB: db,
      APP_ENV: 'test',
      APP_VERSION: '0.4.0-phase4',
      STORAGE_MODE: 'deferred',
      ALLOWED_ORIGIN: origin,
      RP_ID: '127.0.0.1',
      RP_NAME: 'Nirmaan Nexus Test',
      EXPECTED_ORIGIN: origin,
      REGISTRATION_MODE: 'restricted',
      FOUNDER_BOOTSTRAP_TOKEN_SHA256: crypto
        .createHash('sha256')
        .update(bootstrapToken)
        .digest('hex'),
      TESTER_ACCESS_CODE_SHA256: crypto.createHash('sha256').update(testerCode).digest('hex'),
    };
  });

  afterAll(async () => {
    await proxy.dispose();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('provisions Founder, Tenant A (Contractor/Supervisor/Customer/Worker), Tenant B, Project & SmartContract v1', async () => {
    const fKey = createVirtualPasskey();
    const fOptRes = await api('POST', '/api/v1/auth/founder-bootstrap/options', {
      body: {
        bootstrapToken,
        displayName: 'Founder',
        email: 'founder.p4@example.com',
        preferredLocale: 'en',
      },
    });
    expect(fOptRes.status).toBe(200);
    const fOpt = await fOptRes.json<{
      data: { challengeId: string; options: { challenge: string; rp: { id: string } } };
    }>();
    const fVer = await api('POST', '/api/v1/auth/founder-bootstrap/verify', {
      body: {
        challengeId: fOpt.data.challengeId,
        credential: buildRegistrationResponse(fKey, fOpt.data.options, origin),
        friendlyName: 'Founder P4 Key',
      },
    });
    expect(fVer.status).toBe(201);
    founderCookie = extractSessionCookie(fVer);

    // Contractor A
    const cOwner = await registerUser({
      displayName: 'Ramesh Rao',
      email: 'ramesh.p4@example.com',
      businessName: 'Rao Civil Works',
    });
    contractorACookie = cOwner.cookie;
    contractorACsrf = cOwner.csrf;

    // Contractor B
    const bOwner = await registerUser({
      displayName: 'Tenant B Builder',
      email: 'tenantb.p4@example.com',
      businessName: 'B Infra',
    });
    contractorBCookie = bOwner.cookie;

    // Create 2 Projects for Tenant A
    const p1Res = await api('POST', '/api/v1/projects', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        code: 'BLR-SL-01',
        name: 'Jayanagar Villa',
        siteAddress: '4th Block Jayanagar',
        city: 'Bengaluru',
        estimatedCostPaise: 8_000_000,
      },
    });
    projectAId = (await p1Res.json<{ data: { id: string } }>()).data.id;

    const p2Res = await api('POST', '/api/v1/projects', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        code: 'BLR-SL-02',
        name: 'Malleshwaram Annex',
        siteAddress: '8th Cross Malleshwaram',
        city: 'Bengaluru',
        estimatedCostPaise: 5_000_000,
      },
    });
    projectB2Id = (await p2Res.json<{ data: { id: string } }>()).data.id;

    // Invite Customer, Supervisor & Worker scoped to projectAId
    const invCust = await (
      await api('POST', '/api/v1/tenants/invitations', {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: { roleCode: 'customer', projectId: projectAId, recipientName: 'Asha Murthy' },
      })
    ).json<{ data: { inviteToken: string } }>();
    const custSess = await registerUser({
      inviteToken: invCust.data.inviteToken,
      displayName: 'Asha Murthy',
      email: 'asha.p4@example.com',
    });
    customerACookie = custSess.cookie;
    customerACsrf = custSess.csrf;

    const invSup = await (
      await api('POST', '/api/v1/tenants/invitations', {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: {
          roleCode: 'supervisor_engineer',
          projectId: projectAId,
          recipientName: 'Kiran Sup',
        },
      })
    ).json<{ data: { inviteToken: string } }>();
    const supSess = await registerUser({
      inviteToken: invSup.data.inviteToken,
      displayName: 'Kiran Sup',
      email: 'kiran.p4@example.com',
    });
    supervisorACookie = supSess.cookie;
    supervisorACsrf = supSess.csrf;

    const invWrk = await (
      await api('POST', '/api/v1/tenants/invitations', {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: {
          roleCode: 'worker_subcontractor',
          projectId: projectAId,
          recipientName: 'Raju Mason',
        },
      })
    ).json<{ data: { inviteToken: string } }>();
    const wrkSess = await registerUser({
      inviteToken: invWrk.data.inviteToken,
      displayName: 'Raju Mason',
      email: 'raju.p4@example.com',
    });
    workerACookie = wrkSess.cookie;

    // Draft & issue SmartContract v1 (Rs 10,00,000 = 100,000,000 paise)
    const ctCreate = await api('POST', `/api/v1/projects/${projectAId}/contracts`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        title: 'Jayanagar Civil Agreement',
        scopeSummary: 'Base G+1 construction scope',
        materialResponsibility: 'Contractor materials',
        labourResponsibility: 'Contractor labour',
        agreedAmountPaise: 100_000_000,
        termsText: 'Stage milestone payments',
      },
    });
    contractAId = (await ctCreate.json<{ data: { contract: { id: string } } }>()).data.contract.id;

    const ctFin = await api('POST', `/api/v1/contracts/${contractAId}/finalize`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { expectedVersion: 1, action: 'issue' },
    });
    expect(ctFin.status).toBe(200);
    contractV1Id = (
      await (
        await api('GET', `/api/v1/contracts/${contractAId}`, { cookie: contractorACookie })
      ).json<{ data: { contract: { currentVersionId: string } } }>()
    ).data.contract.currentVersionId;
    expect(contractV1Id).toBeTruthy();

    // Configure ProfitGuard budget baseline Rs 8,00,000 (80,000,000 paise)
    const bdgRes = await api('PUT', `/api/v1/projects/${projectAId}/profitguard/budget`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        originalEstimatedCostPaise: 80_000_000,
        minMarginWarningBps: 1500,
        varianceThresholdBps: 1000,
      },
    });
    expect(bdgRes.status).toBe(200);
  });

  it('executes Scenarios A & B: itemized add_work, approval invalidation on edit, customer redaction & atomic v2 contract creation', async () => {
    // 1. Supervisor creates draft CR-001 (allowed)
    const crRes = await api('POST', `/api/v1/projects/${projectAId}/change-requests`, {
      cookie: supervisorACookie,
      csrf: supervisorACsrf,
      idempotencyKey: 'idem-cr-001-create',
      body: {
        contractId: contractAId,
        changeType: 'add_work',
        title: 'Terrace Waterproofing & Brick Bat Coba',
        description: 'Add full 1200 sqft terrace waterproofing with pond testing',
        originalWorkValuePaise: 0,
        revisedWorkValuePaise: 0,
        contractorInternalCostDeltaPaise: 12_000_000,
        scheduleImpactDays: 6,
        items: [
          {
            action: 'add',
            description: 'Waterproofing Coba',
            unit: 'sqft',
            deltaQuantityMilli: 1_000_000,
            unitRatePaise: 15_000, // 1000 sqft * Rs 150 = Rs 1,50,000 (15,000,000 paise)
            taxBps: 1800, // + Rs 27,000 GST = Rs 1,77,000 (17,700,000 paise)
            estimatedInternalCostDeltaPaise: 12_000_000,
          },
        ],
      },
    });
    expect(crRes.status).toBe(201);
    const crId = (await crRes.json<{ data: { changeRequest: { id: string } } }>()).data
      .changeRequest.id;

    // Customer cannot view draft CRs!
    const custDraftAttempt = await api('GET', `/api/v1/change-requests/${crId}`, {
      cookie: customerACookie,
    });
    expect(custDraftAttempt.status).toBe(403);

    // Supervisor cannot approve contractor_approved!
    const supApproveFail = await api('POST', `/api/v1/change-requests/${crId}/transition`, {
      cookie: supervisorACookie,
      csrf: supervisorACsrf,
      body: { targetState: 'contractor_approved', expectedVersion: 1 },
    });
    expect(supApproveFail.status).toBe(422);

    // Supervisor submits draft -> submitted
    expect(
      (
        await api('POST', `/api/v1/change-requests/${crId}/transition`, {
          cookie: supervisorACookie,
          csrf: supervisorACsrf,
          body: { targetState: 'submitted', expectedVersion: 1 },
        })
      ).status,
    ).toBe(200);

    // Contractor approves submitted -> contractor_approved
    expect(
      (
        await api('POST', `/api/v1/change-requests/${crId}/transition`, {
          cookie: contractorACookie,
          csrf: contractorACsrf,
          body: { targetState: 'contractor_approved', expectedVersion: 2 },
        })
      ).status,
    ).toBe(200);

    // Contractor CANNOT impersonate customer_approved!
    const fakeCustRes = await api('POST', `/api/v1/change-requests/${crId}/transition`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { targetState: 'customer_approved', expectedVersion: 3 },
    });
    expect(fakeCustRes.status).toBe(422);

    // Scenario B: Contractor edits pricing while contractor_approved -> automatically invalidates approval back to draft!
    const editReset = await api('PATCH', `/api/v1/change-requests/${crId}`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        expectedVersion: 3,
        items: [
          {
            action: 'add',
            description: 'Waterproofing Coba Revised',
            unit: 'sqft',
            deltaQuantityMilli: 1_000_000,
            unitRatePaise: 16_000, // Rs 160/sqft -> 16,000,000 + 18% GST = 18,880,000 paise
            taxBps: 1800,
            estimatedInternalCostDeltaPaise: 12_500_000,
          },
        ],
        contractorInternalCostDeltaPaise: 12_500_000,
      },
    });
    expect(editReset.status).toBe(200);
    const editJson = await editReset.json<{
      data: { state: string; approvalsInvalidated: boolean; netCustomerDeltaPaise: number };
    }>();
    expect(editJson.data.state).toBe('draft');
    expect(editJson.data.approvalsInvalidated).toBe(true);
    expect(editJson.data.netCustomerDeltaPaise).toBe(18_880_000);

    // Re-approve: draft -> submitted -> contractor_approved
    await api('POST', `/api/v1/change-requests/${crId}/transition`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { targetState: 'submitted', expectedVersion: 4 },
    });
    await api('POST', `/api/v1/change-requests/${crId}/transition`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { targetState: 'contractor_approved', expectedVersion: 5 },
    });

    // Customer views presented CR -> MUST strip contractorInternalCostDeltaPaise & contractorProfitImpactPaise!
    const custView = await api('GET', `/api/v1/change-requests/${crId}`, {
      cookie: customerACookie,
    });
    expect(custView.status).toBe(200);
    const custViewJson = await custView.json<{
      data: {
        changeRequest: Record<string, unknown>;
        items: Array<Record<string, unknown>>;
      };
    }>();
    expect(custViewJson.data.changeRequest['contractorInternalCostDeltaPaise']).toBeUndefined();
    expect(custViewJson.data.changeRequest['contractorProfitImpactPaise']).toBeUndefined();
    expect(custViewJson.data.items[0]?.['estimatedInternalCostDeltaPaise']).toBeUndefined();

    // Customer approves!
    const custApprove = await api('POST', `/api/v1/change-requests/${crId}/transition`, {
      cookie: customerACookie,
      csrf: customerACsrf,
      body: {
        targetState: 'customer_approved',
        expectedVersion: 6,
        customerApprovalMode: 'in_app_customer_approved',
        comment: 'Approved terrace waterproofing rate.',
      },
    });
    expect(custApprove.status).toBe(200);

    // Customer cannot trigger implemented!
    expect(
      (
        await api('POST', `/api/v1/change-requests/${crId}/transition`, {
          cookie: customerACookie,
          csrf: customerACsrf,
          body: { targetState: 'implemented', expectedVersion: 7 },
        })
      ).status,
    ).toBe(422);

    // Contractor implements customer_approved -> implemented -> Contract becomes v2 (Rs 11,88,800)
    const implRes = await api('POST', `/api/v1/change-requests/${crId}/transition`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { targetState: 'implemented', expectedVersion: 7 },
    });
    expect(implRes.status).toBe(200);
    const implJson = await implRes.json<{
      data: { resultingVersionNumber: number; revisedContractAmountPaise: number };
    }>();
    expect(implJson.data.resultingVersionNumber).toBe(2);
    expect(implJson.data.revisedContractAmountPaise).toBe(118_880_000);

    // Terminal CR cannot be edited
    expect(
      (
        await api('PATCH', `/api/v1/change-requests/${crId}`, {
          cookie: contractorACookie,
          csrf: contractorACsrf,
          body: { expectedVersion: 8, title: 'Tamper Attempt' },
        })
      ).status,
    ).toBe(409);

    // D1 triggers block direct UPDATE/DELETE on change_request_events and silent UPDATE on contracts
    await expect(
      db.prepare(`UPDATE change_request_events SET comment = 'hacked'`).run(),
    ).rejects.toThrow(/CHANGE_REQUEST_EVENT_IMMUTABLE/);
    await expect(db.prepare(`DELETE FROM change_request_events`).run()).rejects.toThrow(
      /CHANGE_REQUEST_EVENT_IMMUTABLE/,
    );
    await expect(
      db
        .prepare(`UPDATE contracts SET agreed_amount_paise = 999 WHERE id = ?1`)
        .bind(contractAId)
        .run(),
    ).rejects.toThrow(/CONTRACT_STAGE_IMMUTABLE/);
  });

  it('executes Scenarios C, D, E: concurrent CR atomic winner + rebase, cancellation material recovery + duplicate guard, defect_rework Rs 0, and PayTrack refund', async () => {
    // 1. Concurrent atomic implementation race on current contract v2
    const crRace1 = await (
      await api('POST', `/api/v1/projects/${projectAId}/change-requests`, {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: {
          contractId: contractAId,
          changeType: 'modify_spec',
          title: 'Lobby Granite Upgrade',
          description: 'Upgrade lobby flooring to Galaxy Granite',
          originalWorkValuePaise: 5_000_000,
          revisedWorkValuePaise: 8_000_000,
          contractorInternalCostDeltaPaise: 2_000_000,
        },
      })
    ).json<{ data: { changeRequest: { id: string } } }>();
    const raceId1 = crRace1.data.changeRequest.id;

    const crRace2 = await (
      await api('POST', `/api/v1/projects/${projectAId}/change-requests`, {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: {
          contractId: contractAId,
          changeType: 'cancel_unstarted',
          title: 'Cancel Rear Gazebo',
          description: 'Homeowner cancels unstarted rear gazebo work',
          originalWorkValuePaise: 10_000_000, // Rs 1,00,000 cancelled
          completedWorkValuePaise: 0,
          materialPurchasesPaise: 4_000_000, // Rs 40,000 bought
          recoverableMaterialCreditPaise: 2_500_000, // Rs 25,000 recoverable
          contractorInternalCostDeltaPaise: -8_000_000,
        },
      })
    ).json<{ data: { changeRequest: { id: string; netCustomerDeltaPaise: number } } }>();
    const raceId2 = crRace2.data.changeRequest.id;
    expect(crRace2.data.changeRequest.netCustomerDeltaPaise).toBe(-8_500_000); // Exact -Rs 85,000

    // Material recovery duplicate credit prevention test on raceId2
    const mrec1 = await api('POST', `/api/v1/change-requests/${raceId2}/material-recoveries`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        materialReferenceKey: 'BATCH-STEEL-GAZEBO-01',
        materialName: '8mm TMT Bars',
        unit: 'kg',
        quantityMilli: 400_000,
        recoveryType: 'supplier_return',
        originalPurchasePaise: 4_000_000,
        estimatedRecoveryPaise: 2_800_000,
        restockingChargePaise: 300_000, // Net 2,500,000 credit!
      },
    });
    expect(mrec1.status).toBe(201);
    const mrecDup = await api('POST', `/api/v1/change-requests/${raceId1}/material-recoveries`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        materialReferenceKey: 'BATCH-STEEL-GAZEBO-01', // Duplicate reference across CRs on same site!
        materialName: '8mm TMT Bars',
        unit: 'kg',
        quantityMilli: 400_000,
        recoveryType: 'supplier_return',
        originalPurchasePaise: 4_000_000,
        estimatedRecoveryPaise: 2_000_000,
      },
    });
    expect(mrecDup.status).toBe(409);

    // Move BOTH raceId1 and raceId2 to customer_approved on v2
    for (const id of [raceId1, raceId2]) {
      await api('POST', `/api/v1/change-requests/${id}/transition`, {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: { targetState: 'submitted', expectedVersion: id === raceId2 ? 2 : 1 },
      });
      await api('POST', `/api/v1/change-requests/${id}/transition`, {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: { targetState: 'contractor_approved', expectedVersion: id === raceId2 ? 3 : 2 },
      });
      await api('POST', `/api/v1/change-requests/${id}/transition`, {
        cookie: customerACookie,
        csrf: customerACsrf,
        body: { targetState: 'customer_approved', expectedVersion: id === raceId2 ? 4 : 3 },
      });
    }

    // Fire BOTH implementations concurrently via Promise.all!
    const [resR1, resR2] = await Promise.all([
      api('POST', `/api/v1/change-requests/${raceId1}/transition`, {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: { targetState: 'implemented', expectedVersion: 4 },
      }),
      api('POST', `/api/v1/change-requests/${raceId2}/transition`, {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: {
          targetState: 'implemented',
          expectedVersion: 5,
          rebalancePaymentAction: 'record_credit_adjustment',
        },
      }),
    ]);

    const statuses = [resR1.status, resR2.status].sort();
    expect(statuses).toEqual([200, 409]);
    const loserId = resR1.status === 409 ? raceId1 : raceId2;
    const loserVersion = resR1.status === 409 ? 4 : 5;

    // Rebase the stale loser onto v3, re-approve contractor & customer, then implement into v4!
    const rebaseRes = await api('POST', `/api/v1/change-requests/${loserId}/rebase`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { expectedVersion: loserVersion, comment: 'Rebased onto v3' },
    });
    expect(rebaseRes.status).toBe(200);

    await api('POST', `/api/v1/change-requests/${loserId}/transition`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { targetState: 'contractor_approved', expectedVersion: loserVersion + 1 },
    });
    await api('POST', `/api/v1/change-requests/${loserId}/transition`, {
      cookie: customerACookie,
      csrf: customerACsrf,
      body: { targetState: 'customer_approved', expectedVersion: loserVersion + 2 },
    });
    const implLoser = await api('POST', `/api/v1/change-requests/${loserId}/transition`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        targetState: 'implemented',
        expectedVersion: loserVersion + 3,
        rebalancePaymentAction: 'record_credit_adjustment',
      },
    });
    expect(implLoser.status).toBe(200);
    const finalContract = (
      await (
        await api('GET', `/api/v1/contracts/${contractAId}`, { cookie: contractorACookie })
      ).json<{ data: { contract: { agreedAmountPaise: number }; versions: unknown[] } }>()
    ).data;
    // v1 (100,000,000) + CR1 (18,880,000) + race1 (3,000,000) + race2 (-8,500,000) = 113,380,000 paise
    expect(finalContract.contract.agreedAmountPaise).toBe(113_380_000);
    expect(finalContract.versions.length).toBe(4);

    // Scenario D: defect_rework forces Rs 0 customer charge
    const defRes = await api('POST', `/api/v1/projects/${projectAId}/change-requests`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        contractId: contractAId,
        changeType: 'defect_rework',
        title: 'Plaster Hollowness Repair',
        description: 'Re-plaster bedroom east wall hollow patch',
        originalWorkValuePaise: 500_000,
        revisedWorkValuePaise: 900_000,
        contractorInternalCostDeltaPaise: 850_000,
      },
    });
    expect(
      (await defRes.json<{ data: { changeRequest: { netCustomerDeltaPaise: number } } }>()).data
        .changeRequest.netCustomerDeltaPaise,
    ).toBe(0);

    // PayTrack refund guard: record Rs 1,20,000,000 (120,000,000 paise > 113,380,000 contract -> Rs 66,200 overpayment),
    // verify excess refund > receipts is blocked (422), valid refund works (201)!
    expect(
      (
        await api('POST', `/api/v1/projects/${projectAId}/payments`, {
          cookie: contractorACookie,
          csrf: contractorACsrf,
          body: {
            direction: 'customer_payment',
            paymentKind: 'progress',
            method: 'bank_transfer',
            amountPaise: 120_000_000,
            receivedAt: '2026-12-03',
            status: 'confirmed',
          },
        })
      ).status,
    ).toBe(201);

    const overRefund = await api(
      'POST',
      `/api/v1/projects/${projectAId}/payments/scopelock-adjustment`,
      {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: {
          changeRequestId: raceId2,
          direction: 'customer_refund',
          method: 'bank_transfer',
          amountPaise: 150_000_000,
          receivedAt: '2026-12-03',
          description: 'Too large refund',
          clientMutationId: 'idem-refund-too-big',
        },
      },
    );
    expect(overRefund.status).toBe(422);

    const validRefund = await api(
      'POST',
      `/api/v1/projects/${projectAId}/payments/scopelock-adjustment`,
      {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: {
          changeRequestId: raceId2,
          direction: 'customer_refund',
          method: 'upi',
          amountPaise: 6_620_000, // Exact Rs 66,200 overpayment returned!
          receivedAt: '2026-12-03',
          description: 'Refund excess after gazebo cancellation',
          clientMutationId: 'idem-refund-exact',
        },
      },
    );
    expect(validRefund.status).toBe(201);
  });

  it('executes ProfitGuard commitment consumption without double counting, expense reversal release, portfolio & strict RBAC', async () => {
    // 1. Create open commitment Rs 2,00,000 (20,000,000 paise) on Project A
    const cmtRes = await api('POST', `/api/v1/projects/${projectAId}/commitments`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        vendorName: 'Sri Venkateshwara Steels',
        category: 'steel',
        description: 'Fe550D Steel reinforcement supply commitment',
        originalCommittedPaise: 20_000_000,
      },
    });
    expect(cmtRes.status).toBe(201);
    const commitmentId = (await cmtRes.json<{ data: { commitment: { id: string } } }>()).data
      .commitment.id;

    // Post linked expense Rs 1,20,000 (12,000,000 paise) -> Actuals = 12M, Remaining Commitment = 8M (NO double counting!)
    const expRes = await api('POST', `/api/v1/projects/${projectAId}/expenses`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        expenseScope: 'project',
        category: 'steel',
        description: 'Steel Lot 1 delivery',
        paymentMethod: 'bank_transfer',
        amountPaise: 12_000_000,
        taxPaise: 0,
        expenseDate: '2026-12-03',
        paymentState: 'paid',
        commitmentId,
        confirmedByUser: true,
      },
    });
    expect(expRes.status).toBe(201);
    const expenseId = (await expRes.json<{ data: { expense: { id: string } } }>()).data.expense.id;

    const pg1 = await api('GET', `/api/v1/projects/${projectAId}/profitguard`, {
      cookie: contractorACookie,
    });
    expect(pg1.status).toBe(200);
    expect(pg1.headers.get('cache-control')).toContain('no-store');
    const pg1Json = await pg1.json<{
      data: {
        metrics: {
          actualTotalCostPaise: number;
          remainingOpenCommitmentsPaise: number;
          forecastTotalCostPaise: number;
          customerRefundableOverpaymentPaise: number;
        };
      };
    }>();
    expect(pg1Json.data.metrics.actualTotalCostPaise).toBe(12_000_000);
    expect(pg1Json.data.metrics.remainingOpenCommitmentsPaise).toBe(8_000_000);
    expect(pg1Json.data.metrics.customerRefundableOverpaymentPaise).toBe(0);

    // Reverse that linked expense -> open commitment restores cleanly back to Rs 2,00,000 (20,000,000 paise)!
    expect(
      (
        await api('POST', `/api/v1/expenses/${expenseId}/reverse`, {
          cookie: contractorACookie,
          csrf: contractorACsrf,
          body: { reason: 'Wrong GST party bill entry' },
        })
      ).status,
    ).toBe(200);

    const pg2Json = await (
      await api('GET', `/api/v1/projects/${projectAId}/profitguard`, { cookie: contractorACookie })
    ).json<{
      data: {
        metrics: {
          actualTotalCostPaise: number;
          remainingOpenCommitmentsPaise: number;
        };
      };
    }>();
    expect(pg2Json.data.metrics.actualTotalCostPaise).toBe(0);
    expect(pg2Json.data.metrics.remainingOpenCommitmentsPaise).toBe(20_000_000);

    // Portfolio rollup across projectAId & projectB2Id
    const portRes = await api('GET', '/api/v1/profitguard/portfolio', {
      cookie: contractorACookie,
    });
    expect(portRes.status).toBe(200);
    const portJson = await portRes.json<{
      data: { portfolio: { projectCount: number; totalRevisedContractPaise: number } };
    }>();
    expect(portJson.data.portfolio.projectCount).toBe(2);
    expect(portJson.data.portfolio.totalRevisedContractPaise).toBe(113_380_000);
    expect(projectB2Id).toBeTruthy();

    // STRICT SECURITY MATRIX: ProfitGuard forbidden for Customer, Supervisor, Worker, ungranted Founder, & Cross-Tenant!
    for (const deniedCookie of [
      customerACookie,
      supervisorACookie,
      workerACookie,
      founderCookie,
      contractorBCookie,
    ]) {
      const rPg = await api('GET', `/api/v1/projects/${projectAId}/profitguard`, {
        cookie: deniedCookie,
      });
      expect([403, 404]).toContain(rPg.status);
    }

    for (const roleDeniedPortCookie of [
      customerACookie,
      supervisorACookie,
      workerACookie,
      founderCookie,
    ]) {
      const rPort = await api('GET', '/api/v1/profitguard/portfolio', {
        cookie: roleDeniedPortCookie,
      });
      expect(rPort.status).toBe(403);
    }

    // Tenant B sees ONLY Tenant B's own portfolio (0 projects), NEVER Tenant A
    const tenantBPort = await api('GET', '/api/v1/profitguard/portfolio', {
      cookie: contractorBCookie,
    });
    expect(tenantBPort.status).toBe(200);
    expect(
      (await tenantBPort.json<{ data: { portfolio: { projectCount: number } } }>()).data.portfolio
        .projectCount,
    ).toBe(0);

    // Tenant B & Worker cannot access Tenant A's ScopeLock CRs
    expect(
      (
        await api('GET', `/api/v1/projects/${projectAId}/change-requests`, {
          cookie: contractorBCookie,
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await api('GET', `/api/v1/projects/${projectAId}/change-requests`, {
          cookie: workerACookie,
        })
      ).status,
    ).toBe(403);
  });

  it('separates worker advances (> earned wages) from incurred labour cost in D1, handles multi-worker non-netting, and enforces incomplete vs confirmed-zero forecast boundaries', async () => {
    // 1. Create a fresh site with NO initial estimated cost (0 -> missing baseline until confirmed)
    const siteRes = await api('POST', '/api/v1/projects', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        code: 'PG-ADV-01',
        name: 'Advance & Forecast Boundary Site',
        siteAddress: '4th Block Jayanagar',
        city: 'Bengaluru',
        estimatedCostPaise: 0,
      },
    });
    expect(siteRes.status).toBe(201);
    const siteId = (await siteRes.json<{ data: { id: string } }>()).data.id;

    // 2. Verify initial forecast is INCOMPLETE (projected profit & margin withheld!)
    const incPg = await (
      await api('GET', `/api/v1/projects/${siteId}/profitguard`, { cookie: contractorACookie })
    ).json<{
      data: {
        metrics: {
          budgetBaselineSource: string;
          forecastCompleteness: string;
          forecastTotalCostPaise: number | null;
          projectedGrossProfitPaise: number | null;
          projectedGrossMarginBps: number | null;
          warnings: Array<{ code: string }>;
        };
      };
    }>();
    expect(incPg.data.metrics.budgetBaselineSource).toBe('missing');
    expect(incPg.data.metrics.forecastCompleteness).toBe('incomplete');
    expect(incPg.data.metrics.forecastTotalCostPaise).toBeNull();
    expect(incPg.data.metrics.projectedGrossProfitPaise).toBeNull();
    expect(incPg.data.metrics.projectedGrossMarginBps).toBeNull();
    expect(incPg.data.metrics.warnings.some((w) => w.code === 'UNLINKED_BUDGET_BASELINE')).toBe(
      true,
    );

    // 3. Portfolio excludes incomplete site while reporting incompleteForecastCount cleanly
    const portInc = await (
      await api('GET', '/api/v1/profitguard/portfolio', { cookie: contractorACookie })
    ).json<{
      data: {
        portfolio: {
          projectCount: number;
          completeForecastCount: number;
          incompleteForecastCount: number;
          portfolioForecastCompleteness: string;
        };
      };
    }>();
    expect(portInc.data.portfolio.projectCount).toBe(3);
    expect(portInc.data.portfolio.incompleteForecastCount).toBeGreaterThanOrEqual(1);
    expect(portInc.data.portfolio.portfolioForecastCompleteness).toBe('partial');

    // 4. Explicitly save confirmed ZERO-cost baseline via PUT /budget -> becomes 'complete' (distinguished from unknown!)
    const zeroBudgetRes = await api('PUT', `/api/v1/projects/${siteId}/profitguard/budget`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        originalEstimatedCostPaise: 0,
        manualRemainingUncommittedPaise: null,
        minMarginWarningBps: 1000,
        varianceThresholdBps: 1000,
      },
    });
    expect(zeroBudgetRes.status).toBe(200);

    // 5. Add 2 workers (Worker 1: Rs 3,000 earned + Rs 5,000 cash advance -> Rs 3,000 incurred, Rs 5,000 outflow, Rs 2,000 unadjusted advance, Rs 0 unpaid;
    //                   Worker 2: Rs 4,000 earned + Rs 1,000 payout -> Rs 3,000 unpaid NOT netted against Worker 1!)
    const w1Res = await api('POST', '/api/v1/workers', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        displayName: 'Ramesh Advance Worker',
        tradeType: 'mason',
        assignedProjectId: siteId,
        dailyRatePaise: 150_000, // Rs 1,500/day
      },
    });
    const w2Res = await api('POST', '/api/v1/workers', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        displayName: 'Mahesh Payable Worker',
        tradeType: 'helper',
        assignedProjectId: siteId,
        dailyRatePaise: 200_000, // Rs 2,000/day
      },
    });
    expect(w1Res.status).toBe(201);
    expect(w2Res.status).toBe(201);
    const w1Id = (await w1Res.json<{ data: { worker: { id: string } } }>()).data.worker.id;
    const w2Id = (await w2Res.json<{ data: { worker: { id: string } } }>()).data.worker.id;

    // 2 days * Rs 1,500 = Rs 3,000 for Worker 1
    for (const dt of ['2026-12-01', '2026-12-02']) {
      expect(
        (
          await api('POST', `/api/v1/projects/${siteId}/attendance`, {
            cookie: contractorACookie,
            csrf: contractorACsrf,
            body: { workerId: w1Id, workDate: dt, attendanceStatus: 'present' },
          })
        ).status,
      ).toBe(201);
    }
    // Rs 5,000 cash advance for Worker 1
    expect(
      (
        await api('POST', '/api/v1/wages/entries', {
          cookie: contractorACookie,
          csrf: contractorACsrf,
          body: {
            workerId: w1Id,
            projectId: siteId,
            entryType: 'advance',
            amountPaise: 500_000,
            paymentMethod: 'cash',
            entryDate: '2026-12-02',
            clientMutationId: 'adv_stage1_mutation_001',
          },
        })
      ).status,
    ).toBe(201);

    const pgAfterAdvance = await (
      await api('GET', `/api/v1/projects/${siteId}/profitguard`, { cookie: contractorACookie })
    ).json<{
      data: {
        metrics: {
          budgetBaselineSource: string;
          forecastCompleteness: string;
          incurredLabourCostPaise: number;
          actualPaidWagesPaise: number;
          actualUnpaidWagesPaise: number;
          unadjustedWorkerAdvancesPaise: number;
          actualTotalCostPaise: number;
          actualCashOutflowPaise: number;
          warnings: Array<{ code: string }>;
        };
      };
    }>();
    expect(pgAfterAdvance.data.metrics.budgetBaselineSource).toBe('confirmed_budget');
    expect(pgAfterAdvance.data.metrics.forecastCompleteness).toBe('complete');
    expect(pgAfterAdvance.data.metrics.incurredLabourCostPaise).toBe(300_000);
    expect(pgAfterAdvance.data.metrics.actualTotalCostPaise).toBe(300_000);
    expect(pgAfterAdvance.data.metrics.actualPaidWagesPaise).toBe(500_000);
    expect(pgAfterAdvance.data.metrics.actualCashOutflowPaise).toBe(500_000);
    expect(pgAfterAdvance.data.metrics.unadjustedWorkerAdvancesPaise).toBe(200_000);
    expect(pgAfterAdvance.data.metrics.actualUnpaidWagesPaise).toBe(0);

    // Worker 2 earns Rs 4,000 (2 days @ Rs 2,000) and gets Rs 1,000 payout -> Rs 3,000 unpaid NOT netted against Worker 1!
    for (const dt of ['2026-12-01', '2026-12-02']) {
      expect(
        (
          await api('POST', `/api/v1/projects/${siteId}/attendance`, {
            cookie: contractorACookie,
            csrf: contractorACsrf,
            body: { workerId: w2Id, workDate: dt, attendanceStatus: 'present' },
          })
        ).status,
      ).toBe(201);
    }
    expect(
      (
        await api('POST', '/api/v1/wages/entries', {
          cookie: contractorACookie,
          csrf: contractorACsrf,
          body: {
            workerId: w2Id,
            projectId: siteId,
            entryType: 'payout',
            amountPaise: 100_000,
            paymentMethod: 'cash',
            entryDate: '2026-12-02',
            clientMutationId: 'w2_payout_mutation_001',
          },
        })
      ).status,
    ).toBe(201);

    const pgMultiWorker = await (
      await api('GET', `/api/v1/projects/${siteId}/profitguard`, { cookie: contractorACookie })
    ).json<{
      data: {
        metrics: {
          incurredLabourCostPaise: number;
          actualPaidWagesPaise: number;
          actualUnpaidWagesPaise: number;
          unadjustedWorkerAdvancesPaise: number;
        };
      };
    }>();
    expect(pgMultiWorker.data.metrics.incurredLabourCostPaise).toBe(700_000);
    expect(pgMultiWorker.data.metrics.actualPaidWagesPaise).toBe(600_000);
    expect(pgMultiWorker.data.metrics.actualUnpaidWagesPaise).toBe(300_000);
    expect(pgMultiWorker.data.metrics.unadjustedWorkerAdvancesPaise).toBe(200_000);

    // Worker 1 later earns Rs 2,000 more (+150k + +50k/adjustment -> Rs 5,000 total earned) without new payment -> advance collapses to 0!
    expect(
      (
        await api('POST', `/api/v1/projects/${siteId}/attendance`, {
          cookie: contractorACookie,
          csrf: contractorACsrf,
          body: { workerId: w1Id, workDate: '2026-12-03', attendanceStatus: 'present' },
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await api('POST', '/api/v1/wages/entries', {
          cookie: contractorACookie,
          csrf: contractorACsrf,
          body: {
            workerId: w1Id,
            projectId: siteId,
            entryType: 'adjustment',
            amountPaise: 50_000,
            entryDate: '2026-12-03',
            notes: 'Approved Rs 500 night bonus',
            clientMutationId: 'w1_adj_mutation_001',
          },
        })
      ).status,
    ).toBe(201);

    const pgFinal = await (
      await api('GET', `/api/v1/projects/${siteId}/profitguard`, { cookie: contractorACookie })
    ).json<{
      data: {
        metrics: {
          incurredLabourCostPaise: number;
          actualPaidWagesPaise: number;
          actualUnpaidWagesPaise: number;
          unadjustedWorkerAdvancesPaise: number;
        };
      };
    }>();
    expect(pgFinal.data.metrics.incurredLabourCostPaise).toBe(900_000); // 500k + 400k
    expect(pgFinal.data.metrics.actualPaidWagesPaise).toBe(600_000); // Unchanged cash paid
    expect(pgFinal.data.metrics.actualUnpaidWagesPaise).toBe(300_000); // Still Worker 2's unpaid 300k
    expect(pgFinal.data.metrics.unadjustedWorkerAdvancesPaise).toBe(0); // Worker 1 advance fully settled!
  });
});
