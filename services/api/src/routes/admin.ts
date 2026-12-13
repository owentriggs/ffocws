/**
 * Admin API, for signed-in staff (routes/staff.ts). Each route checks the staff member's role
 * (lib/staff.ts has the table). Every change is written to admin_audit_log.
 *
 *   GET  /admin/users?q=&status=&limit=     find customers by email or name; statusCounts for the filter tabs
 *   GET  /admin/users/:id                    account, counts, docks, recent focus sessions
 *   GET  /admin/users/:id/sessions?limit=&before=
 *   POST /admin/users/:id/pause    { reason? }   can sign in; syncing and the dock off; data kept
 *   POST /admin/users/:id/suspend  { reason? }   sign-in blocked, signed out everywhere
 *   POST /admin/users/:id/resume                  back to active (from paused, suspended or pending deletion)
 *   POST /admin/users/:id/delete   { reason?, immediate? }   30-day grace, or now with immediate: true
 *   POST /admin/users/:id/password-help           emails the customer a reset link in their language
 *
 *   GET  /admin/devices?q=&paired=&limit=    boards, newest flashed first; counts for the filter tabs
 *   POST /admin/devices  { deviceId, feedback, firmwareVersion, board? }   register after flashing -> setupCode (shown once)
 *   GET  /admin/devices/:id                  board, owner, recent focus sessions
 *   POST /admin/devices/:id/setup-code       new setup code (shown once); send it to the board with pair=
 *   POST /admin/devices/:id/unpair { reason? }   release it from its owner
 *   GET  /admin/firmware
 *   /admin/staff/...                              managing staff (owners only, routes/staff.ts)
 */
import { Hono, type Context } from 'hono';
import { and, count, desc, eq, isNotNull, isNull, like, or, sql } from 'drizzle-orm';
import {
  accountStatuses,
  adminAuditLog,
  devices,
  firmwareReleases,
  personalAccessTokens,
  users,
} from '@ffocws/db';
import type { AppEnv, UserRow } from '../env';
import { getDb } from '../lib/db';
import { ApiError, badRequest } from '../lib/errors';
import { deleteUserNow, sendEmailLink, setStatus } from '../lib/accounts';
import {
  formatMac,
  generateSetupCode,
  hashSetupCode,
  parseBoard,
  parseDeviceId,
  parseFeedback,
  parseFirmwareVersion,
  unpairDevice,
  type DeviceRow,
} from '../lib/devices';
import { listSessions, parsePage, sessionTotals } from '../lib/sessions';
import { readJson } from '../lib/validate';
import type { Permission } from '../lib/staff';
import { assertCan, requirePermission, requireStaff } from '../middleware/staff';
import { staffManage } from './staff';

export const admin = new Hono<AppEnv>();

admin.use('*', requireStaff);
admin.route('/staff', staffManage);

admin.get('/firmware', requirePermission('firmware.view'), async (c) => {
  const db = getDb(c.env.DB);
  const rows = await db.select().from(firmwareReleases).orderBy(desc(firmwareReleases.createdAt)).limit(50);
  return c.json({ releases: rows });
});

// ---------------------------------------------------------------- customers

const adminUserView = (u: UserRow) => ({
  id: u.id,
  email: u.email,
  name: u.name,
  language: u.language,
  status: u.status,
  statusReason: u.statusReason,
  statusChangedAt: u.statusChangedAt?.toISOString() ?? null,
  deletionScheduledAt: u.deletionScheduledAt?.toISOString() ?? null,
  hasPassword: u.passwordHash !== null,
  emailVerifiedAt: u.emailVerifiedAt?.toISOString() ?? null,
  lastSeenAt: u.lastSeenAt?.toISOString() ?? null,
  createdAt: u.createdAt.toISOString(),
});

admin.use('/users/*', requirePermission('customers.view'));
admin.use('/users', requirePermission('customers.view'));

