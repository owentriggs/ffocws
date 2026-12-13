import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { logger } from 'hono/logger';
import type { AppEnv, Env } from './env';
import { v1 } from './routes/v1';
import { admin } from './routes/admin';
import { firmware } from './routes/firmware';

const app = new Hono<AppEnv>();

app.use('*', logger());
app.use('*', (c, next) =>
  cors({ origin: c.env.CORS_ORIGINS.split(',').map((s) => s.trim()), credentials: true })(c, next),
);

app.get('/', (c) => c.json({ name: 'ffocws-api', ok: true }));

/** Checks that the D1 binding answers. */
app.get('/health', async (c) => {
  const row = await c.env.DB.prepare('select 1 as ok').first<{ ok: number }>();
  return c.json({ ok: row?.ok === 1 });
});

// TODO: mount Better Auth at /auth/* using the PBKDF2 hasher in lib/password.ts.
app.route('/v1', v1);
app.route('/admin', admin);
app.route('/firmware', firmware);

export default {
  fetch: app.fetch,
  async scheduled(_event: ScheduledController, _env: Env, _ctx: ExecutionContext) {
    // TODO: delete accounts that have been pending_deletion for 30 days.
  },
} satisfies ExportedHandler<Env>;
