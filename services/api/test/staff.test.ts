import { describe, expect, it } from 'vitest';
import type { StaffRole } from '@ffocws/db';
import { call, env, signUp } from './helpers';
import {
  ADMIN_ORIGIN,
  STAFF_PASSWORD,
  adminCall,
  makeStaff,
  staffCookieFrom,
  staffSession,
  staffSignIn,
  uniqueStaffEmail,
} from './admin-helpers';
import { STAFF_MAX_FAILURES } from '../src/lib/staff';

const withOrigin = { Origin: ADMIN_ORIGIN };

describe('first owner setup', () => {
  // Runs first in this file, on a database with no staff yet (each test file gets its own storage).
  it('makes the first owner once, only with the setup token', async () => {
    expect((await call('/staff/setup')).json).toEqual({ needed: true, enabled: true });

    const owner = { name: 'Owen', email: 'Owen@ffocws.test', password: 'a long owner password' };
    const wrong = await call('/staff/setup', { body: { ...owner, setupToken: 'nope' }, headers: withOrigin });
    expect(wrong).toMatchObject({ status: 403, json: { error: 'invalid_setup_token' } });
    const short = await call('/staff/setup', {
      body: { ...owner, password: 'short', setupToken: 'test-setup-token' },
      headers: withOrigin,
    });
    expect(short.json).toEqual({ error: 'password_too_short' });

    const res = await call('/staff/setup', { body: { ...owner, setupToken: 'test-setup-token' }, headers: withOrigin });
    expect(res.status).toBe(201);
    expect(res.json.staff).toMatchObject({ email: 'owen@ffocws.test', name: 'Owen', role: 'owner' });
    expect(res.json.permissions).toContain('staff.manage');
    const cookie = staffCookieFrom(res.headers)!;
    expect((await adminCall('/staff', undefined, { cookie })).status).toBe(200);

    expect((await call('/staff/setup')).json).toEqual({ needed: false, enabled: false });
    const again = await call('/staff/setup', {
      body: { ...owner, email: 'someone@else.test', setupToken: 'test-setup-token' },
      headers: withOrigin,
    });
    expect(again).toMatchObject({ status: 409, json: { error: 'setup_done' } });
  });
});

describe('staff sign-in', () => {
  it('sets an HttpOnly, Secure, SameSite=Strict cookie and signs out', async () => {
    const s = await makeStaff('support');
    const res = await staffSignIn(s.email);
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ staff: { email: s.email, role: 'support' } });
    expect(res.json.permissions).toEqual(['customers.view', 'customers.pause', 'customers.password_help']);
    expect(JSON.stringify(res.json)).not.toContain('fst_');
    const header = res.headers.getSetCookie().find((h) => h.startsWith('ffocws_staff='))!;
    expect(header).toMatch(/HttpOnly/);
    expect(header).toMatch(/Secure/);
    expect(header).toMatch(/SameSite=Strict/);

    const cookie = staffCookieFrom(res.headers)!;
    expect((await call('/staff/me', { headers: { Cookie: cookie } })).json.staff.email).toBe(s.email);
    expect((await call('/staff/sign-out', { method: 'POST', headers: { Cookie: cookie, ...withOrigin } })).status).toBe(204);
    expect((await call('/staff/me', { headers: { Cookie: cookie } })).status).toBe(401);
  });

  it('answers the same for an unknown email and a wrong password', async () => {
    const s = await makeStaff('admin');
    const wrong = await staffSignIn(s.email, 'not the password');
    const unknown = await staffSignIn(uniqueStaffEmail('nobody'));
    expect(wrong).toMatchObject({ status: 401, json: { error: 'invalid_credentials' } });
    expect(unknown).toMatchObject({ status: 401, json: { error: 'invalid_credentials' } });
  });

  it('locks the account for a while after too many wrong passwords', async () => {
    const s = await makeStaff('admin');
    for (let i = 1; i < STAFF_MAX_FAILURES; i++) expect((await staffSignIn(s.email, 'wrong')).status).toBe(401);
    expect(await staffSignIn(s.email, 'wrong')).toMatchObject({ status: 429, json: { error: 'too_many_attempts' } });
    // Even the right password waits out the lock.
    expect((await staffSignIn(s.email)).status).toBe(429);
    await env.DB.prepare('update staff_users set locked_until = ? where id = ?').bind(Date.now() - 1, s.id).run();
    expect((await staffSignIn(s.email)).status).toBe(200);
  });

  it('refuses sign-in from another site', async () => {
    const s = await makeStaff('owner');
    const res = await call('/staff/sign-in', { body: { email: s.email, password: STAFF_PASSWORD }, headers: { Origin: 'https://evil.test' } });
    expect(res).toMatchObject({ status: 403, json: { error: 'bad_origin' } });
    const cookie = (await staffSession('owner')).cookie;
    const post = await call('/admin/staff', {
      body: { email: uniqueStaffEmail(), name: 'X', role: 'bench', password: 'long enough pass' },
      headers: { Cookie: cookie, Origin: 'https://evil.test' },
    });
    expect(post.status).toBe(403);
  });

  it('does not accept a customer session as a staff sign-in', async () => {
    const customer = await signUp();
    expect((await adminCall('/users', undefined, { cookie: `ffocws_staff=${customer.token}` })).status).toBe(401);
    expect((await call('/admin/users', { token: customer.token })).status).toBe(401);
  });

  it('signs out a session that has expired', async () => {
    const s = await staffSession('admin');
    await env.DB.prepare('update staff_sessions set expires_at = ? where staff_id = ?').bind(Date.now() - 1, s.id).run();
    expect((await adminCall('/users', undefined, { cookie: s.cookie })).status).toBe(401);
  });

  it('changes your own password and signs out other sessions', async () => {
    const s = await staffSession('support');
    const other = staffCookieFrom((await staffSignIn(s.email)).headers)!;
    const res = await call('/staff/me/password', {
      body: { currentPassword: STAFF_PASSWORD, newPassword: 'a brand new password' },
      headers: { Cookie: s.cookie, ...withOrigin },
    });
    expect(res.status).toBe(200);
    expect((await call('/staff/me', { headers: { Cookie: other } })).status).toBe(401);
    expect((await call('/staff/me', { headers: { Cookie: staffCookieFrom(res.headers)! } })).status).toBe(200);
    expect((await staffSignIn(s.email, 'a brand new password')).status).toBe(200);
  });
});

