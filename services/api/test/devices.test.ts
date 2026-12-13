import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { call, env, signUp } from './helpers';
import { adminCall, mockAccessCerts } from './admin-helpers';
import { MAX_FAILED_PAIR_ATTEMPTS } from '../src/lib/devices';

beforeEach(mockAccessCerts);
afterEach(() => vi.restoreAllMocks());

let n = 0;
/** A fresh 12-hex dockId per call. */
const newDockId = () => `a0${Date.now().toString(16).slice(-6)}${(++n).toString(16).padStart(4, '0')}`;
const otherCode = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');

/** Admin registers a freshly flashed board; returns its id and setup code. */
async function flash(id = newDockId(), feedback = 'buzzer') {
  const res = await adminCall('/devices', { deviceId: id, feedback, firmwareVersion: '0.1.0' });
  expect(res.status).toBe(201);
  return { id, code: res.json.setupCode as string, res };
}

const pair = (token: string, deviceId: string, setupCode: string) =>
  call('/v1/devices/pair', { token, body: { deviceId, setupCode } });

describe('admin registers a board after flashing', () => {
  it('returns a 6-digit setup code once and stores only its hash', async () => {
    const { id, code, res } = await flash();
    expect((await adminCall('/devices', { deviceId: newDockId(), feedback: 'off', firmwareVersion: '0.1.0' })).status).toBe(201);
    expect(code).toMatch(/^\d{6}$/);
    expect(res.json.device).toMatchObject({
      id,
      mac: id.toUpperCase().match(/../g)!.join(':'),
      board: 'FfocwsB-1',
      feedback: 'buzzer',
      firmwareVersion: '0.1.0',
      flashedBy: 'owen@example.test',
      owner: null,
      pairedAt: null,
    });
    const row = await env.DB.prepare('select * from devices where id = ?').bind(id).first<Record<string, unknown>>();
    expect(JSON.stringify(row)).not.toContain(`"${code}"`);
    expect(row!.setup_code_hash).toMatch(/^[0-9a-f]{64}$/);
    const log = await env.DB.prepare("select action from admin_audit_log where target_id = ? and target_type = 'device'")
      .bind(id)
      .all();
    expect(log.results).toEqual([{ action: 'device.register' }]);
  });

  it('accepts the MAC with colons and normalises it', async () => {
    const id = newDockId();
    const res = await adminCall('/devices', {
      deviceId: id.toUpperCase().match(/../g)!.join(':'),
      feedback: 'both',
      firmwareVersion: '0.1.0',
    });
    expect(res.status).toBe(201);
    expect(res.json.device.id).toBe(id);
  });

  it('validates input', async () => {
    const ok = { deviceId: newDockId(), feedback: 'led', firmwareVersion: '0.1.0' };
    for (const [patch, code] of [
      [{ deviceId: 'nope' }, 'invalid_device_id'],
      [{ deviceId: '000000000000' }, 'invalid_device_id'],
      [{ feedback: 'siren' }, 'invalid_feedback'],
      [{ firmwareVersion: '' }, 'invalid_firmware_version'],
      [{ board: 'bad board!' }, 'invalid_board'],
    ] as const) {
      expect(await adminCall('/devices', { ...ok, ...patch })).toMatchObject({ status: 400, json: { error: code } });
    }
  });

  it('re-registering (re-flash) issues a new code and keeps the owner', async () => {
    const { id, code } = await flash();
    const a = await signUp();
    expect((await pair(a.token, id, code)).status).toBe(201);

    const again = await adminCall('/devices', { deviceId: id, feedback: 'led', firmwareVersion: '0.2.0' });
    expect(again.status).toBe(200);
    expect(again.json.device).toMatchObject({ feedback: 'led', firmwareVersion: '0.2.0', owner: { id: a.user.id } });
    const b = await signUp();
    if (again.json.setupCode !== code) {
      expect((await pair(b.token, id, code)).json.error).toBe('invalid_setup_code');
    }
    expect((await pair(b.token, id, again.json.setupCode)).json.error).toBe('device_already_paired');
  });
});

