// @vitest-environment node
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

function encodeBytesBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64');
}

describe('Dedicated MEDIA_DB Binary BLOB & Full HD Site Media (0024 + media-0001)', () => {
  let proxy: PlatformProxy<{ DB: D1Database; MEDIA_DB: D1Database }>;
  let persistDir: string;
  const app = createApp();
  const origin = 'https://media.gahariel.local';

  let tenantACookie = '';
  let tenantACsrf = '';
  let tenantAProjectId = '';

  let tenantBCookie = '';
  let tenantBCsrf = '';

  let customerCookie = '';

  async function api(
    method: string,
    pathUrl: string,
    opts?: {
      cookie?: string;
      csrf?: string;
      body?: unknown;
      ip?: string;
    },
  ) {
    const headers: Record<string, string> = {
      Origin: origin,
      'CF-Connecting-IP': opts?.ip ?? '198.51.100.88',
    };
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
        MEDIA_DB: proxy.env.MEDIA_DB,
        APP_ENV: 'test',
        APP_VERSION: '0.11.0-media',
        STORAGE_MODE: 'deferred',
        RP_ID: 'media.gahariel.local',
        RP_NAME: 'Gahariel',
        ALLOWED_ORIGIN: origin,
        EXPECTED_ORIGIN: origin,
        REGISTRATION_MODE: 'open',
        OTP_CHANNEL_MODE: 'disabled',
        OTP_PEPPER_SECRET: 'test-pepper-secret-for-site-media-checks',
      },
    );
  }

  beforeAll(async () => {
    persistDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nn-media-d1-'));
    proxy = await getPlatformProxy<{ DB: D1Database; MEDIA_DB: D1Database }>({
      configPath: path.resolve('apps/api/wrangler.toml'),
      persist: { path: persistDir },
    });

    const mainMigrationsDir = path.resolve('db/migrations');
    for (const file of fs.readdirSync(mainMigrationsDir).filter((f) => f.endsWith('.sql')).sort()) {
      await applySqlFile(proxy.env.DB, path.join(mainMigrationsDir, file));
    }

    const mediaMigrationsDir = path.resolve('db/media-migrations');
    for (const file of fs.readdirSync(mediaMigrationsDir).filter((f) => f.endsWith('.sql')).sort()) {
      await applySqlFile(proxy.env.MEDIA_DB, path.join(mediaMigrationsDir, file));
    }

    // Tenant A Contractor + Project
    const regA = await api('POST', '/api/v1/auth/password/register', {
      ip: '198.51.100.81',
      body: {
        email: 'media-owner-a@example.com',
        password: 'MediaPassword!2026',
        displayName: 'Tenant A Builder',
        businessName: 'Nandi Media Builders',
        businessCity: 'Bengaluru',
        preferredLocale: 'en',
      },
    });
    expect(regA.status).toBe(201);
    tenantACookie = (regA.headers.get('set-cookie') ?? '').split(';')[0]!;
    const regAJson = await regA.json<{ data: { csrfToken: string } }>();
    tenantACsrf = regAJson.data.csrfToken;

    const projARes = await api('POST', '/api/v1/projects', {
      cookie: tenantACookie,
      csrf: tenantACsrf,
      body: { name: 'Indiranagar Villa', constructionCategory: 'residential_new' },
    });
    expect(projARes.status).toBe(201);
    tenantAProjectId = (await projARes.json<{ data: { id: string } }>()).data.id;

    // Invite Customer on Tenant A Project
    const custInv = await api('POST', '/api/v1/tenants/invitations', {
      cookie: tenantACookie,
      csrf: tenantACsrf,
      body: {
        roleCode: 'customer',
        projectId: tenantAProjectId,
        targetEmail: 'media-customer@example.com',
        recipientName: 'Site Homeowner',
      },
    });
    expect(custInv.status).toBe(201);
    const invToken = (await custInv.json<{ data: { inviteToken: string } }>()).data.inviteToken;

    const custReg = await api('POST', '/api/v1/auth/password/register', {
      ip: '198.51.100.82',
      body: {
        email: 'media-customer@example.com',
        password: 'MediaPassword!2026',
        displayName: 'Site Homeowner',
        inviteToken: invToken,
      },
    });
    expect(custReg.status).toBe(201);
    customerCookie = (custReg.headers.get('set-cookie') ?? '').split(';')[0]!;

    // Tenant B Contractor (for cross-tenant isolation tests)
    const regB = await api('POST', '/api/v1/auth/password/register', {
      ip: '198.51.100.83',
      body: {
        email: 'media-owner-b@example.com',
        password: 'MediaPassword!2026',
        displayName: 'Tenant B Builder',
        businessName: 'Other Builders',
        businessCity: 'Mysuru',
      },
    });
    expect(regB.status).toBe(201);
    tenantBCookie = (regB.headers.get('set-cookie') ?? '').split(';')[0]!;
    tenantBCsrf = (await regB.json<{ data: { csrfToken: string } }>()).data.csrfToken;
  });

  afterAll(async () => {
    await proxy.dispose();
    fs.rmSync(persistDir, { recursive: true, force: true });
  });

  it('rejects >500 KB with 413, stores HD WebP BLOB in dedicated MEDIA_DB (not main DB), updates coverPhotoUrl, streams binary bytes, and isolates tenants & roles', async () => {
    // 0. Main financial DB must NOT have site_media table
    const mainDbMediaTable = await proxy.env.DB
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'site_media'`)
      .first<{ name: string }>();
    expect(mainDbMediaTable).toBeNull();

    // 1. Rejects out-of-range GPS lat/lng with 400
    const badGeoRes = await api('POST', `/api/v1/projects/${tenantAProjectId}/media`, {
      cookie: tenantACookie,
      csrf: tenantACsrf,
      body: {
        category: 'daily_progress',
        mimeType: 'image/webp',
        dataBase64: encodeBytesBase64(new Uint8Array([0x52, 0x49, 0x46, 0x46])),
        latitude: 95.1234,
        longitude: 185.5678,
      },
    });
    expect(badGeoRes.status).toBe(400);

    // 1b. Over-limit payload (> 500,000 bytes decoded) -> 413 MEDIA_TOO_LARGE
    const oversizedBytes = new Uint8Array(505_000).fill(0xab);
    const oversizedRes = await api('POST', `/api/v1/projects/${tenantAProjectId}/media`, {
      cookie: tenantACookie,
      csrf: tenantACsrf,
      body: {
        category: 'daily_progress',
        mimeType: 'image/webp',
        dataBase64: encodeBytesBase64(oversizedBytes),
        width: 1920,
        height: 1080,
      },
    });
    expect(oversizedRes.status).toBe(413);
    const oversizedJson = await oversizedRes.json<{ error: { code: string } }>();
    expect(oversizedJson.error.code).toBe('MEDIA_TOO_LARGE');

    // 2. Valid Full HD compressed WebP site_cover upload (> 95 KB, <= 500 KB) + GPS geo-tag + voice lang stored as BLOB in MEDIA_DB
    const coverBytes = new Uint8Array(120_000).fill(0x3a);
    coverBytes.set([0x52, 0x49, 0x46, 0x46, 0xd8, 0xd4, 0x01, 0x00, 0x57, 0x45, 0x42, 0x50], 0);
    const capturedAtIso = '2027-01-02T05:30:00.000Z';
    const coverRes = await api('POST', `/api/v1/projects/${tenantAProjectId}/media`, {
      cookie: tenantACookie,
      csrf: tenantACsrf,
      body: {
        category: 'site_cover',
        caption: 'Front elevation foundation',
        mimeType: 'image/webp',
        dataBase64: encodeBytesBase64(coverBytes),
        width: 1920,
        height: 1080,
        latitude: 12.9716,
        longitude: 77.5946,
        geoAccuracyM: 12.4,
        geoLabel: '12.9716° N, 77.5946° E',
        capturedAt: capturedAtIso,
        voiceTranscriptLang: 'kn-IN',
      },
    });
    expect(coverRes.status).toBe(201);
    const coverJson = await coverRes.json<{
      data: {
        id: string;
        url: string;
        category: string;
        caption: string | null;
        sizeBytes: number;
        uploadedByName: string | null;
        latitude: number | null;
        longitude: number | null;
        geoAccuracyM: number | null;
        geoLabel: string | null;
        capturedAt: string | null;
        voiceTranscriptLang: string | null;
      };
    }>();
    expect(coverJson.data.id).toMatch(/^med_/);
    expect(coverJson.data.url).toBe(`/api/v1/media/${coverJson.data.id}`);
    expect(coverJson.data.category).toBe('site_cover');
    expect(coverJson.data.sizeBytes).toBe(coverBytes.byteLength);
    expect(coverJson.data.uploadedByName).toBe('Tenant A Builder');
    expect(coverJson.data.latitude).toBeCloseTo(12.9716, 4);
    expect(coverJson.data.longitude).toBeCloseTo(77.5946, 4);
    expect(coverJson.data.geoAccuracyM).toBeCloseTo(12.4, 2);
    expect(coverJson.data.geoLabel).toBe('12.9716° N, 77.5946° E');
    expect(coverJson.data.capturedAt).toBe(capturedAtIso);
    expect(coverJson.data.voiceTranscriptLang).toBe('kn-IN');

    // Verify row + geo/voice metadata live in dedicated MEDIA_DB
    const mediaDbRow = await proxy.env.MEDIA_DB
      .prepare(
        `SELECT id, size_bytes, uploaded_by_name, latitude, longitude, geo_accuracy_m, captured_at, voice_transcript_lang
         FROM site_media WHERE id = ?1`,
      )
      .bind(coverJson.data.id)
      .first<{
        id: string;
        size_bytes: number;
        uploaded_by_name: string | null;
        latitude: number | null;
        longitude: number | null;
        geo_accuracy_m: number | null;
        captured_at: string | null;
        voice_transcript_lang: string | null;
      }>();
    expect(mediaDbRow?.id).toBe(coverJson.data.id);
    expect(mediaDbRow?.size_bytes).toBe(coverBytes.byteLength);
    expect(mediaDbRow?.uploaded_by_name).toBe('Tenant A Builder');
    expect(mediaDbRow?.latitude).toBeCloseTo(12.9716, 4);
    expect(mediaDbRow?.longitude).toBeCloseTo(77.5946, 4);
    expect(mediaDbRow?.geo_accuracy_m).toBeCloseTo(12.4, 2);
    expect(mediaDbRow?.captured_at).toBe(capturedAtIso);
    expect(mediaDbRow?.voice_transcript_lang).toBe('kn-IN');

    // 3. projects.cover_photo_url is populated across Contractor, Dashboard & Customer endpoints
    const projGet = await api('GET', `/api/v1/projects/${tenantAProjectId}`, {
      cookie: tenantACookie,
    });
    expect(projGet.status).toBe(200);
    const projGetJson = await projGet.json<{ data: { project: { coverPhotoUrl: string | null } } }>();
    expect(projGetJson.data.project.coverPhotoUrl).toBe(coverJson.data.url);

    const dashGet = await api('GET', '/api/v1/contractor/dashboard', { cookie: tenantACookie });
    expect(dashGet.status).toBe(200);
    const dashJson = await dashGet.json<{
      data: { sites: Array<{ id: string; coverPhotoUrl: string | null }> };
    }>();
    expect(dashJson.data.sites[0]?.coverPhotoUrl).toBe(coverJson.data.url);

    const custOvGet = await api('GET', '/api/v1/customer/overview', { cookie: customerCookie });
    expect(custOvGet.status).toBe(200);
    const custOvJson = await custOvGet.json<{
      data: { projects: Array<{ id: string; coverPhotoUrl: string | null }> };
    }>();
    expect(custOvJson.data.projects[0]?.coverPhotoUrl).toBe(coverJson.data.url);

    // 4. Internal expense_bill photo upload + metadata omission of data_blob + customer isolation
    const billRes = await api('POST', `/api/v1/projects/${tenantAProjectId}/media`, {
      cookie: tenantACookie,
      csrf: tenantACsrf,
      body: {
        category: 'expense_bill',
        caption: 'Internal steel supplier bill',
        mimeType: 'image/jpeg',
        dataBase64: encodeBytesBase64(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])),
      },
    });
    expect(billRes.status).toBe(201);
    const billId = (await billRes.json<{ data: { id: string } }>()).data.id;

    // Metadata list excludes data_blob / data_base64; customer sees ONLY site_cover/daily_progress
    const contractorListRes = await api('GET', `/api/v1/projects/${tenantAProjectId}/media`, {
      cookie: tenantACookie,
    });
    expect(contractorListRes.status).toBe(200);
    const contractorListText = await contractorListRes.text();
    expect(contractorListText).not.toContain('data_blob');
    expect(contractorListText).not.toContain('data_base64');
    const contractorList = JSON.parse(contractorListText) as {
      data: {
        media: Array<{
          id: string;
          category: string;
          uploadedByName: string | null;
          latitude: number | null;
          longitude: number | null;
          geoAccuracyM: number | null;
          capturedAt: string | null;
          voiceTranscriptLang: string | null;
        }>;
      };
    };
    expect(contractorList.data.media).toHaveLength(2);
    expect(contractorList.data.media[0]?.uploadedByName).toBe('Tenant A Builder');
    const coverFromList = contractorList.data.media.find((m) => m.id === coverJson.data.id);
    expect(coverFromList?.latitude).toBeCloseTo(12.9716, 4);
    expect(coverFromList?.longitude).toBeCloseTo(77.5946, 4);
    expect(coverFromList?.geoAccuracyM).toBeCloseTo(12.4, 2);
    expect(coverFromList?.capturedAt).toBe(capturedAtIso);
    expect(coverFromList?.voiceTranscriptLang).toBe('kn-IN');

    const customerListRes = await api('GET', `/api/v1/projects/${tenantAProjectId}/media`, {
      cookie: customerCookie,
    });
    expect(customerListRes.status).toBe(200);
    const customerList = await customerListRes.json<{
      data: {
        media: Array<{
          id: string;
          category: string;
          latitude: number | null;
          longitude: number | null;
          geoAccuracyM: number | null;
          capturedAt: string | null;
          voiceTranscriptLang: string | null;
        }>;
      };
    }>();
    expect(customerList.data.media.map((m) => m.category)).toEqual(['site_cover']);
    expect(customerList.data.media[0]?.latitude).toBeCloseTo(12.9716, 4);
    expect(customerList.data.media[0]?.longitude).toBeCloseTo(77.5946, 4);
    expect(customerList.data.media[0]?.capturedAt).toBe(capturedAtIso);
    expect(customerList.data.media[0]?.voiceTranscriptLang).toBe('kn-IN');

    const customerBlockedBillGet = await api('GET', `/api/v1/media/${billId}`, {
      cookie: customerCookie,
    });
    expect(customerBlockedBillGet.status).toBe(403);

    // 5. Authenticated binary stream returns exact Full HD image/webp BLOB bytes & Cache-Control
    const binRes = await api('GET', coverJson.data.url, { cookie: customerCookie });
    expect(binRes.status).toBe(200);
    expect(binRes.headers.get('content-type')).toBe('image/webp');
    expect(binRes.headers.get('cache-control')).toBe('private, max-age=86400');
    const fetchedBytes = new Uint8Array(await binRes.arrayBuffer());
    expect(fetchedBytes.byteLength).toBe(coverBytes.byteLength);
    expect(Buffer.from(fetchedBytes).equals(Buffer.from(coverBytes))).toBe(true);

    // 6. Cross-tenant isolation (Tenant B cannot read, list, upload, or delete Tenant A media)
    const crossList = await api('GET', `/api/v1/projects/${tenantAProjectId}/media`, {
      cookie: tenantBCookie,
    });
    expect([403, 404]).toContain(crossList.status);

    const crossBinary = await api('GET', coverJson.data.url, { cookie: tenantBCookie });
    expect([403, 404]).toContain(crossBinary.status);

    const crossUpload = await api('POST', `/api/v1/projects/${tenantAProjectId}/media`, {
      cookie: tenantBCookie,
      csrf: tenantBCsrf,
      body: {
        category: 'daily_progress',
        mimeType: 'image/webp',
        dataBase64: encodeBytesBase64(coverBytes),
      },
    });
    expect([403, 404]).toContain(crossUpload.status);

    const crossDelete = await api('DELETE', `/api/v1/media/${coverJson.data.id}`, {
      cookie: tenantBCookie,
      csrf: tenantBCsrf,
    });
    expect([403, 404]).toContain(crossDelete.status);

    // 7. Deleting active site_cover deletes from MEDIA_DB and clears projects.cover_photo_url in DB
    const delRes = await api('DELETE', `/api/v1/media/${coverJson.data.id}`, {
      cookie: tenantACookie,
      csrf: tenantACsrf,
    });
    expect(delRes.status).toBe(200);

    const mediaAfterDel = await proxy.env.MEDIA_DB
      .prepare(`SELECT id FROM site_media WHERE id = ?1`)
      .bind(coverJson.data.id)
      .first();
    expect(mediaAfterDel).toBeNull();

    const afterDelProj = await api('GET', `/api/v1/projects/${tenantAProjectId}`, {
      cookie: tenantACookie,
    });
    const afterDelJson = await afterDelProj.json<{
      data: { project: { coverPhotoUrl: string | null } };
    }>();
    expect(afterDelJson.data.project.coverPhotoUrl).toBeNull();
  });

  it('sets Permissions-Policy and proper Cache-Control headers on GET /, GET /assets/*.js, and stale chunk HTML fallbacks', async () => {
    const assetsStub = {
      fetch: async (req: Request) => {
        const url = new URL(req.url);
        if (url.pathname === '/assets/app-valid.js') {
          return new Response('console.log("ok");', {
            status: 200,
            headers: { 'Content-Type': 'application/javascript; charset=utf-8' },
          });
        }
        return new Response('<!doctype html><html><body>Gahariel</body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
      },
    } as unknown as Fetcher;

    const rootRes = await app.fetch(new Request(`${origin}/`), {
      DB: proxy.env.DB,
      MEDIA_DB: proxy.env.MEDIA_DB,
      ASSETS: assetsStub,
      APP_ENV: 'test',
      ALLOWED_ORIGIN: origin,
      EXPECTED_ORIGIN: origin,
    });
    expect(rootRes.status).toBe(200);
    expect(rootRes.headers.get('Cache-Control')).toBe('no-cache, must-revalidate');
    const rootPolicy = rootRes.headers.get('Permissions-Policy') ?? '';
    expect(rootPolicy).toContain('geolocation=(self)');
    expect(rootPolicy).toContain('camera=(self)');
    expect(rootPolicy).toContain('microphone=(self)');
    expect(rootPolicy).not.toContain('geolocation=()');
    expect(rootPolicy).not.toContain('camera=()');

    const assetRes = await app.fetch(new Request(`${origin}/assets/app-valid.js`), {
      DB: proxy.env.DB,
      MEDIA_DB: proxy.env.MEDIA_DB,
      ASSETS: assetsStub,
      APP_ENV: 'test',
      ALLOWED_ORIGIN: origin,
      EXPECTED_ORIGIN: origin,
    });
    expect(assetRes.status).toBe(200);
    expect(assetRes.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');

    const staleAssetRes = await app.fetch(new Request(`${origin}/assets/stale-old.js`), {
      DB: proxy.env.DB,
      MEDIA_DB: proxy.env.MEDIA_DB,
      ASSETS: assetsStub,
      APP_ENV: 'test',
      ALLOWED_ORIGIN: origin,
      EXPECTED_ORIGIN: origin,
    });
    expect(staleAssetRes.status).toBe(404);
    expect(staleAssetRes.headers.get('Cache-Control')).toBe('no-store');

    const healthRes = await api('GET', '/api/v1/health');
    expect(healthRes.status).toBe(200);
    const healthPolicy = healthRes.headers.get('Permissions-Policy') ?? '';
    expect(healthPolicy).toContain('geolocation=(self)');
    expect(healthPolicy).toContain('camera=(self)');
    expect(healthPolicy).toContain('microphone=(self)');
  });

  it('reports production health/version and serves routes without noindex tags when APP_ENV="production"', async () => {
    const assetsStub = {
      fetch: async () =>
        new Response('<!doctype html><html><body>Gahariel Production</body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        }),
    } as unknown as Fetcher;

    const prodEnv = {
      DB: proxy.env.DB,
      MEDIA_DB: proxy.env.MEDIA_DB,
      ASSETS: assetsStub,
      APP_ENV: 'production',
      APP_VERSION: '1.0.0-web',
      STORAGE_MODE: 'deferred',
      ALLOWED_ORIGIN: origin,
      EXPECTED_ORIGIN: origin,
    };

    const healthRes = await app.fetch(new Request(`${origin}/api/v1/health`), prodEnv);
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get('Strict-Transport-Security')).toContain('max-age=31536000');
    const healthJson = await healthRes.json<{
      ok: boolean;
      data: { environment: string; status: string };
    }>();
    expect(healthJson.ok).toBe(true);
    expect(healthJson.data.environment).toBe('production');
    expect(healthJson.data.status).toBe('ok');

    const versionRes = await app.fetch(new Request(`${origin}/api/v1/version`), prodEnv);
    expect(versionRes.status).toBe(200);
    const versionJson = await versionRes.json<{
      data: { version: string; environment: string };
    }>();
    expect(versionJson.data.version).toBe('1.0.0-web');
    expect(versionJson.data.environment).toBe('production');

    const rootRes = await app.fetch(new Request(`${origin}/`), prodEnv);
    expect(rootRes.status).toBe(200);
    expect(rootRes.headers.get('X-Robots-Tag')).toBeNull();
    expect(rootRes.headers.get('Strict-Transport-Security')).toContain('max-age=31536000');

    const prodBytes = new Uint8Array([82, 73, 70, 70, 12, 0, 0, 0, 87, 69, 66, 80]);
    const uploadRes = await app.fetch(
      new Request(`${origin}/api/v1/projects/${tenantAProjectId}/media`, {
        method: 'POST',
        headers: {
          Origin: origin,
          Cookie: tenantACookie,
          'X-CSRF-Token': tenantACsrf,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          category: 'daily_progress',
          mimeType: 'image/webp',
          dataBase64: encodeBytesBase64(prodBytes),
          width: 1920,
          height: 1080,
          caption: 'Production mode verification photo',
        }),
      }),
      prodEnv,
    );
    expect(uploadRes.status).toBe(201);
    const uploadJson = await uploadRes.json<{ data: { id: string; url: string } }>();

    const readRes = await app.fetch(
      new Request(`${origin}${uploadJson.data.url}`, {
        headers: { Origin: origin, Cookie: tenantACookie },
      }),
      prodEnv,
    );
    expect(readRes.status).toBe(200);
    expect(new Uint8Array(await readRes.arrayBuffer())).toEqual(prodBytes);
  });
});
