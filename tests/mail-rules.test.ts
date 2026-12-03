import { describe, expect, it } from 'vitest';
import { RouteError, type RouteContext } from '../src/route-context.js';
import {
  createMailRulesRoutes,
  isForwardBlocked,
  ruleMatches,
  type MailRulesRoutes,
  type RuleForwardInput,
} from '../src/mail-rules.js';
import { SmartInboxEngine, type IngestEmailInput } from '../src/smart-inbox.js';

interface Res {
  status: number;
  body: any;
}

async function call(routes: MailRulesRoutes, ownerId: string, method: string, url: string, body: unknown = {}): Promise<Res> {
  const parsed = new URL(url, 'http://localhost');
  let out: Res | null = null;
  const ctx: RouteContext = {
    method,
    pathname: parsed.pathname,
    query: parsed.searchParams,
    ownerId,
    req: {} as RouteContext['req'],
    res: {} as RouteContext['res'],
    readJson: async () => body as Record<string, unknown>,
    sendJson: (status, payload) => {
      out = { status, body: payload };
    },
    sendRaw: (status) => {
      out = { status, body: undefined };
    },
  };
  try {
    const handled = await routes.handle(ctx);
    if (!handled) return { status: -1, body: undefined };
  } catch (err) {
    if (err instanceof RouteError) return { status: err.status, body: { error: { code: err.code, message: err.message } } };
    throw err;
  }
  if (!out) throw new Error('no response written');
  return out;
}

const SELF = 'me@quantmail.in';
let seq = 0;

function setup(opts: { labels?: Record<string, string> } = {}) {
  const inbox = new SmartInboxEngine();
  const forwards: RuleForwardInput[] = [];
  const labels = opts.labels;
  const routes = createMailRulesRoutes({
    dbPath: ':memory:',
    inbox,
    forward: (input) => {
      forwards.push(input);
    },
    selfAddresses: () => [SELF],
    ...(labels ? { resolveLabelName: (_ownerId: string, id: string) => labels[id] } : {}),
  });
  inbox.setIngestObserver((event) => routes.applyToIngest(event));
  const ingest = (over: Partial<IngestEmailInput> = {}) => {
    seq++;
    return inbox.ingestEmail({
      ownerId: 'u1',
      accountId: 'acc1',
      from: 'Alice <alice@partner.com>',
      to: SELF,
      subject: `Hello ${seq}`,
      body: 'Just checking in.',
      messageId: `<rule${seq}@test>`,
      date: new Date(Date.UTC(2026, 10, 1, 12, seq)).toISOString(),
      ...over,
    });
  };
  return { inbox, routes, forwards, ingest };
}

const create = (routes: MailRulesRoutes, body: Record<string, unknown>, owner = 'u1') => call(routes, owner, 'POST', '/v1/mail/rules', body);

