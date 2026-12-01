import { afterEach, describe, expect, it } from 'vitest';
import { createQuantMailServer, type QuantMailServerInstance } from '../src/index.js';

const activeServers: QuantMailServerInstance[] = [];

afterEach(async () => {
  while (activeServers.length > 0) {
    const srv = activeServers.pop();
    if (srv) await srv.close();
  }
});

async function startServer(): Promise<string> {
  // No authSecret: mirrors production, where QUANTMAIL_AUTH_SECRET is unset.
  const app = createQuantMailServer({ requireAuth: true });
  activeServers.push(app);
  const { url } = await app.listen(0, '127.0.0.1');
  return url;
}

const post = (url: string, path: string, body: unknown, token?: string) =>
  fetch(`${url}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });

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
    password: 'Correct-Horse-Battery-Staple-2026',
  });
  expect(res.status).toBe(200);
  const json = (await res.json()) as { token: string; user: { id: string } };
  return { token: json.token, userId: json.user.id };
}

describe('requireAuth without QUANTMAIL_AUTH_SECRET', () => {
  it('rejects anonymous mailbox reads and keeps public routes open', async () => {
    const url = await startServer();

    for (const path of [
      '/v1/mail/threads?ownerId=founder-1&folder=INBOX',
      '/v1/accounts?ownerId=founder-1',
      '/v1/api-keys?ownerId=founder-1',
      '/v1/mail/drafts?ownerId=founder-1',
    ]) {
      const res = await fetch(`${url}${path}`);
      expect(res.status, path).toBe(401);
    }

    const mcp = await post(url, '/mcp/invoke', { tool: 'mail_search', arguments: { ownerId: 'founder-1' } });
    expect(mcp.status).toBe(401);

    expect((await fetch(`${url}/health`)).status).toBe(200);
    expect((await fetch(`${url}/mcp`)).status).toBe(200);
    expect((await fetch(`${url}/.well-known/mta-sts.txt`)).status).not.toBe(401);
    expect((await post(url, '/v1/auth/signup/start', { email: 'public@example.com' })).status).toBe(200);
  });

  it('rejects forged bearer tokens', async () => {
    const url = await startServer();
    const res = await fetch(`${url}/v1/accounts`, { headers: { authorization: 'Bearer not-a-real-token' } });
    expect(res.status).toBe(401);
  });

  it('pins every request to the authenticated owner', async () => {
    const url = await startServer();
    const alice = await signup(url, 'alicepin');
    const bob = await signup(url, 'bobpin');

    // Alice creates a draft while claiming to be Bob; it must land in Alice's mailbox.
    const draftRes = await post(
      url,
      '/v1/mail/drafts',
      { ownerId: bob.userId, to: ['x@example.com'], subject: 'pinned', body: 'hi' },
      alice.token,
    );
    expect(draftRes.status).toBe(201);
    const { draft } = (await draftRes.json()) as { draft: { ownerId: string } };
    expect(draft.ownerId).toBe(alice.userId);

    // Bob asks for his drafts with ?ownerId=alice; he must only see his own (none).
    const bobView = (await (
      await fetch(`${url}/v1/mail/drafts?ownerId=${encodeURIComponent(alice.userId)}`, {
        headers: { authorization: `Bearer ${bob.token}` },
      })
    ).json()) as { total: number };
    expect(bobView.total).toBe(0);

    const aliceView = (await (
      await fetch(`${url}/v1/mail/drafts?ownerId=founder-1`, {
        headers: { authorization: `Bearer ${alice.token}` },
      })
    ).json()) as { total: number };
    expect(aliceView.total).toBe(1);
  });
});
