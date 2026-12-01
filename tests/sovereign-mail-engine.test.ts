import { describe, expect, it, afterEach } from 'vitest';
import { generateKeyPairSync } from 'node:crypto';
import { createServer as createNetServer, type AddressInfo } from 'node:net';
import {
  SmtpInboundServer,
  SovereignMailEngine,
  canonicalizeBodyRelaxed,
  describeSocketError,
  dkimDnsRecord,
  dkimPublicKeyBase64,
  mxHostsFromRecords,
  signDkimMessage,
  smtpDeliverRaw,
  verifyDkimSignature,
  type InboundEnvelope,
} from '../src/sovereign-mail-engine.js';

function makeKeyPem(): string {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
}

const SAMPLE = [
  'From: Alex <alex@quantmail.in>',
  'To: bob@example.org',
  'Subject: Hello sovereign world',
  'Date: Mon, 30 Nov 2026 10:00:00 +0000',
  'Message-ID: <abc123@quantmail.in>',
  'MIME-Version: 1.0',
  'Content-Type: text/plain; charset="utf-8"',
  '',
  'Line one.   ',
  'Line two.',
  '',
].join('\r\n');

describe('sovereign DKIM', () => {
  it('canonicalizes the body per relaxed rules (trailing WSP and empty lines)', () => {
    expect(canonicalizeBodyRelaxed('a  b \r\n\r\n\r\n')).toBe('a b\r\n');
    expect(canonicalizeBodyRelaxed('')).toBe('\r\n');
  });

  it('signs and verifies a message with a generated RSA key', async () => {
    const pem = makeKeyPem();
    const signed = signDkimMessage(SAMPLE, { domain: 'quantmail.in', selector: 'qm1', privateKeyPem: pem, timestamp: 1 });
    expect(signed.startsWith('DKIM-Signature:')).toBe(true);

    const result = await verifyDkimSignature(signed, dkimPublicKeyBase64(pem));
    expect(result.status).toBe('pass');
    expect(result.bodyHashMatch).toBe(true);
  });

  it('fails verification when the body is tampered with', async () => {
    const pem = makeKeyPem();
    const signed = signDkimMessage(SAMPLE, { domain: 'quantmail.in', selector: 'qm1', privateKeyPem: pem });
    const tampered = signed.replace('Line two.', 'Line two, altered.');
    const result = await verifyDkimSignature(tampered, dkimPublicKeyBase64(pem));
    expect(result.status).toBe('fail');
    expect(result.bodyHashMatch).toBe(false);
  });
});

describe('sovereign inbound + outbound SMTP', () => {
  const servers: SmtpInboundServer[] = [];

  afterEach(async () => {
    while (servers.length) await servers.pop()?.close();
  });

  it('delivers a DKIM-signed message over real SMTP to the inbound MX and it verifies', async () => {
    const pem = makeKeyPem();
    const received: InboundEnvelope[] = [];

    const inbound = new SmtpInboundServer({
      port: 0,
      host: '127.0.0.1',
      heloName: 'mx.test.local',
      localDomains: ['quantmail.in'],
      onMessage: (env) => {
        received.push(env);
      },
    });
    servers.push(inbound);
    const { port } = await inbound.listen();

    const engine = new SovereignMailEngine({
      heloName: 'out.test.local',
      mxResolver: async () => ['127.0.0.1'],
      mxPorts: [port],
      starttls: 'off',
      timeoutMs: 5000,
      dkimLookup: (domain) => (domain === 'quantmail.in' ? { selector: 'qm1', privateKeyPem: pem } : undefined),
    });

    const result = await engine.sendMessage({
      from: 'alex@quantmail.in',
      to: ['alex@quantmail.in'],
      subject: 'Live loopback test',
      text: 'Hello from the sovereign engine.',
      html: '<p>Hello from the sovereign engine.</p>',
    });

    expect(result.status).toBe('ACCEPTED');
    expect(received).toHaveLength(1);
    const env = received[0]!;
    expect(env.from).toBe('alex@quantmail.in');
    expect(env.raw).toContain('DKIM-Signature:');

    const verdict = await verifyDkimSignature(env.raw, dkimPublicKeyBase64(pem));
    expect(verdict.status).toBe('pass');
    engine.close();
  });

  it('refuses relay for non-local recipients', async () => {
    const inbound = new SmtpInboundServer({
      port: 0,
      host: '127.0.0.1',
      localDomains: ['quantmail.in'],
      onMessage: () => undefined,
    });
    servers.push(inbound);
    const { port } = await inbound.listen();

    const engine = new SovereignMailEngine({
      mxResolver: async () => ['127.0.0.1'],
      mxPorts: [port],
      starttls: 'off',
      timeoutMs: 3000,
      maxAttempts: 1,
      retryBaseMs: 10,
    });

    await expect(
      engine.sendMessage({ from: 'alex@quantmail.in', to: ['stranger@elsewhere.net'], subject: 's', text: 'x' }),
    ).rejects.toThrow();
    engine.close();
  });
});

