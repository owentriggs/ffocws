/**
 * Admin API, behind Cloudflare Access (see lib/access.ts). Every change is written to admin_audit_log.
 *
 *   GET  /admin/users?q=&status=&limit=     find customers
 *   GET  /admin/users/:id
 *   POST /admin/users/:id/pause    { reason? }   can sign in; syncing and the dock off; data kept
 *   POST /admin/users/:id/suspend  { reason? }   sign-in blocked, signed out everywhere
 *   POST /admin/users/:id/resume                  back to active (from paused, suspended or pending deletion)
 *   POST /admin/users/:id/delete   { reason?, immediate? }   30-day grace, or now with immediate: true
 *   POST /admin/users/:id/password-help           emails the customer a reset link in their language
 */
import { Hono, type Context } from 'hono';
import { and, count, desc, eq, isNull, like } from 'drizzle-orm';
import {
  accountStatuses,
  adminAuditLog,
  devices,
  firmwareReleases,
  focusSessions,
  personalAccessTokens,
  users,
} from '@ffocws/db';
import type { AppEnv, UserRow } from '../env';
import { getDb } from '../lib/db';
import { ApiError, badRequest } from '../lib/errors';
import { verifyAccessJwt } from '../lib/access';
import { deleteUserNow, sendEmailLink, setStatus } from '../lib/accounts';

export const admin = new Hono<AppEnv>();

admin.use('*', async (c, next) => {
  const token = c.req.header('Cf-Access-Jwt-Assertion');
  if (!c.env.ACCESS_TEAM_DOMAIN || !c.env.ACCESS_AUD || !token) {
    return c.json({ error: 'admin_access_required' }, 401);
  }
  const email = await verifyAccessJwt(token, c.env.ACCESS_TEAM_DOMAIN, c.env.ACCESS_AUD);
  if (!email) return c.json({ error: 'admin_access_required' }, 401);
  c.set('adminEmail', email);
  await next();
});

admin.get('/devices', async (c) => {
  const db = getDb(c.env.DB);
  const rows = await db.select().from(devices).orderBy(desc(devices.flashedAt)).limit(100);
  return c.json({ devices: rows });
});

admin.get('/firmware', async (c) => {
  const db = getDb(c.env.DB);
  const rows = await db.select().from(firmwareReleases).orderBy(desc(firmwareReleases.createdAt)).limit(50);
  return c.json({ releases: rows });
});

// ---------------------------------------------------------------- customers

const adminUserView = (u: UserRow) => ({
  id: u.id,
  email: u.email,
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

admin.get('/users', async (c) => {
  const q = c.req.query('q')?.trim().toLowerCase();
  const status = c.req.query('status');
  const limit = Math.min(Math.max(Number(c.req.query('limit')) || 50, 1), 200);
  if (status && !(accountStatuses as readonly string[]).includes(status)) throw badRequest('invalid_status');
  const conds = [
    q ? like(users.email, `%${q}%`) : undefined,
    status ? eq(users.status, status as UserRow['status']) : undefined,
  ].filter((x) => x !== undefined);
  const rows = await getDb(c.env.DB)
    .select()
    .from(users)
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(users.createdAt))
    .limit(limit);
  return c.json({ users: rows.map(adminUserView) });
});

async function loadUser(c: Context<AppEnv>): Promise<UserRow> {
  const user = await getDb(c.env.DB).query.users.findFirst({ where: eq(users.id, c.req.param('id')!) });
  if (!user) throw new ApiError(404, 'not_found');
  return user;
}

admin.get('/users/:id', async (c) => {
  const user = await loadUser(c);
  const db = getDb(c.env.DB);
  const [tokens, sessions] = await Promise.all([
    db
      .select({ n: count() })
      .from(personalAccessTokens)
      .where(and(eq(personalAccessTokens.userId, user.id), isNull(personalAccessTokens.revokedAt)))
      .get(),
    db.select({ n: count() }).from(focusSessions).where(eq(focusSessions.userId, user.id)).get(),
  ]);
  return c.json({ user: adminUserView(user), counts: { tokens: tokens?.n ?? 0, focusSessions: sessions?.n ?? 0 } });
});

async function audit(c: Context<AppEnv>, action: string, userId: string, detail: Record<string, unknown> = {}) {
  await getDb(c.env.DB)
    .insert(adminAuditLog)
    .values({
      adminEmail: c.get('adminEmail')!,
      action,
      targetType: 'user',
      targetId: userId,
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

for (const [action, rule] of Object.entries(transitions)) {
  admin.post(`/users/:id/${action}`, async (c) => {
    const user = await loadUser(c);
    if (!(rule.from as readonly string[]).includes(user.status)) {
      throw new ApiError(409, 'invalid_transition', `cannot ${action} an account that is ${user.status}`);
    }
    const reason = action === 'resume' ? null : reasonOf(await optionalBody(c));
    const updated = await setStatus(getDb(c.env.DB), user.id, rule.to, reason);
    await audit(c, `user.${action}`, user.id, { from: user.status, to: rule.to, reason });
    return c.json({ user: adminUserView(updated!) });
  });
}

admin.post('/users/:id/delete', async (c) => {
  const user = await loadUser(c);
  const body = await optionalBody(c);
  const reason = reasonOf(body);
  const db = getDb(c.env.DB);
  if (body.immediate === true) {
    await deleteUserNow(db, user.id);
    await audit(c, 'user.delete_now', user.id, { from: user.status, email: user.email, reason });
    return c.json({ deleted: true });
  }
  if (user.status === 'pending_deletion') throw new ApiError(409, 'invalid_transition', 'already pending deletion');
  const updated = await setStatus(db, user.id, 'pending_deletion', reason);
  await audit(c, 'user.delete', user.id, { from: user.status, reason, deletionScheduledAt: updated!.deletionScheduledAt });
  return c.json({ user: adminUserView(updated!) });
});

admin.post('/users/:id/password-help', async (c) => {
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
