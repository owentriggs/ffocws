/**
 * Sign-in. Accounts are created by email link (no unverified accounts); a password is optional
 * and can be set later from the account, or with the reset link.
 *
 *   POST /auth/email/start       { email, language? }          -> 202, emails a sign-in (or welcome) link
 *   POST /auth/email/verify      { token, mode? }              -> session
 *   POST /auth/password/sign-in  { email, password, mode? }    -> session
 *   POST /auth/password/forgot   { email, language? }          -> 202, emails a reset link
 *   POST /auth/password/reset    { token, password, mode? }    -> session (signs out everywhere else)
 *   POST /auth/sign-out                                        -> 204
 *
 * `mode: "cookie"` (website) sets an HttpOnly cookie and leaves the token out of the body;
 * the default `"token"` (Android) returns it as `token` for the Authorization header.
 */
import { Hono, type Context } from 'hono';
import { getCookie } from 'hono/cookie';
import { eq } from 'drizzle-orm';
import { users } from '@ffocws/db';
import { pickLanguage } from '@ffocws/i18n';
import type { AppEnv, UserRow } from '../env';
import { getDb } from '../lib/db';
import { ApiError } from '../lib/errors';
import { readJson, parseEmail, parseLanguage, parseNewPassword } from '../lib/validate';
import { hashPassword, verifyPassword } from '../lib/password';
import { TOKEN_PREFIX } from '../lib/tokens';
import {
  assertCanSignIn,
  consumeEmailToken,
  createSession,
  findOrCreateVerifiedUser,
  findUserByEmail,
  publicUser,
  revokeAllSessions,
  revokeSession,
  sendEmailLink,
} from '../lib/accounts';
import { SESSION_COOKIE, clearSessionCookie, requireAuth, setSessionCookie } from '../middleware/auth';

export const auth = new Hono<AppEnv>();

/** Verifying against this keeps "no such user" as slow as "wrong password". */
const DUMMY_HASH = 'pbkdf2$sha256$100000$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';

async function respondWithSession(c: Context<AppEnv>, user: UserRow, mode: unknown) {
  const { token, expiresAt } = await createSession(getDb(c.env.DB), user.id, c.req.header('User-Agent'));
  const body = { user: publicUser(user), expiresAt: expiresAt.toISOString() };
  if (mode === 'cookie') {
    setSessionCookie(c, token);
    return c.json(body);
  }
  return c.json({ ...body, token });
}

auth.post('/email/start', async (c) => {
  const body = await readJson(c);
  const email = parseEmail(body.email);
  const db = getDb(c.env.DB);
  const user = await findUserByEmail(db, email);
  // Suspended and deleted accounts get nothing; the answer is the same so it reveals nothing.
  if (!user || user.status === 'active' || user.status === 'paused') {
    const language = user?.language ?? parseLanguage(body.language) ?? pickLanguage(c.req.header('Accept-Language'));
    await sendEmailLink(c.env, db, { purpose: 'sign_in', email, userId: user?.id ?? null, language });
  }
  return c.json({ ok: true }, 202);
});

auth.post('/email/verify', async (c) => {
  const body = await readJson(c);
  const db = getDb(c.env.DB);
  const link = await consumeEmailToken(db, body.token, 'sign_in');
  const user = await findOrCreateVerifiedUser(db, link.email, link.language);
  assertCanSignIn(user);
  return respondWithSession(c, user, body.mode);
});

auth.post('/password/sign-in', async (c) => {
  const body = await readJson(c);
  const email = parseEmail(body.email);
  const password = typeof body.password === 'string' ? body.password.slice(0, 200) : '';
  const user = await findUserByEmail(getDb(c.env.DB), email);
  const ok = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !user.passwordHash || !ok) throw new ApiError(401, 'invalid_credentials');
  // Only after the password matched, so the account state isn't revealed to strangers.
  assertCanSignIn(user);
  return respondWithSession(c, user, body.mode);
});

auth.post('/password/forgot', async (c) => {
  const body = await readJson(c);
  const email = parseEmail(body.email);
  const db = getDb(c.env.DB);
  const user = await findUserByEmail(db, email);
  if (user && (user.status === 'active' || user.status === 'paused')) {
    await sendEmailLink(c.env, db, { purpose: 'password_reset', email, userId: user.id, language: user.language });
  }
  return c.json({ ok: true }, 202);
});

auth.post('/password/reset', async (c) => {
  const body = await readJson(c);
  const password = parseNewPassword(body.password);
  const db = getDb(c.env.DB);
  const link = await consumeEmailToken(db, body.token, 'password_reset');
  const user = link.userId ? await db.query.users.findFirst({ where: eq(users.id, link.userId) }) : undefined;
  if (!user) throw new ApiError(400, 'invalid_token');
  assertCanSignIn(user);
  const passwordHash = await hashPassword(password);
  await db
    .update(users)
    .set({ passwordHash, emailVerifiedAt: user.emailVerifiedAt ?? new Date() })
    .where(eq(users.id, user.id));
  await revokeAllSessions(db, user.id);
  return respondWithSession(c, { ...user, passwordHash }, body.mode);
});

auth.post('/sign-out', requireAuth(), async (c) => {
  const header = c.req.header('Authorization');
  const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : getCookie(c, SESSION_COOKIE);
  if (token?.startsWith(TOKEN_PREFIX.session)) await revokeSession(getDb(c.env.DB), token);
  clearSessionCookie(c);
  return c.body(null, 204);
});
