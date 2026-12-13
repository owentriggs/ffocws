/**
 * Cloudflare Access check for /admin/*. Access puts a signed JWT in `Cf-Access-Jwt-Assertion`;
 * we verify it against the team's public keys and the application's AUD tag.
 * https://developers.cloudflare.com/cloudflare-one/identity/authorization-cookie/validating-json/
 */
import { Jwt } from 'hono/utils/jwt';
import type { HonoJsonWebKey } from 'hono/utils/jwt/jws';

const KEYS_TTL_MS = 10 * 60_000;
let cached: { url: string; keys: HonoJsonWebKey[]; at: number } | undefined;

/** `force` refetches, but at most once a minute, so bad tokens can't make us hammer the certs URL. */
async function fetchKeys(url: string, force = false): Promise<HonoJsonWebKey[]> {
  const age = cached?.url === url ? Date.now() - cached.at : Infinity;
  if (cached && age < (force ? 60_000 : KEYS_TTL_MS)) return cached.keys;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Access certs: ${res.status}`);
  const { keys } = (await res.json()) as { keys: HonoJsonWebKey[] };
  cached = { url, keys, at: Date.now() };
  return keys;
}

/** Returns the signed-in admin's email, or null if the token isn't a valid Access token for this app. */
export async function verifyAccessJwt(token: string, teamDomain: string, aud: string): Promise<string | null> {
  const issuer = teamDomain.replace(/\/$/, '');
  const url = `${issuer}/cdn-cgi/access/certs`;
  const verify = (keys: HonoJsonWebKey[]) =>
    Jwt.verifyWithJwks(token, { keys, allowedAlgorithms: ['RS256'], verification: { aud, iss: issuer } });
  try {
    let payload;
    try {
      payload = await verify(await fetchKeys(url));
    } catch {
      // Access rotates its keys; try once more with a fresh set.
      payload = await verify(await fetchKeys(url, true));
    }
    return typeof payload.email === 'string' ? payload.email.toLowerCase() : null;
  } catch {
    return null;
  }
}

/** Tests only. */
export function clearAccessKeyCache() {
  cached = undefined;
}
