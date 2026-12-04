import { afterEach, describe, expect, it } from 'vitest';
import { generateKeyPairSync } from 'node:crypto';
import {
  AttachmentLimitError,
  MAX_TOTAL_ATTACHMENT_BYTES,
  assertAttachmentsWithinLimit,
  decodedSize,
  type OutgoingAttachment,
} from '../src/attachment-limits.js';
import {
  SmtpInboundServer,
  SovereignMailEngine,
  applyOutgoingAttachments,
  dkimPublicKeyBase64,
  encodeFilenameParam,
  verifyDkimSignature,
  type InboundEnvelope,
} from '../src/sovereign-mail-engine.js';
import { SmartInboxEngine } from '../src/smart-inbox.js';

/** Base64 string that decodes to exactly `bytes` bytes, without allocating the buffer. */
function base64OfSize(bytes: number): string {
  const full = Math.floor(bytes / 3);
  const rem = bytes % 3;
  return 'AAAA'.repeat(full) + (rem === 1 ? 'AA==' : rem === 2 ? 'AAA=' : '');
}

const BASE = [
  'From: alex@quantmail.in',
  'To: bob@quantmail.in',
  'Subject: Hi',
  'MIME-Version: 1.0',
  'Content-Type: multipart/alternative; boundary="alt-1"',
  '',
  '--alt-1',
  'Content-Type: text/plain; charset="utf-8"',
  '',
  'hello',
  '--alt-1--',
  '',
].join('\r\n');

describe('attachment limits', () => {
  it('computes decoded size with padding', () => {
    for (const n of [0, 1, 2, 3, 4, 5, 100]) {
      const content = Buffer.alloc(n, 7).toString('base64');
      expect(decodedSize({ content })).toBe(n);
    }
    expect(decodedSize({ content: 'QUJD\r\nREVG' })).toBe(6);
  });

  it('accepts exactly the limit and rejects one byte over', () => {
    const at: OutgoingAttachment[] = [
      { filename: 'a.bin', content: base64OfSize(MAX_TOTAL_ATTACHMENT_BYTES - 10) },
      { filename: 'b.bin', content: base64OfSize(10) },
    ];
    expect(() => assertAttachmentsWithinLimit(at)).not.toThrow();

    const over = [...at, { filename: 'c.bin', content: base64OfSize(1) }];
    let caught: unknown;
    try {
      assertAttachmentsWithinLimit(over);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(AttachmentLimitError);
    expect((caught as AttachmentLimitError).code).toBe('ATTACHMENTS_TOO_LARGE');
    expect((caught as AttachmentLimitError).status).toBe(413);
  });

  it('allows undefined and empty lists', () => {
    expect(() => assertAttachmentsWithinLimit(undefined)).not.toThrow();
    expect(() => assertAttachmentsWithinLimit([])).not.toThrow();
  });

  it('rejects invalid base64 and missing filename with INVALID_ATTACHMENT', () => {
    for (const att of [
      { filename: 'x.txt', content: 'not base64!!' },
      { filename: 'x.txt', content: 'abc' },
      { filename: '', content: 'QUJD' },
    ]) {
      expect(() => assertAttachmentsWithinLimit([att])).toThrow(
        expect.objectContaining({ code: 'INVALID_ATTACHMENT' }),
      );
    }
  });
});

describe('MIME attachments', () => {
  it('leaves the message byte-identical without attachments', () => {
    expect(applyOutgoingAttachments(BASE, undefined)).toBe(BASE);
    expect(applyOutgoingAttachments(BASE, [])).toBe(BASE);
  });

  it('wraps the alternative part in multipart/mixed with base64 parts', () => {
    const content = Buffer.alloc(200, 65).toString('base64');
    const raw = applyOutgoingAttachments(BASE, [
      { filename: 'report.pdf', contentType: 'application/pdf', content },
      { filename: 'logo.png', contentType: 'image/png', content: 'iVBORw==', inline: true, contentId: 'logo@qm' },
    ]);

    const match = raw.match(/^Content-Type: multipart\/mixed; boundary="([^"]+)"$/m);
    expect(match).not.toBeNull();
    const boundary = match![1]!;
    const [headers, body] = [raw.slice(0, raw.indexOf('\r\n\r\n')), raw.slice(raw.indexOf('\r\n\r\n') + 4)];
    expect(headers).toContain('Subject: Hi');
    expect(headers).not.toContain('multipart/alternative');

    const parts = body.split(`--${boundary}`);
    expect(parts).toHaveLength(5); // preamble, alt, pdf, png, closing
    expect(parts[4]).toBe('--\r\n');
    expect(parts[1]).toContain('Content-Type: multipart/alternative; boundary="alt-1"');
    expect(parts[1]).toContain('--alt-1--');
    expect(parts[2]).toContain('Content-Type: application/pdf; name="report.pdf"');
    expect(parts[2]).toContain('Content-Transfer-Encoding: base64');
    expect(parts[2]).toContain('Content-Disposition: attachment; filename="report.pdf"');
    const b64Lines = parts[2]!.split('\r\n\r\n')[1]!.trim().split('\r\n');
    expect(b64Lines.every((line) => line.length <= 76)).toBe(true);
    expect(b64Lines[0]).toHaveLength(76);
    expect(b64Lines.join('')).toBe(content);
    expect(parts[3]).toContain('Content-Disposition: inline; filename="logo.png"');
    expect(parts[3]).toContain('Content-ID: <logo@qm>');
  });

  it('RFC 2231-encodes non-ASCII filenames', () => {
    expect(encodeFilenameParam('plain.txt')).toBe('filename="plain.txt"');
    expect(encodeFilenameParam('résumé (1).pdf')).toBe("filename*=UTF-8''r%C3%A9sum%C3%A9%20%281%29.pdf");
    const raw = applyOutgoingAttachments(BASE, [{ filename: '日本.txt', content: 'QUJD' }]);
    expect(raw).toContain("Content-Disposition: attachment; filename*=UTF-8''%E6%97%A5%E6%9C%AC.txt");
  });
});

