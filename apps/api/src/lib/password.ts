import { constantTimeEqual, fromBase64Url, toBase64Url } from './crypto.js';

/**
 * Cloudflare Workers (`workerd`) caps WebCrypto PBKDF2 at 100,000 iterations
 * and Free-tier CPU budgets preclude heavy Argon2id WASM.
 *
 * We use PBKDF2-HMAC-SHA256 at the runtime maximum (100,000 iterations) with
 * a unique 16-byte CSPRNG salt per user, 32-byte derived key, versioned storage
 * format, constant-time comparison, and strict server-side rate limiting.
 *
 * Never log plaintext passwords, salts, or derived hashes.
 */
export const PASSWORD_HASH_ALGORITHM = 'pbkdf2_sha256';
export const PASSWORD_HASH_ITERATIONS = 100_000;
const SALT_BYTES = 16;
const DERIVED_KEY_BITS = 256;

async function derivePbkdf2(
  password: string,
  salt: Uint8Array,
  iterations: number,
): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const saltBuf = new Uint8Array(salt.byteLength);
  saltBuf.set(salt);
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: saltBuf,
      iterations,
    },
    keyMaterial,
    DERIVED_KEY_BITS,
  );
  return new Uint8Array(derived);
}

export async function hashPassword(password: string): Promise<{
  encoded: string;
  algorithm: string;
  iterations: number;
}> {
  const salt = new Uint8Array(SALT_BYTES);
  crypto.getRandomValues(salt);
  const hash = await derivePbkdf2(password, salt, PASSWORD_HASH_ITERATIONS);
  return {
    encoded: `${PASSWORD_HASH_ALGORITHM}$${PASSWORD_HASH_ITERATIONS}$${toBase64Url(salt)}$${toBase64Url(hash)}`,
    algorithm: PASSWORD_HASH_ALGORITHM,
    iterations: PASSWORD_HASH_ITERATIONS,
  };
}

export async function verifyPassword(password: string, encodedHash: string): Promise<boolean> {
  const parts = encodedHash.split('$');
  if (parts.length !== 4) return false;
  const [alg, iterStr, saltB64, hashB64] = parts;
  if (alg !== PASSWORD_HASH_ALGORITHM || !iterStr || !saltB64 || !hashB64) {
    return false;
  }
  const iterations = Number.parseInt(iterStr, 10);
  if (
    !Number.isFinite(iterations) ||
    iterations < 10_000 ||
    iterations > PASSWORD_HASH_ITERATIONS
  ) {
    return false;
  }
  try {
    const salt = fromBase64Url(saltB64);
    const derived = await derivePbkdf2(password, salt, iterations);
    return constantTimeEqual(toBase64Url(derived), hashB64);
  } catch {
    return false;
  }
}

/**
 * Dummy verification used on unknown emails / passwordless accounts to reduce
 * timing differences for account enumeration.
 */
const DUMMY_SALT_B64 = 'AAAAAAAAAAAAAAAAAAAAAA';
export async function consumeDummyPasswordVerify(password: string): Promise<void> {
  try {
    const salt = fromBase64Url(DUMMY_SALT_B64);
    await derivePbkdf2(password, salt, PASSWORD_HASH_ITERATIONS);
  } catch {
    // Ignore
  }
}
