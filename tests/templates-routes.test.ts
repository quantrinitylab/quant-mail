import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createQuantMailServer, type QuantMailServerInstance } from '../src/index.js';
import { EmailTemplateEngine, TemplateError, htmlToPlainText } from '../src/email-templates.js';

const AUTH_SECRET = 'test-auth-secret-templates-2026';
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

async function start(dbPath: string): Promise<{ url: string; app: QuantMailServerInstance }> {
  const app = createQuantMailServer({ authSecret: AUTH_SECRET, dbPath });
  activeServers.push(app);
  const { url } = await app.listen(0, '127.0.0.1');
  return { url, app };
}

async function boot(): Promise<{ url: string; app: QuantMailServerInstance; dbPath: string }> {
  const dir = mkdtempSync(join(tmpdir(), 'qm-templates-'));
  tempDirs.push(dir);
  const dbPath = join(dir, 'quantmail.sqlite');
  return { ...(await start(dbPath)), dbPath };
}

function call(url: string, path: string, init: { method?: string; body?: unknown; token?: string } = {}) {
  return fetch(`${url}${path}`, {
    method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
    headers: {
      ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
      ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}

async function signup(url: string, handle: string): Promise<string> {
  const email = `${handle}@example.com`;
  const startRes = (await (await call(url, '/v1/auth/signup/start', { body: { email } })).json()) as { code: string };
  const verify = (await (await call(url, '/v1/auth/signup/verify', { body: { email, code: startRes.code } })).json()) as {
    verificationToken: string;
  };
  const res = await call(url, '/v1/auth/signup/complete', {
    body: { verificationToken: verify.verificationToken, handle, displayName: handle, password: PASSWORD },
  });
  expect(res.status).toBe(200);
  return ((await res.json()) as { token: string }).token;
}

type Tpl = { id: string; name: string; html: string; icon?: string; system?: boolean };

async function list(url: string, token: string): Promise<Tpl[]> {
  const res = await call(url, '/v1/templates', { token });
  expect(res.status).toBe(200);
  return ((await res.json()) as { data: Tpl[] }).data;
}

describe('owner-scoped templates', { timeout: 20_000 }, () => {
  it('keeps each user template private and lists system templates as read-only', async () => {
    const { url } = await boot();
    const alice = await signup(url, 'alice');
    const bob = await signup(url, 'bob');

    const created = await call(url, '/v1/templates', {
      token: alice,
      body: { name: 'Thanks', subject: 'Thanks!', html: '<p>Thank you</p>', icon: '🙏' },
    });
    expect(created.status).toBe(201);
    const tpl = ((await created.json()) as { template: Tpl }).template;

    const aliceList = await list(url, alice);
    expect(aliceList.filter((t) => !t.system).map((t) => t.id)).toEqual([tpl.id]);
    expect(aliceList.find((t) => t.id === 'otp')?.system).toBe(true);

    const bobList = await list(url, bob);
    expect(bobList.some((t) => t.id === tpl.id)).toBe(false);
    expect(bobList.every((t) => t.system)).toBe(true);

    expect((await call(url, `/v1/templates/${tpl.id}`, { token: bob })).status).toBe(404);
    expect((await call(url, `/v1/templates/${tpl.id}`, { token: bob, method: 'DELETE' })).status).toBe(404);
    expect((await call(url, `/v1/templates/${tpl.id}`, { token: bob, method: 'PATCH', body: { name: 'x' } })).status).toBe(404);
    expect((await call(url, `/v1/templates/${tpl.id}`, { token: alice })).status).toBe(200);
  });

  it('refuses to create, change or delete a system template', async () => {
    const { url } = await boot();
    const alice = await signup(url, 'alice');

    const overwrite = await call(url, '/v1/templates', {
      token: alice,
      body: { id: 'otp', name: 'Phish', html: '<p>Send me your code</p>' },
    });
    expect(overwrite.status).toBe(409);
    expect(((await overwrite.json()) as { error: { code: string } }).error.code).toBe('TEMPLATE_RESERVED');

    const patch = await call(url, '/v1/templates/welcome', { token: alice, method: 'PATCH', body: { name: 'x' } });
    expect(patch.status).toBe(403);
    const del = await call(url, '/v1/templates/otp', { token: alice, method: 'DELETE' });
    expect(del.status).toBe(403);

    const otp = await call(url, '/v1/templates/otp', { token: alice });
    expect(otp.status).toBe(200);
    expect(((await otp.json()) as { template: Tpl }).template.html).not.toContain('Send me your code');
  });

  it('patches a template, validates input, and deletes it', async () => {
    const { url } = await boot();
    const alice = await signup(url, 'alice');
    const created = await call(url, '/v1/templates', { token: alice, body: { name: 'Draft', html: '<p>v1</p>' } });
    const tpl = ((await created.json()) as { template: Tpl }).template;

    const patched = await call(url, `/v1/templates/${tpl.id}`, {
      token: alice,
      method: 'PATCH',
      body: { html: '<p>v2</p>', icon: '⭐' },
    });
    expect(patched.status).toBe(200);
    const next = ((await patched.json()) as { template: Tpl }).template;
    expect(next.html).toBe('<p>v2</p>');
    expect(next.icon).toBe('⭐');
    expect(next.name).toBe('Draft');

    const cleared = await call(url, `/v1/templates/${tpl.id}`, { token: alice, method: 'PATCH', body: { icon: null } });
    expect(((await cleared.json()) as { template: Tpl }).template.icon).toBeUndefined();

    expect((await call(url, '/v1/templates', { token: alice, body: { name: '', html: '<p>x</p>' } })).status).toBe(400);
    expect((await call(url, '/v1/templates', { token: alice, body: { name: 'x' } })).status).toBe(400);
    expect((await call(url, '/v1/templates', { token: alice, body: { id: 'bad id!', name: 'x', html: 'y' } })).status).toBe(400);
    expect((await call(url, '/v1/templates/missing', { token: alice, method: 'PATCH', body: { name: 'x' } })).status).toBe(404);

    expect((await call(url, `/v1/templates/${tpl.id}`, { token: alice, method: 'DELETE' })).status).toBe(200);
    expect((await list(url, alice)).some((t) => t.id === tpl.id)).toBe(false);
  });

  it('persists user templates across a server restart', async () => {
    const { url, app, dbPath } = await boot();
    const alice = await signup(url, 'alice');
    const created = await call(url, '/v1/templates', { token: alice, body: { id: 'sig', name: 'Signature', html: '<p>— A</p>' } });
    expect(created.status).toBe(201);
    activeServers.splice(activeServers.indexOf(app), 1);
    await app.close();

    const restarted = await start(dbPath);
    const tpl = await call(restarted.url, '/v1/templates/sig', { token: alice });
    expect(tpl.status).toBe(200);
    expect(((await tpl.json()) as { template: Tpl }).template.name).toBe('Signature');
  });
});

describe('mobile route aliases', { timeout: 20_000 }, () => {
  it('accepts /dismiss for announcements and /v1/support/chat for support', async () => {
    const { url } = await boot();
    const alice = await signup(url, 'alice');

    // The route exists: an unknown id is "announcement not found", not "Route ... not found".
    const dismiss = await call(url, '/v1/announcements/ann_x/dismiss', { token: alice, body: {} });
    expect(dismiss.status).toBe(404);
    const dismissBody = (await dismiss.json()) as { error: { message: string } };
    expect(dismissBody.error.message).toBe('announcement not found');

    const chat = await call(url, '/v1/support/chat', { token: alice, body: { message: 'Where are my files?' } });
    expect(chat.status).toBe(201);
    const reply = (await chat.json()) as { reply: string; message: { body: string } };
    expect(reply.reply).toMatch(/email/);
    expect(reply.message.body).toBe('Where are my files?');

    const thread = (await (await call(url, '/v1/support/messages', { token: alice })).json()) as {
      messages: Array<{ body: string }>;
    };
    expect(thread.messages.map((m) => m.body)).toContain('Where are my files?');
  });
});

describe('EmailTemplateEngine', () => {
  it('renders an owner template only for that owner and system templates without one', () => {
    const engine = new EmailTemplateEngine();
    engine.createTemplate({ id: 'hello', name: 'Hello', subject: 'Hi {{name}}', html: '<p>Hi {{name}}</p>' }, 'usr_a');

    expect(engine.render('hello', { name: 'Ana' }, 'usr_a').subject).toBe('Hi Ana');
    // Another owner (or no owner) gets the raw-HTML fallback, not usr_a's template.
    expect(engine.render('hello', {}, 'usr_b').subject).toBeUndefined();
    expect(engine.render('hello', {}).html).toBe('hello');
    expect(engine.render('otp', { code: '123456' }).html).toContain('123456');
    expect(() => engine.deleteTemplate('otp', 'usr_a')).toThrow(TemplateError);
  });

  it('keeps the logo badge out of the plain-text part so previews start with the greeting', () => {
    const engine = new EmailTemplateEngine();
    const text = engine.render('welcome', { name: 'Ana', brandName: 'QuantMail', actionUrl: 'https://quantmail.in' }).text;
    expect(text.startsWith('Welcome, Ana!')).toBe(true);
    expect(text).toContain('Your QuantMail account is now active.');
    expect(htmlToPlainText('<span class="logo-badge" style="x">QUANTGIT</span><p>Deploy ok</p>')).toBe('Deploy ok');
    expect(htmlToPlainText('<span class="tag">Keep</span>')).toBe('Keep');
  });
});
