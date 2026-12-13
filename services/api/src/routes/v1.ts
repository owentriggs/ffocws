import { Hono } from 'hono';
import { getMessages, isLanguage } from '@ffocws/i18n';
import type { AppEnv } from '../env';

export const v1 = new Hono<AppEnv>();

/** Smoke test that the shared i18n package works inside the Worker. */
v1.get('/hello', (c) => {
  const q = c.req.query('lang');
  const lang = isLanguage(q) ? q : 'en';
  return c.json({ lang, title: getMessages(lang).welcome.title });
});

// TODO (needs auth): GET/PATCH /me, POST /sessions (batch upsert by phone-made id), GET/POST /docks.
