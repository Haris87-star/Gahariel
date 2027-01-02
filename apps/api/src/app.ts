import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { DomainRuleError, FinancialOverflowError } from '@gahariel/domain';
import { healthResponseDataSchema, versionResponseDataSchema } from '@gahariel/schemas';
import { ApiHttpError } from './lib/d1.js';
import { ApiValidationError } from './lib/validation.js';
import { attachOptionalSession, requireAuth, requirePlatformAdmin } from './middleware/auth.js';
import { createAdminRoutes } from './routes/admin.js';
import { createAuthRoutes } from './routes/auth.js';
import { createMediaRoutes } from './routes/media.js';
import { createPasswordAuthRoutes } from './routes/password-auth.js';
import { createPhase3CustomersProjectsRoutes } from './routes/phase3-customers-projects.js';
import { createPhase3LedgerLabourRoutes } from './routes/phase3-ledger-labour.js';
import { createPhase3QuotesContractsRoutes } from './routes/phase3-quotes-contracts.js';
import { createPhase4ProfitGuardRoutes } from './routes/phase4-profitguard.js';
import { createPhase4ScopeLockRoutes } from './routes/phase4-scopelock.js';
import { createSprint5BoqRoutes } from './routes/sprint5-boq.js';
import { createPhase5ClientConnectRoutes } from './routes/phase5-clientconnect.js';
import { createPhase5LeadConnectRoutes } from './routes/phase5-leadconnect.js';
import { createPhase5StudioBidsRoutes } from './routes/phase5-studio-bids.js';
import { createPhase6MaterialsRoutes } from './routes/phase6-materials.js';
import { createPhase6WorkforceRoutes } from './routes/phase6-workforce.js';
import { createPhase7SupplierSaturdayRoutes } from './routes/phase7-supplier-saturday.js';
import { createPhase7VoiceRoutes } from './routes/phase7-voice.js';
import { createPhase8IntelligenceRoutes } from './routes/phase8-intelligence.js';
import { createPhase8PassportMediaRoutes } from './routes/phase8-passport-media.js';
import { createPhase9BillsExportsRoutes } from './routes/phase9-bills-exports.js';
import { createPhase9CommercialRoutes } from './routes/phase9-commercial.js';
import { createPhase9IdentityOtpRoutes } from './routes/phase9-identity-otp.js';
import { createPhase9PrivacyAnalyticsRoutes } from './routes/phase9-privacy-analytics.js';
import { createPhase9SyncRoutes } from './routes/phase9-sync.js';
import { createPhase11LifecycleRoutes } from './routes/phase11-lifecycle.js';
import { createWorkspaceRoutes } from './routes/workspaces.js';
import { resolveStorageAdapter, StorageDeferredError } from './storage/adapter.js';
import type { AppEnv } from './types.js';