describe('pairing from the app', () => {
  it('pairs with the right code, is idempotent, and refuses a second account', async () => {
    const { id, code } = await flash();
    const a = await signUp();
    const b = await signUp();

    expect(await pair(a.token, id, otherCode(code))).toMatchObject({ status: 400, json: { error: 'invalid_setup_code' } });
    const ok = await pair(a.token, id, `${code.slice(0, 3)} ${code.slice(3)}`);
    expect(ok.status).toBe(201);
    expect(ok.json.device).toMatchObject({ id, name: null, feedback: 'buzzer' });
    expect((await pair(a.token, id, code)).status).toBe(200);
    expect(await pair(b.token, id, code)).toMatchObject({ status: 409, json: { error: 'device_already_paired' } });

    expect((await call('/v1/devices', { token: a.token })).json.devices.map((d: any) => d.id)).toEqual([id]);
    expect((await call('/v1/devices', { token: b.token })).json.devices).toEqual([]);
  });

  it('gives the same answer for an unknown dock as for a wrong code', async () => {
    const a = await signUp();
    expect(await pair(a.token, newDockId(), '123456')).toMatchObject({ status: 400, json: { error: 'invalid_setup_code' } });
    expect((await pair(a.token, 'not-a-mac', '123456')).json.error).toBe('invalid_device_id');
    expect((await pair(a.token, newDockId(), '12345')).json.error).toBe('invalid_setup_code');
  });

  it('locks a dock for 15 minutes after 5 wrong codes', async () => {
    const { id, code } = await flash();
    const a = await signUp();
    for (let i = 0; i < MAX_FAILED_PAIR_ATTEMPTS; i++) {
      expect((await pair(a.token, id, otherCode(code))).status).toBe(400);
    }
    expect(await pair(a.token, id, code)).toMatchObject({ status: 429, json: { error: 'too_many_attempts' } });
    expect((await adminCall(`/devices/${id}`)).json.device.pairingLocked).toBe(true);

    await env.DB.prepare('update devices set pair_locked_until = ? where id = ?').bind(Date.now() - 1, id).run();
    expect((await pair(a.token, id, code)).status).toBe(201);
  });

  it('needs a real sign-in and an active account', async () => {
    const { id, code } = await flash();
    const a = await signUp();
    const pat = (await call('/v1/me/tokens', { token: a.token, body: { name: 'iPhone' } })).json.token;
    expect(await pair(pat, id, code)).toMatchObject({ status: 403, json: { error: 'session_required' } });

    await adminCall(`/users/${a.user.id}/pause`, {});
    expect(await pair(a.token, id, code)).toMatchObject({ status: 403, json: { error: 'account_paused' } });
    await adminCall(`/users/${a.user.id}/resume`);
    expect((await pair(a.token, id, code)).status).toBe(201);
  });

  it('owner renames, reports what the dock says, and unpairs so someone else can pair', async () => {
    const { id, code } = await flash();
    const a = await signUp();
    const b = await signUp();
    await pair(a.token, id, code);

    const patched = await call(`/v1/devices/${id}`, {
      method: 'PATCH',
      token: a.token,
      body: { name: '  Desk  ', feedback: 'both', firmwareVersion: '0.1.1' },
    });
    expect(patched.json.device).toMatchObject({ name: 'Desk', feedback: 'both', firmwareVersion: '0.1.1' });
    expect(patched.json.device.lastSeenAt).not.toBeNull();
    expect((await call(`/v1/devices/${id}`, { method: 'PATCH', token: a.token, body: { feedback: 'x' } })).json.error).toBe(
      'invalid_feedback',
    );

    // Someone else's dock looks like it doesn't exist.
    expect((await call(`/v1/devices/${id}`, { token: b.token })).status).toBe(404);
    expect((await call(`/v1/devices/${id}`, { method: 'DELETE', token: b.token })).status).toBe(404);

    expect((await call(`/v1/devices/${id}`, { method: 'DELETE', token: a.token })).status).toBe(204);
    expect((await call('/v1/devices', { token: a.token })).json.devices).toEqual([]);
    const taken = await pair(b.token, id, code);
    expect(taken.status).toBe(201);
    expect(taken.json.device.name).toBeNull(); // the old owner's name for it is gone
  });

  it('a paused account can still unpair', async () => {
    const { id, code } = await flash();
    const a = await signUp();
    await pair(a.token, id, code);
    await adminCall(`/users/${a.user.id}/pause`, {});
    expect((await call(`/v1/devices/${id}`, { method: 'PATCH', token: a.token, body: { name: 'x' } })).status).toBe(403);
    expect((await call(`/v1/devices/${id}`, { method: 'DELETE', token: a.token })).status).toBe(204);
  });

  it('deleting the owner frees the dock and keeps its record', async () => {
    const { id, code } = await flash();
    const a = await signUp();
    await pair(a.token, id, code);
    await adminCall(`/users/${a.user.id}/delete`, { immediate: true });
    const res = await adminCall(`/devices/${id}`);
    expect(res.json.device).toMatchObject({ id, owner: null, userId: null });
    const b = await signUp();
    expect((await pair(b.token, id, code)).status).toBe(201);
  });
});

