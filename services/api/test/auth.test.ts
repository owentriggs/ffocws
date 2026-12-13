import { describe, expect, it } from 'vitest';
import { call, clearThrottle, emailsTo, env, lastEmailTo, signUp, tokenFromEmail, uniqueEmail } from './helpers';

describe('health', () => {
  it('answers and reads D1', async () => {
    const res = await call('/health');
    expect(res).toMatchObject({ status: 200, json: { ok: true } });
  });
});

describe('magic link sign-in', () => {
  it('creates the account on first link and signs in', async () => {
    const email = uniqueEmail();
    const { token, user } = await signUp(email, 'cy');
    expect(token).toMatch(/^fss_/);
    expect(user).toMatchObject({ email, language: 'cy', status: 'active', hasPassword: false, features: { sync: true, dock: true } });

    const me = await call('/v1/me', { token });
    expect(me.json.user.email).toBe(email);
  });

  it('sends a welcome email to new addresses and a sign-in email to known ones, each in one language', async () => {
    const email = uniqueEmail();
    await call('/auth/email/start', { body: { email: email.toUpperCase(), language: 'cy' } });
    const welcome = lastEmailTo(email)!;
    expect(welcome.kind).toBe('welcome');
    expect(welcome.subject).toBe('Croeso i ffocws');
    expect(welcome.html).toContain('lang="cy"');
    expect(welcome.text).not.toMatch(/Sign in|Welcome|expires/); // no English in a Welsh email
    expect(welcome.url).toMatch(/^http:\/\/web\.test\/cy\/sign-in\/verify#token=fem_/);
    await call('/auth/email/verify', { body: { token: tokenFromEmail(welcome) } });

    await clearThrottle(email);
    // The account's language wins over the request's.
    await call('/auth/email/start', { body: { email, language: 'en' } });
    const signIn = lastEmailTo(email)!;
    expect(signIn.kind).toBe('signIn');
    expect(signIn.subject).toBe('Dy ddolen mewngofnodi ffocws');
  });

  it('falls back to Accept-Language, Welsh if listed at all', async () => {
    const email = uniqueEmail();
    await call('/auth/email/start', { body: { email }, headers: { 'Accept-Language': 'en-GB, cy;q=0.5' } });
    expect(lastEmailTo(email)!.lang).toBe('cy');
  });

  it('links work once', async () => {
    const email = uniqueEmail();
    await call('/auth/email/start', { body: { email } });
    const token = tokenFromEmail(lastEmailTo(email)!);
    expect((await call('/auth/email/verify', { body: { token } })).status).toBe(200);
    expect(await call('/auth/email/verify', { body: { token } })).toMatchObject({ status: 400, json: { error: 'invalid_token' } });
  });

  it('expired links are refused', async () => {
    const email = uniqueEmail();
    await call('/auth/email/start', { body: { email } });
    await env.DB.prepare('update email_tokens set expires_at = ? where email = ?').bind(Date.now() - 1, email).run();
    const res = await call('/auth/email/verify', { body: { token: tokenFromEmail(lastEmailTo(email)!) } });
    expect(res).toMatchObject({ status: 400, json: { error: 'invalid_token' } });
  });

  it('throttles to one email a minute per address', async () => {
    const email = uniqueEmail();
    await call('/auth/email/start', { body: { email } });
    const again = await call('/auth/email/start', { body: { email } });
    expect(again.status).toBe(202); // same answer, nothing sent
    expect(emailsTo(email)).toHaveLength(1);
  });

  it('rejects bad input', async () => {
    expect((await call('/auth/email/start', { body: { email: 'nope' } })).json.error).toBe('invalid_email');
    expect((await call('/auth/email/start', { body: { email: uniqueEmail(), language: 'fr' } })).json.error).toBe('invalid_language');
    expect((await call('/auth/email/verify', { body: { token: 'fem_bogus' } })).json.error).toBe('invalid_token');
  });

  it('stores only hashes of links and sessions', async () => {
    const { email, token } = await signUp();
    const link = tokenFromEmail(lastEmailTo(email)!);
    const rows = await env.DB.prepare('select id from email_tokens union all select id from auth_sessions').all<{ id: string }>();
    const ids = rows.results.map((r) => r.id);
    expect(ids).not.toContain(link);
    expect(ids).not.toContain(token);
  });
});

describe('sessions', () => {
  it('rejects missing and unknown tokens', async () => {
    expect((await call('/v1/me')).status).toBe(401);
    expect((await call('/v1/me', { token: 'fss_nope' })).status).toBe(401);
  });

  it('sign-out revokes the session', async () => {
    const { token } = await signUp();
    expect((await call('/auth/sign-out', { method: 'POST', token })).status).toBe(204);
    expect((await call('/v1/me', { token })).status).toBe(401);
  });

  it('expired sessions are refused', async () => {
    const { token, user } = await signUp();
    await env.DB.prepare('update auth_sessions set expires_at = ? where user_id = ?').bind(Date.now() - 1, user.id).run();
    expect((await call('/v1/me', { token })).status).toBe(401);
  });

  it('cookie mode sets an HttpOnly cookie and keeps the token out of the body', async () => {
    const email = uniqueEmail();
    await call('/auth/email/start', { body: { email } });
    const res = await call('/auth/email/verify', { body: { token: tokenFromEmail(lastEmailTo(email)!), mode: 'cookie' } });
    expect(res.json.token).toBeUndefined();
    const cookie = res.headers.get('Set-Cookie')!;
    expect(cookie).toMatch(/ffocws_session=fss_/);
    expect(cookie).toMatch(/HttpOnly/);
    const value = cookie.split(';')[0]!;

    expect((await call('/v1/me', { headers: { Cookie: value } })).status).toBe(200);
    // A changing request with the cookie must come from one of our own sites.
    const patch = { method: 'PATCH', body: { language: 'cy' } };
    expect((await call('/v1/me', { ...patch, headers: { Cookie: value } })).json.error).toBe('bad_origin');
    expect((await call('/v1/me', { ...patch, headers: { Cookie: value, Origin: 'https://evil.test' } })).status).toBe(403);
    expect((await call('/v1/me', { ...patch, headers: { Cookie: value, Origin: 'http://web.test' } })).json.user.language).toBe('cy');
  });
});
