import { describe, expect, it, afterEach } from 'vitest';
import { generateKeyPairSync } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer as createNetServer, connect as netConnect, type AddressInfo, type Socket } from 'node:net';
import { connect as tlsConnectClient, type TLSSocket } from 'node:tls';
import {
  SmtpInboundServer,
  SovereignMailEngine,
  buildDeliveryStatusNotification,
  canonicalizeBodyRelaxed,
  describeSocketError,
  dkimDnsRecord,
  dkimPublicKeyBase64,
  mxHostsFromRecords,
  signDkimMessage,
  smtpDeliverRaw,
  verifyDkimSignature,
  type InboundEnvelope,
  type SmtpInboundServerOptions,
  type SovereignBounce,
  type SovereignMailEngineOptions,
} from '../src/sovereign-mail-engine.js';
import { DirectMxController, parseDirectMxMode } from '../src/direct-mx.js';
import { SqliteRetryStore } from '../src/delivery-queue-store.js';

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
  async function startStrictRelay(approved: string[], rejectRecipients: string[] = [], maxDataBytes?: number) {
    const messages: Array<{ envelopeFrom: string; data: string; recipients: string[] }> = [];
    let mailFromAttempts = 0;
    const server = createNetServer((socket) => {
      let buffer = '';
      let inData = false;
      let envelopeFrom = '';
      let recipients: string[] = [];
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
            if (maxDataBytes !== undefined && Buffer.byteLength(data, 'utf8') > maxDataBytes) {
              socket.write('552 5.3.4 Message size exceeds fixed maximum message size\r\n');
            } else if (approved.includes(fromHeader.toLowerCase())) {
              messages.push({ envelopeFrom, data, recipients });
              socket.write('250 queued\r\n');
            } else {
              socket.write(`535 Authorization failed: Body From address <${fromHeader}> not authorized\r\n`);
            }
            recipients = [];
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
          } else if (upper.startsWith('RCPT TO:')) {
            const rcpt = (/<([^>]*)>/.exec(line)?.[1] ?? '').toLowerCase();
            if (rejectRecipients.includes(rcpt)) socket.write('550 5.1.1 recipient not allowed\r\n');
            else {
              recipients.push(rcpt);
              socket.write('250 ok\r\n');
            }
          } else if (upper === 'DATA') {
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

  it('forgets a relay refusal after the TTL and reports refused senders', async () => {
    const relay = await startStrictRelay(['no-reply@quantmail.in']);
    const refused: string[] = [];
    const engine = new SovereignMailEngine({
      heloName: 'out.test.local',
      relay: { host: '127.0.0.1', port: relay.port },
      starttls: 'off',
      timeoutMs: 5000,
      maxAttempts: 1,
      relayFallbackFrom: 'no-reply@quantmail.in',
      relayRefusalTtlMs: 0,
      onRelaySenderRefused: (sender) => refused.push(sender),
    });
    try {
      await engine.sendMessage({ from: 'Alice@QuantMail.in', to: ['a@elsewhere.net'], subject: 'one', text: 'hi' });
      expect(refused).toEqual(['alice@quantmail.in']);
      // TTL 0: the refusal has expired, so the next send tries the user address first again.
      const before = relay.attempts();
      await engine.sendMessage({ from: 'alice@quantmail.in', to: ['b@elsewhere.net'], subject: 'two', text: 'hi' });
      expect(relay.attempts() - before).toBe(2);
      expect(refused).toHaveLength(2);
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

  it('sends as the user through the secondary relay when the primary refuses the sender', async () => {
    const primary = await startStrictRelay(['no-reply@quantmail.in']);
    const secondary = await startStrictRelay(['alice@quantmail.in', 'no-reply@quantmail.in']);
    const engine = new SovereignMailEngine({
      heloName: 'out.test.local',
      relay: { host: '127.0.0.1', port: primary.port },
      secondaryRelay: { host: '127.0.0.1', port: secondary.port },
      starttls: 'off',
      timeoutMs: 5000,
      maxAttempts: 1,
      relayFallbackFrom: 'no-reply@quantmail.in',
    });
    try {
      const result = await engine.sendMessage({ from: 'alice@quantmail.in', to: ['b@elsewhere.net'], subject: 's', text: 'hi' });
      expect(result.status).toBe('ACCEPTED');
      expect(primary.messages).toHaveLength(0);
      expect(secondary.messages).toHaveLength(1);
      expect(secondary.messages[0]!.envelopeFrom).toBe('alice@quantmail.in');
      expect(secondary.messages[0]!.data).not.toMatch(/via QuantMail/);
    } finally {
      engine.close();
      await primary.close();
      await secondary.close();
    }
  });

  it('fails over to the secondary relay when the primary is unreachable', async () => {
    const dead = await startStrictRelay([]);
    const deadPort = dead.port;
    await dead.close();
    const secondary = await startStrictRelay(['alice@quantmail.in']);
    const engine = new SovereignMailEngine({
      heloName: 'out.test.local',
      relay: { host: '127.0.0.1', port: deadPort },
      secondaryRelay: { host: '127.0.0.1', port: secondary.port },
      starttls: 'off',
      timeoutMs: 5000,
      maxAttempts: 1,
    });
    try {
      await engine.sendMessage({ from: 'alice@quantmail.in', to: ['b@elsewhere.net'], subject: 's', text: 'hi' });
      expect(secondary.messages).toHaveLength(1);
      expect(engine.pendingCount).toBe(0);
    } finally {
      engine.close();
      await secondary.close();
    }
  });

  it('sends messages over the primary size limit through the secondary relay first', async () => {
    const primary = await startStrictRelay(['alice@quantmail.in']);
    const secondary = await startStrictRelay(['alice@quantmail.in']);
    const engine = new SovereignMailEngine({
      heloName: 'out.test.local',
      relay: { host: '127.0.0.1', port: primary.port, maxMessageBytes: 2048 },
      secondaryRelay: { host: '127.0.0.1', port: secondary.port },
      starttls: 'off',
      timeoutMs: 5000,
      maxAttempts: 1,
    });
    try {
      await engine.sendMessage({ from: 'alice@quantmail.in', to: ['b@elsewhere.net'], subject: 'small', text: 'hi' });
      await engine.sendMessage({ from: 'alice@quantmail.in', to: ['b@elsewhere.net'], subject: 'big', text: 'x'.repeat(8000) });
      expect(primary.messages.map((m) => /^Subject: (.*)$/m.exec(m.data)?.[1]?.trim())).toEqual(['small']);
      expect(secondary.messages.map((m) => /^Subject: (.*)$/m.exec(m.data)?.[1]?.trim())).toEqual(['big']);
    } finally {
      engine.close();
      await primary.close();
      await secondary.close();
    }
  });

  it('refuses a message larger than every relay limit with 413 before sending anything', async () => {
    const primary = await startStrictRelay(['alice@quantmail.in']);
    const secondary = await startStrictRelay(['alice@quantmail.in']);
    const delivered: string[] = [];
    const engine = new SovereignMailEngine({
      heloName: 'out.test.local',
      relay: { host: '127.0.0.1', port: primary.port, maxMessageBytes: 2048 },
      secondaryRelay: { host: '127.0.0.1', port: secondary.port, maxMessageBytes: 4096 },
      starttls: 'off',
      timeoutMs: 5000,
      maxAttempts: 3,
      localDomains: ['quantmail.in'],
      localDeliver: ({ recipients, raw }) => {
        delivered.push(raw);
        return recipients;
      },
    });
    try {
      await expect(
        engine.sendMessage({
          from: 'alice@quantmail.in',
          to: ['b@elsewhere.net', 'bob@quantmail.in'],
          subject: 'huge',
          text: 'x'.repeat(8000),
        }),
      ).rejects.toMatchObject({ code: 'MESSAGE_TOO_LARGE', statusCode: 413 });
      expect(primary.attempts() + secondary.attempts()).toBe(0);
      expect(delivered).toHaveLength(0);
      expect(engine.pendingCount).toBe(0);

      // Local-only mail is not bound by the relay limits.
      await engine.sendMessage({ from: 'alice@quantmail.in', to: ['bob@quantmail.in'], subject: 'huge', text: 'x'.repeat(8000) });
      expect(delivered).toHaveLength(1);
    } finally {
      engine.close();
      await primary.close();
      await secondary.close();
    }
  });

  it('skips a relay whose limit is too small and keeps order otherwise', async () => {
    const primary = await startStrictRelay(['alice@quantmail.in']);
    const secondary = await startStrictRelay(['alice@quantmail.in']);
    const engine = new SovereignMailEngine({
      heloName: 'out.test.local',
      relay: { host: '127.0.0.1', port: primary.port, maxMessageBytes: 2048 },
      secondaryRelay: { host: '127.0.0.1', port: secondary.port, maxMessageBytes: 64 * 1024 },
      starttls: 'off',
      timeoutMs: 5000,
      maxAttempts: 1,
    });
    try {
      await engine.sendMessage({ from: 'alice@quantmail.in', to: ['b@elsewhere.net'], subject: 'big', text: 'x'.repeat(8000) });
      expect(primary.attempts()).toBe(0);
      expect(secondary.messages).toHaveLength(1);
    } finally {
      engine.close();
      await primary.close();
      await secondary.close();
    }
  });

  it('treats a 552 size rejection as permanent: no retry, sender gets a bounce', async () => {
    const relay = await startStrictRelay(['alice@quantmail.in'], [], 1024);
    const bounces: Array<{ reason: string; codes: string[] }> = [];
    const engine = new SovereignMailEngine({
      heloName: 'out.test.local',
      relay: { host: '127.0.0.1', port: relay.port },
      starttls: 'off',
      timeoutMs: 5000,
      maxAttempts: 5,
      retryBaseMs: 10,
      localDomains: ['quantmail.in'],
      localDeliver: ({ recipients }) => recipients,
      onBounce: (bounce) => bounces.push({ reason: bounce.reason, codes: bounce.recipients.map((r) => r.code) }),
    });
    try {
      // External only: the caller sees a clear 413, nothing is queued.
      await expect(
        engine.sendMessage({ from: 'alice@quantmail.in', to: ['b@elsewhere.net'], subject: 'big', text: 'x'.repeat(4000) }),
      ).rejects.toMatchObject({ code: 'MESSAGE_TOO_LARGE', statusCode: 413 });
      expect(engine.pendingCount).toBe(0);

      // Mixed: the local copy is delivered, the external recipient bounces at once.
      const result = await engine.sendMessage({
        from: 'alice@quantmail.in',
        to: ['b@elsewhere.net', 'bob@quantmail.in'],
        subject: 'big',
        text: 'x'.repeat(4000),
      });
      expect(result.status).toBe('ACCEPTED');
      expect(engine.pendingCount).toBe(0);
      expect(bounces).toEqual([{ reason: 'rejected', codes: ['552'] }]);
      expect(relay.messages).toHaveLength(0);
    } finally {
      engine.close();
      await relay.close();
    }
  });

  it('uses the no-reply fallback on the primary when the secondary refuses every recipient', async () => {
    const primary = await startStrictRelay(['no-reply@quantmail.in']);
    const secondary = await startStrictRelay(['alice@quantmail.in'], ['b@elsewhere.net']);
    const engine = new SovereignMailEngine({
      heloName: 'out.test.local',
      relay: { host: '127.0.0.1', port: primary.port },
      secondaryRelay: { host: '127.0.0.1', port: secondary.port },
      starttls: 'off',
      timeoutMs: 5000,
      maxAttempts: 1,
      relayFallbackFrom: 'no-reply@quantmail.in',
    });
    try {
      const result = await engine.sendMessage({ from: 'alice@quantmail.in', to: ['b@elsewhere.net'], subject: 's', text: 'hi' });
      expect(result.status).toBe('ACCEPTED');
      expect(secondary.messages).toHaveLength(0);
      expect(primary.messages).toHaveLength(1);
      expect(primary.messages[0]!.envelopeFrom).toBe('no-reply@quantmail.in');
      expect(primary.messages[0]!.data).toMatch(/^Reply-To: .*alice@quantmail\.in/im);
    } finally {
      engine.close();
      await primary.close();
      await secondary.close();
    }
  });

  it('offers only the refused recipients to the secondary relay', async () => {
    const primary = await startStrictRelay(['alice@quantmail.in'], ['c@elsewhere.net']);
    const secondary = await startStrictRelay(['alice@quantmail.in']);
    const engine = new SovereignMailEngine({
      heloName: 'out.test.local',
      relay: { host: '127.0.0.1', port: primary.port },
      secondaryRelay: { host: '127.0.0.1', port: secondary.port },
      starttls: 'off',
      timeoutMs: 5000,
      maxAttempts: 1,
    });
    try {
      await engine.sendMessage({
        from: 'alice@quantmail.in',
        to: ['b@elsewhere.net', 'c@elsewhere.net'],
        subject: 's',
        text: 'hi',
      });
      expect(primary.messages.map((m) => m.recipients)).toEqual([['b@elsewhere.net']]);
      expect(secondary.messages.map((m) => m.recipients)).toEqual([['c@elsewhere.net']]);
      expect(engine.pendingCount).toBe(0);
    } finally {
      engine.close();
      await primary.close();
      await secondary.close();
    }
  });

  async function closedPort(): Promise<number> {
    const probe = await startStrictRelay([]);
    await probe.close();
    return probe.port;
  }

  function directEngine(relayPort: number, directPort: number, extra: Partial<SovereignMailEngineOptions> = {}) {
    return new SovereignMailEngine({
      heloName: 'out.test.local',
      relay: { host: '127.0.0.1', port: relayPort },
      starttls: 'off',
      timeoutMs: 5000,
      maxAttempts: 1,
      directGate: () => true,
      directPort,
      directTimeoutMs: 2000,
      mxResolver: async () => ['127.0.0.1'],
      ...extra,
    });
  }

  it('delivers straight to the MX when the direct gate allows it', async () => {
    const mx = await startStrictRelay(['alice@quantmail.in']);
    const relay = await startStrictRelay(['alice@quantmail.in']);
    const routes: string[] = [];
    const engine = directEngine(relay.port, mx.port, { onDelivery: (event) => routes.push(`${event.route}:${event.status}`) });
    try {
      const result = await engine.sendMessage({ from: 'alice@quantmail.in', to: ['b@elsewhere.net'], subject: 's', text: 'hi' });
      expect(result.status).toBe('ACCEPTED');
      expect(mx.messages).toHaveLength(1);
      expect(mx.messages[0]!.envelopeFrom).toBe('alice@quantmail.in');
      expect(relay.messages).toHaveLength(0);
      expect(routes).toEqual(['direct:delivered']);
      expect(engine.deliveryStats).toMatchObject({ directAttempts: 1, directDelivered: 1, directFallbacks: 0 });
    } finally {
      engine.close();
      await mx.close();
      await relay.close();
    }
  });

  it('falls back to the relay when the MX cannot be reached', async () => {
    const relay = await startStrictRelay(['alice@quantmail.in']);
    const engine = directEngine(relay.port, await closedPort());
    try {
      await engine.sendMessage({ from: 'alice@quantmail.in', to: ['b@elsewhere.net'], subject: 's', text: 'hi' });
      expect(relay.messages.map((m) => m.recipients)).toEqual([['b@elsewhere.net']]);
      expect(engine.deliveryStats).toMatchObject({ directAttempts: 1, directDelivered: 0, directFallbacks: 1 });
    } finally {
      engine.close();
      await relay.close();
    }
  });

  it('skips direct delivery when the gate says no', async () => {
    const mx = await startStrictRelay(['alice@quantmail.in']);
    const relay = await startStrictRelay(['alice@quantmail.in']);
    const engine = directEngine(relay.port, mx.port, { directGate: () => false });
    try {
      await engine.sendMessage({ from: 'alice@quantmail.in', to: ['b@elsewhere.net'], subject: 's', text: 'hi' });
      expect(mx.messages).toHaveLength(0);
      expect(relay.messages).toHaveLength(1);
      expect(engine.deliveryStats.directAttempts).toBe(0);
    } finally {
      engine.close();
      await mx.close();
      await relay.close();
    }
  });

  it('bounces an unknown mailbox from the MX instead of resending it through the relay', async () => {
    const mx = await startStrictRelay(['alice@quantmail.in'], ['ghost@elsewhere.net']);
    const relay = await startStrictRelay(['alice@quantmail.in']);
    const bounces: SovereignBounce[] = [];
    const engine = directEngine(relay.port, mx.port, { onBounce: (bounce) => bounces.push(bounce) });
    try {
      await engine.sendMessage({
        from: 'Alice <alice@quantmail.in>',
        to: ['b@elsewhere.net', 'ghost@elsewhere.net'],
        subject: 'Quarterly plan',
        text: 'hi',
      });
      expect(mx.messages.map((m) => m.recipients)).toEqual([['b@elsewhere.net']]);
      expect(relay.messages).toHaveLength(0);
      expect(bounces).toHaveLength(1);
      expect(bounces[0]).toMatchObject({ originalSender: 'alice@quantmail.in', reason: 'rejected' });
      expect(bounces[0]!.recipients.map((entry) => entry.recipient)).toEqual(['ghost@elsewhere.net']);
      expect(bounces[0]!.originalHeaders).toMatch(/^Subject: Quarterly plan$/m);
    } finally {
      engine.close();
      await mx.close();
      await relay.close();
    }
  });

  it('does not retry recipients the relay refused permanently and reports them once', async () => {
    const relay = await startStrictRelay(['alice@quantmail.in'], ['c@elsewhere.net']);
    const bounces: SovereignBounce[] = [];
    const engine = new SovereignMailEngine({
      heloName: 'out.test.local',
      relay: { host: '127.0.0.1', port: relay.port },
      starttls: 'off',
      timeoutMs: 5000,
      maxAttempts: 3,
      retryBaseMs: 10,
      onBounce: (bounce) => bounces.push(bounce),
    });
    try {
      await engine.sendMessage({ from: 'alice@quantmail.in', to: ['b@elsewhere.net', 'c@elsewhere.net'], subject: 's', text: 'hi' });
      expect(engine.pendingCount).toBe(0);
      expect(bounces.map((bounce) => bounce.recipients.map((entry) => entry.code))).toEqual([['550']]);
    } finally {
      engine.close();
      await relay.close();
    }
  });

  it('never bounces mail sent by an automated address', async () => {
    const relay = await startStrictRelay(['no-reply@quantmail.in'], ['c@elsewhere.net']);
    const bounces: SovereignBounce[] = [];
    const engine = new SovereignMailEngine({
      heloName: 'out.test.local',
      relay: { host: '127.0.0.1', port: relay.port },
      starttls: 'off',
      timeoutMs: 5000,
      maxAttempts: 1,
      onBounce: (bounce) => bounces.push(bounce),
    });
    try {
      await engine.sendMessage({ from: 'no-reply@quantmail.in', to: ['b@elsewhere.net', 'c@elsewhere.net'], subject: 's', text: 'hi' });
      expect(bounces).toHaveLength(0);
    } finally {
      engine.close();
      await relay.close();
    }
  });

  async function waitFor(check: () => boolean, timeoutMs = 5000): Promise<void> {
    const start = Date.now();
    while (!check()) {
      if (Date.now() - start > timeoutMs) throw new Error('timed out waiting for condition');
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }

  it('keeps a deferred delivery in the retry store and sends it after a restart', async () => {
    const store = new SqliteRetryStore();
    const deadPort = await closedPort();
    const first = new SovereignMailEngine({
      heloName: 'out.test.local',
      relay: { host: '127.0.0.1', port: deadPort },
      starttls: 'off',
      timeoutMs: 2000,
      maxAttempts: 5,
      retryBaseMs: 60_000,
      retryStore: store,
    });
    await expect(
      first.sendMessage({ from: 'alice@quantmail.in', to: ['b@elsewhere.net'], subject: 'Survives restart', text: 'hi' }),
    ).rejects.toThrow();
    expect(first.pendingCount).toBe(1);
    first.close();
    // Closing the engine (a deploy or restart) must not drop the queued delivery.
    expect(store.size).toBe(1);
    const [entry] = store.loadAll();
    expect(entry!.item.recipients).toEqual(['b@elsewhere.net']);
    expect(entry!.item.attempts).toBe(2);
    expect(entry!.notify).toBe(false);

    // Make it overdue so the next engine sends it right away.
    store.save({ ...entry!, dueAt: Date.now() - 1000 });
    const relay = await startStrictRelay(['alice@quantmail.in']);
    const second = new SovereignMailEngine({
      heloName: 'out.test.local',
      relay: { host: '127.0.0.1', port: relay.port },
      starttls: 'off',
      timeoutMs: 5000,
      maxAttempts: 5,
      retryBaseMs: 60_000,
      retryStore: store,
    });
    try {
      expect(second.pendingCount).toBe(1);
      await waitFor(() => relay.messages.length === 1 && store.size === 0);
      expect(relay.messages[0]!.recipients).toEqual(['b@elsewhere.net']);
      expect(relay.messages[0]!.data).toMatch(/^Subject: Survives restart$/m);
      expect(second.pendingCount).toBe(0);
    } finally {
      second.close();
      store.close();
      await relay.close();
    }
  });

  it('removes a queued delivery from the store when the retry budget runs out', async () => {
    const store = new SqliteRetryStore();
    const deadPort = await closedPort();
    const engine = new SovereignMailEngine({
      heloName: 'out.test.local',
      relay: { host: '127.0.0.1', port: deadPort },
      starttls: 'off',
      timeoutMs: 2000,
      maxAttempts: 2,
      retryBaseMs: 200,
      retryStore: store,
    });
    try {
      await expect(
        engine.sendMessage({ from: 'alice@quantmail.in', to: ['b@elsewhere.net'], subject: 's', text: 'hi' }),
      ).rejects.toThrow();
      expect(store.size).toBe(1);
      await waitFor(() => store.size === 0 && engine.pendingCount === 0);
    } finally {
      engine.close();
      store.close();
    }
  });
});

describe('sqlite retry store', () => {
  it('saves, updates, lists soonest first and removes entries', () => {
    const store = new SqliteRetryStore();
    const item = (messageId: string) => ({
      messageId,
      domain: 'elsewhere.net',
      envelopeFrom: 'alice@quantmail.in',
      originalSender: 'alice@quantmail.in',
      recipients: ['b@elsewhere.net'],
      rawMessage: 'Subject: x\r\n\r\nhi',
      attempts: 2,
    });
    store.save({ key: 'm2:elsewhere.net', item: item('m2'), notify: true, dueAt: 2000 });
    store.save({ key: 'm1:elsewhere.net', item: item('m1'), notify: false, dueAt: 1000 });
    store.save({ key: 'm2:elsewhere.net', item: { ...item('m2'), attempts: 3 }, notify: true, dueAt: 3000 });
    const entries = store.loadAll();
    expect(entries.map((entry) => entry.key)).toEqual(['m1:elsewhere.net', 'm2:elsewhere.net']);
    expect(entries[1]).toMatchObject({ notify: true, dueAt: 3000, item: { attempts: 3 } });
    store.remove('m1:elsewhere.net');
    expect(store.size).toBe(1);
    store.close();
  });

  it('persists across reopening the same file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'qm-retry-'));
    const dbPath = join(dir, 'delivery-queue.sqlite');
    try {
      const first = new SqliteRetryStore({ dbPath });
      first.save({
        key: 'm1:elsewhere.net',
        item: {
          messageId: 'm1',
          domain: 'elsewhere.net',
          envelopeFrom: 'alice@quantmail.in',
          originalSender: 'alice@quantmail.in',
          recipients: ['b@elsewhere.net'],
          rawMessage: 'Subject: x\r\n\r\nhi',
          attempts: 2,
        },
        notify: true,
        dueAt: 1000,
      });
      first.close();
      const second = new SqliteRetryStore({ dbPath });
      expect(second.loadAll().map((entry) => entry.item.messageId)).toEqual(['m1']);
      second.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('delivery status notification', () => {
  it('builds an RFC 3464 multipart/report addressed to the sender', () => {
    const report = buildDeliveryStatusNotification(
      {
        messageId: '<m1@quantmail.in>',
        originalSender: 'alice@quantmail.in',
        reason: 'rejected',
        recipients: [{ recipient: 'ghost@elsewhere.net', code: '550', message: '5.1.1 user unknown' }],
        originalHeaders: 'From: alice@quantmail.in\r\nSubject: Plan\r\nMessage-ID: <m1@quantmail.in>',
      },
      { reportingMta: 'mail.quantmail.in', now: new Date('2026-12-04T00:00:00Z') },
    );
    expect(report).toMatch(/^From: Mail Delivery Subsystem <mailer-daemon@quantmail\.in>$/m);
    expect(report).toMatch(/^To: <alice@quantmail\.in>$/m);
    expect(report).toMatch(/^Subject: Undeliverable: Plan$/m);
    expect(report).toMatch(/^Auto-Submitted: auto-replied$/m);
    expect(report).toMatch(/^In-Reply-To: <m1@quantmail\.in>$/m);
    expect(report).toContain('report-type=delivery-status');
    expect(report).toMatch(/^Final-Recipient: rfc822; ghost@elsewhere\.net$/m);
    expect(report).toMatch(/^Status: 5\.1\.1$/m);
    expect(report).toMatch(/^Diagnostic-Code: smtp; 550 5\.1\.1 user unknown$/m);
    expect(report).toContain('Content-Type: text/rfc822-headers');
  });

  it('uses 4.4.7 for mail that expired in the retry queue', () => {
    const report = buildDeliveryStatusNotification(
      {
        messageId: '<m2@quantmail.in>',
        originalSender: 'alice@quantmail.in',
        reason: 'expired',
        recipients: [{ recipient: 'b@slow.example', code: '4.4.7', message: 'expired' }],
        originalHeaders: 'Subject: Hi',
      },
      { reportingMta: 'mail.quantmail.in' },
    );
    expect(report).toMatch(/^Status: 4\.4\.7$/m);
    expect(report).not.toContain('Diagnostic-Code');
  });
});

describe('direct-to-MX controller', () => {
  const resolver = (options: { ptr?: string; spf?: string } = {}) => ({
    resolve4: async () => ['130.210.86.242'],
    reverse: async () => (options.ptr ? [options.ptr] : []),
    resolveTxt: async () => (options.spf ? [[options.spf]] : []),
  });

  it('stays inactive in auto mode until port 25, reverse DNS and SPF all check out', async () => {
    const closed = new DirectMxController({
      mode: 'auto',
      heloName: 'mail.quantmail.in',
      senderDomains: ['quantmail.in'],
      probe: async () => false,
      resolver: resolver({ ptr: 'mail.quantmail.in', spf: 'v=spf1 ip4:130.210.86.242 -all' }),
    });
    expect((await closed.refresh()).active).toBe(false);
    expect(closed.gate({ messageId: '<a@x>', envelopeFrom: 'alice@quantmail.in' })).toBe(false);

    const noPtr = new DirectMxController({
      mode: 'auto',
      heloName: 'mail.quantmail.in',
      senderDomains: ['quantmail.in'],
      probe: async () => true,
      resolver: resolver({ spf: 'v=spf1 ip4:130.210.86.242 -all' }),
    });
    expect(await noPtr.refresh()).toMatchObject({ active: false, port25: 'open', reverseDns: 'missing', spf: 'ok' });

    const noSpf = new DirectMxController({
      mode: 'auto',
      heloName: 'mail.quantmail.in',
      senderDomains: ['quantmail.in'],
      probe: async () => true,
      resolver: resolver({ ptr: 'mail.quantmail.in.', spf: 'v=spf1 include:example.com -all' }),
    });
    expect(await noSpf.refresh()).toMatchObject({ active: false, reverseDns: 'ok', spf: 'missing' });

    const ready = new DirectMxController({
      mode: 'auto',
      heloName: 'mail.quantmail.in',
      senderDomains: ['quantmail.in'],
      probe: async () => true,
      resolver: resolver({ ptr: 'mail.quantmail.in.', spf: 'v=spf1 ip4:130.210.86.242 include:example.com -all' }),
    });
    expect((await ready.refresh()).active).toBe(true);
    expect(ready.gate({ messageId: '<a@x>', envelopeFrom: 'alice@quantmail.in' })).toBe(true);
    expect(ready.gate({ messageId: '<b@x>', envelopeFrom: 'dev@customer.example' })).toBe(false);
  });

  it('applies the daily cap and the warm-up share', () => {
    let now = Date.parse('2026-12-04T10:00:00Z');
    const capped = new DirectMxController({
      mode: 'on',
      heloName: 'mail.quantmail.in',
      senderDomains: ['quantmail.in'],
      dailyCap: 2,
      now: () => now,
    });
    const sends = [1, 2, 3].map((n) => capped.gate({ messageId: `<${n}@x>`, envelopeFrom: 'a@quantmail.in' }));
    expect(sends).toEqual([true, true, false]);
    now += 24 * 60 * 60_000;
    expect(capped.gate({ messageId: '<4@x>', envelopeFrom: 'a@quantmail.in' })).toBe(true);

    const none = new DirectMxController({ mode: 'on', heloName: 'h', senderDomains: ['quantmail.in'], share: 0 });
    expect(none.gate({ messageId: '<5@x>', envelopeFrom: 'a@quantmail.in' })).toBe(false);

    const half = new DirectMxController({ mode: 'on', heloName: 'h', senderDomains: ['quantmail.in'], share: 0.5 });
    const ids = Array.from({ length: 200 }, (_, n) => `<${n}@x>`);
    const first = ids.map((id) => half.gate({ messageId: id, envelopeFrom: 'a@quantmail.in' }));
    const second = ids.map((id) => half.gate({ messageId: id, envelopeFrom: 'a@quantmail.in' }));
    expect(second).toEqual(first);
    const share = first.filter(Boolean).length / ids.length;
    expect(share).toBeGreaterThan(0.3);
    expect(share).toBeLessThan(0.7);
  });

  it('parses the mode setting', () => {
    expect(parseDirectMxMode(undefined)).toBe('off');
    expect(parseDirectMxMode('AUTO')).toBe('auto');
    expect(parseDirectMxMode('on')).toBe('on');
    expect(parseDirectMxMode('yes please')).toBe('off');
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

/** Minimal line-oriented SMTP client: send a command, wait for the final reply line. */
function smtpSession(socket: Socket | TLSSocket) {
  let buffer = '';
  let waiter: ((reply: string) => void) | null = null;
  const onData = (chunk: Buffer): void => {
    buffer += chunk.toString('utf8');
    // A final reply line is "NNN " (space, not dash) followed by CRLF.
    const match = /(?:^|\r\n)(\d{3}) [^\r\n]*\r\n$/.exec(buffer);
    if (match && waiter) {
      const reply = buffer;
      buffer = '';
      const resolve = waiter;
      waiter = null;
      resolve(reply);
    }
  };
  socket.on('data', onData);
  const next = (): Promise<string> =>
    new Promise((resolve, reject) => {
      waiter = resolve;
      setTimeout(() => reject(new Error(`SMTP reply timeout; buffer=${JSON.stringify(buffer)}`)), 4000).unref();
      onData(Buffer.alloc(0));
    });
  return {
    next,
    send: (line: string): Promise<string> => {
      socket.write(`${line}\r\n`);
      return next();
    },
    detach: (): void => {
      socket.off('data', onData);
    },
  };
}

function findOpenssl(): string | null {
  const candidates = ['openssl', 'C:\\Program Files\\Git\\usr\\bin\\openssl.exe'];
  for (const bin of candidates) {
    const probe = spawnSync(bin, ['version'], { encoding: 'utf8' });
    if (probe.status === 0) return bin;
  }
  return null;
}

/** Generates a throwaway self-signed localhost certificate at test time; nothing is committed. */
function makeSelfSignedCert(): { key: Buffer; cert: Buffer } | null {
  const openssl = findOpenssl();
  if (!openssl) return null;
  const dir = mkdtempSync(join(tmpdir(), 'qm-smtp-tls-'));
  const keyPath = join(dir, 'key.pem');
  const certPath = join(dir, 'cert.pem');
  const result = spawnSync(
    openssl,
    ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', keyPath, '-out', certPath, '-days', '1', '-subj', '/CN=localhost'],
    { encoding: 'utf8' },
  );
  if (result.status !== 0) {
    rmSync(dir, { recursive: true, force: true });
    return null;
  }
  const material = { key: readFileSync(keyPath), cert: readFileSync(certPath) };
  rmSync(dir, { recursive: true, force: true });
  return material;
}

const tlsMaterial = makeSelfSignedCert();

describe('inbound SMTP recipient check and STARTTLS', () => {
  const servers: SmtpInboundServer[] = [];
  const sockets: Socket[] = [];

  afterEach(async () => {
    while (sockets.length) sockets.pop()?.destroy();
    while (servers.length) await servers.pop()?.close();
  });

  const start = async (extra: Partial<SmtpInboundServerOptions>, received: InboundEnvelope[] = []) => {
    const inbound = new SmtpInboundServer({
      port: 0,
      host: '127.0.0.1',
      heloName: 'mail.test.local',
      localDomains: ['quantmail.in'],
      onMessage: (env) => {
        received.push(env);
      },
      ...extra,
    });
    servers.push(inbound);
    const { port } = await inbound.listen();
    const socket = netConnect(port, '127.0.0.1');
    sockets.push(socket);
    const session = smtpSession(socket);
    expect(await session.next()).toMatch(/^220 /);
    return { socket, session, port };
  };

  it('answers 550 5.1.1 for a local recipient without a mailbox and 250 for a known one', async () => {
    const { session } = await start({ isKnownRecipient: (address) => address === 'alice@quantmail.in' });
    expect(await session.send('EHLO sender.example')).toMatch(/250 SIZE/);
    expect(await session.send('MAIL FROM:<someone@gmail.com>')).toMatch(/^250 /);
    expect(await session.send('RCPT TO:<ghost@quantmail.in>')).toMatch(/^550 5\.1\.1 /);
    expect(await session.send('RCPT TO:<alice@quantmail.in>')).toMatch(/^250 2\.1\.5 /);
    expect(await session.send('RCPT TO:<stranger@elsewhere.net>')).toMatch(/^550 5\.7\.1 /);
  });

  it('answers 451 when the recipient lookup throws', async () => {
    const { session } = await start({
      isKnownRecipient: () => {
        throw new Error('db down');
      },
      onError: () => undefined,
    });
    await session.send('EHLO sender.example');
    await session.send('MAIL FROM:<someone@gmail.com>');
    expect(await session.send('RCPT TO:<alice@quantmail.in>')).toMatch(/^451 /);
  });

  it('does not advertise STARTTLS when the certificate loader returns nothing', async () => {
    const { session } = await start({ tls: () => undefined });
    const ehlo = await session.send('EHLO sender.example');
    expect(ehlo).not.toContain('STARTTLS');
    expect(await session.send('STARTTLS')).toMatch(/^454 /);
  });

  it.skipIf(!tlsMaterial)('upgrades with STARTTLS and accepts mail over TLS', async () => {
    const received: InboundEnvelope[] = [];
    const { socket, session } = await start({ tls: () => tlsMaterial ?? undefined }, received);
    expect(await session.send('EHLO sender.example')).toContain('250-STARTTLS');
    expect(await session.send('STARTTLS')).toMatch(/^220 /);
    session.detach();

    const secure = tlsConnectClient({ socket, rejectUnauthorized: false, servername: 'localhost' });
    await new Promise<void>((resolve, reject) => {
      secure.once('secureConnect', () => resolve());
      secure.once('error', reject);
    });
    const tlsSession = smtpSession(secure);
    const ehlo = await tlsSession.send('EHLO sender.example');
    expect(ehlo).not.toContain('STARTTLS');
    await tlsSession.send('MAIL FROM:<someone@gmail.com>');
    expect(await tlsSession.send('RCPT TO:<alice@quantmail.in>')).toMatch(/^250 /);
    expect(await tlsSession.send('DATA')).toMatch(/^354 /);
    expect(await tlsSession.send('Subject: over tls\r\n\r\nhello\r\n.')).toMatch(/^250 /);
    expect(received).toHaveLength(1);
    expect(received[0]?.tls).toBe(true);
    expect(received[0]?.raw).toContain('Subject: over tls');
    secure.destroy();
  });
});
