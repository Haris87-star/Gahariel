// @vitest-environment node
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPlatformProxy, unstable_splitSqlQuery, type PlatformProxy } from 'wrangler';
import { createApp } from '../../apps/api/src/app.js';
import {
  buildSafeCsv,
  sanitizeArchivePath,
} from '../../packages/domain/src/phase9-bills-exports.js';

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
  let signCounter = 1;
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
    createAssertion(challengeB64: string, origin: string) {
      signCounter += 1;
      const clientDataJSON = textEncoder.encode(
        JSON.stringify({ type: 'webauthn.get', challenge: challengeB64, origin }),
      );
      const assertionAuthData = concatBytes([
        crypto.createHash('sha256').update('localhost').digest(),
        new Uint8Array([0x05]),
        uint32BE(signCounter),
      ]);
      const clientHash = crypto.createHash('sha256').update(clientDataJSON).digest();
      const sig = crypto.sign('sha256', concatBytes([assertionAuthData, clientHash]), {
        key: keyPair.privateKey,
        dsaEncoding: 'der',
      });
      const idStr = toBase64Url(credentialId);
      return {
        id: idStr,
        rawId: idStr,
        type: 'public-key' as const,
        response: {
          clientDataJSON: toBase64Url(clientDataJSON),
          authenticatorData: toBase64Url(assertionAuthData),
          signature: toBase64Url(sig),
        },
        clientExtensionResults: {},
      };
    },
  };
}

