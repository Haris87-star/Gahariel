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

function createVirtualPasskey() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = publicKey.export({ format: 'jwk' }) as { x: string; y: string };
  const credIdBytes = crypto.randomBytes(32);
  const credId = toBase64Url(credIdBytes);
  const xBytes = fromBase64Url(jwk.x);
  const yBytes = fromBase64Url(jwk.y);
  const coseKey = new Uint8Array([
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
    ...xBytes,
    0x22,
    0x58,
    0x20,
    ...yBytes,
  ]);
  return {
    credId,
    makeRegistrationResponse(challengeB64Url: string, rpId: string, origin: string) {
      const rpHash = new Uint8Array(crypto.createHash('sha256').update(rpId).digest());
      const aaguid = new Uint8Array(16);
      const lenBytes = new Uint8Array([0, credIdBytes.length]);
      const authData = concatBytes([
        rpHash,
        new Uint8Array([0x45]),
        uint32BE(0),
        aaguid,
        lenBytes,
        credIdBytes,
        coseKey,
      ]);
      const attestationObj = concatBytes([
        new Uint8Array([0xa3]),
        new Uint8Array([0x63, 0x66, 0x6d, 0x74]),
        new Uint8Array([0x64, 0x6e, 0x6f, 0x6e, 0x65]),
        new Uint8Array([0x67, 0x61, 0x74, 0x74, 0x53, 0x74, 0x6d, 0x74]),
        new Uint8Array([0xa0]),
        new Uint8Array([0x68, 0x61, 0x75, 0x74, 0x68, 0x44, 0x61, 0x74, 0x61]),
        new Uint8Array([0x59, (authData.length >> 8) & 0xff, authData.length & 0xff]),
        authData,
      ]);
      const clientDataJSON = toBase64Url(
        new TextEncoder().encode(
          JSON.stringify({ type: 'webauthn.create', challenge: challengeB64Url, origin }),
        ),
      );
      return {
        id: credId,
        rawId: credId,
        type: 'public-key',
        response: {
          clientDataJSON,
          attestationObject: toBase64Url(attestationObj),
          transports: ['internal'],
        },
        clientExtensionResults: {},
        authenticatorAttachment: 'platform',
      };
    },
    privateKey,
  };
}