describe('sovereign SMTP AUTH, submission and DKIM DNS helper', () => {
  const servers: SmtpInboundServer[] = [];

  afterEach(async () => {
    while (servers.length) await servers.pop()?.close();
  });

  async function startSubmission(mechanisms?: Array<'PLAIN' | 'LOGIN'>, received: InboundEnvelope[] = []) {
    const inbound = new SmtpInboundServer({
      port: 0,
      host: '127.0.0.1',
      heloName: 'mx.test.local',
      localDomains: ['quantmail.in'],
      onMessage: (env) => {
        received.push(env);
      },
      submission: {
        allowInsecureAuth: true,
        mechanisms,
        verify: async (user, pass) => user === 'relay-user' && pass === 'test-secret-pass',
      },
    });
    servers.push(inbound);
    const { port } = await inbound.listen();
    return { port, received };
  }

  const baseDelivery = (port: number) => ({
    host: '127.0.0.1',
    port,
    heloName: 'out.test.local',
    envelopeFrom: 'alex@quantmail.in',
    recipients: ['bob@quantmail.in'],
    rawMessage: SAMPLE,
    starttls: 'off' as const,
    timeoutMs: 5000,
  });

  it('authenticates with AUTH PLAIN', async () => {
    const { port, received } = await startSubmission(['PLAIN']);
    const result = await smtpDeliverRaw({
      ...baseDelivery(port),
      auth: { username: 'relay-user', password: 'test-secret-pass' },
      allowInsecureAuth: true,
    });
    expect(result.accepted).toEqual(['bob@quantmail.in']);
    expect(received).toHaveLength(1);
    expect(received[0]!.authenticatedUser).toBe('relay-user');
  });

  it('authenticates with AUTH LOGIN when only LOGIN is advertised', async () => {
    const { port, received } = await startSubmission(['LOGIN']);
    const result = await smtpDeliverRaw({
      ...baseDelivery(port),
      auth: { username: 'relay-user', password: 'test-secret-pass' },
      allowInsecureAuth: true,
    });
    expect(result.accepted).toEqual(['bob@quantmail.in']);
    expect(received[0]!.authenticatedUser).toBe('relay-user');
  });

  it('rejects a wrong password with SMTP_AUTH_FAILED (535)', async () => {
    for (const mechanisms of [['PLAIN'], ['LOGIN']] as Array<Array<'PLAIN' | 'LOGIN'>>) {
      const { port } = await startSubmission(mechanisms);
      await expect(
        smtpDeliverRaw({
          ...baseDelivery(port),
          auth: { username: 'relay-user', password: 'wrong' },
          allowInsecureAuth: true,
        }),
      ).rejects.toMatchObject({ code: 'SMTP_AUTH_FAILED' });
    }
  });

  it('refuses to send credentials over an unencrypted connection without allowInsecureAuth', async () => {
    const { port, received } = await startSubmission(['PLAIN']);
    await expect(
      smtpDeliverRaw({
        ...baseDelivery(port),
        auth: { username: 'relay-user', password: 'test-secret-pass' },
      }),
    ).rejects.toMatchObject({ code: 'SMTP_AUTH_INSECURE' });
    expect(received).toHaveLength(0);
  });

  it('accepts relay to a non-local domain only for authenticated sessions', async () => {
    const { port, received } = await startSubmission();
    const remote = { ...baseDelivery(port), recipients: ['stranger@elsewhere.net'] };

    const unauth = await smtpDeliverRaw(remote);
    expect(unauth.accepted).toEqual([]);
    expect(unauth.rejected).toHaveLength(1);
    expect(unauth.rejected[0]!.code).toBe('550');

    const authed = await smtpDeliverRaw({
      ...remote,
      auth: { username: 'relay-user', password: 'test-secret-pass' },
      allowInsecureAuth: true,
    });
    expect(authed.accepted).toEqual(['stranger@elsewhere.net']);
    expect(received).toHaveLength(1);
    expect(received[0]!.recipients).toEqual(['stranger@elsewhere.net']);
  });

  it('engine relay passes credentials, port and tls options to the SMTP layer', async () => {
    const { port, received } = await startSubmission(['PLAIN']);
    const engine = new SovereignMailEngine({
      heloName: 'out.test.local',
      relay: {
        host: '127.0.0.1',
        port,
        username: 'relay-user',
        password: 'test-secret-pass',
        allowInsecureAuth: true,
      },
      starttls: 'off',
      timeoutMs: 5000,
      maxAttempts: 1,
    });
    const result = await engine.sendMessage({
      from: 'alex@quantmail.in',
      to: ['someone@elsewhere.net'],
      subject: 'via relay',
      text: 'hello',
    });
    expect(result.status).toBe('ACCEPTED');
    expect(received[0]!.authenticatedUser).toBe('relay-user');
    engine.close();
  });

  it('dkimDnsRecord returns the exact TXT record name and value', () => {
    const pem = makeKeyPem();
    const record = dkimDnsRecord(pem, 'quantmail.in', 'qm1');
    expect(record.name).toBe('qm1._domainkey.quantmail.in');
    expect(record.type).toBe('TXT');
    expect(record.value).toBe(`v=DKIM1; k=rsa; p=${dkimPublicKeyBase64(pem)}`);
    expect(record.value).toMatch(/^v=DKIM1; k=rsa; p=[A-Za-z0-9+/]+=*$/);
  });
});