describe('mail rules CRUD', () => {
  it('creates, lists, updates and deletes rules', async () => {
    const { routes } = setup();
    const a = await create(routes, { name: 'Archive news', conditions: { from: ['news@'] }, actions: { moveToFolder: 'ARCHIVE' } });
    expect(a.status).toBe(201);
    expect(a.body.rule).toMatchObject({
      name: 'Archive news',
      enabled: true,
      stopProcessing: false,
      order: 0,
      conditions: { from: ['news@'] },
      exceptions: {},
      actions: { moveToFolder: 'ARCHIVE' },
    });
    expect(a.body.rule.id).toMatch(/^rule_/);
    expect(typeof a.body.rule.createdAt).toBe('string');
    const b = await create(routes, { name: 'Flag boss', actions: { flag: true } });
    expect(b.body.rule.order).toBe(1);

    const list = await call(routes, 'u1', 'GET', '/v1/mail/rules');
    expect(list.status).toBe(200);
    expect(list.body.rules.map((r: any) => r.name)).toEqual(['Archive news', 'Flag boss']);

    const patched = await call(routes, 'u1', 'PATCH', `/v1/mail/rules/${b.body.rule.id}`, { enabled: false, name: ' Flag the boss ' });
    expect(patched.status).toBe(200);
    expect(patched.body.rule).toMatchObject({ name: 'Flag the boss', enabled: false, actions: { flag: true } });

    const del = await call(routes, 'u1', 'DELETE', `/v1/mail/rules/${a.body.rule.id}`);
    expect(del.status).toBe(204);
    const after = await call(routes, 'u1', 'GET', '/v1/mail/rules');
    expect(after.body.rules).toHaveLength(1);
    expect(after.body.rules[0].order).toBe(0);
  });

  it('returns RULE_NOT_FOUND for unknown ids and other owners', async () => {
    const { routes } = setup();
    const a = await create(routes, { name: 'Mine', actions: { markRead: true } });
    for (const [method, body] of [['PATCH', { enabled: false }], ['DELETE', {}], ['POST', {}]] as const) {
      const url = method === 'POST' ? `/v1/mail/rules/${a.body.rule.id}/run` : `/v1/mail/rules/${a.body.rule.id}`;
      const res = await call(routes, 'u2', method, url, body);
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('RULE_NOT_FOUND');
    }
    expect((await call(routes, 'u2', 'GET', '/v1/mail/rules')).body.rules).toEqual([]);
    expect((await call(routes, 'u1', 'PATCH', '/v1/mail/rules/rule_nope', { enabled: false })).body.error.code).toBe('RULE_NOT_FOUND');
  });

  it('rejects invalid rules with INVALID_RULE', async () => {
    const { routes } = setup();
    const bad: Record<string, unknown>[] = [
      { actions: { flag: true } },
      { name: '', actions: { flag: true } },
      { name: 'x'.repeat(101), actions: { flag: true } },
      { name: 'No actions' },
      { name: 'Empty actions', actions: {} },
      { name: 'Bad folder', actions: { moveToFolder: 'SENT' } },
      { name: 'Bad importance', actions: { importance: 'urgent' } },
      { name: 'Bad forward', actions: { forwardTo: ['not-an-email'] } },
      { name: 'Too many forwards', actions: { forwardTo: Array.from({ length: 11 }, (_, i) => `u${i}@x.com`) } },
      { name: 'Bad cond', conditions: { from: 'alice' }, actions: { flag: true } },
      { name: 'Unknown cond', conditions: { sender: ['a'] }, actions: { flag: true } },
      { name: 'Unknown action', actions: { delete: true } },
      { name: 'Bad bool', actions: { flag: 'yes' } },
      { name: 'Extra field', actions: { flag: true }, order: 3 },
    ];
    for (const body of bad) {
      const res = await create(routes, body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(res.body.error.code).toBe('INVALID_RULE');
    }
    const ok = await create(routes, { name: 'Ten forwards', actions: { forwardTo: Array.from({ length: 10 }, (_, i) => `U${i}@X.com`) } });
    expect(ok.status).toBe(201);
    expect(ok.body.rule.actions.forwardTo[0]).toBe('u0@x.com');
  });

  it('validates labelIds against the label resolver', async () => {
    const { routes } = setup({ labels: { lbl_1: 'Work' } });
    expect((await create(routes, { name: 'Unknown label', actions: { labelIds: ['lbl_x'] } })).body.error.code).toBe('INVALID_RULE');
    expect((await create(routes, { name: 'Known label', actions: { labelIds: ['lbl_1'] } })).status).toBe(201);
  });

  it('caps rules at 100 per owner', async () => {
    const { routes } = setup();
    for (let i = 0; i < 100; i++) {
      expect((await create(routes, { name: `Rule ${i}`, actions: { flag: true } })).status).toBe(201);
    }
    const over = await create(routes, { name: 'One too many', actions: { flag: true } });
    expect(over.status).toBe(400);
    expect(over.body.error.code).toBe('INVALID_RULE');
    expect((await create(routes, { name: 'Other owner', actions: { flag: true } }, 'u2')).status).toBe(201);
  });

  it('reorders rules and rejects bad orders', async () => {
    const { routes } = setup();
    const ids: string[] = [];
    for (const name of ['A', 'B', 'C']) ids.push((await create(routes, { name, actions: { flag: true } })).body.rule.id);
    const res = await call(routes, 'u1', 'PUT', '/v1/mail/rules/order', { ids: [ids[2], ids[0], ids[1]] });
    expect(res.status).toBe(200);
    expect(res.body.rules.map((r: any) => [r.name, r.order])).toEqual([['C', 0], ['A', 1], ['B', 2]]);
    for (const body of [{ ids: [ids[0], ids[1]] }, { ids: [ids[0], ids[0], ids[1]] }, { ids: [ids[0], ids[1], 'rule_other'] }, { ids: 'x' }, {}]) {
      const bad = await call(routes, 'u1', 'PUT', '/v1/mail/rules/order', body);
      expect(bad.status).toBe(400);
      expect(bad.body.error.code).toBe('INVALID_ORDER');
    }
  });

  it('ignores paths outside /v1/mail/rules', async () => {
    const { routes } = setup();
    expect((await call(routes, 'u1', 'GET', '/v1/mail/threads')).status).toBe(-1);
    expect((await call(routes, 'u1', 'GET', '/v1/mail/rulesx')).status).toBe(-1);
  });
});

describe('mail rules matching', () => {
  it('ANDs fields, ORs values, matches case-insensitively and honours exceptions', () => {
    const { ingest } = setup();
    const { message } = ingest({ from: 'Bob <BOB@Partner.com>', subject: 'Invoice 42', body: 'Payment due', importance: 'high' });
    const rule = (conditions: object, exceptions: object = {}) => ({ conditions, exceptions });
    expect(ruleMatches(rule({}), message, [SELF])).toBe(true);
    expect(ruleMatches(rule({ from: ['nobody', 'bob@partner'] }), message, [SELF])).toBe(true);
    expect(ruleMatches(rule({ from: ['bob'], subjectContains: ['receipt'] }), message, [SELF])).toBe(false);
    expect(ruleMatches(rule({ subjectContains: ['INVOICE'], bodyContains: ['payment'] }), message, [SELF])).toBe(true);
    expect(ruleMatches(rule({ to: ['me@quantmail'] }), message, [SELF])).toBe(true);
    expect(ruleMatches(rule({ importance: 'high' }), message, [SELF])).toBe(true);
    expect(ruleMatches(rule({ importance: 'low' }), message, [SELF])).toBe(false);
    expect(ruleMatches(rule({ hasAttachments: true }), message, [SELF])).toBe(false);
    expect(ruleMatches(rule({ hasAttachments: false }), message, [SELF])).toBe(true);
    expect(ruleMatches(rule({ sentOnlyToMe: true }), message, [SELF])).toBe(true);
    expect(ruleMatches(rule({ from: ['bob'] }, { subjectContains: ['invoice'] }), message, [SELF])).toBe(false);

    const { message: group } = ingest({ to: [SELF, 'other@partner.com'] });
    expect(ruleMatches(rule({ sentOnlyToMe: true }), group, [SELF])).toBe(false);
    const { message: withAtt } = ingest({ attachments: [{ filename: 'a.pdf', contentType: 'application/pdf', sizeBytes: 3 }] });
    expect(ruleMatches(rule({ hasAttachments: true }), withAtt, [SELF])).toBe(true);
  });

  it('blocks forwards for list, bulk, auto-submitted and already forwarded mail', () => {
    expect(isForwardBlocked({ headers: {} })).toBe(false);
    expect(isForwardBlocked({ headers: { autoSubmitted: 'no' } })).toBe(false);
    expect(isForwardBlocked({ headers: { listId: '<news.example.com>' } })).toBe(true);
    expect(isForwardBlocked({ headers: { precedence: 'Bulk' } })).toBe(true);
    expect(isForwardBlocked({ headers: { precedence: 'list' } })).toBe(true);
    expect(isForwardBlocked({ headers: { autoSubmitted: 'auto-replied' } })).toBe(true);
    expect(isForwardBlocked({ headers: { quantmailForwarded: true } })).toBe(true);
  });
});

describe('mail rules on ingest', () => {
  it('applies thread actions to matching inbound mail', async () => {
    const { inbox, routes, ingest } = setup({ labels: { lbl_work: 'Work' } });
    await create(routes, {
      name: 'Partner mail',
      conditions: { from: ['partner.com'] },
      actions: { moveToFolder: 'ARCHIVE', markRead: true, flag: true, pin: true, importance: 'high', labelIds: ['lbl_work'] },
    });
    const { thread } = ingest();
    const after = inbox.getThread(thread.threadId, 'u1')!;
    expect(after).toMatchObject({ folder: 'ARCHIVE', unread: false, flagged: true, pinned: true, importance: 'high', labels: ['Work'] });

    const other = ingest({ from: 'carol@elsewhere.org' });
    expect(inbox.getThread(other.thread.threadId, 'u1')).toMatchObject({ folder: 'INBOX', unread: true, flagged: false });
  });

  it('skips disabled rules, honours order and stopProcessing', async () => {
    const { inbox, routes, ingest } = setup();
    const first = await create(routes, { name: 'Flag', actions: { flag: true }, stopProcessing: true });
    await create(routes, { name: 'Trash', actions: { moveToFolder: 'TRASH' } });
    const a = ingest();
    expect(inbox.getThread(a.thread.threadId, 'u1')).toMatchObject({ flagged: true, folder: 'INBOX' });

    await call(routes, 'u1', 'PATCH', `/v1/mail/rules/${first.body.rule.id}`, { enabled: false });
    const b = ingest();
    expect(inbox.getThread(b.thread.threadId, 'u1')).toMatchObject({ flagged: false, folder: 'TRASH' });
  });

  it('does not run on the owner\'s own mail or other owners\' mail', async () => {
    const { inbox, routes, ingest } = setup();
    await create(routes, { name: 'Flag all', actions: { flag: true } });
    const sent = ingest({ from: SELF, to: 'bob@partner.com', folder: 'SENT' });
    expect(inbox.getThread(sent.thread.threadId, 'u1')!.flagged).toBe(false);
    const selfInbound = ingest({ from: SELF });
    expect(inbox.getThread(selfInbound.thread.threadId, 'u1')!.flagged).toBe(false);
    const otherOwner = ingest({ ownerId: 'u2' });
    expect(inbox.getThread(otherOwner.thread.threadId, 'u2')!.flagged).toBe(false);
  });

  it('forwards with a loop-guard header and skips list, auto-submitted and forwarded mail', async () => {
    const { routes, forwards, ingest } = setup();
    await create(routes, { name: 'Forward', actions: { forwardTo: ['assistant@partner.com', SELF] } });
    ingest({ subject: 'Quarterly numbers', body: 'See below.' });
    expect(forwards).toHaveLength(1);
    expect(forwards[0]).toMatchObject({
      ownerId: 'u1',
      to: ['assistant@partner.com'],
      subject: 'Fwd: Quarterly numbers',
      extraHeaders: { 'X-QuantMail-Forwarded': '1' },
    });
    expect(forwards[0]!.body).toContain('See below.');
    expect(forwards[0]!.body).toContain('alice@partner.com');

    ingest({ listId: '<list.partner.com>' });
    ingest({ precedence: 'bulk' });
    ingest({ autoSubmitted: 'auto-generated' });
    seq++;
    ingest({
      rawEmail: [
        'From: alice@partner.com',
        `To: ${SELF}`,
        'Subject: Already forwarded',
        `Message-ID: <fwd${seq}@test>`,
        'X-QuantMail-Forwarded: 1',
        '',
        'loop',
      ].join('\r\n'),
    });
    expect(forwards).toHaveLength(1);
  });

  it('does not forward mail blocked by the sender policy', async () => {
    const { routes, forwards } = setup();
    await create(routes, { name: 'Forward', actions: { forwardTo: ['assistant@partner.com'] } });
    routes.applyToIngest({
      message: { ownerId: 'u1', folder: 'SPAM' } as any,
      thread: {} as any,
      headers: {},
      blockedBySender: true,
    });
    expect(forwards).toHaveLength(0);
  });
});

describe('POST /v1/mail/rules/:id/run', () => {
  it('applies a rule to existing threads in a folder and returns the match count', async () => {
    const { inbox, routes, ingest } = setup();
    const a = ingest({ subject: 'Build failed' });
    const b = ingest({ subject: 'Build passed' });
    const c = ingest({ subject: 'Lunch?' });
    const archived = ingest({ subject: 'Build archived' });
    inbox.updateThreadState('u1', archived.thread.threadId, { folder: 'ARCHIVE' });

    const rule = (await create(routes, { name: 'Builds', enabled: false, conditions: { subjectContains: ['build'] }, actions: { markRead: true } })).body.rule;
    const res = await call(routes, 'u1', 'POST', `/v1/mail/rules/${rule.id}/run`, {});
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ matched: 2 });
    expect(inbox.getThread(a.thread.threadId, 'u1')!.unread).toBe(false);
    expect(inbox.getThread(b.thread.threadId, 'u1')!.unread).toBe(false);
    expect(inbox.getThread(c.thread.threadId, 'u1')!.unread).toBe(true);
    expect(inbox.getThread(archived.thread.threadId, 'u1')!.unread).toBe(true);

    const inArchive = await call(routes, 'u1', 'POST', `/v1/mail/rules/${rule.id}/run`, { folder: 'ARCHIVE' });
    expect(inArchive.body).toEqual({ matched: 1 });
    expect(inbox.getThread(archived.thread.threadId, 'u1')!.unread).toBe(false);

    const bad = await call(routes, 'u1', 'POST', `/v1/mail/rules/${rule.id}/run`, { folder: 'NOPE' });
    expect(bad.status).toBe(400);
  });
});
