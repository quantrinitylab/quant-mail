import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MultiAccountSyncEngine,
  MultiAccountSyncError,
  type AccountCredentials,
  type ImapClientFactoryOptions,
  type ImapClientLike,
  type ImapFetchResult,
  type SmtpClientFactoryOptions,
  type SmtpClientLike,
  type SmtpOutboundMessage,
} from '../src/multi-account-sync.js';

const SECRET = 'hunter2-SECRET-pass';
const MASTER_KEY = 'a'.repeat(64);

const IMAP_CREDS: AccountCredentials = {
  imapHost: 'imap.example.test',
  smtpHost: 'smtp.example.test',
  username: 'alice@example.test',
  password: SECRET,
};

const RAW_MESSAGE = [
  'From: Bob <bob@example.test>',
  'To: alice@example.test',
  'Subject: Hello again',
  'Message-ID: <m1@example.test>',
  'Date: Tue, 01 Dec 2026 10:00:00 +0000',
  'Content-Type: text/plain; charset=utf-8',
  '',
  'Body text',
  '',
].join('\r\n');

const never = <T>(): Promise<T> => new Promise<T>(() => undefined);

function sysError(code: string): Error {
  return Object.assign(new Error(`connect ${code} 10.0.0.1:993`), { code });
}

interface ImapBehaviour {
  connect?: () => Promise<void>;
  login?: () => Promise<void>;
  fetched?: ImapFetchResult[];
}

function fakeImap(behaviour: ImapBehaviour = {}) {
  const calls: ImapClientFactoryOptions[] = [];
  const closed = { logout: 0, close: 0 };
  const factory = (options: ImapClientFactoryOptions): ImapClientLike => {
    calls.push(options);
    return {
      connect: behaviour.connect ?? (async () => undefined),
      login: behaviour.login ?? (async () => undefined),
      selectMailbox: async () => ({ exists: behaviour.fetched?.length ?? 0, uidValidity: 7 }),
      searchUids: async () => (behaviour.fetched ?? []).map((m) => m.uid),
      fetchMessages: async () => behaviour.fetched ?? [],
      logout: async () => {
        closed.logout += 1;
      },
      close: async () => {
        closed.close += 1;
      },
    };
  };
  return { factory, calls, closed };
}

function fakeSmtp(verify?: () => Promise<void>) {
  const calls: SmtpClientFactoryOptions[] = [];
  const sent: SmtpOutboundMessage[] = [];
  const factory = (options: SmtpClientFactoryOptions): SmtpClientLike => {
    calls.push(options);
    return {
      verify: verify ?? (async () => undefined),
      send: async (message) => {
        sent.push(message);
        return { messageId: message.messageId ?? '<x@example.test>', accepted: [...message.to], rejected: [], provider: 'smtp' };
      },
    };
  };
  return { factory, calls, sent };
}

