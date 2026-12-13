import { vi } from 'vitest';
import { Jwt } from 'hono/utils/jwt';
import { env } from 'cloudflare:workers';
import { clearAccessKeyCache } from '../src/lib/access';
import { call } from './helpers';

let keys: Promise<{ privateJwk: JsonWebKey & { kid: string }; publicJwk: JsonWebKey & { kid: string } }> | undefined;

/** An RSA key pair standing in for Cloudflare Access, with its certs URL mocked. */
function accessKeys() {
  keys ??= (async () => {
    const pair = (await crypto.subtle.generateKey(
      { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
      true,
      ['sign', 'verify'],
    )) as CryptoKeyPair;
    const privateJwk = { ...((await crypto.subtle.exportKey('jwk', pair.privateKey)) as JsonWebKey), kid: 'test-kid' };
    const publicJwk = { ...((await crypto.subtle.exportKey('jwk', pair.publicKey)) as JsonWebKey), kid: 'test-kid', alg: 'RS256' };
    return { privateJwk, publicJwk };
  })();
  return keys;
}

export async function mockAccessCerts() {
  const { publicJwk } = await accessKeys();
  clearAccessKeyCache();
  const realFetch = globalThis.fetch;
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url === `${env.ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs`) {
      return Response.json({ keys: [publicJwk] });
    }
    return realFetch(input, init);
  });
}

export async function accessJwt(email = 'owen@example.test', overrides: Record<string, unknown> = {}) {
  const { privateJwk } = await accessKeys();
  const now = Math.floor(Date.now() / 1000);
  return Jwt.sign(
    { email, aud: [env.ACCESS_AUD], iss: env.ACCESS_TEAM_DOMAIN, iat: now, nbf: now, exp: now + 600, ...overrides },
    privateJwk as never,
    'RS256',
  );
}

export async function adminCall(path: string, body?: unknown, jwt?: string) {
  return call(`/admin${path}`, {
    method: body === undefined && !path.match(/\/(pause|suspend|resume|delete|password-help|setup-code|unpair)$/) ? 'GET' : 'POST',
    body,
    headers: { 'Cf-Access-Jwt-Assertion': jwt ?? (await accessJwt()) },
  });
}