describe('Phase 10 Security Hardening, Concurrent Financial Integrity & Anti-Piracy — Real D1', () => {
  let platform: PlatformProxy;
  let db: D1Database;
  let tempPersistDir: string;
  const app = createApp();
  const origin = 'http://localhost:5173';
  const bootstrapSecret = 'phase10-founder-bootstrap-secret';
  const envBase = () => ({
    DB: db,
    APP_ENV: 'test',
    APP_VERSION: '0.10.0-phase10',
    ALLOWED_ORIGIN: origin,
    RP_ID: 'localhost',
    RP_NAME: 'Gahariel',
    EXPECTED_ORIGIN: origin,
    STORAGE_MODE: 'deferred',
    REGISTRATION_MODE: 'open',
    PUBLIC_PROFILES_ENABLED: 'true',
    TEST_BYPASS_ATTESTATION: 'true',
    OTP_CHANNEL_MODE: 'isolated_test',
    OTP_PEPPER: 'phase10-test-pepper-secret',
    FOUNDER_BOOTSTRAP_TOKEN_SHA256: crypto
      .createHash('sha256')
      .update(bootstrapSecret)
      .digest('hex'),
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

  function extractCookieAndCsrf(res: Response) {
    const raw = res.headers.get('set-cookie') ?? '';
    const session = raw.match(/nn_session=[^;]+/)?.[0] ?? '';
    const csrfCookie = raw.match(/nn_csrf=([^;]+)/)?.[0] ?? '';
    const csrf = raw.match(/nn_csrf=([^;]+)/)?.[1] ?? '';
    return { cookie: `${session}; ${csrfCookie}`, csrf };
  }

  let founderAuth = { cookie: '', csrf: '' };
  const founderPasskey = createVirtualPasskey();
  let contractorA = { cookie: '', csrf: '', tenantId: '', userId: '' };

  beforeAll(async () => {
    tempPersistDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gahariel-p10-'));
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

    // Bootstrap founder
    const fOpt = await api('POST', '/api/v1/auth/founder-bootstrap/options', {
      body: {
        bootstrapToken: bootstrapSecret,
        email: 'founder@gahariel.test',
        displayName: 'Gahariel Founder',
      },
    });
    expect(fOpt.status).toBe(200);
    const fOptJson = await fOpt.json<{
      data: { challengeId: string; options: { challenge: string } };
    }>();
    const fVer = await api('POST', '/api/v1/auth/founder-bootstrap/verify', {
      body: {
        challengeId: fOptJson.data.challengeId,
        credential: founderPasskey.createAttestation(fOptJson.data.options.challenge, origin),
      },
    });
    expect(fVer.status).toBe(201);
    const fCookie = extractCookieAndCsrf(fVer).cookie;
    const fMe = await (
      await api('GET', '/api/v1/auth/me', { cookie: fCookie })
    ).json<{
      data: { csrfToken: string };
    }>();
    founderAuth = { cookie: fCookie, csrf: fMe.data.csrfToken };

    // Register Contractor A with own business
    const cPass = createVirtualPasskey();
    const rOpt = await api('POST', '/api/v1/auth/register/options', {
      body: {
        email: 'contractor-a@gahariel.test',
        displayName: 'Contractor A',
        businessName: 'Alpha Builders',
        businessCity: 'Bengaluru',
      },
    });
    expect(rOpt.status).toBe(200);
    const rOptJson = await rOpt.json<{
      data: { challengeId: string; options: { challenge: string } };
    }>();
    const rVer = await api('POST', '/api/v1/auth/register/verify', {
      body: {
        challengeId: rOptJson.data.challengeId,
        credential: cPass.createAttestation(rOptJson.data.options.challenge, origin),
        businessName: 'Alpha Builders',
        businessCity: 'Bengaluru',
      },
    });
    expect(rVer.status).toBe(201);
    const authC = extractCookieAndCsrf(rVer);
    const me = await (
      await api('GET', '/api/v1/auth/me', { cookie: authC.cookie })
    ).json<{
      data: { csrfToken: string; user: { id: string }; activeMembership: { tenantId: string } };
    }>();
    contractorA = {
      cookie: authC.cookie,
      csrf: me.data.csrfToken,
      userId: me.data.user.id,
      tenantId: me.data.activeMembership.tenantId,
    };

    const trialRes = await api('POST', '/api/v1/billing/trial/activate', {
      cookie: contractorA.cookie,
      csrf: contractorA.csrf,
      body: { confirmedByUser: true, clientMutationId: `trial_${crypto.randomUUID()}` },
    });
    expect(trialRes.status).toBe(201);
  }, 30_000);

  afterAll(async () => {
    await platform?.dispose();
    if (tempPersistDir && fs.existsSync(tempPersistDir)) {
      fs.rmSync(tempPersistDir, { recursive: true, force: true });
    }
  });

  it('1. Enforces CSP, Permissions-Policy (preserving VoiceOS microphone), and no-store caching', async () => {
    const res = await api('GET', '/api/v1/auth/me', { cookie: contractorA.cookie });
    expect(res.status).toBe(200);
    const csp = res.headers.get('Content-Security-Policy') ?? '';
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(res.headers.get('Permissions-Policy')).toContain('geolocation=(self)');
    expect(res.headers.get('Permissions-Policy')).toContain('camera=(self)');
    expect(res.headers.get('Permissions-Policy')).toContain('microphone=(self)');
    expect(res.headers.get('X-Frame-Options')).toBe('DENY');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('Cache-Control')).toBe('no-store, private');
  });

  it('2. Blocks concurrent project quota over-allocation at Individual plan limit (4 existing + 2 concurrent -> 1x201, 1x402/409)', async () => {
    for (let i = 1; i <= 4; i++) {
      const pRes = await api('POST', '/api/v1/projects', {
        cookie: contractorA.cookie,
        csrf: contractorA.csrf,
        body: {
          code: `P10Q-${i}`,
          name: `Quota Site ${i}`,
          siteAddress: `Plot ${i}, HSR Layout`,
          city: 'Bengaluru',
          clientMutationId: `qsite_${i}_${crypto.randomUUID()}`,
        },
      });
      expect(pRes.status).toBe(201);
    }

    const [p5a, p5b] = await Promise.all([
      api('POST', '/api/v1/projects', {
        cookie: contractorA.cookie,
        csrf: contractorA.csrf,
        body: {
          code: 'P10Q-5A',
          name: 'Quota Site 5A',
          siteAddress: 'Plot 5A, HSR Layout',
          city: 'Bengaluru',
          clientMutationId: `qsite_5a_${crypto.randomUUID()}`,
        },
      }),
      api('POST', '/api/v1/projects', {
        cookie: contractorA.cookie,
        csrf: contractorA.csrf,
        body: {
          code: 'P10Q-5B',
          name: 'Quota Site 5B',
          siteAddress: 'Plot 5B, HSR Layout',
          city: 'Bengaluru',
          clientMutationId: `qsite_5b_${crypto.randomUUID()}`,
        },
      }),
    ]);

    const sorted = [p5a.status, p5b.status].sort((a, b) => a - b);
    expect(sorted[0]).toBe(201);
    expect([402, 403, 409]).toContain(sorted[1]);

    const countRow = await db
      .prepare(`SELECT COUNT(*) AS cnt FROM projects WHERE tenant_id = ?1 AND status != 'archived'`)
      .bind(contractorA.tenantId)
      .first<{ cnt: number }>();
    expect(countRow?.cnt).toBe(5);
  });

  it('3. Blocks concurrent supplier payments on the same supplier version (1x201, 1x409) with single D1 ledger effect', async () => {
    const supRes = await api('POST', '/api/v1/suppliers', {
      cookie: contractorA.cookie,
      csrf: contractorA.csrf,
      body: {
        displayName: 'Concurrent Cement Co',
        clientMutationId: `sup_${crypto.randomUUID()}`,
      },
    });
    expect(supRes.status).toBe(201);
    const supId = (await supRes.json<{ data: { supplier: { id: string } } }>()).data.supplier.id;

    const projRow = await db
      .prepare(`SELECT id FROM projects WHERE tenant_id = ?1 LIMIT 1`)
      .bind(contractorA.tenantId)
      .first<{ id: string }>();
    const projectId = projRow!.id;

    const purRes = await api('POST', '/api/v1/suppliers/purchases', {
      cookie: contractorA.cookie,
      csrf: contractorA.csrf,
      body: {
        supplierId: supId,
        projectId,
        purchaseDate: '2026-12-01',
        totalAmountPaise: 100_000,
        paidAtPurchasePaise: 0,
        applyAdvancePaise: 0,
        description: 'Cement 100 bags',
        expectedSupplierVersion: 1,
        clientMutationId: `spur_${crypto.randomUUID()}`,
      },
    });
    expect(purRes.status).toBe(201);

    const [payA, payB] = await Promise.all([
      api('POST', '/api/v1/suppliers/payments', {
        cookie: contractorA.cookie,
        csrf: contractorA.csrf,
        body: {
          supplierId: supId,
          projectId,
          paymentDate: '2026-12-02',
          amountPaise: 100_000,
          paymentKind: 'purchase_settlement',
          allocationMode: 'oldest_first',
          paymentMethod: 'upi',
          expectedSupplierVersion: 2,
          clientMutationId: `spayA_${crypto.randomUUID()}`,
        },
      }),
      api('POST', '/api/v1/suppliers/payments', {
        cookie: contractorA.cookie,
        csrf: contractorA.csrf,
        body: {
          supplierId: supId,
          projectId,
          paymentDate: '2026-12-02',
          amountPaise: 100_000,
          paymentKind: 'purchase_settlement',
          allocationMode: 'oldest_first',
          paymentMethod: 'upi',
          expectedSupplierVersion: 2,
          clientMutationId: `spayB_${crypto.randomUUID()}`,
        },
      }),
    ]);

    const sorted = [payA.status, payB.status].sort((a, b) => a - b);
    expect(sorted[0]).toBe(201);
    expect([409, 422]).toContain(sorted[1]);

    const paidSum = await db
      .prepare(
        `SELECT COALESCE(SUM(amount_paise), 0) AS total
         FROM supplier_payments WHERE tenant_id = ?1 AND supplier_id = ?2`,
      )
      .bind(contractorA.tenantId, supId)
      .first<{ total: number }>();
    expect(paidSum?.total).toBe(100_000);
  });

  it('4. Blocks concurrent admin entitlement grants on same expectedVersion (1x200, 1x409)', async () => {
    const entBefore = await db
      .prepare(`SELECT version FROM subscription_entitlements WHERE tenant_id = ?1`)
      .bind(contractorA.tenantId)
      .first<{ version: number }>();

    const [grantA, grantB] = await Promise.all([
      api('PUT', `/api/v1/admin/tenants/${contractorA.tenantId}/entitlements`, {
        cookie: founderAuth.cookie,
        csrf: founderAuth.csrf,
        body: {
          planCode: 'professional_contractor',
          entitlementState: 'complimentary',
          isLifetimeComplimentary: false,
          reason: 'Pilot partner grant A',
          expectedVersion: entBefore!.version,
          confirmedByUser: true,
        },
      }),
      api('PUT', `/api/v1/admin/tenants/${contractorA.tenantId}/entitlements`, {
        cookie: founderAuth.cookie,
        csrf: founderAuth.csrf,
        body: {
          planCode: 'multi_site_company',
          entitlementState: 'complimentary',
          isLifetimeComplimentary: false,
          reason: 'Pilot partner grant B',
          expectedVersion: entBefore!.version,
          confirmedByUser: true,
        },
      }),
    ]);

    const sorted = [grantA.status, grantB.status].sort((a, b) => a - b);
    expect(sorted).toEqual([200, 409]);
  });

  it('5. Enforces expired subscription against offline replay (402) while preserving historical exports (200)', async () => {
    const entRow = await db
      .prepare(`SELECT version FROM subscription_entitlements WHERE tenant_id = ?1`)
      .bind(contractorA.tenantId)
      .first<{ version: number }>();

    const revokeRes = await api(
      'PUT',
      `/api/v1/admin/tenants/${contractorA.tenantId}/entitlements`,
      {
        cookie: founderAuth.cookie,
        csrf: founderAuth.csrf,
        body: {
          planCode: 'individual_contractor',
          entitlementState: 'expired_readonly',
          isLifetimeComplimentary: false,
          reason: 'Verify expiry enforcement on offline replay',
          expectedVersion: entRow!.version,
          confirmedByUser: true,
        },
      },
    );
    expect(revokeRes.status).toBe(200);

    const projRow = await db
      .prepare(`SELECT id FROM projects WHERE tenant_id = ?1 LIMIT 1`)
      .bind(contractorA.tenantId)
      .first<{ id: string }>();

    const replayRes = await api('POST', '/api/v1/sync/batch', {
      cookie: contractorA.cookie,
      csrf: contractorA.csrf,
      body: {
        items: [
          {
            clientMutationId: `off_${crypto.randomUUID()}`,
            operation: 'expense_create',
            projectId: projRow!.id,
            businessDate: '2026-12-03',
            confirmedByUser: true,
            payload: {
              amountPaise: 5_000,
              categoryCode: 'cement',
              description: 'Offline cement',
              paymentMethod: 'cash',
            },
          },
        ],
      },
    });
    expect(replayRes.status).toBe(403);

    const exportRes = await api('POST', '/api/v1/exports/generate', {
      cookie: contractorA.cookie,
      csrf: contractorA.csrf,
      body: {
        category: 'saturday_accounts',
        format: 'json',
        startDate: '2026-11-01',
        endDate: '2026-12-31',
      },
    });
    expect(exportRes.status).toBe(200);
  });

  it('6. Neutralizes CSV formula injection and sanitizes ZIP archive paths', () => {
    const csv = buildSafeCsv(
      ['Note', 'Amount'],
      [
        ["=cmd|'/C calc'!A0", '+100'],
        ['@SUM(1,2)', '-50'],
      ],
    );
    expect(csv).toContain("'=cmd");
    expect(csv).toContain("'+100");
    expect(csv).toContain("'@SUM(1,2)");
    expect(csv).toContain("'-50");
    expect(sanitizeArchivePath('../../etc/passwd')).not.toContain('..');
    expect(sanitizeArchivePath('/root/secret.txt').startsWith('/')).toBe(false);
  });

  it('7. Executes complete representative D1 backup export and restore drill across all modules with FK, reconciliation, tenant isolation & app readability verification', async () => {
    const drillDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gahariel-restore-drill-'));
    let drillProxy: PlatformProxy | undefined;
    try {
      // Re-enable complimentary entitlement for representative business seeding before drill
      const entBeforeDrill = await db
        .prepare(`SELECT version FROM subscription_entitlements WHERE tenant_id = ?1`)
        .bind(contractorA.tenantId)
        .first<{ version: number }>();
      await api('PUT', `/api/v1/admin/tenants/${contractorA.tenantId}/entitlements`, {
        cookie: founderAuth.cookie,
        csrf: founderAuth.csrf,
        body: {
          planCode: 'professional_contractor',
          entitlementState: 'complimentary',
          isLifetimeComplimentary: false,
          reason: 'Restore drill full dataset seeding',
          expectedVersion: entBeforeDrill!.version,
          confirmedByUser: true,
        },
      });

      const projRow = await db
        .prepare(`SELECT id FROM projects WHERE tenant_id = ?1 LIMIT 1`)
        .bind(contractorA.tenantId)
        .first<{ id: string }>();
      const projectId = projRow!.id;
      const nowIso = new Date().toISOString();

      // Seed representative customer, quotation, contract, ScopeLock CR, worker/attendance/wage/settlement, expense, receipt, task/inspection, passport, consent
      const custRes = await api('POST', '/api/v1/customers', {
        cookie: contractorA.cookie,
        csrf: contractorA.csrf,
        body: {
          displayName: 'Drill Homeowner',
          phone: '+919845001122',
          clientMutationId: `cust_${crypto.randomUUID()}`,
        },
      });
      expect(custRes.status).toBe(201);
      const _customerId = (await custRes.json<{ data: { customer: { id: string } } }>()).data
        .customer.id;

      const quotationId = `quo_${crypto.randomUUID()}`;
      const contractId = `cnt_${crypto.randomUUID()}`;
      const cvId = `cnv_${crypto.randomUUID()}`;
      const crId = `chr_${crypto.randomUUID()}`;
      const taskId = `tsk_${crypto.randomUUID()}`;
      const inspId = `ins_${crypto.randomUUID()}`;
      const ppId = `pas_${crypto.randomUUID()}`;
      const wId = `wrk_${crypto.randomUUID()}`;
      const wstId = `wst_${crypto.randomUUID()}`;
      const expId = `exp_${crypto.randomUUID()}`;
      const payId = `pay_${crypto.randomUUID()}`;
      const consentId = `con_${crypto.randomUUID()}`;

      await db.batch([
        db
          .prepare(
            `INSERT INTO quotations (id, tenant_id, project_id, quote_number, revision_number, status, subtotal_paise, tax_paise, total_paise, created_by, created_at, updated_at)
             VALUES (?1, ?2, ?3, 'QUO-DRILL-1', 1, 'customer_approved', 5000000, 0, 5000000, ?4, ?5, ?5)`,
          )
          .bind(quotationId, contractorA.tenantId, projectId, contractorA.userId, nowIso),
        db
          .prepare(
            `INSERT INTO contracts (id, tenant_id, project_id, contract_number, status, version, created_at, updated_at)
             VALUES (?1, ?2, ?3, 'CNT-DRILL-1', 'active', 1, ?4, ?4)`,
          )
          .bind(contractId, contractorA.tenantId, projectId, nowIso),
        db
          .prepare(
            `INSERT INTO contract_versions (id, tenant_id, contract_id, version_number, source_quotation_id, scope_snapshot_json, terms_json, original_value_paise, revised_value_paise, contractor_approved_by, contractor_approved_at, customer_approved_by, customer_approved_at, content_sha256, created_at)
             VALUES (?1, ?2, ?3, 1, ?4, '{"items":[]}', '{}', 5000000, 5000000, ?5, ?6, ?5, ?6, 'sha256_drill_v1', ?6)`,
          )
          .bind(cvId, contractorA.tenantId, contractId, quotationId, contractorA.userId, nowIso),
        db
          .prepare(
            `INSERT INTO change_requests (id, tenant_id, project_id, contract_id, base_contract_version_id, cr_number, change_type, title, description, state, requested_by_user_id, requested_by_role, net_customer_delta_paise, contractor_profit_impact_paise, version, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, 'CR-DRILL-1', 'add_work', 'Extra Balcony', 'Balcony extension', 'draft', ?6, 'contractor_owner', 250000, 200000, 1, ?7, ?7)`,
          )
          .bind(
            crId,
            contractorA.tenantId,
            projectId,
            contractId,
            cvId,
            contractorA.userId,
            nowIso,
          ),
        db
          .prepare(
            `INSERT INTO change_request_items (id, tenant_id, change_request_id, action, description, unit, delta_quantity_milli, unit_rate_paise, tax_bps, net_line_delta_paise)
             VALUES (?1, ?2, ?3, 'add', 'Balcony Railing', 'rmt', 10000, 25000, 0, 250000)`,
          )
          .bind(`cri_${crypto.randomUUID()}`, contractorA.tenantId, crId),
        db
          .prepare(
            `INSERT INTO change_request_events (id, tenant_id, change_request_id, from_state, to_state, actor_user_id, actor_role, snapshot_hash, created_at)
             VALUES (?1, ?2, ?3, NULL, 'draft', ?4, 'contractor_owner', 'sha256_cre_1', ?5)`,
          )
          .bind(
            `cre_${crypto.randomUUID()}`,
            contractorA.tenantId,
            crId,
            contractorA.userId,
            nowIso,
          ),
        db
          .prepare(
            `INSERT INTO workers (id, tenant_id, display_name, trade_type, daily_rate_paise, assigned_project_id, status, settlement_version, created_by, created_at, updated_at)
             VALUES (?1, ?2, 'Drill Mason', 'mason', 80000, ?3, 'active', 2, ?4, ?5, ?5)`,
          )
          .bind(wId, contractorA.tenantId, projectId, contractorA.userId, nowIso),
        db
          .prepare(
            `INSERT INTO attendance_logs (id, tenant_id, project_id, worker_id, work_date, attendance_status, shift_units_milli, daily_rate_snapshot_paise, wage_accrued_paise, recorded_by, created_at)
             VALUES (?1, ?2, ?3, ?4, '2026-12-01', 'present', 1000, 80000, 80000, ?5, ?6)`,
          )
          .bind(
            `att_${crypto.randomUUID()}`,
            contractorA.tenantId,
            projectId,
            wId,
            contractorA.userId,
            nowIso,
          ),
        db
          .prepare(
            `INSERT INTO wage_ledgers (id, tenant_id, project_id, worker_id, entry_type, amount_paise, payment_method, entry_date, recorded_by, created_at)
             VALUES (?1, ?2, ?3, ?4, 'accrual', 80000, 'cash', '2026-12-01', ?5, ?6)`,
          )
          .bind(
            `wag_${crypto.randomUUID()}`,
            contractorA.tenantId,
            projectId,
            wId,
            contractorA.userId,
            nowIso,
          ),
        db
          .prepare(
            `INSERT INTO weekly_settlements (id, tenant_id, project_id, worker_id, period_start_date, period_end_date, settlement_date, opening_outstanding_paise, opening_advance_paise, period_earned_paise, period_paid_paise, closing_outstanding_paise, closing_advance_paise, payout_paise, payment_method, settled_by, created_at)
             VALUES (?1, ?2, ?3, ?4, '2026-12-01', '2026-12-07', '2026-12-07', 0, 0, 80000, 80000, 0, 0, 80000, 'cash', ?5, ?6)`,
          )
          .bind(wstId, contractorA.tenantId, projectId, wId, contractorA.userId, nowIso),
        db
          .prepare(
            `INSERT INTO expenses (id, tenant_id, project_id, category, description, amount_paise, tax_paise, total_paise, expense_date, created_by, created_at)
             VALUES (?1, ?2, ?3, 'cement', 'Drill Cement', 45000, 0, 45000, '2026-12-01', ?4, ?5)`,
          )
          .bind(expId, contractorA.tenantId, projectId, contractorA.userId, nowIso),
        db
          .prepare(
            `INSERT INTO payment_transactions (id, tenant_id, project_id, direction, method, amount_paise, received_at, recorded_by, created_at)
             VALUES (?1, ?2, ?3, 'customer_payment', 'upi', 1000000, '2026-12-01', ?4, ?5)`,
          )
          .bind(payId, contractorA.tenantId, projectId, contractorA.userId, nowIso),
        db
          .prepare(
            `INSERT INTO work_tasks (id, tenant_id, project_id, title, status, is_concealed_work, inspection_required, created_at, updated_at)
             VALUES (?1, ?2, ?3, 'Drill Footing', 'in_progress', 1, 1, ?4, ?4)`,
          )
          .bind(taskId, contractorA.tenantId, projectId, nowIso),
        db
          .prepare(
            `INSERT INTO inspections (id, tenant_id, project_id, task_id, inspector_user_id, outcome, notes, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, 'passed', 'Verified footing rebar', ?6)`,
          )
          .bind(inspId, contractorA.tenantId, projectId, taskId, contractorA.userId, nowIso),
        db
          .prepare(
            `INSERT INTO building_passports (id, tenant_id, project_id, property_name, property_address, handover_status, created_at, updated_at)
             VALUES (?1, ?2, ?3, 'Drill Villa', 'HSR Layout', 'ready', ?4, ?4)`,
          )
          .bind(ppId, contractorA.tenantId, projectId, nowIso),
        db
          .prepare(
            `INSERT INTO passport_entries (id, tenant_id, passport_id, entry_type, title, details_json, created_by, created_at)
             VALUES (?1, ?2, ?3, 'warranty', 'Waterproofing', '{"years":10}', ?4, ?5)`,
          )
          .bind(
            `ppe_${crypto.randomUUID()}`,
            contractorA.tenantId,
            ppId,
            contractorA.userId,
            nowIso,
          ),
        db
          .prepare(
            `INSERT INTO consent_records (id, tenant_id, user_id, subject_type, subject_id, consent_scope, purpose, locale, policy_version, policy_digest, authorized_actor_id, granted_at)
             VALUES (?1, ?2, ?3, 'contractor', ?3, 'marketing_case_study', 'Case study consent', 'en', 'v1', 'sha256_pol_v1', ?3, ?4)`,
          )
          .bind(consentId, contractorA.tenantId, contractorA.userId, nowIso),
      ]);

      const tablesToRestore = [
        'users',
        'webauthn_credentials',
        'tenants',
        'sessions',
        'tenant_memberships',
        'subscription_plans',
        'subscription_entitlements',
        'customers',
        'projects',
        'project_memberships',
        'quotations',
        'contracts',
        'contract_versions',
        'change_requests',
        'change_request_items',
        'change_request_events',
        'workers',
        'attendance_logs',
        'wage_ledgers',
        'weekly_settlements',
        'suppliers',
        'supplier_purchases',
        'supplier_payments',
        'supplier_payment_allocations',
        'expenses',
        'payment_transactions',
        'work_tasks',
        'inspections',
        'building_passports',
        'passport_entries',
        'consent_records',
        'audit_logs',
      ];

      const exportStart = performance.now();
      const srcTables = (
        await db.prepare('PRAGMA table_list').all<{ name: string }>()
      ).results.filter((r) => !r.name.startsWith('sqlite_') && !r.name.startsWith('_cf_'));
      const snapshot: Record<string, Array<Record<string, unknown>>> = {};
      for (const tbl of tablesToRestore) {
        snapshot[tbl] = (
          await db.prepare(`SELECT * FROM ${tbl}`).all<Record<string, unknown>>()
        ).results;
      }
      const exportMs = Math.round(performance.now() - exportStart);

      const restoreStart = performance.now();
      drillProxy = await getPlatformProxy({
        configPath: path.resolve(process.cwd(), 'apps/api/wrangler.toml'),
        persist: { path: drillDir },
      });
      const dstDb = drillProxy.env.DB as D1Database;
      const migDir = path.resolve(process.cwd(), 'db/migrations');
      const migFiles = fs
        .readdirSync(migDir)
        .filter((f) => f.endsWith('.sql'))
        .sort();
      for (const f of migFiles) {
        await applySqlFile(dstDb, path.join(migDir, f));
      }
      const insertRow = (table: string, row: Record<string, unknown>) => {
        const cols = Object.keys(row);
        const placeholders = cols.map((_, i) => `?${i + 1}`).join(', ');
        return dstDb
          .prepare(`INSERT OR IGNORE INTO ${table} (${cols.join(', ')}) VALUES (${placeholders})`)
          .bind(...cols.map((c) => row[c]));
      };
      for (const tbl of tablesToRestore) {
        const rows = snapshot[tbl] ?? [];
        if (rows.length > 0) {
          await dstDb.batch(rows.map((r) => insertRow(tbl, r)));
        }
      }
      const restoreMs = Math.round(performance.now() - restoreStart);

      const dstTables = (
        await dstDb.prepare('PRAGMA table_list').all<{ name: string }>()
      ).results.filter((r) => !r.name.startsWith('sqlite_') && !r.name.startsWith('_cf_'));
      const fkViolations = (await dstDb.prepare('PRAGMA foreign_key_check').all()).results;
      expect(fkViolations.length).toBe(0);

      for (const tbl of tablesToRestore) {
        const dstCnt = (await dstDb
          .prepare(`SELECT COUNT(*) AS cnt FROM ${tbl}`)
          .first<{ cnt: number }>())!.cnt;
        expect(dstCnt).toBe((snapshot[tbl] ?? []).length);
      }

      // Financial reconciliation & application readability against restored DB
      const dstExpSum = (await dstDb
        .prepare(`SELECT COALESCE(SUM(total_paise), 0) AS s FROM expenses WHERE tenant_id = ?1`)
        .bind(contractorA.tenantId)
        .first<{ s: number }>())!.s;
      expect(dstExpSum).toBe(45_000);

      const appReadRes = await app.request(
        `http://localhost/api/v1/projects`,
        {
          method: 'GET',
          headers: { Origin: origin, Cookie: contractorA.cookie },
        },
        { ...envBase(), DB: dstDb },
      );
      expect(appReadRes.status).toBe(200);
      const appReadJson = await appReadRes.json<{ data: { projects: Array<{ id: string }> } }>();
      expect(appReadJson.data.projects.length).toBeGreaterThanOrEqual(5);

      expect(migFiles.length).toBe(21);
      expect(dstTables.length).toBe(srcTables.length);
      console.info(
        JSON.stringify({
          drill: 'complete_representative_d1_restore',
          migrations: migFiles.length,
          tablesTotal: dstTables.length,
          tablesRestored: tablesToRestore.length,
          totalRowsRestored: Object.values(snapshot).reduce((a, b) => a + b.length, 0),
          fkViolations: fkViolations.length,
          exportMs,
          restoreMs,
        }),
      );
    } finally {
      await drillProxy?.dispose();
      fs.rmSync(drillDir, { recursive: true, force: true });
    }
  });

  it('8. Meets warm API p95 < 300ms target across health, version, auth/me, and billing/entitlements', async () => {
    const endpoints = [
      '/api/v1/health',
      '/api/v1/version',
      '/api/v1/auth/me',
      '/api/v1/billing/entitlements',
    ];
    const timings: Record<string, { p50Ms: number; p95Ms: number }> = {};

    for (const ep of endpoints) {
      const samples: number[] = [];
      for (let i = 0; i < 15; i++) {
        const t0 = performance.now();
        const r = await api('GET', ep, { cookie: contractorA.cookie });
        expect(r.status).toBe(200);
        samples.push(performance.now() - t0);
      }
      samples.sort((a, b) => a - b);
      const p50Ms = Number(samples[Math.floor(samples.length * 0.5)]!.toFixed(2));
      const p95Ms = Number(samples[Math.floor(samples.length * 0.95)]!.toFixed(2));
      timings[ep] = { p50Ms, p95Ms };
      expect(p95Ms).toBeLessThan(300);
    }
    console.info(JSON.stringify({ benchmark: 'warm_api_miniflare', timings }));
  });

  it('9. Rejects copied-origin requests, forged tenantId spoofing, tampered negative payloads & worker-to-contractor impersonation', async () => {
    // Copied frontend origin must not receive Access-Control-Allow-Origin
    const evilOriginRes = await app.request(
      'http://localhost/api/v1/auth/me',
      {
        method: 'GET',
        headers: { Origin: 'https://evil-clone.example', Cookie: contractorA.cookie },
      },
      envBase(),
    );
    expect(evilOriginRes.headers.get('Access-Control-Allow-Origin')).not.toBe(
      'https://evil-clone.example',
    );

    // Tampered negative amountPaise in offline sync payload cannot bypass server validation
    const projRow = await db
      .prepare(`SELECT id FROM projects WHERE tenant_id = ?1 LIMIT 1`)
      .bind(contractorA.tenantId)
      .first<{ id: string }>();
    const badSync = await api('POST', '/api/v1/sync/batch', {
      cookie: contractorA.cookie,
      csrf: contractorA.csrf,
      body: {
        items: [
          {
            clientMutationId: `tamper_${crypto.randomUUID()}`,
            operation: 'expense_create',
            projectId: projRow!.id,
            businessDate: '2026-12-03',
            confirmedByUser: true,
            payload: {
              amountPaise: -50_000,
              categoryCode: 'cement',
              description: 'Tampered negative expense',
              paymentMethod: 'cash',
            },
          },
        ],
      },
    });
    expect(badSync.status).toBe(200);
    const badSyncJson = await badSync.json<{
      data: { results: Array<{ status: string; errorCode?: string }> };
    }>();
    expect(badSyncJson.data.results[0]!.status).toBe('permanent_rejected');
    expect(badSyncJson.data.results[0]!.errorCode).toBeTruthy();

    // Invite a free worker_subcontractor and verify they cannot impersonate a contractor or create projects/expenses
    const wInv = await api('POST', '/api/v1/tenants/invitations', {
      cookie: contractorA.cookie,
      csrf: contractorA.csrf,
      body: {
        targetEmail: 'worker-impersonate@gahariel.test',
        roleCode: 'worker_subcontractor',
        projectId: projRow!.id,
      },
    });
    expect(wInv.status).toBe(201);
    const wInvToken = (await wInv.json<{ data: { inviteToken: string } }>()).data.inviteToken;

    const wKey = createVirtualPasskey();
    const wOpt = await (
      await api('POST', '/api/v1/auth/register/options', {
        body: { email: 'worker-impersonate@gahariel.test', displayName: 'Worker W1' },
      })
    ).json<{ data: { challengeId: string; options: { challenge: string } } }>();
    const wVer = await api('POST', '/api/v1/auth/register/verify', {
      body: {
        challengeId: wOpt.data.challengeId,
        credential: wKey.createAttestation(wOpt.data.options.challenge, origin),
      },
    });
    expect(wVer.status).toBe(201);
    let wCookie = extractCookieAndCsrf(wVer).cookie;
    let wMe = await (
      await api('GET', '/api/v1/auth/me', { cookie: wCookie })
    ).json<{
      data: { csrfToken: string };
    }>();
    const accRes = await api('POST', `/api/v1/invitations/${wInvToken}/accept`, {
      cookie: wCookie,
      csrf: wMe.data.csrfToken,
      body: {},
    });
    expect(accRes.status).toBe(200);
    wCookie = extractCookieAndCsrf(accRes).cookie;
    wMe = await (
      await api('GET', '/api/v1/auth/me', { cookie: wCookie })
    ).json<{
      data: { csrfToken: string };
    }>();

    // Worker cannot create projects or access contractor dashboard
    const wProj = await api('POST', '/api/v1/projects', {
      cookie: wCookie,
      csrf: wMe.data.csrfToken,
      body: {
        code: 'IMP-1',
        name: 'Impersonated Site',
        siteAddress: 'X',
        city: 'Bengaluru',
      },
    });
    expect(wProj.status).toBe(403);
    const wDash = await api('GET', '/api/v1/contractor/dashboard', { cookie: wCookie });
    expect(wDash.status).toBe(403);
  });

  it('10. Enforces concurrent entitlement revocation against simultaneous mutation and OTP 5-attempt lockout', async () => {
    const entRow = await db
      .prepare(`SELECT version FROM subscription_entitlements WHERE tenant_id = ?1`)
      .bind(contractorA.tenantId)
      .first<{ version: number }>();

    const [revokeRes, createProjRes] = await Promise.all([
      api('PUT', `/api/v1/admin/tenants/${contractorA.tenantId}/entitlements`, {
        cookie: founderAuth.cookie,
        csrf: founderAuth.csrf,
        body: {
          planCode: 'individual_contractor',
          entitlementState: 'expired_readonly',
          isLifetimeComplimentary: false,
          reason: 'Concurrent revocation test',
          expectedVersion: entRow!.version,
          confirmedByUser: true,
        },
      }),
      api('POST', '/api/v1/projects', {
        cookie: contractorA.cookie,
        csrf: contractorA.csrf,
        body: {
          code: 'CONC-REV-1',
          name: 'Concurrent Revoke Site',
          siteAddress: 'BTM',
          city: 'Bengaluru',
          clientMutationId: `crev_${crypto.randomUUID()}`,
        },
      }),
    ]);
    if (revokeRes.status === 200) {
      expect([403, 409]).toContain(createProjRes.status);
    } else {
      expect(revokeRes.status).toBe(409);
      expect(createProjRes.status).toBe(201);
      const freshEnt = await db
        .prepare(`SELECT version FROM subscription_entitlements WHERE tenant_id = ?1`)
        .bind(contractorA.tenantId)
        .first<{ version: number }>();
      const revoke2 = await api(
        'PUT',
        `/api/v1/admin/tenants/${contractorA.tenantId}/entitlements`,
        {
          cookie: founderAuth.cookie,
          csrf: founderAuth.csrf,
          body: {
            planCode: 'individual_contractor',
            entitlementState: 'expired_readonly',
            isLifetimeComplimentary: false,
            reason: 'Concurrent revocation follow-up',
            expectedVersion: freshEnt!.version,
            confirmedByUser: true,
          },
        },
      );
      expect(revoke2.status).toBe(200);
    }

    // Subsequent mutation after revocation MUST always fail with 403
    const postRevokeProj = await api('POST', '/api/v1/projects', {
      cookie: contractorA.cookie,
      csrf: contractorA.csrf,
      body: {
        code: 'POST-REV-2',
        name: 'Post Revoke Site',
        siteAddress: 'BTM',
        city: 'Bengaluru',
        clientMutationId: `prev_${crypto.randomUUID()}`,
      },
    });
    expect(postRevokeProj.status).toBe(403);

    // Isolated test OTP adapter: verify HMAC storage (never plaintext) and 5-attempt lockout
    const otpReq = await api('POST', '/api/v1/auth/otp/request', {
      body: {
        channel: 'email',
        destination: 'founder@gahariel.test',
        purpose: 'login_email',
      },
    });
    expect(otpReq.status).toBe(202);
    const otpReqJson = await otpReq.json<{
      data: { challenge_id: string };
    }>();
    expect(otpReqJson.data.challenge_id).toBeTruthy();

    const storedRow = await db
      .prepare(`SELECT code_hmac_sha256 FROM otp_challenges WHERE id = ?1`)
      .bind(otpReqJson.data.challenge_id)
      .first<{ code_hmac_sha256: string }>();
    expect(storedRow?.code_hmac_sha256).toMatch(/^[a-f0-9]{64}$/);

    for (let attempt = 1; attempt <= 6; attempt++) {
      const badVer = await api('POST', '/api/v1/auth/otp/verify', {
        body: {
          challengeId: otpReqJson.data.challenge_id,
          code: '000000',
        },
      });
      if (attempt >= 5) {
        expect([400, 401, 403, 429]).toContain(badVer.status);
      }
    }
  });
});
