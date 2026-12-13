/**
 * Accounts: users, sign-in sessions, one-time email links and the account-state rules.
 *
 * State rules (README decision 10):
 *   active            sign in, sync, dock: all on.
 *   paused            sign in works; syncing and the dock are off (see `canSync`); data kept.
 *   suspended         sign in blocked; every session revoked when suspended. Reversible by admin.
 *   pending_deletion  sign in blocked, sessions revoked; removed 30 days later by the cron.
 */
import { and, eq, gt, isNull, lt, sql, count } from 'drizzle-orm';
import { authSessions, emailTokens, users, personalAccessTokens, type AccountStatus, type EmailTokenPurpose } from '@ffocws/db';
import type { Language } from '@ffocws/i18n';
import type { Env, UserRow } from '../env';
import type { Db } from './db';
import { ApiError } from './errors';
import { newId, randomToken, sha256Hex, TOKEN_PREFIX } from './tokens';
import { renderEmail, sendEmail, type EmailKind } from './email';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export const SESSION_TTL_MS = 30 * DAY;
export const DELETION_GRACE_MS = 30 * DAY;
/** How long each kind of email link works. */
export const EMAIL_LINK_MINUTES: Record<EmailTokenPurpose, number> = { sign_in: 15, password_reset: 60 };
/** Throttle per address and purpose: at most one email a minute and five an hour. */
const EMAIL_MIN_GAP_MS = MINUTE;
const EMAIL_MAX_PER_HOUR = 5;
/** Only write last-used times this often, to save D1 writes. */
const TOUCH_EVERY_MS = 60 * MINUTE;

/** The user as the API shows it to the user themselves and to the apps. */
export function publicUser(u: UserRow) {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    language: u.language,
    status: u.status,
    hasPassword: u.passwordHash !== null,
    // Apps use this to switch syncing and the dock off while an account is paused.
    features: { sync: canSync(u.status), dock: canSync(u.status) },
    createdAt: u.createdAt.toISOString(),
  };
}

export const canSync = (status: AccountStatus) => status === 'active';

/** Throws unless this account may sign in (or keep using a session or token). */
export function assertCanSignIn(u: Pick<UserRow, 'status'>): void {
  if (u.status === 'suspended') throw new ApiError(403, 'account_suspended');
  if (u.status === 'pending_deletion') throw new ApiError(403, 'account_pending_deletion');
}

export async function findUserByEmail(db: Db, email: string) {
  return db.query.users.findFirst({ where: eq(users.email, email) });
}

/** Create the account on first verified email, or return the one a parallel request made. */
export async function findOrCreateVerifiedUser(db: Db, email: string, language: Language): Promise<UserRow> {
  const now = new Date();
  await db
    .insert(users)
    .values({ id: newId(), email, language, emailVerifiedAt: now, createdAt: now })
    .onConflictDoNothing({ target: users.email });
  const user = await findUserByEmail(db, email);
  if (!user) throw new Error('user insert failed');
  if (!user.emailVerifiedAt) {
    await db.update(users).set({ emailVerifiedAt: now }).where(eq(users.id, user.id));
    user.emailVerifiedAt = now;
  }
  return user;
}

// ---------------------------------------------------------------- sessions

export async function createSession(db: Db, userId: string, userAgent?: string | null) {
  const token = randomToken(TOKEN_PREFIX.session);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
  await db.insert(authSessions).values({
    id: await sha256Hex(token),
    userId,
    expiresAt,
    lastUsedAt: now,
    userAgent: userAgent?.slice(0, 200) ?? null,
    createdAt: now,
  });
  return { token, expiresAt };
}

export async function revokeSession(db: Db, token: string) {
  await db.delete(authSessions).where(eq(authSessions.id, await sha256Hex(token)));
}

export async function revokeAllSessions(db: Db, userId: string, exceptSessionId?: string) {
  const cond = exceptSessionId
    ? and(eq(authSessions.userId, userId), sql`${authSessions.id} <> ${exceptSessionId}`)
    : eq(authSessions.userId, userId);
  await db.delete(authSessions).where(cond);
}

/**
 * Resolve a bearer token (session or personal access token) to its user.
 * Returns null for unknown, expired or revoked tokens; state rules are applied by the caller.
 */
export async function resolveToken(db: Db, token: string) {
  const now = new Date();
  const hash = await sha256Hex(token);
  if (token.startsWith(TOKEN_PREFIX.session)) {
    const row = await db
      .select({ session: authSessions, user: users })
      .from(authSessions)
      .innerJoin(users, eq(users.id, authSessions.userId))
      .where(and(eq(authSessions.id, hash), gt(authSessions.expiresAt, now)))
      .get();
    if (!row) return null;
    if (now.getTime() - row.session.lastUsedAt.getTime() > TOUCH_EVERY_MS) {
      // Sliding expiry: a session used at least once a month stays signed in.
      await db
        .update(authSessions)
        .set({ lastUsedAt: now, expiresAt: new Date(now.getTime() + SESSION_TTL_MS) })
        .where(eq(authSessions.id, hash));
      await touchUser(db, row.user);
    }
    return { kind: 'session' as const, id: hash, user: row.user };
  }
  if (token.startsWith(TOKEN_PREFIX.pat)) {
    const row = await db
      .select({ pat: personalAccessTokens, user: users })
      .from(personalAccessTokens)
      .innerJoin(users, eq(users.id, personalAccessTokens.userId))
      .where(and(eq(personalAccessTokens.tokenHash, hash), isNull(personalAccessTokens.revokedAt)))
      .get();
    if (!row) return null;
    if (!row.pat.lastUsedAt || now.getTime() - row.pat.lastUsedAt.getTime() > TOUCH_EVERY_MS) {
      await db.update(personalAccessTokens).set({ lastUsedAt: now }).where(eq(personalAccessTokens.id, row.pat.id));
      await touchUser(db, row.user);
    }
    return { kind: 'pat' as const, id: row.pat.id, user: row.user };
  }
  return null;
}

