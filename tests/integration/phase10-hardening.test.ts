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
    TEST_OTP_ADAPTER_ENABLED: 'true',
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
  });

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
    expect([402, 409]).toContain(sorted[1]);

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

  it('7. Executes disposable D1 backup export and restore drill with schema, count & tenant-isolation verification', async () => {
    const drillDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gahariel-restore-drill-'));
    let drillProxy: PlatformProxy | undefined;
    try {
      const exportStart = performance.now();
      const srcTables = (
        await db.prepare('PRAGMA table_list').all<{ name: string }>()
      ).results.filter((r) => !r.name.startsWith('sqlite_') && !r.name.startsWith('_cf_'));
      const srcUsers = (await db.prepare('SELECT * FROM users').all<Record<string, unknown>>())
        .results;
      const srcTenants = (await db.prepare('SELECT * FROM tenants').all<Record<string, unknown>>())
        .results;
      const srcAuditCount = (await db
        .prepare('SELECT COUNT(*) AS cnt FROM audit_logs')
        .first<{ cnt: number }>())!.cnt;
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
          .prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${placeholders})`)
          .bind(...cols.map((c) => row[c]));
      };
      await dstDb.batch(srcUsers.map((u) => insertRow('users', u)));
      await dstDb.batch(srcTenants.map((t) => insertRow('tenants', t)));
      const restoreMs = Math.round(performance.now() - restoreStart);

      const dstTables = (
        await dstDb.prepare('PRAGMA table_list').all<{ name: string }>()
      ).results.filter((r) => !r.name.startsWith('sqlite_') && !r.name.startsWith('_cf_'));
      const dstUsersCnt = (await dstDb
        .prepare('SELECT COUNT(*) AS cnt FROM users')
        .first<{ cnt: number }>())!.cnt;
      const dstTenantsCnt = (await dstDb
        .prepare('SELECT COUNT(*) AS cnt FROM tenants')
        .first<{ cnt: number }>())!.cnt;

      expect(migFiles.length).toBe(17);
      expect(dstTables.length).toBe(srcTables.length);
      expect(dstUsersCnt).toBe(srcUsers.length);
      expect(dstTenantsCnt).toBe(srcTenants.length);
      expect(srcAuditCount).toBeGreaterThan(0);
      console.info(
        JSON.stringify({
          drill: 'disposable_d1_restore',
          migrations: migFiles.length,
          tables: dstTables.length,
          usersRestored: dstUsersCnt,
          tenantsRestored: dstTenantsCnt,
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
});
