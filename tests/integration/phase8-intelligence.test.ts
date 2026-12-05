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

describe('Phase 8 Construction Intelligence, HiddenWorks, BuildingLife & Media — Real Miniflare D1', () => {
  let tmpDir: string;
  let proxy: PlatformProxy<{ DB: D1Database }>;
  const app = createApp();
  const origin = 'http://localhost:8787';
  const bootstrapSecret = 'p8-test-bootstrap-secret-123456';

  let contractorACookie = '';
  let contractorACsrf = '';
  let workerACookie = '';
  let workerACsrf = '';
  let contractorBCookie = '';
  let projectAId = '';

  async function api(
    method: string,
    pathUrl: string,
    opts?: { cookie?: string; csrf?: string; body?: unknown },
  ) {
    const headers: Record<string, string> = { Origin: origin };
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
        APP_VERSION: '0.8.0-phase8',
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
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nirmaan-p8-'));
    proxy = await getPlatformProxy<{ DB: D1Database }>({
      configPath: path.resolve('apps/api/wrangler.toml'),
      persist: { path: tmpDir },
    });

    const migDir = path.resolve('db/migrations');
    const files = fs
      .readdirSync(migDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    for (const file of files) {
      await applySqlFile(proxy.env.DB, path.join(migDir, file));
    }

    const userA = await registerUser({
      email: 'owner-a-p8@example.com',
      displayName: 'Owner A',
      businessName: 'A Builders',
    });
    contractorACookie = userA.cookie;
    contractorACsrf = userA.csrf;

    const invRes = await api('POST', '/api/v1/tenants/invitations', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { roleCode: 'worker_subcontractor', inviteeEmail: 'worker-a-p8@example.com' },
    });
    expect(invRes.status).toBe(201);
    const invJson = await invRes.json<{ data: { token: string } }>();
    const workerA = await registerUser({
      email: 'worker-a-p8@example.com',
      displayName: 'Worker A',
      inviteToken: invJson.data.token,
    });
    workerACookie = workerA.cookie;
    workerACsrf = workerA.csrf;

    const userB = await registerUser({
      email: 'owner-b-p8@example.com',
      displayName: 'Owner B',
      businessName: 'B Builders',
    });
    contractorBCookie = userB.cookie;

    const projRes = await api('POST', '/api/v1/projects', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        code: 'P8-SITE-01',
        name: 'Jayanagar Phase 8 Residence',
        siteAddress: '4th Block Jayanagar',
        city: 'Bengaluru',
      },
    });
    expect(projRes.status).toBe(201);
    projectAId = (await projRes.json<{ data: { id: string } }>()).data.id;
  }, 60_000);

  afterAll(async () => {
    await proxy?.dispose();
    if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('enforces DAG cycle rejection, atomic concurrent graph locks [201, 409], inspection gates, and overrides', async () => {
    // 1. Create Concealed Conduit task (T1) and Plastering task (T2)
    const t1Res = await api('POST', `/api/v1/projects/${projectAId}/tasks`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        title: 'Concealed Electrical Conduit',
        tradeType: 'electrical',
        isConcealedWork: true,
        inspectionRequired: true,
        plannedQtyMilli: 10_000,
        clientMutationId: 'p8-task-1-0001',
      },
    });
    expect(t1Res.status).toBe(201);
    const t1Id = (await t1Res.json<{ data: { id: string } }>()).data.id;

    const t2Res = await api('POST', `/api/v1/projects/${projectAId}/tasks`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        title: 'Internal Wall Plastering',
        tradeType: 'plastering',
        plannedQtyMilli: 10_000,
        clientMutationId: 'p8-task-2-0001',
      },
    });
    expect(t2Res.status).toBe(201);
    const t2Id = (await t2Res.json<{ data: { id: string } }>()).data.id;

    // 2. Concurrent conflicting dependency writes racing on expectedGraphVersion=1 -> [201, 409]
    const [race1, race2] = await Promise.all([
      api('POST', `/api/v1/projects/${projectAId}/dependencies`, {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: {
          predecessorTaskId: t1Id,
          successorTaskId: t2Id,
          dependencyType: 'FS',
          expectedGraphVersion: 1,
        },
      }),
      api('POST', `/api/v1/projects/${projectAId}/dependencies`, {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: {
          predecessorTaskId: t1Id,
          successorTaskId: t2Id,
          dependencyType: 'FS',
          expectedGraphVersion: 1,
        },
      }),
    ]);
    expect([race1.status, race2.status].sort()).toEqual([201, 409]);

    // 3. Cycle rejection with updated graphVersion=2
    const cycleRes = await api('POST', `/api/v1/projects/${projectAId}/dependencies`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        predecessorTaskId: t2Id,
        successorTaskId: t1Id,
        dependencyType: 'FS',
        expectedGraphVersion: 2,
      },
    });
    expect(cycleRes.status).toBe(422);
    const cycleJson = await cycleRes.json<{ error: { code: string } }>();
    expect(cycleJson.error.code).toBe('DEPENDENCY_CYCLE_DETECTED');

    // 4. Starting T2 is blocked by T1 FS dependency; cross-tenant B cannot read project A tasks
    const startT2Blocked = await api('PATCH', `/api/v1/tasks/${t2Id}`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { expectedVersion: 1, status: 'in_progress' },
    });
    expect(startT2Blocked.status).toBe(422);

    const crossTenant = await api('GET', `/api/v1/projects/${projectAId}/tasks`, {
      cookie: contractorBCookie,
    });
    expect(crossTenant.status).toBe(404);

    // 5. Start T1, fail inspection, verify T1 cannot complete, then re-inspect passing & supersede failed
    const startT1 = await api('PATCH', `/api/v1/tasks/${t1Id}`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { expectedVersion: 1, status: 'in_progress' },
    });
    expect(startT1.status).toBe(200);

    const failInsp = await api('POST', `/api/v1/projects/${projectAId}/inspections`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        taskId: t1Id,
        inspectionType: 'concealed_work',
        outcome: 'failed',
        notes: 'Missing conduit saddle near beam',
        confirmedByUser: true,
        clientMutationId: 'p8-insp-fail-001',
      },
    });
    expect(failInsp.status).toBe(201);
    const failedInspId = (await failInsp.json<{ data: { id: string } }>()).data.id;

    const completeT1Blocked = await api('PATCH', `/api/v1/tasks/${t1Id}`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { expectedVersion: 2, status: 'completed' },
    });
    expect(completeT1Blocked.status).toBe(422);

    const passInsp = await api('POST', `/api/v1/projects/${projectAId}/inspections`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        taskId: t1Id,
        inspectionType: 'concealed_work',
        outcome: 'passed',
        notes: 'Saddles installed and verified',
        supersedesInspectionId: failedInspId,
        confirmedByUser: true,
        clientMutationId: 'p8-insp-pass-002',
      },
    });
    expect(passInsp.status).toBe(201);

    const completeT1 = await api('PATCH', `/api/v1/tasks/${t1Id}`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { expectedVersion: 2, status: 'completed', verifiedQtyMilli: 10_000 },
    });
    expect(completeT1.status).toBe(200);

    // 6. Worker role cannot create override (403)
    const workerOverride = await api('POST', `/api/v1/projects/${projectAId}/overrides`, {
      cookie: workerACookie,
      csrf: workerACsrf,
      body: {
        taskId: t2Id,
        reason: 'Worker attempting unauthorized override',
        expectedGraphVersion: 2,
        expectedTaskVersion: 1,
        confirmedByUser: true,
        clientMutationId: 'p8-ovr-worker-01',
      },
    });
    expect(workerOverride.status).toBe(403);
  });

  it('handles HiddenWorks, BuildingLife Passport grants/revocation, deferred media hygiene, and VoiceOS intents', async () => {
    // 1. HiddenWork record
    const hwRes = await api('POST', `/api/v1/projects/${projectAId}/hidden-works`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        category: 'concealed_electrical',
        zoneLabel: 'Ground Floor Living North Wall',
        notes: '25mm FRLS PVC conduit before plastering',
      },
    });
    expect(hwRes.status).toBe(201);
    const hwId = (await hwRes.json<{ data: { id: string } }>()).data.id;

    const meRes = await api('GET', '/api/v1/auth/me', { cookie: contractorACookie });
    const contractorAUserId = (await meRes.json<{ data: { user: { id: string } } }>()).data.user.id;
    const workerMeRes = await api('GET', '/api/v1/auth/me', { cookie: workerACookie });
    const workerAUserId = (await workerMeRes.json<{ data: { user: { id: string } } }>()).data.user
      .id;

    // 2. BuildingLife Passport + Entry (public + internal_only) + Warranty + Recipient-Bound Grant + Revocation + Handover
    const pspRes = await api('POST', `/api/v1/projects/${projectAId}/passport`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        propertyName: 'Sri Sai Krupa Residence',
        propertyAddress: '4th Block Jayanagar, Bengaluru',
      },
    });
    expect(pspRes.status).toBe(201);
    const passportId = (await pspRes.json<{ data: { id: string } }>()).data.id;

    const entryRes = await api('POST', `/api/v1/passports/${passportId}/entries`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        entryType: 'concealed_photo',
        title: 'North Wall Concealed Conduit',
        description: 'Documented before wall closure',
        visibility: 'passport_authorized',
      },
    });
    expect(entryRes.status).toBe(201);

    const internalEntryRes = await api('POST', `/api/v1/passports/${passportId}/entries`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        entryType: 'handover_doc',
        title: 'Internal Margin Notes',
        description: 'Private contractor cost note',
        visibility: 'internal_only',
      },
    });
    expect(internalEntryRes.status).toBe(201);

    const warRes = await api('POST', `/api/v1/passports/${passportId}/warranties`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        productName: 'Solar Water Heater 300L',
        brand: 'Racold',
        warrantyEndDate: '2031-12-31',
        warrantySource: 'manufacturer',
      },
    });
    expect(warRes.status).toBe(201);

    const grantRes = await api('POST', `/api/v1/passports/${passportId}/grants`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        granteeEmail: 'owner-b-p8@example.com',
        scope: 'read_only',
        expiresInDays: 30,
      },
    });
    expect(grantRes.status).toBe(201);
    const grantData = (await grantRes.json<{ data: { id: string; grant_token: string } }>()).data;

    // Wrong recipient (workerA) is rejected (403)
    const wrongRecipientView = await api('GET', `/api/v1/passport/grant/${grantData.grant_token}`, {
      cookie: workerACookie,
    });
    expect(wrongRecipientView.status).toBe(403);

    // Unverified WebAuthn-registration email alone must NOT authorize email-based passport grant (403)
    const unverifiedEmailView = await api(
      'GET',
      `/api/v1/passport/grant/${grantData.grant_token}`,
      {
        cookie: contractorBCookie,
      },
    );
    expect(unverifiedEmailView.status).toBe(403);

    // Independently verify owner-b-p8@example.com contact ownership (otp_email provenance), then grant succeeds
    await proxy.env.DB.prepare(
      `UPDATE user_contacts
       SET verified_at = ?1, verification_provenance = 'otp_email', updated_at = ?1
       WHERE LOWER(contact_value) = 'owner-b-p8@example.com'`,
    )
      .bind(new Date().toISOString())
      .run();

    // Bound recipient succeeds and internal_only entry is filtered out
    const grantView = await api('GET', `/api/v1/passport/grant/${grantData.grant_token}`, {
      cookie: contractorBCookie,
    });
    expect(grantView.status).toBe(200);
    const viewJson = await grantView.json<{
      data: { property_name: string; entries: Array<{ title: string }>; warranties: unknown[] };
    }>();
    expect(viewJson.data.property_name).toBe('Sri Sai Krupa Residence');
    expect(viewJson.data.entries.length).toBe(1);
    expect(viewJson.data.entries[0]?.title).toBe('North Wall Concealed Conduit');
    expect(viewJson.data.warranties.length).toBe(1);

    // Revoke grant -> subsequent access returns 403
    const revokeRes = await api('DELETE', `/api/v1/passport-grants/${grantData.id}`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
    });
    expect(revokeRes.status).toBe(200);
    const revokedView = await api('GET', `/api/v1/passport/grant/${grantData.grant_token}`, {
      cookie: contractorBCookie,
    });
    expect(revokedView.status).toBe(403);

    // Direct Assembling -> Transferred is rejected (422)
    const illegalHandover = await api('PATCH', `/api/v1/passports/${passportId}/handover`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        expectedVersion: 1,
        handoverStatus: 'transferred',
        handoverChecklist: [{ item: 'HiddenWorks Reviewed', checked: true }],
        confirmedByUser: true,
        clientMutationId: 'p8-handover-illegal-001',
      },
    });
    expect(illegalHandover.status).toBe(422);

    // Strict grantee_user_id precedence: email match MUST NOT bypass an explicit granteeUserId
    const boundGrantRes = await api('POST', `/api/v1/passports/${passportId}/grants`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        granteeUserId: workerAUserId,
        granteeEmail: 'owner-b-p8@example.com',
        scope: 'read_only',
        expiresInDays: 30,
      },
    });
    expect(boundGrantRes.status).toBe(201);
    const boundGrantData = (
      await boundGrantRes.json<{ data: { id: string; grant_token: string } }>()
    ).data;

    const emailBypassAttempt = await api(
      'GET',
      `/api/v1/passport/grant/${boundGrantData.grant_token}`,
      { cookie: contractorBCookie },
    );
    expect(emailBypassAttempt.status).toBe(403);

    const exactUserGrantView = await api(
      'GET',
      `/api/v1/passport/grant/${boundGrantData.grant_token}`,
      { cookie: workerACookie },
    );
    expect(exactUserGrantView.status).toBe(200);

    // Valid Assembling -> Ready -> Transferred (requires transferredToUserId)
    const readyRes = await api('PATCH', `/api/v1/passports/${passportId}/handover`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        expectedVersion: 1,
        handoverStatus: 'ready',
        handoverChecklist: [{ item: 'HiddenWorks Reviewed', checked: true }],
        confirmedByUser: true,
        clientMutationId: 'p8-handover-ready-001',
      },
    });
    expect(readyRes.status).toBe(200);

    const missingRecipientHandover = await api(
      'PATCH',
      `/api/v1/passports/${passportId}/handover`,
      {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: {
          expectedVersion: 2,
          handoverStatus: 'transferred',
          handoverChecklist: [{ item: 'HiddenWorks Reviewed', checked: true }],
          confirmedByUser: true,
          clientMutationId: 'p8-handover-norecip-001',
        },
      },
    );
    expect(missingRecipientHandover.status).toBe(422);

    const handoverRes = await api('PATCH', `/api/v1/passports/${passportId}/handover`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        expectedVersion: 2,
        handoverStatus: 'transferred',
        handoverChecklist: [{ item: 'HiddenWorks Reviewed', checked: true }],
        transferredToUserId: contractorAUserId,
        confirmedByUser: true,
        clientMutationId: 'p8-handover-001',
      },
    });
    expect(handoverRes.status).toBe(200);

    const repeatHandoverRes = await api('PATCH', `/api/v1/passports/${passportId}/handover`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        expectedVersion: 3,
        handoverStatus: 'transferred',
        handoverChecklist: [{ item: 'HiddenWorks Reviewed', checked: true }],
        transferredToUserId: contractorAUserId,
        confirmedByUser: true,
        clientMutationId: 'p8-handover-repeat-001',
      },
    });
    expect(repeatHandoverRes.status).toBe(422);

    // 3. Media Hygiene: reject SVG, non-existent linkedEntityId, missing consent for external visibility, accept valid JPEG with SOF0
    const svgBase64 = btoa('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    const badMedia = await api('POST', '/api/v1/media/register', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        projectId: projectAId,
        linkedEntityType: 'hidden_work',
        linkedEntityId: hwId,
        mimeType: 'image/jpeg',
        contentBase64: svgBase64,
      },
    });
    expect(badMedia.status).toBe(422);

    const jpegBytes = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe1, 0x00, 0x06, 0x45, 0x78, 0x69, 0x66, 0xff, 0xc0, 0x00, 0x0b, 0x08,
      0x00, 0x10, 0x00, 0x20, 0x01, 0x01, 0x11, 0x00, 0xff, 0xda, 0x11, 0xff, 0xd9,
    ]);
    const jpegBase64 = btoa(String.fromCharCode(...jpegBytes));

    const missingEntityMedia = await api('POST', '/api/v1/media/register', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        projectId: projectAId,
        linkedEntityType: 'hidden_work',
        linkedEntityId: 'hw_nonexistent_999',
        mimeType: 'image/jpeg',
        contentBase64: jpegBase64,
      },
    });
    expect(missingEntityMedia.status).toBe(404);

    const missingConsentMedia = await api('POST', '/api/v1/media/register', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        projectId: projectAId,
        linkedEntityType: 'hidden_work',
        linkedEntityId: hwId,
        mimeType: 'image/jpeg',
        visibility: 'customer_shared',
        consentRecorded: false,
        contentBase64: jpegBase64,
      },
    });
    expect(missingConsentMedia.status).toBe(422);

    const goodMedia = await api('POST', '/api/v1/media/register', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        projectId: projectAId,
        linkedEntityType: 'hidden_work',
        linkedEntityId: hwId,
        mimeType: 'image/jpeg',
        contentBase64: jpegBase64,
      },
    });
    expect(goodMedia.status).toBe(201);
    const mediaJson = await goodMedia.json<{
      data: {
        storage_mode: string;
        storage_status: string;
        device_file_status: string;
        exif_stripped: boolean;
        verified_magic_bytes: boolean;
        dimensions: { width: number; height: number } | null;
      };
    }>();
    expect(mediaJson.data.storage_mode).toBe('deferred');
    expect(mediaJson.data.storage_status).toBe('deferred_on_device');
    expect(mediaJson.data.device_file_status).toBe('unverified_client_manifest');
    expect(mediaJson.data.exif_stripped).toBe(true);
    expect(mediaJson.data.verified_magic_bytes).toBe(true);
    expect(mediaJson.data.dimensions).toEqual({ width: 32, height: 16 });

    // 4. OCR Draft-Only Boundary
    const ocrRes = await api('POST', '/api/v1/ocr/receipt-draft', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { projectId: projectAId },
    });
    expect(ocrRes.status).toBe(201);
    const ocrJson = await ocrRes.json<{
      data: { adapterStatus: string; confirmed: boolean; confirmation_status: string };
    }>();
    expect(ocrJson.data.adapterStatus).toBe('disabled_deferred');
    expect(ocrJson.data.confirmed).toBe(false);
    expect(ocrJson.data.confirmation_status).toBe('unconfirmed_draft');

    // 5. VoiceOS Phase 8 HiddenWork draft intent
    const voiceInterpret = await api('POST', '/api/v1/voice/interpret', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        locale: 'en-IN',
        inputMode: 'manual_text',
        transcriptText: 'Log hidden work waterproofing in bathroom',
        projectId: projectAId,
      },
    });
    expect(voiceInterpret.status).toBe(201);
    const vData = (
      await voiceInterpret.json<{
        data: {
          draft: { id: string; parsedIntent?: { intentType: string } };
          parsedIntent?: { intentType: string };
        };
      }>()
    ).data;
    const intentType = vData.parsedIntent?.intentType ?? vData.draft.parsedIntent?.intentType;
    expect(intentType).toBe('create_hidden_work_draft');

    const voiceConfirm = await api('POST', `/api/v1/voice/drafts/${vData.draft.id}/confirm`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        expectedVersion: 1,
        confirmedByUser: true,
        clientMutationId: 'p8-voice-hw-confirm-1',
      },
    });
    expect(voiceConfirm.status).toBe(200);
    const vcJson = await voiceConfirm.json<{ data: { executedEntityType: string } }>();
    expect(vcJson.data.executedEntityType).toBe('hidden_work');
  });

  it('enforces single-batch VoiceOS atomicity on concurrent report_task_completed confirm vs edit and confirm vs discard', async () => {
    const db = proxy.env.DB;
    const tRes = await api('POST', `/api/v1/projects/${projectAId}/tasks`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        title: 'Plumbing Rough-In',
        titleKn: 'ಪ್ಲಂಬಿಂಗ್ ರಫ್-ಇನ್',
        tradeType: 'plumbing',
        isConcealedWork: false,
        inspectionRequired: false,
      },
    });
    expect(tRes.status).toBe(201);
    const taskId = (await tRes.json<{ data: { id: string } }>()).data.id;

    const startRes = await api('PATCH', `/api/v1/tasks/${taskId}`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { expectedVersion: 1, status: 'in_progress' },
    });
    expect(startRes.status).toBe(200);

    // Scenario A: concurrent confirm vs edit on same draft version
    const interpA = await api('POST', '/api/v1/voice/interpret', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        locale: 'en-IN',
        inputMode: 'manual_text',
        transcriptText: 'Plumbing Rough-In task completed',
        projectId: projectAId,
      },
    });
    expect(interpA.status).toBe(201);
    const draftA = (
      await interpA.json<{
        data: { draft: { id: string; parsedIntent: Record<string, unknown> } };
      }>()
    ).data.draft;

    const bindA = await api('PATCH', `/api/v1/voice/drafts/${draftA.id}`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        expectedVersion: 1,
        parsedIntent: { ...draftA.parsedIntent, taskId },
      },
    });
    expect(bindA.status).toBe(200);

    const [confirmARes, editARes] = await Promise.all([
      api('POST', `/api/v1/voice/drafts/${draftA.id}/confirm`, {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: {
          expectedVersion: 2,
          confirmedByUser: true,
          clientMutationId: 'p8-conc-confirm-a',
        },
      }),
      api('PATCH', `/api/v1/voice/drafts/${draftA.id}`, {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: {
          expectedVersion: 2,
          parsedIntent: {
            ...draftA.parsedIntent,
            taskId,
            taskTitleHint: 'Plumbing Rough-In edited',
          },
        },
      }),
    ]);

    const statusesA = [confirmARes.status, editARes.status].sort();
    expect(statusesA).toEqual([200, 409]);

    const taskAfterA = await db
      .prepare(`SELECT status, version FROM work_tasks WHERE id = ?`)
      .bind(taskId)
      .first<{ status: string; version: number }>();
    const draftRowA = await db
      .prepare(`SELECT status, version FROM voice_drafts WHERE id = ?`)
      .bind(draftA.id)
      .first<{ status: string; version: number }>();

    if (confirmARes.status === 200) {
      expect(taskAfterA?.status).toBe('completed');
      expect(draftRowA?.status).toBe('confirmed');
      // Reset task back to in_progress for Scenario B
      await db
        .prepare(`UPDATE work_tasks SET status = 'in_progress', version = version + 1 WHERE id = ?`)
        .bind(taskId)
        .run();
    } else {
      // Edit won -> confirm aborted -> task MUST remain in_progress (never partially completed!)
      expect(taskAfterA?.status).toBe('in_progress');
      expect(taskAfterA?.version).toBe(2);
      expect(draftRowA?.status).toBe('pending_confirmation');
      expect(draftRowA?.version).toBe(3);
    }

    // Scenario B: concurrent confirm vs discard on a fresh draft
    const interpB = await api('POST', '/api/v1/voice/interpret', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        locale: 'en-IN',
        inputMode: 'manual_text',
        transcriptText: 'Plumbing Rough-In task completed',
        projectId: projectAId,
      },
    });
    expect(interpB.status).toBe(201);
    const draftB = (
      await interpB.json<{
        data: { draft: { id: string; parsedIntent: Record<string, unknown> } };
      }>()
    ).data.draft;

    const bindB = await api('PATCH', `/api/v1/voice/drafts/${draftB.id}`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        expectedVersion: 1,
        parsedIntent: { ...draftB.parsedIntent, taskId },
      },
    });
    expect(bindB.status).toBe(200);

    const graphBeforeB = await db
      .prepare(`SELECT COALESCE(graph_version, 1) AS graph_version FROM projects WHERE id = ?`)
      .bind(projectAId)
      .first<{ graph_version: number }>();

    const [confirmBRes, discardBRes] = await Promise.all([
      api('POST', `/api/v1/voice/drafts/${draftB.id}/confirm`, {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: {
          expectedVersion: 2,
          confirmedByUser: true,
          clientMutationId: 'p8-conc-confirm-b',
        },
      }),
      api('DELETE', `/api/v1/voice/drafts/${draftB.id}`, {
        cookie: contractorACookie,
        csrf: contractorACsrf,
      }),
    ]);

    const statusesB = [confirmBRes.status, discardBRes.status].sort();
    expect(statusesB).toEqual([200, 409]);

    const taskAfterB = await db
      .prepare(`SELECT status FROM work_tasks WHERE id = ?`)
      .bind(taskId)
      .first<{ status: string }>();
    const draftRowB = await db
      .prepare(`SELECT status FROM voice_drafts WHERE id = ?`)
      .bind(draftB.id)
      .first<{ status: string }>();
    const graphAfterB = await db
      .prepare(`SELECT COALESCE(graph_version, 1) AS graph_version FROM projects WHERE id = ?`)
      .bind(projectAId)
      .first<{ graph_version: number }>();

    if (discardBRes.status === 200) {
      expect(draftRowB?.status).toBe('discarded');
      expect(taskAfterB?.status).toBe('in_progress');
      expect(graphAfterB?.graph_version).toBe(graphBeforeB?.graph_version);
    } else {
      expect(draftRowB?.status).toBe('confirmed');
      expect(taskAfterB?.status).toBe('completed');
      expect(graphAfterB?.graph_version).toBe((graphBeforeB?.graph_version ?? 0) + 1);
    }
  });
});