export { ApiValidationError, parseValidatedJson } from './lib/validation.js';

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
    c.header(
      'Permissions-Policy',
      'geolocation=(self), camera=(self), microphone=(self), payment=()',
    );
    c.header(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
    );
    if (c.env?.APP_ENV === 'staging' || c.env?.APP_ENV === 'production') {
      c.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    if (
      c.req.path.startsWith('/api/') &&
      c.req.path !== '/api/v1/health' &&
      c.req.path !== '/api/v1/version' &&
      !c.req.path.startsWith('/api/v1/public/') &&
      !(c.req.method === 'GET' && c.req.path.startsWith('/api/v1/media/') && c.res.ok)
    ) {
      c.header('Cache-Control', 'no-store, private');
      c.header('Vary', 'Origin, Cookie');
    }
  });

  // 3. Safe development logging (never logs cookies, tokens, or request bodies)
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
    const isHostedEnv = c.env?.APP_ENV === 'staging' || c.env?.APP_ENV === 'production';
    const middleware = cors({
      origin: (origin) => {
        if (!origin) return allowedOrigin;
        if (origin === allowedOrigin || (!isHostedEnv && origin === 'http://localhost:5173')) {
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

  // 5. Session context attachment for all /api/* routes
  app.use('/api/*', attachOptionalSession);

  // 5b. Android Digital Asset Links for Trusted Web Activity (com.gahariel.app)
  app.get('/.well-known/assetlinks.json', (c) => {
    c.header('Cache-Control', 'public, max-age=300');
    return c.json([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: 'com.gahariel.app',
          sha256_cert_fingerprints: [
            '9F:5B:F4:CE:6F:5F:99:94:44:FE:14:CA:0C:A1:C0:24:5E:6E:6C:40:60:DD:59:15:88:83:64:5F:5A:CC:ED:92',
          ],
        },
      },
    ]);
  });

  // 6. Health endpoint — reports strictly actual binding/database state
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
      service: 'gahariel-api',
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

  // 7. Version & runtime metadata endpoint
  app.get('/api/v1/version', (c) => {
    const payload = versionResponseDataSchema.parse({
      service: 'gahariel-api',
      version: c.env?.APP_VERSION ?? '0.11.0-phase11',
      phase: 'phase-11',
      runtime: 'cloudflare-workers',
      environment: c.env?.APP_ENV ?? 'development',
    });

    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: payload,
    });
  });

  // 8. Storage capability probe (Founder-only internal diagnostics)
  app.get('/api/v1/storage/status', requireAuth, requirePlatformAdmin, (c) => {
    c.header('Cache-Control', 'no-store, private');
    const storage = resolveStorageAdapter(c.env?.STORAGE_MODE);
    return c.json({
      ok: true,
      request_id: c.get('requestId'),
      data: storage.capabilities(),
    });
  });

  // 9. Mount Phase 2 Identity, Workspaces, Founder Command Centre & Phase 3 Contractor Core Routes
  app.route('/api/v1/auth', createAuthRoutes());
  app.route('/api/v1/auth', createPasswordAuthRoutes());
  app.route('/api/v1', createWorkspaceRoutes());
  app.route('/api/v1', createPhase3CustomersProjectsRoutes());
  app.route('/api/v1', createPhase3QuotesContractsRoutes());
  app.route('/api/v1', createPhase3LedgerLabourRoutes());
  app.route('/api/v1', createPhase4ScopeLockRoutes());
  app.route('/api/v1', createSprint5BoqRoutes());
  app.route('/api/v1', createPhase4ProfitGuardRoutes());
  app.route('/api/v1', createPhase5ClientConnectRoutes());
  app.route('/api/v1', createPhase5LeadConnectRoutes());
  app.route('/api/v1', createPhase5StudioBidsRoutes());
  app.route('/api/v1', createPhase6WorkforceRoutes());
  app.route('/api/v1', createPhase6MaterialsRoutes());
  app.route('/api/v1', createPhase7VoiceRoutes());
  app.route('/api/v1', createPhase7SupplierSaturdayRoutes());
  app.route('/api/v1', createPhase8IntelligenceRoutes());
  app.route('/api/v1', createPhase8PassportMediaRoutes());
  app.route('/api/v1', createMediaRoutes());
  app.route('/api/v1', createPhase9CommercialRoutes());
  app.route('/api/v1', createPhase9BillsExportsRoutes());
  app.route('/api/v1', createPhase9SyncRoutes());
  app.route('/api/v1', createPhase9IdentityOtpRoutes());
  app.route('/api/v1', createPhase9PrivacyAnalyticsRoutes());
  app.route('/api/v1', createPhase11LifecycleRoutes());
  app.route('/api/v1/admin', createAdminRoutes());

  // 10. Unknown API routes MUST return JSON 404, never frontend HTML
  app.all('/api/*', (c) => {
    if (!c.req.path.startsWith('/api/v1/public/')) {
      c.header('Cache-Control', 'no-store, private');
    }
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

  // 11. Static Assets passthrough for unified Workers Static Assets deployment
  app.all('*', async (c) => {
    if (c.env?.ASSETS) {
      const res = await c.env.ASSETS.fetch(c.req.raw);
      const contentType = res.headers.get('content-type') ?? '';
      const isStaticAssetPath =
        c.req.path.startsWith('/assets/') ||
        c.req.path.startsWith('/images/') ||
        c.req.path.startsWith('/icons/');

      // Never serve SPA index.html (200 text/html) for missing hashed chunks or static files
      if (isStaticAssetPath && contentType.includes('text/html')) {
        const notFoundHeaders = new Headers({
          'Cache-Control': 'no-store',
        });
        if (c.env?.APP_ENV !== 'production') {
          notFoundHeaders.set('X-Robots-Tag', 'noindex, nofollow');
        }
        return new Response('Asset not found', { status: 404, headers: notFoundHeaders });
      }

      const cloned = new Response(res.body, res);
      if (c.env?.APP_ENV !== 'production') {
        cloned.headers.set('X-Robots-Tag', 'noindex, nofollow');
      }
      if (res.ok && contentType.includes('text/html')) {
        cloned.headers.set('Cache-Control', 'no-cache, must-revalidate');
      } else if (res.ok && !contentType.includes('text/html')) {
        if (c.req.path.startsWith('/assets/')) {
          cloned.headers.set('Cache-Control', 'public, max-age=31536000, immutable');
        } else if (c.req.path.startsWith('/images/') || c.req.path.startsWith('/icons/')) {
          cloned.headers.set(
            'Cache-Control',
            'public, max-age=604800, stale-while-revalidate=86400',
          );
        }
      }
      return cloned;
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

  // 12. Structured global error handler
  app.onError((err, c) => {
    const requestId = c.get('requestId') ?? `req_${crypto.randomUUID()}`;
    if (
      c.req.path.startsWith('/api/') &&
      c.req.path !== '/api/v1/health' &&
      c.req.path !== '/api/v1/version' &&
      !c.req.path.startsWith('/api/v1/public/')
    ) {
      c.header('Cache-Control', 'no-store, private');
      c.header('Vary', 'Origin, Cookie');
    }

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

    if (err instanceof ApiHttpError) {
      return c.json(
        {
          ok: false,
          error: {
            code: err.code,
            message: err.message,
            ...(err.messageKn ? { message_kn: err.messageKn } : {}),
            correlation_id: requestId,
            ...(err.details ? { details: err.details } : {}),
          },
        },
        err.status,
      );
    }

    if (err instanceof DomainRuleError || err instanceof FinancialOverflowError) {
      return c.json(
        {
          ok: false,
          error: {
            code: err instanceof DomainRuleError ? err.code : 'FINANCIAL_BOUNDS_ERROR',
            message: err.message,
            correlation_id: requestId,
          },
        },
        422,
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
