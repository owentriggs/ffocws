/**
 * Transactional email through Resend (https://resend.com/docs/api-reference/emails/send-email).
 * Every email is built from one language's messages in @ffocws/i18n, never mixed.
 * EMAIL_TRANSPORT=console logs instead of sending (local dev, tests).
 */
import { getMessages, format, type Language } from '@ffocws/i18n';
import { semantic as ui } from '@ffocws/tokens';
import type { Env } from '../env';

export type EmailKind = 'signIn' | 'welcome' | 'passwordReset';

export type OutgoingEmail = { to: string; subject: string; html: string; text: string; kind: EmailKind; lang: Language; url: string };

/** Emails "sent" with the console transport, newest last. Only for tests and local dev. */
export const consoleOutbox: OutgoingEmail[] = [];

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export function renderEmail(kind: EmailKind, lang: Language, to: string, url: string, minutes: number): OutgoingEmail {
  const m = getMessages(lang).email;
  const t = m[kind];
  const body = format(t.body, { minutes });
  const text = [t.heading, '', body, '', url, '', m.ignore, '', m.footer].join('\n');
  // Colours from @ffocws/tokens; inline styles because email clients drop <style>.
  const html = `<!doctype html>
<html lang="${lang}">
<body style="margin:0;padding:24px;background:${ui.bg};font-family:system-ui,-apple-system,'Segoe UI',sans-serif;color:${ui.text}">
  <div style="max-width:480px;margin:0 auto;background:${ui.surface};border-radius:24px;padding:32px">
    <h1 style="font-size:22px;margin:0 0 16px">${escapeHtml(t.heading)}</h1>
    <p style="font-size:16px;line-height:1.5;margin:0 0 24px">${escapeHtml(body)}</p>
    <p style="margin:0 0 24px"><a href="${escapeHtml(url)}" style="display:inline-block;background:${ui.action};color:${ui.onAction};text-decoration:none;padding:12px 20px;border-radius:12px;font-weight:600">${escapeHtml(t.button)}</a></p>
    <p style="font-size:13px;line-height:1.5;color:${ui.textMuted};margin:0 0 8px">${escapeHtml(m.linkFallback)}</p>
    <p style="font-size:13px;word-break:break-all;margin:0 0 24px"><a href="${escapeHtml(url)}" style="color:${ui.text}">${escapeHtml(url)}</a></p>
    <p style="font-size:13px;color:${ui.textMuted};margin:0">${escapeHtml(m.ignore)}</p>
  </div>
  <p style="text-align:center;font-size:12px;color:${ui.textMuted};margin:16px 0 0">${escapeHtml(m.footer)}</p>
</body>
</html>`;
  return { to, subject: t.subject, html, text, kind, lang, url };
}

export async function sendEmail(env: Env, email: OutgoingEmail): Promise<void> {
  if (env.EMAIL_TRANSPORT === 'console') {
    consoleOutbox.push(email);
    console.log(`[email:console] to=${email.to} kind=${email.kind} lang=${email.lang} link=${email.url}`);
    return;
  }
  if (!env.RESEND_API_KEY) throw new Error('RESEND_API_KEY is not set (or set EMAIL_TRANSPORT=console for local dev)');
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.EMAIL_FROM, to: [email.to], subject: email.subject, html: email.html, text: email.text }),
  });
  if (!res.ok) throw new Error(`Resend refused the email: ${res.status} ${await res.text()}`);
}