function makeEngine(opts: {
  imap?: ReturnType<typeof fakeImap>;
  smtp?: ReturnType<typeof fakeSmtp>;
  fetchImpl?: typeof fetch;
} = {}) {
  return new MultiAccountSyncEngine({
    masterKey: MASTER_KEY,
    imapClientFactory: (opts.imap ?? fakeImap()).factory,
    smtpClientFactory: (opts.smtp ?? fakeSmtp()).factory,
    fetchImpl: opts.fetchImpl ?? (async () => {
      throw new Error('network disabled in tests');
    }),
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('testAccountConnection', () => {
  it('reports ok for working IMAP and SMTP and uses the 8000 ms default timeout', async () => {
    const imap = fakeImap();
    const smtp = fakeSmtp();
    const engine = makeEngine({ imap, smtp });

    const result = await engine.testAccountConnection({ credentials: IMAP_CREDS });

    expect(result).toEqual({ imap: { ok: true }, smtp: { ok: true } });
    expect(imap.calls[0]?.timeoutMs).toBe(8000);
    expect(smtp.calls[0]?.timeoutMs).toBe(8000);
    expect(imap.closed.logout).toBe(1);
    expect(engine.listAccounts()).toHaveLength(0);
  });

  it('maps a hung connection to *_TIMEOUT within the requested budget', async () => {
    const imap = fakeImap({ connect: () => never<void>() });
    const smtp = fakeSmtp(() => never<void>());
    const engine = makeEngine({ imap, smtp });

    const started = Date.now();
    const result = await engine.testAccountConnection({ credentials: IMAP_CREDS, timeoutMs: 40 });
    const elapsed = Date.now() - started;

    expect(result.imap).toEqual({ ok: false, error: 'IMAP_TIMEOUT' });
    expect(result.smtp).toEqual({ ok: false, error: 'SMTP_TIMEOUT' });
    expect(elapsed).toBeLessThan(2000);
    expect(imap.calls[0]?.timeoutMs).toBe(40);
    expect(imap.closed.close).toBe(1);
  });

  it('maps auth, refused-connection, TLS and missing-config failures to stable codes', async () => {
    const authFail = await makeEngine({
      imap: fakeImap({
        login: async () => {
          throw new MultiAccountSyncError('IMAP_COMMAND_FAILED', `IMAP LOGIN failed: NO bad password ${SECRET}`, 502);
        },
      }),
      smtp: fakeSmtp(async () => {
        throw new MultiAccountSyncError('SMTP_AUTH_FAILED', 'SMTP authentication failed: 535', 401);
      }),
    }).testAccountConnection({ credentials: IMAP_CREDS });
    expect(authFail).toEqual({
      imap: { ok: false, error: 'IMAP_AUTH_FAILED' },
      smtp: { ok: false, error: 'SMTP_AUTH_FAILED' },
    });

    const refused = await makeEngine({
      imap: fakeImap({
        connect: async () => {
          throw sysError('ECONNREFUSED');
        },
      }),
      smtp: fakeSmtp(async () => {
        throw new MultiAccountSyncError('SMTP_STARTTLS_FAILED', 'SMTP STARTTLS upgrade failed', 504);
      }),
    }).testAccountConnection({ credentials: IMAP_CREDS });
    expect(refused).toEqual({
      imap: { ok: false, error: 'IMAP_CONNECT_FAILED' },
      smtp: { ok: false, error: 'SMTP_TLS_FAILED' },
    });

    const missing = await makeEngine().testAccountConnection({
      credentials: { imapHost: 'imap.example.test', username: 'a@example.test', password: SECRET },
      provider: 'CUSTOM_IMAP',
    });
    expect(missing.imap.ok).toBe(true);
    expect(missing.smtp).toEqual({ ok: false, error: 'SMTP_NOT_CONFIGURED' });
  });

  it('never returns or logs the password', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => undefined),
    );
    const engine = makeEngine({
      imap: fakeImap({
        login: async () => {
          throw new MultiAccountSyncError('IMAP_COMMAND_FAILED', `LOGIN "${SECRET}" rejected`, 502);
        },
      }),
      smtp: fakeSmtp(async () => {
        throw new Error(`AUTH PLAIN ${SECRET}`);
      }),
    });

    const result = await engine.testAccountConnection({ credentials: IMAP_CREDS });

    expect(JSON.stringify(result)).not.toContain(SECRET);
    expect(result.smtp.error).toBe('SMTP_ERROR');
    for (const spy of spies) {
      for (const call of spy.mock.calls) {
        expect(JSON.stringify(call)).not.toContain(SECRET);
      }
    }
  });

  it('probes OAuth tokens for Gmail / Graph and reports OAUTH_NOT_CONFIGURED without a usable token', async () => {
    const seen: string[] = [];
    const fetchOk = (async (url: string | URL | Request, init?: RequestInit) => {
      seen.push(`${String(url)} ${(init?.headers as Record<string, string>).authorization}`);
      return new Response('{"emailAddress":"a@gmail.com"}', { status: 200 });
    }) as typeof fetch;

    const gmail = await makeEngine({ fetchImpl: fetchOk }).testAccountConnection({
      credentials: { accessToken: 'tok-1' },
      provider: 'GMAIL_OAUTH',
    });
    expect(gmail).toEqual({ imap: { ok: true }, smtp: { ok: true } });
    expect(seen[0]).toBe('https://gmail.googleapis.com/gmail/v1/users/me/profile Bearer tok-1');

    const fetch401 = (async () => new Response('unauthorized', { status: 401 })) as typeof fetch;
    const graph = await makeEngine({ fetchImpl: fetch401 }).testAccountConnection({
      credentials: { accessToken: 'tok-2', tenantId: 'contoso' },
    });
    expect(graph.imap).toEqual({ ok: false, error: 'OAUTH_TOKEN_INVALID' });

    const refreshOnly = await makeEngine({ fetchImpl: fetchOk }).testAccountConnection({
      credentials: { refreshToken: 'refresh-only' },
      provider: 'OUTLOOK_GRAPH',
    });
    expect(refreshOnly).toEqual({
      imap: { ok: false, error: 'OAUTH_NOT_CONFIGURED' },
      smtp: { ok: false, error: 'OAUTH_NOT_CONFIGURED' },
    });

    const expired = await makeEngine({ fetchImpl: fetchOk }).testAccountConnection({
      credentials: { accessToken: 'old', tokenExpiresAt: '2000-01-01T00:00:00Z' },
      provider: 'GMAIL_OAUTH',
    });
    expect(expired.imap.error).toBe('OAUTH_NOT_CONFIGURED');
    expect(seen).toHaveLength(1);

    const hung = await makeEngine({ fetchImpl: (() => never<Response>()) as typeof fetch }).testAccountConnection({
      credentials: { accessToken: 'tok-3' },
      provider: 'GMAIL_OAUTH',
      timeoutMs: 30,
    });
    expect(hung.imap).toEqual({ ok: false, error: 'OAUTH_TIMEOUT' });
  });
});

