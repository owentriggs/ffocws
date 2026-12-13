import { Hono } from 'hono';
import { drizzle } from 'drizzle-orm/d1';
import { desc } from 'drizzle-orm';
import { devices, firmwareReleases } from '@ffocws/db';
import type { AppEnv } from '../env';

export const admin = new Hono<AppEnv>();

/**
 * Admin routes sit behind Cloudflare Access, which adds a signed JWT in
 * `Cf-Access-Jwt-Assertion`.
 * TODO: verify that JWT against `${ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs` and ACCESS_AUD
 *       (hono/jwk can do this), then check an admin role in D1.
 */
admin.use('*', async (c, next) => {
  const token = c.req.header('Cf-Access-Jwt-Assertion');
  const email = c.req.header('Cf-Access-Authenticated-User-Email');
  if (!c.env.ACCESS_TEAM_DOMAIN || !token || !email) {
    return c.json({ error: 'admin_access_required' }, 401);
  }
  c.set('adminEmail', email);
  await next();
});

admin.get('/devices', async (c) => {
  const db = drizzle(c.env.DB);
  const rows = await db.select().from(devices).orderBy(desc(devices.flashedAt)).limit(100);
  return c.json({ devices: rows });
});

admin.get('/firmware', async (c) => {
  const db = drizzle(c.env.DB);
  const rows = await db.select().from(firmwareReleases).orderBy(desc(firmwareReleases.createdAt)).limit(50);
  return c.json({ releases: rows });
});

// TODO: customers list; pause, suspend, delete and password help; audit log writes.
//   pause:   status 'paused'; sign-in still works, session sync and the dock are off; data kept.
//   suspend: status 'suspended'; sign-in blocked and sessions revoked; reversible.
//   delete:  status 'pending_deletion'; signed out; cron removes account + data after 30 days.