describe('admin docks', () => {
  it('lists with owners, searches, filters and counts', async () => {
    const one = await flash();
    const two = await flash();
    const a = await signUp();
    await pair(a.token, one.id, one.code);

    const all = (await adminCall('/devices')).json.devices.map((d: any) => d.id);
    expect(all).toEqual(expect.arrayContaining([one.id, two.id]));
    expect((await adminCall(`/devices?q=${one.id.toUpperCase().match(/../g)!.join(':')}`)).json.devices[0].id).toBe(one.id);
    const byOwner = await adminCall(`/devices?q=${encodeURIComponent(a.email)}`);
    expect(byOwner.json.devices).toHaveLength(1);
    expect(byOwner.json.devices[0]).toMatchObject({ id: one.id, owner: { id: a.user.id, email: a.email } });
    expect(byOwner.json.counts).toEqual({ all: 1, paired: 1, unpaired: 0 });

    const unpaired = await adminCall(`/devices?paired=false&q=${two.id}`);
    expect(unpaired.json.devices.map((d: any) => d.id)).toEqual([two.id]);
    expect((await adminCall('/devices?paired=maybe')).json.error).toBe('invalid_paired');
  });

  it('issues a new setup code and unpairs, with audit entries', async () => {
    const { id, code } = await flash();
    const a = await signUp();
    await pair(a.token, id, code);

    const rotated = await adminCall(`/devices/${id}/setup-code`);
    expect(rotated.json.setupCode).toMatch(/^\d{6}$/);
    expect(rotated.json.device.owner).toMatchObject({ id: a.user.id });

    const released = await adminCall(`/devices/${id}/unpair`, { reason: 'sold on' });
    expect(released.json.device).toMatchObject({ owner: null, pairedAt: null });
    expect((await adminCall(`/devices/${id}/unpair`)).json.error).toBe('not_paired');
    expect((await adminCall('/devices/zzzz')).status).toBe(404);

    const b = await signUp();
    expect((await pair(b.token, id, rotated.json.setupCode)).status).toBe(201);
    const log = await env.DB.prepare('select action from admin_audit_log where target_id = ? order by id').bind(id).all();
    expect(log.results.map((r) => r.action)).toEqual(['device.register', 'device.setup_code', 'device.unpair']);
  });
});

