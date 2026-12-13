/**
 * Staff sign-in for the admin site (replaces Cloudflare Access).
 *
 *   GET  /staff/setup                                   { needed, enabled }: does the first owner still need making?
 *   POST /staff/setup     { setupToken, name, email, password }   first owner; only while there are no staff
 *   POST /staff/sign-in   { email, password }           sets the HttpOnly staff cookie
 *   POST /staff/sign-out                                -> 204
 *   GET  /staff/me                                      { staff, permissions }
 *   POST /staff/me/password { currentPassword, newPassword }  signs out every other session
 *
 * Managing staff (owners only), mounted under /admin so it shares the admin checks:
 *
 *   GET  /admin/staff
 *   POST /admin/staff                 { email, name, role, password }   password is temporary: tell them, they change it
 *   POST /admin/staff/:id             { name?, role? }
 *   POST /admin/staff/:id/disable     signs them out everywhere
 *   POST /admin/staff/:id/enable
 *   POST /admin/staff/:id/password    { password }   signs them out everywhere
 */
import { Hono, type Context } from 'hono';
import { getCookie } from 'hono/cookie';
import { asc, eq } from 'drizzle-orm';
import { adminAuditLog, staffRoles, staffUsers, type StaffRole } from '@ffocws/db';
import type { AppEnv } from '../env';
import { getDb, type Db } from '../lib/db';
import { ApiError, badRequest } from '../lib/errors';
import { PASSWORD_MAX, parseEmail, parseString, readJson } from '../lib/validate';
import { hashPassword, verifyPassword } from '../lib/password';
import { newId, sha256Hex } from '../lib/tokens';
import {
  activeOwnerCount,
  checkStaffPassword,
  createFirstOwner,
  createStaffSession,
  permissionsOf,
  publicStaff,
  revokeAllStaffSessions,
  revokeStaffSession,
  setStaffPassword,
  staffCount,
  STAFF_PASSWORD_MIN,
  type StaffRow,
} from '../lib/staff';
import { assertSameOrigin, clearStaffCookie, requirePermission, requireStaff, setStaffCookie, STAFF_COOKIE } from '../middleware/staff';

function parseStaffPassword(value: unknown): string {
  if (typeof value !== 'string' || value.length < STAFF_PASSWORD_MIN) throw badRequest('password_too_short');
  if (value.length > PASSWORD_MAX) throw badRequest('password_too_long');
  return value;
}

function parseRole(value: unknown): StaffRole {
  if (typeof value !== 'string' || !(staffRoles as readonly string[]).includes(value)) throw badRequest('invalid_role');
  return value as StaffRole;
}

const me = (s: StaffRow) => ({ staff: publicStaff(s), permissions: permissionsOf(s.role) });

async function auditStaff(c: Context<AppEnv>, actorEmail: string, action: string, staffId: string, detail: Record<string, unknown> = {}) {
  await getDb(c.env.DB)
    .insert(adminAuditLog)
    .values({ adminEmail: actorEmail, action, targetType: 'staff', targetId: staffId, detail: JSON.stringify(detail), createdAt: new Date() });
}

