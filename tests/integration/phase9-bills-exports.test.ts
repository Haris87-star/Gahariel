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

describe('Phase 9B MaterialPulse Bill Intelligence, Saturday Archive & Data Freedom Exports — Real Miniflare D1', () => {
  let proxy: PlatformProxy<{ DB: D1Database }>;
  let persistDir: string;
  const app = createApp();
  const origin = 'http://localhost:5173';

  let contractorCookie = '';
  let contractorCsrf = '';
  let tenantId = '';
  let projectId = '';
  let supplierId = '';
  let otherContractorCookie = '';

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
        APP_ENV: 'test',
        APP_VERSION: '0.9.0-phase9',
        STORAGE_MODE: 'deferred',
        RP_ID: 'localhost',
        RP_NAME: 'Gahariel',
        ALLOWED_ORIGIN: origin,
        EXPECTED_ORIGIN: origin,
        REGISTRATION_MODE: 'open',
        TEST_BYPASS_ATTESTATION: 'true',
      },
    );
  }

  beforeAll(async () => {
    persistDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nn-p9b-d1-'));
    proxy = await getPlatformProxy({
      configPath: path.resolve('apps/api/wrangler.toml'),
      persist: { path: persistDir },
    });
    for (const file of fs
      .readdirSync(path.resolve('db/migrations'))
      .filter((f) => f.endsWith('.sql'))
      .sort()) {
      await applySqlFile(proxy.env.DB, path.join(path.resolve('db/migrations'), file));
    }

    const reg = async (email: string, biz: string) => {
      const key = createVirtualPasskey();
      const opt = await (
        await api('POST', '/api/v1/auth/register/options', {
          body: { email, displayName: biz, businessName: biz, businessCity: 'Bengaluru' },
        })
      ).json<{ data: { challengeId: string; options: { challenge: string } } }>();
      const ver = await api('POST', '/api/v1/auth/register/verify', {
        body: {
          challengeId: opt.data.challengeId,
          credential: key.buildRegistrationResponse(opt.data.options.challenge, origin),
          businessName: biz,
          businessCity: 'Bengaluru',
        },
      });
      const cookie = extractSessionCookie(ver);
      const me = await (
        await api('GET', '/api/v1/auth/me', { cookie })
      ).json<{
        data: { csrfToken: string; activeMembership: { tenantId: string } };
      }>();
      await api('POST', '/api/v1/billing/trial/activate', {
        cookie,
        csrf: me.data.csrfToken,
        body: { confirmedByUser: true },
      });
      return { cookie, csrf: me.data.csrfToken, tenantId: me.data.activeMembership.tenantId };
    };

    const c1 = await reg('p9b-c1@example.com', 'Gahariel Builders A');
    contractorCookie = c1.cookie;
    contractorCsrf = c1.csrf;
    tenantId = c1.tenantId;

    const c2 = await reg('p9b-c2@example.com', 'Other Builders B');
    otherContractorCookie = c2.cookie;

    const pRes = await api('POST', '/api/v1/projects', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: { code: 'P9B-1', name: 'Jayanagar Site', siteAddress: 'Jayanagar', city: 'Bengaluru' },
    });
    projectId = (await pRes.json<{ data: { id: string } }>()).data.id;

    const sRes = await api('POST', '/api/v1/suppliers', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: { displayName: '=SUM(A1) Hardware', supplierCategory: 'cement' },
    });
    supplierId = (await sRes.json<{ data: { supplier: { id: string } } }>()).data.supplier.id;
  }, 30_000);

  afterAll(async () => {
    await proxy.dispose();
    fs.rmSync(persistDir, { recursive: true, force: true });
  });

  it('handles 4 purchase pathways, duplicate warnings, price history, Saturday report, and Data Freedom exports even after expiry', async () => {
    // 1. Disabled future_bill_scan returns 503 OCR_DISABLED_DEFERRED
    const scanRes = await api('POST', '/api/v1/purchases/bill-intelligence/record', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: {
        projectId,
        supplierId,
        recordingPathway: 'future_bill_scan',
        purchaseDate: '2026-12-05',
        description: 'Scan attempt',
        isTotalOnlyBreakdown: true,
        totalAmountPaise: 500_000,
        confirmedByUser: true,
      },
    });
    expect(scanRes.status).toBe(503);

    // 2. Shopkeeper-assisted voice (no shopkeeper account required) with printed items
    const shopRes = await api('POST', '/api/v1/purchases/bill-intelligence/record', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: {
        projectId,
        supplierId,
        recordingPathway: 'shopkeeper_assisted_voice',
        shopkeeperConsentRecorded: true,
        purchaseDate: '2026-12-05',
        billNumber: 'LH-2026-01',
        description: '=SUM(A1) Cement 50 bags', // also tests CSV formula-injection neutralization!
        items: [
          {
            materialName: 'OPC 53 Cement',
            specification: '50kg',
            unit: 'bag',
            quantityMilli: 50_000,
            unitRatePaise: 40_000,
          },
        ],
        discountPaise: 0,
        transportPaise: 50_000,
        taxPaise: 0,
        totalAmountPaise: 2_050_000,
        paidAtPurchasePaise: 1_000_000,
        confirmedByUser: true,
        clientMutationId: 'p9b-shop-001',
      },
    });
    expect(shopRes.status).toBe(201);

    // 3. Duplicate warning probe triggers without blocking when acknowledged
    const dupWarn = await api('POST', '/api/v1/purchases/bill-intelligence/record', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: {
        projectId,
        supplierId,
        recordingPathway: 'manual',
        purchaseDate: '2026-12-05',
        billNumber: 'LH-2026-01',
        description: 'Second genuine delivery same bill ref',
        isTotalOnlyBreakdown: true,
        totalAmountPaise: 2_050_000,
        confirmedByUser: true,
      },
    });
    expect(dupWarn.status).toBe(200);
    const dupJson = await dupWarn.json<{ data: { requires_duplicate_confirmation: boolean } }>();
    expect(dupJson.data.requires_duplicate_confirmation).toBe(true);

    // 4. Compatible material price history lookup
    const histRes = await api(
      'GET',
      '/api/v1/purchases/price-history?materialName=OPC%2053%20Cement&specification=50kg&unit=bag',
      { cookie: contractorCookie },
    );
    expect(histRes.status).toBe(200);
    const histJson = await histRes.json<{ data: { comparison: { latestRatePaise: number } } }>();
    expect(histJson.data.comparison.latestRatePaise).toBe(40_000);

    // 5. Extended Saturday Business Accounts report
    const satRes = await api('GET', '/api/v1/accounts/saturday-report?period=all_time', {
      cookie: contractorCookie,
    });
    expect(satRes.status).toBe(200);
    const satJson = await satRes.json<{
      data: { auto_settled: boolean; balances: { closing_supplier_due_paise: number } };
    }>();
    expect(satJson.data.auto_settled).toBe(false);
    expect(satJson.data.balances.closing_supplier_due_paise).toBe(1_050_000);

    // 6. Cross-tenant export blocked (404 project not found)
    const crossExport = await api('POST', '/api/v1/exports/generate', {
      cookie: otherContractorCookie,
      csrf: (
        await (
          await api('GET', '/api/v1/auth/me', { cookie: otherContractorCookie })
        ).json<{ data: { csrfToken: string } }>()
      ).data.csrfToken,
      body: { category: 'saturday_accounts', format: 'csv', projectId },
    });
    expect(crossExport.status).toBe(404);

    // 7. Expire subscription -> writes blocked (403), but Data Freedom exports (CSV, XLSX, ZIP) SUCCEED!
    await proxy.env.DB.prepare(
      `UPDATE subscription_entitlements SET entitlement_state = 'expired_readonly' WHERE tenant_id = ?`,
    )
      .bind(tenantId)
      .run();

    const blockedWrite = await api('POST', '/api/v1/purchases/bill-intelligence/record', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: {
        projectId,
        supplierId,
        recordingPathway: 'manual',
        purchaseDate: '2026-12-05',
        description: 'Blocked after expiry',
        isTotalOnlyBreakdown: true,
        totalAmountPaise: 100_000,
        confirmedByUser: true,
      },
    });
    expect(blockedWrite.status).toBe(403);

    const csvRes = await api('POST', '/api/v1/exports/generate', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: { category: 'saturday_accounts', format: 'csv', locale: 'kn' },
    });
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get('cache-control')).toBe('no-store, private');
    const csvText = await csvRes.text();
    expect(csvText).toContain("'=SUM(A1)"); // formula injection neutralized!

    const xlsxRes = await api('POST', '/api/v1/exports/generate', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: { category: 'saturday_accounts', format: 'xlsx', locale: 'en' },
    });
    expect(xlsxRes.status).toBe(200);
    const xlsxBytes = new Uint8Array(await xlsxRes.arrayBuffer());
    expect(xlsxBytes[0]).toBe(0x50); // PK ZIP header for genuine .xlsx
    expect(xlsxBytes[1]).toBe(0x4b);

    const zipRes = await api('POST', '/api/v1/exports/generate', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: { category: 'full_business_bundle', format: 'zip', locale: 'en' },
    });
    expect(zipRes.status).toBe(200);
    const zipBytes = new Uint8Array(await zipRes.arrayBuffer());
    expect(zipBytes[0]).toBe(0x50);
    expect(zipBytes[1]).toBe(0x4b);
  });
});
