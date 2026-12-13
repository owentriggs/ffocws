import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { AppEnv } from '../env';
import { getDb } from '../lib/db';
import { ApiError } from '../lib/errors';
import { can, resolveStaffSession, STAFF_MAX_AGE_MS, type Permission } from '../lib/staff';

/**
 * Admin sign-in cookie. HttpOnly (page scripts never see it) and SameSite=Strict (no other site
 * can make the browser send it). The admin site calls the API through its own /api proxy, so the
 * cookie belongs to the admin site's origin and nothing else.
 */
export const STAFF_COOKIE = 'ffocws_staff';

export function setStaffCookie(c: Context<AppEnv>, token: string) {
  setCookie(c, STAFF_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'Strict',
    path: '/',
    maxAge: Math.floor(STAFF_MAX_AGE_MS / 1000),
  });
}

export function clearStaffCookie(c: Context<AppEnv>) {
  deleteCookie(c, STAFF_COOKIE, { path: '/', secure: true, sameSite: 'Strict' });
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** A changing request carrying the cookie must come from one of our own sites (belt and braces with SameSite). */
export function assertSameOrigin(c: Context<AppEnv>) {
  if (SAFE_METHODS.has(c.req.method)) return;
  const origin = c.req.header('Origin');
  const allowed = c.env.CORS_ORIGINS.split(',').map((s) => s.trim());
  if (!origin || !allowed.includes(origin)) throw new ApiError(403, 'bad_origin');
}

/** Every /admin/* route: a signed-in, enabled staff member. Sets `staff` and `adminEmail` (for the audit log). */
export const requireStaff: MiddlewareHandler<AppEnv> = async (c, next) => {
  const token = getCookie(c, STAFF_COOKIE);
  if (!token) throw new ApiError(401, 'staff_sign_in_required');
  assertSameOrigin(c);
  const staff = await resolveStaffSession(getDb(c.env.DB), token);
  if (!staff) {
    clearStaffCookie(c);
    throw new ApiError(401, 'staff_sign_in_required');
  }
  c.set('staff', staff);
  c.set('adminEmail', staff.email);
  await next();
};

/** Refuses with 403 `forbidden` unless the signed-in staff member's role allows this. */
export function requirePermission(p: Permission): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    assertCan(c, p);
    await next();
  };
}

export function assertCan(c: Context<AppEnv>, p: Permission) {
  const staff = c.get('staff');
  if (!staff || !can(staff.role, p)) throw new ApiError(403, 'forbidden');
}
