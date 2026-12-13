/**
 * Staff accounts for the admin site: roles and what they allow, sign-in, and sessions.
 * Staff are a separate table from customers, with their own cookie and their own sessions.
 *
 * Sessions end after 12 hours without use, and after 7 days whatever happens, so a forgotten
 * laptop doesn't stay signed in to the admin for long.
 */
import { and, count, eq, gt, isNull } from 'drizzle-orm';
import { staffSessions, staffUsers, type StaffRole } from '@ffocws/db';
import type { Db } from './db';
import { ApiError } from './errors';
import { hashPassword, verifyPassword } from './password';
import { newId, randomToken, sha256Hex, TOKEN_PREFIX } from './tokens';

export type { StaffRow } from '../env';
import type { StaffRow } from '../env';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
export const STAFF_IDLE_MS = 12 * HOUR;
export const STAFF_MAX_AGE_MS = 7 * 24 * HOUR;
/** Wrong passwords in a row before the account is locked, and for how long. */
export const STAFF_MAX_FAILURES = 5;
export const STAFF_LOCK_MS = 15 * MINUTE;
/** Only write last-used times this often, to save D1 writes. */
const TOUCH_EVERY_MS = 5 * MINUTE;
/** Staff passwords are longer than customers' (they reach every customer's account). */
export const STAFF_PASSWORD_MIN = 12;

// ---------------------------------------------------------------- roles

/**
 * Every check the API makes. Matches the admin design's "What each role can do":
 *   Owner    everything, including settings, staff and deleting accounts now.
 *   Admin    customers and devices: pause, suspend, delete after 30 days, flash boards.
 *   Support  view customers, send reset links, pause and resume. No suspend or delete.
 *   Bench    flash boards and see Devices only.
 * Firmware releases are readable by everyone who can flash (the Flash page picks a release).
 */
export const permissions = [
  'customers.view',
  'customers.pause', // pause, and resume a paused account
  'customers.password_help',
  'customers.suspend', // suspend, and resume a suspended account
  'customers.delete', // schedule deletion (30 days), and cancel it
  'customers.delete_now',
  'devices.view',
  'devices.flash', // register a flashed board, new setup code
  'devices.unpair', // release a dock from its customer
  'firmware.view',
  'staff.manage',
] as const;
export type Permission = (typeof permissions)[number];

const ROLE_PERMISSIONS: Record<StaffRole, readonly Permission[]> = {
  owner: permissions,
  admin: [
    'customers.view',
    'customers.pause',
    'customers.password_help',
    'customers.suspend',
    'customers.delete',
    'devices.view',
    'devices.flash',
    'devices.unpair',
    'firmware.view',
  ],
  support: ['customers.view', 'customers.pause', 'customers.password_help'],
  bench: ['devices.view', 'devices.flash', 'firmware.view'],
};

export const permissionsOf = (role: StaffRole): readonly Permission[] => ROLE_PERMISSIONS[role];
export const can = (role: StaffRole, p: Permission) => ROLE_PERMISSIONS[role].includes(p);

export function publicStaff(s: StaffRow) {
  return {
    id: s.id,
    email: s.email,
    name: s.name,
    role: s.role,
    disabled: s.disabledAt !== null,
    lastActiveAt: s.lastActiveAt?.toISOString() ?? null,
    createdAt: s.createdAt.toISOString(),
  };
}

// ---------------------------------------------------------------- accounts

export async function staffCount(db: Db): Promise<number> {
  const row = await db.select({ n: count() }).from(staffUsers).get();
  return row?.n ?? 0;
}

export async function activeOwnerCount(db: Db): Promise<number> {
  const row = await db
    .select({ n: count() })
    .from(staffUsers)
    .where(and(eq(staffUsers.role, 'owner'), isNull(staffUsers.disabledAt)))
    .get();
  return row?.n ?? 0;
}

/**
 * The first owner. Atomic: the insert only happens while the table is empty, so two people
 * racing through setup can't both become owner. Returns null when someone already exists.
 */
export async function createFirstOwner(
  d1: D1Database,
  input: { email: string; name: string; password: string },
): Promise<string | null> {
  const id = newId();
  const hash = await hashPassword(input.password);
  const res = await d1
    .prepare(
      `insert into staff_users (id, email, name, role, password_hash, failed_sign_ins, last_active_at, created_at)
       select ?, ?, ?, 'owner', ?, 0, ?, ? where not exists (select 1 from staff_users)`,
    )
    .bind(id, input.email, input.name, hash, Date.now(), Date.now())
    .run();
  return res.meta.changes === 1 ? id : null;
}