describe('sovereign MX resolution and error reporting', () => {
  it('orders MX hosts by priority and strips the trailing dot', () => {
    const hosts = mxHostsFromRecords('example.org', [
      { exchange: 'mx2.example.org.', priority: 20 },
      { exchange: 'mx1.example.org.', priority: 10 },
    ]);
    expect(hosts).toEqual(['mx1.example.org', 'mx2.example.org']);
  });

  it('returns null when there are no MX records so the caller can use the implicit MX', () => {
    expect(mxHostsFromRecords('example.org', [])).toBeNull();
  });

  it('treats a null MX (RFC 7505) as a permanent failure', () => {
    for (const exchange of ['.', '']) {
      expect(() => mxHostsFromRecords('example.com', [{ exchange, priority: 0 }])).toThrowError(
        expect.objectContaining({ code: 'SMTP_NULL_MX' }),
      );
    }
  });

  it('fails fast for a null-MX domain without scheduling a retry', async () => {
    const engine = new SovereignMailEngine({
      heloName: 'mx.quantmail.in',
      mxResolver: async (domain) => mxHostsFromRecords(domain, [{ exchange: '.', priority: 0 }]) ?? [domain],
      retryBaseMs: 10,
    });
    await expect(
      engine.sendMessage({ from: 'no-reply@quantmail.in', to: ['someone@example.com'], subject: 'x', text: 'y' }),
    ).rejects.toThrow(/null MX/);
    expect(engine.pendingCount).toBe(0);
    engine.close();
  });

  it('describes an AggregateError with an empty message using inner error codes', () => {
    const a = Object.assign(new Error('connect ECONNREFUSED 1.2.3.4:25'), { code: 'ECONNREFUSED' });
    const b = Object.assign(new Error(''), { code: 'ENETUNREACH' });
    const aggregate = Object.assign(new AggregateError([a, b], ''), { code: 'ECONNREFUSED' });
    const text = describeSocketError(aggregate);
    expect(text).toContain('ECONNREFUSED');
    expect(text).toContain('connect ECONNREFUSED 1.2.3.4:25');
    expect(text).toContain('ENETUNREACH');
  });

  it('reports host and port in connection failures', async () => {
    await expect(
      smtpDeliverRaw({
        host: '127.0.0.1',
        port: 1,
        heloName: 'test',
        envelopeFrom: 'a@quantmail.in',
        recipients: ['b@example.org'],
        rawMessage: SAMPLE,
        timeoutMs: 2_000,
      }),
    ).rejects.toThrow(/127\.0\.0\.1:1 failed: .*ECONNREFUSED/);
  });
});