describe('sovereign send with attachments', () => {
  const servers: SmtpInboundServer[] = [];
  afterEach(async () => {
    while (servers.length) await servers.pop()?.close();
  });

  it('delivers a DKIM-signed multipart/mixed message that verifies', async () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    const received: InboundEnvelope[] = [];
    const inbound = new SmtpInboundServer({
      port: 0,
      host: '127.0.0.1',
      localDomains: ['quantmail.in'],
      onMessage: (env) => {
        received.push(env);
      },
    });
    servers.push(inbound);
    const { port } = await inbound.listen();

    const engine = new SovereignMailEngine({
      mxResolver: async () => ['127.0.0.1'],
      mxPorts: [port],
      starttls: 'off',
      timeoutMs: 5000,
      dkimLookup: () => ({ selector: 'qm1', privateKeyPem: pem }),
    });
    const result = await engine.sendMessage({
      from: 'alex@quantmail.in',
      to: ['alex@quantmail.in'],
      subject: 'With file',
      text: 'see attached',
      html: '<p>see attached</p>',
      attachments: [{ filename: 'notes.txt', contentType: 'text/plain', content: Buffer.from('hi').toString('base64') }],
    });
    expect(result.status).toBe('ACCEPTED');
    const raw = received[0]!.raw;
    expect(raw).toMatch(/Content-Type: multipart\/mixed; boundary=/);
    expect(raw).toContain('filename="notes.txt"');
    expect((await verifyDkimSignature(raw, dkimPublicKeyBase64(pem))).status).toBe('pass');
    engine.close();
  });

  it('passes composed attachments from the inbox send path to the transport', async () => {
    const delivered: string[] = [];
    const engine = new SovereignMailEngine({
      mxResolver: async () => [],
      localDomains: ['quantmail.in'],
      localDeliver: ({ recipients, raw }) => {
        delivered.push(raw);
        return recipients;
      },
    });
    const inbox = new SmartInboxEngine();
    const content = Buffer.from('quarterly numbers attached').toString('base64');
    const result = await inbox.queueOrSendEmail(
      {
        ownerId: 'usr_att',
        accountId: 'acc_att',
        from: 'alex@quantmail.in',
        to: ['bob@quantmail.in'],
        subject: 'Report',
        body: 'see attached',
        attachments: [
          { filename: 'report.csv', contentType: 'text/csv', contentBase64: content },
          // Metadata-only entries carry no bytes and must not break the send.
          { filename: 'missing.bin', sizeBytes: 10 },
        ],
      },
      engine,
    );
    expect(result.status).toBe('SENT');
    expect(delivered).toHaveLength(1);
    const raw = delivered[0]!;
    expect(raw).toMatch(/Content-Type: multipart\/mixed; boundary=/);
    expect(raw).toContain('Content-Disposition: attachment; filename="report.csv"');
    expect(raw).toContain(content);
    expect(raw).not.toContain('missing.bin');
    engine.close();
  });

  it('rejects oversized attachments before delivery', async () => {
    const engine = new SovereignMailEngine({ mxResolver: async () => [] });
    await expect(
      engine.sendMessage({
        from: 'alex@quantmail.in',
        to: ['bob@quantmail.in'],
        subject: 's',
        attachments: [{ filename: 'big.bin', content: base64OfSize(MAX_TOTAL_ATTACHMENT_BYTES + 1) }],
      }),
    ).rejects.toBeInstanceOf(AttachmentLimitError);
    engine.close();
  });
});