describe('roles', () => {
  async function customerId() {
    return (await signUp()).user.id as string;
  }

  const allowed = async (role: StaffRole, path: string, body?: unknown) => {
    const res = await adminCall(path, body, { as: role });
    return res.status !== 403;
  };

  it('bench sees devices and firmware only', async () => {
    expect(await allowed('bench', '/devices')).toBe(true);
    expect(await allowed('bench', '/firmware')).toBe(true);
    expect(await allowed('bench', '/users')).toBe(false);
    expect(await allowed('bench', `/users/${await customerId()}`)).toBe(false);
    expect(await allowed('bench', `/users/${await customerId()}/pause`, {})).toBe(false);
    expect(await allowed('bench', '/staff')).toBe(false);
  });

  it('bench registers flashed boards but only owners and admins unpair them', async () => {
    const deviceId = [...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, '0')).join('');
    const reg = await adminCall('/devices', { deviceId, feedback: 'led', firmwareVersion: '0.1.0' }, { as: 'bench' });
    expect(reg.status).toBe(201);
    const id = reg.json.device.id as string;
    expect(await allowed('bench', `/devices/${id}`)).toBe(true);
    expect(await allowed('bench', `/devices/${id}/setup-code`)).toBe(true);
    expect(await allowed('bench', `/devices/${id}/unpair`, {})).toBe(false);
    expect(await allowed('support', `/devices/${id}/unpair`, {})).toBe(false);
    expect(await allowed('admin', `/devices/${id}/unpair`, {})).toBe(true);
  });

  it('support can view, pause, resume a pause and send reset links, but not suspend or delete', async () => {
    const id = await customerId();
    expect(await allowed('support', '/users')).toBe(true);
    expect((await adminCall(`/users/${id}/pause`, {}, { as: 'support' })).status).toBe(200);
    expect((await adminCall(`/users/${id}/resume`, undefined, { as: 'support' })).status).toBe(200);
    expect(await allowed('support', `/users/${id}/password-help`)).toBe(true);
    expect((await adminCall(`/users/${id}/suspend`, {}, { as: 'support' })).json).toEqual({ error: 'forbidden' });
    expect(await allowed('support', `/users/${id}/delete`, {})).toBe(false);

    // A suspension is undone by someone who may suspend.
    await adminCall(`/users/${id}/suspend`, {}, { as: 'admin' });
    expect(await allowed('support', `/users/${id}/resume`)).toBe(false);
    expect((await adminCall(`/users/${id}/resume`, undefined, { as: 'admin' })).status).toBe(200);
    expect(await allowed('support', '/devices')).toBe(false);
    expect(await allowed('support', '/staff')).toBe(false);
  });

  it('admin can suspend and schedule deletion, but not delete now or manage staff', async () => {
    const id = await customerId();
    expect((await adminCall(`/users/${id}/suspend`, {}, { as: 'admin' })).status).toBe(200);
    expect((await adminCall(`/users/${id}/delete`, { immediate: true }, { as: 'admin' })).status).toBe(403);
    expect((await adminCall(`/users/${id}/delete`, {}, { as: 'admin' })).json.user.status).toBe('pending_deletion');
    expect(await allowed('admin', '/devices')).toBe(true);
    expect(await allowed('admin', '/staff')).toBe(false);
  });

  it('owner can delete an account now', async () => {
    const id = await customerId();
    expect((await adminCall(`/users/${id}/delete`, { immediate: true }, { as: 'owner' })).json).toEqual({ deleted: true });
  });
});

