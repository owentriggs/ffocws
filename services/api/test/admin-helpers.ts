import type { StaffRole } from '@ffocws/db';
import { getDb } from '../src/lib/db';
import { hashPassword } from '../src/lib/password';
import { newId } from '../src/lib/tokens';
import { staffUsers } from '@ffocws/db';
import { call, env } from './helpers';

/** The admin site's origin as the API sees it (CORS_ORIGINS in vitest.config.ts). */
export const ADMIN_ORIGIN = 'http://web.test';
export const STAFF_PASSWORD = 'correct horse battery';

let counter = 0;
export const uniqueStaffEmail = (label = 'staff') => `${label}-${Date.now()}-${++counter}@ffocws.test`;

/** A staff account made straight in the database (as an owner would through /admin/staff). */
export async function makeStaff(role: StaffRole = 'owner', email = uniqueStaffEmail(role)) {
  const id = newId();
  await getDb(env.DB)
    .insert(staffUsers)
    .values({ id, email, name: `Test ${role}`, role, passwordHash: await hashPassword(STAFF_PASSWORD), createdAt: new Date() });
  return { id, email };
}

/** The `ffocws_staff=…` pair from a response's Set-Cookie, ready for a Cookie header. */
export function staffCookieFrom(headers: Headers): string | undefined {
  const set = headers.getSetCookie().find((h) => h.startsWith('ffocws_staff='));
  const pair = set?.split(';')[0];
  return pair && pair !== 'ffocws_staff=' ? pair : undefined;
}

export async function staffSignIn(email: string, password = STAFF_PASSWORD) {
  return call('/staff/sign-in', { body: { email, password }, headers: { Origin: ADMIN_ORIGIN } });
}

/** A signed-in staff member of this role; returns their Cookie header value. */
export async function staffSession(role: StaffRole = 'owner') {
  const s = await makeStaff(role);
  const res = await staffSignIn(s.email);
  if (res.status !== 200) throw new Error(`staff sign-in failed: ${res.status}`);
  return { ...s, cookie: staffCookieFrom(res.headers)! };
}

const sessions = new Map<StaffRole, Promise<string>>();
/** One shared session per role, so tests that don't care about staff don't each sign in. */
const cookieFor = (role: StaffRole) => {
  let p = sessions.get(role);
  if (!p) sessions.set(role, (p = staffSession(role).then((s) => s.cookie)));
  return p;
};

const POST_ACTIONS = /\/(pause|suspend|resume|delete|password-help|disable|enable|password|setup-code|unpair)$/;

/** Call an /admin route as a signed-in staff member (owner unless `as` says otherwise). */
export async function adminCall(path: string, body?: unknown, opts: { as?: StaffRole; cookie?: string | null } = {}) {
  const cookie = opts.cookie === undefined ? await cookieFor(opts.as ?? 'owner') : opts.cookie;
  const headers: Record<string, string> = { Origin: ADMIN_ORIGIN };
  if (cookie) headers.Cookie = cookie;
  return call(`/admin${path}`, {
    method: body === undefined && !POST_ACTIONS.test(path) ? 'GET' : 'POST',
    body,
    headers,
  });
}
