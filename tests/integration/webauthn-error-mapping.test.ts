// @vitest-environment node
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPlatformProxy, unstable_splitSqlQuery, type PlatformProxy } from 'wrangler';
import { createApp } from '../../apps/api/src/app.js';
import type { ApiBindings } from '../../apps/api/src/types.js';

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

function buildMinimalAttestation(rpId: string): { credId: string; attestationObject: string } {
  const { publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = publicKey.export({ format: 'jwk' });
  if (typeof jwk.x !== 'string' || typeof jwk.y !== 'string') {
    throw new Error('Failed to generate P-256 JWK');
  }
  const credIdBytes = crypto.getRandomValues(new Uint8Array(32));
  const coseKey = concatBytes([
    new Uint8Array([0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20]),
    fromBase64Url(jwk.x),
    new Uint8Array([0x22, 0x58, 0x20]),
    fromBase64Url(jwk.y),
  ]);
  const rpHash = new Uint8Array(crypto.createHash('sha256').update(rpId).digest());
  const idLen = new Uint8Array([0, credIdBytes.length]);
  const authData = concatBytes([
    rpHash,
    new Uint8Array([0x45]),
    uint32BE(0),
    new Uint8Array(16),
    idLen,
    credIdBytes,
    coseKey,
  ]);
  const enc = new TextEncoder();
  const header = concatBytes([
    new Uint8Array([0xa3, 0x63]),
    enc.encode('fmt'),
    new Uint8Array([0x64]),
    enc.encode('none'),
    new Uint8Array([0x67]),
    enc.encode('attStmt'),
    new Uint8Array([0xa0, 0x68]),
    enc.encode('authData'),
  ]);
  const bytesHdr =
    authData.length < 256
      ? new Uint8Array([0x58, authData.length])
      : new Uint8Array([0x59, (authData.length >> 8) & 0xff, authData.length & 0xff]);
  return {
    credId: toBase64Url(credIdBytes),
    attestationObject: toBase64Url(concatBytes([header, bytesHdr, authData])),
  };
}

function extractCookie(res: Response): string {
  const getSetCookie = res.headers.getSetCookie?.bind(res.headers);
  const cookies = getSetCookie ? getSetCookie() : [];
  for (const sc of cookies) {
    const first = sc.split(';')[0] ?? '';
    if (first.startsWith('nn_session=') || first.startsWith('__Host-nn_session=')) {
      return first;
    }
  }
  return '';
}

describe('WebAuthn error mapping & CSRF origin security regression', () => {
  let proxy: PlatformProxy<{ DB: D1Database }>;
  let persistPath: string;
  let env: ApiBindings;
  let testerCode: string;

  beforeAll(async () => {
    testerCode = crypto.randomBytes(16).toString('hex');
    const testerHash = crypto.createHash('sha256').update(testerCode).digest('hex');
    persistPath = fs.mkdtempSync(path.join(os.tmpdir(), 'gahariel-webauthn-401-'));
    proxy = await getPlatformProxy<{ DB: D1Database }>({
      configPath: path.resolve('apps/api/wrangler.toml'),
      persist: { path: persistPath },
    });
    const migDir = path.resolve('db/migrations');
    const files = fs
      .readdirSync(migDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    for (const file of files) {
      const raw = fs.readFileSync(path.join(migDir, file), 'utf8');
      for (const stmt of unstable_splitSqlQuery(raw)) {
        const trimmed = stmt.trim();
        if (!trimmed || trimmed.toUpperCase().startsWith('PRAGMA')) continue;
        await proxy.env.DB.prepare(trimmed).run();
      }
    }
    env = {
      DB: proxy.env.DB,
      APP_ENV: 'development',
      APP_VERSION: '0.11.0-phase11',
      STORAGE_MODE: 'deferred',
      PUBLIC_PROFILES_ENABLED: 'true',
      ALLOWED_ORIGIN: 'http://localhost:5173',
      RP_ID: 'localhost',
      RP_NAME: 'Gahariel',
      EXPECTED_ORIGIN: 'http://localhost:5173',
      REGISTRATION_MODE: 'restricted',
      TESTER_ACCESS_CODE_SHA256: testerHash,
    };
  }, 30_000);

  afterAll(async () => {
    await proxy?.dispose();
    if (persistPath && fs.existsSync(persistPath)) {
      fs.rmSync(persistPath, { recursive: true, force: true });
    }
  });

  it('returns HTTP 401 (never 500) on tampered registration challenge verification', async () => {
    const app = createApp();
    const optRes = await app.request(
      'http://localhost:5173/api/v1/auth/register/options',
      {
        method: 'POST',
        headers: {
          Origin: 'http://localhost:5173',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: `tamper.${Date.now()}@gahariel.invalid`,
          displayName: 'Tamper Test',
          businessName: 'Tamper Builders',
          businessCity: 'Bengaluru',
          preferredLocale: 'en',
          testerAccessCode: testerCode,
        }),
      },
      env,
    );
    expect(optRes.status).toBe(200);
    const optJson: { data: { challengeId: string } } = await optRes.json();

    const credId = toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
    const clientDataJSON = toBase64Url(
      new TextEncoder().encode(
        JSON.stringify({
          type: 'webauthn.create',
          challenge: 'TAMPERED_WRONG_CHALLENGE',
          origin: 'http://localhost:5173',
        }),
      ),
    );
    const verRes = await app.request(
      'http://localhost:5173/api/v1/auth/register/verify',
      {
        method: 'POST',
        headers: {
          Origin: 'http://localhost:5173',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          challengeId: optJson.data.challengeId,
          credential: {
            id: credId,
            rawId: credId,
            type: 'public-key',
            response: {
              clientDataJSON,
              attestationObject: toBase64Url(new Uint8Array([0xa0])),
              transports: ['internal'],
            },
            clientExtensionResults: {},
            authenticatorAttachment: 'platform',
          },
          businessName: 'Tamper Builders',
          businessCity: 'Bengaluru',
        }),
      },
      env,
    );

    expect(verRes.status).toBe(401);
    const errJson: { ok: boolean; error: { code: string; details?: { reason?: string } } } =
      await verRes.json();
    expect(errJson.ok).toBe(false);
    expect(errJson.error.code).toBe('WEBAUTHN_VERIFICATION_FAILED');
    expect(errJson.error.details?.reason).toBe('challenge_mismatch');
  });

  it('returns HTTP 401 with origin_mismatch reason on mismatched WebAuthn origin', async () => {
    const app = createApp();
    const optRes = await app.request(
      'http://localhost:5173/api/v1/auth/register/options',
      {
        method: 'POST',
        headers: { Origin: 'http://localhost:5173', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: `origin.${Date.now()}@gahariel.invalid`,
          displayName: 'Origin Test',
          businessName: 'Origin Builders',
          businessCity: 'Bengaluru',
          preferredLocale: 'en',
          testerAccessCode: testerCode,
        }),
      },
      env,
    );
    const optJson: { data: { challengeId: string; options: { challenge: string } } } =
      await optRes.json();
    const { credId, attestationObject } = buildMinimalAttestation('localhost');
    const verRes = await app.request(
      'http://localhost:5173/api/v1/auth/register/verify',
      {
        method: 'POST',
        headers: { Origin: 'http://localhost:5173', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeId: optJson.data.challengeId,
          credential: {
            id: credId,
            rawId: credId,
            type: 'public-key',
            response: {
              clientDataJSON: toBase64Url(
                new TextEncoder().encode(
                  JSON.stringify({
                    type: 'webauthn.create',
                    challenge: optJson.data.options.challenge,
                    origin: 'https://unauthorized.invalid',
                  }),
                ),
              ),
              attestationObject,
              transports: ['hybrid'],
            },
            clientExtensionResults: {},
          },
          businessName: 'Origin Builders',
          businessCity: 'Bengaluru',
        }),
      },
      env,
    );
    expect(verRes.status).toBe(401);
    const errJson: { ok: boolean; error: { code: string; details?: { reason?: string } } } =
      await verRes.json();
    expect(errJson.error.code).toBe('WEBAUTHN_VERIFICATION_FAILED');
    expect(errJson.error.details?.reason).toBe('origin_mismatch');
  });

  it('allows private LAN same-origin in dev (still requiring CSRF token) and rejects arbitrary or hosted LAN origins', async () => {
    const app = createApp();
    const optRes = await app.request(
      'http://localhost:5173/api/v1/auth/register/options',
      {
        method: 'POST',
        headers: { Origin: 'http://localhost:5173', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: `csrf.${Date.now()}@gahariel.invalid`,
          displayName: 'CSRF Test',
          businessName: 'CSRF Builders',
          businessCity: 'Bengaluru',
          preferredLocale: 'en',
          testerAccessCode: testerCode,
        }),
      },
      env,
    );
    const optJson: { data: { challengeId: string; options: { challenge: string } } } =
      await optRes.json();
    const { credId, attestationObject } = buildMinimalAttestation('localhost');
    const regRes = await app.request(
      'http://localhost:5173/api/v1/auth/register/verify',
      {
        method: 'POST',
        headers: { Origin: 'http://localhost:5173', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeId: optJson.data.challengeId,
          credential: {
            id: credId,
            rawId: credId,
            type: 'public-key',
            response: {
              clientDataJSON: toBase64Url(
                new TextEncoder().encode(
                  JSON.stringify({
                    type: 'webauthn.create',
                    challenge: optJson.data.options.challenge,
                    origin: 'http://localhost:5173',
                  }),
                ),
              ),
              attestationObject,
              transports: ['internal'],
            },
            clientExtensionResults: {},
          },
          businessName: 'CSRF Builders',
          businessCity: 'Bengaluru',
        }),
      },
      env,
    );
    expect(regRes.status).toBe(201);
    const cookie = extractCookie(regRes);
    expect(cookie.length).toBeGreaterThan(0);

    // 1. Private LAN same-origin in development passes Origin check, still fails CSRF_TOKEN_MISSING without token.
    const lanNoToken = await app.request(
      'http://10.237.133.225:8787/api/v1/voice/interpret',
      {
        method: 'POST',
        headers: {
          Origin: 'http://10.237.133.225:8787',
          Cookie: cookie,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ transcriptText: 'cement 5000', locale: 'en-IN' }),
      },
      env,
    );
    expect(lanNoToken.status).toBe(403);
    const lanNoTokenBody: { error: { code: string } } = await lanNoToken.json();
    expect(lanNoTokenBody.error.code).toBe('CSRF_TOKEN_MISSING');

    // 2. Arbitrary cross-origin stays rejected with CSRF_ORIGIN_MISMATCH even in development.
    const evilOrigin = await app.request(
      'http://10.237.133.225:8787/api/v1/voice/interpret',
      {
        method: 'POST',
        headers: {
          Origin: 'https://evil.invalid',
          Cookie: cookie,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ transcriptText: 'cement 5000', locale: 'en-IN' }),
      },
      env,
    );
    expect(evilOrigin.status).toBe(403);
    const evilBody: { error: { code: string } } = await evilOrigin.json();
    expect(evilBody.error.code).toBe('CSRF_ORIGIN_MISMATCH');

    // 3. Hosted staging/production rejects LAN same-origin with CSRF_ORIGIN_MISMATCH.
    const stagingEnv: ApiBindings = {
      ...env,
      APP_ENV: 'staging',
      EXPECTED_ORIGIN: 'https://gahariel.gahariel-api.workers.dev',
      ALLOWED_ORIGIN: 'https://gahariel.gahariel-api.workers.dev',
    };
    const stagingCookie = cookie.replace(/^nn_session=/, '__Host-nn_session=');
    const hostedLan = await app.request(
      'http://10.237.133.225:8787/api/v1/voice/interpret',
      {
        method: 'POST',
        headers: {
          Origin: 'http://10.237.133.225:8787',
          Cookie: stagingCookie,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ transcriptText: 'cement 5000', locale: 'en-IN' }),
      },
      stagingEnv,
    );
    expect(hostedLan.status).toBe(403);
    const hostedLanBody: { error: { code: string } } = await hostedLan.json();
    expect(hostedLanBody.error.code).toBe('CSRF_ORIGIN_MISMATCH');
  });
});
