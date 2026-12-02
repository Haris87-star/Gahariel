export function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(b64u: string): Uint8Array<ArrayBuffer> {
  const padded = b64u.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64u.length + 3) % 4);
  const binary = atob(padded);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function randomTokenBase64Url(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function constantTimeEqual(a: string, b: string): boolean {
  const aBytes = new TextEncoder().encode(a);
  const bBytes = new TextEncoder().encode(b);
  if (aBytes.length !== bBytes.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < aBytes.length; i += 1) {
    diff |= aBytes[i]! ^ bBytes[i]!;
  }
  return diff === 0;
}

export interface GeneratedRecoveryCodeRow {
  id: string;
  salt: string;
  codeHash: string;
}

/**
 * Generates 128-bit CSPRNG recovery codes formatted for readable transcription
 * (`NNRC-XXXX-XXXX-XXXX-XXXX`) and stores only salted SHA-256 hashes at rest.
 */
export async function generateRecoveryCodes(count = 8): Promise<{
  plaintextCodes: string[];
  rows: GeneratedRecoveryCodeRow[];
}> {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 chars (5 bits/char -> 16 chars = 80+ bits; 24 chars = 120 bits)
  const plaintextCodes: string[] = [];
  const rows: GeneratedRecoveryCodeRow[] = [];

  for (let i = 0; i < count; i += 1) {
    const rawBytes = new Uint8Array(24);
    crypto.getRandomValues(rawBytes);
    let chars = '';
    for (let j = 0; j < 24; j += 1) {
      chars += alphabet[rawBytes[j]! % alphabet.length];
    }
    const formatted = `NNRC-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}-${chars.slice(12, 16)}-${chars.slice(16, 20)}-${chars.slice(20, 24)}`;
    const salt = randomTokenBase64Url(16);
    const codeHash = await sha256Hex(`${salt}:${normalizeRecoveryCode(formatted)}`);

    plaintextCodes.push(formatted);
    rows.push({
      id: `rc_${crypto.randomUUID()}`,
      salt,
      codeHash,
    });
  }

  return { plaintextCodes, rows };
}

export function normalizeRecoveryCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

export async function verifyRecoveryCode(
  inputCode: string,
  salt: string,
  expectedHash: string,
): Promise<boolean> {
  const candidateHash = await sha256Hex(`${salt}:${normalizeRecoveryCode(inputCode)}`);
  return constantTimeEqual(candidateHash, expectedHash);
}

export function slugifyBusinessName(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  const suffix = randomTokenBase64Url(3)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, 'x');
  return `${base || 'builder'}-${suffix}`;
}
