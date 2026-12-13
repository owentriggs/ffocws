import type { MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { AppEnv } from '../env';
import { getDb } from '../lib/db';
import { ApiError } from '../lib/errors';
import { assertCanSignIn, canSync, resolveToken, SESSION_TTL_MS } from '../lib/accounts';

export const SESSION_COOKIE = 'ffocws_session';

/** Website sign-in: an HttpOnly cookie, so page scripts never see the token. */
export function setSessionCookie(c: Parameters<MiddlewareHandler<AppEnv>>[0], token: string) {
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
}

export function clearSessionCookie(c: Parameters<MiddlewareHandler<AppEnv>>[0]) {
  deleteCookie(c, SESSION_COOKIE, { path: '/', secure: true });
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Who is calling. Accepts `Authorization: Bearer <token>` (Android, iPhone Shortcut) or the
 * session cookie (website). Personal access tokens only pass where `allowPat` is set.
 * Suspended and pending-deletion accounts are refused here on every request.
 */
export function requireAuth(opts: { allowPat?: boolean } = {}): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const header = c.req.header('Authorization');
    let token: string | undefined;
    let via: 'bearer' | 'cookie' = 'bearer';
    if (header?.startsWith('Bearer ')) {
      token = header.slice(7).trim();
    } else {
      token = getCookie(c, SESSION_COOKIE);
      via = 'cookie';
    }
    if (!token) throw new ApiError(401, 'unauthenticated');

    // Cookies are sent by the browser on its own, so a changing request must come from one of our sites.
    if (via === 'cookie' && !SAFE_METHODS.has(c.req.method)) {
      const origin = c.req.header('Origin');
      const allowed = c.env.CORS_ORIGINS.split(',').map((s) => s.trim());
      if (!origin || !allowed.includes(origin)) throw new ApiError(403, 'bad_origin');
    }

    const found = await resolveToken(getDb(c.env.DB), token);
    if (!found) throw new ApiError(401, 'unauthenticated');
    if (found.kind === 'pat' && !opts.allowPat) throw new ApiError(403, 'session_required');
    assertCanSignIn(found.user);

    c.set('user', found.user);
    c.set('auth', { kind: found.kind, id: found.id, via });
    await next();
  };
}

/** Session syncing and the dock: off while the account is paused (data is kept). */
export const requireSyncAllowed: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!canSync(c.get('user').status)) throw new ApiError(403, 'account_paused');
  await next();
};
