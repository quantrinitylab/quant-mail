import { describe, expect, it, afterEach } from 'vitest';
import { generateKeyPairSync } from 'node:crypto';
import {
  SmtpInboundServer,
  SovereignMailEngine,
  canonicalizeBodyRelaxed,
  dkimDnsRecord,
  dkimPublicKeyBase64,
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