admin.get('/users', async (c) => {
  const q = c.req.query('q')?.trim().toLowerCase();
  const status = c.req.query('status');
  const limit = Math.min(Math.max(Number(c.req.query('limit')) || 50, 1), 200);
  if (status && !(accountStatuses as readonly string[]).includes(status)) throw badRequest('invalid_status');
  const db = getDb(c.env.DB);
  const search = q ? or(like(users.email, `%${q}%`), like(sql`lower(${users.name})`, `%${q}%`)) : undefined;
  const conds = [search, status ? eq(users.status, status as UserRow['status']) : undefined].filter((x) => x !== undefined);
  const [rows, byStatus] = await Promise.all([
    db
      .select()
      .from(users)
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(desc(users.createdAt))
      .limit(limit),
    // Counts for the status tabs follow the search but not the status filter.
    db.select({ status: users.status, n: count() }).from(users).where(search).groupBy(users.status),
  ]);
  const statusCounts = Object.fromEntries(accountStatuses.map((st) => [st, 0])) as Record<UserRow['status'], number> & {
    all: number;
  };
  statusCounts.all = 0;
  for (const r of byStatus) {
    statusCounts[r.status] = r.n;
    statusCounts.all += r.n;
  }
  return c.json({ users: rows.map(adminUserView), statusCounts });
});

async function loadUser(c: Context<AppEnv>): Promise<UserRow> {
  const user = await getDb(c.env.DB).query.users.findFirst({ where: eq(users.id, c.req.param('id')!) });
  if (!user) throw new ApiError(404, 'not_found');
  return user;
}

admin.get('/users/:id', async (c) => {
  const user = await loadUser(c);
  const db = getDb(c.env.DB);
  const [tokens, totals, owned, recent] = await Promise.all([
    db
      .select({ n: count() })
      .from(personalAccessTokens)
      .where(and(eq(personalAccessTokens.userId, user.id), isNull(personalAccessTokens.revokedAt)))
      .get(),
    sessionTotals(db, { userId: user.id }),
    db.select().from(devices).where(eq(devices.userId, user.id)).orderBy(devices.pairedAt),
    listSessions(db, { userId: user.id }, { limit: 20 }),
  ]);
  return c.json({
    user: adminUserView(user),
    counts: { tokens: tokens?.n ?? 0, focusSessions: totals.count, devices: owned.length },
    focus: { totalSeconds: totals.focusSeconds, lastStartedAt: totals.lastStartedAt },
    devices: owned.map((d) => adminDeviceView(d, null)),
    recentSessions: recent.sessions,
  });
});

admin.get('/users/:id/sessions', async (c) => {
  const user = await loadUser(c);
  const page = parsePage({ limit: c.req.query('limit'), before: c.req.query('before') });
  return c.json(await listSessions(getDb(c.env.DB), { userId: user.id }, page));
});

async function audit(
  c: Context<AppEnv>,
  action: string,
  targetId: string,
  detail: Record<string, unknown> = {},
  targetType: 'user' | 'device' = 'user',
) {
  await getDb(c.env.DB)
    .insert(adminAuditLog)
    .values({
      adminEmail: c.get('adminEmail')!,
      action,
      targetType,
      targetId,
      detail: JSON.stringify(detail),
      createdAt: new Date(),
    });
}

