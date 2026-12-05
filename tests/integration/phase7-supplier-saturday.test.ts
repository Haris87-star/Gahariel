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

describe('Phase 7 Addendum: Supplier Credit Ledger, Saturday Accounts & Role Misuse Prevention — Real D1', () => {
  let tmpDir: string;
  let proxy: PlatformProxy<{ DB: D1Database }>;
  const app = createApp();
  const origin = 'http://localhost:8787';
  const bootstrapSecret = 'p7-sup-bootstrap-secret-123456';

  let contractorCookie = '';
  let contractorCsrf = '';
  let workerCookie = '';
  let workerCsrf = '';
  let projectId = '';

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
    let cookie = extractSessionCookie(verRes);
    let me = await (
      await api('GET', '/api/v1/auth/me', { cookie })
    ).json<{ data: { csrfToken: string } }>();
    if (opts.inviteToken) {
      const acc = await api('POST', `/api/v1/invitations/${opts.inviteToken}/accept`, {
        cookie,
        csrf: me.data.csrfToken,
        body: {},
      });
      cookie = extractSessionCookie(acc);
      me = await (
        await api('GET', '/api/v1/auth/me', { cookie })
      ).json<{ data: { csrfToken: string } }>();
    } else {
      await api('POST', '/api/v1/billing/trial/activate', {
        cookie,
        csrf: me.data.csrfToken,
        body: { confirmedByUser: true },
      });
    }
    return { cookie, csrf: me.data.csrfToken };
  }

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nirmaan-p7-sup-d1-'));
    proxy = await getPlatformProxy<{ DB: D1Database }>({
      configPath: path.resolve('apps/api/wrangler.toml'),
      persist: { path: tmpDir },
    });
    const migrationsDir = path.resolve('db/migrations');
    for (const file of fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort()) {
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

    const cont = await registerUser({
      email: 'cont-s@nirmaan.local',
      displayName: 'Contractor S',
      businessName: 'Cauvery Builders',
    });
    contractorCookie = cont.cookie;
    contractorCsrf = cont.csrf;

    const pRes = await api('POST', '/api/v1/projects', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: { code: 'SUP-1', name: 'Hebbal Site', siteAddress: 'Hebbal', city: 'Bengaluru' },
    });
    projectId = (await pRes.json<{ data: { id: string } }>()).data.id;

    const wInv = await api('POST', '/api/v1/tenants/invitations', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: { email: 'wrk@nirmaan.local', roleCode: 'worker_subcontractor' },
    });
    const wToken = (await wInv.json<{ data: { inviteToken: string } }>()).data.inviteToken;
    const wrk = await registerUser({
      email: 'wrk@nirmaan.local',
      displayName: 'Worker User',
      inviteToken: wToken,
    });
    workerCookie = wrk.cookie;
    workerCsrf = wrk.csrf;
  });

  afterAll(async () => {
    await proxy.dispose();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('executes Supplier Credit Examples 1 & 3, concurrent allocation lock, Saturday review, and RBAC misuse prevention', async () => {
    // Role misuse prevention: worker cannot create project, create supplier, or use VoiceOS bypass
    expect(
      (
        await api('POST', '/api/v1/projects', {
          cookie: workerCookie,
          csrf: workerCsrf,
          body: { code: 'ILLEGAL', name: 'Blocked', siteAddress: 'X', city: 'Bengaluru' },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await api('POST', '/api/v1/suppliers', {
          cookie: workerCookie,
          csrf: workerCsrf,
          body: { displayName: 'Blocked Supplier' },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await api('POST', '/api/v1/voice/interpret', {
          cookie: workerCookie,
          csrf: workerCsrf,
          body: {
            locale: 'en-IN',
            inputMode: 'manual_text',
            transcriptText: 'Spent 500 on cement',
          },
        })
      ).status,
    ).toBe(403);

    // Create Supplier A & Supplier B
    const sARes = await api('POST', '/api/v1/suppliers', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: { displayName: 'Nandi Cement Agency' },
    });
    expect(sARes.status).toBe(201);
    const supAId = (await sARes.json<{ data: { supplier: { id: string } } }>()).data.supplier.id;

    const sBRes = await api('POST', '/api/v1/suppliers', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: { displayName: 'Bharath Steel Traders' },
    });
    const supBId = (await sBRes.json<{ data: { supplier: { id: string } } }>()).data.supplier.id;

    // Example 1: Purchase ₹35,000, Initial ₹15,000 -> Payable ₹20,000
    const pur1Res = await api('POST', '/api/v1/suppliers/purchases', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: {
        projectId,
        supplierId: supAId,
        purchaseDate: '2026-12-01',
        totalAmountPaise: 3_500_000,
        paidAtPurchasePaise: 1_500_000,
        description: '70 bags cement',
        clientMutationId: `pur1_${crypto.randomUUID()}`,
      },
    });
    expect(pur1Res.status).toBe(201);
    const pur1Id = (await pur1Res.json<{ data: { purchase: { id: string } } }>()).data.purchase.id;

    // Cross-supplier allocation block: cannot pay Supplier B referencing Supplier A's purchase
    const crossPay = await api('POST', '/api/v1/suppliers/payments', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: {
        supplierId: supBId,
        paymentDate: '2026-12-02',
        paymentMethod: 'upi',
        amountPaise: 500_000,
        paymentKind: 'purchase_settlement',
        allocationMode: 'specific',
        allocations: [{ purchaseId: pur1Id, allocatedPaise: 500_000 }],
        expectedSupplierVersion: 1,
        clientMutationId: `xpay_${crypto.randomUUID()}`,
      },
    });
    expect(crossPay.status).toBe(422);

    // Concurrent subsequent payments on Supplier A (version 2 after purchase): 1 wins (201), 1 conflicts (409)
    const [pA1, pA2] = await Promise.all([
      api('POST', '/api/v1/suppliers/payments', {
        cookie: contractorCookie,
        csrf: contractorCsrf,
        body: {
          supplierId: supAId,
          projectId,
          paymentDate: '2026-12-03',
          paymentMethod: 'cash',
          amountPaise: 1_000_000,
          paymentKind: 'purchase_settlement',
          allocationMode: 'specific',
          allocations: [{ purchaseId: pur1Id, allocatedPaise: 1_000_000 }],
          expectedSupplierVersion: 2,
          clientMutationId: `pay1_${crypto.randomUUID()}`,
        },
      }),
      api('POST', '/api/v1/suppliers/payments', {
        cookie: contractorCookie,
        csrf: contractorCsrf,
        body: {
          supplierId: supAId,
          projectId,
          paymentDate: '2026-12-03',
          paymentMethod: 'cash',
          amountPaise: 1_000_000,
          paymentKind: 'purchase_settlement',
          allocationMode: 'specific',
          allocations: [{ purchaseId: pur1Id, allocatedPaise: 1_000_000 }],
          expectedSupplierVersion: 2,
          clientMutationId: `pay2_${crypto.randomUUID()}`,
        },
      }),
    ]);
    expect([pA1.status, pA2.status].sort((a, b) => a - b)).toEqual([201, 409]);

    // Verify Supplier A statement: ₹35,000 incurred, ₹25,000 cash paid, ₹10,000 remaining
    const stmtA = await (
      await api('GET', `/api/v1/suppliers/${supAId}/statement`, { cookie: contractorCookie })
    ).json<{
      data: {
        summary: {
          incurredMaterialCostPaise: number;
          totalCashPaidPaise: number;
          outstandingPayablePaise: number;
        };
      };
    }>();
    expect(stmtA.data.summary.incurredMaterialCostPaise).toBe(3_500_000);
    expect(stmtA.data.summary.totalCashPaidPaise).toBe(2_500_000);
    expect(stmtA.data.summary.outstandingPayablePaise).toBe(1_000_000);

    // Saturday Business Accounts summary + owner capital entry
    const capRes = await api('POST', '/api/v1/accounts/owner-capital', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: {
        entryType: 'owner_contribution',
        amountPaise: 500_000,
        entryDate: '2026-12-05',
        notes: 'Owner weekly float',
        clientMutationId: `cap_${crypto.randomUUID()}`,
      },
    });
    expect(capRes.status).toBe(201);

    const satRes = await api(
      'GET',
      '/api/v1/accounts/saturday-summary?startDate=2026-11-29&endDate=2026-12-05',
      { cookie: contractorCookie },
    );
    expect(satRes.status).toBe(200);
    const satJson = await satRes.json<{
      data: {
        statement: {
          totalIncurredConstructionCostPaise: number;
          totalConstructionCashOutflowPaise: number;
          totalPayablesPaise: number;
          ownerCapitalAndLoans: { ownerContributionsPaise: number };
        };
      };
    }>();
    expect(satJson.data.statement.totalIncurredConstructionCostPaise).toBe(3_500_000);
    expect(satJson.data.statement.totalConstructionCashOutflowPaise).toBe(2_500_000);
    expect(satJson.data.statement.totalPayablesPaise).toBe(1_000_000);
    expect(satJson.data.statement.ownerCapitalAndLoans.ownerContributionsPaise).toBe(500_000);

    // 2. ProfitGuard Reconciliation for projectId: ₹35k incurred, ₹25k cash paid, ₹10k supplier payable
    const pgRes = await api('GET', `/api/v1/projects/${projectId}/profitguard`, {
      cookie: contractorCookie,
    });
    expect(pgRes.status).toBe(200);
    const pgJson = await pgRes.json<{
      data: {
        supplierLedgerReconciliation: {
          incurredMaterialCostPaise: number;
          cashPaidPaise: number;
          outstandingPayablePaise: number;
        };
      };
    }>();
    expect(pgJson.data.supplierLedgerReconciliation.incurredMaterialCostPaise).toBe(3_500_000);
    expect(pgJson.data.supplierLedgerReconciliation.cashPaidPaise).toBe(2_500_000);
    expect(pgJson.data.supplierLedgerReconciliation.outstandingPayablePaise).toBe(1_000_000);

    // 3. Repeated purchaseId allocation attack (₹8k + ₹8k = ₹16k > ₹10k remaining) -> 422
    const dupAllocAttack = await api('POST', '/api/v1/suppliers/payments', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: {
        supplierId: supAId,
        paymentDate: '2026-12-04',
        paymentMethod: 'cash',
        amountPaise: 1_600_000,
        paymentKind: 'purchase_settlement',
        allocationMode: 'specific',
        allocations: [
          { purchaseId: pur1Id, allocatedPaise: 800_000 },
          { purchaseId: pur1Id, allocatedPaise: 800_000 },
        ],
        expectedSupplierVersion: 3,
        clientMutationId: `dup_alloc_${crypto.randomUUID()}`,
      },
    });
    expect(dupAllocAttack.status).toBe(422);

    // 4. Immutable Credit Note on pur1 (remaining ₹10k -> credit note ₹12k -> ₹10k liability reduction, ₹2k supplier credit, ₹0 cash refund)
    const cnRes = await api('POST', `/api/v1/suppliers/purchases/${pur1Id}/credit-note`, {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: {
        creditNotePaise: 1_200_000,
        reason: 'Damaged cement bags returned',
        noteDate: '2026-12-04',
        expectedVersion: 1,
        clientMutationId: `cn_${crypto.randomUUID()}`,
      },
    });
    expect(cnRes.status).toBe(200);
    const cnJson = await cnRes.json<{
      data: {
        liabilityReductionPaise: number;
        supplierCreditAvailablePaise: number;
        refundCashPaise: number;
      };
    }>();
    expect(cnJson.data.liabilityReductionPaise).toBe(1_000_000);
    expect(cnJson.data.supplierCreditAvailablePaise).toBe(200_000);
    expect(cnJson.data.refundCashPaise).toBe(0);

    // 5. Saturday Carry-Forward Balances: Previous week unpaid ₹20k (supB), current week ₹5k payment -> opening ₹20k, closing ₹15k
    const purBRes = await api('POST', '/api/v1/suppliers/purchases', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: {
        projectId,
        supplierId: supBId,
        purchaseDate: '2026-11-26',
        totalAmountPaise: 2_000_000,
        paidAtPurchasePaise: 0,
        description: 'Previous week steel',
        clientMutationId: `purB_${crypto.randomUUID()}`,
      },
    });
    expect(purBRes.status).toBe(201);

    const payBRes = await api('POST', '/api/v1/suppliers/payments', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: {
        supplierId: supBId,
        projectId,
        paymentDate: '2026-12-02',
        paymentMethod: 'upi',
        amountPaise: 500_000,
        paymentKind: 'purchase_settlement',
        allocationMode: 'oldest_first',
        expectedSupplierVersion: 2,
        clientMutationId: `payB_${crypto.randomUUID()}`,
      },
    });
    expect(payBRes.status).toBe(201);

    const carryRes = await api(
      'GET',
      '/api/v1/accounts/saturday-summary?startDate=2026-11-29&endDate=2026-12-05',
      { cookie: contractorCookie },
    );
    expect(carryRes.status).toBe(200);
    const carryJson = await carryRes.json<{
      data: {
        statement: {
          openingBalances: { supplierPayablePaise: number };
          closingBalances: { supplierPayablePaise: number };
        };
      };
    }>();
    expect(carryJson.data.statement.openingBalances.supplierPayablePaise).toBe(2_000_000);
    expect(carryJson.data.statement.closingBalances.supplierPayablePaise).toBe(1_500_000);

    // 6. Actual Weekly Review Snapshot + Duplicate Prevention (409) + Retrieval
    const rev1 = await api('POST', '/api/v1/accounts/saturday-reviews', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: {
        periodStartDate: '2026-11-29',
        periodEndDate: '2026-12-05',
        reviewDay: 'saturday',
        clientMutationId: `rev1_${crypto.randomUUID()}`,
      },
    });
    expect(rev1.status).toBe(201);

    const revDup = await api('POST', '/api/v1/accounts/saturday-reviews', {
      cookie: contractorCookie,
      csrf: contractorCsrf,
      body: {
        periodStartDate: '2026-11-29',
        periodEndDate: '2026-12-05',
        reviewDay: 'saturday',
        clientMutationId: `revdup_${crypto.randomUUID()}`,
      },
    });
    expect(revDup.status).toBe(409);

    const revList = await api('GET', '/api/v1/accounts/saturday-reviews', {
      cookie: contractorCookie,
    });
    expect(revList.status).toBe(200);
    const revListJson = await revList.json<{
      data: {
        reviews: Array<{
          snapshot: { statement: { closingBalances: { supplierPayablePaise: number } } };
        }>;
      };
    }>();
    expect(
      revListJson.data.reviews[0]?.snapshot.statement.closingBalances.supplierPayablePaise,
    ).toBe(1_500_000);
  });
});
