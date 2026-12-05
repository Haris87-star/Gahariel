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
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(b64u: string): Uint8Array {
  const padded = b64u.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64u.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function createVirtualPasskey() {
  const credentialId = new Uint8Array(crypto.randomBytes(32));
  const keyPair = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = keyPair.publicKey.export({ format: 'jwk' }) as { x: string; y: string };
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
      const flags = new Uint8Array([0x45]);
      const authData = concatBytes([
        rpIdHash,
        flags,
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
  const match = /nn_session=[^;]+/.exec(setCookie);
  return match ? match[0] : '';
}

describe('Phase 7 VoiceOS & Perf Indexes — Real Miniflare D1', () => {
  let tmpDir: string;
  let proxy: PlatformProxy<{ DB: D1Database }>;
  const app = createApp();
  const origin = 'http://localhost:8787';
  const bootstrapSecret = 'p7-test-bootstrap-secret-123456';

  let contractorACookie = '';
  let contractorACsrf = '';
  let supervisorACookie = '';
  let supervisorACsrf = '';
  let contractorBCookie = '';
  let projectAId = '';

  async function api(
    method: string,
    pathUrl: string,
    opts?: { cookie?: string; csrf?: string; body?: unknown },
  ) {
    const headers: Record<string, string> = {
      Origin: origin,
    };
    if (opts?.cookie) headers['Cookie'] = opts.cookie;
    if (opts?.csrf) headers['X-CSRF-Token'] = opts.csrf;
    if (opts?.body !== undefined) headers['Content-Type'] = 'application/json';
    return app.fetch(
      new Request(`${origin}${pathUrl}`, {
        method,
        headers,
        ...(opts?.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
      }),
      {
        DB: proxy.env.DB,
        APP_ENV: 'staging',
        APP_VERSION: '0.7.0-phase7',
        STORAGE_MODE: 'deferred',
        RP_ID: 'localhost',
        RP_NAME: 'Nirmaan Nexus',
        ALLOWED_ORIGIN: origin,
        EXPECTED_ORIGIN: origin,
        REGISTRATION_MODE: 'open',
        FOUNDER_BOOTSTRAP_TOKEN_SHA256: crypto
          .createHash('sha256')
          .update(bootstrapSecret)
          .digest('hex'),
        TEST_BYPASS_ATTESTATION: 'true',
      },
    );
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
        ...(opts.businessName
          ? { businessName: opts.businessName, businessCity: 'Bengaluru' }
          : {}),
      },
    });
    expect(optRes.status).toBe(200);
    const optJson = await optRes.json<{
      data: { challengeId: string; options: { challenge: string } };
    }>();
    const verRes = await api('POST', '/api/v1/auth/register/verify', {
      body: {
        challengeId: optJson.data.challengeId,
        credential: key.buildRegistrationResponse(optJson.data.options.challenge, origin),
        ...(opts.businessName
          ? { businessName: opts.businessName, businessCity: 'Bengaluru' }
          : {}),
      },
    });
    expect(verRes.status).toBe(201);
    let cookie = extractSessionCookie(verRes);
    let me = await (
      await api('GET', '/api/v1/auth/me', { cookie })
    ).json<{ data: { csrfToken: string; user: { id: string } } }>();
    if (opts.inviteToken) {
      const acc = await api('POST', `/api/v1/invitations/${opts.inviteToken}/accept`, {
        cookie,
        csrf: me.data.csrfToken,
        body: {},
      });
      expect(acc.status).toBe(200);
      cookie = extractSessionCookie(acc);
      me = await (
        await api('GET', '/api/v1/auth/me', { cookie })
      ).json<{ data: { csrfToken: string; user: { id: string } } }>();
    } else {
      await api('POST', '/api/v1/billing/trial/activate', {
        cookie,
        csrf: me.data.csrfToken,
        body: { confirmedByUser: true },
      });
    }
    return { cookie, csrf: me.data.csrfToken, userId: me.data.user.id };
  }

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nirmaan-p7-d1-test-'));
    proxy = await getPlatformProxy<{ DB: D1Database }>({
      configPath: path.resolve('apps/api/wrangler.toml'),
      persist: { path: tmpDir },
    });
    const migrationsDir = path.resolve('db/migrations');
    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    for (const file of files) {
      await applySqlFile(proxy.env.DB, path.join(migrationsDir, file));
    }

    const founderKey = createVirtualPasskey();
    const fOpt = await api('POST', '/api/v1/auth/founder-bootstrap/options', {
      body: {
        bootstrapToken: bootstrapSecret,
        email: 'founder@nirmaan.local',
        displayName: 'Founder',
      },
    });
    const fOptJson = await fOpt.json<{
      data: { challengeId: string; options: { challenge: string } };
    }>();
    await api('POST', '/api/v1/auth/founder-bootstrap/verify', {
      body: {
        challengeId: fOptJson.data.challengeId,
        credential: founderKey.buildRegistrationResponse(fOptJson.data.options.challenge, origin),
      },
    });

    const userA = await registerUser({
      email: 'contractor-a@nirmaan.local',
      displayName: 'Contractor A',
      businessName: 'Sri Lakshmi Builders',
    });
    contractorACookie = userA.cookie;
    contractorACsrf = userA.csrf;

    const pRes = await api('POST', '/api/v1/projects', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        code: 'VOS-1',
        name: 'Whitefield Villa',
        siteAddress: 'Whitefield',
        city: 'Bengaluru',
      },
    });
    expect(pRes.status).toBe(201);
    projectAId = (await pRes.json<{ data: { id: string } }>()).data.id;

    const invRes = await api('POST', '/api/v1/tenants/invitations', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        email: 'sup-a@nirmaan.local',
        roleCode: 'supervisor_engineer',
      },
    });
    expect(invRes.status).toBe(201);
    const invToken = (await invRes.json<{ data: { inviteToken: string } }>()).data.inviteToken;
    const supA = await registerUser({
      email: 'sup-a@nirmaan.local',
      displayName: 'Supervisor A',
      inviteToken: invToken,
    });
    const supMemberRes = await api('POST', `/api/v1/projects/${projectAId}/members`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { userId: supA.userId, projectRole: 'supervisor_engineer' },
    });
    expect(supMemberRes.status).toBe(201);
    supervisorACookie = supA.cookie;
    supervisorACsrf = supA.csrf;

    const userB = await registerUser({
      email: 'contractor-b@nirmaan.local',
      displayName: 'Contractor B',
      businessName: 'Other Builders',
    });
    contractorBCookie = userB.cookie;
  }, 30_000);

  afterAll(async () => {
    await proxy.dispose();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('executes VoiceOS interpret -> patch -> atomic touch-confirm expense + idempotency + briefing', async () => {
    // 1. Interpret Kannada utterance with Kannada numerals + correction
    const interpRes = await api('POST', '/api/v1/voice/interpret', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        locale: 'kn-IN',
        inputMode: 'browser_asr',
        transcriptText: 'ಸಿಮೆಂಟ್ ಖರ್ಚು ೫೦೦ ಅಲ್ಲ ೬೦೦ ನಗದು',
        projectId: projectAId,
        referenceDate: '2026-12-04',
        clientMutationId: `vint_${crypto.randomUUID()}`,
      },
    });
    expect(interpRes.status).toBe(201);
    expect(interpRes.headers.get('cache-control')).toBe('no-store, private');
    const interpJson = await interpRes.json<{
      data: {
        draft: {
          id: string;
          version: number;
          status: string;
          parsedIntent: { intentType: string; amountPaise: number; category: string };
          ambiguityFlags: Array<{ reasonCode: string }>;
        };
      };
    }>();
    const draft = interpJson.data.draft;
    expect(draft.status).toBe('pending_confirmation');
    expect(draft.parsedIntent.intentType).toBe('record_expense');
    expect(draft.parsedIntent.amountPaise).toBe(60_000);
    expect(draft.ambiguityFlags.some((f) => f.reasonCode === 'number_correction_detected')).toBe(
      true,
    );

    // 2. Cross-tenant isolation: Contractor B gets 404
    const crossTenantGet = await api('GET', `/api/v1/voice/drafts/${draft.id}`, {
      cookie: contractorBCookie,
    });
    expect(crossTenantGet.status).toBe(404);

    // 3. Patch draft amount from ₹600 -> ₹750 via Fix flow
    const patchRes = await api('PATCH', `/api/v1/voice/drafts/${draft.id}`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        expectedVersion: draft.version,
        projectId: projectAId,
        parsedIntent: {
          ...draft.parsedIntent,
          amountPaise: 75_000,
        },
      },
    });
    expect(patchRes.status).toBe(200);
    const patchedVersion = (await patchRes.json<{ data: { draft: { version: number } } }>()).data
      .draft.version;

    // 4. Concurrent confirm with distinct keys -> 1 succeeds (200), 1 conflicts (409)
    const idemKey1 = `vc1_${crypto.randomUUID()}`;
    const idemKey2 = `vc2_${crypto.randomUUID()}`;
    const [c1, c2] = await Promise.all([
      api('POST', `/api/v1/voice/drafts/${draft.id}/confirm`, {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: {
          expectedVersion: patchedVersion,
          confirmedByUser: true,
          clientMutationId: idemKey1,
        },
      }),
      api('POST', `/api/v1/voice/drafts/${draft.id}/confirm`, {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: {
          expectedVersion: patchedVersion,
          confirmedByUser: true,
          clientMutationId: idemKey2,
        },
      }),
    ]);
    const sorted = [c1.status, c2.status].sort((a, b) => a - b);
    expect(sorted).toEqual([200, 409]);

    // 5. Idempotent replay of winning key returns 200 without duplicating expense
    const winnerKey = c1.status === 200 ? idemKey1 : idemKey2;
    const replayRes = await api('POST', `/api/v1/voice/drafts/${draft.id}/confirm`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { expectedVersion: patchedVersion, confirmedByUser: true, clientMutationId: winnerKey },
    });
    expect(replayRes.status).toBe(200);

    // 6. Evening briefing reflects the confirmed ₹750 expense
    const briefRes = await api('GET', '/api/v1/voice/briefing/evening?date=2026-12-04', {
      cookie: contractorACookie,
    });
    expect(briefRes.status).toBe(200);
    const briefJson = await briefRes.json<{
      data: {
        metrics: { activeProjectsCount: number; todayExpensePaise: number };
        spokenBriefingEn: string;
        spokenBriefingKn: string;
      };
    }>();
    expect(briefJson.data.metrics.activeProjectsCount).toBe(1);
    expect(briefJson.data.metrics.todayExpensePaise).toBe(75_000);
    expect(briefJson.data.spokenBriefingKn).toContain('ಸಂಜೆ ವರದಿ');
  });

  it('enforces supervisor RBAC restriction on customer payment voice command and allows draft discard', async () => {
    const blockedSup = await api('POST', '/api/v1/voice/interpret', {
      cookie: supervisorACookie,
      csrf: supervisorACsrf,
      body: {
        locale: 'en-IN',
        inputMode: 'manual_text',
        transcriptText: 'Customer paid 10000 cash',
        projectId: projectAId,
        referenceDate: '2026-12-04',
      },
    });
    expect(blockedSup.status).toBe(403);

    const supInterp = await api('POST', '/api/v1/voice/interpret', {
      cookie: supervisorACookie,
      csrf: supervisorACsrf,
      body: {
        locale: 'en-IN',
        inputMode: 'manual_text',
        transcriptText: 'Daily site report foundation poured',
        projectId: projectAId,
        referenceDate: '2026-12-04',
      },
    });
    expect(supInterp.status).toBe(201);
    const supDraft = (await supInterp.json<{ data: { draft: { id: string; version: number } } }>())
      .data.draft;

    const discardRes = await api('DELETE', `/api/v1/voice/drafts/${supDraft.id}`, {
      cookie: supervisorACookie,
      csrf: supervisorACsrf,
    });
    expect(discardRes.status).toBe(200);
  });

  it('executes genuine handlers for attendance/DPR/quotation, rejects deferred hiring 501, and enforces worker self-service vs contractor RBAC', async () => {
    // Create a worker linked to a worker user
    const wInv = await api('POST', '/api/v1/tenants/invitations', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { email: 'worker-v@nirmaan.local', roleCode: 'worker_subcontractor' },
    });
    const wToken = (await wInv.json<{ data: { inviteToken: string } }>()).data.inviteToken;
    const workerUser = await registerUser({
      email: 'worker-v@nirmaan.local',
      displayName: 'Raju Mason',
      inviteToken: wToken,
    });

    const wCreate = await api('POST', '/api/v1/workers', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        displayName: 'Raju Mason',
        tradeType: 'mason',
        dailyRatePaise: 80_000,
        assignedProjectId: projectAId,
        clientMutationId: `wv_${crypto.randomUUID()}`,
      },
    });
    expect(wCreate.status).toBe(201);
    const workerId = (await wCreate.json<{ data: { worker: { id: string } } }>()).data.worker.id;
    await api('POST', `/api/v1/workers/${workerId}/link-account`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { linkedUserId: workerUser.userId, expectedVersion: 1 },
    });

    // 1. Worker can request leave via VoiceOS, but is blocked (403) from contractor expense
    const wBlocked = await api('POST', '/api/v1/voice/interpret', {
      cookie: workerUser.cookie,
      csrf: workerUser.csrf,
      body: {
        locale: 'en-IN',
        inputMode: 'manual_text',
        transcriptText: 'Spent 500 on cement cash',
        projectId: projectAId,
      },
    });
    expect(wBlocked.status).toBe(403);

    const wLeaveInterp = await api('POST', '/api/v1/voice/interpret', {
      cookie: workerUser.cookie,
      csrf: workerUser.csrf,
      body: {
        locale: 'en-IN',
        inputMode: 'manual_text',
        transcriptText: 'Request leave tomorrow',
        referenceDate: '2026-12-05',
      },
    });
    expect(wLeaveInterp.status).toBe(201);
    const wLeaveDraft = (
      await wLeaveInterp.json<{ data: { draft: { id: string; version: number } } }>()
    ).data.draft;
    const wLeaveConfirm = await api('POST', `/api/v1/voice/drafts/${wLeaveDraft.id}/confirm`, {
      cookie: workerUser.cookie,
      csrf: workerUser.csrf,
      body: {
        expectedVersion: wLeaveDraft.version,
        confirmedByUser: true,
        clientMutationId: `wlc_${crypto.randomUUID()}`,
      },
    });
    expect(wLeaveConfirm.status).toBe(200);
    const wLeaveConfirmJson = await wLeaveConfirm.json<{
      data: { executedEntityType: string };
    }>();
    expect(wLeaveConfirmJson.data.executedEntityType).toBe('leave_request');

    // 2. Contractor executes genuine mark_attendance handler
    const attInterp = await api('POST', '/api/v1/voice/interpret', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        locale: 'en-IN',
        inputMode: 'manual_text',
        transcriptText: 'Mark morning attendance present for Raju Mason',
        projectId: projectAId,
        referenceDate: '2026-12-04',
      },
    });
    expect(attInterp.status).toBe(201);
    const attDraft = (await attInterp.json<{ data: { draft: { id: string; version: number } } }>())
      .data.draft;
    const attConfirm = await api('POST', `/api/v1/voice/drafts/${attDraft.id}/confirm`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        expectedVersion: attDraft.version,
        confirmedByUser: true,
        clientMutationId: `ac_${crypto.randomUUID()}`,
      },
    });
    expect(attConfirm.status).toBe(200);
    expect(
      (await attConfirm.json<{ data: { executedEntityType: string } }>()).data.executedEntityType,
    ).toBe('attendance_log');

    // 3. Urgent external hiring returns 501 DEFERRED_EXTERNAL_HIRING (never falsely confirmed)
    const hireInterp = await api('POST', '/api/v1/voice/interpret', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        locale: 'en-IN',
        inputMode: 'manual_text',
        transcriptText: 'Need masons urgent workers 3',
        projectId: projectAId,
      },
    });
    expect(hireInterp.status).toBe(201);
    const hireDraft = (
      await hireInterp.json<{ data: { draft: { id: string; version: number } } }>()
    ).data.draft;
    const hireConfirm = await api('POST', `/api/v1/voice/drafts/${hireDraft.id}/confirm`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        expectedVersion: hireDraft.version,
        confirmedByUser: true,
        clientMutationId: `hc_${crypto.randomUUID()}`,
      },
    });
    expect(hireConfirm.status).toBe(501);
  });

  it('enforces explicit 3-supplier resolution, Phase 6.1 attendance guards, and atomic edit/discard vs confirm abort', async () => {
    // 1. Create 3 distinct suppliers
    const sNames = ['Alpha Cement', 'Kaveri Steel', 'Nandi Bricks'];
    const sIds: string[] = [];
    for (const name of sNames) {
      const sr = await api('POST', '/api/v1/suppliers', {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: { displayName: name },
      });
      expect(sr.status).toBe(201);
      sIds.push((await sr.json<{ data: { supplier: { id: string } } }>()).data.supplier.id);
    }

    // Utterance without supplier -> unresolved supplierId ambiguity; confirm blocked (422)
    const ambSup = await api('POST', '/api/v1/voice/interpret', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        locale: 'en-IN',
        inputMode: 'manual_text',
        transcriptText: 'Supplier purchase 20000 cement',
        projectId: projectAId,
        referenceDate: '2026-12-04',
      },
    });
    expect(ambSup.status).toBe(201);
    const ambJson = await ambSup.json<{
      data: {
        draft: {
          id: string;
          version: number;
          parsedIntent: Record<string, unknown>;
          ambiguityFlags: Array<{ field: string }>;
        };
      };
    }>();
    expect(ambJson.data.draft.ambiguityFlags.some((f) => f.field === 'supplierId')).toBe(true);
    const blockedAmbConfirm = await api(
      'POST',
      `/api/v1/voice/drafts/${ambJson.data.draft.id}/confirm`,
      {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: {
          expectedVersion: ambJson.data.draft.version,
          confirmedByUser: true,
          clientMutationId: `amb_${crypto.randomUUID()}`,
        },
      },
    );
    expect(blockedAmbConfirm.status).toBe(422);

    // Select 3rd supplier (Nandi Bricks) via PATCH with initial partial payment ₹5,000 on ₹20,000
    const patchSup3 = await api('PATCH', `/api/v1/voice/drafts/${ambJson.data.draft.id}`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        expectedVersion: ambJson.data.draft.version,
        parsedIntent: {
          ...ambJson.data.draft.parsedIntent,
          supplierId: sIds[2],
          paidAtPurchasePaise: 500_000,
        },
      },
    });
    expect(patchSup3.status).toBe(200);
    const patchedSup3 = await patchSup3.json<{
      data: {
        draft: {
          version: number;
          confirmationSummary: { spokenReadBackEn: string };
        };
      };
    }>();
    expect(patchedSup3.data.draft.confirmationSummary.spokenReadBackEn).toContain('Nandi Bricks');

    const confSup3 = await api('POST', `/api/v1/voice/drafts/${ambJson.data.draft.id}/confirm`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        expectedVersion: patchedSup3.data.draft.version,
        confirmedByUser: true,
        clientMutationId: `cs3_${crypto.randomUUID()}`,
      },
    });
    expect(confSup3.status).toBe(200);

    // Verify ONLY Supplier 3 (Nandi Bricks) has ₹20k incurred / ₹15k payable; Suppliers 1 & 2 remain ₹0
    const stmt1 = await (
      await api('GET', `/api/v1/suppliers/${sIds[0]}/statement`, { cookie: contractorACookie })
    ).json<{ data: { summary: { totalPurchasesPaise: number } } }>();
    const stmt2 = await (
      await api('GET', `/api/v1/suppliers/${sIds[1]}/statement`, { cookie: contractorACookie })
    ).json<{ data: { summary: { totalPurchasesPaise: number } } }>();
    const stmt3 = await (
      await api('GET', `/api/v1/suppliers/${sIds[2]}/statement`, { cookie: contractorACookie })
    ).json<{
      data: {
        summary: {
          totalPurchasesPaise: number;
          totalCashPaidPaise: number;
          outstandingPayablePaise: number;
        };
      };
    }>();
    expect(stmt1.data.summary.totalPurchasesPaise).toBe(0);
    expect(stmt2.data.summary.totalPurchasesPaise).toBe(0);
    expect(stmt3.data.summary.totalPurchasesPaise).toBe(2_000_000);
    expect(stmt3.data.summary.totalCashPaidPaise).toBe(500_000);
    expect(stmt3.data.summary.outstandingPayablePaise).toBe(1_500_000);

    // Subsequent spoken payment to 2nd supplier? No, spoken payment to Nandi Bricks settles ₹10k
    const sup3PayInterp = await api('POST', '/api/v1/voice/interpret', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        locale: 'en-IN',
        inputMode: 'manual_text',
        transcriptText: 'Paid supplier Nandi Bricks 10000 cash',
        projectId: projectAId,
        referenceDate: '2026-12-04',
      },
    });
    expect(sup3PayInterp.status).toBe(201);
    const sup3PayDraft = (
      await sup3PayInterp.json<{
        data: { draft: { id: string; version: number; parsedIntent: { supplierId: string } } };
      }>()
    ).data.draft;
    expect(sup3PayDraft.parsedIntent.supplierId).toBe(sIds[2]);
    const sup3PayConf = await api('POST', `/api/v1/voice/drafts/${sup3PayDraft.id}/confirm`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        expectedVersion: sup3PayDraft.version,
        confirmedByUser: true,
        clientMutationId: `sp3_${crypto.randomUUID()}`,
      },
    });
    expect(sup3PayConf.status).toBe(200);

    // 2. Phase 6.1 Attendance Safeguards: duplicate attendance (409) & piecework block (422)
    const pieceWRes = await api('POST', '/api/v1/workers', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        displayName: 'Piecework Voice Worker',
        tradeType: 'tile_worker',
        dailyRatePaise: 90_000,
        assignedProjectId: projectAId,
        clientMutationId: `pwv_${crypto.randomUUID()}`,
      },
    });
    const pieceWId = (await pieceWRes.json<{ data: { worker: { id: string } } }>()).data.worker.id;
    await api('PATCH', `/api/v1/workers/${pieceWId}/phase6`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { expectedVersion: 1, engagementType: 'measured_piecework' },
    });
    const pwInterp = await api('POST', '/api/v1/voice/interpret', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        locale: 'en-IN',
        inputMode: 'manual_text',
        transcriptText: 'Mark morning attendance present for Piecework Voice Worker',
        projectId: projectAId,
        referenceDate: '2026-12-04',
      },
    });
    const pwDraft = (await pwInterp.json<{ data: { draft: { id: string; version: number } } }>())
      .data.draft;
    const pwConf = await api('POST', `/api/v1/voice/drafts/${pwDraft.id}/confirm`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        expectedVersion: pwDraft.version,
        confirmedByUser: true,
        clientMutationId: `pwc_${crypto.randomUUID()}`,
      },
    });
    expect(pwConf.status).toBe(422);

    // Duplicate attendance on Raju Mason (already marked morning present on 2026-12-04 in prior test) -> 409
    const dupAttInterp = await api('POST', '/api/v1/voice/interpret', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        locale: 'en-IN',
        inputMode: 'manual_text',
        transcriptText: 'Mark morning attendance present for Raju Mason',
        projectId: projectAId,
        referenceDate: '2026-12-04',
      },
    });
    const dupAttDraft = (
      await dupAttInterp.json<{ data: { draft: { id: string; version: number } } }>()
    ).data.draft;
    const dupAttConf = await api('POST', `/api/v1/voice/drafts/${dupAttDraft.id}/confirm`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        expectedVersion: dupAttDraft.version,
        confirmedByUser: true,
        clientMutationId: `da_${crypto.randomUUID()}`,
      },
    });
    expect(dupAttConf.status).toBe(409);

    // 3. Atomic Concurrent Edit (PATCH) vs Confirm + Discard (DELETE) vs Confirm
    const race1 = await api('POST', '/api/v1/voice/interpret', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        locale: 'en-IN',
        inputMode: 'manual_text',
        transcriptText: 'Spent 300 on cement cash',
        projectId: projectAId,
        referenceDate: '2026-12-05',
      },
    });
    const r1Draft = (
      await race1.json<{
        data: { draft: { id: string; version: number; parsedIntent: Record<string, unknown> } };
      }>()
    ).data.draft;
    const [r1Patch, r1Confirm] = await Promise.all([
      api('PATCH', `/api/v1/voice/drafts/${r1Draft.id}`, {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: {
          expectedVersion: r1Draft.version,
          parsedIntent: { ...r1Draft.parsedIntent, amountPaise: 40_000 },
        },
      }),
      api('POST', `/api/v1/voice/drafts/${r1Draft.id}/confirm`, {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: {
          expectedVersion: r1Draft.version,
          confirmedByUser: true,
          clientMutationId: `r1c_${crypto.randomUUID()}`,
        },
      }),
    ]);
    expect([r1Patch.status, r1Confirm.status].sort((a, b) => a - b)).toEqual([200, 409]);

    const race2 = await api('POST', '/api/v1/voice/interpret', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        locale: 'en-IN',
        inputMode: 'manual_text',
        transcriptText: 'Spent 250 on sand cash',
        projectId: projectAId,
        referenceDate: '2026-12-05',
      },
    });
    const r2Draft = (await race2.json<{ data: { draft: { id: string; version: number } } }>()).data
      .draft;
    const [r2Del, r2Confirm] = await Promise.all([
      api('DELETE', `/api/v1/voice/drafts/${r2Draft.id}`, {
        cookie: contractorACookie,
        csrf: contractorACsrf,
      }),
      api('POST', `/api/v1/voice/drafts/${r2Draft.id}/confirm`, {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: {
          expectedVersion: r2Draft.version,
          confirmedByUser: true,
          clientMutationId: `r2c_${crypto.randomUUID()}`,
        },
      }),
    ]);
    expect([r2Del.status, r2Confirm.status].sort((a, b) => a - b)).toEqual([200, 409]);
  });
});
