import {
  apiSuccessEnvelopeSchema,
  healthResponseDataSchema,
  storageCapabilitiesSchema,
  versionResponseDataSchema,
  type HealthResponseData,
  type StorageCapabilities,
  type VersionResponseData,
} from '@nirmaan/schemas';
import type { z } from 'zod';

function resolveApiUrl(path: string): string {
  const base = (import.meta.env.VITE_API_BASE_URL ?? '').trim().replace(/\/+$/, '');
  return base ? `${base}${path}` : path;
}

async function fetchJsonEnvelope<TOutput>(
  path: string,
  schema: z.ZodType<TOutput>,
): Promise<{ requestId: string; data: TOutput }> {
  const response = await fetch(resolveApiUrl(path), {
    headers: { Accept: 'application/json' },
  });
  const json: unknown = await response.json();
  const parsed = apiSuccessEnvelopeSchema(schema).parse(json);
  return { requestId: parsed.request_id, data: parsed.data };
}

export async function fetchApiHealth(): Promise<{ requestId: string; data: HealthResponseData }> {
  return fetchJsonEnvelope('/api/v1/health', healthResponseDataSchema);
}

export async function fetchApiVersion(): Promise<{ requestId: string; data: VersionResponseData }> {
  return fetchJsonEnvelope('/api/v1/version', versionResponseDataSchema);
}

export async function fetchStorageStatus(): Promise<{
  requestId: string;
  data: StorageCapabilities;
}> {
  return fetchJsonEnvelope('/api/v1/storage/status', storageCapabilitiesSchema);
}
