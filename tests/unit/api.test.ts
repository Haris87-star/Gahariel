import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ApiValidationError, createApp, parseValidatedJson } from '../../apps/api/src/app.js';
import {
  DeferredStorageAdapter,
  StorageDeferredError,
} from '../../apps/api/src/storage/adapter.js';
import type { AppEnv } from '../../apps/api/src/types.js';

describe('Nirmaan Nexus Hono Worker API', () => {
  const app = createApp();

  it('GET /api/v1/health reports honest unconfigured DB and deferred storage', async () => {
    const res = await app.request(
      'http://127.0.0.1:8787/api/v1/health',
      { method: 'GET' },
      { APP_ENV: 'test', STORAGE_MODE: 'deferred' },
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    expect(res.headers.get('x-request-id')).toBeTruthy();

    const body = await res.json<{
      ok: boolean;
      data: {
        service: string;
        status: string;
        storage_mode: string;
        database: { configured: boolean; status: string };
      };
    }>();

    expect(body.ok).toBe(true);
    expect(body.data.service).toBe('nirmaan-nexus-api');
    expect(body.data.status).toBe('ok');
    expect(body.data.storage_mode).toBe('deferred');
    expect(body.data.database.configured).toBe(false);
    expect(body.data.database.status).toBe('not_configured');
  });

  it('GET /api/v1/version returns runtime metadata', async () => {
    const res = await app.request(
      'http://127.0.0.1:8787/api/v1/version',
      { method: 'GET' },
      { APP_ENV: 'test', APP_VERSION: '0.2.0-phase2' },
    );
    expect(res.status).toBe(200);
    const body = await res.json<{
      ok: boolean;
      data: { phase: string; runtime: string; version: string };
    }>();
    expect(body.ok).toBe(true);
    expect(body.data.phase).toBe('phase-10');
    expect(body.data.runtime).toBe('cloudflare-workers');
    expect(body.data.version).toBe('0.2.0-phase2');
  });

  it('returns structured JSON 404 for unknown API routes (never HTML)', async () => {
    const res = await app.request(
      'http://127.0.0.1:8787/api/v1/unknown-endpoint',
      { method: 'GET' },
      { APP_ENV: 'test' },
    );
    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toContain('application/json');
    const body = await res.json<{
      ok: boolean;
      error: { code: string; correlation_id: string };
    }>();
    expect(body.ok).toBe(false);
    expect(body.error.code).toBe('API_ROUTE_NOT_FOUND');
    expect(body.error.correlation_id).toBeTruthy();
  });

  it('validates JSON payloads via parseValidatedJson and rejects invalid data with ApiValidationError', async () => {
    const subApp = new Hono<AppEnv>();
    const schema = z.object({ amount_paise: z.number().int().positive() });
    subApp.post('/validate', async (c) => {
      try {
        const data = await parseValidatedJson(c, schema);
        return c.json({ ok: true, data });
      } catch (err) {
        if (err instanceof ApiValidationError) {
          return c.json(
            { ok: false, error: { code: 'VALIDATION_ERROR', details: err.details } },
            400,
          );
        }
        throw err;
      }
    });

    const badRes = await subApp.request('http://127.0.0.1:8787/validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount_paise: -50 }),
    });
    expect(badRes.status).toBe(400);
    const badBody = await badRes.json<{ ok: boolean; error: { code: string } }>();
    expect(badBody.ok).toBe(false);
    expect(badBody.error.code).toBe('VALIDATION_ERROR');
  });

  it('DeferredStorageAdapter rejects cloud binary operations explicitly', async () => {
    const adapter = new DeferredStorageAdapter();
    expect(adapter.capabilities().cloud_persistence_enabled).toBe(false);
    await expect(
      adapter.putObject({
        objectKey: 'test.jpg',
        mimeType: 'image/jpeg',
        body: new ArrayBuffer(4),
      }),
    ).rejects.toBeInstanceOf(StorageDeferredError);
  });
});
