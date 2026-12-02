import { Hono, type Context } from 'hono';
import { cors } from 'hono/cors';
import type { z } from 'zod';
import {
  healthResponseDataSchema,
  versionResponseDataSchema,
} from '@nirmaan/schemas';
import { resolveStorageAdapter, StorageDeferredError } from './storage/adapter.js';
import type { AppEnv } from './types.js';

export class ApiValidationError extends Error {
  readonly details: Record<string, unknown>;

  constructor(message: string, details: Record<string, unknown>) {
    super(message);
    this.name = 'ApiValidationError';
    this.details = details;
  }
}

/**
 * Runtime JSON validation helper for Phase 2+ mutating endpoints.
 */
export async function parseValidatedJson<T extends z.ZodTypeAny>(
  c: Context<AppEnv>,
  schema: T,
): Promise<z.infer<T>> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw new ApiValidationError('Invalid JSON request body.', {});
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new ApiValidationError('Request validation failed.', {
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
  }
  return parsed.data;
}

export function createApp(): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  // 1. Correlation / Request ID assignment
  app.use('*', async (c, next) => {
    const incomingId = c.req.header('x-request-id');
    const requestId =
      incomingId && /^[a-zA-Z0-9_-]{8,64}$/.test(incomingId)
        ? incomingId
        : `req_${crypto.randomUUID()}`;
    c.set('requestId', requestId);
    await next();
    c.header('X-Request-Id', requestId);
  });

  // 2. Security headers across all responses
  app.use('*', async (c, next) => {
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('X-Frame-Options', 'DENY');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    c.header('Permissions-Policy', 'camera=(), geolocation=(), payment=()');
  });

  // 3. Safe development logging (redacts cookies/auth headers)
  app.use('/api/*', async (c, next) => {
    const startedAt = Date.now();
    await next();
    const envName = c.env?.APP_ENV ?? 'development';
    if (envName !== 'test') {
      const durationMs = Date.now() - startedAt;
      console.log(
        JSON.stringify({
          level: 'info',
          request_id: c.get('requestId'),
          method: c.req.method,
          path: c.req.path,
          status: c.res.status,
          duration_ms: durationMs,
        }),
      );
    }
  });

  // 4. Scoped CORS for /api/*
  app.use('/api/*', async (c, next) => {
    const allowedOrigin = c.env?.ALLOWED_ORIGIN ?? 'http://127.0.0.1:5173';
    const middleware = cors({
      origin: (origin) => {
        if (!origin) return allowedOrigin;
        if (origin === allowedOrigin || origin === 'http://localhost:5173') {
          return origin;
        }
        return '';
      },
      allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'X-CSRF-Token', 'Idempotency-Key', 'X-Request-Id'],
      credentials: true,
    });
    return middleware(c as Parameters<typeof middleware>[0], next);
  });

  // 5. Health endpoint — reports strictly actual binding/database state
  app.get('/api/v1/health', async (c) => {
    const storage = resolveStorageAdapter(c.env?.STORAGE_MODE);
    const environment = c.env?.APP_ENV ?? 'development';
    const hasDb = Boolean(c.env?.DB);

    let dbStatus: 'not_configured' | 'connected' | 'error' = 'not_configured';
    if (c.env?.DB) {
      try {
        await c.env.DB.prepare('SELECT 1').first();
        dbStatus = 'connected';
      } catch {
        dbStatus = 'error';
      }
    }

    const payload = healthResponseDataSchema.parse({
      service: 'nirmaan-nexus-api',
      status: dbStatus === 'error' ? 'degraded' : 'ok',
      environment,
      timestamp: new Date().toISOString(),
      storage_mode: storage.mode,
      database: {
        configured: hasDb,
        status: dbStatus,
      },
    });

    const httpStatus = payload.status === 'degraded' ? 503 : 200;
    return c.json(
      {
        ok: true,
        request_id: c.get('requestId'),
        data: payload,
      },
      httpStatus,
    );
  });

  // 6. Version & runtime metadata endpoint
  app.get('/api/v1/version', (c) => {
    const payload = versionResponseDataSchema.parse({
      service: 'nirmaan-nexus-api',
      version: c.env?.APP_VERSION ?? '0.1.0-phase1',
      phase: 'phase-1',
      runtime: 'cloudflare-workers',
      environment: c.env?.APP_ENV ?? 'development',
    });

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: payload,
    });
  });

  // 7. Storage capability probe (honest deferred state)
  app.get('/api/v1/storage/status', (c) => {
    const storage = resolveStorageAdapter(c.env?.STORAGE_MODE);
    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: storage.capabilities(),
    });
  });

  // 8. Unknown API routes MUST return JSON 404, never frontend HTML
  app.all('/api/*', (c) => {
    return c.json(
      {
        ok: false,
        error: {
          code: 'API_ROUTE_NOT_FOUND',
          message: `No API route matches ${c.req.method} ${c.req.path}.`,
          message_kn: 'ವಿನಂತಿಸಿದ API ಮಾರ್ಗ ಕಂಡುಬಂದಿಲ್ಲ.',
          correlation_id: c.get('requestId'),
        },
      },
      404,
    );
  });

  // 9. Static Assets passthrough for unified Workers Static Assets deployment
  app.all('*', async (c) => {
    if (c.env?.ASSETS) {
      return c.env.ASSETS.fetch(c.req.raw);
    }
    return c.json(
      {
        ok: false,
        error: {
          code: 'STATIC_ASSETS_UNBOUND',
          message: 'Frontend static assets are served by Vite during local development.',
          correlation_id: c.get('requestId'),
        },
      },
      404,
    );
  });

  // 10. Structured global error handler
  app.onError((err, c) => {
    const requestId = c.get('requestId') ?? `req_${crypto.randomUUID()}`;

    if (err instanceof ApiValidationError) {
      return c.json(
        {
          ok: false,
          error: {
            code: 'VALIDATION_ERROR',
            message: err.message,
            correlation_id: requestId,
            details: err.details,
          },
        },
        400,
      );
    }

    if (err instanceof StorageDeferredError) {
      return c.json(
        {
          ok: false,
          error: {
            code: err.code,
            message: err.message,
            correlation_id: requestId,
          },
        },
        501,
      );
    }

    console.error(
      JSON.stringify({
        level: 'error',
        request_id: requestId,
        error_name: err.name,
        message: err.message,
      }),
    );

    return c.json(
      {
        ok: false,
        error: {
          code: 'INTERNAL_SERVER_ERROR',
          message: 'An unexpected server error occurred.',
          message_kn: 'ಸರ್ವರ್‌ನಲ್ಲಿ ಅನಿರೀಕ್ಷಿತ ದೋಷ ಸಂಭವಿಸಿದೆ.',
          correlation_id: requestId,
        },
      },
      500,
    );
  });

  return app;
}