async function optionalBody(c: Context<AppEnv>): Promise<Record<string, unknown>> {
  const text = await c.req.text();
  if (!text) return {};
  try {
    const v: unknown = JSON.parse(text);
    if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch {
    /* fall through */
  }
  throw badRequest('invalid_json');
}

const reasonOf = (body: Record<string, unknown>) =>
  typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim().slice(0, 500) : null;

/** Which states each action may start from. */
const transitions = {
  pause: { from: ['active'], to: 'paused' },
  suspend: { from: ['active', 'paused'], to: 'suspended' },
  resume: { from: ['paused', 'suspended', 'pending_deletion'], to: 'active' },
} as const;

/**
 * Who may take each action. Resuming needs the permission that matches what is being undone,
 * so Support can resume a paused account but not a suspended one.
 */
function permissionFor(action: keyof typeof transitions, from: UserRow['status']): Permission {
  if (action === 'pause') return 'customers.pause';
  if (action === 'suspend') return 'customers.suspend';
  if (from === 'suspended') return 'customers.suspend';
  if (from === 'pending_deletion') return 'customers.delete';
  return 'customers.pause';
}

for (const [action, rule] of Object.entries(transitions)) {
  admin.post(`/users/:id/${action}`, async (c) => {
    if (action !== 'resume') assertCan(c, permissionFor(action as keyof typeof transitions, 'active'));
    const user = await loadUser(c);
    assertCan(c, permissionFor(action as keyof typeof transitions, user.status));
    if (!(rule.from as readonly string[]).includes(user.status)) {
      throw new ApiError(409, 'invalid_transition', `cannot ${action} an account that is ${user.status}`);
    }
    const reason = action === 'resume' ? null : reasonOf(await optionalBody(c));
    const updated = await setStatus(getDb(c.env.DB), user.id, rule.to, reason);
    await audit(c, `user.${action}`, user.id, { from: user.status, to: rule.to, reason });
    return c.json({ user: adminUserView(updated!) });
  });
}

admin.post('/users/:id/delete', requirePermission('customers.delete'), async (c) => {
  const user = await loadUser(c);
  const body = await optionalBody(c);
  const reason = reasonOf(body);
  const db = getDb(c.env.DB);
  if (body.immediate === true) {
    assertCan(c, 'customers.delete_now');
    await deleteUserNow(db, user.id);
    await audit(c, 'user.delete_now', user.id, { from: user.status, email: user.email, reason });
    return c.json({ deleted: true });
  }
  if (user.status === 'pending_deletion') throw new ApiError(409, 'invalid_transition', 'already pending deletion');
  const updated = await setStatus(db, user.id, 'pending_deletion', reason);
  await audit(c, 'user.delete', user.id, { from: user.status, reason, deletionScheduledAt: updated!.deletionScheduledAt });
  return c.json({ user: adminUserView(updated!) });
});

admin.post('/users/:id/password-help', requirePermission('customers.password_help'), async (c) => {
  const user = await loadUser(c);
  if (user.status === 'suspended' || user.status === 'pending_deletion') {
    throw new ApiError(409, 'invalid_transition', `account is ${user.status}`);
  }
  const sent = await sendEmailLink(c.env, getDb(c.env.DB), {
    purpose: 'password_reset',
    email: user.email,
    userId: user.id,
    language: user.language,
  });
  if (!sent) throw new ApiError(429, 'email_throttled');
  await audit(c, 'user.password_help', user.id);
  return c.json({ sent: true });
});

// ---------------------------------------------------------------- docks

type Owner = { id: string; email: string; name: string | null };

/** `owner` is null when the caller already knows it (customer detail) or the dock is unpaired. */
const adminDeviceView = (d: DeviceRow, owner: Owner | null, now = new Date()) => ({
  id: d.id,
  mac: formatMac(d.id),
  board: d.board,
  feedback: d.feedback,
  firmwareVersion: d.firmwareVersion,
  name: d.name,
  userId: d.userId,
  owner,
  pairedAt: d.pairedAt?.toISOString() ?? null,
  lastSeenAt: d.lastSeenAt?.toISOString() ?? null,
  setupCodeSetAt: d.setupCodeSetAt.toISOString(),
  pairingLocked: !!d.pairLockedUntil && d.pairLockedUntil > now,
  flashedBy: d.flashedBy,
  flashedAt: d.flashedAt.toISOString(),
  createdAt: d.createdAt.toISOString(),
});

const deviceWithOwner = {
  device: devices,
  owner: { id: users.id, email: users.email, name: users.name },
};

admin.get('/devices', requirePermission('devices.view'), async (c) => {
  const q = c.req.query('q')?.trim().toLowerCase();
  const paired = c.req.query('paired');
  if (paired && paired !== 'true' && paired !== 'false') throw badRequest('invalid_paired');
  const limit = Math.min(Math.max(Number(c.req.query('limit')) || 100, 1), 500);
  const db = getDb(c.env.DB);
  const search = q
    ? or(
        like(devices.id, `%${q.replace(/[:-]/g, '')}%`),
        like(devices.firmwareVersion, `%${q}%`),
        like(devices.flashedBy, `%${q}%`),
        like(users.email, `%${q}%`),
        like(sql`lower(${devices.name})`, `%${q}%`),
      )
    : undefined;
  const pairedCond = paired === 'true' ? isNotNull(devices.userId) : paired === 'false' ? isNull(devices.userId) : undefined;
  const conds = [search, pairedCond].filter((x) => x !== undefined);
  const [rows, tally] = await Promise.all([
    db
      .select(deviceWithOwner)
      .from(devices)
      .leftJoin(users, eq(users.id, devices.userId))
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(desc(devices.flashedAt))
      .limit(limit),
    db
      .select({ all: count(), paired: count(devices.userId) })
      .from(devices)
      .leftJoin(users, eq(users.id, devices.userId))
      .where(search)
      .get(),
  ]);
  const now = new Date();
  return c.json({
    devices: rows.map((r) => adminDeviceView(r.device, r.owner?.id ? r.owner : null, now)),
    counts: { all: tally?.all ?? 0, paired: tally?.paired ?? 0, unpaired: (tally?.all ?? 0) - (tally?.paired ?? 0) },
  });
});

/**
 * Register a board right after flashing. `deviceId` is the `id=` from the firmware's `info`
 * line. Always issues a new setup code (returned this once): admin sends it to the board with
 * `pair=NNNNNN`. Registering a board again (re-flash) keeps its owner and history.
 */
admin.post('/devices', requirePermission('devices.flash'), async (c) => {
  const body = await readJson(c);
  const id = parseDeviceId(body.deviceId);
  const feedback = parseFeedback(body.feedback);
  const firmwareVersion = parseFirmwareVersion(body.firmwareVersion);
  const board = parseBoard(body.board);
  const setupCode = generateSetupCode();
  const setupCodeHash = await hashSetupCode(id, setupCode);
  const now = new Date();
  const db = getDb(c.env.DB);
  const existing = await db.query.devices.findFirst({ where: eq(devices.id, id) });
  const values = {
    board,
    feedback,
    firmwareVersion,
    setupCodeHash,
    setupCodeSetAt: now,
    failedPairAttempts: 0,
    pairLockedUntil: null,
    flashedBy: c.get('adminEmail')!,
    flashedAt: now,
  };
  const row = await db
    .insert(devices)
    .values({ id, ...values, createdAt: now })
    .onConflictDoUpdate({ target: devices.id, set: values })
    .returning()
    .get();
  await audit(c, existing ? 'device.reflash' : 'device.register', id, { board, feedback, firmwareVersion }, 'device');
  return c.json({ device: adminDeviceView(row!, await ownerOf(c, row!), now), setupCode }, existing ? 200 : 201);
});

async function ownerOf(c: Context<AppEnv>, d: DeviceRow): Promise<Owner | null> {
  if (!d.userId) return null;
  const u = await getDb(c.env.DB)
    .select({ id: users.id, email: users.email, name: users.name })
    .from(users)
    .where(eq(users.id, d.userId))
    .get();
  return u ?? null;
}

async function loadDevice(c: Context<AppEnv>) {
  let id: string;
  try {
    id = parseDeviceId(c.req.param('id'));
  } catch {
    throw new ApiError(404, 'not_found');
  }
  const row = await getDb(c.env.DB)
    .select(deviceWithOwner)
    .from(devices)
    .leftJoin(users, eq(users.id, devices.userId))
    .where(eq(devices.id, id))
    .get();
  if (!row) throw new ApiError(404, 'not_found');
  return { device: row.device, owner: row.owner?.id ? (row.owner as Owner) : null };
}

admin.get('/devices/:id', requirePermission('devices.view'), async (c) => {
  const { device, owner } = await loadDevice(c);
  const db = getDb(c.env.DB);
  const [totals, recent] = await Promise.all([
    sessionTotals(db, { deviceId: device.id }),
    listSessions(db, { deviceId: device.id }, { limit: 20 }),
  ]);
  return c.json({
    device: adminDeviceView(device, owner),
    counts: { focusSessions: totals.count },
    focus: { totalSeconds: totals.focusSeconds, lastStartedAt: totals.lastStartedAt },
    recentSessions: recent.sessions,
  });
});

/** A new code for a lost sticker. Shown once; the board must be connected to set it with pair=. */
admin.post('/devices/:id/setup-code', requirePermission('devices.flash'), async (c) => {
  const { device, owner } = await loadDevice(c);
  const setupCode = generateSetupCode();
  const now = new Date();
  const row = await getDb(c.env.DB)
    .update(devices)
    .set({ setupCodeHash: await hashSetupCode(device.id, setupCode), setupCodeSetAt: now, failedPairAttempts: 0, pairLockedUntil: null })
    .where(eq(devices.id, device.id))
    .returning()
    .get();
  await audit(c, 'device.setup_code', device.id, {}, 'device');
  return c.json({ device: adminDeviceView(row!, owner, now), setupCode });
});

admin.post('/devices/:id/unpair', requirePermission('devices.unpair'), async (c) => {
  const { device, owner } = await loadDevice(c);
  if (!device.userId) throw new ApiError(409, 'not_paired');
  const reason = reasonOf(await optionalBody(c));
  const row = await unpairDevice(getDb(c.env.DB), device.id);
  await audit(c, 'device.unpair', device.id, { from: owner?.email ?? device.userId, reason }, 'device');
  return c.json({ device: adminDeviceView(row!, null) });
});
