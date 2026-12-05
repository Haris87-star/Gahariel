// @vitest-environment node
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPlatformProxy, unstable_splitSqlQuery, type PlatformProxy } from 'wrangler';
import { parseVoiceUtterance } from '@gahariel/domain';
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

describe('Phase 11 Construction Trade Catalogue, Custom Trades, Multi-Skill & Kannada VoiceOS — Real D1', () => {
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

  beforeAll(async () => {
    tempPersistDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gahariel-trades-'));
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
    const rOpt = await (
      await api('POST', '/api/v1/auth/register/options', {
        body: {
          email: 'trades-contractor@gahariel.test',
          displayName: 'Trades Contractor',
          businessName: 'Trades Builders',
          businessCity: 'Bengaluru',
        },
      })
    ).json<{ data: { challengeId: string; options: { challenge: string } } }>();
    const rVer = await api('POST', '/api/v1/auth/register/verify', {
      body: {
        challengeId: rOpt.data.challengeId,
        credential: cPass.createAttestation(rOpt.data.options.challenge, origin),
        businessName: 'Trades Builders',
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
      body: { confirmedByUser: true, clientMutationId: `trd_tr_${crypto.randomUUID()}` },
    });
    expect(trialRes.status).toBe(201);
  }, 30_000);

  afterAll(async () => {
    await platform?.dispose();
    if (tempPersistDir && fs.existsSync(tempPersistDir)) {
      fs.rmSync(tempPersistDir, { recursive: true, force: true });
    }
  });

  it('1. Supports expanded construction trades, preserves steel_fixer, custom trades & multi-skills', async () => {
    const tradesToTest = [
      'steel_fixer',
      'maistri',
      'shuttering_carpenter',
      'scaffolder',
      'concrete_worker',
      'waterproofing_specialist',
      'granite_flooring_worker',
      'pop_gypsum_worker',
      'fabricator',
      'excavation_jcb_operator',
      'hvac_technician',
      'aluminium_glass_installer',
      'demolition_worker',
      'borewell_worker',
      'equipment_operator',
      'site_security_guard',
    ] as const;

    for (const tr of tradesToTest) {
      const res = await api('POST', '/api/v1/workers', {
        cookie: contractor.cookie,
        csrf: contractor.csrf,
        body: {
          displayName: `Worker ${tr}`,
          tradeType: tr,
          secondaryTrades: tr === 'maistri' ? ['mason', 'concrete_worker'] : [],
          dailyRatePaise: 90_000,
        },
      });
      expect(res.status).toBe(201);
      const json = await res.json<{
        data: { worker: { tradeType: string; secondaryTrades: string[] } };
      }>();
      expect(json.data.worker.tradeType).toBe(tr);
      if (tr === 'maistri') {
        expect(json.data.worker.secondaryTrades).toEqual(['mason', 'concrete_worker']);
      }
    }

    // Custom contractor-defined trade
    const customRes = await api('POST', '/api/v1/workers', {
      cookie: contractor.cookie,
      csrf: contractor.csrf,
      body: {
        displayName: 'Raju Stone Specialist',
        tradeType: 'custom',
        customTradeLabel: 'Stone Cladding Specialist',
        customTradeLabelKn: 'ಕಲ್ಲು ಜೋಡಣೆ ತಜ್ಞ',
        secondaryTrades: ['granite_flooring_worker'],
        dailyRatePaise: 120_000,
      },
    });
    expect(customRes.status).toBe(201);

    const listRes = await api('GET', '/api/v1/workers', { cookie: contractor.cookie });
    expect(listRes.status).toBe(200);
    const listJson = await listRes.json<{
      data: {
        workers: Array<{
          displayName: string;
          tradeType: string;
          customTradeLabel: string | null;
          customTradeLabelKn: string | null;
          secondaryTrades: string[];
        }>;
      };
    }>();
    const customWorker = listJson.data.workers.find(
      (w) => w.displayName === 'Raju Stone Specialist',
    );
    expect(customWorker?.tradeType).toBe('custom');
    expect(customWorker?.customTradeLabel).toBe('Stone Cladding Specialist');
    expect(customWorker?.customTradeLabelKn).toBe('ಕಲ್ಲು ಜೋಡಣೆ ತಜ್ಞ');
    expect(customWorker?.secondaryTrades).toEqual(['granite_flooring_worker']);
  });

  it('2. Parses Kannada VoiceOS lifecycle, warranty & expanded trade vocabulary', () => {
    const lc = parseVoiceUtterance({
      transcriptText: 'ಕಾಮಗಾರಿ ಸ್ಥಿತಿ ಮತ್ತು ಬಾಕಿ ಹಣ ಎಷ್ಟು',
      locale: 'kn-IN',
      referenceDate: '2026-12-05',
    });
    expect(lc.parsedIntent.intentType).toBe('query_project_lifecycle');

    const wdf = parseVoiceUtterance({
      transcriptText: 'ವಾರಂಟಿ ದೋಷ ಸರಿಪಡಿಸಿ 2500 ರೂಪಾಯಿ',
      locale: 'kn-IN',
      referenceDate: '2026-12-05',
    });
    expect(wdf.parsedIntent.intentType).toBe('record_warranty_defect');
    expect(wdf.parsedIntent.amountPaise).toBe(250_000);

    const hire = parseVoiceUtterance({
      transcriptText: 'ನಾಳೆಗೆ ಬಾರ್ ಬೆಂಡರ್ ಬೇಕು',
      locale: 'kn-IN',
      referenceDate: '2026-12-05',
    });
    expect(hire.parsedIntent.intentType).toBe('request_urgent_worker_hire');
  });
});
