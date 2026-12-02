import type { Context } from 'hono';
import type { ApiBindings, AppEnv } from '../types.js';

export function isHttpsOrigin(env?: ApiBindings): boolean {
  const origin = env?.EXPECTED_ORIGIN ?? '';
  return origin.startsWith('https://');
}

export function getSessionCookieName(env?: ApiBindings): string {
  return isHttpsOrigin(env) ? '__Host-nn_session' : 'nn_session';
}

export function parseCookieHeader(header: string | undefined, cookieName: string): string | null {
  if (!header) return null;
  const parts = header.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const name = part.slice(0, idx).trim();
    if (name === cookieName) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export function setSessionCookie(
  c: Context<AppEnv>,
  rawSessionToken: string,
  maxAgeSeconds: number,
): void {
  const name = getSessionCookieName(c.env);
  const secureFlag = isHttpsOrigin(c.env) ? '; Secure' : '';
  const value = `${name}=${encodeURIComponent(rawSessionToken)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSeconds}${secureFlag}`;
  c.header('Set-Cookie', value, { append: true });
}

export function clearSessionCookie(c: Context<AppEnv>): void {
  const name = getSessionCookieName(c.env);
  const secureFlag = isHttpsOrigin(c.env) ? '; Secure' : '';
  c.header('Set-Cookie', `${name}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secureFlag}`, {
    append: true,
  });
}