async function touchUser(db: Db, u: UserRow) {
  const now = new Date();
  if (!u.lastSeenAt || now.getTime() - u.lastSeenAt.getTime() > TOUCH_EVERY_MS) {
    await db.update(users).set({ lastSeenAt: now }).where(eq(users.id, u.id));
  }
}

// ---------------------------------------------------------------- email links

/**
 * Make a one-time link and email it. Returns false (and sends nothing) when the throttle
 * says no; callers answer the same either way so nobody can probe which addresses exist.
 */
export async function sendEmailLink(
  env: Env,
  db: Db,
  opts: { purpose: EmailTokenPurpose; email: string; userId: string | null; language: Language },
): Promise<boolean> {
  const now = Date.now();
  const recent = await db
    .select({ n: count(), last: sql<number>`max(${emailTokens.createdAt})` })
    .from(emailTokens)
    .where(
      and(
        eq(emailTokens.email, opts.email),
        eq(emailTokens.purpose, opts.purpose),
        gt(emailTokens.createdAt, new Date(now - 60 * MINUTE)),
      ),
    )
    .get();
  if (recent && (recent.n >= EMAIL_MAX_PER_HOUR || (recent.last && now - Number(recent.last) < EMAIL_MIN_GAP_MS))) {
    return false;
  }

  const token = randomToken(TOKEN_PREFIX.email);
  const minutes = EMAIL_LINK_MINUTES[opts.purpose];
  await db.insert(emailTokens).values({
    id: await sha256Hex(token),
    purpose: opts.purpose,
    email: opts.email,
    userId: opts.userId,
    language: opts.language,
    expiresAt: new Date(now + minutes * MINUTE),
    createdAt: new Date(now),
  });

  // Website pages that read the token from the URL and POST it to the API.
  const page = opts.purpose === 'sign_in' ? 'sign-in/verify' : 'reset-password';
  const url = `${env.APP_URL.replace(/\/$/, '')}/${opts.language}/${page}#token=${encodeURIComponent(token)}`;
  const kind: EmailKind = opts.purpose === 'password_reset' ? 'passwordReset' : opts.userId ? 'signIn' : 'welcome';
  await sendEmail(env, renderEmail(kind, opts.language, opts.email, url, minutes));
  return true;
}

/** Use up a link. Atomic: a link works once, even if clicked twice at the same moment. */
export async function consumeEmailToken(db: Db, token: unknown, purpose: EmailTokenPurpose) {
  if (typeof token !== 'string' || !token.startsWith(TOKEN_PREFIX.email)) throw new ApiError(400, 'invalid_token');
  const now = new Date();
  const row = await db
    .update(emailTokens)
    .set({ usedAt: now })
    .where(
      and(
        eq(emailTokens.id, await sha256Hex(token)),
        eq(emailTokens.purpose, purpose),
        isNull(emailTokens.usedAt),
        gt(emailTokens.expiresAt, now),
      ),
    )
    .returning()
    .get();
  if (!row) throw new ApiError(400, 'invalid_token');
  return row;
}

// ---------------------------------------------------------------- lifecycle (admin)

export type LifecycleAction = 'pause' | 'suspend' | 'resume' | 'delete';

export async function setStatus(
  db: Db,
  userId: string,
  status: AccountStatus,
  reason: string | null,
): Promise<UserRow | undefined> {
  const now = new Date();
  const updated = await db
    .update(users)
    .set({
      status,
      statusReason: reason,
      statusChangedAt: now,
      deletionScheduledAt: status === 'pending_deletion' ? new Date(now.getTime() + DELETION_GRACE_MS) : null,
    })
    .where(eq(users.id, userId))
    .returning()
    .get();
  // Suspend and delete sign the customer out everywhere. Personal tokens are kept but refused
  // while the state lasts, so resuming the account brings the iPhone Shortcut back as it was.
  if (updated && (status === 'suspended' || status === 'pending_deletion')) await revokeAllSessions(db, userId);
  return updated;
}

/**
 * Remove a user now. Focus sessions, tokens and sessions go with it (ON DELETE CASCADE); their
 * docks are unpaired (ON DELETE SET NULL) so the boards can be paired again.
 */
export async function deleteUserNow(db: Db, userId: string): Promise<boolean> {
  const gone = await db.delete(users).where(eq(users.id, userId)).returning({ id: users.id });
  return gone.length > 0;
}

/** Daily cron: remove accounts whose 30 days are up, and clear expired sessions and links. */
export async function purgeExpired(db: Db, now = new Date()) {
  const due = await db
    .delete(users)
    .where(and(eq(users.status, 'pending_deletion'), lt(users.deletionScheduledAt, now)))
    .returning({ id: users.id });
  await db.delete(authSessions).where(lt(authSessions.expiresAt, now));
  // Links last an hour at most; keep a day of them for the per-address email throttle.
  await db.delete(emailTokens).where(lt(emailTokens.expiresAt, new Date(now.getTime() - DAY)));
  return { deletedUsers: due.map((r) => r.id) };
}
