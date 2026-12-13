// Browser-side helpers for the account pages. The API sits behind this site's own /api path
// (functions/api in production, the dev proxy locally), so the HttpOnly session cookie stays
// first-party and page scripts never see it.
import { getMessages, isLanguage, type Language } from '@ffocws/i18n';

export type ApiResult<T> = { ok: true; status: number; data: T } | { ok: false; status: number; code: string };

/** The page's language, from <html lang>. */
export function pageLang(): Language {
  const lang = document.documentElement.lang;
  return isLanguage(lang) ? lang : 'en';
}

/** Call the API. Errors come back as the API's stable `{ error: code }`, or `network` when offline. */
export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown } = {}): Promise<ApiResult<T>> {
  const hasBody = init.body !== undefined;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: init.method ?? (hasBody ? 'POST' : 'GET'),
      credentials: 'same-origin',
      headers: hasBody ? { 'Content-Type': 'application/json' } : {},
      body: hasBody ? JSON.stringify(init.body) : undefined,
    });
  } catch {
    return { ok: false, status: 0, code: 'network' };
  }
  if (res.ok) {
    const text = await res.text();
    return { ok: true, status: res.status, data: (text ? JSON.parse(text) : null) as T };
  }
  let code = 'generic';
  try {
    const body: unknown = await res.json();
    if (body && typeof body === 'object' && 'error' in body && typeof body.error === 'string') code = body.error;
  } catch {
    // Not JSON (e.g. a proxy error page): keep the generic message.
  }
  return { ok: false, status: res.status, code };
}

/** The message to show for an API error code, in the page's language. */
export function errorMessage(lang: Language, code: string): string {
  const errors: Record<string, string> = getMessages(lang).account.errors;
  return errors[code] ?? errors.generic!;
}

/**
 * Email links carry their token after `#` (`…/reset-password#token=…`) so it never reaches server
 * logs. Read it once, then drop it from the address bar and history.
 */
export function takeHashToken(): string | null {
  const token = new URLSearchParams(location.hash.slice(1)).get('token');
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  return token;
}

/** Show a message in a status or alert element, or hide it when text is empty. */
export function show(el: HTMLElement | null, text: string) {
  if (!el) return;
  el.textContent = text;
  el.hidden = text === '';
}

/** Get an element that the page's markup guarantees, typed. */
export function $<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`missing #${id}`);
  return el as T;
}

export type PublicUser = {
  id: string;
  email: string;
  language: Language;
  status: 'active' | 'paused' | 'suspended' | 'pending_deletion';
  hasPassword: boolean;
  createdAt: string;
};

export type SessionResponse = { user: PublicUser; expiresAt: string };

export type TokenView = { id: string; name: string; prefix: string; createdAt: string; lastUsedAt: string | null };
