import { describe, expect, it } from 'vitest';
import { call, env, signUp } from './helpers';

describe('personal access tokens', () => {
  it('create, list, use, revoke', async () => {
    const { token: session } = await signUp();
    const created = await call('/v1/me/tokens', { token: session, body: { name: 'iPhone Shortcut' } });
    expect(created.status).toBe(201);
    const pat = created.json.token as string;
    expect(pat).toMatch(/^fpat_/);
    expect(created.json.prefix).toBe(pat.slice(0, 9));

    const list = await call('/v1/me/tokens', { token: session });
    expect(list.json.tokens).toHaveLength(1);
    expect(list.json.tokens[0]).toMatchObject({ id: created.json.id, name: 'iPhone Shortcut' });
    expect(JSON.stringify(list.json)).not.toContain(pat);

    // What the Shortcut does with it.
    expect((await call('/v1/me', { token: pat })).status).toBe(200);
    const sync = await call('/v1/sessions', {
      token: pat,
      body: { sessions: [{ id: crypto.randomUUID(), startedAt: Date.now() - 60_000, endedAt: Date.now(), endReason: 'lifted' }] },
    });
    expect(sync).toMatchObject({ status: 200, json: { received: 1 } });
    expect((await call('/v1/me/tokens', { token: session })).json.tokens[0].lastUsedAt).not.toBeNull();

    expect((await call(`/v1/me/tokens/${created.json.id}`, { method: 'DELETE', token: session })).status).toBe(204);
    expect((await call('/v1/me', { token: pat })).status).toBe(401);
    expect((await call('/v1/me/tokens', { token: session })).json.tokens).toHaveLength(0);
  });

  it('are stored hashed', async () => {
    const { token: session } = await signUp();
    const { token: pat } = (await call('/v1/me/tokens', { token: session, body: { name: 'x' } })).json;
    const row = await env.DB.prepare('select token_hash from personal_access_tokens where token_hash = ?').bind(pat).first();
    expect(row).toBeNull();
  });

  it('cannot manage tokens or the account', async () => {
    const { token: session } = await signUp();
    const { token: pat } = (await call('/v1/me/tokens', { token: session, body: { name: 'x' } })).json;
    const refused = { status: 403, json: { error: 'session_required' } };
    expect(await call('/v1/me/tokens', { token: pat })).toMatchObject(refused);
    expect(await call('/v1/me/tokens', { token: pat, body: { name: 'y' } })).toMatchObject(refused);
    expect(await call('/v1/me', { method: 'PATCH', token: pat, body: { language: 'cy' } })).toMatchObject(refused);
    expect(await call('/v1/me/password', { method: 'PUT', token: pat, body: { newPassword: 'long enough pw' } })).toMatchObject(refused);
  });

  it("cannot revoke someone else's token", async () => {
    const a = await signUp();
    const b = await signUp();
    const { id } = (await call('/v1/me/tokens', { token: a.token, body: { name: 'a' } })).json;
    expect((await call(`/v1/me/tokens/${id}`, { method: 'DELETE', token: b.token })).status).toBe(404);
    expect((await call('/v1/me/tokens', { token: a.token })).json.tokens).toHaveLength(1);
  });

  it('needs a name', async () => {
    const { token } = await signUp();
    expect((await call('/v1/me/tokens', { token, body: {} })).json.error).toBe('invalid_name');
  });
});

describe('focus session sync', () => {
  it('upserts by the phone-made id and leaves other accounts alone', async () => {
    const a = await signUp();
    const b = await signUp();
    const id = crypto.randomUUID();
    const start = Date.now() - 3_600_000;
    await call('/v1/sessions', { token: a.token, body: { sessions: [{ id, startedAt: start }] } });
    await call('/v1/sessions', { token: a.token, body: { sessions: [{ id, startedAt: start, endedAt: start + 1_800_000 }] } });
    await call('/v1/sessions', { token: b.token, body: { sessions: [{ id, startedAt: start, endedAt: start + 60_000 }] } });

    const row = await env.DB.prepare('select user_id, duration_seconds from focus_sessions where id = ?').bind(id).first();
    expect(row).toEqual({ user_id: a.user.id, duration_seconds: 1800 });
  });

  it('validates the batch', async () => {
    const { token } = await signUp();
    expect((await call('/v1/sessions', { token, body: { sessions: [] } })).json.error).toBe('invalid_sessions');
    expect((await call('/v1/sessions', { token, body: { sessions: [{ id: 'x', startedAt: 'nope' }] } })).json.error).toBe(
      'invalid_started_at',
    );
  });
});
