import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createQuantMailServer, type QuantMailServerInstance } from '../src/index.js';

const AUTH_SECRET = 'test-auth-secret-persistence-restart-2026';
const PASSWORD = 'Correct-Horse-Battery-Staple-2026';
const activeServers: QuantMailServerInstance[] = [];
const tempDirs: string[] = [];

afterEach(async () => {
  while (activeServers.length > 0) {
    const srv = activeServers.pop();
    if (srv) await srv.close();
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

async function boot(dbPath: string): Promise<{ app: QuantMailServerInstance; url: string }> {
  const app = createQuantMailServer({ authSecret: AUTH_SECRET, dbPath });
  activeServers.push(app);
  const { url } = await app.listen(0, '127.0.0.1');
  return { app, url };
}

async function stop(app: QuantMailServerInstance): Promise<void> {
  const index = activeServers.indexOf(app);
  if (index >= 0) activeServers.splice(index, 1);
  await app.close();
}

function post(url: string, path: string, body: unknown, token?: string) {
  return fetch(`${url}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
}

function call(url: string, token: string, path: string, init: { method?: string; body?: unknown } = {}) {
  return fetch(`${url}${path}`, {
    method: init.method ?? 'GET',
    headers: {
      authorization: `Bearer ${token}`,
      ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}

async function signup(url: string, handle: string): Promise<{ token: string; userId: string }> {
  const email = `${handle}@example.com`;
  const start = (await (await post(url, '/v1/auth/signup/start', { email })).json()) as { code: string };
  const verify = (await (await post(url, '/v1/auth/signup/verify', { email, code: start.code })).json()) as {
    verificationToken: string;
  };
  const res = await post(url, '/v1/auth/signup/complete', {
    verificationToken: verify.verificationToken,
    handle,
    displayName: handle,
    password: PASSWORD,
  });
  expect(res.status).toBe(200);
  const body = (await res.json()) as { token: string; user: { id: string } };
  return { token: body.token, userId: body.user.id };
}

async function login(url: string, identifier: string): Promise<string> {
  const res = await post(url, '/v1/auth/login', { identifier, password: PASSWORD });
  expect(res.status).toBe(200);
  return ((await res.json()) as { token: string }).token;
}

type ThreadSummary = { threadId: string; subject: string; unread?: boolean; flagged?: boolean; folder?: string };

async function listThreads(url: string, token: string, query = ''): Promise<ThreadSummary[]> {
  const res = await call(url, token, `/v1/mail/threads${query}`);
  expect(res.status).toBe(200);
  return ((await res.json()) as { threads: ThreadSummary[] }).threads;
}

describe('QuantMail persistence across restart', () => {
  it('keeps accounts, threads and thread actions working after a restart', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'qm-persist-'));
    tempDirs.push(dir);
    const dbPath = join(dir, 'quantmail.sqlite');

    // Boot 1: two users, alice mails bob.
    const first = await boot(dbPath);
    const alice = await signup(first.url, 'alice');
    const bob = await signup(first.url, 'bob');
    const sent = await post(
      first.url,
      '/v1/mail/send',
      { to: ['bob@quantmail.in'], subject: 'Before restart', body: 'Hello Bob' },
      alice.token,
    );
    expect(sent.status).toBe(201);
    const bobBefore = await listThreads(first.url, bob.token);
    const original = bobBefore.find((t) => t.subject === 'Before restart');
    expect(original).toBeDefined();
    await stop(first.app);

    // Boot 2: same database, fresh process state.
    const second = await boot(dbPath);
    const bobToken = await login(second.url, 'bob');
    const aliceToken = await login(second.url, 'alice');

    const accounts = await call(second.url, bobToken, '/v1/accounts');
    expect(accounts.status).toBe(200);
    const accountList = ((await accounts.json()) as { accounts?: Array<{ email: string }> }).accounts ?? [];
    expect(accountList.some((a) => a.email === 'bob@quantmail.in')).toBe(true);

    const bobAfter = await listThreads(second.url, bobToken);
    const restored = bobAfter.find((t) => t.subject === 'Before restart');
    expect(restored?.threadId).toBe(original?.threadId);
    const threadId = restored!.threadId;

    const detail = await call(second.url, bobToken, `/v1/mail/threads/${threadId}`);
    expect(detail.status).toBe(200);

    const patched = await call(second.url, bobToken, `/v1/mail/threads/${threadId}`, {
      method: 'PATCH',
      body: { unread: false, flagged: true },
    });
    expect(patched.status).toBe(200);

    const category = await call(second.url, bobToken, `/v1/mail/threads/${threadId}/category`, {
      method: 'PATCH',
      body: { category: 'UPDATES' },
    });
    expect(category.status).toBe(200);

    const snoozeUntil = new Date(Date.now() + 3_600_000).toISOString();
    const snoozed = await call(second.url, bobToken, `/v1/mail/threads/${threadId}/snooze`, {
      method: 'POST',
      body: { snoozeUntil },
    });
    expect(snoozed.status).toBe(200);

    // Local delivery to an existing user works without re-signup.
    const sentAfter = await post(
      second.url,
      '/v1/mail/send',
      { to: ['bob@quantmail.in'], subject: 'After restart', body: 'Still here' },
      aliceToken,
    );
    expect(sentAfter.status).toBe(201);
    expect((await listThreads(second.url, bobToken)).some((t) => t.subject === 'After restart')).toBe(true);
    await stop(second.app);

    // Boot 3: actions taken after the first restart were written through.
    const third = await boot(dbPath);
    const bobToken3 = await login(third.url, 'bob');
    const flagged = await listThreads(third.url, bobToken3, '?flaggedOnly=true&folder=SNOOZED');
    const persisted = flagged.find((t) => t.threadId === threadId);
    expect(persisted).toBeDefined();
    expect(persisted?.flagged).toBe(true);
    expect(persisted?.unread).toBe(false);
    expect((await listThreads(third.url, bobToken3)).some((t) => t.subject === 'After restart')).toBe(true);
    // Three server boots plus SQLite hydration exceed the 5s default under full-suite load.
  }, 30_000);
});
