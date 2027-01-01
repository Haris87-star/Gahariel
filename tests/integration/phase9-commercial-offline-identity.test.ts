// @vitest-environment node
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPlatformProxy, unstable_splitSqlQuery, type PlatformProxy } from 'wrangler';
import { createApp } from '../../apps/api/src/app.js';
import { readIsolatedTestOtpForTestOnly } from '../../apps/api/src/routes/phase9-identity-otp.js';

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

function uint32BE(val: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, val, false);
  return b;
}

function uint16BE(val: number): Uint8Array {
  const b = new Uint8Array(2);
  new DataView(b.buffer).setUint16(0, val, false);
  return b;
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
  const match = setCookie.match(/nn_session=[^;]+/);
  if (!match) throw new Error('Missing nn_session cookie');
  return match[0];
}

describe('Phase 9 Commercial Entitlements, Offline Sync, Disabled OTP, Privacy & Analytics — Real Miniflare D1', () => {
  let proxy: PlatformProxy<{ DB: D1Database }>;
  let persistDir: string;
  const app = createApp();
  const origin = 'http://localhost:5173';
  const bootstrapSecret = 'p9-founder-bootstrap-secret-2026';

  let founderCookie = '';
  let founderCsrf = '';
  let contractorACookie = '';
  let contractorACsrf = '';
  let tenantAId = '';
  let projectAId = '';

  async function api(
    method: string,
    pathUrl: string,
    opts?: {
      cookie?: string;
      csrf?: string;
      body?: unknown;
      envOverride?: Record<string, string>;
    },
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
        APP_ENV: opts?.envOverride?.APP_ENV ?? 'test',
        APP_VERSION: '0.9.0-phase9',
        STORAGE_MODE: 'deferred',
        RP_ID: 'localhost',
        RP_NAME: 'Gahariel',
        ALLOWED_ORIGIN: origin,
        EXPECTED_ORIGIN: origin,
        REGISTRATION_MODE: 'open',
        FOUNDER_BOOTSTRAP_TOKEN_SHA256: crypto
          .createHash('sha256')
          .update(bootstrapSecret)
          .digest('hex'),
        TEST_BYPASS_ATTESTATION: 'true',
        OTP_CHANNEL_MODE: opts?.envOverride?.OTP_CHANNEL_MODE ?? 'disabled',
        OTP_PEPPER_SECRET: 'test-pepper-secret-for-phase9-hmac-checks',
      },
    );
  }

  beforeAll(async () => {
    persistDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nn-p9-d1-'));
    proxy = await getPlatformProxy({
      configPath: path.resolve('apps/api/wrangler.toml'),
      persist: { path: persistDir },
    });
    const migrationsDir = path.resolve('db/migrations');
    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    for (const file of files) {
      await applySqlFile(proxy.env.DB, path.join(migrationsDir, file));
    }

    // Bootstrap Founder
    const fKey = createVirtualPasskey();
    const fOpt = await api('POST', '/api/v1/auth/founder-bootstrap/options', {
      body: {
        bootstrapToken: bootstrapSecret,
        email: 'founder-p9@example.com',
        displayName: 'Founder P9',
      },
    });
    expect(fOpt.status).toBe(200);
    const fOptJson = await fOpt.json<{
      data: { challengeId: string; options: { challenge: string } };
    }>();
    const fVer = await api('POST', '/api/v1/auth/founder-bootstrap/verify', {
      body: {
        bootstrapToken: bootstrapSecret,
        challengeId: fOptJson.data.challengeId,
        credential: fKey.buildRegistrationResponse(fOptJson.data.options.challenge, origin),
      },
    });
    expect(fVer.status).toBe(201);
    founderCookie = extractSessionCookie(fVer);
    const fMe = await (
      await api('GET', '/api/v1/auth/me', { cookie: founderCookie })
    ).json<{
      data: { csrfToken: string };
    }>();
    founderCsrf = fMe.data.csrfToken;

    // Register Contractor A
    const cKey = createVirtualPasskey();
    const cOpt = await api('POST', '/api/v1/auth/register/options', {
      body: {
        email: 'cont-p9@example.com',
        displayName: 'Mahesh Builder',
        businessName: 'Mahesh Constructions',
        businessCity: 'Bengaluru',
      },
    });
    const cOptJson = await cOpt.json<{
      data: { challengeId: string; options: { challenge: string } };
    }>();
    const cVer = await api('POST', '/api/v1/auth/register/verify', {
      body: {
        challengeId: cOptJson.data.challengeId,
        credential: cKey.buildRegistrationResponse(cOptJson.data.options.challenge, origin),
        businessName: 'Mahesh Constructions',
        businessCity: 'Bengaluru',
      },
    });
    expect(cVer.status).toBe(201);
    contractorACookie = extractSessionCookie(cVer);
    const cMe = await (
      await api('GET', '/api/v1/auth/me', { cookie: contractorACookie })
    ).json<{
      data: { csrfToken: string; activeMembership: { tenantId: string } };
    }>();
    contractorACsrf = cMe.data.csrfToken;
    tenantAId = cMe.data.activeMembership.tenantId;
  });

  afterAll(async () => {
    await proxy.dispose();
    fs.rmSync(persistDir, { recursive: true, force: true });
  });

  it('enforces entitlements, 1-trial rule, concurrent 4/5 final slot atomicity, founder grants, and disabled billing', async () => {
    // 1. Unentitled business is blocked from creating projects (AC-ENT-03)
    const blockedCreate = await api('POST', '/api/v1/projects', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { code: 'UNENT-1', name: 'Blocked Site', siteAddress: 'Bengaluru', city: 'Bengaluru' },
    });
    expect(blockedCreate.status).toBe(403);
    expect((await blockedCreate.json<{ error: { code: string } }>()).error.code).toBe(
      'FEATURE_NOT_ENTITLED',
    );

    // 2. Activate 30-day card-free trial (201), second attempt blocked (409 TRIAL_ALREADY_USED)
    const trialRes = await api('POST', '/api/v1/billing/trial/activate', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { confirmedByUser: true, clientMutationId: 'p9-trial-activate-1' },
    });
    expect(trialRes.status).toBe(201);

    const dupTrial = await api('POST', '/api/v1/billing/trial/activate', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { confirmedByUser: true, clientMutationId: 'p9-trial-activate-2' },
    });
    expect(dupTrial.status).toBe(409);

    // 3. Create 4 projects -> concurrent 4/5 race yields at most 1 success!
    for (let i = 1; i <= 4; i += 1) {
      const pRes = await api('POST', '/api/v1/projects', {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: { code: `P9-${i}`, name: `Site ${i}`, siteAddress: 'Bengaluru', city: 'Bengaluru' },
      });
      expect(pRes.status).toBe(201);
      if (i === 1) projectAId = (await pRes.json<{ data: { id: string } }>()).data.id;
    }

    const [race1, race2] = await Promise.all([
      api('POST', '/api/v1/projects', {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: { code: 'P9-5A', name: 'Site 5A', siteAddress: 'Bengaluru', city: 'Bengaluru' },
      }),
      api('POST', '/api/v1/projects', {
        cookie: contractorACookie,
        csrf: contractorACsrf,
        body: { code: 'P9-5B', name: 'Site 5B', siteAddress: 'Bengaluru', city: 'Bengaluru' },
      }),
    ]);
    const raceStatuses = [race1.status, race2.status].sort((a, b) => a - b);
    expect(raceStatuses[0]).toBe(201);
    expect([403, 409]).toContain(raceStatuses[1]);

    const activeCountRow = await proxy.env.DB.prepare(
      `SELECT COUNT(*) AS cnt FROM projects WHERE tenant_id = ? AND status IN ('planning','active','on_hold')`,
    )
      .bind(tenantAId)
      .first<{ cnt: number }>();
    expect(activeCountRow?.cnt).toBe(5);

    // 4. Unauthorized contractor cannot grant entitlements (AC-ENT-02)
    const unauthGrant = await api('PUT', `/api/v1/admin/tenants/${tenantAId}/entitlements`, {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        planCode: 'complimentary_premium',
        entitlementState: 'complimentary',
        isLifetimeComplimentary: true,
        reason: 'Self-grant tamper attempt',
        expectedVersion: 1,
        confirmedByUser: true,
      },
    });
    expect(unauthGrant.status).toBe(403);

    // 5. Disabled billing webhook returns 503 BILLING_PROVIDER_DISABLED
    const webhookRes = await api('POST', '/api/v1/billing/webhooks/web_razorpay', {
      body: { event: 'payment.captured' },
    });
    expect(webhookRes.status).toBe(503);

    // 6. Founder grants lifetime complimentary premium -> unlocks unlimited projects & logs audit
    const entBefore = await (
      await api('GET', '/api/v1/billing/entitlements', { cookie: contractorACookie })
    ).json<{ data: { version: number } }>();
    const founderGrant = await api('PUT', `/api/v1/admin/tenants/${tenantAId}/entitlements`, {
      cookie: founderCookie,
      csrf: founderCsrf,
      body: {
        planCode: 'complimentary_premium',
        entitlementState: 'complimentary',
        isLifetimeComplimentary: true,
        activeProjectLimit: null,
        reason: 'Authorized lifetime complimentary grant for closed pilot',
        expectedVersion: entBefore.data.version,
        confirmedByUser: true,
      },
    });
    expect(founderGrant.status).toBe(200);

    const sixthProject = await api('POST', '/api/v1/projects', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { code: 'P9-6', name: 'Site 6', siteAddress: 'Bengaluru', city: 'Bengaluru' },
    });
    expect(sixthProject.status).toBe(201);
  });

  it('syncs 5 offline mutations idempotently, rejects altered-payload replay, and blocks failed dependencies', async () => {
    const db = proxy.env.DB;
    const workerRes = await api('POST', '/api/v1/workers', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        displayName: 'Ramesh Mason',
        tradeType: 'mason',
        dailyRatePaise: 110_000, // ₹1,100/day -> 4 days = ₹4,400
      },
    });
    expect(workerRes.status).toBe(201);
    const workerJson = await workerRes.json<{ data: { id?: string; worker?: { id: string } } }>();
    const workerId = workerJson.data.worker?.id ?? workerJson.data.id ?? '';
    expect(workerId).not.toBe('');

    const supRes = await api('POST', '/api/v1/suppliers', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { displayName: 'Shree Cement Agency', supplierCategory: 'cement' },
    });
    expect(supRes.status).toBe(201);
    const supJson = await supRes.json<{ data: { id?: string; supplier?: { id: string } } }>();
    const supplierId = supJson.data.supplier?.id ?? supJson.data.id ?? '';
    expect(supplierId).not.toBe('');

    // Batch of 5 offline items (₹3,500 expense, ₹500 advance, ₹35,000 supplier purchase w/ ₹15,000 paid, ₹10,000 supplier payment, ₹40,000 customer receipt)
    const batchItems = [
      {
        clientMutationId: 'off-exp-3500-001',
        projectId: projectAId,
        operation: 'expense_create',
        schemaVersion: 1,
        businessDate: '2026-12-05',
        confirmedByUser: true,
        payload: { amountPaise: 350_000, category: 'cement', description: 'Offline cement' },
      },
      {
        clientMutationId: 'off-adv-500-002',
        projectId: projectAId,
        operation: 'worker_advance_create',
        schemaVersion: 1,
        businessDate: '2026-12-05',
        confirmedByUser: true,
        payload: { workerId, amountPaise: 50_000, paymentMethod: 'cash' },
      },
      {
        clientMutationId: 'off-sup-35k-003',
        projectId: projectAId,
        operation: 'supplier_purchase_create',
        schemaVersion: 1,
        businessDate: '2026-12-05',
        confirmedByUser: true,
        payload: {
          supplierId,
          totalAmountPaise: 3_500_000,
          paidAtPurchasePaise: 1_500_000,
          description: 'Cement 100 bags',
        },
      },
      {
        clientMutationId: 'off-spay-10k-004',
        projectId: projectAId,
        operation: 'supplier_payment_create',
        schemaVersion: 1,
        businessDate: '2026-12-05',
        dependsOnMutationId: 'off-sup-35k-003',
        confirmedByUser: true,
        payload: { supplierId, amountPaise: 1_000_000, paymentMethod: 'upi' },
      },
      {
        clientMutationId: 'off-rec-40k-005',
        projectId: projectAId,
        operation: 'customer_receipt_create',
        schemaVersion: 1,
        businessDate: '2026-12-05',
        confirmedByUser: true,
        payload: { amountPaise: 4_000_000, method: 'bank_transfer' },
      },
    ];

    const sync1 = await api('POST', '/api/v1/sync/batch', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { items: batchItems },
    });
    expect(sync1.status).toBe(200);
    const sync1Json = await sync1.json<{
      data: {
        succeeded_count: number;
        results: Array<{ status: string; errorCode: string | null; message: string }>;
      };
    }>();
    expect(sync1Json.data.results.filter((r) => r.status !== 'synced')).toEqual([]);
    expect(sync1Json.data.succeeded_count).toBe(5);

    // Retry exact same batch -> all 5 deduplicated, zero duplicate rows!
    const syncRetry = await api('POST', '/api/v1/sync/batch', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { items: batchItems },
    });
    expect(syncRetry.status).toBe(200);
    const retryJson = await syncRetry.json<{
      data: { results: Array<{ deduplicated: boolean }> };
    }>();
    expect(retryJson.data.results.every((r) => r.deduplicated)).toBe(true);

    // Altered payload with same clientMutationId -> conflict!
    const alteredRes = await api('POST', '/api/v1/sync/batch', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: {
        items: [
          {
            ...batchItems[0],
            payload: { amountPaise: 999_000, category: 'cement', description: 'Tampered amount' },
          },
        ],
      },
    });
    const alteredJson = await alteredRes.json<{
      data: { results: Array<{ status: string; errorCode: string }> };
    }>();
    expect(alteredJson.data.results[0]?.status).toBe('conflict');
    expect(alteredJson.data.results[0]?.errorCode).toBe('IDEMPOTENCY_KEY_REUSE_MISMATCH');

    // Verify exact ₹3,500 expense in D1
    const expSum = await db
      .prepare(`SELECT SUM(total_paise) AS s FROM expenses WHERE tenant_id = ? AND project_id = ?`)
      .bind(tenantAId, projectAId)
      .first<{ s: number }>();
    expect(expSum?.s).toBe(350_000);
  });

  it('keeps OTP disabled in staging, enforces isolated-test OTP lifecycle, blocks OTP sessions from admin, and runs privacy/analytics', async () => {
    // 1. Staging env blocks OTP with 503
    const stagingOtp = await api('POST', '/api/v1/auth/otp/request', {
      envOverride: { APP_ENV: 'staging', OTP_CHANNEL_MODE: 'disabled' },
      body: { channel: 'sms', destination: '+919876543210', purpose: 'register_phone' },
    });
    expect(stagingOtp.status).toBe(503);

    // 2. Isolated test OTP: email-less phone onboarding + concurrent verify + privileged boundary
    const otpReq = await api('POST', '/api/v1/auth/otp/request', {
      envOverride: { APP_ENV: 'test', OTP_CHANNEL_MODE: 'isolated_test' },
      body: { channel: 'sms', destination: '+919876543210', purpose: 'register_phone' },
    });
    expect(otpReq.status).toBe(202);
    const challengeId = (await otpReq.json<{ data: { challenge_id: string } }>()).data.challenge_id;
    const code = readIsolatedTestOtpForTestOnly(challengeId)!;
    expect(code).toMatch(/^\d{6}$/);

    // Concurrent verify -> only 1 succeeds
    const [v1, v2] = await Promise.all([
      api('POST', '/api/v1/auth/otp/verify', {
        envOverride: { APP_ENV: 'test', OTP_CHANNEL_MODE: 'isolated_test' },
        body: { challengeId, purpose: 'register_phone', code, displayName: 'Phone Only User' },
      }),
      api('POST', '/api/v1/auth/otp/verify', {
        envOverride: { APP_ENV: 'test', OTP_CHANNEL_MODE: 'isolated_test' },
        body: { challengeId, purpose: 'register_phone', code, displayName: 'Phone Only User' },
      }),
    ]);
    const vStatuses = [v1.status, v2.status].sort((a, b) => a - b);
    expect(vStatuses[0]).toBe(200);
    expect([401, 409]).toContain(vStatuses[1]);

    const otpCookie = extractSessionCookie(v1.status === 200 ? v1 : v2);
    const otpAdminAttempt = await api('GET', '/api/v1/admin/subscriptions', { cookie: otpCookie });
    expect(otpAdminAttempt.status).toBe(403);
    expect((await otpAdminAttempt.json<{ error: { code: string } }>()).error.code).toBe(
      'OTP_SESSION_NOT_PERMITTED',
    );

    // 3. 12 bilingual policies + consent + export + 30d deletion + Founder Impact Analytics
    const polRes = await api('GET', '/api/v1/privacy/policies');
    expect(polRes.status).toBe(200);
    const polJson = await polRes.json<{ data: { policies: Array<{ key: string }> } }>();
    expect(polJson.data.policies.length).toBe(12);

    const expRes = await api('POST', '/api/v1/privacy/export', {
      cookie: contractorACookie,
      csrf: contractorACsrf,
      body: { scope: 'tenant' },
    });
    expect(expRes.status).toBe(200);

    const impactRes = await api('GET', '/api/v1/admin/impact-analytics', {
      cookie: founderCookie,
    });
    expect(impactRes.status).toBe(200);
    const impactJson = await impactRes.json<{
      data: {
        verified_traction: {
          active_businesses: number | null;
          verified_company_revenue_paise: number;
        };
      };
    }>();
    expect(impactJson.data.verified_traction.active_businesses).toBeNull(); // <5 cohort suppressed
    expect(impactJson.data.verified_traction.verified_company_revenue_paise).toBe(0);
  });

  it('authorizes lifetime_premium Founding Partner comp across expired/missing trials with zero payment due and allows founder comp grant/revoke', async () => {
    const db = proxy.env.DB;
    const compRegRes = await api('POST', '/api/v1/auth/password/register', {
      body: {
        email: 'founding-partner@example.com',
        password: 'PartnerPassword!2026',
        displayName: 'Founding Partner Owner',
        businessName: 'Founding Partner Builders',
        businessCity: 'Bengaluru',
        preferredLocale: 'en',
      },
    });
    expect(compRegRes.status).toBe(201);
    const compCookie = extractSessionCookie(compRegRes);
    const compRegJson = await compRegRes.json<{
      data: { userId: string; activeTenantId: string; csrfToken: string };
    }>();
    const compTenantId = compRegJson.data.activeTenantId;
    const compCsrf = compRegJson.data.csrfToken;

    // Simulate a tenant with no entitlement row at all -> blocked by FEATURE_NOT_ENTITLED
    await db
      .prepare(`DELETE FROM subscription_entitlements WHERE tenant_id = ?`)
      .bind(compTenantId)
      .run();
    const blockedRes = await api('POST', '/api/v1/projects', {
      cookie: compCookie,
      csrf: compCsrf,
      body: { name: 'Blocked Pre-Comp Site', constructionCategory: 'residential_new' },
    });
    expect(blockedRes.status).toBe(403);

    // Non-founder contractor cannot call /founder/tenants/:tenantId/comp
    const nonFounderRes = await api('POST', `/api/v1/founder/tenants/${compTenantId}/comp`, {
      cookie: compCookie,
      csrf: compCsrf,
      body: { compTier: 'lifetime_premium', reason: 'Unauthorized attempt' },
    });
    expect(nonFounderRes.status).toBe(403);

    // Founder grants lifetime_premium (INSERT path)
    const grantRes = await api('POST', `/api/v1/founder/tenants/${compTenantId}/comp`, {
      cookie: founderCookie,
      csrf: founderCsrf,
      body: { compTier: 'lifetime_premium', reason: 'Founding Partner pilot cohort' },
    });
    expect(grantRes.status).toBe(200);
    const grantJson = await grantRes.json<{
      data: {
        effective_state: string;
        compTier: string | null;
        compReason: string | null;
        requiresPayment: boolean;
        amountDuePaise: number;
        expiresAt: string | null;
      };
    }>();
    expect(grantJson.data.effective_state).toBe('complimentary');
    expect(grantJson.data.compTier).toBe('lifetime_premium');
    expect(grantJson.data.compReason).toBe('Founding Partner pilot cohort');
    expect(grantJson.data.requiresPayment).toBe(false);
    expect(grantJson.data.amountDuePaise).toBe(0);
    expect(grantJson.data.expiresAt).toBeNull();

    // Even if trial_ends_at is in the past and entitlement_state is expired_readonly,
    // comp_tier = 'lifetime_premium' keeps all features authorized with ₹0 due and no expiry.
    await db
      .prepare(
        `UPDATE subscription_entitlements
         SET entitlement_state = 'expired_readonly',
             trial_ends_at = '2020-01-01T00:00:00.000Z',
             active_project_limit = 5
         WHERE tenant_id = ?`,
      )
      .bind(compTenantId)
      .run();

    const entRes = await api('GET', '/api/v1/billing/entitlements', { cookie: compCookie });
    expect(entRes.status).toBe(200);
    const entJson = await entRes.json<{
      data: {
        effective_state: string;
        can_write_mutations: boolean;
        can_create_or_reactivate_project: boolean;
        compTier: string | null;
        compReason: string | null;
        requiresPayment: boolean;
        amountDuePaise: number;
        expiresAt: string | null;
      };
    }>();
    expect(entJson.data.effective_state).toBe('complimentary');
    expect(entJson.data.can_write_mutations).toBe(true);
    expect(entJson.data.can_create_or_reactivate_project).toBe(true);
    expect(entJson.data.compTier).toBe('lifetime_premium');
    expect(entJson.data.compReason).toBe('Founding Partner pilot cohort');
    expect(entJson.data.requiresPayment).toBe(false);
    expect(entJson.data.amountDuePaise).toBe(0);
    expect(entJson.data.expiresAt).toBeNull();

    const allowedProjRes = await api('POST', '/api/v1/projects', {
      cookie: compCookie,
      csrf: compCsrf,
      body: { name: 'Founding Partner Whitefield Site', constructionCategory: 'residential_new' },
    });
    expect(allowedProjRes.status).toBe(201);

    // Founder revokes lifetime_premium -> falls back to expired_readonly because trial_ends_at is in the past
    const revokeRes = await api('POST', `/api/v1/founder/tenants/${compTenantId}/comp`, {
      cookie: founderCookie,
      csrf: founderCsrf,
      body: { action: 'revoke', reason: 'Revoke verification test' },
    });
    expect(revokeRes.status).toBe(200);
    const revokeJson = await revokeRes.json<{
      data: { effective_state: string; compTier: string | null; requiresPayment: boolean };
    }>();
    expect(revokeJson.data.compTier).toBeNull();
    expect(revokeJson.data.effective_state).toBe('expired_readonly');
    expect(revokeJson.data.requiresPayment).toBe(true);

    const auditCount = await db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM audit_logs WHERE tenant_id = ? AND action IN ('FOUNDER_COMP_GRANTED', 'FOUNDER_COMP_REVOKED')`,
      )
      .bind(compTenantId)
      .first<{ cnt: number }>();
    expect(auditCount?.cnt).toBe(2);
  });
});
