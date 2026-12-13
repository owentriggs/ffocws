/**
 * D1 (SQLite) schema for ffocws, via Drizzle ORM.
 *
 * Accounts and auth are our own tables (no auth library): users, auth_sessions,
 * personal_access_tokens and email_tokens. Every secret token is stored as a SHA-256
 * hash; passwords use PBKDF2 (services/api/src/lib/password.ts).
 *
 * After changing this file: `pnpm --filter @ffocws/api db:generate`
 * then `pnpm --filter @ffocws/api db:migrate:local`.
 */
import { sqliteTable, text, integer, index } from 'drizzle-orm/sqlite-core';

/**
 * Account states (decided by Owen, 13 Dec 2026):
 * - active:           everything works.
 * - paused:           can still sign in; session syncing and the dock are off; all data kept.
 * - suspended:        admin only, reversible. Sign-in blocked and every session signed out.
 * - pending_deletion: signed out and blocked; the account and all its data are removed
 *                     30 days after `deletion_scheduled_at` was set (or at once, by admin).
 */
export const accountStatuses = ['active', 'paused', 'suspended', 'pending_deletion'] as const;
export const languageCodes = ['cy', 'en'] as const;
export const emailTokenPurposes = ['sign_in', 'password_reset'] as const;
export const feedbackTypes = ['buzzer', 'led', 'both'] as const;
export const sessionEndReasons = ['lifted', 'signal_lost', 'manual'] as const;

const timestamps = {
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull().$defaultFn(() => new Date()),
};

/** One row per customer. Email is stored lower-cased. */
export const users = sqliteTable(
  'users',
  {
    id: text('id').primaryKey(),
    email: text('email').notNull().unique(),
    emailVerifiedAt: integer('email_verified_at', { mode: 'timestamp_ms' }),
    /** Null until the customer sets a password; magic-link sign-in always works. */
    passwordHash: text('password_hash'),
    language: text('language', { enum: languageCodes }).notNull(),
    status: text('status', { enum: accountStatuses }).notNull().default('active'),
    statusReason: text('status_reason'),
    statusChangedAt: integer('status_changed_at', { mode: 'timestamp_ms' }),
    /** When the account will be removed; set only while status is pending_deletion. */
    deletionScheduledAt: integer('deletion_scheduled_at', { mode: 'timestamp_ms' }),
    lastSeenAt: integer('last_seen_at', { mode: 'timestamp_ms' }),
    ...timestamps,
  },
  (t) => [index('users_status_idx').on(t.status, t.deletionScheduledAt)],
);

/** Signed-in sessions (website, admin preview, Android). The id is the SHA-256 of the bearer token. */
export const authSessions = sqliteTable(
  'auth_sessions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    lastUsedAt: integer('last_used_at', { mode: 'timestamp_ms' }).notNull(),
    userAgent: text('user_agent'),
    ...timestamps,
  },
  (t) => [index('auth_sessions_user_idx').on(t.userId)],
);

/**
 * Personal access tokens, made on the account page and pasted into the iPhone Shortcut.
 * They can sync focus sessions and read the account, nothing else.
 */
export const personalAccessTokens = sqliteTable(
  'personal_access_tokens',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    /** First characters of the token, shown in lists so people can tell tokens apart. */
    prefix: text('prefix').notNull(),
    lastUsedAt: integer('last_used_at', { mode: 'timestamp_ms' }),
    revokedAt: integer('revoked_at', { mode: 'timestamp_ms' }),
    ...timestamps,
  },
  (t) => [index('pat_user_idx').on(t.userId)],
);

/** One-time links sent by email (magic sign-in, password reset). The id is the SHA-256 of the token. */
export const emailTokens = sqliteTable(
  'email_tokens',
  {
    id: text('id').primaryKey(),
    purpose: text('purpose', { enum: emailTokenPurposes }).notNull(),
    email: text('email').notNull(),
    /** Null for a sign-in link to an address with no account yet (the link creates it). */
    userId: text('user_id').references(() => users.id, { onDelete: 'cascade' }),
    language: text('language', { enum: languageCodes }).notNull(),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    usedAt: integer('used_at', { mode: 'timestamp_ms' }),
    ...timestamps,
  },
  (t) => [index('email_tokens_email_idx').on(t.email, t.createdAt)],
);

/** Docks a customer has paired. */
export const docks = sqliteTable(
  'docks',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    serial: text('serial').notNull().unique(),
    name: text('name'),
    firmwareVersion: text('firmware_version'),
    ...timestamps,
  },
  (t) => [index('docks_user_idx').on(t.userId)],
);

/** Focus sessions. The id is made on the phone so retries upsert, never duplicate. */
export const focusSessions = sqliteTable(
  'focus_sessions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    dockId: text('dock_id'),
    startedAt: integer('started_at', { mode: 'timestamp_ms' }).notNull(),
    endedAt: integer('ended_at', { mode: 'timestamp_ms' }),
    durationSeconds: integer('duration_seconds'),
    endReason: text('end_reason', { enum: sessionEndReasons }),
    ...timestamps,
  },
  (t) => [index('focus_sessions_user_started_idx').on(t.userId, t.startedAt)],
);

/** Every board flashed from admin. */
export const devices = sqliteTable('devices', {
  mac: text('mac').primaryKey(),
  board: text('board').notNull(), // e.g. "FfocwsB-1"
  feedback: text('feedback', { enum: feedbackTypes }).notNull(),
  firmwareVersion: text('firmware_version').notNull(),
  flashedBy: text('flashed_by').notNull(),
  flashedAt: integer('flashed_at', { mode: 'timestamp_ms' }).notNull(),
});

/** Firmware builds stored in R2. */
export const firmwareReleases = sqliteTable('firmware_releases', {
  id: text('id').primaryKey(),
  version: text('version').notNull(),
  board: text('board').notNull(),
  r2Key: text('r2_key').notNull(),
  sha256: text('sha256').notNull(),
  notes: text('notes'),
  isCurrent: integer('is_current', { mode: 'boolean' }).notNull().default(false),
  ...timestamps,
});

/** Who did what to whom, for every admin action. */
export const adminAuditLog = sqliteTable('admin_audit_log', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  adminEmail: text('admin_email').notNull(),
  action: text('action').notNull(),
  targetType: text('target_type'),
  targetId: text('target_id'),
  detail: text('detail'), // JSON
  ...timestamps,
});
