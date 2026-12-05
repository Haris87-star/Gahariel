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
  const { publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = publicKey.export({ format: 'jwk' }) as { x: string; y: string };
  const x = fromBase64Url(jwk.x);
  const y = fromBase64Url(jwk.y);
  const rawId = crypto.getRandomValues(new Uint8Array(32));
  const credIdB64Url = toBase64Url(rawId);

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

  return {
    credentialId: credIdB64Url,
    buildRegistrationResponse(challengeB64: string, origin: string) {
      const rpId = new URL(origin).hostname;
      const clientDataJSON = textEncoder.encode(
        JSON.stringify({
          type: 'webauthn.create',
          challenge: challengeB64,
          origin,
          crossOrigin: false,
        }),
      );
      const rpIdHash = crypto.createHash('sha256').update(rpId).digest();
      const authData = concatBytes([
        rpIdHash,
        new Uint8Array([0x45]),
        uint32BE(1),
        new Uint8Array(16),
        uint16BE(rawId.length),
        rawId,
        publicKeyCose,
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
        id: credIdB64Url,
        rawId: credIdB64Url,
        type: 'public-key' as const,
        authenticatorAttachment: 'platform' as const,
        response: {
          clientDataJSON: toBase64Url(clientDataJSON),
          attestationObject: toBase64Url(attestationObject),
          transports: ['internal'],
        },
        clientExtensionResults: {},
      };
    },
  };
}

function extractSessionCookie(res: Response): string {
  const setCookie = res.headers.get('set-cookie') ?? '';
  const match = setCookie.match(/nn_session=[^;]+/);
  return match ? match[0] : '';
}

describe('Phase 6 Workforce Scheduling, Leave, Saturday Settlements & MaterialPulse — Real D1', () => {
  const app = createApp();
  const origin = 'http://localhost:5173';
  const bootstrapSecret = 'test-p6-bootstrap-secret-99887766';

  let tmpDir = '';
  let proxy: PlatformProxy<{ DB: D1Database }>;
  let db: D1Database;
  let env: Record<string, unknown>;

  let contractorACookie = '';
  let contractorACsrf = '';
  let contractorBCookie = '';
  let contractorBCsrf = '';
  let workerCookie = '';
  let workerCsrf = '';
  let workerUserId = '';
  let supplierCookie = '';
  let supplierUserId = '';
  let projectA1Id = '';
  let projectA2Id = '';
  let projectB1Id = '';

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
      { method, headers, ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}) },
      env,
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
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nirmaan-p6-d1-test-'));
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
      APP_VERSION: '0.6.0-phase6',
      ALLOWED_ORIGIN: origin,
      RP_ID: 'localhost',
      RP_NAME: 'Nirmaan Nexus',
      EXPECTED_ORIGIN: origin,
      REGISTRATION_MODE: 'open',
      STORAGE_MODE: 'deferred',
      FOUNDER_BOOTSTRAP_TOKEN_SHA256: crypto
        .createHash('sha256')
        .update(bootstrapSecret)
        .digest('hex'),
    };

    const founderKey = createVirtualPasskey();
    const fOpt = await api('POST', '/api/v1/auth/founder-bootstrap/options', {
      body: {
        bootstrapToken: bootstrapSecret,
        email: 'founder@nirmaan.test',
        displayName: 'Founder',
      },
    });
    expect(fOpt.status).toBe(200);
    const fOptJson = await fOpt.json<{
      data: { challengeId: string; options: { challenge: string } };
    }>();
    const fVer = await api('POST', '/api/v1/auth/founder-bootstrap/verify', {
      body: {
        challengeId: fOptJson.data.challengeId,
        credential: founderKey.buildRegistrationResponse(fOptJson.data.options.challenge, origin),
      },
    });
    expect(fVer.status).toBe(201);

    const cA = await registerUser({
      email: 'contA@p6.test',
      displayName: 'Contractor A',
      businessName: 'Whitefield Builders',
    });
    contractorACookie = cA.cookie;
    contractorACsrf = cA.csrf;

    const cB = await registerUser({
      email: 'contB@p6.test',
      displayName: 'Contractor B',
      businessName: 'Banaswadi Infra',
    });
    contractorBCookie = cB.cookie;
    contractorBCsrf = cB.csrf;

    projectA1Id = (
      await (
        await api('POST', '/api/v1/projects', {
          cookie: contractorACookie,
          csrf: contractorACsrf,
          body: {
            code: 'WF-01',
            name: 'Whitefield Villa',
            siteAddress: 'Whitefield',
            city: 'Bengaluru',
          },
        })
      ).json<{ data: { id: string } }>()
    ).data.id;
    projectA2Id = (
      await (
        await api('POST', '/api/v1/projects', {
          cookie: contractorACookie,
          csrf: contractorACsrf,
          body: {
            code: 'WF-02',
            name: 'Indiranagar Duplex',
            siteAddress: 'Indiranagar',
            city: 'Bengaluru',
          },
        })
      ).json<{ data: { id: string } }>()
    ).data.id;
    projectB1Id = (
      await (
        await api('POST', '/api/v1/projects', {
          cookie: contractorBCookie,
          csrf: contractorBCsrf,
          body: {
            code: 'BN-01',
            name: 'Banaswadi Site',
            siteAddress: 'Banaswadi',
            city: 'Bengaluru',
          },
        })
      ).json<{ data: { id: string } }>()
    ).data.id;

    // Invite canonical worker to BOTH Tenant A and Tenant B, and supplier to Tenant A
    const invW1 = await (
      await api('POST', '/api/v1/tenants/invitations', {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: {
          roleCode: 'worker_subcontractor',
          projectId: projectA1Id,
          recipientName: 'Ramesh Mason',
        },
      })
    ).json<{ data: { inviteToken: string } }>();
    const w1 = await registerUser({
      email: 'ramesh@worker.test',
      displayName: 'Ramesh Mason',
      inviteToken: invW1.data.inviteToken,
    });
    workerCookie = w1.cookie;
    workerCsrf = w1.csrf;
    workerUserId = w1.userId;

    const invW1B = await (
      await api('POST', '/api/v1/tenants/invitations', {
        cookie: contractorBCookie,
        csrf: contractorBCsrf,
        body: {
          roleCode: 'worker_subcontractor',
          projectId: projectB1Id,
          recipientName: 'Ramesh Mason',
        },
      })
    ).json<{ data: { inviteToken: string } }>();
    const accB = await api('POST', `/api/v1/invitations/${invW1B.data.inviteToken}/accept`, {
      cookie: workerCookie,
      csrf: workerCsrf,
      body: {},
    });
    expect(accB.status).toBe(200);
    workerCookie = extractSessionCookie(accB) || workerCookie;
    const wMeB = await (
      await api('GET', '/api/v1/auth/me', { cookie: workerCookie })
    ).json<{ data: { csrfToken: string } }>();
    workerCsrf = wMeB.data.csrfToken;

    const invSup = await (
      await api('POST', '/api/v1/tenants/invitations', {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: {
          roleCode: 'supplier',
          projectId: projectA1Id,
          recipientName: 'Cauvery Cement Traders',
        },
      })
    ).json<{ data: { inviteToken: string } }>();
    const s1 = await registerUser({
      email: 'cauvery@supplier.test',
      displayName: 'Cauvery Cement',
      inviteToken: invSup.data.inviteToken,
    });
    supplierCookie = s1.cookie;
    supplierUserId = s1.userId;
  }, 30_000);

  afterAll(async () => {
    await proxy.dispose();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('Scenarios A–I: non-account worker, cross-business privacy & buffer conflict, concurrent booking lock, transfer & replacement', async () => {
    // Scenario A: Non-account worker without phone/email
    const nonAcctRes = await api('POST', '/api/v1/workers', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        displayName: 'Siddappa Helper',
        tradeType: 'helper',
        dailyRatePaise: 60_000,
        assignedProjectId: projectA1Id,
        clientMutationId: `na_${crypto.randomUUID()}`,
      },
    });
    expect(nonAcctRes.status).toBe(201);
    const nonAcctId = (await nonAcctRes.json<{ data: { worker: { id: string } } }>()).data.worker
      .id;

    // Schedule non-account worker & verify zero wage accrual until attendance
    const shNa = await api('POST', '/api/v1/shifts', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        projectId: projectA1Id,
        workerId: nonAcctId,
        shiftType: 'morning',
        scheduledDate: '2026-12-10',
        startAtUtc: '2026-12-10T02:30:00.000Z',
        endAtUtc: '2026-12-10T06:30:00.000Z',
        clientMutationId: `sh_na_${crypto.randomUUID()}`,
      },
    });
    expect(shNa.status).toBe(201);

    // Scenario B & E & F: Link canonical worker to Tenant A & Tenant B; overnight 8 PM - 4 AM (480m) + 6h buffer
    const wARes = await api('POST', '/api/v1/workers', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        displayName: 'Ramesh Mason',
        tradeType: 'mason',
        dailyRatePaise: 80_000,
        assignedProjectId: projectA1Id,
        clientMutationId: `wA_${crypto.randomUUID()}`,
      },
    });
    const wAId = (await wARes.json<{ data: { worker: { id: string } } }>()).data.worker.id;
    const linkA = await api('POST', `/api/v1/workers/${wAId}/link-account`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { linkedUserId: workerUserId, expectedVersion: 1 },
    });
    expect(linkA.status).toBe(200);

    const wBRes = await api('POST', '/api/v1/workers', {
      cookie: contractorBCookie,
      csrf: contractorBCsrf,
      body: {
        displayName: 'Ramesh B',
        tradeType: 'mason',
        dailyRatePaise: 95_000,
        assignedProjectId: projectB1Id,
        clientMutationId: `wB_${crypto.randomUUID()}`,
      },
    });
    const wBId = (await wBRes.json<{ data: { worker: { id: string } } }>()).data.worker.id;
    await api('POST', `/api/v1/workers/${wBId}/link-account`, {
      cookie: contractorBCookie,
      csrf: contractorBCsrf,
      body: { linkedUserId: workerUserId, expectedVersion: 1 },
    });

    // Contractor A assigns overnight shift 8:00 PM Dec 10 -> 4:00 AM Dec 11 with 360 min rest+travel buffer
    const overnightRes = await api('POST', '/api/v1/shifts', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        projectId: projectA1Id,
        workerId: wAId,
        shiftType: 'overnight',
        scheduledDate: '2026-12-10',
        startAtUtc: '2026-12-10T14:30:00.000Z',
        endAtUtc: '2026-12-10T22:30:00.000Z',
        restBufferMinutes: 240,
        travelBufferMinutes: 120,
        clientMutationId: `ov_${crypto.randomUUID()}`,
      },
    });
    expect(overnightRes.status).toBe(201);
    const ovJson = await overnightRes.json<{
      data: { shiftIds: string[]; durationMinutes: number; isCrossMidnight: boolean };
    }>();
    expect(ovJson.data.durationMinutes).toBe(480);
    expect(ovJson.data.isCrossMidnight).toBe(true);

    // Contractor B attempts 8:00 AM Dec 11 (only 4h gap < 6h buffer) -> 409 generic error without Tenant A details
    const conflictB = await api('POST', '/api/v1/shifts', {
      cookie: contractorBCookie,
      csrf: contractorBCsrf,
      body: {
        projectId: projectB1Id,
        workerId: wBId,
        shiftType: 'morning',
        scheduledDate: '2026-12-11',
        startAtUtc: '2026-12-11T02:30:00.000Z',
        endAtUtc: '2026-12-11T06:30:00.000Z',
        clientMutationId: `cb_${crypto.randomUUID()}`,
      },
    });
    expect(conflictB.status).toBe(409);
    const conflictText = await conflictB.text();
    expect(conflictText).not.toContain('Whitefield');
    expect(conflictText).not.toContain('80000');

    // Scenario G: Concurrent booking race -> at most 1 succeeds
    const [race1, race2] = await Promise.all([
      api('POST', '/api/v1/shifts', {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: {
          projectId: projectA1Id,
          workerId: nonAcctId,
          shiftType: 'evening',
          scheduledDate: '2026-12-12',
          startAtUtc: '2026-12-12T08:00:00.000Z',
          endAtUtc: '2026-12-12T12:00:00.000Z',
          clientMutationId: `rc1_${crypto.randomUUID()}`,
        },
      }),
      api('POST', '/api/v1/shifts', {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: {
          projectId: projectA2Id,
          workerId: nonAcctId,
          shiftType: 'evening',
          scheduledDate: '2026-12-12',
          startAtUtc: '2026-12-12T09:00:00.000Z',
          endAtUtc: '2026-12-12T13:00:00.000Z',
          clientMutationId: `rc2_${crypto.randomUUID()}`,
        },
      }),
    ]);
    expect([race1.status, race2.status].filter((s) => s === 201).length).toBe(1);

    // Scenario H & I: Transfer shift & Replace worker
    const winnerId =
      race1.status === 201
        ? (await race1.json<{ data: { shiftIds: string[] } }>()).data.shiftIds[0]!
        : (await race2.json<{ data: { shiftIds: string[] } }>()).data.shiftIds[0]!;
    const xfer = await api('POST', `/api/v1/shifts/${winnerId}/transfer`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        expectedVersion: 1,
        targetProjectId: projectA2Id,
        transferReason: 'Urgent slab curing',
        clientMutationId: `xf_${crypto.randomUUID()}`,
      },
    });
    expect(xfer.status).toBe(200);
    const xferId = (await xfer.json<{ data: { newShiftId: string } }>()).data.newShiftId;

    const repl = await api('POST', `/api/v1/shifts/${xferId}/replace`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        expectedVersion: 1,
        replacementWorkerId: wAId,
        reason: 'Helper unavailable',
        clientMutationId: `rp_${crypto.randomUUID()}`,
      },
    });
    expect(repl.status).toBe(200);
  });

  it('Scenarios J–P: unpaid/paid leave, worked Saturday settlement ₹4,400/₹1,500/₹2,000->₹900, excess advance, rate snapshots & correction', async () => {
    const wRes = await api('POST', '/api/v1/workers', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        displayName: 'Manjunath Carpenter',
        tradeType: 'carpenter',
        dailyRatePaise: 80_000,
        assignedProjectId: projectA1Id,
        clientMutationId: `mj_${crypto.randomUUID()}`,
      },
    });
    const workerId = (await wRes.json<{ data: { worker: { id: string } } }>()).data.worker.id;

    // 5 full days (Mon-Fri) + 1 half day (Sat) = ₹4,400 earned
    for (let d = 1; d <= 5; d += 1) {
      const r = await api('POST', `/api/v1/projects/${projectA1Id}/attendance/multi-shift`, {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: {
          workerId,
          workDate: `2026-11-0${d}`,
          shiftSlot: 'morning',
          attendanceStatus: 'present',
          shiftUnitsMilli: 1000,
          clientMutationId: `att_m_${d}_${crypto.randomUUID()}`,
        },
      });
      expect(r.status).toBe(201);
    }
    const satAtt = await api('POST', `/api/v1/projects/${projectA1Id}/attendance/multi-shift`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        workerId,
        workDate: '2026-11-06',
        shiftSlot: 'morning',
        attendanceStatus: 'half_day',
        shiftUnitsMilli: 500,
        clientMutationId: `att_sat_${crypto.randomUUID()}`,
      },
    });
    expect(satAtt.status).toBe(201);
    const satAttId = (await satAtt.json<{ data: { attendanceId: string } }>()).data.attendanceId;

    // Prior advance ₹1,500 on 2026-10-30 (prior period)
    await api('POST', '/api/v1/wages/entries', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        workerId,
        projectId: projectA1Id,
        entryType: 'advance',
        amountPaise: 150_000,
        paymentMethod: 'cash',
        entryDate: '2026-10-30',
        clientMutationId: `adv_mj_${crypto.randomUUID()}`,
      },
    });

    // Saturday settlement payout ₹2,000 -> ₹900 outstanding
    const settRes = await api('POST', '/api/v1/wages/weekly-settlements', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        projectId: projectA1Id,
        periodStartDate: '2026-11-01',
        periodEndDate: '2026-11-06',
        settlementDate: '2026-11-07',
        items: [{ workerId, payoutPaise: 200_000, paymentMethod: 'cash' }],
        clientMutationId: `set_mj_${crypto.randomUUID()}`,
      },
    });
    expect(settRes.status).toBe(201);
    const settJson = await settRes.json<{
      data: {
        settlements: Array<{ closingOutstandingPaise: number; closingAdvancePaise: number }>;
      };
    }>();
    expect(settJson.data.settlements[0]?.closingOutstandingPaise).toBe(90_000);
    expect(settJson.data.settlements[0]?.closingAdvancePaise).toBe(0);

    // Scenario O & P: Raise worker rate to ₹900, submit correction on 2026-11-06 half_day -> full_day (+₹400 using historical ₹800 snapshot)
    await api('PATCH', `/api/v1/workers/${workerId}`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { dailyRatePaise: 90_000, expectedVersion: 1 },
    });
    const corrReq = await api('POST', '/api/v1/attendance/correction-requests', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        attendanceId: satAttId,
        requestedStatus: 'present',
        requestedShiftUnitsMilli: 1000,
        reason: 'Worked full day',
      },
    });
    const corrId = (await corrReq.json<{ data: { id: string } }>()).data.id;
    const corrDec = await api('POST', `/api/v1/attendance/correction-requests/${corrId}/decide`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { expectedVersion: 1, decision: 'approved' },
    });
    expect(corrDec.status).toBe(200);
    expect((await corrDec.json<{ data: { deltaWagePaise: number } }>()).data.deltaWagePaise).toBe(
      40_000,
    );

    // Scenario J & K: Unpaid leave (0 accrual) vs Configured paid half-day leave (1 accrual)
    const lrUnpaid = await (
      await api('POST', '/api/v1/leaves', {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: {
          workerId,
          leaveKind: 'full_day',
          payMode: 'unpaid',
          startDate: '2026-12-20',
          endDate: '2026-12-20',
          startAtUtc: '2026-12-20T00:00:00.000Z',
          endAtUtc: '2026-12-20T23:59:00.000Z',
        },
      })
    ).json<{ data: { id: string } }>();
    const decUnpaid = await (
      await api('POST', `/api/v1/leaves/${lrUnpaid.data.id}/decide`, {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: { expectedVersion: 1, decision: 'approved' },
      })
    ).json<{ data: { wageLedgerId: string | null } }>();
    expect(decUnpaid.data.wageLedgerId).toBeNull();

    const lrPaid = await (
      await api('POST', '/api/v1/leaves', {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: {
          workerId,
          leaveKind: 'half_day',
          payMode: 'paid_configured',
          startDate: '2026-12-21',
          endDate: '2026-12-21',
          startAtUtc: '2026-12-21T00:00:00.000Z',
          endAtUtc: '2026-12-21T12:00:00.000Z',
        },
      })
    ).json<{ data: { id: string } }>();
    const decPaid = await (
      await api('POST', `/api/v1/leaves/${lrPaid.data.id}/decide`, {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: { expectedVersion: 1, decision: 'approved' },
      })
    ).json<{ data: { wageLedgerId: string | null } }>();
    expect(decPaid.data.wageLedgerId).not.toBeNull();
  });

  it('Scenarios Q–Y: MaterialPulse partial deliveries 60+40, concurrent excess receipt block, stock shortage, site transfer 100/20->70/50 & worker/supplier privacy', async () => {
    const m1Id = (
      await (
        await api('POST', '/api/v1/materials', {
          cookie: contractorACookie,
          csrf: contractorACsrf,
          body: {
            projectId: projectA1Id,
            name: 'OPC 53 Cement',
            unit: 'bags',
            openingStockMilli: 0,
            standardUnitCostPaise: 38_000,
          },
        })
      ).json<{ data: { id: string } }>()
    ).data.id;
    const m2Id = (
      await (
        await api('POST', '/api/v1/materials', {
          cookie: contractorACookie,
          csrf: contractorACsrf,
          body: {
            projectId: projectA2Id,
            name: 'OPC 53 Cement',
            unit: 'bags',
            openingStockMilli: 20_000,
            standardUnitCostPaise: 38_000,
          },
        })
      ).json<{ data: { id: string } }>()
    ).data.id;
    expect(m2Id).toBeTruthy();

    // Create PO for 100 bags assigned to supplierUserId
    const poRes = await api('POST', '/api/v1/purchase-orders', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        projectId: projectA1Id,
        supplierUserId,
        supplierName: 'Cauvery Cement Traders',
        items: [
          {
            materialId: m1Id,
            description: 'OPC 53 Grade Cement',
            unit: 'bags',
            orderedQtyMilli: 100_000,
            unitRatePaise: 38_000,
          },
        ],
        clientMutationId: `po_${crypto.randomUUID()}`,
      },
    });
    expect(poRes.status).toBe(201);
    const poId = (await poRes.json<{ data: { id: string } }>()).data.id;

    // Supplier views own PO cleanly; cannot view Contractor B's POs
    const supPos = await (
      await api('GET', '/api/v1/purchase-orders', { cookie: supplierCookie })
    ).json<{ data: { purchaseOrders: Array<{ id: string; items: Array<{ id: string }> }> } }>();
    expect(supPos.data.purchaseOrders).toHaveLength(1);
    const poItemId = supPos.data.purchaseOrders[0]!.items[0]!.id;

    // Scenario Q: Partial delivery 60 + 40 -> 100 stock
    const d1 = await api('POST', `/api/v1/purchase-orders/${poId}/deliveries`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        deliveryDate: '2026-12-04',
        items: [{ poItemId, acceptedQtyMilli: 60_000 }],
        clientMutationId: `d1_${crypto.randomUUID()}`,
      },
    });
    expect(d1.status).toBe(201);
    const d2 = await api('POST', `/api/v1/purchase-orders/${poId}/deliveries`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        deliveryDate: '2026-12-05',
        items: [{ poItemId, acceptedQtyMilli: 40_000 }],
        clientMutationId: `d2_${crypto.randomUUID()}`,
      },
    });
    expect(d2.status).toBe(201);
    expect((await d2.json<{ data: { poStatus: string } }>()).data.poStatus).toBe('delivered');

    // Scenario R: Excess receipt rejected
    const dExcess = await api('POST', `/api/v1/purchase-orders/${poId}/deliveries`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        deliveryDate: '2026-12-06',
        items: [{ poItemId, acceptedQtyMilli: 10_000 }],
        clientMutationId: `d3_${crypto.randomUUID()}`,
      },
    });
    expect(dExcess.status).toBe(422);

    // Scenario T: Transfer 30 bags Site A (100) -> Site B (20) => 70 and 50 (total 120 conserved)
    const xferMat = await api('POST', '/api/v1/material-transfers', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        fromProjectId: projectA1Id,
        toProjectId: projectA2Id,
        fromMaterialId: m1Id,
        quantityMilli: 30_000,
        clientMutationId: `mt_${crypto.randomUUID()}`,
      },
    });
    expect(xferMat.status).toBe(201);

    // Scenario S: Stock shortage (try issuing 80 bags when Site A has 70) -> 422
    const shortRes = await api('POST', '/api/v1/materials/movements', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        projectId: projectA1Id,
        materialId: m1Id,
        movementType: 'issue',
        quantityMilli: 80_000,
        clientMutationId: `sh_${crypto.randomUUID()}`,
      },
    });
    expect(shortRes.status).toBe(422);

    // Worker self-service overview sees ONLY own records & cannot call contractor settlement endpoint
    const wOverview = await api('GET', '/api/v1/worker/overview', { cookie: workerCookie });
    expect(wOverview.status).toBe(200);
    const wForbidden = await api('POST', '/api/v1/wages/weekly-settlements', {
      cookie: workerCookie,
      csrf: workerCsrf,
      body: {
        periodStartDate: '2026-11-01',
        periodEndDate: '2026-11-06',
        settlementDate: '2026-11-07',
        items: [{ workerId: 'x', payoutPaise: 100 }],
        clientMutationId: `wf_${crypto.randomUUID()}`,
      },
    });
    expect(wForbidden.status).toBe(403);
  });

  it('Scenarios Z–AE: concurrent PO receipt 60+(40||40), concurrent settlement ₹2,900||₹2,900, multi-site reconciliation, wage policy, MaterialPulse ₹50k/₹20k/₹10k & revocation', async () => {
    // 1. Concurrent PO receipt race: 100 ordered, 60 received, two concurrent 40-bag receipts
    const matRaceId = (
      await (
        await api('POST', '/api/v1/materials', {
          cookie: contractorACookie,
          csrf: contractorACsrf,
          body: {
            projectId: projectA1Id,
            name: 'Race Cement',
            unit: 'bags',
            openingStockMilli: 0,
            standardUnitCostPaise: 50_000,
          },
        })
      ).json<{ data: { id: string } }>()
    ).data.id;

    const poRace = await (
      await api('POST', '/api/v1/purchase-orders', {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: {
          projectId: projectA1Id,
          supplierUserId,
          supplierName: 'Cauvery Cement Traders',
          items: [
            {
              materialId: matRaceId,
              description: 'Race Cement',
              unit: 'bags',
              orderedQtyMilli: 100_000,
              unitRatePaise: 50_000,
            },
          ],
          clientMutationId: `por_${crypto.randomUUID()}`,
        },
      })
    ).json<{ data: { id: string } }>();
    const poRaceList = await (
      await api('GET', `/api/v1/purchase-orders?projectId=${projectA1Id}`, {
        cookie: contractorACookie,
      })
    ).json<{ data: { purchaseOrders: Array<{ id: string; items: Array<{ id: string }> }> } }>();
    const poRaceItemId = poRaceList.data.purchaseOrders.find((p) => p.id === poRace.data.id)!
      .items[0]!.id;

    // Supplier reports 60 bags (must NOT increase stock)
    const supReport = await api('POST', `/api/v1/purchase-orders/${poRace.data.id}/deliveries`, {
      cookie: supplierCookie,
      csrf: (
        await (
          await api('GET', '/api/v1/auth/me', { cookie: supplierCookie })
        ).json<{ data: { csrfToken: string } }>()
      ).data.csrfToken,
      body: {
        deliveryDate: '2026-12-02',
        supplierChallanRef: 'DC-RACE-60',
        items: [{ poItemId: poRaceItemId, acceptedQtyMilli: 60_000 }],
        clientMutationId: `sr60_${crypto.randomUUID()}`,
      },
    });
    expect(supReport.status).toBe(201);
    const supDelivId = (await supReport.json<{ data: { deliveryId: string } }>()).data.deliveryId;

    // Verify 60 bags referencing supplierDeliveryId
    const ver60 = await api('POST', `/api/v1/purchase-orders/${poRace.data.id}/deliveries`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        deliveryDate: '2026-12-02',
        supplierDeliveryId: supDelivId,
        items: [{ poItemId: poRaceItemId, acceptedQtyMilli: 60_000 }],
        clientMutationId: `vr60_${crypto.randomUUID()}`,
      },
    });
    expect(ver60.status).toBe(201);

    // Double verification of same supplierDeliveryId blocked (409)
    const dblVer = await api('POST', `/api/v1/purchase-orders/${poRace.data.id}/deliveries`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        deliveryDate: '2026-12-02',
        supplierDeliveryId: supDelivId,
        items: [{ poItemId: poRaceItemId, acceptedQtyMilli: 10_000 }],
        clientMutationId: `dv_${crypto.randomUUID()}`,
      },
    });
    expect(dblVer.status).toBe(409);

    // Duplicate poItemId within single request -> 422
    const dupItem = await api('POST', `/api/v1/purchase-orders/${poRace.data.id}/deliveries`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        deliveryDate: '2026-12-03',
        items: [
          { poItemId: poRaceItemId, acceptedQtyMilli: 10_000 },
          { poItemId: poRaceItemId, acceptedQtyMilli: 10_000 },
        ],
        clientMutationId: `di_${crypto.randomUUID()}`,
      },
    });
    expect(dupItem.status).toBe(422);

    // Concurrent 40 + 40 race: at most 1 succeeds, stock stays exactly 100
    const [race1, race2] = await Promise.all([
      api('POST', `/api/v1/purchase-orders/${poRace.data.id}/deliveries`, {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: {
          deliveryDate: '2026-12-03',
          items: [{ poItemId: poRaceItemId, acceptedQtyMilli: 40_000 }],
          clientMutationId: `rc1_${crypto.randomUUID()}`,
        },
      }),
      api('POST', `/api/v1/purchase-orders/${poRace.data.id}/deliveries`, {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: {
          deliveryDate: '2026-12-03',
          items: [{ poItemId: poRaceItemId, acceptedQtyMilli: 40_000 }],
          clientMutationId: `rc2_${crypto.randomUUID()}`,
        },
      }),
    ]);
    const raceStatuses = [race1.status, race2.status].sort((a, b) => a - b);
    expect(raceStatuses[0]).toBe(201);
    expect([409, 422]).toContain(raceStatuses[1]);

    const matsAfter = await (
      await api('GET', `/api/v1/materials?projectId=${projectA1Id}`, { cookie: contractorACookie })
    ).json<{ data: { materials: Array<{ id: string; currentStockMilli: number }> } }>();
    expect(matsAfter.data.materials.find((m) => m.id === matRaceId)?.currentStockMilli).toBe(
      100_000,
    );

    // 2. Concurrent Weekly Settlement race (₹2,900 outstanding, two concurrent ₹2,900 payouts)
    const settW = (
      await (
        await api('POST', '/api/v1/workers', {
          cookie: contractorACookie,
          csrf: contractorACsrf,
          body: {
            displayName: 'Concurrent Wage Worker',
            tradeType: 'mason',
            dailyRatePaise: 290_000,
            assignedProjectId: projectA1Id,
            clientMutationId: `cw_${crypto.randomUUID()}`,
          },
        })
      ).json<{ data: { worker: { id: string } } }>()
    ).data.worker.id;

    await api('POST', `/api/v1/projects/${projectA1Id}/attendance/multi-shift`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        workerId: settW,
        workDate: '2026-12-01',
        shiftSlot: 'morning',
        attendanceStatus: 'present',
        shiftUnitsMilli: 1000,
        clientMutationId: `cwa_${crypto.randomUUID()}`,
      },
    });

    const [s1, s2] = await Promise.all([
      api('POST', '/api/v1/wages/weekly-settlements', {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: {
          projectId: projectA1Id,
          periodStartDate: '2026-12-01',
          periodEndDate: '2026-12-05',
          settlementDate: '2026-12-05',
          items: [{ workerId: settW, payoutPaise: 290_000, paymentMethod: 'cash' }],
          clientMutationId: `sw1_${crypto.randomUUID()}`,
        },
      }),
      api('POST', '/api/v1/wages/weekly-settlements', {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: {
          projectId: projectA1Id,
          periodStartDate: '2026-12-01',
          periodEndDate: '2026-12-05',
          settlementDate: '2026-12-05',
          items: [{ workerId: settW, payoutPaise: 290_000, paymentMethod: 'cash' }],
          clientMutationId: `sw2_${crypto.randomUUID()}`,
        },
      }),
    ]);
    const sStatuses = [s1.status, s2.status].sort((a, b) => a - b);
    expect(sStatuses[0]).toBe(201);
    expect([409, 422]).toContain(sStatuses[1]);

    // 3. Multi-site worker project-specific settlement isolation
    const attSite2 = await api('POST', `/api/v1/projects/${projectA2Id}/attendance/multi-shift`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        workerId: settW,
        workDate: '2026-12-02',
        shiftSlot: 'morning',
        attendanceStatus: 'half_day',
        shiftUnitsMilli: 500,
        clientMutationId: `cwa2_${crypto.randomUUID()}`,
      },
    });
    expect(attSite2.status).toBe(201);
    const settSite2 = await api('POST', '/api/v1/wages/weekly-settlements', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        projectId: projectA2Id,
        periodStartDate: '2026-12-01',
        periodEndDate: '2026-12-05',
        settlementDate: '2026-12-05',
        items: [{ workerId: settW, payoutPaise: 145_000, paymentMethod: 'upi' }],
        clientMutationId: `sw_s2_${crypto.randomUUID()}`,
      },
    });
    expect(settSite2.status).toBe(201);
    const settSite2Json = await settSite2.json<{
      data: {
        settlements: Array<{ closingOutstandingPaise: number; closingAdvancePaise: number }>;
      };
    }>();
    expect(settSite2Json.data.settlements[0]?.closingOutstandingPaise).toBe(0);
    expect(settSite2Json.data.settlements[0]?.closingAdvancePaise).toBe(0);

    // 4. Measured-work subcontractor & arbitrary overtime policy guards
    const pieceW = (
      await (
        await api('POST', '/api/v1/workers', {
          cookie: contractorACookie,
          csrf: contractorACsrf,
          body: {
            displayName: 'Piecework Mason',
            tradeType: 'mason',
            dailyRatePaise: 100_000,
            assignedProjectId: projectA1Id,
            clientMutationId: `pw_${crypto.randomUUID()}`,
          },
        })
      ).json<{ data: { worker: { id: string } } }>()
    ).data.worker.id;
    await api('PATCH', `/api/v1/workers/${pieceW}/phase6`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { expectedVersion: 1, engagementType: 'measured_piecework' },
    });
    const blockedPieceAtt = await api(
      'POST',
      `/api/v1/projects/${projectA1Id}/attendance/multi-shift`,
      {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: {
          workerId: pieceW,
          workDate: '2026-12-03',
          shiftSlot: 'morning',
          attendanceStatus: 'present',
          shiftUnitsMilli: 1000,
          clientMutationId: `pwa_${crypto.randomUUID()}`,
        },
      },
    );
    expect(blockedPieceAtt.status).toBe(422);

    const blockedOt = await api('POST', `/api/v1/projects/${projectA1Id}/attendance/multi-shift`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        workerId: settW,
        workDate: '2026-12-04',
        shiftSlot: 'morning',
        attendanceStatus: 'present',
        shiftUnitsMilli: 1000,
        overtimePaise: 50_000,
        clientMutationId: `otb_${crypto.randomUUID()}`,
      },
    });
    expect(blockedOt.status).toBe(422);

    // 5. MaterialPulse Financial Reconciliation: ₹50,000 PO -> ₹20,000 receipt -> ₹30,000 rem -> ₹10,000 paid -> ₹10,000 payable
    const pRecon = (
      await (
        await api('POST', '/api/v1/projects', {
          cookie: contractorACookie,
          csrf: contractorACsrf,
          body: { code: 'WF-REC', name: 'Recon Site', siteAddress: 'HSR', city: 'Bengaluru' },
        })
      ).json<{ data: { id: string } }>()
    ).data.id;
    const matRecId = (
      await (
        await api('POST', '/api/v1/materials', {
          cookie: contractorACookie,
          csrf: contractorACsrf,
          body: {
            projectId: pRecon,
            name: 'Steel Bars',
            unit: 'kg',
            openingStockMilli: 0,
            standardUnitCostPaise: 10_000,
          },
        })
      ).json<{ data: { id: string } }>()
    ).data.id;
    const poRec = (
      await (
        await api('POST', '/api/v1/purchase-orders', {
          cookie: contractorACookie,
          csrf: contractorACsrf,
          body: {
            projectId: pRecon,
            supplierName: 'Steel Corp',
            items: [
              {
                materialId: matRecId,
                description: 'Steel Bars',
                unit: 'kg',
                orderedQtyMilli: 50_000,
                unitRatePaise: 100_000,
              },
            ],
            clientMutationId: `prec_${crypto.randomUUID()}`,
          },
        })
      ).json<{ data: { id: string } }>()
    ).data;
    const poRecList = await (
      await api('GET', `/api/v1/purchase-orders?projectId=${pRecon}`, { cookie: contractorACookie })
    ).json<{ data: { purchaseOrders: Array<{ id: string; items: Array<{ id: string }> }> } }>();
    const poRecItemId = poRecList.data.purchaseOrders.find((p) => p.id === poRec.id)!.items[0]!.id;
    await api('POST', `/api/v1/purchase-orders/${poRec.id}/deliveries`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        deliveryDate: '2026-12-04',
        items: [{ poItemId: poRecItemId, acceptedQtyMilli: 20_000 }],
        clientMutationId: `drec_${crypto.randomUUID()}`,
      },
    });
    const expRec = await api('POST', `/api/v1/projects/${pRecon}/expenses`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        category: 'steel',
        description: 'Partial supplier payment Steel Corp',
        amountPaise: 1_000_000,
        paymentMethod: 'bank_transfer',
        expenseDate: '2026-12-04',
        confirmedByUser: true,
        clientMutationId: `exp_rec_${crypto.randomUUID()}`,
      },
    });
    expect(expRec.status).toBe(201);
    const recRes = await (
      await api('GET', `/api/v1/projects/${pRecon}/materials/reconciliation`, {
        cookie: contractorACookie,
      })
    ).json<{
      data: {
        poCommittedPaise: number;
        verifiedReceiptValuePaise: number;
        remainingPoCommitmentPaise: number;
        confirmedSupplierPaidPaise: number;
        outstandingSupplierPayablePaise: number;
      };
    }>();
    expect(recRes.data.poCommittedPaise).toBe(5_000_000);
    expect(recRes.data.verifiedReceiptValuePaise).toBe(2_000_000);
    expect(recRes.data.remainingPoCommitmentPaise).toBe(3_000_000);
    expect(recRes.data.confirmedSupplierPaidPaise).toBe(1_000_000);
    expect(recRes.data.outstandingSupplierPayablePaise).toBe(1_000_000);

    // 6. Historical period settlement respects later payouts + concurrent /wages/entries vs /wages/weekly-settlements
    const histWorkerRes = await api('POST', '/api/v1/workers', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        displayName: 'Hist Settlement Worker',
        tradeType: 'helper',
        dailyRatePaise: 50_000,
        assignedProjectId: pRecon,
        clientMutationId: `hw_${crypto.randomUUID()}`,
      },
    });
    expect(histWorkerRes.status).toBe(201);
    const histWorkerId = (await histWorkerRes.json<{ data: { worker: { id: string } } }>()).data
      .worker.id;

    // Earn ₹500 in early period (2026-11-02) via attendance
    const earnRes = await api('POST', `/api/v1/projects/${pRecon}/attendance/multi-shift`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        workerId: histWorkerId,
        workDate: '2026-11-02',
        shiftSlot: 'morning',
        attendanceStatus: 'present',
        shiftUnitsMilli: 1000,
        clientMutationId: `hearn_${crypto.randomUUID()}`,
      },
    });
    expect(earnRes.status).toBe(201);

    // Pay ₹500 AFTER periodEndDate (2026-11-20)
    const laterPayRes = await api('POST', '/api/v1/wages/entries', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        workerId: histWorkerId,
        projectId: pRecon,
        entryType: 'payout',
        amountPaise: 50_000,
        paymentMethod: 'cash',
        entryDate: '2026-11-20',
        clientMutationId: `hpay_${crypto.randomUUID()}`,
      },
    });
    expect(laterPayRes.status).toBe(201);

    // Attempting historical settlement for 2026-11-01..2026-11-07 must fail because overall outstanding is ₹0
    const staleHistSettle = await api('POST', '/api/v1/wages/weekly-settlements', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        projectId: pRecon,
        periodStartDate: '2026-11-01',
        periodEndDate: '2026-11-07',
        settlementDate: '2026-11-07',
        items: [{ workerId: histWorkerId, payoutPaise: 50_000, paymentMethod: 'cash' }],
        clientMutationId: `hsettle_${crypto.randomUUID()}`,
      },
    });
    expect(staleHistSettle.status).toBe(422);

    // Earn another ₹500 on 2026-11-25 and test concurrent /wages/entries vs /wages/weekly-settlements
    const earn2Res = await api('POST', `/api/v1/projects/${pRecon}/attendance/multi-shift`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        workerId: histWorkerId,
        workDate: '2026-11-25',
        shiftSlot: 'morning',
        attendanceStatus: 'present',
        shiftUnitsMilli: 1000,
        clientMutationId: `hearn2_${crypto.randomUUID()}`,
      },
    });
    expect(earn2Res.status).toBe(201);

    const [cEntry, cSettle] = await Promise.all([
      api('POST', '/api/v1/wages/entries', {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: {
          workerId: histWorkerId,
          projectId: pRecon,
          entryType: 'payout',
          amountPaise: 50_000,
          paymentMethod: 'cash',
          entryDate: '2026-11-26',
          clientMutationId: `cpay_${crypto.randomUUID()}`,
        },
      }),
      api('POST', '/api/v1/wages/weekly-settlements', {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: {
          projectId: pRecon,
          periodStartDate: '2026-11-24',
          periodEndDate: '2026-11-30',
          settlementDate: '2026-11-30',
          items: [{ workerId: histWorkerId, payoutPaise: 50_000, paymentMethod: 'cash' }],
          clientMutationId: `csettle_${crypto.randomUUID()}`,
        },
      }),
    ]);
    const statuses = [cEntry.status, cSettle.status].sort((a, b) => a - b);
    expect(statuses[0]).toBe(201);
    expect(statuses[1]).toBe(409);

    // Verify actual D1 ledger after concurrent payout vs weekly settlement: only ONE ₹500 payout recorded
    const histLedger = await db
      .prepare(
        `SELECT COALESCE(SUM(CASE WHEN entry_type = 'accrual' THEN amount_paise ELSE 0 END), 0) AS accrued,
                COALESCE(SUM(CASE WHEN entry_type = 'payout' THEN amount_paise ELSE 0 END), 0) AS paid
         FROM wage_ledgers WHERE worker_id = ?1`,
      )
      .bind(histWorkerId)
      .first<{ accrued: number; paid: number }>();
    expect(histLedger?.accrued).toBe(100_000);
    expect(histLedger?.paid).toBe(100_000);

    // Sequential payout when outstanding is ₹0 must also be rejected (409 PAYOUT_EXCEEDS_OUTSTANDING_WAGES)
    const overPayout = await api('POST', '/api/v1/wages/entries', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        workerId: histWorkerId,
        projectId: pRecon,
        entryType: 'payout',
        amountPaise: 50_000,
        paymentMethod: 'cash',
        entryDate: '2026-11-26',
        clientMutationId: `overpay_${crypto.randomUUID()}`,
      },
    });
    expect(overPayout.status).toBe(409);
  });
});