describe('focus sessions on a dock', () => {
  it('start then end with the same id; a late start retry does not reopen it', async () => {
    const { id: dock, code } = await flash();
    const a = await signUp();
    await pair(a.token, dock, code);
    const sid = crypto.randomUUID();
    const start = Date.now() - 1_500_000;

    const post = (s: Record<string, unknown>) => call('/v1/sessions', { token: a.token, body: { sessions: [{ id: sid, ...s }] } });
    expect((await post({ startedAt: start, deviceId: dock })).json).toEqual({ received: 1 });
    let list = (await call('/v1/sessions', { token: a.token })).json;
    expect(list.sessions[0]).toMatchObject({ id: sid, deviceId: dock, endedAt: null, durationSeconds: null });

    await post({ startedAt: new Date(start).toISOString(), endedAt: start + 1_500_000, endReason: 'lifted' });
    await post({ startedAt: start, deviceId: dock }); // retry of the start arriving late
    list = (await call('/v1/sessions', { token: a.token })).json;
    expect(list.sessions[0]).toMatchObject({ deviceId: dock, durationSeconds: 1500, endReason: 'lifted' });
    expect(list.sessions[0].endedAt).not.toBeNull();

    const dev = (await call(`/v1/devices/${dock}`, { token: a.token })).json.device;
    expect(dev.lastSeenAt).not.toBeNull();
  });

  it("ignores a dock that isn't the caller's", async () => {
    const { id: dock, code } = await flash();
    const a = await signUp();
    const b = await signUp();
    await pair(a.token, dock, code);
    const sid = crypto.randomUUID();
    await call('/v1/sessions', { token: b.token, body: { sessions: [{ id: sid, startedAt: Date.now(), deviceId: dock }] } });
    expect((await call('/v1/sessions', { token: b.token })).json.sessions[0]).toMatchObject({ id: sid, deviceId: null });
    expect(
      (await call('/v1/sessions', { token: b.token, body: { sessions: [{ id: 'x', startedAt: Date.now(), deviceId: 'zz' }] } })).json
        .error,
    ).toBe('invalid_device_id');
  });

  it('pages history newest first', async () => {
    const a = await signUp();
    const base = Date.now() - 10 * 3_600_000;
    const sessions = Array.from({ length: 5 }, (_, i) => ({
      id: crypto.randomUUID(),
      startedAt: base + i * 3_600_000,
      endedAt: base + i * 3_600_000 + 600_000,
      endReason: 'lifted',
    }));
    await call('/v1/sessions', { token: a.token, body: { sessions } });
    const p1 = (await call('/v1/sessions?limit=3', { token: a.token })).json;
    expect(p1.sessions.map((s: any) => s.id)).toEqual([sessions[4]!.id, sessions[3]!.id, sessions[2]!.id]);
    const p2 = (await call(`/v1/sessions?limit=3&before=${encodeURIComponent(p1.nextBefore)}`, { token: a.token })).json;
    expect(p2.sessions.map((s: any) => s.id)).toEqual([sessions[1]!.id, sessions[0]!.id]);
    expect(p2.nextBefore).toBeNull();
    expect((await call('/v1/sessions?before=nonsense', { token: a.token })).json.error).toBe('invalid_before');
  });
});

describe('customer profile and admin customer view', () => {
  it('name is set from the app or website and searchable in admin', async () => {
    const a = await signUp();
    const res = await call('/v1/me', { method: 'PATCH', token: a.token, body: { name: 'Siân  Owen' } });
    expect(res.json.user).toMatchObject({ name: 'Siân Owen', language: 'en' });
    expect((await call('/v1/me', { method: 'PATCH', token: a.token, body: { name: 'x'.repeat(81) } })).json.error).toBe(
      'invalid_name',
    );
    const found = await adminCall(`/users?q=${encodeURIComponent('siân owen')}`);
    expect(found.json.users.map((u: any) => u.id)).toContain(a.user.id);
    expect((await call('/v1/me', { method: 'PATCH', token: a.token, body: { name: null } })).json.user.name).toBeNull();
  });

  it('status counts follow the search but not the status filter', async () => {
    const a = await signUp();
    await adminCall(`/users/${a.user.id}/pause`, {});
    const res = await adminCall(`/users?status=active&q=${encodeURIComponent(a.email)}`);
    expect(res.json.users).toEqual([]);
    expect(res.json.statusCounts).toEqual({ all: 1, active: 0, paused: 1, suspended: 0, pending_deletion: 0 });
  });

  it('customer detail shows docks, recent sessions and focus totals', async () => {
    const { id: dock, code } = await flash();
    const a = await signUp();
    await pair(a.token, dock, code);
    const t = Date.now() - 7_200_000;
    await call('/v1/sessions', {
      token: a.token,
      body: {
        sessions: [
          { id: crypto.randomUUID(), startedAt: t, endedAt: t + 900_000, endReason: 'lifted', deviceId: dock },
          { id: crypto.randomUUID(), startedAt: t + 3_600_000, deviceId: dock },
        ],
      },
    });
    const res = await adminCall(`/users/${a.user.id}`);
    expect(res.json.counts).toEqual({ tokens: 0, focusSessions: 2, devices: 1 });
    expect(res.json.focus).toEqual({ totalSeconds: 900, lastStartedAt: new Date(t + 3_600_000).toISOString() });
    expect(res.json.devices).toHaveLength(1);
    expect(res.json.devices[0]).toMatchObject({ id: dock, userId: a.user.id });
    expect(res.json.recentSessions).toHaveLength(2);
    expect((await adminCall(`/users/${a.user.id}/sessions?limit=1`)).json.nextBefore).not.toBeNull();

    const d = await adminCall(`/devices/${dock}`);
    expect(d.json.counts).toEqual({ focusSessions: 2 });
    expect(d.json.device.owner).toMatchObject({ id: a.user.id, email: a.email });
  });
});
