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
  const authData = concatBytes([
    crypto.createHash('sha256').update('localhost').digest(),
    new Uint8Array([0x45]),
    uint32BE(1),
    new Uint8Array(16),
    uint16BE(credentialId.length),
    credentialId,
    cosePublicKey,
  ]);
  return {
    createAttestation(challengeB64: string, origin: string) {
      const clientDataJSON = textEncoder.encode(
        JSON.stringify({ type: 'webauthn.create', challenge: challengeB64, origin }),
      );
      const attObj = concatBytes([
        new Uint8Array([0xa3]),
        new Uint8Array([0x63]),
        textEncoder.encode('fmt'),
        new Uint8Array([0x64]),
        textEncoder.encode('none'),
        new Uint8Array([0x67]),
        textEncoder.encode('attStmt'),
        new Uint8Array([0xa0]),
        new Uint8Array([0x68]),
        textEncoder.encode('authData'),
        new Uint8Array([0x58, authData.length]),
        authData,
      ]);
      const idStr = toBase64Url(credentialId);
      return {
        id: idStr,
        rawId: idStr,
        type: 'public-key' as const,
        response: {
          clientDataJSON: toBase64Url(clientDataJSON),
          attestationObject: toBase64Url(attObj),
          transports: ['internal'],
        },
        clientExtensionResults: {},
      };
    },
  };
}

