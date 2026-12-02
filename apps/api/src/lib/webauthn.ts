import type { Context } from 'hono';
import type { ApiBindings, AppEnv } from '../types.js';

export function resolveWebAuthnConfig(c: Context<AppEnv>): {
  rpID: string;
  rpName: string;
  expectedOrigin: string;
} {
  const env: ApiBindings | undefined = c.env;
  const urlOrigin = new URL(c.req.url).origin;
  const expectedOrigin = env?.EXPECTED_ORIGIN || urlOrigin;
  const rpID = env?.RP_ID || new URL(expectedOrigin).hostname;
  const rpName = env?.RP_NAME || 'Nirmaan Nexus';
  return { rpID, rpName, expectedOrigin };
}