describe('sovereign relay sender fallback', () => {
  /** Minimal relay that only accepts approved senders, like OCI Email Delivery. */
  async function startStrictRelay(approved: string[]) {
    const messages: Array<{ envelopeFrom: string; data: string }> = [];
    let mailFromAttempts = 0;
    const server = createNetServer((socket) => {
      let buffer = '';
      let inData = false;
      let envelopeFrom = '';
      socket.write('220 relay.test ESMTP\r\n');
      socket.on('data', (chunk) => {
        buffer += chunk.toString('utf8');
        for (;;) {
          if (inData) {
            const end = buffer.indexOf('\r\n.\r\n');
            if (end === -1) return;
            const data = buffer.slice(0, end);
            buffer = buffer.slice(end + 5);
            inData = false;
            const fromHeader = /^From: .*<([^>]+)>/im.exec(data)?.[1] ?? /^From: (\S+)/im.exec(data)?.[1] ?? '';
            if (approved.includes(fromHeader.toLowerCase())) {
              messages.push({ envelopeFrom, data });
              socket.write('250 queued\r\n');
            } else {
              socket.write(`535 Authorization failed: Body From address <${fromHeader}> not authorized\r\n`);
            }
            continue;
          }
          const lineEnd = buffer.indexOf('\r\n');
          if (lineEnd === -1) return;
          const line = buffer.slice(0, lineEnd);
          buffer = buffer.slice(lineEnd + 2);
          const upper = line.toUpperCase();
          if (upper.startsWith('EHLO') || upper.startsWith('HELO')) socket.write('250 relay.test\r\n');
          else if (upper.startsWith('MAIL FROM:')) {
            mailFromAttempts += 1;
            envelopeFrom = (/<([^>]*)>/.exec(line)?.[1] ?? '').toLowerCase();
            socket.write(
              approved.includes(envelopeFrom)
                ? '250 ok\r\n'
                : `535 Authorization failed: Envelope From address <${envelopeFrom}> not authorized\r\n`,
            );
          } else if (upper.startsWith('RCPT TO:')) socket.write('250 ok\r\n');
          else if (upper === 'DATA') {
            inData = true;
            socket.write('354 go ahead\r\n');
          } else if (upper === 'QUIT') {
            socket.end('221 bye\r\n');
            return;
          } else socket.write('250 ok\r\n');
        }
      });
      socket.on('error', () => undefined);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as AddressInfo).port;
    return {
      port,
      messages,
      attempts: () => mailFromAttempts,
      close: () => new Promise<void>((resolve) => server.close(() => resolve())),
    };
  }

  function relayEngine(port: number, fallback?: string) {
    return new SovereignMailEngine({
      heloName: 'out.test.local',
      relay: { host: '127.0.0.1', port },
      starttls: 'off',
      timeoutMs: 5000,
      maxAttempts: 1,
      ...(fallback ? { relayFallbackFrom: fallback } : {}),
    });
  }

  it('resends from the approved fallback with Reply-To when the relay refuses the user address', async () => {
    const relay = await startStrictRelay(['no-reply@quantmail.in']);
    const engine = relayEngine(relay.port, 'QuantMail <no-reply@quantmail.in>');
    try {
      const result = await engine.sendMessage({
        from: 'Alice <alice@quantmail.in>',
        to: ['someone@elsewhere.net'],
        subject: 'fallback',
        text: 'hi',
      });
      expect(result.status).toBe('ACCEPTED');
      expect(relay.messages).toHaveLength(1);
      expect(relay.messages[0]!.envelopeFrom).toBe('no-reply@quantmail.in');
      expect(relay.messages[0]!.data).toMatch(/^From: "Alice via QuantMail" <no-reply@quantmail\.in>/m);
      expect(relay.messages[0]!.data).toMatch(/^Reply-To: alice@quantmail\.in/m);

      // The refusal is remembered, so the next send goes straight to the fallback.
      const before = relay.attempts();
      await engine.sendMessage({ from: 'alice@quantmail.in', to: ['x@elsewhere.net'], subject: 'again', text: 'hi' });
      expect(relay.attempts() - before).toBe(1);
      expect(engine.pendingCount).toBe(0);
    } finally {
      engine.close();
      await relay.close();
    }
  });

  it('keeps the user address when the relay approves it', async () => {
    const relay = await startStrictRelay(['alice@quantmail.in', 'no-reply@quantmail.in']);
    const engine = relayEngine(relay.port, 'no-reply@quantmail.in');
    try {
      await engine.sendMessage({ from: 'alice@quantmail.in', to: ['someone@elsewhere.net'], subject: 'own', text: 'hi' });
      expect(relay.messages[0]!.envelopeFrom).toBe('alice@quantmail.in');
      expect(relay.messages[0]!.data).not.toMatch(/via QuantMail/);
    } finally {
      engine.close();
      await relay.close();
    }
  });

  it('fails without retrying when no fallback is configured', async () => {
    const relay = await startStrictRelay(['no-reply@quantmail.in']);
    const engine = relayEngine(relay.port);
    try {
      await expect(
        engine.sendMessage({ from: 'alice@quantmail.in', to: ['someone@elsewhere.net'], subject: 'x', text: 'y' }),
      ).rejects.toMatchObject({ code: 'SMTP_DELIVERY_FAILED', statusCode: 502 });
      expect(engine.pendingCount).toBe(0);
    } finally {
      engine.close();
      await relay.close();
    }
  });
});

describe('sovereign local delivery', () => {
  it('hands recipients on hosted domains to localDeliver without resolving MX', async () => {
    const resolved: string[] = [];
    const delivered: Array<{ from: string; recipients: string[]; raw: string }> = [];
    const engine = new SovereignMailEngine({
      heloName: 'mx.quantmail.in',
      localDomains: ['QuantMail.in'],
      localDeliver: (envelope) => {
        delivered.push(envelope);
        return envelope.recipients;
      },
      mxResolver: async (domain) => {
        resolved.push(domain);
        return ['127.0.0.1'];
      },
    });
    const result = await engine.sendMessage({
      from: 'alice@quantmail.in',
      to: ['bob@quantmail.in'],
      subject: 'local',
      text: 'hello bob',
    });
    expect(result.status).toBe('ACCEPTED');
    expect(resolved).toEqual([]);
    expect(delivered).toHaveLength(1);
    expect(delivered[0]?.recipients).toEqual(['bob@quantmail.in']);
    expect(delivered[0]?.raw).toContain('Subject: local');
    expect(engine.pendingCount).toBe(0);
    engine.close();
  });

  it('rejects with NO_LOCAL_MAILBOX (422) when no local recipient has a mailbox', async () => {
    const engine = new SovereignMailEngine({
      localDomains: ['quantmail.in'],
      localDeliver: () => [],
      mxResolver: async () => {
        throw new Error('must not resolve MX for a local domain');
      },
    });
    await expect(
      engine.sendMessage({ from: 'alice@quantmail.in', to: ['ghost@quantmail.in'], subject: 'x', text: 'y' }),
    ).rejects.toMatchObject({ code: 'NO_LOCAL_MAILBOX', statusCode: 422 });
    expect(engine.pendingCount).toBe(0);
    engine.close();
  });

  it('still delivers to remote domains over SMTP when a local recipient is also present', async () => {
    const received: InboundEnvelope[] = [];
    const inbound = new SmtpInboundServer({
      port: 0,
      host: '127.0.0.1',
      heloName: 'mx.test.local',
      localDomains: ['example.org'],
      onMessage: (env) => {
        received.push(env);
      },
    });
    const { port } = await inbound.listen();
    const local: string[] = [];
    const engine = new SovereignMailEngine({
      heloName: 'out.test.local',
      starttls: 'off',
      localDomains: ['quantmail.in'],
      localDeliver: ({ recipients }) => {
        local.push(...recipients);
        return recipients;
      },
      mxResolver: async () => ['127.0.0.1'],
      mxPorts: [port],
    });
    try {
      await engine.sendMessage({
        from: 'alice@quantmail.in',
        to: ['bob@quantmail.in', 'carol@example.org'],
        subject: 'mixed',
        text: 'hi',
      });
      expect(local).toEqual(['bob@quantmail.in']);
      expect(received).toHaveLength(1);
      expect(received[0]?.recipients).toEqual(['carol@example.org']);
    } finally {
      engine.close();
      await inbound.close();
    }
  });
});
