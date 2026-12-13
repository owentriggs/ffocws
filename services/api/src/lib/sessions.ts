/**
 * Focus sessions: the shape the apps and admin read, and paged history.
 * Writing them (start, then end with the same id) is POST /v1/sessions in routes/v1.ts.
 */
import { and, desc, eq, lt, sql } from 'drizzle-orm';
import { focusSessions } from '@ffocws/db';
import type { Db } from './db';
import { badRequest } from './errors';

export type FocusSessionRow = typeof focusSessions.$inferSelect;

export function sessionView(s: FocusSessionRow) {
  return {
    id: s.id,
    deviceId: s.deviceId,
    startedAt: s.startedAt.toISOString(),
    endedAt: s.endedAt?.toISOString() ?? null,
    durationSeconds: s.durationSeconds,
    endReason: s.endReason,
  };
}

/** `?limit=` (1–100, default 50) and `?before=` (ISO time or ms; sessions that started earlier). */
export function parsePage(query: { limit?: string; before?: string }) {
  const limit = Math.min(Math.max(Number(query.limit) || 50, 1), 100);
  let before: Date | undefined;
  if (query.before) {
    before = new Date(/^\d+$/.test(query.before) ? Number(query.before) : query.before);
    if (Number.isNaN(before.getTime())) throw badRequest('invalid_before');
  }
  return { limit, before };
}

/**
 * Newest first. `nextBefore` is the value for `?before=` to get the next page, or null at the end.
 * (Two sessions starting in the same millisecond on a page boundary could be skipped; the phone
 * can't start two at once, so that is accepted.)
 */
export async function listSessions(db: Db, where: { userId?: string; deviceId?: string }, page: { limit: number; before?: Date }) {
  const conds = [
    where.userId ? eq(focusSessions.userId, where.userId) : undefined,
    where.deviceId ? eq(focusSessions.deviceId, where.deviceId) : undefined,
    page.before ? lt(focusSessions.startedAt, page.before) : undefined,
  ].filter((c) => c !== undefined);
  const rows = await db
    .select()
    .from(focusSessions)
    .where(and(...conds))
    .orderBy(desc(focusSessions.startedAt))
    .limit(page.limit + 1);
  const more = rows.length > page.limit;
  const sessions = rows.slice(0, page.limit);
  return {
    sessions: sessions.map(sessionView),
    nextBefore: more ? sessions.at(-1)!.startedAt.toISOString() : null,
  };
}

/** Count, total focused time of finished sessions, and the latest start. */
export async function sessionTotals(db: Db, where: { userId?: string; deviceId?: string }) {
  const cond = where.userId ? eq(focusSessions.userId, where.userId) : eq(focusSessions.deviceId, where.deviceId!);
  const row = await db
    .select({
      count: sql<number>`count(*)`,
      focusSeconds: sql<number>`coalesce(sum(${focusSessions.durationSeconds}), 0)`,
      lastStartedAt: sql<number | null>`max(${focusSessions.startedAt})`,
    })
    .from(focusSessions)
    .where(cond)
    .get();
  return {
    count: Number(row?.count ?? 0),
    focusSeconds: Number(row?.focusSeconds ?? 0),
    lastStartedAt: row?.lastStartedAt ? new Date(Number(row.lastStartedAt)).toISOString() : null,
  };
}
