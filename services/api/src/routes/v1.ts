/**
 * Customer API. Sign-in sessions can use every route; personal access tokens (iPhone Shortcut)
 * only the ones marked `allowPat`.
 *
 *   GET    /v1/me                    session or token
 *   PATCH  /v1/me                    { language }
 *   PUT    /v1/me/password           { currentPassword?, newPassword }  (signs out other sessions)
 *   GET    /v1/me/tokens             list personal access tokens
 *   POST   /v1/me/tokens             { name } -> the token, shown this once
 *   DELETE /v1/me/tokens/:id         revoke
 *   POST   /v1/sessions              { sessions: [...] } focus sessions, session or token; refused while paused
 */
import { Hono } from 'hono';
import { and, desc, eq, isNull, count, sql } from 'drizzle-orm';
import { focusSessions, personalAccessTokens, sessionEndReasons, users } from '@ffocws/db';
import { getMessages, isLanguage } from '@ffocws/i18n';
import type { AppEnv } from '../env';
import { getDb } from '../lib/db';
import { ApiError, badRequest } from '../lib/errors';
import { readJson, parseLanguage, parseNewPassword, parseString } from '../lib/validate';
import { hashPassword, verifyPassword } from '../lib/password';
import { newId, randomToken, sha256Hex, TOKEN_PREFIX } from '../lib/tokens';
import { publicUser, revokeAllSessions } from '../lib/accounts';
import { requireAuth, requireSyncAllowed } from '../middleware/auth';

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
  if (!language) throw badRequest('nothing_to_update');
  const user = await getDb(c.env.DB)
    .update(users)
    .set({ language })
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

// ---------------------------------------------------------------- focus sessions (sync)

const MAX_BATCH = 100;

function parseTime(value: unknown, code: string): Date {
  const d = typeof value === 'number' ? new Date(value) : typeof value === 'string' ? new Date(value) : null;
  if (!d || Number.isNaN(d.getTime())) throw badRequest(code);
  return d;
}

/**
 * Upsert focus sessions by the id the phone made, so retries never duplicate.
 * A session id that belongs to another account is left alone.
 */
v1.post('/sessions', requireAuth({ allowPat: true }), requireSyncAllowed, async (c) => {
  const body = await readJson(c);
  if (!Array.isArray(body.sessions) || body.sessions.length === 0 || body.sessions.length > MAX_BATCH) {
    throw badRequest('invalid_sessions');
  }
  const userId = c.get('user').id;
  const now = new Date();
  const rows = body.sessions.map((raw: unknown) => {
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
    return {
      id,
      userId,
      dockId: null, // Set once dock pairing is built.
      startedAt,
      endedAt,
      durationSeconds: endedAt ? Math.round((endedAt.getTime() - startedAt.getTime()) / 1000) : null,
      endReason: endReason as (typeof sessionEndReasons)[number] | null,
      createdAt: now,
    };
  });
  const db = getDb(c.env.DB);
  const statements = rows.map((r) =>
    db
      .insert(focusSessions)
      .values(r)
      .onConflictDoUpdate({
        target: focusSessions.id,
        set: {
          startedAt: sql`excluded.started_at`,
          endedAt: sql`excluded.ended_at`,
          durationSeconds: sql`excluded.duration_seconds`,
          endReason: sql`excluded.end_reason`,
        },
        setWhere: sql`${focusSessions.userId} = excluded.user_id`,
      }),
  );
  await db.batch(statements as [(typeof statements)[number], ...typeof statements]);
  return c.json({ received: rows.length });
});