describe('Phase 11 Project Lifecycle, Completed-With-Pending-Payments, BuildingLife & Warranty/Defect Regression — Real D1', () => {
  let platform: PlatformProxy;
  let db: D1Database;
  let tempPersistDir: string;
  const app = createApp();
  const origin = 'http://localhost:5173';
  const envBase = () => ({
    DB: db,
    APP_ENV: 'test',
    APP_VERSION: '0.11.0-phase11',
    ALLOWED_ORIGIN: origin,
    RP_ID: 'localhost',
    RP_NAME: 'Gahariel',
    EXPECTED_ORIGIN: origin,
    STORAGE_MODE: 'deferred',
    REGISTRATION_MODE: 'open',
    PUBLIC_PROFILES_ENABLED: 'true',
    TEST_BYPASS_ATTESTATION: 'true',
  });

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
      `http://localhost${urlPath}`,
      {
        method,
        headers,
        body: opts?.body !== undefined ? JSON.stringify(opts.body) : null,
      },
      envBase(),
    );
  }

  function extractCookie(res: Response) {
    const raw = res.headers.get('set-cookie') ?? '';
    const session = raw.match(/nn_session=[^;]+/)?.[0] ?? '';
    const csrfCookie = raw.match(/nn_csrf=([^;]+)/)?.[0] ?? '';
    return `${session}; ${csrfCookie}`;
  }

  let contractor = { cookie: '', csrf: '', tenantId: '', userId: '' };
  let customer = { cookie: '', csrf: '', userId: '' };

  beforeAll(async () => {
    tempPersistDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gahariel-p11-'));
    platform = await getPlatformProxy({
      configPath: path.resolve(process.cwd(), 'apps/api/wrangler.toml'),
      persist: { path: tempPersistDir },
    });
    db = platform.env.DB as D1Database;
    const migrationsDir = path.resolve(process.cwd(), 'db/migrations');
    for (const f of fs
      .readdirSync(migrationsDir)
      .filter((n) => n.endsWith('.sql'))
      .sort()) {
      await applySqlFile(db, path.join(migrationsDir, f));
    }

    const cPass = createVirtualPasskey();
    const rOpt = await api('POST', '/api/v1/auth/register/options', {
      body: {
        email: 'p11-contractor@gahariel.test',
        displayName: 'P11 Contractor',
        businessName: 'P11 Heritage Builders',
        businessCity: 'Bengaluru',
      },
    });
    const rOptJson = await rOpt.json<{
      data: { challengeId: string; options: { challenge: string } };
    }>();
    const rVer = await api('POST', '/api/v1/auth/register/verify', {
      body: {
        challengeId: rOptJson.data.challengeId,
        credential: cPass.createAttestation(rOptJson.data.options.challenge, origin),
        businessName: 'P11 Heritage Builders',
        businessCity: 'Bengaluru',
      },
    });
    expect(rVer.status).toBe(201);
    const cCookie = extractCookie(rVer);
    const cMe = await (
      await api('GET', '/api/v1/auth/me', { cookie: cCookie })
    ).json<{
      data: { csrfToken: string; user: { id: string }; activeMembership: { tenantId: string } };
    }>();
    contractor = {
      cookie: cCookie,
      csrf: cMe.data.csrfToken,
      userId: cMe.data.user.id,
      tenantId: cMe.data.activeMembership.tenantId,
    };

    const trialRes = await api('POST', '/api/v1/billing/trial/activate', {
      cookie: contractor.cookie,
      csrf: contractor.csrf,
      body: { confirmedByUser: true, clientMutationId: `p11_tr_${crypto.randomUUID()}` },
    });
    expect(trialRes.status).toBe(201);
  }, 30_000);

  afterAll(async () => {
    await platform?.dispose();
    if (tempPersistDir && fs.existsSync(tempPersistDir)) {
      fs.rmSync(tempPersistDir, { recursive: true, force: true });
    }
  });

  it('1. Completes construction with outstanding payments, blocks incomplete safety inspections, preserves post-handover payments & releases quota', async () => {
    // Create customer directory + project
    const custRes = await api('POST', '/api/v1/customers', {
      cookie: contractor.cookie,
      csrf: contractor.csrf,
      body: { displayName: 'Ramesh Homeowner', phone: '+919845009988' },
    });
    expect(custRes.status).toBe(201);
    const customerId = (await custRes.json<{ data: { customer: { id: string } } }>()).data.customer
      .id;

    const pRes = await api('POST', '/api/v1/projects', {
      cookie: contractor.cookie,
      csrf: contractor.csrf,
      body: {
        code: 'P11-V1',
        name: 'Jayanagar Residence',
        siteAddress: '4th Block Jayanagar',
        city: 'Bengaluru',
      },
    });
    expect(pRes.status).toBe(201);
    const projectId = (await pRes.json<{ data: { id: string } }>()).data.id;

    // Invite & accept Customer for handover acknowledgement test
    const invRes = await api('POST', '/api/v1/tenants/invitations', {
      cookie: contractor.cookie,
      csrf: contractor.csrf,
      body: {
        targetEmail: 'ramesh-p11@gahariel.test',
        roleCode: 'customer',
        projectId,
      },
    });
    expect(invRes.status).toBe(201);
    const invToken = (await invRes.json<{ data: { inviteToken: string } }>()).data.inviteToken;
    const hPass = createVirtualPasskey();
    const hOpt = await (
      await api('POST', '/api/v1/auth/register/options', {
        body: { email: 'ramesh-p11@gahariel.test', displayName: 'Ramesh Homeowner' },
      })
    ).json<{ data: { challengeId: string; options: { challenge: string } } }>();
    const hVer = await api('POST', '/api/v1/auth/register/verify', {
      body: {
        challengeId: hOpt.data.challengeId,
        credential: hPass.createAttestation(hOpt.data.options.challenge, origin),
      },
    });
    let hCookie = extractCookie(hVer);
    let hMe = await (
      await api('GET', '/api/v1/auth/me', { cookie: hCookie })
    ).json<{
      data: { csrfToken: string; user: { id: string } };
    }>();
    const accRes = await api('POST', `/api/v1/invitations/${invToken}/accept`, {
      cookie: hCookie,
      csrf: hMe.data.csrfToken,
      body: {},
    });
    expect(accRes.status).toBe(200);
    hCookie = extractCookie(accRes);
    hMe = await (
      await api('GET', '/api/v1/auth/me', { cookie: hCookie })
    ).json<{
      data: { csrfToken: string; user: { id: string } };
    }>();
    customer = { cookie: hCookie, csrf: hMe.data.csrfToken, userId: hMe.data.user.id };

    // Seed ₹25,00,000 contract + ₹22,00,000 received + concealed task requiring inspection
    const nowIso = new Date().toISOString();
    const contractId = `cnt_${crypto.randomUUID()}`;
    const cvId = `cnv_${crypto.randomUUID()}`;
    const taskId = `tsk_${crypto.randomUUID()}`;
    await db.batch([
      db
        .prepare(
          `INSERT INTO contracts (id, tenant_id, project_id, contract_number, current_version_id, contract_stage, agreed_amount_paise, status, version, created_at, updated_at)
           VALUES (?1, ?2, ?3, 'CNT-25L', ?4, 'accepted_in_app', 250000000, 'active', 1, ?5, ?5)`,
        )
        .bind(contractId, contractor.tenantId, projectId, cvId, nowIso),
      db
        .prepare(
          `INSERT INTO contract_versions (id, tenant_id, contract_id, version_number, scope_snapshot_json, terms_json, original_value_paise, revised_value_paise, contractor_approved_by, contractor_approved_at, customer_approved_by, customer_approved_at, content_sha256, created_at)
           VALUES (?1, ?2, ?3, 1, '{"items":[]}', '{}', 250000000, 250000000, ?4, ?5, ?6, ?5, 'sha256_25L', ?5)`,
        )
        .bind(cvId, contractor.tenantId, contractId, contractor.userId, nowIso, customer.userId),
      db
        .prepare(
          `INSERT INTO payment_transactions (id, tenant_id, project_id, direction, method, amount_paise, received_at, recorded_by, created_at)
           VALUES (?1, ?2, ?3, 'customer_payment', 'bank_transfer', 220000000, '2026-11-20', ?4, ?5)`,
        )
        .bind(
          `pay_${crypto.randomUUID()}`,
          contractor.tenantId,
          projectId,
          contractor.userId,
          nowIso,
        ),
      db
        .prepare(
          `INSERT INTO work_tasks (id, tenant_id, project_id, title, status, is_concealed_work, inspection_required, created_at, updated_at)
           VALUES (?1, ?2, ?3, 'RCC Slab Concealed Plumbing', 'in_progress', 1, 1, ?4, ?4)`,
        )
        .bind(taskId, contractor.tenantId, projectId, nowIso),
    ]);

    // Legacy PATCH /projects/:id MUST NOT bypass Phase 11 completion & inspection safeguards
    const legacyBypass = await api('PATCH', `/api/v1/projects/${projectId}`, {
      cookie: contractor.cookie,
      csrf: contractor.csrf,
      body: { expectedVersion: 1, status: 'completed' },
    });
    expect(legacyBypass.status).toBe(422);

    // Attempting completion while concealed task inspection is incomplete MUST fail (422)
    const blockedComp = await api('POST', `/api/v1/projects/${projectId}/complete`, {
      cookie: contractor.cookie,
      csrf: contractor.csrf,
      body: { expectedVersion: 1, reportHandoverNow: true, confirmedByUser: true },
    });
    expect(blockedComp.status).toBe(422);

    // Complete task with passed inspection, then complete construction with ₹3,00,000 still pending!
    await db.prepare(`UPDATE work_tasks SET status = 'completed' WHERE id = ?1`).bind(taskId).run();

    const compRes = await api('POST', `/api/v1/projects/${projectId}/complete`, {
      cookie: contractor.cookie,
      csrf: contractor.csrf,
      body: {
        expectedVersion: 1,
        reportHandoverNow: true,
        completionNotes: 'Physical civil & finishing completed',
        confirmedByUser: true,
        clientMutationId: `comp_${crypto.randomUUID()}`,
      },
    });
    expect(compRes.status).toBe(200);
    const compJson = await compRes.json<{
      data: {
        status: string;
        handoverStatus: string;
        financialClosureStatus: string;
        customerOutstandingPaise: number;
        version: number;
      };
    }>();
    expect(compJson.data.status).toBe('completed');
    expect(compJson.data.handoverStatus).toBe('contractor_reported');
    expect(compJson.data.customerOutstandingPaise).toBe(30_000_000); // ₹3,00,000 pending!
    expect(compJson.data.financialClosureStatus).toBe('partially_settled');

    // Contractor MUST NOT be able to impersonate customer handover acknowledgement (403)
    const contractorAckAttempt = await api(
      'POST',
      `/api/v1/projects/${projectId}/handover/acknowledge`,
      {
        cookie: contractor.cookie,
        csrf: contractor.csrf,
        body: { expectedVersion: compJson.data.version, confirmedByUser: true },
      },
    );
    expect(contractorAckAttempt.status).toBe(403);

    // Customer acknowledges handover separately
    const ackRes = await api('POST', `/api/v1/projects/${projectId}/handover/acknowledge`, {
      cookie: customer.cookie,
      csrf: customer.csrf,
      body: { expectedVersion: compJson.data.version, confirmedByUser: true },
    });
    expect(ackRes.status).toBe(200);

    // Record subsequent ₹1,00,000 customer payment WITHOUT reopening construction -> outstanding ₹2,00,000
    const postPay = await api('POST', `/api/v1/projects/${projectId}/payments`, {
      cookie: contractor.cookie,
      csrf: contractor.csrf,
      body: {
        direction: 'customer_payment',
        paymentKind: 'progress',
        method: 'upi',
        status: 'confirmed',
        amountPaise: 10_000_000,
        receivedAt: '2026-12-01',
      },
    });
    expect(postPay.status).toBe(201);

    const lifeRes = await api('GET', `/api/v1/projects/${projectId}/lifecycle`, {
      cookie: contractor.cookie,
    });
    expect(lifeRes.status).toBe(200);
    const lifeJson = await lifeRes.json<{
      data: {
        states: {
          physicalConstruction: string;
          customerHandover: string;
          customerReceivables: string;
          customerOutstandingPaise: number;
        };
      };
    }>();
    expect(lifeJson.data.states.physicalConstruction).toBe('completed');
    expect(lifeJson.data.states.customerHandover).toBe('customer_acknowledged');
    expect(lifeJson.data.states.customerReceivables).toBe('pending');
    expect(lifeJson.data.states.customerOutstandingPaise).toBe(20_000_000); // ₹2,00,000!

    // Handover package accessible to customer without internal contractor costs
    const pkgRes = await api('GET', `/api/v1/projects/${projectId}/handover-package`, {
      cookie: customer.cookie,
    });
    expect(pkgRes.status).toBe(200);
    const pkgJson = await pkgRes.json<{
      data: { financialSummary: { outstandingPaise: number }; disclaimer: { en: string } };
    }>();
    expect(pkgJson.data.financialSummary.outstandingPaise).toBe(20_000_000);
    expect(pkgJson.data.disclaimer.en).toContain('NOT a government completion certificate');

    // Completed project consumes 0 active quota slots
    const entRes = await (
      await api('GET', '/api/v1/billing/entitlements', { cookie: contractor.cookie })
    ).json<{ data: { active_project_count: number } }>();
    expect(entRes.data.active_project_count).toBe(0);

    // Record ₹12,000 contractor defect correction -> customerChargePaise = 0, contractorCostPaise = 12_000_00
    const badWarranty = await api('POST', `/api/v1/projects/${projectId}/warranty-defects`, {
      cookie: contractor.cookie,
      csrf: contractor.csrf,
      body: {
        recordKind: 'contractor_defect_correction',
        description: 'Terrace waterproofing rework',
        customerChargePaise: 50_000,
        contractorCostPaise: 1_200_000,
        recordedDate: '2026-12-03',
        confirmedByUser: true,
      },
    });
    expect(badWarranty.status).toBe(422);

    const okWarranty = await api('POST', `/api/v1/projects/${projectId}/warranty-defects`, {
      cookie: contractor.cookie,
      csrf: contractor.csrf,
      body: {
        recordKind: 'contractor_defect_correction',
        description: 'Terrace waterproofing rework',
        customerChargePaise: 0,
        contractorCostPaise: 1_200_000, // ₹12,000
        recordedDate: '2026-12-03',
        confirmedByUser: true,
      },
    });
    expect(okWarranty.status).toBe(201);

    // Returning Customer Worked Example: ₹25L original (₹24.3L rec, ₹70k out) + ₹8L new floor (₹2L rec, ₹6L out) -> ₹33L / ₹26.3L / ₹6.7L
    const bldRes = await api('POST', '/api/v1/buildings', {
      cookie: contractor.cookie,
      csrf: contractor.csrf,
      body: {
        customerId,
        buildingName: 'Jayanagar Heritage Villa',
        addressText: '4th Block Jayanagar',
        city: 'Bengaluru',
        initialProjectId: projectId,
      },
    });
    expect(bldRes.status).toBe(201);
    const buildingId = (await bldRes.json<{ data: { building: { id: string } } }>()).data.building
      .id;

    // Bring original project received up to ₹24,30,000 (add ₹1,30,000)
    await api('POST', `/api/v1/projects/${projectId}/payments`, {
      cookie: contractor.cookie,
      csrf: contractor.csrf,
      body: {
        direction: 'customer_payment',
        paymentKind: 'progress',
        method: 'upi',
        status: 'confirmed',
        amountPaise: 13_000_000,
        receivedAt: '2026-12-04',
      },
    });

    // Add new ₹8,00,000 additional-floor engagement on same permanent building
    const eng2Res = await api('POST', `/api/v1/buildings/${buildingId}/engagements`, {
      cookie: contractor.cookie,
      csrf: contractor.csrf,
      body: {
        code: 'P11-FL2',
        name: 'First Floor Expansion',
        engagementCategory: 'expansion_floor',
        parentProjectId: projectId,
      },
    });
    expect(eng2Res.status).toBe(201);
    const eng2Id = (await eng2Res.json<{ data: { project: { id: string } } }>()).data.project.id;

    const c2Id = `cnt_${crypto.randomUUID()}`;
    const cv2Id = `cnv_${crypto.randomUUID()}`;
    await db.batch([
      db
        .prepare(
          `INSERT INTO contracts (id, tenant_id, project_id, contract_number, current_version_id, contract_stage, agreed_amount_paise, status, version, created_at, updated_at)
           VALUES (?1, ?2, ?3, 'CNT-8L', ?4, 'accepted_in_app', 80000000, 'active', 1, ?5, ?5)`,
        )
        .bind(c2Id, contractor.tenantId, eng2Id, cv2Id, nowIso),
      db
        .prepare(
          `INSERT INTO contract_versions (id, tenant_id, contract_id, version_number, scope_snapshot_json, terms_json, original_value_paise, revised_value_paise, contractor_approved_by, contractor_approved_at, customer_approved_by, customer_approved_at, content_sha256, created_at)
           VALUES (?1, ?2, ?3, 1, '{"items":[]}', '{}', 80000000, 80000000, ?4, ?5, ?6, ?5, 'sha256_8L', ?5)`,
        )
        .bind(cv2Id, contractor.tenantId, c2Id, contractor.userId, nowIso, customer.userId),
      db
        .prepare(
          `INSERT INTO payment_transactions (id, tenant_id, project_id, direction, method, amount_paise, received_at, recorded_by, created_at)
           VALUES (?1, ?2, ?3, 'customer_payment', 'upi', 20000000, '2026-12-05', ?4, ?5)`,
        )
        .bind(`pay_${crypto.randomUUID()}`, contractor.tenantId, eng2Id, contractor.userId, nowIso),
    ]);

    const bldSumRes = await api('GET', `/api/v1/buildings/${buildingId}/summary`, {
      cookie: contractor.cookie,
    });
    expect(bldSumRes.status).toBe(200);
    const bldSum = await bldSumRes.json<{
      data: {
        totals: {
          totalContractedPaise: number;
          totalReceivedPaise: number;
          totalOutstandingPaise: number;
          totalWarrantyDefectCostPaise: number;
          activeQuotaSlotsUsed: number;
          completedEngagementCount: number;
        };
      };
    }>();
    expect(bldSum.data.totals.totalContractedPaise).toBe(330_000_000); // ₹33,00,000
    expect(bldSum.data.totals.totalReceivedPaise).toBe(263_000_000); // ₹26,30,000
    expect(bldSum.data.totals.totalOutstandingPaise).toBe(67_000_000); // ₹6,70,000
    expect(bldSum.data.totals.totalWarrantyDefectCostPaise).toBe(1_200_000); // ₹12,000
    expect(bldSum.data.totals.activeQuotaSlotsUsed).toBe(1); // Only active 2nd engagement consumes 1 slot!
    expect(bldSum.data.totals.completedEngagementCount).toBe(1);
  });
});
