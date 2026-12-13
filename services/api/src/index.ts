import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { logger } from 'hono/logger';
import type { AppEnv, Env } from './env';
import { ApiError } from './lib/errors';
import { getDb } from './lib/db';
import { purgeExpired } from './lib/accounts';
import { auth } from './routes/auth';
import { v1 } from './routes/v1';
import { admin } from './routes/admin';
import { staffAuth } from './routes/staff';
import { firmware } from './routes/firmware';

export const app = new Hono<AppEnv>();

app.use('*', logger());
app.use('*', (c, next) =>
  cors({ origin: c.env.CORS_ORIGINS.split(',').map((s) => s.trim()), credentials: true })(c, next),
);

app.onError((err, c) => {
  if (err instanceof ApiError) return c.json({ error: err.code }, err.status);
  console.error(err);
  return c.json({ error: 'internal_error' }, 500);
});
app.notFound((c) => c.json({ error: 'not_found' }, 404));

app.get('/', (c) => c.json({ name: 'ffocws-api', ok: true }));

/** Checks that the D1 binding answers. */
app.get('/health', async (c) => {
  const row = await c.env.DB.prepare('select 1 as ok').first<{ ok: number }>();
  return c.json({ ok: row?.ok === 1 });
});

app.route('/auth', auth);
app.route('/v1', v1);
app.route('/staff', staffAuth);
app.route('/admin', admin);
app.route('/firmware', firmware);

export default {
  fetch: app.fetch,
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(
      purgeExpired(getDb(env.DB)).then((r) => console.log(`[cron] removed ${r.deletedUsers.length} account(s)`)),
    );
  },
} satisfies ExportedHandler<Env>;
