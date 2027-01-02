import {
  apiSuccessEnvelopeSchema,
  authMeResponseSchema,
  founderBootstrapStatusSchema,
  healthResponseDataSchema,
  storageCapabilitiesSchema,
  versionResponseDataSchema,
  type AuthMeResponse,
  type FounderBootstrapStatus,
} from '@gahariel/schemas';
import { z } from 'zod';

export interface ApiValidationIssue {
  path: string;
  message: string;
}

export class ClientApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly messageKn: string | undefined;
  readonly correlationId: string | undefined;
  readonly details: Record<string, unknown> | undefined;
  readonly issues: ReadonlyArray<ApiValidationIssue>;

  constructor(
    status: number,
    code: string,
    message: string,
    correlationId?: string,
    messageKn?: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ClientApiError';
    this.status = status;
    this.code = code;
    this.correlationId = correlationId;
    this.messageKn = messageKn;
    this.details = details;
    const rawIssues = details && Array.isArray(details.issues) ? details.issues : [];
    this.issues = rawIssues.flatMap((entry) => {
      if (!entry || typeof entry !== 'object') return [];
      const item = entry as { path?: unknown; message?: unknown };
      if (typeof item.message !== 'string' || !item.message.trim()) return [];
      return [
        {
          path: typeof item.path === 'string' ? item.path : '',
          message: item.message,
        },
      ];
    });
  }
}

export function resolveApiUrl(path: string): string {
  const base = (import.meta.env.VITE_API_BASE_URL ?? '').trim().replace(/\/+$/, '');
  return base ? `${base}${path}` : path;
}

const GET_FRESH_TTL_MS = 20_000;
const GET_STALE_TTL_MS = 60_000;
const getCache = new Map<
  string,
  { freshUntil: number; staleUntil: number; requestId: string; rawData: unknown }
>();
const inFlightGets = new Map<string, Promise<{ requestId: string; rawData: unknown }>>();
const sessionInviteUrls = new Map<string, string>();

export function setSessionInviteUrl(tenantId: string, invitationId: string, url: string): void {
  sessionInviteUrls.set(`${tenantId}:${invitationId}`, url);
}

export function getSessionInviteUrl(tenantId: string, invitationId: string): string | null {
  return sessionInviteUrls.get(`${tenantId}:${invitationId}`) ?? null;
}

export function clearApiCache(): void {
  getCache.clear();
  inFlightGets.clear();
  sessionInviteUrls.clear();
}

export async function apiRequest<TOutput>(
  path: string,
  schema: z.ZodType<TOutput>,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    body?: unknown;
    csrfToken?: string | null;
    signal?: AbortSignal;
    skipCache?: boolean;
  } = {},
): Promise<{ requestId: string; data: TOutput }> {
  const method = options.method ?? 'GET';
  const isCacheableGet = method === 'GET' && !options.skipCache && path !== '/api/v1/auth/me';

  const executeFetch = async (): Promise<{ requestId: string; rawData: unknown }> => {
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (options.csrfToken) {
      headers['X-CSRF-Token'] = options.csrfToken;
    }

    const response = await fetch(resolveApiUrl(path), {
      method,
      credentials: 'include',
      headers,
      ...(options.signal ? { signal: options.signal } : {}),
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    });

    const json: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        clearApiCache();
      }
      const errObj =
        json && typeof json === 'object' && 'error' in json
          ? (
              json as {
                error?: {
                  code?: string;
                  message?: string;
                  message_kn?: string;
                  correlation_id?: string;
                  details?: Record<string, unknown>;
                };
              }
            ).error
          : undefined;
      throw new ClientApiError(
        response.status,
        errObj?.code ?? `HTTP_${response.status}`,
        errObj?.message ?? `Request failed with status ${response.status}.`,
        errObj?.correlation_id,
        errObj?.message_kn,
        errObj?.details,
      );
    }

    const parsed = apiSuccessEnvelopeSchema(schema).parse(json);
    if (isCacheableGet) {
      const now = Date.now();
      getCache.set(path, {
        freshUntil: now + GET_FRESH_TTL_MS,
        staleUntil: now + GET_STALE_TTL_MS,
        requestId: parsed.request_id,
        rawData: parsed.data,
      });
    }
    return { requestId: parsed.request_id, rawData: parsed.data };
  };

  if (isCacheableGet) {
    const now = Date.now();
    const cached = getCache.get(path);
    if (cached && cached.freshUntil > now) {
      return { requestId: cached.requestId, data: schema.parse(cached.rawData) };
    }
    if (cached && cached.staleUntil > now) {
      if (!inFlightGets.has(path)) {
        const bg = executeFetch()
          .catch(() => undefined)
          .finally(() => {
            inFlightGets.delete(path);
          });
        inFlightGets.set(path, bg as Promise<{ requestId: string; rawData: unknown }>);
      }
      return { requestId: cached.requestId, data: schema.parse(cached.rawData) };
    }
    const pending = inFlightGets.get(path);
    if (pending) {
      const res = await pending;
      return { requestId: res.requestId, data: schema.parse(res.rawData) };
    }
  } else if (method !== 'GET') {
    // Invalidate scoped in-memory GET cache on any authoritative mutation
    clearApiCache();
  }

  if (isCacheableGet) {
    const promise = executeFetch().finally(() => {
      inFlightGets.delete(path);
    });
    inFlightGets.set(path, promise);
    const res = await promise;
    return { requestId: res.requestId, data: res.rawData as TOutput };
  }

  const res = await executeFetch();
  return { requestId: res.requestId, data: res.rawData as TOutput };
}

export function fetchApiHealth() {
  return apiRequest('/api/v1/health', healthResponseDataSchema);
}

export function fetchApiVersion() {
  return apiRequest('/api/v1/version', versionResponseDataSchema);
}

export function fetchStorageStatus() {
  return apiRequest('/api/v1/storage/status', storageCapabilitiesSchema);
}

export function fetchAuthMe(): Promise<{ requestId: string; data: AuthMeResponse }> {
  return apiRequest('/api/v1/auth/me', authMeResponseSchema);
}

export function fetchFounderBootstrapStatus(): Promise<{
  requestId: string;
  data: FounderBootstrapStatus;
}> {
  return apiRequest('/api/v1/auth/founder-bootstrap/status', founderBootstrapStatusSchema);
}

export const webauthnOptionsResponseSchema = z.object({
  challengeId: z.string(),
  options: z.record(z.string(), z.unknown()),
});
