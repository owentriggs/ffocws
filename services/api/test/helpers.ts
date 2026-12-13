import { env } from 'cloudflare:workers';
import { expect } from 'vitest';
import { app } from '../src/index';
import { consoleOutbox, type OutgoingEmail } from '../src/lib/email';

export { env };

let counter = 0;
/** A fresh address per call, so tests never share an account. */
export const uniqueEmail = (label = 'user') => `${label}-${Date.now()}-${++counter}@example.test`;

type Init = { method?: string; body?: unknown; token?: string; headers?: Record<string, string> };

export async function call(path: string, init: Init = {}) {
  const headers: Record<string, string> = { ...init.headers };
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  if (init.token) headers.Authorization = `Bearer ${init.token}`;
  const res = await app.request(
    `http://api.test${path}`,
    {
      method: init.method ?? (init.body !== undefined ? 'POST' : 'GET'),
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    },
    env,
  );
  const text = await res.text();
  const json = text ? (JSON.parse(text) as any) : null;
  return { status: res.status, json, headers: res.headers };
}

export function lastEmailTo(address: string): OutgoingEmail | undefined {
  return consoleOutbox.filter((m) => m.to === address).at(-1);
}

export const emailsTo = (address: string) => consoleOutbox.filter((m) => m.to === address);

export function tokenFromEmail(mail: OutgoingEmail): string {
  const token = new URL(mail.url).hash.replace(/^#token=/, '');
  return decodeURIComponent(token);
}

/** Full magic-link round trip. Returns the bearer token and user. */
export async function signUp(email = uniqueEmail(), language: 'cy' | 'en' = 'en') {
  const start = await call('/auth/email/start', { body: { email, language } });
  expect(start.status).toBe(202);
  const mail = lastEmailTo(email);
  expect(mail).toBeDefined();
  const res = await call('/auth/email/verify', { body: { token: tokenFromEmail(mail!) } });
  expect(res.status).toBe(200);
  return { email, token: res.json.token as string, user: res.json.user };
}

/** Make the next email to this address skip the one-a-minute throttle. */
export async function clearThrottle(email: string) {
  await env.DB.prepare('update email_tokens set created_at = created_at - 3600000 where email = ?').bind(email).run();
}
