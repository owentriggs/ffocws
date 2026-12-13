import type { Context } from 'hono';
import { isLanguage, type Language } from '@ffocws/i18n';
import { badRequest } from './errors';

export async function readJson(c: Context): Promise<Record<string, unknown>> {
  const body: unknown = await c.req.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw badRequest('invalid_json');
  return body as Record<string, unknown>;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Trimmed and lower-cased; one account per address. */
export function parseEmail(value: unknown): string {
  if (typeof value !== 'string') throw badRequest('invalid_email');
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !EMAIL_RE.test(email)) throw badRequest('invalid_email');
  return email;
}

export const PASSWORD_MIN = 10;
/** Capped so a huge password can't burn CPU time in PBKDF2. */
export const PASSWORD_MAX = 200;

export function parseNewPassword(value: unknown): string {
  if (typeof value !== 'string' || value.length < PASSWORD_MIN) throw badRequest('password_too_short');
  if (value.length > PASSWORD_MAX) throw badRequest('password_too_long');
  return value;
}

export function parseLanguage(value: unknown): Language | undefined {
  if (value === undefined || value === null) return undefined;
  if (!isLanguage(value)) throw badRequest('invalid_language');
  return value;
}

export function parseString(value: unknown, code: string, max = 100): string {
  if (typeof value !== 'string') throw badRequest(code);
  const s = value.trim();
  if (!s || s.length > max) throw badRequest(code);
  return s;
}

export const NAME_MAX = 80;

/** A display name: trimmed, at most 80 characters. Null or "" clears it; undefined leaves it. */
export function parseOptionalName(value: unknown, code = 'invalid_name'): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') throw badRequest(code);
  const s = value.trim().replace(/\s+/g, ' ');
  if (s.length > NAME_MAX || /[\u0000-\u001f\u007f]/.test(s)) throw badRequest(code);
  return s || null;
}