/** Hash of a password nobody has, so unknown emails take as long to refuse as wrong passwords. */
let dummyHash: Promise<string> | undefined;

/**
 * Check an email and password. Wrong passwords count towards a 15-minute lock; the answer is
 * the same `invalid_credentials` for an unknown email, a wrong password and a disabled account,
 * so the sign-in form can't be used to find out who is staff.
 */
export async function checkStaffPassword(db: Db, email: string, password: string): Promise<StaffRow> {
  const staff = await db.query.staffUsers.findFirst({ where: eq(staffUsers.email, email) });
  const now = new Date();
  if (!staff) {
    await verifyPassword(password, await (dummyHash ??= hashPassword(crypto.randomUUID())));
    throw new ApiError(401, 'invalid_credentials');
  }
  if (staff.lockedUntil && staff.lockedUntil > now) throw new ApiError(429, 'too_many_attempts');

  const ok = await verifyPassword(password, staff.passwordHash);
  if (!ok) {
    const failures = staff.failedSignIns + 1;
    const lock = failures >= STAFF_MAX_FAILURES;
    await db
      .update(staffUsers)
      .set({ failedSignIns: lock ? 0 : failures, lockedUntil: lock ? new Date(now.getTime() + STAFF_LOCK_MS) : null })
      .where(eq(staffUsers.id, staff.id));
    throw new ApiError(lock ? 429 : 401, lock ? 'too_many_attempts' : 'invalid_credentials');
  }
  if (staff.disabledAt) throw new ApiError(401, 'invalid_credentials');

  await db
    .update(staffUsers)
    .set({ failedSignIns: 0, lockedUntil: null, lastActiveAt: now })
    .where(eq(staffUsers.id, staff.id));
  return { ...staff, failedSignIns: 0, lockedUntil: null, lastActiveAt: now };
}

// ---------------------------------------------------------------- sessions

export async function createStaffSession(db: Db, staffId: string, userAgent?: string | null) {
  const token = randomToken(TOKEN_PREFIX.staff);
  const now = new Date();
  await db.insert(staffSessions).values({
    id: await sha256Hex(token),
    staffId,
    expiresAt: new Date(now.getTime() + STAFF_IDLE_MS),
    lastUsedAt: now,
    userAgent: userAgent?.slice(0, 200) ?? null,
    createdAt: now,
  });
  return { token };
}

export async function revokeStaffSession(db: Db, token: string) {
  await db.delete(staffSessions).where(eq(staffSessions.id, await sha256Hex(token)));
}

export async function revokeAllStaffSessions(db: Db, staffId: string) {
  await db.delete(staffSessions).where(eq(staffSessions.staffId, staffId));
}

/** The staff member behind a session token, or null if it's unknown, expired or their access was removed. */
export async function resolveStaffSession(db: Db, token: string): Promise<StaffRow | null> {
  if (!token.startsWith(TOKEN_PREFIX.staff)) return null;
  const now = new Date();
  const hash = await sha256Hex(token);
  const row = await db
    .select({ session: staffSessions, staff: staffUsers })
    .from(staffSessions)
    .innerJoin(staffUsers, eq(staffUsers.id, staffSessions.staffId))
    .where(and(eq(staffSessions.id, hash), gt(staffSessions.expiresAt, now)))
    .get();
  if (!row) return null;
  if (row.staff.disabledAt || now.getTime() - row.session.createdAt.getTime() > STAFF_MAX_AGE_MS) {
    await db.delete(staffSessions).where(eq(staffSessions.id, hash));
    return null;
  }
  if (now.getTime() - row.session.lastUsedAt.getTime() > TOUCH_EVERY_MS) {
    await db
      .update(staffSessions)
      .set({ lastUsedAt: now, expiresAt: new Date(now.getTime() + STAFF_IDLE_MS) })
      .where(eq(staffSessions.id, hash));
    await db.update(staffUsers).set({ lastActiveAt: now }).where(eq(staffUsers.id, row.staff.id));
  }
  return row.staff;
}

export async function setStaffPassword(db: Db, staffId: string, password: string) {
  await db
    .update(staffUsers)
    .set({ passwordHash: await hashPassword(password), failedSignIns: 0, lockedUntil: null })
    .where(eq(staffUsers.id, staffId));
  await revokeAllStaffSessions(db, staffId);
}