/** Compares digests so the check takes the same time however much of the token is right. */
async function sameSecret(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([sha256Hex(a), sha256Hex(b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

// ---------------------------------------------------------------- sign-in

export const staffAuth = new Hono<AppEnv>();

staffAuth.get('/setup', async (c) => {
  const needed = (await staffCount(getDb(c.env.DB))) === 0;
  return c.json({ needed, enabled: needed && !!c.env.STAFF_SETUP_TOKEN });
});

staffAuth.post('/setup', async (c) => {
  assertSameOrigin(c);
  const body = await readJson(c);
  const expected = c.env.STAFF_SETUP_TOKEN;
  if (!expected) throw new ApiError(403, 'setup_disabled');
  if (typeof body.setupToken !== 'string' || !(await sameSecret(body.setupToken.trim(), expected))) {
    throw new ApiError(403, 'invalid_setup_token');
  }
  const email = parseEmail(body.email);
  const name = parseString(body.name, 'invalid_name', 80);
  const password = parseStaffPassword(body.password);
  const db = getDb(c.env.DB);
  const id = await createFirstOwner(c.env.DB, { email, name, password });
  if (!id) throw new ApiError(409, 'setup_done');
  await auditStaff(c, email, 'staff.setup_owner', id);
  const staff = (await db.query.staffUsers.findFirst({ where: eq(staffUsers.id, id) }))!;
  const { token } = await createStaffSession(db, id, c.req.header('User-Agent'));
  setStaffCookie(c, token);
  return c.json(me(staff), 201);
});

staffAuth.post('/sign-in', async (c) => {
  assertSameOrigin(c);
  const body = await readJson(c);
  const email = parseEmail(body.email);
  if (typeof body.password !== 'string' || !body.password || body.password.length > PASSWORD_MAX) {
    throw new ApiError(401, 'invalid_credentials');
  }
  const db = getDb(c.env.DB);
  const staff = await checkStaffPassword(db, email, body.password);
  const { token } = await createStaffSession(db, staff.id, c.req.header('User-Agent'));
  setStaffCookie(c, token);
  await auditStaff(c, staff.email, 'staff.sign_in', staff.id);
  return c.json(me(staff));
});

staffAuth.post('/sign-out', async (c) => {
  assertSameOrigin(c);
  const token = getCookie(c, STAFF_COOKIE);
  if (token) await revokeStaffSession(getDb(c.env.DB), token);
  clearStaffCookie(c);
  return c.body(null, 204);
});

staffAuth.get('/me', requireStaff, (c) => c.json(me(c.get('staff')!)));

staffAuth.post('/me/password', requireStaff, async (c) => {
  const staff = c.get('staff')!;
  const body = await readJson(c);
  if (typeof body.currentPassword !== 'string' || !(await verifyPassword(body.currentPassword, staff.passwordHash))) {
    throw new ApiError(403, 'wrong_password');
  }
  const db = getDb(c.env.DB);
  await setStaffPassword(db, staff.id, parseStaffPassword(body.newPassword));
  // Every session was just signed out; give this browser a fresh one.
  const { token } = await createStaffSession(db, staff.id, c.req.header('User-Agent'));
  setStaffCookie(c, token);
  await auditStaff(c, staff.email, 'staff.change_own_password', staff.id);
  return c.json({ ok: true });
});

// ---------------------------------------------------------------- managing staff (owners)

/** Mounted at /admin/staff; requireStaff has already run. */
export const staffManage = new Hono<AppEnv>();
staffManage.use('*', requirePermission('staff.manage'));

async function loadStaff(db: Db, id: string): Promise<StaffRow> {
  const s = await db.query.staffUsers.findFirst({ where: eq(staffUsers.id, id) });
  if (!s) throw new ApiError(404, 'not_found');
  return s;
}

/** Nobody may lock the team out: the last enabled owner can't be demoted or disabled. */
async function assertNotLastOwner(db: Db, target: StaffRow) {
  if (target.role === 'owner' && !target.disabledAt && (await activeOwnerCount(db)) <= 1) {
    throw new ApiError(409, 'last_owner');
  }
}

staffManage.get('/', async (c) => {
  const rows = await getDb(c.env.DB).select().from(staffUsers).orderBy(asc(staffUsers.createdAt));
  return c.json({ staff: rows.map(publicStaff) });
});

staffManage.post('/', async (c) => {
  const body = await readJson(c);
  const email = parseEmail(body.email);
  const name = parseString(body.name, 'invalid_name', 80);
  const role = parseRole(body.role);
  const password = parseStaffPassword(body.password);
  const db = getDb(c.env.DB);
  const row = await db
    .insert(staffUsers)
    .values({ id: newId(), email, name, role, passwordHash: await hashPassword(password), createdAt: new Date() })
    .onConflictDoNothing({ target: staffUsers.email })
    .returning()
    .get();
  if (!row) throw new ApiError(409, 'email_taken');
  await auditStaff(c, c.get('adminEmail')!, 'staff.add', row.id, { email, role });
  return c.json({ staff: publicStaff(row) }, 201);
});

staffManage.post('/:id', async (c) => {
  const db = getDb(c.env.DB);
  const target = await loadStaff(db, c.req.param('id'));
  const body = await readJson(c);
  const changes: Partial<Pick<StaffRow, 'name' | 'role'>> = {};
  if (body.name !== undefined) changes.name = parseString(body.name, 'invalid_name', 80);
  if (body.role !== undefined) changes.role = parseRole(body.role);
  if (changes.role && changes.role !== 'owner') await assertNotLastOwner(db, target);
  const updated = await db.update(staffUsers).set(changes).where(eq(staffUsers.id, target.id)).returning().get();
  await auditStaff(c, c.get('adminEmail')!, 'staff.update', target.id, { from: { name: target.name, role: target.role }, to: changes });
  return c.json({ staff: publicStaff(updated!) });
});

staffManage.post('/:id/disable', async (c) => {
  const db = getDb(c.env.DB);
  const target = await loadStaff(db, c.req.param('id'));
  if (target.id === c.get('staff')!.id) throw new ApiError(409, 'cannot_disable_self');
  await assertNotLastOwner(db, target);
  const updated = await db.update(staffUsers).set({ disabledAt: new Date() }).where(eq(staffUsers.id, target.id)).returning().get();
  await revokeAllStaffSessions(db, target.id);
  await auditStaff(c, c.get('adminEmail')!, 'staff.disable', target.id);
  return c.json({ staff: publicStaff(updated!) });
});

staffManage.post('/:id/enable', async (c) => {
  const db = getDb(c.env.DB);
  const target = await loadStaff(db, c.req.param('id'));
  const updated = await db
    .update(staffUsers)
    .set({ disabledAt: null, failedSignIns: 0, lockedUntil: null })
    .where(eq(staffUsers.id, target.id))
    .returning()
    .get();
  await auditStaff(c, c.get('adminEmail')!, 'staff.enable', target.id);
  return c.json({ staff: publicStaff(updated!) });
});

staffManage.post('/:id/password', async (c) => {
  const db = getDb(c.env.DB);
  const target = await loadStaff(db, c.req.param('id'));
  const body = await readJson(c);
  await setStaffPassword(db, target.id, parseStaffPassword(body.password));
  await auditStaff(c, c.get('adminEmail')!, 'staff.reset_password', target.id);
  return c.json({ ok: true });
});
