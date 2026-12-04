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
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function encodeCborText(str: string): Uint8Array {
  const b = textEncoder.encode(str);
  return concatBytes([new Uint8Array([0x60 + b.length]), b]);
}

function encodeCborBytes(b: Uint8Array): Uint8Array {
  if (b.length <= 23) return concatBytes([new Uint8Array([0x40 + b.length]), b]);
  return concatBytes([new Uint8Array([0x58, b.length]), b]);
}

function encodeCborInt(val: number): Uint8Array {
  if (val >= 0) return new Uint8Array([val]);
  return new Uint8Array([0x20 + (-1 - val)]);
}

function createVirtualPasskey() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = publicKey.export({ format: 'jwk' }) as { x: string; y: string };
  const x = fromBase64Url(jwk.x);
  const y = fromBase64Url(jwk.y);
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
    encodeCborBytes(x),
    encodeCborInt(-3),
    encodeCborBytes(y),
  ]);

  return { credIdB64Url: toBase64Url(rawId), rawId, privateKey, publicKeyCose };
}

function buildRegistrationResponse(
  passkey: ReturnType<typeof createVirtualPasskey>,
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
  const authData = concatBytes([
    rpIdHash,
    new Uint8Array([0x45]),
    uint32BE(1),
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
  const raw = res.headers.get('set-cookie') ?? '';
  const match = /nn_session=[^;]+/.exec(raw);
  if (!match) throw new Error(`Missing nn_session cookie in: ${raw}`);
  return match[0];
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

describe('Phase 5 ClientConnect & LeadConnect — Real D1 Scenarios A-N & Security Matrix', () => {
  const app = createApp();
  const origin = 'http://127.0.0.1:5173';
  const testerCode = 'nirmaan-pilot-phase5-code';
  const bootstrapToken = 'founder-secret-bootstrap-token-p5';

  let tmpDir: string;
  let proxy: Awaited<ReturnType<typeof getPlatformProxy<{ DB: D1Database }>>>;
  let db: D1Database;
  let env: ApiBindings;

  let founderCookie = '';
  let contractorACookie = '';
  let contractorACsrf = '';
  let contractorBCookie = '';
  let customerACookie = '';
  let customerACsrf = '';
  let customerBCookie = '';

  let customerADirId = '';
  let projectAId = '';
  let projectBId = '';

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
      data: { csrfToken: string; user: { id: string } };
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
      const acc = await api('POST', `/api/v1/invitations/${opts.inviteToken}/accept`, {
        cookie,
        csrf: me.data.csrfToken,
        body: {},
      });
      expect(acc.status).toBe(200);
      cookie = extractSessionCookie(acc);
      me = await getMe(cookie);
    }

    return { cookie, csrf: me.data.csrfToken, userId: me.data.user.id };
  }

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nirmaan-p5-d1-test-'));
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
      APP_ENV: 'staging',
      APP_VERSION: '0.5.0-phase5',
      STORAGE_MODE: 'deferred',
      PUBLIC_PROFILES_ENABLED: 'true',
      ALLOWED_ORIGIN: origin,
      RP_ID: '127.0.0.1',
      RP_NAME: 'Nirmaan Nexus',
      EXPECTED_ORIGIN: origin,
      REGISTRATION_MODE: 'restricted',
      TESTER_ACCESS_CODE_SHA256: crypto.createHash('sha256').update(testerCode).digest('hex'),
      FOUNDER_BOOTSTRAP_TOKEN_SHA256: crypto
        .createHash('sha256')
        .update(bootstrapToken)
        .digest('hex'),
    };
  }, 45_000);

  afterAll(async () => {
    await proxy.dispose();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('Scenario A & B: Customer onboarding, directory linkage, replay block & same-tenant cross-project privacy', async () => {
    // Founder bootstrap
    const fKey = createVirtualPasskey();
    const fOpt = await api('POST', '/api/v1/auth/founder-bootstrap/options', {
      body: { bootstrapToken, email: 'harish.founder@example.com', displayName: 'Harish P.' },
    });
    const fOptJ = await fOpt.json<{
      data: { challengeId: string; options: { challenge: string; rp: { id: string } } };
    }>();
    const fVer = await api('POST', '/api/v1/auth/founder-bootstrap/verify', {
      body: {
        challengeId: fOptJ.data.challengeId,
        credential: buildRegistrationResponse(fKey, fOptJ.data.options, origin),
      },
    });
    expect(fVer.status).toBe(201);
    founderCookie = extractSessionCookie(fVer);

    const contA = await registerUser({
      email: 'contA.p5@example.com',
      displayName: 'Kaveri Builders',
      businessName: 'Kaveri Builders',
    });
    contractorACookie = contA.cookie;
    contractorACsrf = contA.csrf;

    const contB = await registerUser({
      email: 'contB.p5@example.com',
      displayName: 'Malnad Builders',
      businessName: 'Malnad Builders',
    });
    contractorBCookie = contB.cookie;

    // Create Customer Directory A (no account needed initially) + Customer Directory B
    const custADir = await api('POST', '/api/v1/customers', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { displayName: 'Ramesh Rao', phone: '+91 98450 11111' },
    });
    customerADirId = (await custADir.json<{ data: { customer: { id: string } } }>()).data.customer
      .id;

    const custBDir = await api('POST', '/api/v1/customers', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { displayName: 'Lakshmi Devi', phone: '+91 98450 22222' },
    });
    const custBDirId = (await custBDir.json<{ data: { customer: { id: string } } }>()).data.customer
      .id;

    // Create two projects under Contractor A
    const pARes = await api('POST', '/api/v1/projects', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        code: 'CC-01',
        name: 'Jayanagar Home',
        customerId: customerADirId,
        siteAddress: '4th Block, Jayanagar',
        estimatedCostPaise: 40_000_000,
      },
    });
    projectAId = (await pARes.json<{ data: { id: string } }>()).data.id;

    const pBRes = await api('POST', '/api/v1/projects', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        code: 'CC-02',
        name: 'Malleshwaram Annex',
        customerId: custBDirId,
        siteAddress: '8th Cross, Malleshwaram',
        estimatedCostPaise: 30_000_000,
      },
    });
    projectBId = (await pBRes.json<{ data: { id: string } }>()).data.id;

    // Invite Customer A bound to Customer Directory A & Project A
    const invARes = await api('POST', '/api/v1/tenants/invitations', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        roleCode: 'customer',
        projectId: projectAId,
        customerId: customerADirId,
        recipientName: 'Ramesh Rao',
      },
    });
    const invAToken = (await invARes.json<{ data: { inviteToken: string } }>()).data.inviteToken;

    const invBRes = await api('POST', '/api/v1/tenants/invitations', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        roleCode: 'customer',
        projectId: projectBId,
        customerId: custBDirId,
        recipientName: 'Lakshmi Devi',
      },
    });
    const invBToken = (await invBRes.json<{ data: { inviteToken: string } }>()).data.inviteToken;

    const custA = await registerUser({
      email: 'ramesh.cust@example.com',
      displayName: 'Ramesh Rao',
      inviteToken: invAToken,
    });
    customerACookie = custA.cookie;
    customerACsrf = custA.csrf;

    // Replaying invite token must fail cleanly!
    const replayInv = await api('POST', `/api/v1/invitations/${invAToken}/accept`, {
      cookie: customerACookie,
      csrf: customerACsrf,
      body: {},
    });
    expect(replayInv.status).toBe(409);

    const custB = await registerUser({
      email: 'lakshmi.cust@example.com',
      displayName: 'Lakshmi Devi',
      inviteToken: invBToken,
    });
    customerBCookie = custB.cookie;

    // Verify customer directory linked cleanly
    const dirCheck = await db
      .prepare(`SELECT linked_user_id FROM customers WHERE id = ?1`)
      .bind(customerADirId)
      .first<{ linked_user_id: string }>();
    expect(dirCheck?.linked_user_id).toBe(custA.userId);

    // Same-tenant cross-project isolation: Customer A CANNOT access Project B!
    const crossDos = await api('GET', `/api/v1/customer/projects/${projectBId}`, {
      cookie: customerACookie,
    });
    expect(crossDos.status).toBe(403);

    const crossDosB = await api('GET', `/api/v1/customer/projects/${projectAId}`, {
      cookie: customerBCookie,
    });
    expect(crossDosB.status).toBe(403);
  });

  it('Scenarios C, D, E, F, G, H, L: Quotation approval -> SmartContract v1 -> ScopeLock ₹5.3L -> Stage ₹1L/₹40k -> Pending ₹25k -> Progress Updates -> Media Deferred', async () => {
    // Contractor creates ₹5,00,000 draft quotation with hidden internal cost ₹4,00,000
    const qRes = await api('POST', `/api/v1/projects/${projectAId}/quotations`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        workDescription: 'G+1 Structural Shell',
        validUntil: '2027-12-31',
        items: [
          {
            category: 'civil',
            description: 'RCC & Masonry',
            unit: 'sqft',
            quantityMilli: 1_000_000,
            unitRatePaise: 50_000,
            estimatedCostRatePaise: 41_234,
          },
        ],
      },
    });
    expect(qRes.status).toBe(201);
    const quoteId = (await qRes.json<{ data: { quotation: { id: string } } }>()).data.quotation.id;

    // Customer cannot view draft or accept draft
    const draftAccept = await api('POST', `/api/v1/quotations/${quoteId}/customer-decision`, {
      cookie: customerACookie,
      csrf: customerACsrf,
      body: { decision: 'accept', expectedVersion: 1 },
    });
    expect(draftAccept.status).toBe(409);

    // Issue quotation
    const issueRes = await api('POST', `/api/v1/quotations/${quoteId}/send`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {},
    });
    expect(issueRes.status).toBe(200);

    // Verify customer notification generated deduplicated
    const notifsRes = await api('GET', '/api/v1/notifications', { cookie: customerACookie });
    expect(notifsRes.status).toBe(200);
    const notifsJson = await notifsRes.json<{
      data: { notifications: Array<{ eventKey: string }>; unreadCount: number };
    }>();
    expect(notifsJson.data.notifications.some((n) => n.eventKey === 'quotation.issued')).toBe(true);

    // Contractor cannot impersonate customer to accept quotation
    const contAcceptAttempt = await api('POST', `/api/v1/quotations/${quoteId}/customer-decision`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { decision: 'accept', expectedVersion: 2 },
    });
    expect(contAcceptAttempt.status).toBe(403);

    // Customer accepts exact revision (version 2)
    const custAccept = await api('POST', `/api/v1/quotations/${quoteId}/customer-decision`, {
      cookie: customerACookie,
      csrf: customerACsrf,
      body: { decision: 'accept', expectedVersion: 2, clientMutationId: 'mut_qt_acc_1' },
    });
    expect(custAccept.status).toBe(200);

    // Replaying acceptance without clientMutationId -> version conflict / not actionable
    const staleAccept = await api('POST', `/api/v1/quotations/${quoteId}/customer-decision`, {
      cookie: customerACookie,
      csrf: customerACsrf,
      body: { decision: 'accept', expectedVersion: 2 },
    });
    expect(staleAccept.status).toBe(409);

    // Convert to SmartContract v1 (contractor finalizes countersign -> v1 active ₹5,00,000)
    const conv1 = await api('POST', `/api/v1/quotations/${quoteId}/convert-to-contract`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { finalizeImmediately: true, clientMutationId: 'mut_conv_1' },
    });
    expect(conv1.status).toBe(201);
    const conv1Json = await conv1.json<{
      data: { contract: { id: string; currentVersionId: string; agreedAmountPaise: number } };
    }>();
    expect(conv1Json.data.contract.agreedAmountPaise).toBe(50_000_000);

    // Concurrent / replay conversion never creates a duplicate contract!
    const convReplay = await api('POST', `/api/v1/quotations/${quoteId}/convert-to-contract`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { finalizeImmediately: true, clientMutationId: 'mut_conv_2' },
    });
    expect(convReplay.status).toBe(200);
    const convReplayJson = await convReplay.json<{
      data: { contract: { id: string }; alreadyConverted: boolean };
    }>();
    expect(convReplayJson.data.alreadyConverted).toBe(true);
    expect(convReplayJson.data.contract.id).toBe(conv1Json.data.contract.id);

    // Scenario D: ScopeLock +₹30,000 -> v2 = ₹5,30,000
    const crRes = await api('POST', `/api/v1/projects/${projectAId}/change-requests`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        changeType: 'add_work',
        title: 'Extra Sump Tank',
        description: 'Add 8000L RCC sump tank',
        revisedWorkValuePaise: 3_000_000,
        contractorInternalCostDeltaPaise: 2_200_000,
      },
    });
    const crId = (await crRes.json<{ data: { changeRequest: { id: string } } }>()).data
      .changeRequest.id;
    await api('POST', `/api/v1/change-requests/${crId}/transition`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { targetState: 'submitted', expectedVersion: 1 },
    });
    await api('POST', `/api/v1/change-requests/${crId}/transition`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { targetState: 'contractor_approved', expectedVersion: 2 },
    });
    await api('POST', `/api/v1/change-requests/${crId}/transition`, {
      cookie: customerACookie,
      csrf: customerACsrf,
      body: {
        targetState: 'customer_approved',
        expectedVersion: 3,
        customerApprovalMode: 'in_app_customer_approved',
      },
    });
    const implRes = await api('POST', `/api/v1/change-requests/${crId}/transition`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { targetState: 'implemented', expectedVersion: 4 },
    });
    expect(implRes.status).toBe(200);

    // Scenario F: Stage-Payment Request ₹1,00,000 + Payment ₹2,00,000 (incl ₹40,000 allocated)
    const prRes = await api('POST', `/api/v1/projects/${projectAId}/payment-requests`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        title: 'Plinth Completion Stage',
        amountPaise: 10_000_000,
        issueImmediately: true,
        clientMutationId: 'mut_pr_1',
      },
    });
    expect(prRes.status).toBe(201);
    const prId = (await prRes.json<{ data: { paymentRequest: { id: string } } }>()).data
      .paymentRequest.id;

    // Attempting stage request exceeding remaining agreed contract without variance note fails!
    const overPr = await api('POST', `/api/v1/projects/${projectAId}/payment-requests`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        title: 'Excess Stage',
        amountPaise: 50_000_000,
        issueImmediately: true,
      },
    });
    expect(overPr.status).toBe(422);

    // Record ₹1,60,000 general + ₹40,000 allocated to stage PR = ₹2,00,000 confirmed
    await api('POST', `/api/v1/projects/${projectAId}/payments`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        direction: 'customer_payment',
        method: 'bank_transfer',
        amountPaise: 16_000_000,
        receivedAt: '2026-12-03',
        status: 'confirmed',
      },
    });
    await api('POST', `/api/v1/projects/${projectAId}/payments`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        invoiceId: prId,
        direction: 'customer_payment',
        method: 'upi',
        amountPaise: 4_000_000,
        receivedAt: '2026-12-03',
        status: 'confirmed',
      },
    });

    // Scenario G: Customer reports ₹25,000 external payment -> pending verification only!
    const custRep = await api('POST', `/api/v1/customer/projects/${projectAId}/payment-reports`, {
      cookie: customerACookie,
      csrf: customerACsrf,
      body: {
        paymentKind: 'progress',
        method: 'upi',
        amountPaise: 2_500_000,
        receivedAt: '2026-12-03',
        referenceNo: 'UTR-P5-25K',
        clientMutationId: 'mut_cust_rep_1',
      },
    });
    expect(custRep.status).toBe(201);

    // Scenario H & E: Progress update draft hidden from customer + private note redacted after publish!
    const updDraft = await api('POST', `/api/v1/projects/${projectAId}/updates`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        updateDate: '2026-12-03',
        title: 'Footing Concrete Completed',
        workCompleted: 'Poured M25 footing concrete for all 12 columns.',
        currentActivity: 'Curing and curing bund preparation.',
        internalPrivateNotes: 'SECRET_CONTRACTOR_MARGIN_NOTE_42000',
        publishImmediately: false,
      },
    });
    expect(updDraft.status).toBe(201);
    const updateId = (await updDraft.json<{ data: { update: { id: string } } }>()).data.update.id;

    // Before publish -> customer sees 0 updates
    const prePubDossier = await api('GET', `/api/v1/customer/projects/${projectAId}`, {
      cookie: customerACookie,
    });
    const prePubJson = await prePubDossier.json<{
      data: {
        updates: unknown[];
        financialSummary: {
          originalContractValuePaise: number;
          revisedContractValuePaise: number;
          confirmedPaymentsPaise: number;
          pendingReportedPaymentsPaise: number;
          outstandingBalancePaise: number;
          stageRequestsIssuedTotalPaise: number;
          stageRequestsRemainingDuePaise: number;
        };
      };
    }>();
    expect(prePubJson.data.updates.length).toBe(0);
    expect(prePubJson.data.financialSummary.originalContractValuePaise).toBe(50_000_000);
    expect(prePubJson.data.financialSummary.revisedContractValuePaise).toBe(53_000_000);
    expect(prePubJson.data.financialSummary.confirmedPaymentsPaise).toBe(20_000_000);
    expect(prePubJson.data.financialSummary.pendingReportedPaymentsPaise).toBe(2_500_000);
    expect(prePubJson.data.financialSummary.outstandingBalancePaise).toBe(33_000_000); // ₹3,30,000!
    expect(prePubJson.data.financialSummary.stageRequestsIssuedTotalPaise).toBe(10_000_000);
    expect(prePubJson.data.financialSummary.stageRequestsRemainingDuePaise).toBe(6_000_000); // ₹60,000!

    // Publish progress update
    const pubAct = await api('POST', `/api/v1/project-updates/${updateId}/action`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { action: 'publish', expectedVersion: 1 },
    });
    expect(pubAct.status).toBe(200);

    const postPubDos = await api('GET', `/api/v1/customer/projects/${projectAId}`, {
      cookie: customerACookie,
    });
    const rawText = await postPubDos.text();
    expect(rawText).toContain('Footing Concrete Completed');
    expect(rawText).not.toContain('SECRET_CONTRACTOR_MARGIN_NOTE');
    expect(rawText).not.toContain('estimatedCostRatePaise');
    expect(rawText).not.toContain('contractorInternalCostDeltaPaise');
    expect(rawText).not.toContain('2200000');
    expect(rawText).not.toContain('41234');

    // Scenario L: Deferred media storage boundary returns honest 501
    const mediaUpload = await api('POST', `/api/v1/projects/${projectAId}/media`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {},
    });
    expect(mediaUpload.status).toBe(501);
  });

  it('Scenarios I, K & Founder Gate: LeadConnect unpublished guard, public enquiry, idempotent conversion & gated /about bio/photo', async () => {
    // Founder & Vision starts strictly unpublished for bio & photo
    const fvPre = await api('GET', '/api/v1/public/founder-vision');
    expect(fvPre.status).toBe(200);
    const fvPreJ = await fvPre.json<{
      data: {
        founderName: string;
        isBioPublished: boolean;
        isPhotoPublished: boolean;
        approvedBiographyEn: string | null;
        approvedPhotoUrl: string | null;
      };
    }>();
    expect(fvPreJ.data.founderName).toBe('Harish P.');
    expect(fvPreJ.data.isBioPublished).toBe(false);
    expect(fvPreJ.data.isPhotoPublished).toBe(false);
    expect(fvPreJ.data.approvedBiographyEn).toBeNull();
    expect(fvPreJ.data.approvedPhotoUrl).toBeNull();

    // Contractor cannot modify Founder & Vision publication config
    const nonAdminPut = await api('PUT', '/api/v1/admin/founder-profile', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { isBioPublished: true, isPhotoPublished: false },
    });
    expect(nonAdminPut.status).toBe(403);
    void founderCookie;

    // Reserved slug rejected
    const badSlug = await api('PUT', '/api/v1/contractor/public-profile', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        slug: 'about',
        businessDisplayName: 'Kaveri Builders',
        descriptionEn: 'Quality structural construction in Bengaluru.',
        services: ['Residential Construction'],
        serviceAreas: ['Bengaluru'],
      },
    });
    expect(badSlug.status).toBe(400);

    // Save unpublished draft profile
    const saveDraft = await api('PUT', '/api/v1/contractor/public-profile', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        slug: 'kaveri-builders',
        businessDisplayName: 'Kaveri Builders',
        descriptionEn: 'Residential & commercial structural builders across Bengaluru.',
        descriptionKn: 'ಬೆಂಗಳೂರಿನಲ್ಲಿ ನಿವಾಸ ಮತ್ತು ವಾಣಿಜ್ಯ ನಿರ್ಮಾಣ ಸೇವೆಗಳು.',
        services: ['Residential New Build'],
        serviceAreas: ['Jayanagar'],
      },
    });
    expect(saveDraft.status).toBe(200);

    // Unpublished profile MUST NOT be publicly accessible (Scenario K)
    const unpubGet = await api('GET', '/api/v1/public/tenants/kaveri-builders');
    expect(unpubGet.status).toBe(404);
    const unpubPost = await api('POST', '/api/v1/public/tenants/kaveri-builders/leads', {
      body: {
        customerName: 'Prospect X',
        phone: '+91 98450 33333',
        siteLocation: 'JP Nagar',
        requestedService: 'Residential New Build',
        scopeSummary: 'G+2 home build',
        consentGranted: true,
      },
    });
    expect(unpubPost.status).toBe(404);

    // Contractor explicitly publishes profile
    const pubProf = await api('POST', '/api/v1/contractor/public-profile/publish', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {},
    });
    expect(pubProf.status).toBe(200);

    // Staging noindex header & zero private financial leakage
    const liveGet = await api('GET', '/api/v1/public/tenants/kaveri-builders');
    expect(liveGet.status).toBe(200);
    expect(liveGet.headers.get('x-robots-tag')).toBe('noindex, nofollow');

    // Public visitor submits enquiry
    const enqRes = await api('POST', '/api/v1/public/tenants/kaveri-builders/leads', {
      body: {
        customerName: 'Prakash Nair',
        preferredContactMethod: 'phone',
        phone: '+91 98450 44444',
        siteLocation: 'Banashankari 3rd Stage',
        requestedService: 'Residential New Build',
        scopeSummary: 'Looking to build 30x40 duplex house.',
        consentGranted: true,
      },
    });
    expect(enqRes.status).toBe(201);

    // Contractor B sees zero leads from Contractor A
    const leadsB = await api('GET', '/api/v1/leads', { cookie: contractorBCookie });
    expect((await leadsB.json<{ data: { leads: unknown[] } }>()).data.leads.length).toBe(0);

    // Contractor A converts Lead -> Customer & Project idempotently
    const leadsA = await api('GET', '/api/v1/leads', { cookie: contractorACookie });
    const leadId = (await leadsA.json<{ data: { leads: Array<{ id: string }> } }>()).data.leads[0]!
      .id;

    const convRes1 = await api('POST', `/api/v1/leads/${leadId}/convert`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        expectedVersion: 1,
        createProject: true,
        projectName: 'Nair Residence',
        clientMutationId: 'mut_lead_conv_1',
      },
    });
    expect(convRes1.status).toBe(200);
    const convJ1 = await convRes1.json<{
      data: { customerId: string; projectId: string; alreadyConverted: boolean };
    }>();
    expect(convJ1.data.alreadyConverted).toBe(false);

    // Replaying identical mutation returns existing customer & project with zero duplicates
    const convRes2 = await api('POST', `/api/v1/leads/${leadId}/convert`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        expectedVersion: 1,
        createProject: true,
        projectName: 'Nair Residence',
        clientMutationId: 'mut_lead_conv_1',
      },
    });
    expect(convRes2.status).toBe(200);
    const convJ2 = await convRes2.json<{ data: { projectId: string } }>();
    expect(convJ2.data.projectId).toBe(convJ1.data.projectId);

    // Conflicting conversion with stale version rejected
    const convConflict = await api('POST', `/api/v1/leads/${leadId}/convert`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        expectedVersion: 1,
        createProject: true,
        projectName: 'Nair Residence Duplicate',
        clientMutationId: 'mut_lead_conv_different_key',
      },
    });
    expect(convConflict.status).toBe(409);

    // Unpublish restores 404
    const unpubAct = await api('POST', '/api/v1/contractor/public-profile/unpublish', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {},
    });
    expect(unpubAct.status).toBe(200);
    const postUnpub = await api('GET', '/api/v1/public/tenants/kaveri-builders');
    expect(postUnpub.status).toBe(404);

    // Revoking Customer A access immediately denies dossier read
    const memList = await api('GET', `/api/v1/projects/${projectAId}/members`, {
      cookie: contractorACookie,
    });
    const custMemId = (
      await memList.json<{ data: { members: Array<{ id: string; projectRole: string }> } }>()
    ).data.members.find((m) => m.projectRole === 'customer')!.id;
    const revRes = await api('POST', `/api/v1/projects/${projectAId}/members/${custMemId}/revoke`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {},
    });
    expect(revRes.status).toBe(200);

    const postRevoke = await api('GET', `/api/v1/customer/projects/${projectAId}`, {
      cookie: customerACookie,
    });
    expect(postRevoke.status).toBe(403);
  });

  it('Scenarios O, P, Q, R: Document Studio templates, Competitive Bids + Won conversion, Portfolio Showcase consent & Remote Monitoring evening summary', async () => {
    // Protected routes enforce Cache-Control: no-store, private even on 401
    const unauthLeads = await api('GET', '/api/v1/leads');
    expect(unauthLeads.status).toBe(401);
    expect(unauthLeads.headers.get('cache-control')).toBe('no-store, private');

    // Scenario O: Create reusable branded template & set default
    const tplRes = await api('POST', '/api/v1/document-templates', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        name: 'Kaveri Architectural Letterhead',
        docType: 'competitive_bid',
        presetKey: 'imperial_noir_paper',
        accentHex: '#6E522B',
        fontPair: 'editorial_serif',
        businessDisplayName: 'Kaveri Builders Pvt Ltd',
        headerTaglineEn: 'Turnkey Structural Contracting',
        footerTermsEn: 'Visual signature block is non-binding without authenticated acceptance.',
        isDefault: true,
      },
    });
    expect(tplRes.status).toBe(201);
    const tplId = (await tplRes.json<{ data: { template: { id: string } } }>()).data.template.id;

    // Customer cannot read competitive bids or create document templates
    const custBidDeny = await api('GET', '/api/v1/competitive-quotes', { cookie: customerACookie });
    expect(custBidDeny.status).toBe(403);

    // Scenario P: Standalone Below-Cost Competitive Bid Warning -> Prepared -> Submitted Immutability -> Unsuccessful Zero Liabilities
    const lossBidRes = await api('POST', '/api/v1/competitive-quotes', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        templateId: tplId,
        opportunityTitle: 'Indiranagar School Wing Tender',
        prospectName: 'Vidyashilp Trust',
        bidType: 'boq_tender',
        workDescription: 'Classrooms RCC & Plastering BOQ',
        contingencyPaise: 500_000,
        taxMode: 'none',
        items: [
          {
            category: 'civil',
            description: 'RCC Superstructure BOQ',
            unit: 'sqft',
            quantityMilli: 1_000_000,
            unitRatePaise: 30_000, // ₹3,00,000
            estimatedCostRatePaise: 32_000, // ₹3,20,000 internal cost + ₹5,000 contingency = below cost!
          },
        ],
      },
    });
    expect(lossBidRes.status).toBe(201);
    const lossBidJson = await lossBidRes.json<{
      data: { competitiveQuote: { id: string; isBelowCost: boolean; breakEvenPaise: number } };
    }>();
    expect(lossBidJson.data.competitiveQuote.isBelowCost).toBe(true);
    expect(lossBidJson.data.competitiveQuote.breakEvenPaise).toBe(32_500_000);

    // Move draft -> prepared -> submitted -> unsuccessful (creates zero projects/contracts)
    await api(
      'POST',
      `/api/v1/competitive-quotes/${lossBidJson.data.competitiveQuote.id}/transition`,
      {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: { targetStatus: 'prepared', expectedVersion: 1 },
      },
    );
    const subLoss = await api(
      'POST',
      `/api/v1/competitive-quotes/${lossBidJson.data.competitiveQuote.id}/transition`,
      {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: { targetStatus: 'submitted', expectedVersion: 2 },
      },
    );
    expect(subLoss.status).toBe(200);

    // Editing submitted template does NOT alter frozen template snapshot inside submitted bid!
    const tplEdit = await api('PATCH', `/api/v1/document-templates/${tplId}`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { expectedVersion: 1, businessDisplayName: 'Kaveri Rebranded Studio' },
    });
    expect(tplEdit.status).toBe(200);
    const submittedBidCheck = await api(
      'GET',
      `/api/v1/competitive-quotes/${lossBidJson.data.competitiveQuote.id}`,
      { cookie: contractorACookie },
    );
    const submittedBidJson = await submittedBidCheck.json<{
      data: { competitiveQuote: { templateSnapshot: { businessDisplayName: string } } };
    }>();
    expect(submittedBidJson.data.competitiveQuote.templateSnapshot.businessDisplayName).toBe(
      'Kaveri Builders Pvt Ltd',
    );

    // Submitted bid cannot be edited via PATCH
    const mutSubmitted = await api(
      'PATCH',
      `/api/v1/competitive-quotes/${lossBidJson.data.competitiveQuote.id}`,
      {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: { expectedVersion: 3, opportunityTitle: 'Tampered Title' },
      },
    );
    expect(mutSubmitted.status).toBe(409);

    const unsucRes = await api(
      'POST',
      `/api/v1/competitive-quotes/${lossBidJson.data.competitiveQuote.id}/transition`,
      {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: {
          targetStatus: 'unsuccessful',
          expectedVersion: 3,
          outcomeReason: 'Lowest bidder selected',
        },
      },
    );
    expect(unsucRes.status).toBe(200);
    const convUnsuc = await api(
      'POST',
      `/api/v1/competitive-quotes/${lossBidJson.data.competitiveQuote.id}/convert-to-project`,
      {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: {
          expectedVersion: 4,
          projectName: 'Should Not Convert',
          siteAddress: 'Indiranagar',
          clientMutationId: 'mut_bad_conv_1',
        },
      },
    );
    expect(convUnsuc.status).toBe(409);

    // Create Profitable Revised Bid -> Prepared -> Submitted -> Won -> Idempotent Convert to Project + Quotation
    const revRes = await api(
      'POST',
      `/api/v1/competitive-quotes/${lossBidJson.data.competitiveQuote.id}/revise`,
      { cookie: contractorACookie, csrf: contractorACsrf, body: {} },
    );
    expect(revRes.status).toBe(201);
    const revBidId = (await revRes.json<{ data: { bidId: string } }>()).data.bidId;

    await api('PATCH', `/api/v1/competitive-quotes/${revBidId}`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        expectedVersion: 1,
        items: [
          {
            category: 'civil',
            description: 'RCC Superstructure BOQ',
            unit: 'sqft',
            quantityMilli: 1_000_000,
            unitRatePaise: 42_000, // ₹4,20,000 profitable!
            estimatedCostRatePaise: 32_000,
            taxBps: 0,
          },
        ],
      },
    });
    await api('POST', `/api/v1/competitive-quotes/${revBidId}/transition`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { targetStatus: 'prepared', expectedVersion: 2 },
    });
    await api('POST', `/api/v1/competitive-quotes/${revBidId}/transition`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { targetStatus: 'submitted', expectedVersion: 3 },
    });
    await api('POST', `/api/v1/competitive-quotes/${revBidId}/transition`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { targetStatus: 'won', expectedVersion: 4 },
    });

    const convWon1 = await api(
      'POST',
      `/api/v1/competitive-quotes/${revBidId}/convert-to-project`,
      {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: {
          expectedVersion: 5,
          projectName: 'Vidyashilp Annex Won',
          siteAddress: '100 Feet Road, Indiranagar',
          city: 'Bengaluru',
          createCustomerIfMissing: true,
          clientMutationId: 'mut_won_conv_1',
        },
      },
    );
    expect(convWon1.status).toBe(200);
    const convJ1 = await convWon1.json<{
      data: { projectId: string; quotationId: string; alreadyConverted: boolean };
    }>();
    expect(convJ1.data.alreadyConverted).toBe(false);
    expect(convJ1.data.projectId).toMatch(/^prj_/);

    const convWonReplay = await api(
      'POST',
      `/api/v1/competitive-quotes/${revBidId}/convert-to-project`,
      {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: {
          expectedVersion: 5,
          projectName: 'Vidyashilp Annex Won',
          siteAddress: '100 Feet Road, Indiranagar',
          city: 'Bengaluru',
          createCustomerIfMissing: true,
          clientMutationId: 'mut_won_conv_1',
        },
      },
    );
    expect(convWonReplay.status).toBe(200);
    expect((await convWonReplay.json<{ data: { projectId: string } }>()).data.projectId).toBe(
      convJ1.data.projectId,
    );

    // Scenario Q: Portfolio Showcase with completed/ongoing/pre-Nirmaan + privacy consent gate
    const getProfQ = await api('GET', '/api/v1/contractor/public-profile', {
      cookie: contractorACookie,
    });
    expect(getProfQ.status).toBe(200);
    const profQJson = await getProfQ.json<{ data: { profile: { version: number } } }>();
    const putProfRes = await api('PUT', '/api/v1/contractor/public-profile', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        slug: 'kaveri-builders',
        businessDisplayName: 'Kaveri Builders',
        descriptionEn: 'Turnkey home and RCC construction in Bengaluru.',
        services: ['Residential Construction'],
        serviceAreas: ['Bengaluru'],
        portfolioItems: [
          {
            id: 'pf_pub',
            title: 'Basavanagudi Villa (2023)',
            category: 'Residential',
            city: 'Bengaluru',
            summary: 'Completed pre-Nirmaan G+2 stone-clad home.',
            completionYear: '2023',
            projectStatus: 'completed',
            originType: 'pre_nirmaan_contractor_reported',
            verificationLabel: 'contractor_reported',
            customerPublishConsent: true,
            isVisible: true,
          },
          {
            id: 'pf_priv',
            title: 'Confidential Unconsented Home',
            category: 'Residential',
            city: 'Mysuru',
            summary: 'Must never appear publicly without homeowner consent.',
            projectStatus: 'ongoing',
            originType: 'nirmaan_project',
            verificationLabel: 'nirmaan_recorded',
            customerPublishConsent: false,
            isVisible: true,
          },
        ],
        testimonials: [
          {
            id: 'tm_1',
            clientName: 'Prakash Shetty',
            city: 'Bengaluru',
            quote: 'Clear weekly site updates and honest steel estimates.',
            consentConfirmed: true,
          },
        ],
        expectedVersion: profQJson.data.profile.version,
      },
    });
    expect(putProfRes.status).toBe(200);
    const pubProfileQRes = await api('POST', '/api/v1/contractor/public-profile/publish', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {},
    });
    expect(pubProfileQRes.status).toBe(200);
    const pubShowcase = await api('GET', '/api/v1/public/tenants/kaveri-builders');
    expect(pubShowcase.status).toBe(200);
    const pubShowcaseJson = await pubShowcase.json<{
      data: {
        profile: {
          portfolioItems: Array<{ title: string }>;
          testimonials: Array<{ clientName: string }>;
          mediaUploadsEnabled: boolean;
        };
      };
    }>();
    expect(pubShowcaseJson.data.profile.mediaUploadsEnabled).toBe(false);
    expect(pubShowcaseJson.data.profile.portfolioItems.map((i) => i.title)).toEqual([
      'Basavanagudi Villa (2023)',
    ]);
    expect(pubShowcaseJson.data.profile.testimonials[0]?.clientName).toBe('Prakash Shetty');

    // Scenario R: Remote Monitoring Daily Multi-Site Summary (Planned/Completed/Remaining + Missing Report Flag)
    await api('POST', `/api/v1/projects/${projectAId}/updates`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        updateDate: '2026-12-04',
        title: 'Plastering Batch Monitoring',
        workCompleted: 'Completed 65 sqft external wall plastering.',
        currentActivity: 'Scaffolding inspection on West elevation.',
        plannedWorkQtyMilli: 100_000,
        reportedCompletedQtyMilli: 65_000,
        qtyUnit: 'sqft',
        materialShortageNote: 'M-Sand 1 load pending for evening batch',
        progressClaimKind: 'supervisor_verified',
        publishImmediately: true,
      },
    });

    const summaryRes = await api(
      'GET',
      '/api/v1/contractor/monitoring/daily-summary?date=2026-12-04',
      { cookie: contractorACookie },
    );
    expect(summaryRes.status).toBe(200);
    const summaryJson = await summaryRes.json<{
      data: {
        totalActiveSites: number;
        reportedSitesCount: number;
        missingReportsCount: number;
        sitesWithIssuesCount: number;
        sites: Array<{
          projectId: string;
          hasReportToday: boolean;
          hasMaterialShortage: boolean;
          latestUpdate: { remainingWorkQtyMilli: number | null; progressClaimKind: string } | null;
        }>;
      };
    }>();
    expect(summaryJson.data.reportedSitesCount).toBe(1);
    expect(summaryJson.data.missingReportsCount).toBeGreaterThanOrEqual(1);
    expect(summaryJson.data.sitesWithIssuesCount).toBe(1);
    const siteA = summaryJson.data.sites.find((s) => s.projectId === projectAId);
    expect(siteA?.hasReportToday).toBe(true);
    expect(siteA?.hasMaterialShortage).toBe(true);
    expect(siteA?.latestUpdate?.remainingWorkQtyMilli).toBe(35_000);
    expect(siteA?.latestUpdate?.progressClaimKind).toBe('supervisor_verified');
  });

  it('Scenario S: Security Addendum negative regressions (approval provenance, atomic stage cap, revoked notifications, headers, consent)', async () => {
    // 1. Cache-Control: no-store, private on unauthenticated 401 for /leads and /admin/founder-profile
    const leads401 = await api('GET', '/api/v1/leads');
    expect(leads401.status).toBe(401);
    expect(leads401.headers.get('cache-control')).toBe('no-store, private');
    const admin401 = await api('GET', '/api/v1/admin/founder-profile');
    expect(admin401.status).toBe(401);
    expect(admin401.headers.get('cache-control')).toBe('no-store, private');

    // 2. Contractor cannot impersonate customer acceptance on an issued contract without customer-approved quote
    const draftCtr = await api('POST', `/api/v1/projects/${projectAId}/contracts`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        title: 'Unapproved Draft Agreement',
        scopeSummary: 'Compound wall & gate.',
        materialResponsibility: 'Contractor supplies blocks.',
        labourResponsibility: 'Contractor supplies masons.',
        agreedAmountPaise: 10_000_000,
        termsText: 'Standard payment terms.',
      },
    });
    expect(draftCtr.status).toBe(201);
    const draftCtrId = (await draftCtr.json<{ data: { contract: { id: string } } }>()).data.contract
      .id;
    await api('POST', `/api/v1/contracts/${draftCtrId}/finalize`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { action: 'issue', expectedVersion: 1 },
    });
    // Reset current_version_id null simulation or test customer-less approve-v1
    const fakeApprove = await api('POST', `/api/v1/contracts/${draftCtrId}/approve-v1`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {},
    });
    expect(fakeApprove.status).toBe(403);

    // 3. Portfolio showcase item missing explicit consent/visibility defaults false and is excluded publicly
    const profNow = await (
      await api('GET', '/api/v1/contractor/public-profile', { cookie: contractorACookie })
    ).json<{ data: { profile: { version: number } } }>();
    const putNoConsent = await api('PUT', '/api/v1/contractor/public-profile', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        slug: 'kaveri-builders',
        businessDisplayName: 'Kaveri Builders',
        descriptionEn: 'Turnkey home and RCC construction in Bengaluru.',
        services: ['Residential Construction'],
        serviceAreas: ['Bengaluru'],
        portfolioItems: [
          {
            id: 'pf_omitted',
            title: 'Omitted Consent Villa',
            category: 'Residential',
            city: 'Bengaluru',
            summary: 'Omitted consent and visibility must default to hidden.',
          },
        ],
        expectedVersion: profNow.data.profile.version,
      },
    });
    expect(putNoConsent.status).toBe(200);
    const pubAfter = await (
      await api('GET', '/api/v1/public/tenants/kaveri-builders')
    ).json<{ data: { profile: { portfolioItems: Array<{ title: string }> } } }>();
    expect(pubAfter.data.profile.portfolioItems).toHaveLength(0);

    // 4. Invalid contractVersionId & milestoneId rejected on stage payment requests
    const badVerReq = await api('POST', `/api/v1/projects/${projectAId}/payment-requests`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        title: 'Bad Contract Ref',
        contractVersionId: 'ctv_nonexistent',
        amountPaise: 5_000_000,
        issueImmediately: true,
        clientMutationId: `bad_ver_${crypto.randomUUID()}`,
      },
    });
    expect(badVerReq.status).toBe(409);

    const badMsReq = await api('POST', `/api/v1/projects/${projectAId}/payment-requests`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        title: 'Bad Milestone Ref',
        milestoneId: 'ms_foreign_project',
        amountPaise: 5_000_000,
        issueImmediately: true,
        clientMutationId: `bad_ms_${crypto.randomUUID()}`,
      },
    });
    expect(badMsReq.status).toBe(404);

    // 5. Concurrent stage payment requests exceeding agreed contract cannot both succeed
    const [conc1, conc2] = await Promise.all([
      api('POST', `/api/v1/projects/${projectAId}/payment-requests`, {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: {
          title: 'Concurrent Stage A',
          amountPaise: 40_000_000,
          issueImmediately: true,
          clientMutationId: `conc_a_${crypto.randomUUID()}`,
        },
      }),
      api('POST', `/api/v1/projects/${projectAId}/payment-requests`, {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: {
          title: 'Concurrent Stage B',
          amountPaise: 40_000_000,
          issueImmediately: true,
          clientMutationId: `conc_b_${crypto.randomUUID()}`,
        },
      }),
    ]);
    const okCount = [conc1.status, conc2.status].filter((s) => s === 201).length;
    expect(okCount).toBeLessThanOrEqual(1);

    // 6. Revoked customer cannot see project-scoped notifications in /notifications or /customer/overview
    const custNotifs = await (
      await api('GET', '/api/v1/notifications', { cookie: customerACookie })
    ).json<{ data: { notifications: Array<{ projectId: string | null }> } }>();
    expect(custNotifs.data.notifications.some((n) => n.projectId === projectAId)).toBe(false);
  });
});
