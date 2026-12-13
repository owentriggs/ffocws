/**
 * Customer API. Sign-in sessions can use every route; personal access tokens (iPhone Shortcut)
 * only the ones marked `allowPat`.
 *
 *   GET    /v1/me                    session or token
 *   PATCH  /v1/me                    { name?, language? }
 *   PUT    /v1/me/password           { currentPassword?, newPassword }  (signs out other sessions)
 *   GET    /v1/me/tokens             list personal access tokens
 *   POST   /v1/me/tokens             { name } -> the token, shown this once
 *   DELETE /v1/me/tokens/:id         revoke
 *   GET    /v1/devices               my docks
 *   POST   /v1/devices/pair          { deviceId, setupCode } pair a dock to this account; refused while paused
 *   GET    /v1/devices/:id
 *   PATCH  /v1/devices/:id           { name?, feedback?, firmwareVersion? } what the app read from the dock; refused while paused
 *   DELETE /v1/devices/:id           unpair (the app sends "forget" to the dock first)
 *   GET    /v1/sessions?limit=&before=   my focus sessions, newest first
 *   POST   /v1/sessions              { sessions: [...] } start/end focus sessions, session or token; refused while paused
 *
 * The dock side of pairing and sessions is docs/ble-protocol.md.
 */
import { Hono, type Context } from 'hono';
import { and, desc, eq, inArray, isNull, count, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { devices, focusSessions, personalAccessTokens, sessionEndReasons, users } from '@ffocws/db';
import { getMessages, isLanguage } from '@ffocws/i18n';
import type { AppEnv } from '../env';
import { getDb } from '../lib/db';
import { ApiError, badRequest } from '../lib/errors';
import { readJson, parseLanguage, parseNewPassword, parseOptionalName, parseString } from '../lib/validate';
import { hashPassword, verifyPassword } from '../lib/password';
import { newId, randomToken, sha256Hex, TOKEN_PREFIX } from '../lib/tokens';
import { publicUser, revokeAllSessions } from '../lib/accounts';
import { requireAuth, requireSyncAllowed } from '../middleware/auth';
import {
  customerDeviceView,
  parseDeviceId,
  parseFeedback,
  parseFirmwareVersion,
  parseSetupCode,
  pairDevice,
  unpairDevice,
  type DeviceRow,
} from '../lib/devices';
import { listSessions, parsePage } from '../lib/sessions';

export const v1 = new Hono<AppEnv>();

/** Active personal access tokens one account may hold. */
export const MAX_TOKENS = 20;

/** Smoke test that the shared i18n package works inside the Worker. */
v1.get('/hello', (c) => {
  const q = c.req.query('lang');
  const lang = isLanguage(q) ? q : 'en';
  return c.json({ lang, title: getMessages(lang).welcome.title });
});

// ---------------------------------------------------------------- account

v1.get('/me', requireAuth({ allowPat: true }), (c) => c.json({ user: publicUser(c.get('user')) }));

v1.patch('/me', requireAuth(), async (c) => {
  const body = await readJson(c);
  const language = parseLanguage(body.language);
  const name = parseOptionalName(body.name);
  if (!language && name === undefined) throw badRequest('nothing_to_update');
  const user = await getDb(c.env.DB)
    .update(users)
    .set({ ...(language && { language }), ...(name !== undefined && { name }) })
    .where(eq(users.id, c.get('user').id))
    .returning()
    .get();
  return c.json({ user: publicUser(user!) });
});

v1.put('/me/password', requireAuth(), async (c) => {
  const body = await readJson(c);
  const newPassword = parseNewPassword(body.newPassword);
  const user = c.get('user');
  if (user.passwordHash) {
    const current = typeof body.currentPassword === 'string' ? body.currentPassword.slice(0, 200) : '';
    if (!(await verifyPassword(current, user.passwordHash))) throw new ApiError(403, 'wrong_password');
  }
  const db = getDb(c.env.DB);
  await db.update(users).set({ passwordHash: await hashPassword(newPassword) }).where(eq(users.id, user.id));
  await revokeAllSessions(db, user.id, c.get('auth').id);
  return c.body(null, 204);
});

// ---------------------------------------------------------------- personal access tokens

const tokenView = (t: typeof personalAccessTokens.$inferSelect) => ({
  id: t.id,
  name: t.name,
  prefix: t.prefix,
  createdAt: t.createdAt.toISOString(),
  lastUsedAt: t.lastUsedAt?.toISOString() ?? null,
});

v1.get('/me/tokens', requireAuth(), async (c) => {
  const rows = await getDb(c.env.DB)
    .select()
    .from(personalAccessTokens)
    .where(and(eq(personalAccessTokens.userId, c.get('user').id), isNull(personalAccessTokens.revokedAt)))
    .orderBy(desc(personalAccessTokens.createdAt));
  return c.json({ tokens: rows.map(tokenView) });
});

v1.post('/me/tokens', requireAuth(), async (c) => {
  const body = await readJson(c);
  const name = parseString(body.name, 'invalid_name', 60);
  const db = getDb(c.env.DB);
  const userId = c.get('user').id;
  const active = await db
    .select({ n: count() })
    .from(personalAccessTokens)
    .where(and(eq(personalAccessTokens.userId, userId), isNull(personalAccessTokens.revokedAt)))
    .get();
  if ((active?.n ?? 0) >= MAX_TOKENS) throw new ApiError(409, 'too_many_tokens');

  const token = randomToken(TOKEN_PREFIX.pat);
  const row = await db
    .insert(personalAccessTokens)
    .values({
      id: newId(),
      userId,
      name,
      tokenHash: await sha256Hex(token),
      prefix: token.slice(0, TOKEN_PREFIX.pat.length + 4),
      createdAt: new Date(),
    })
    .returning()
    .get();
  // The only time the full token is ever shown; only its hash is stored.
  return c.json({ token, ...tokenView(row!) }, 201);
});

v1.delete('/me/tokens/:id', requireAuth(), async (c) => {
  const revoked = await getDb(c.env.DB)
    .update(personalAccessTokens)
    .set({ revokedAt: new Date() })
    .where(
      and(
        eq(personalAccessTokens.id, c.req.param('id')),
        eq(personalAccessTokens.userId, c.get('user').id),
        isNull(personalAccessTokens.revokedAt),
      ),
    )
    .returning({ id: personalAccessTokens.id });
  if (revoked.length === 0) throw new ApiError(404, 'not_found');
  return c.body(null, 204);
});

// ---------------------------------------------------------------- docks

v1.get('/devices', requireAuth(), async (c) => {
  const rows = await getDb(c.env.DB)
    .select()
    .from(devices)
    .where(eq(devices.userId, c.get('user').id))
    .orderBy(devices.pairedAt);
  return c.json({ devices: rows.map(customerDeviceView) });
});

/** See pairDevice (lib/devices.ts) for every answer. */
v1.post('/devices/pair', requireAuth(), requireSyncAllowed, async (c) => {
  const body = await readJson(c);
  const deviceId = parseDeviceId(body.deviceId);
  const code = parseSetupCode(body.setupCode);
  const { device, created } = await pairDevice(getDb(c.env.DB), c.get('user').id, deviceId, code);
  return c.json({ device: customerDeviceView(device) }, created ? 201 : 200);
});

/** One of my docks, or 404 (also for docks that exist but belong to someone else). */
async function myDevice(c: Context<AppEnv>): Promise<DeviceRow> {
  let id: string;
  try {
    id = parseDeviceId(c.req.param('id'));
  } catch {
    throw new ApiError(404, 'not_found');
  }
  const device = await getDb(c.env.DB).query.devices.findFirst({
    where: and(eq(devices.id, id), eq(devices.userId, c.get('user').id)),
  });
  if (!device) throw new ApiError(404, 'not_found');
  return device;
}

v1.get('/devices/:id', requireAuth(), async (c) => c.json({ device: customerDeviceView(await myDevice(c)) }));

/** The app reports what it read from the dock (Info) and the owner's name for it. Marks it seen. */
v1.patch('/devices/:id', requireAuth(), requireSyncAllowed, async (c) => {
  const device = await myDevice(c);
  const body = await readJson(c);
  const name = parseOptionalName(body.name);
  const feedback = body.feedback === undefined ? undefined : parseFeedback(body.feedback);
  const firmwareVersion = body.firmwareVersion === undefined ? undefined : parseFirmwareVersion(body.firmwareVersion);
  const updated = await getDb(c.env.DB)
    .update(devices)
    .set({
      ...(name !== undefined && { name }),
      ...(feedback && { feedback }),
      ...(firmwareVersion && { firmwareVersion }),
      lastSeenAt: new Date(),
    })
    .where(and(eq(devices.id, device.id), eq(devices.userId, c.get('user').id)))
    .returning()
    .get();
  if (!updated) throw new ApiError(404, 'not_found');
  return c.json({ device: customerDeviceView(updated) });
});

/** Unpair. Works while paused too, so a customer can always give a dock away. */
v1.delete('/devices/:id', requireAuth(), async (c) => {
  const device = await myDevice(c);
  await unpairDevice(getDb(c.env.DB), device.id);
  return c.body(null, 204);
});

// ---------------------------------------------------------------- focus sessions (sync)

const MAX_BATCH = 100;

v1.get('/sessions', requireAuth(), async (c) => {
  const page = parsePage({ limit: c.req.query('limit'), before: c.req.query('before') });
  return c.json(await listSessions(getDb(c.env.DB), { userId: c.get('user').id }, page));
});

function parseTime(value: unknown, code: string): Date {
  const d = typeof value === 'number' ? new Date(value) : typeof value === 'string' ? new Date(value) : null;
  if (!d || Number.isNaN(d.getTime())) throw badRequest(code);
  return d;
}

/**
 * Start and end focus sessions (docs/ble-protocol.md, "Focus sessions"). Upserts by the id the
 * phone made, so retries never duplicate:
 * - start: `{ id, startedAt, deviceId? }` when the dock reports placed;
 * - end:   the same id with `endedAt` and `endReason` when it reports lifted.
 * Once a session has ended, a late retry of its start does not reopen it. `deviceId` links the
 * session to one of the caller's docks; a dock that isn't paired to this account is ignored
 * (stored as null) so a queued session never gets stuck. A session id that belongs to another
 * account is left alone.
 */
v1.post('/sessions', requireAuth({ allowPat: true }), requireSyncAllowed, async (c) => {
  const body = await readJson(c);
  if (!Array.isArray(body.sessions) || body.sessions.length === 0 || body.sessions.length > MAX_BATCH) {
    throw badRequest('invalid_sessions');
  }
  const userId = c.get('user').id;
  const db = getDb(c.env.DB);
  const now = new Date();
  const parsed = (body.sessions as unknown[]).map((raw) => {
    if (!raw || typeof raw !== 'object') throw badRequest('invalid_sessions');
    const s = raw as Record<string, unknown>;
    const id = parseString(s.id, 'invalid_session_id', 64);
    const startedAt = parseTime(s.startedAt, 'invalid_started_at');
    const endedAt = s.endedAt == null ? null : parseTime(s.endedAt, 'invalid_ended_at');
    if (endedAt && endedAt < startedAt) throw badRequest('invalid_ended_at');
    const endReason = s.endReason == null ? null : s.endReason;
    if (endReason !== null && !(sessionEndReasons as readonly unknown[]).includes(endReason)) {
      throw badRequest('invalid_end_reason');
    }
    const deviceId = s.deviceId == null ? null : parseDeviceId(s.deviceId);
    return {
      id,
      userId,
      deviceId,
      startedAt,
      endedAt,
      durationSeconds: endedAt ? Math.round((endedAt.getTime() - startedAt.getTime()) / 1000) : null,
      endReason: endReason as (typeof sessionEndReasons)[number] | null,
      createdAt: now,
    };
  });
  // Only link docks this account owns now.
  const named = [...new Set(parsed.flatMap((r) => (r.deviceId ? [r.deviceId] : [])))];
  const owned = named.length
    ? new Set(
        (
          await db
            .select({ id: devices.id })
            .from(devices)
            .where(and(inArray(devices.id, named), eq(devices.userId, userId)))
        ).map((d) => d.id),
      )
    : new Set<string>();
  const rows = parsed.map((r) => ({ ...r, deviceId: r.deviceId && owned.has(r.deviceId) ? r.deviceId : null }));
  const statements: BatchItem<'sqlite'>[] = rows.map((r) =>
    db
      .insert(focusSessions)
      .values(r)
      .onConflictDoUpdate({
        target: focusSessions.id,
        set: {
          startedAt: sql`excluded.started_at`,
          deviceId: sql`coalesce(excluded.device_id, ${focusSessions.deviceId})`,
          endedAt: sql`coalesce(excluded.ended_at, ${focusSessions.endedAt})`,
          durationSeconds: sql`coalesce(excluded.duration_seconds, ${focusSessions.durationSeconds})`,
          endReason: sql`coalesce(excluded.end_reason, ${focusSessions.endReason})`,
        },
        setWhere: sql`${focusSessions.userId} = excluded.user_id`,
      }),
  );
  if (owned.size) {
    statements.push(db.update(devices).set({ lastSeenAt: now }).where(inArray(devices.id, [...owned])));
  }
  await db.batch(statements as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
  return c.json({ received: rows.length });
});