describe('resumeAccount', () => {
  function connectImap(engine: MultiAccountSyncEngine) {
    return engine.connectAccount({
      accountId: 'acc_imap',
      ownerId: 'owner-1',
      provider: 'CUSTOM_IMAP',
      email: 'alice@example.test',
      credentials: IMAP_CREDS,
    });
  }

  it.each(['SYNC_ERROR', 'DISCONNECTED'] as const)('restores %s to CONNECTED and runs one sync', async (status) => {
    const imap = fakeImap({ fetched: [{ uid: 11, flags: ['\\Seen'], raw: RAW_MESSAGE }] });
    const engine = makeEngine({ imap });
    connectImap(engine);
    if (status === 'DISCONNECTED') engine.disconnectAccount('acc_imap', 'owner-1');
    else engine.updateAccountStatus('acc_imap', 'owner-1', 'SYNC_ERROR', 'previous failure');

    const result = await engine.resumeAccount('owner-1', 'acc_imap', { timeoutMs: 5000 });

    expect(result.syncError).toBeUndefined();
    expect(result.account.status).toBe('CONNECTED');
    expect(result.sync?.syncedCount).toBe(1);
    expect(result.sync?.messages[0]?.parsed.subject).toBe('Hello again');
    expect(imap.calls).toHaveLength(1);
    expect(imap.calls[0]?.timeoutMs).toBe(5000);
  });

  it('returns syncError (not a throw) when the sync fails, leaving SYNC_ERROR', async () => {
    const engine = makeEngine({
      imap: fakeImap({
        connect: async () => {
          throw sysError('ECONNREFUSED');
        },
      }),
    });
    connectImap(engine);
    engine.disconnectAccount('acc_imap', 'owner-1');

    const result = await engine.resumeAccount('owner-1', 'acc_imap');

    expect(result.sync).toBeNull();
    expect(result.syncError).toContain('ECONNREFUSED');
    expect(result.account.status).toBe('SYNC_ERROR');
  });

  it('rejects unknown accounts and owner mismatches', async () => {
    const engine = makeEngine();
    connectImap(engine);
    await expect(engine.resumeAccount('owner-1', 'missing')).rejects.toMatchObject({ code: 'ACCOUNT_NOT_FOUND' });
    await expect(engine.resumeAccount('intruder', 'acc_imap')).rejects.toMatchObject({ code: 'OWNER_MISMATCH' });
  });
});

