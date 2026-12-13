import { describe, expect, it } from 'vitest';
import { call, clearThrottle, lastEmailTo, signUp, tokenFromEmail, uniqueEmail } from './helpers';

describe('passwords', () => {
  it('a magic-link account can set a password, then sign in with it', async () => {
    const { email, token } = await signUp();
    expect((await call('/v1/me/password', { method: 'PUT', token, body: { newPassword: 'short' } })).json.error).toBe(
      'password_too_short',
    );
    expect((await call('/v1/me/password', { method: 'PUT', token, body: { newPassword: 'correct horse battery' } })).status).toBe(204);

    const res = await call('/auth/password/sign-in', { body: { email, password: 'correct horse battery' } });
    expect(res.status).toBe(200);
    expect(res.json.user.hasPassword).toBe(true);
    expect(res.json.token).toMatch(/^fss_/);
  });

  it('wrong password, unknown email and no-password accounts all get the same answer', async () => {
    const { email, token } = await signUp();
    const noPassword = await call('/auth/password/sign-in', { body: { email, password: 'whatever-it-is' } });
    await call('/v1/me/password', { method: 'PUT', token, body: { newPassword: 'correct horse battery' } });
    const wrong = await call('/auth/password/sign-in', { body: { email, password: 'wrong horse battery' } });
    const unknown = await call('/auth/password/sign-in', { body: { email: uniqueEmail(), password: 'correct horse battery' } });
    for (const r of [noPassword, wrong, unknown]) expect(r).toMatchObject({ status: 401, json: { error: 'invalid_credentials' } });
  });

  it('changing a password needs the current one and signs out other sessions', async () => {
    const { email, token } = await signUp();
    await call('/v1/me/password', { method: 'PUT', token, body: { newPassword: 'first password 1' } });
    const other = (await call('/auth/password/sign-in', { body: { email, password: 'first password 1' } })).json.token;

    const bad = await call('/v1/me/password', { method: 'PUT', token, body: { currentPassword: 'nope', newPassword: 'second password 2' } });
    expect(bad).toMatchObject({ status: 403, json: { error: 'wrong_password' } });
    const ok = await call('/v1/me/password', {
      method: 'PUT',
      token,
      body: { currentPassword: 'first password 1', newPassword: 'second password 2' },
    });
    expect(ok.status).toBe(204);
    expect((await call('/v1/me', { token })).status).toBe(200);
    expect((await call('/v1/me', { token: other })).status).toBe(401);
  });

  it('reset by email: one-time link, in the account language, signs out everywhere', async () => {
    const { email, token } = await signUp(uniqueEmail(), 'cy');
    await call('/auth/password/forgot', { body: { email } });
    const mail = lastEmailTo(email)!;
    expect(mail.kind).toBe('passwordReset');
    expect(mail.subject).toBe('Ailosod dy gyfrinair ffocws');
    expect(mail.url).toMatch(/\/cy\/reset-password#token=/);

    const reset = await call('/auth/password/reset', { body: { token: tokenFromEmail(mail), password: 'brand new password' } });
    expect(reset.status).toBe(200);
    expect(reset.json.user.hasPassword).toBe(true);
    expect((await call('/v1/me', { token })).status).toBe(401);
    expect((await call('/v1/me', { token: reset.json.token })).status).toBe(200);
    expect((await call('/auth/password/sign-in', { body: { email, password: 'brand new password' } })).status).toBe(200);

    const again = await call('/auth/password/reset', { body: { token: tokenFromEmail(mail), password: 'another password' } });
    expect(again.json.error).toBe('invalid_token');
  });

  it('forgot-password answers the same for unknown addresses and sends nothing', async () => {
    const email = uniqueEmail();
    expect((await call('/auth/password/forgot', { body: { email } })).status).toBe(202);
    expect(lastEmailTo(email)).toBeUndefined();
  });

  it('a sign-in link cannot be used as a reset link', async () => {
    const { email } = await signUp();
    await clearThrottle(email);
    await call('/auth/email/start', { body: { email } });
    const res = await call('/auth/password/reset', {
      body: { token: tokenFromEmail(lastEmailTo(email)!), password: 'brand new password' },
    });
    expect(res.json.error).toBe('invalid_token');
  });
});
