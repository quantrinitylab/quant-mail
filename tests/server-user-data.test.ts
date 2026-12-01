import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { createQuantMailServer, type QuantMailServerInstance } from '../src/index.js';

const AUTH_SECRET = 'test-auth-secret-user-data-routes-2026';
const activeServers: QuantMailServerInstance[] = [];

afterEach(async () => {
  while (activeServers.length > 0) {
    const srv = activeServers.pop();
    if (srv) await srv.close();
  }
});

async function startServer(): Promise<{ app: QuantMailServerInstance; url: string }> {
  const app = createQuantMailServer({ authSecret: AUTH_SECRET });
  activeServers.push(app);
  const { url } = await app.listen(0, '127.0.0.1');
  return { app, url };
}

async function signup(url: string, handle: string): Promise<{ token: string; userId: string }> {
  const email = `${handle}@example.com`;
  const post = (path: string, body: unknown) =>
    fetch(`${url}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  const start = (await (await post('/v1/auth/signup/start', { email })).json()) as { code: string };
  const verify = (await (await post('/v1/auth/signup/verify', { email, code: start.code })).json()) as {
    verificationToken: string;
  };
  const completeRes = await post('/v1/auth/signup/complete', {
    verificationToken: verify.verificationToken,
    handle,
    displayName: handle,
    password: 'Correct-Horse-Battery-Staple-2026',
  });
  expect(completeRes.status).toBe(200);
  const complete = (await completeRes.json()) as { token: string; user: { id: string } };
  return { token: complete.token, userId: complete.user.id };
}

function api(url: string, token: string) {
  return (path: string, init: { method?: string; body?: unknown } = {}) =>
    fetch(`${url}${path}`, {
      method: init.method ?? 'GET',
      headers: {
        authorization: `Bearer ${token}`,
        ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: init.body === undefined ? undefined : typeof init.body === 'string' ? init.body : JSON.stringify(init.body),
    });
}

describe('QuantMail user-data routes', () => {
  it('requires authentication', async () => {
    const { url } = await startServer();
    const res = await fetch(`${url}/v1/labels`);
    expect(res.status).toBe(401);
  });

  it('supports labels CRUD with 409 on duplicate names, scoped per user', async () => {
    const { url } = await startServer();
    const alice = await signup(url, 'alice');
    const bob = await signup(url, 'bob');
    const call = api(url, alice.token);

    const created = await call('/v1/labels', { method: 'POST', body: { name: 'Work', color: '#ff0000' } });
    expect(created.status).toBe(201);
    const { label } = (await created.json()) as { label: { id: string; name: string; color: string } };
    expect(label.name).toBe('Work');

    const dup = await call('/api/v1/labels', { method: 'POST', body: { name: 'work' } });
    expect(dup.status).toBe(409);
    const dupBody = (await dup.json()) as { error: { code: string; message: string } };
    expect(dupBody.error.code).toBe('LABEL_EXISTS');

    const patched = await call(`/v1/labels/${label.id}`, { method: 'PATCH', body: { name: 'Projects' } });
    expect(patched.status).toBe(200);
    expect(((await patched.json()) as { label: { name: string } }).label.name).toBe('Projects');

    const list = (await (await call('/v1/labels')).json()) as { labels: Array<{ id: string }>; total: number };
    expect(list.total).toBe(1);

    const bobList = (await (await api(url, bob.token)('/v1/labels')).json()) as { total: number };
    expect(bobList.total).toBe(0);
    const bobDelete = await api(url, bob.token)(`/v1/labels/${label.id}`, { method: 'DELETE' });
    expect(bobDelete.status).toBe(404);

    const missingPatch = await call('/v1/labels/does-not-exist', { method: 'PATCH', body: { name: 'X' } });
    expect(missingPatch.status).toBe(404);

    const del = await call(`/v1/labels/${label.id}`, { method: 'DELETE' });
    expect(del.status).toBe(200);
    expect(((await (await call('/v1/labels')).json()) as { total: number }).total).toBe(0);
  });

  it('serves saved views CRUD', async () => {
    const { url } = await startServer();
    const { token } = await signup(url, 'carol');
    const call = api(url, token);
    const created = await call('/v1/views', { method: 'POST', body: { name: 'Unread', filters: { unread: true } } });
    expect(created.status).toBe(201);
    const { view } = (await created.json()) as { view: { id: string } };
    const patched = await call(`/v1/views/${view.id}`, { method: 'PATCH', body: { name: 'Unread mail' } });
    expect(patched.status).toBe(200);
    expect(((await (await call('/v1/views')).json()) as { total: number }).total).toBe(1);
    expect((await call(`/v1/views/${view.id}`, { method: 'DELETE' })).status).toBe(200);
  });

  it('validates prefs and returns 400 for invalid values', async () => {
    const { url } = await startServer();
    const { token } = await signup(url, 'dave');
    const call = api(url, token);

    const initial = (await (await call('/v1/prefs')).json()) as { prefs: { theme: string } };
    expect(initial.prefs.theme).toBe('system');

    const updated = await call('/v1/prefs', { method: 'PUT', body: { theme: 'dark', undoSendSeconds: 10 } });
    expect(updated.status).toBe(200);
    expect(((await updated.json()) as { prefs: { theme: string } }).prefs.theme).toBe('dark');

    const badValue = await call('/v1/prefs', { method: 'PUT', body: { theme: 'neon' } });
    expect(badValue.status).toBe(400);
    expect(((await badValue.json()) as { error: { code: string } }).error.code).toBe('INVALID_PREFS');

    const unknownKey = await call('/v1/prefs', { method: 'PUT', body: { nope: true } });
    expect(unknownKey.status).toBe(400);

    const after = (await (await call('/v1/prefs')).json()) as { prefs: { theme: string } };
    expect(after.prefs.theme).toBe('dark');
  });

  it('blocks and unblocks senders with URL-decoded emails', async () => {
    const { url } = await startServer();
    const { token } = await signup(url, 'erin');
    const call = api(url, token);

    const add = await call('/v1/blocked-senders', { method: 'POST', body: { email: 'Spam+X@Example.com' } });
    expect(add.status).toBe(201);
    const list = (await (await call('/v1/blocked-senders')).json()) as {
      blockedSenders: Array<{ email: string }>;
    };
    expect(list.blockedSenders.map((b) => b.email)).toEqual(['spam+x@example.com']);

    const del = await call(`/v1/blocked-senders/${encodeURIComponent('spam+x@example.com')}`, { method: 'DELETE' });
    expect(del.status).toBe(200);
    expect(((await (await call('/v1/blocked-senders')).json()) as { total: number }).total).toBe(0);

    const missing = await call(`/v1/blocked-senders/${encodeURIComponent('nobody@example.com')}`, { method: 'DELETE' });
    expect(missing.status).toBe(404);
  });

  it('covers feedback, announcements, push devices, referrals and support', async () => {
    const { app, url } = await startServer();
    const { token } = await signup(url, 'frank');
    const call = api(url, token);

    const fb = await call('/v1/feedback', { method: 'POST', body: { category: 'bug', message: 'Broken', rating: 4 } });
    expect(fb.status).toBe(201);
    expect(((await fb.json()) as { feedback: { kind: string } }).feedback.kind).toBe('bug');
    expect((await call('/v1/feedback', { method: 'POST', body: { kind: 'idea', message: 'x', rating: 9 } })).status).toBe(400);

    const ann = app.userDataStore.createAnnouncement({ title: 'Hello', body: 'New features' });
    const anns = (await (await call('/v1/announcements')).json()) as { unseen: number };
    expect(anns.unseen).toBe(1);
    expect((await call(`/v1/announcements/${ann.id}/seen`, { method: 'POST' })).status).toBe(200);
    expect(((await (await call('/v1/announcements')).json()) as { unseen: number }).unseen).toBe(0);
    expect((await call('/v1/announcements/missing/seen', { method: 'POST' })).status).toBe(404);

    const dev = await call('/v1/push/devices', { method: 'POST', body: { token: 'tok/1', platform: 'ios' } });
    expect(dev.status).toBe(201);
    expect((await call('/v1/push/devices', { method: 'POST', body: { token: 't', platform: 'pc' } })).status).toBe(400);
    expect((await call(`/v1/push/devices/${encodeURIComponent('tok/1')}`, { method: 'DELETE' })).status).toBe(200);

    const ref = (await (await call('/v1/referrals')).json()) as { referral: { code: string; invitedCount: number } };
    expect(ref.referral.code).toBeTruthy();
    expect(ref.referral.invitedCount).toBe(0);

    const sup = await call('/v1/support/messages', { method: 'POST', body: { body: 'Help me' } });
    expect(sup.status).toBe(201);
    const msgs = (await (await call('/v1/support/messages')).json()) as { messages: Array<{ from: string }> };
    expect(msgs.messages).toHaveLength(1);
    expect(msgs.messages[0]?.from).toBe('user');
  });

  it('revokes the current token on logout so it then returns 401', async () => {
    const { url } = await startServer();
    const { token } = await signup(url, 'grace');
    const call = api(url, token);

    expect((await call('/v1/prefs')).status).toBe(200);
    const logout = await call('/v1/auth/logout', { method: 'POST' });
    expect(logout.status).toBe(200);

    const after = await call('/v1/prefs');
    expect(after.status).toBe(401);
    expect(((await after.json()) as { error: { code: string } }).error.code).toBe('TOKEN_REVOKED');
    expect((await call('/v1/auth/me')).status).toBe(401);
    expect((await call('/v1/auth/logout', { method: 'POST' })).status).toBe(401);

    // A fresh login still works.
    const login = await fetch(`${url}/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ identifier: 'grace', password: 'Correct-Horse-Battery-Staple-2026' }),
    });
    const fresh = ((await login.json()) as { token: string }).token;
    expect((await api(url, fresh)('/v1/prefs')).status).toBe(200);
  });

  it('revokes jti-less tokens by hash', async () => {
    const { url } = await startServer();
    const payloadB64 = Buffer.from(JSON.stringify({ ownerId: 'usr_legacy' })).toString('base64url');
    const sig = createHmac('sha256', AUTH_SECRET).update(payloadB64).digest('base64url');
    const call = api(url, `${payloadB64}.${sig}`);
    expect((await call('/v1/labels')).status).toBe(200);
    expect((await call('/v1/auth/logout', { method: 'POST' })).status).toBe(200);
    expect((await call('/v1/labels')).status).toBe(401);
  });

  it('returns 413 for oversized non-mail bodies but allows larger mail draft bodies', async () => {
    const { url } = await startServer();
    const { token } = await signup(url, 'heidi');
    const call = api(url, token);
    const big = JSON.stringify({ name: 'x'.repeat(2_200_000) });

    const tooLarge = await call('/v1/labels', { method: 'POST', body: big });
    expect(tooLarge.status).toBe(413);
    expect(((await tooLarge.json()) as { error: { code: string } }).error.code).toBe('PAYLOAD_TOO_LARGE');

    const draft = await call('/v1/mail/drafts', {
      method: 'POST',
      body: { to: ['someone@example.com'], subject: 'Big', body: 'y'.repeat(3_000_000) },
    });
    expect(draft.status).not.toBe(413);
  });
});