describe('resolveAccountSender', () => {
  it('returns null for QUANT_MOX, unknown accounts and owner mismatches', () => {
    const engine = makeEngine();
    engine.connectAccount({
      accountId: 'acc_mox',
      ownerId: 'owner-1',
      provider: 'QUANT_MOX',
      email: 'me@quantmail.in',
      credentials: { moxBaseUrl: 'https://mox.invalid', moxApiKey: 'k' },
    });
    engine.connectAccount({
      accountId: 'acc_imap',
      ownerId: 'owner-1',
      provider: 'CUSTOM_IMAP',
      email: 'alice@example.test',
      credentials: IMAP_CREDS,
    });

    expect(engine.resolveAccountSender('acc_mox', 'owner-1')).toBeNull();
    expect(engine.resolveAccountSender('nope', 'owner-1')).toBeNull();
    expect(engine.resolveAccountSender('acc_imap', 'someone-else')).toBeNull();
  });

  it('sends through the account SMTP transport with a MoxClientPort-compatible result', async () => {
    const smtp = fakeSmtp();
    const engine = makeEngine({ smtp });
    engine.connectAccount({
      accountId: 'acc_imap',
      ownerId: 'owner-1',
      provider: 'CUSTOM_IMAP',
      email: 'alice@example.test',
      credentials: IMAP_CREDS,
    });

    const sender = engine.resolveAccountSender('acc_imap', 'owner-1');
    expect(sender?.provider).toBe('CUSTOM_IMAP');

    const result = await sender!.sendMessage({
      from: 'alice@example.test',
      to: ['bob@example.test'],
      subject: 'Re: Hello',
      text: 'plain',
      html: '<p>plain</p>',
      inReplyTo: '<m1@example.test>',
      references: ['<m1@example.test>'],
      headers: { 'X-Quant-Approval-Grant': 'grant-1' },
    });

    expect(smtp.calls[0]).toMatchObject({ host: 'smtp.example.test', username: 'alice@example.test' });
    expect(smtp.sent[0]).toMatchObject({
      to: ['bob@example.test'],
      text: 'plain',
      html: '<p>plain</p>',
      inReplyTo: '<m1@example.test>',
      headers: { 'X-Quant-Approval-Grant': 'grant-1' },
    });
    expect(result.status).toBe('ACCEPTED');
    expect(result.accountProvider).toBe('CUSTOM_IMAP');
    expect(result.messageId).toBe(smtp.sent[0]?.messageId);
    expect(result.accepted).toEqual(['bob@example.test']);
    await expect(sender!.healthCheck()).resolves.toMatchObject({ reachable: true });
  });

  it('sends Gmail accounts through Gmail REST messages.send with the stored token', async () => {
    const requests: Array<{ url: string; auth?: string }> = [];
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      requests.push({ url: String(url), auth: (init?.headers as Record<string, string>).authorization });
      return new Response('{"id":"gm-1"}', { status: 200 });
    }) as typeof fetch;
    const engine = makeEngine({ fetchImpl });
    engine.connectAccount({
      accountId: 'acc_gmail',
      ownerId: 'owner-1',
      provider: 'GMAIL_OAUTH',
      email: 'alice@gmail.com',
      credentials: { accessToken: 'gmail-token' },
    });

    const result = await engine.resolveAccountSender('acc_gmail', 'owner-1')!.sendMessage({
      from: 'alice@gmail.com',
      to: ['bob@example.test'],
      subject: 'Hi',
      text: 'hello',
    });

    expect(requests[0]).toEqual({
      url: 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
      auth: 'Bearer gmail-token',
    });
    expect(result.submitId).toBe('gm-1');
    expect(result.accountProvider).toBe('GMAIL_OAUTH');
  });
});
