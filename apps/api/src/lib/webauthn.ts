import type { Context } from 'hono';
import type { ApiBindings, AppEnv } from '../types.js';

export function resolveWebAuthnConfig(c: Context<AppEnv>): {
  rpID: string;
  rpName: string;
  expectedOrigin: string;
  expectedOrigins: string[];
} {
  const env: ApiBindings | undefined = c.env;
  const urlOrigin = new URL(c.req.url).origin;
  const expectedOrigin = env?.EXPECTED_ORIGIN || urlOrigin;
  const rpID = env?.RP_ID || new URL(expectedOrigin).hostname;
  const rpName = env?.RP_NAME || 'Gahariel';
  const expectedOrigins = resolveExpectedOrigins(expectedOrigin, env);
  return { rpID, rpName, expectedOrigin, expectedOrigins };
}

export function resolveExpectedOrigins(primaryOrigin: string, env?: ApiBindings): string[] {
  const origins = new Set<string>([primaryOrigin]);
  const rawHashes = env?.ANDROID_APK_KEY_HASHES ?? '';
  for (const part of rawHashes.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    origins.add(
      trimmed.startsWith('android:apk-key-hash:') ? trimmed : `android:apk-key-hash:${trimmed}`,
    );
  }
  return [...origins];
}
