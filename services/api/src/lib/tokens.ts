/**
 * Random tokens and their at-rest hashes. Tokens carry 256 bits of randomness, so a plain
 * SHA-256 is enough to store them (PBKDF2 is only needed for low-entropy passwords).
 */
export const TOKEN_PREFIX = {
  session: 'fss_', // sign-in session
  pat: 'fpat_', // personal access token
  email: 'fem_', // one-time email link
  staff: 'fst_', // admin (staff) sign-in session
} as const;

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function randomToken(prefix: string): string {
  return prefix + base64url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const newId = () => crypto.randomUUID();
