import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { call, clearThrottle, env, lastEmailTo, signUp, uniqueEmail } from './helpers';
import { accessJwt, adminCall, mockAccessCerts } from './admin-helpers';
import { getDb } from '../src/lib/db';
import { purgeExpired } from '../src/lib/accounts';
import worker from '../src/index';
import { createExecutionContext, createScheduledController, waitOnExecutionContext } from 'cloudflare:test';

beforeEach(mockAccessCerts);
afterEach(() => vi.restoreAllMocks());

/** An account with a password, a personal token and one synced focus session. */
async function customer() {
  const s = await signUp();
  await call('/v1/me/password', { method: 'PUT', token: s.token, body: { newPassword: 'customer password' } });
  const pat = (await call('/v1/me/tokens', { token: s.token, body: { name: 'iPhone' } })).json.token as string;
  await call('/v1/sessions', { token: s.token, body: { sessions: [{ id: crypto.randomUUID(), startedAt: Date.now() }] } });
  return { ...s, pat, password: 'customer password' };
}

const passwordSignIn = (email: string, password: string) => call('/auth/password/sign-in', { body: { email, password } });
const sync = (token: string) =>
  call('/v1/sessions', { token, body: { sessions: [{ id: crypto.randomUUID(), startedAt: Date.now() }] } });

describe('admin access', () => {
  it('refuses calls without a valid Cloudflare Access token', async () => {
    expect((await call('/admin/users')).status).toBe(401);
    expect((await adminCall('/users', undefined, 'not.a.jwt')).status).toBe(401);
    expect((await adminCall('/users', undefined, await accessJwt('x@example.test', { aud: ['other-app'] }))).status).toBe(401);
    expect((await adminCall('/users', undefined, await accessJwt('x@example.test', { exp: 1 }))).status).toBe(401);
    expect((await adminCall('/users')).status).toBe(200);
  });

  it('finds customers by email and status', async () => {
    const c = await customer();
    const res = await adminCall(`/users?q=${encodeURIComponent(c.email)}`);
    expect(res.json.users).toHaveLength(1);
    expect(res.json.users[0]).toMatchObject({ id: c.user.id, status: 'active', hasPassword: true });
    expect((await adminCall(`/users/${c.user.id}`)).json.counts).toEqual({ tokens: 1, focusSessions: 1, devices: 0 });
  });
});

describe('pause', () => {
  it('can still sign in and read the account, but syncing and the dock are off; data kept', async () => {
    const c = await customer();
    const res = await adminCall(`/users/${c.user.id}/pause`, { reason: 'asked to pause' });
    expect(res.json.user).toMatchObject({ status: 'paused', statusReason: 'asked to pause' });

    const signIn = await passwordSignIn(c.email, c.password);
    expect(signIn.status).toBe(200);
    expect(signIn.json.user).toMatchObject({ status: 'paused', features: { sync: false, dock: false } });
    expect((await call('/v1/me', { token: c.token })).status).toBe(200);
    expect((await call('/v1/me', { token: c.pat })).status).toBe(200);

    expect(await sync(c.token)).toMatchObject({ status: 403, json: { error: 'account_paused' } });
    expect(await sync(c.pat)).toMatchObject({ status: 403, json: { error: 'account_paused' } });
    expect((await adminCall(`/users/${c.user.id}`)).json.counts).toEqual({ tokens: 1, focusSessions: 1, devices: 0 });

    await adminCall(`/users/${c.user.id}/resume`, {});
    expect((await sync(c.pat)).status).toBe(200);
  });
});

describe('suspend', () => {
  it('blocks sign-in by every route and signs the customer out; resume restores access', async () => {
    const c = await customer();
    expect((await adminCall(`/users/${c.user.id}/suspend`, { reason: 'abuse' })).json.user.status).toBe('suspended');

    const blocked = { status: 403, json: { error: 'account_suspended' } };
    expect(await passwordSignIn(c.email, c.password)).toMatchObject(blocked);
    expect((await passwordSignIn(c.email, 'wrong password!')).json.error).toBe('invalid_credentials');
    expect((await call('/v1/me', { token: c.token })).status).toBe(401); // session revoked
    expect(await call('/v1/me', { token: c.pat })).toMatchObject(blocked);

    await clearThrottle(c.email);
    await call('/auth/email/start', { body: { email: c.email } });
    await call('/auth/password/forgot', { body: { email: c.email } });
    expect(lastEmailTo(c.email)!.kind).not.toBe('passwordReset'); // no new emails while suspended

    expect((await adminCall(`/users/${c.user.id}/resume`)).json.user.status).toBe('active');
    expect((await passwordSignIn(c.email, c.password)).status).toBe(200);
    expect((await call('/v1/me', { token: c.pat })).status).toBe(200); // the Shortcut works again
  });

  it('a link sent before suspension stops working', async () => {
    const email = uniqueEmail();
    await call('/auth/email/start', { body: { email } });
    const { tokenFromEmail } = await import('./helpers');
    const link = tokenFromEmail(lastEmailTo(email)!);
    const { user } = await signUp(email);
    await clearThrottle(email);
    await call('/auth/email/start', { body: { email } });
    const link2 = tokenFromEmail(lastEmailTo(email)!);
    await adminCall(`/users/${user.id}/suspend`, {});
    expect(link).not.toBe(link2);
    expect((await call('/auth/email/verify', { body: { token: link2 } })).json.error).toBe('account_suspended');
  });
});