describe('managing staff', () => {
  it('owner adds someone, changes their role, disables and re-enables them', async () => {
    const email = uniqueStaffEmail('new');
    const add = await adminCall('/staff', { email, name: 'New Person', role: 'bench', password: 'temporary password' });
    expect(add.status).toBe(201);
    const id = add.json.staff.id as string;
    expect((await adminCall('/staff', { email, name: 'Again', role: 'bench', password: 'temporary password' })).json).toEqual({
      error: 'email_taken',
    });
    expect((await adminCall('/staff', { email: uniqueStaffEmail(), name: 'X', role: 'boss', password: 'temporary password' })).json).toEqual({
      error: 'invalid_role',
    });

    const signedIn = staffCookieFrom((await staffSignIn(email, 'temporary password')).headers)!;
    expect((await adminCall('/users', undefined, { cookie: signedIn })).status).toBe(403);
    expect((await adminCall(`/staff/${id}`, { role: 'support' })).json.staff.role).toBe('support');
    expect((await adminCall('/users', undefined, { cookie: signedIn })).status).toBe(200);

    expect((await adminCall(`/staff/${id}/disable`, {})).json.staff.disabled).toBe(true);
    expect((await adminCall('/users', undefined, { cookie: signedIn })).status).toBe(401);
    expect((await staffSignIn(email, 'temporary password')).json).toEqual({ error: 'invalid_credentials' });

    await adminCall(`/staff/${id}/enable`, {});
    expect((await staffSignIn(email, 'temporary password')).status).toBe(200);

    const log = await env.DB.prepare("select action from admin_audit_log where target_type = 'staff' and target_id = ? order by id")
      .bind(id)
      .all<{ action: string }>();
    expect(log.results.map((r) => r.action)).toEqual(
      expect.arrayContaining(['staff.add', 'staff.update', 'staff.disable', 'staff.enable', 'staff.sign_in']),
    );
  });

  it('owner resets a password, which signs them out', async () => {
    const s = await staffSession('admin');
    expect((await adminCall(`/staff/${s.id}/password`, { password: 'reset by the owner' })).status).toBe(200);
    expect((await adminCall('/users', undefined, { cookie: s.cookie })).status).toBe(401);
    expect((await staffSignIn(s.email, 'reset by the owner')).status).toBe(200);
  });

  it('never leaves the team without an enabled owner', async () => {
    // Other tests in this file made owners too; disable them so this one is the last.
    const me = await staffSession('owner');
    const others = await env.DB.prepare("select id from staff_users where role = 'owner' and disabled_at is null and id <> ?")
      .bind(me.id)
      .all<{ id: string }>();
    for (const o of others.results) {
      expect((await adminCall(`/staff/${o.id}/disable`, {}, { cookie: me.cookie })).status).toBe(200);
    }
    expect((await adminCall(`/staff/${me.id}`, { role: 'admin' }, { cookie: me.cookie })).json).toEqual({ error: 'last_owner' });
    expect((await adminCall(`/staff/${me.id}/disable`, {}, { cookie: me.cookie })).json).toEqual({ error: 'cannot_disable_self' });
    expect((await adminCall(`/staff/${me.id}`, { name: 'Still owner' }, { cookie: me.cookie })).status).toBe(200);
  });
});
