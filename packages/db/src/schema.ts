/**
 * D1 (SQLite) schema for ffocws, via Drizzle ORM.
 * Tables follow the stack plan. Better Auth's own tables (users, accounts,
 * auth_sessions, verifications) are added when auth is wired up.
 *
 * After changing this file: `pnpm --filter @ffocws/api db:generate`
 * then `pnpm --filter @ffocws/api db:migrate:local`.
 */
import { sqliteTable, text, integer, index } from 'drizzle-orm/sqlite-core';

export const profileStatuses = ['active', 'paused', 'suspended', 'pending_deletion'] as const;
export const feedbackTypes = ['buzzer', 'led', 'both'] as const;
export const sessionEndReasons = ['lifted', 'signal_lost', 'manual'] as const;

const timestamps = {
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull().$defaultFn(() => new Date()),
};

/** One per customer; user_id will reference Better Auth's users table. */
export const profiles = sqliteTable('profiles', {
  userId: text('user_id').primaryKey(),
  language: text('language', { enum: ['cy', 'en'] }).notNull(),
  status: text('status', { enum: profileStatuses }).notNull().default('active'),
  lastSeenAt: integer('last_seen_at', { mode: 'timestamp_ms' }),
  ...timestamps,
});

/** Docks a customer has paired. */
export const docks = sqliteTable(
  'docks',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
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
    userId: text('user_id').notNull(),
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