describe('delete', () => {
  it('soft delete: signed out and blocked, 30-day date set, resumable inside the grace period', async () => {
    const c = await customer();
    const res = await adminCall(`/users/${c.user.id}/delete`, { reason: 'customer asked' });
    expect(res.json.user.status).toBe('pending_deletion');
    const days = (Date.parse(res.json.user.deletionScheduledAt) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThanOrEqual(30);

    expect(await passwordSignIn(c.email, c.password)).toMatchObject({ status: 403, json: { error: 'account_pending_deletion' } });
    expect(await call('/v1/me', { token: c.pat })).toMatchObject({ status: 403, json: { error: 'account_pending_deletion' } });

    const resumed = await adminCall(`/users/${c.user.id}/resume`);
    expect(resumed.json.user).toMatchObject({ status: 'active', deletionScheduledAt: null });
    expect((await passwordSignIn(c.email, c.password)).status).toBe(200);
  });

  it('the daily cron removes the account and all its data once 30 days are up', async () => {
    const keep = await customer();
    const c = await customer();
    await adminCall(`/users/${keep.user.id}/delete`, {});
    await adminCall(`/users/${c.user.id}/delete`, {});
    await env.DB.prepare('update users set deletion_scheduled_at = ? where id = ?').bind(Date.now() - 1000, c.user.id).run();

    const ctx = createExecutionContext();
    await worker.scheduled(createScheduledController({ cron: '0 3 * * *' }), env, ctx);
    await waitOnExecutionContext(ctx);

    for (const table of ['users', 'personal_access_tokens', 'focus_sessions', 'auth_sessions']) {
      const col = table === 'users' ? 'id' : 'user_id';
      const row = await env.DB.prepare(`select count(*) as n from ${table} where ${col} = ?`).bind(c.user.id).first<{ n: number }>();
      expect(row!.n, table).toBe(0);
    }
    expect((await adminCall(`/users/${keep.user.id}`)).json.user.status).toBe('pending_deletion');
    expect((await purgeExpired(getDb(env.DB))).deletedUsers).not.toContain(keep.user.id);
  });

  it('immediate delete removes everything at once; the same email can sign up fresh', async () => {
    const c = await customer();
    expect((await adminCall(`/users/${c.user.id}/delete`, { immediate: true })).json).toEqual({ deleted: true });
    expect((await adminCall(`/users/${c.user.id}`)).status).toBe(404);
    expect((await call('/v1/me', { token: c.pat })).status).toBe(401);
    await clearThrottle(c.email);
    const again = await signUp(c.email);
    expect(again.user.id).not.toBe(c.user.id);
    expect(again.user.hasPassword).toBe(false);
  });
});

describe('transitions and audit', () => {
  it('refuses moves that make no sense', async () => {
    const c = await customer();
    expect((await adminCall(`/users/${c.user.id}/resume`)).status).toBe(409);
    await adminCall(`/users/${c.user.id}/suspend`, {});
    expect((await adminCall(`/users/${c.user.id}/pause`, {})).status).toBe(409);
    expect((await adminCall(`/users/missing/pause`, {})).status).toBe(404);
  });

  it('writes who did what', async () => {
    const c = await customer();
    await adminCall(`/users/${c.user.id}/pause`, { reason: 'test' }, await accessJwt('Admin@Example.test'));
    const row = await env.DB.prepare('select admin_email, action, detail from admin_audit_log where target_id = ?')
      .bind(c.user.id)
      .first<{ admin_email: string; action: string; detail: string }>();
    expect(row).toMatchObject({ admin_email: 'admin@example.test', action: 'user.pause' });
    expect(JSON.parse(row!.detail)).toEqual({ from: 'active', to: 'paused', reason: 'test' });
  });

  it('password help emails a reset link in the customer language', async () => {
    const s = await signUp(uniqueEmail(), 'cy');
    await clearThrottle(s.email);
    expect((await adminCall(`/users/${s.user.id}/password-help`)).json).toEqual({ sent: true });
    expect(lastEmailTo(s.email)).toMatchObject({ kind: 'passwordReset', lang: 'cy' });
  });
});