describe('Mobile-to-Web API Parity, Cross-Platform Persistence & Local Load Benchmark', () => {
  let platform: PlatformProxy;
  let db: D1Database;
  let tempDir: string;
  const app = createApp();
  const origin = 'http://127.0.0.1:5173';
  const testerCode = 'pilot-test-secret-code';
  const testerHash = crypto.createHash('sha256').update(testerCode).digest('hex');

  function envBase() {
    return {
      DB: db,
      APP_ENV: 'development',
      APP_VERSION: '0.12.5-mobile-beta',
      STORAGE_MODE: 'deferred',
      PUBLIC_PROFILES_ENABLED: 'true',
      ALLOWED_ORIGIN: origin,
      EXPECTED_ORIGIN: origin,
      RP_ID: '127.0.0.1',
      RP_NAME: 'Gahariel',
      REGISTRATION_MODE: 'restricted',
      TESTER_ACCESS_CODE_SHA256: testerHash,
    };
  }

  async function api(
    method: string,
    urlPath: string,
    opts?: { cookie?: string; csrf?: string; body?: unknown },
  ) {
    const headers: Record<string, string> = { Origin: origin };
    if (opts?.cookie) headers.Cookie = opts.cookie;
    if (opts?.csrf) headers['X-CSRF-Token'] = opts.csrf;
    if (opts?.body !== undefined) headers['Content-Type'] = 'application/json';
    return app.request(
      `http://127.0.0.1${urlPath}`,
      {
        method,
        headers,
        body: opts?.body !== undefined ? JSON.stringify(opts.body) : null,
      },
      envBase(),
    );
  }

  function extractAuth(res: Response) {
    const raw = res.headers.get('set-cookie') ?? '';
    const session = raw.match(/nn_session=[^;]+/)?.[0] ?? '';
    const csrfCookie = raw.match(/nn_csrf=[^;]+/)?.[0] ?? '';
    return { cookie: [session, csrfCookie].filter(Boolean).join('; ') };
  }

  let contractor = { cookie: '', csrf: '', tenantId: '', projectId: '' };

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gahariel-mob-parity-'));
    platform = await getPlatformProxy({
      configPath: path.resolve(process.cwd(), 'apps/api/wrangler.toml'),
      persist: { path: tempDir },
    });
    db = platform.env.DB as D1Database;
    const migrationsDir = path.resolve(process.cwd(), 'db/migrations');
    for (const f of fs
      .readdirSync(migrationsDir)
      .filter((n) => n.endsWith('.sql'))
      .sort()) {
      await applySqlFile(db, path.join(migrationsDir, f));
    }

    const passkey = createVirtualPasskey();
    const regOpt = await api('POST', '/api/v1/auth/register/options', {
      body: {
        email: 'mobile-parity@gahariel.test',
        displayName: 'Parity Contractor',
        businessName: 'Parity Builders',
        businessCity: 'Bengaluru',
        testerAccessCode: testerCode,
      },
    });
    expect(regOpt.status).toBe(200);
    const optBody: { data: { challengeId: string; options: { challenge: string } } } =
      await regOpt.json();
    const optData = optBody.data;
    const att = passkey.makeRegistrationResponse(optData.options.challenge, '127.0.0.1', origin);
    const regVer = await api('POST', '/api/v1/auth/register/verify', {
      body: {
        challengeId: optData.challengeId,
        credential: att,
        businessName: 'Parity Builders',
        businessCity: 'Bengaluru',
      },
    });
    expect(regVer.status).toBe(201);
    const auth = extractAuth(regVer);
    const meRes = await api('GET', '/api/v1/auth/me', { cookie: auth.cookie });
    const meBody: {
      data: { csrfToken: string; activeMembership: { tenantId: string } };
    } = await meRes.json();
    const meData = meBody.data;

    const trialRes = await api('POST', '/api/v1/billing/trial/activate', {
      cookie: auth.cookie,
      csrf: meData.csrfToken,
      body: {
        confirmedByUser: true,
        clientMutationId: `mob_tr_${Date.now()}`,
      },
    });
    expect(trialRes.status).toBe(201);

    const projRes = await api('POST', '/api/v1/projects', {
      cookie: auth.cookie,
      csrf: meData.csrfToken,
      body: {
        code: 'IND-01',
        name: 'Indiranagar Residence',
        siteAddress: '100 Feet Road, Indiranagar',
        city: 'Bengaluru',
      },
    });
    expect(projRes.status).toBe(201);
    const projBody: {
      data: { id?: string; projectId?: string; project?: { id: string } };
    } = await projRes.json();
    const projId = projBody.data.project?.id ?? projBody.data.projectId ?? projBody.data.id ?? '';
    expect(projId.length).toBeGreaterThan(0);

    contractor = {
      cookie: auth.cookie,
      csrf: meData.csrfToken,
      tenantId: meData.activeMembership.tenantId,
      projectId: projId,
    };
  });

  afterAll(async () => {
    await platform.dispose();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('verifies exact Flutter expense, saturday-summary, export, VoiceOS, sync/batch & directory parity', async () => {
    const today = new Date().toISOString().slice(0, 10);

    // 1. Mobile-exact expense creation
    const expRes = await api('POST', '/api/v1/expenses', {
      cookie: contractor.cookie,
      csrf: contractor.csrf,
      body: {
        projectId: contractor.projectId,
        expenseScope: 'project',
        category: 'steel',
        description: 'Steel bars',
        paymentMethod: 'cash',
        amountPaise: 120000,
        taxPaise: 0,
        expenseDate: today,
        paymentState: 'paid',
        confirmedByUser: true,
        clientMutationId: `mob_exp_${Date.now()}`,
      },
    });
    expect(expRes.status).toBe(201);

    // 2. Mobile-exact Saturday summary parsing (statement.*)
    const satRes = await api(
      'GET',
      `/api/v1/accounts/saturday-summary?startDate=${today}&endDate=${today}`,
      { cookie: contractor.cookie },
    );
    expect(satRes.status).toBe(200);
    const satJson: {
      data: {
        statement: {
          customerInflowPaise: number;
          totalConstructionCashOutflowPaise: number;
          netConstructionCashflowPaise: number;
        };
      };
    } = await satRes.json();
    expect(satJson.data.statement.totalConstructionCashOutflowPaise).toBeGreaterThanOrEqual(120000);
    expect(typeof satJson.data.statement.netConstructionCashflowPaise).toBe('number');

    // 3. Mobile-exact Export & Share (POST /api/v1/exports/generate)
    const exportRes = await api('POST', '/api/v1/exports/generate', {
      cookie: contractor.cookie,
      csrf: contractor.csrf,
      body: {
        category: 'saturday_accounts',
        format: 'csv',
        locale: 'en',
        period: 'weekly',
        limit: 200,
        offset: 0,
      },
    });
    expect(exportRes.status).toBe(200);
    const csvText = await exportRes.text();
    expect(csvText.length).toBeGreaterThan(20);

    // 4. Mobile-exact VoiceOS interpret + confirm
    const vInt = await api('POST', '/api/v1/voice/interpret', {
      cookie: contractor.cookie,
      csrf: contractor.csrf,
      body: {
        locale: 'en-IN',
        inputMode: 'browser_asr',
        transcriptText: 'Add a cement expense of 5000 rupees',
        projectId: contractor.projectId,
        referenceDate: today,
        clientMutationId: `mob_voi_${Date.now()}`,
      },
    });
    expect(vInt.status).toBe(201);
    const vIntBody: { data: { draft: { id: string; version: number } } } = await vInt.json();
    const vDraft = vIntBody.data.draft;
    const vConf = await api('POST', `/api/v1/voice/drafts/${vDraft.id}/confirm`, {
      cookie: contractor.cookie,
      csrf: contractor.csrf,
      body: {
        expectedVersion: vDraft.version,
        confirmedByUser: true,
        clientMutationId: `mob_vcf_${Date.now()}`,
      },
    });
    expect(vConf.status).toBe(200);

    // 5. Mobile-exact offline sync/batch schema
    const syncMutId = `mob_sync_${Date.now()}`;
    const syncRes = await api('POST', '/api/v1/sync/batch', {
      cookie: contractor.cookie,
      csrf: contractor.csrf,
      body: {
        items: [
          {
            clientMutationId: syncMutId,
            projectId: contractor.projectId,
            operation: 'expense_create',
            schemaVersion: 1,
            businessDate: today,
            confirmedByUser: true,
            payload: {
              projectId: contractor.projectId,
              expenseScope: 'project',
              category: 'sand',
              description: 'Offline Sand',
              paymentMethod: 'cash',
              amountPaise: 300000,
              taxPaise: 0,
              expenseDate: today,
            },
          },
        ],
      },
    });
    expect(syncRes.status).toBe(200);
    const syncJson: {
      data: { results: Array<{ status: string }> };
    } = await syncRes.json();
    expect(syncJson.data.results[0]?.status).toBe('synced');

    // 6. All repaired mobile directory routes return 200
    for (const route of [
      '/api/v1/leads',
      '/api/v1/competitive-quotes',
      '/api/v1/suppliers',
      '/api/v1/projects',
    ]) {
      const r = await api('GET', route, { cookie: contractor.cookie });
      expect(r.status).toBe(200);
    }
  });

  it('measures local Miniflare D1 concurrent load benchmark (60 requests, concurrency 10)', async () => {
    const totalRequests = 60;
    const concurrency = 10;
    const latenciesMs: number[] = [];
    let failures = 0;

    const started = performance.now();
    let idx = 0;
    async function worker() {
      while (idx < totalRequests) {
        const myIdx = idx++;
        const t0 = performance.now();
        const pathUrl =
          myIdx % 3 === 0
            ? '/api/v1/health'
            : myIdx % 3 === 1
              ? '/api/v1/projects'
              : '/api/v1/suppliers';
        const res = await api('GET', pathUrl, { cookie: contractor.cookie });
        latenciesMs.push(performance.now() - t0);
        if (res.status !== 200) failures++;
      }
    }
    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    const elapsedSec = (performance.now() - started) / 1000;
    latenciesMs.sort((a, b) => a - b);
    const p50 = latenciesMs[Math.floor(latenciesMs.length * 0.5)] ?? 0;
    const p95 = latenciesMs[Math.floor(latenciesMs.length * 0.95)] ?? 0;
    const p99 = latenciesMs[Math.floor(latenciesMs.length * 0.99)] ?? 0;
    const rps = totalRequests / elapsedSec;

    console.log(
      JSON.stringify({
        localLoadBenchmark: {
          totalRequests,
          concurrency,
          failures,
          rps: Number(rps.toFixed(1)),
          p50Ms: Number(p50.toFixed(2)),
          p95Ms: Number(p95.toFixed(2)),
          p99Ms: Number(p99.toFixed(2)),
        },
      }),
    );
    expect(failures).toBe(0);
    expect(p95).toBeLessThan(2500);
  });

  it('reproduces and verifies P0-01..P0-04 VoiceOS shorthand, worker trades, attendance & correction contracts', async () => {
    const today = new Date().toISOString().slice(0, 10);

    // 1. VoiceOS manual_text shorthand: "glass 8000", "cement 5000", "Received 50000"
    for (const [utterance, expectedIntent, expectedPaise] of [
      ['glass 8000', 'record_expense', 800000],
      ['cement 5000', 'record_expense', 500000],
      ['Received 50000', 'record_customer_payment', 5000000],
    ] as const) {
      const voiceRes = await api('POST', '/api/v1/voice/interpret', {
        cookie: contractor.cookie,
        csrf: contractor.csrf,
        body: {
          projectId: contractor.projectId,
          transcriptText: utterance,
          locale: 'en-IN',
          inputMode: 'manual_text',
          referenceDate: today,
          clientMutationId: `mob_voi_p0_${utterance.replace(/\s+/g, '_')}_${Date.now()}`,
        },
      });
      expect(voiceRes.status).toBe(201);
      const voiceJson: {
        data: {
          draft: {
            parsedIntent: {
              intentType: string;
              amountPaise?: number;
            };
          };
        };
      } = await voiceRes.json();
      expect(voiceJson.data.draft.parsedIntent.intentType).toBe(expectedIntent);
      expect(voiceJson.data.draft.parsedIntent.amountPaise).toBe(expectedPaise);
    }

    // 2. Worker creation with tradeCode, customTradeLabel, secondaryTrades
    const workerRes = await api('POST', '/api/v1/workers', {
      cookie: contractor.cookie,
      csrf: contractor.csrf,
      body: {
        displayName: 'Ramesh Naik',
        phone: '+919845012345',
        tradeType: 'custom',
        customTradeLabel: 'Heritage Stone Mason',
        customTradeLabelKn: 'ಕಲ್ಲು ಮೇಸ್ತ್ರಿ',
        secondaryTrades: ['tile_worker', 'painter'],
        dailyRatePaise: 95000,
      },
    });
    expect(workerRes.status).toBe(201);
    const workerJson: { data: { worker: { id: string } } } = await workerRes.json();
    const workerId = workerJson.data.worker.id;
    expect(workerId.length).toBeGreaterThan(0);

    // 3. Record attendance (Present 1.0x)
    const attRes = await api('POST', `/api/v1/projects/${contractor.projectId}/attendance`, {
      cookie: contractor.cookie,
      csrf: contractor.csrf,
      body: {
        workerId,
        workDate: today,
        attendanceStatus: 'present',
        shiftUnitsMilli: 1000,
        clientMutationId: `mob_att_${Date.now()}`,
      },
    });
    expect(attRes.status).toBe(201);
    const attJson: { data: { attendance: { id: string; wageAccruedPaise: number } } } =
      await attRes.json();
    expect(attJson.data.attendance.id.length).toBeGreaterThan(0);
    expect(attJson.data.attendance.wageAccruedPaise).toBe(95000);

    // 4. Correct attendance (Overtime 1.5x)
    const corrRes = await api('POST', `/api/v1/attendance/${attJson.data.attendance.id}/correct`, {
      cookie: contractor.cookie,
      csrf: contractor.csrf,
      body: {
        attendanceStatus: 'present',
        shiftUnitsMilli: 1500,
        reason: 'Extended evening concrete pour',
      },
    });
    expect(corrRes.status).toBe(200);
  });

  it('verifies customer, payment, supplier credit ledger, quotation, SmartContract & Kannada VoiceOS contracts', async () => {
    const today = new Date().toISOString().slice(0, 10);

    // 1. Customer creation
    const custRes = await api('POST', '/api/v1/customers', {
      cookie: contractor.cookie,
      csrf: contractor.csrf,
      body: {
        displayName: 'Ananya Rao',
        phone: '+919845098765',
      },
    });
    expect(custRes.status).toBe(201);

    // 2. Customer payment recording
    const payRes = await api('POST', `/api/v1/projects/${contractor.projectId}/payments`, {
      cookie: contractor.cookie,
      csrf: contractor.csrf,
      body: {
        projectId: contractor.projectId,
        direction: 'customer_payment',
        paymentKind: 'progress',
        method: 'upi',
        status: 'confirmed',
        amountPaise: 2500000,
        receivedAt: today,
        confirmedByUser: true,
        clientMutationId: `mob_cpay_${Date.now()}`,
      },
    });
    expect(payRes.status).toBe(201);

    // 3. Supplier + Credit Purchase + Supplier Payment
    const supRes = await api('POST', '/api/v1/suppliers', {
      cookie: contractor.cookie,
      csrf: contractor.csrf,
      body: {
        displayName: 'Kaveri Hardware & Cement',
        phone: '+919845011111',
        notes: 'Cement & Steel',
        clientMutationId: `mob_sup_${Date.now()}`,
      },
    });
    expect(supRes.status).toBe(201);
    const supJson: { data: { supplier: { id: string; version: number } } } = await supRes.json();
    const supplierId = supJson.data.supplier.id;

    const purRes = await api('POST', '/api/v1/suppliers/purchases', {
      cookie: contractor.cookie,
      csrf: contractor.csrf,
      body: {
        projectId: contractor.projectId,
        supplierId,
        purchaseDate: today,
        totalAmountPaise: 1500000,
        paidAtPurchasePaise: 500000,
        paymentMethod: 'cash',
        description: '50 bags cement',
        clientMutationId: `mob_spu_${Date.now()}`,
      },
    });
    expect(purRes.status).toBe(201);

    const spayRes = await api('POST', '/api/v1/suppliers/payments', {
      cookie: contractor.cookie,
      csrf: contractor.csrf,
      body: {
        supplierId,
        paymentDate: today,
        paymentMethod: 'upi',
        amountPaise: 500000,
        paymentKind: 'purchase_settlement',
        allocationMode: 'oldest_first',
        expectedSupplierVersion: supJson.data.supplier.version + 1,
        clientMutationId: `mob_spy_${Date.now()}`,
      },
    });
    expect(spayRes.status).toBe(201);

    // 4. Quotation create & send
    const qtRes = await api('POST', `/api/v1/projects/${contractor.projectId}/quotations`, {
      cookie: contractor.cookie,
      csrf: contractor.csrf,
      body: {
        workDescription: 'Ground floor plastering and painting',
        items: [
          {
            category: 'work_item',
            description: 'Plastering & Painting',
            unit: 'lump_sum',
            quantityMilli: 1000,
            unitRatePaise: 12000000,
          },
        ],
      },
    });
    expect(qtRes.status).toBe(201);
    const qtJson: { data: { quotation: { id: string; version: number } } } = await qtRes.json();
    const qtSend = await api('POST', `/api/v1/quotations/${qtJson.data.quotation.id}/send`, {
      cookie: contractor.cookie,
      csrf: contractor.csrf,
      body: { expectedVersion: qtJson.data.quotation.version },
    });
    expect(qtSend.status).toBe(200);

    // 5. SmartContract create & issue
    const ctRes = await api('POST', `/api/v1/projects/${contractor.projectId}/contracts`, {
      cookie: contractor.cookie,
      csrf: contractor.csrf,
      body: {
        title: 'Main Structure Contract',
        scopeSummary: 'Complete RCC and masonry works',
        materialResponsibility: 'Contractor supplied as per BOQ',
        labourResponsibility: 'Contractor managed',
        agreedAmountPaise: 12000000,
        termsText: 'Standard Gahariel ScopeLock milestone terms.',
      },
    });
    expect(ctRes.status).toBe(201);
    const ctJson: { data: { contract: { id: string; version: number } } } = await ctRes.json();
    const ctIssue = await api('POST', `/api/v1/contracts/${ctJson.data.contract.id}/finalize`, {
      cookie: contractor.cookie,
      csrf: contractor.csrf,
      body: {
        expectedVersion: ctJson.data.contract.version,
        action: 'issue',
      },
    });
    expect(ctIssue.status).toBe(200);

    // 6. Kannada VoiceOS shorthand: "ಸಿಮೆಂಟ್ 5000", "ಗಾಜು 8000"
    for (const [knText, expectedPaise] of [
      ['ಸಿಮೆಂಟ್ 5000', 500000],
      ['ಗಾಜು 8000', 800000],
    ] as const) {
      const vRes = await api('POST', '/api/v1/voice/interpret', {
        cookie: contractor.cookie,
        csrf: contractor.csrf,
        body: {
          projectId: contractor.projectId,
          transcriptText: knText,
          locale: 'kn-IN',
          inputMode: 'manual_text',
          referenceDate: today,
          clientMutationId: `mob_vkn_${expectedPaise}_${Date.now()}`,
        },
      });
      expect(vRes.status).toBe(201);
      const vJson: {
        data: { draft: { parsedIntent: { intentType: string; amountPaise?: number } } };
      } = await vRes.json();
      expect(vJson.data.draft.parsedIntent.intentType).toBe('record_expense');
      expect(vJson.data.draft.parsedIntent.amountPaise).toBe(expectedPaise);
    }

    // 7. /api/v1/sync/reconcile & cross-endpoint idempotency guard
    const recCmid = `mob_reconcile_exp_${Date.now()}`;
    const onlineExp = await api('POST', '/api/v1/expenses', {
      cookie: contractor.cookie,
      csrf: contractor.csrf,
      body: {
        projectId: contractor.projectId,
        expenseScope: 'project',
        category: 'sand',
        description: 'River sand pre-online',
        paymentMethod: 'cash',
        amountPaise: 300000,
        taxPaise: 0,
        expenseDate: today,
        paymentState: 'paid',
        confirmedByUser: true,
        clientMutationId: recCmid,
      },
    });
    expect(onlineExp.status).toBe(201);

    const recRes = await api('POST', '/api/v1/sync/reconcile', {
      cookie: contractor.cookie,
      csrf: contractor.csrf,
      body: {
        clientMutationIds: [recCmid, 'non_existent_cmid_99999'],
      },
    });
    expect(recRes.status).toBe(200);
    const recJson: { data: { reconciledIds: string[] } } = await recRes.json();
    expect(recJson.data.reconciledIds).toContain(recCmid);
    expect(recJson.data.reconciledIds).not.toContain('non_existent_cmid_99999');

    // Replaying the online mutation via /api/v1/sync/batch deduplicates without double posting
    const replayRes = await api('POST', '/api/v1/sync/batch', {
      cookie: contractor.cookie,
      csrf: contractor.csrf,
      body: {
        items: [
          {
            clientMutationId: recCmid,
            projectId: contractor.projectId,
            operation: 'expense_create',
            schemaVersion: 1,
            businessDate: today,
            confirmedByUser: true,
            payload: {
              category: 'sand',
              amountPaise: 300000,
              description: 'River sand pre-online',
            },
          },
        ],
      },
    });
    expect(replayRes.status).toBe(200);
    const replayJson: { data: { results: Array<{ deduplicated: boolean; status: string }> } } =
      await replayRes.json();
    expect(replayJson.data.results[0]?.status).toBe('synced');
    expect(replayJson.data.results[0]?.deduplicated).toBe(true);
  });
});
