import { describe, expect, it } from 'vitest';
import { RouteError, type RouteContext } from '../src/route-context.js';
import { createFilesRoutes, encodeFileId } from '../src/files-routes.js';
import { SmartInboxEngine, type IngestEmailInput } from '../src/smart-inbox.js';

interface Res {
  status: number;
  body: any;
  raw?: Buffer | string;
  headers: Record<string, string>;
}

type Routes = ReturnType<typeof createFilesRoutes>;

async function call(routes: Routes, ownerId: string, method: string, url: string): Promise<Res> {
  const parsed = new URL(url, 'http://localhost');
  let out: Res | null = null;
  const ctx: RouteContext = {
    method,
    pathname: parsed.pathname,
    query: parsed.searchParams,
    ownerId,
    req: {} as RouteContext['req'],
    res: {} as RouteContext['res'],
    readJson: async () => ({}),
    sendJson: (status, payload, headers) => {
      out = { status, body: payload, headers: headers ?? {} };
    },
    sendRaw: (status, raw, headers) => {
      out = { status, body: undefined, raw, headers };
    },
  };
  try {
    const handled = await routes.handle(ctx);
    if (!handled) return { status: -1, body: undefined, headers: {} };
  } catch (err) {
    if (err instanceof RouteError) return { status: err.status, body: { error: { code: err.code, message: err.message } }, headers: {} };
    throw err;
  }
  if (!out) throw new Error('no response written');
  return out;
}

const b64 = (s: string | Buffer): string => Buffer.from(s).toString('base64');
const PNG_BYTES = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(20, 3)]);

let seq = 0;
function ingest(inbox: SmartInboxEngine, over: Partial<IngestEmailInput>): void {
  seq++;
  inbox.ingestEmail({
    ownerId: 'u1',
    accountId: 'acc1',
    from: 'sender@partner.com',
    to: 'me@quantmail.in',
    subject: `Subject ${seq}`,
    body: 'Hello there, please see the attached files.',
    messageId: `<m${seq}@test>`,
    date: new Date(Date.UTC(2026, 10, seq, 12)).toISOString(),
    ...over,
  });
}

function setup(): { inbox: SmartInboxEngine; routes: Routes; loaded: string[] } {
  const inbox = new SmartInboxEngine();
  const loaded: string[] = [];
  ingest(inbox, {
    from: 'Alice Doe <alice@partner.com>',
    subject: 'Quarterly report',
    attachments: [
      { id: 'a-pdf', filename: 'report.pdf', contentType: 'application/pdf', contentBase64: b64('%PDF-1.4 fake') },
      { id: 'a-xls', filename: 'numbers.xlsx', contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', contentBase64: b64('xlsx-bytes!!') },
    ],
  });
  ingest(inbox, {
    from: 'bob@partner.com',
    subject: 'Team photo',
    attachments: [{ id: 'a-png', filename: 'photo.png', contentType: 'image/png', contentBase64: b64(PNG_BYTES) }],
  });
  ingest(inbox, {
    from: 'me@quantmail.in',
    to: 'carol@partner.com',
    folder: 'SENT',
    subject: 'Contract draft',
    attachments: [{ id: 'a-doc', filename: 'contract.docx', contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', contentBase64: b64('docx-bytes') }],
  });
  ingest(inbox, {
    from: 'dave@partner.com',
    subject: 'Metadata only',
    attachments: [{ id: 'a-meta', filename: 'archive.zip', contentType: 'application/zip', sizeBytes: 4096 }],
  });
  ingest(inbox, {
    from: 'eve@partner.com',
    folder: 'TRASH',
    subject: 'Trashed',
    attachments: [{ id: 'a-trash', filename: 'trashed.pdf', contentType: 'application/pdf', contentBase64: b64('%PDF trash') }],
  });
  ingest(inbox, {
    from: 'frank@partner.com',
    folder: 'SPAM',
    subject: 'Spammed',
    attachments: [{ id: 'a-spam', filename: 'spam.pdf', contentType: 'application/pdf', contentBase64: b64('%PDF spam') }],
  });
  ingest(inbox, { from: 'gina@partner.com', subject: 'No attachments' });
  ingest(inbox, {
    ownerId: 'u2',
    accountId: 'acc2',
    to: 'other@quantmail.in',
    from: 'zed@partner.com',
    subject: 'Other owner file',
    attachments: [{ id: 'a-other', filename: 'private.pdf', contentType: 'application/pdf', contentBase64: b64('%PDF other') }],
  });
  const routes = createFilesRoutes({ inbox, ensureOwnerLoaded: (o) => loaded.push(o) });
  return { inbox, routes, loaded };
}

const names = (res: Res): string[] => res.body.files.map((f: any) => f.filename);

describe('files routes', () => {
  it('ignores unrelated paths and calls ensureOwnerLoaded', async () => {
    const { routes, loaded } = setup();
    expect((await call(routes, 'u1', 'GET', '/v1/other')).status).toBe(-1);
    expect((await call(routes, 'u1', 'GET', '/v1/filesX')).status).toBe(-1);
    await call(routes, 'u1', 'GET', '/v1/files');
    expect(loaded).toContain('u1');
  });

  it('lists attachments across threads, excluding Trash/Spam and other owners', async () => {
    const { routes } = setup();
    const res = await call(routes, 'u1', 'GET', '/v1/files');
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(5);
    expect(names(res).sort()).toEqual(['archive.zip', 'contract.docx', 'numbers.xlsx', 'photo.png', 'report.pdf']);

    const pdf = res.body.files.find((f: any) => f.filename === 'report.pdf');
    expect(pdf).toMatchObject({
      contentType: 'application/pdf',
      kind: 'pdf',
      subject: 'Quarterly report',
      from: { name: 'Alice Doe', address: 'alice@partner.com' },
      direction: 'received',
      hasContent: true,
    });
    expect(pdf.sizeBytes).toBe('%PDF-1.4 fake'.length);
    expect(typeof pdf.threadId).toBe('string');
    expect(pdf.messageId).toMatch(/^msg_/);
    expect(pdf.id).toBe(encodeFileId(pdf.messageId, 'a-pdf'));
    expect(Buffer.from(pdf.id, 'base64url').toString('utf8')).toBe(`${pdf.messageId}\na-pdf`);
    expect(pdf).not.toHaveProperty('contentBase64');

    const sent = res.body.files.find((f: any) => f.filename === 'contract.docx');
    expect(sent.direction).toBe('sent');
    expect(sent.kind).toBe('document');
    const meta = res.body.files.find((f: any) => f.filename === 'archive.zip');
    expect(meta).toMatchObject({ kind: 'archive', hasContent: false, sizeBytes: 4096 });

    const other = await call(routes, 'u2', 'GET', '/v1/files');
    expect(names(other)).toEqual(['private.pdf']);
  });

  it('filters by kind, direction and q', async () => {
    const { routes } = setup();
    expect(names(await call(routes, 'u1', 'GET', '/v1/files?kind=image'))).toEqual(['photo.png']);
    expect(names(await call(routes, 'u1', 'GET', '/v1/files?kind=spreadsheet'))).toEqual(['numbers.xlsx']);
    expect(names(await call(routes, 'u1', 'GET', '/v1/files?kind=presentation'))).toEqual([]);
    expect(names(await call(routes, 'u1', 'GET', '/v1/files?direction=sent'))).toEqual(['contract.docx']);
    expect((await call(routes, 'u1', 'GET', '/v1/files?direction=received')).body.total).toBe(4);
    expect(names(await call(routes, 'u1', 'GET', '/v1/files?q=QUARTERLY')).sort()).toEqual(['numbers.xlsx', 'report.pdf']);
    expect(names(await call(routes, 'u1', 'GET', '/v1/files?q=bob@'))).toEqual(['photo.png']);
    expect(names(await call(routes, 'u1', 'GET', '/v1/files?q=alice%20doe')).sort()).toEqual(['numbers.xlsx', 'report.pdf']);
    expect(names(await call(routes, 'u1', 'GET', '/v1/files?q=REPORT.PDF'))).toEqual(['report.pdf']);
    expect(names(await call(routes, 'u1', 'GET', '/v1/files?kind=pdf&direction=received&q=report'))).toEqual(['report.pdf']);
  });

  it('sorts and paginates', async () => {
    const { routes } = setup();
    const byName = await call(routes, 'u1', 'GET', '/v1/files?sort=name&order=asc');
    expect(names(byName)).toEqual(['archive.zip', 'contract.docx', 'numbers.xlsx', 'photo.png', 'report.pdf']);
    const bySizeDesc = await call(routes, 'u1', 'GET', '/v1/files?sort=size');
    expect(bySizeDesc.body.files[0].filename).toBe('archive.zip');
    const dateDesc = names(await call(routes, 'u1', 'GET', '/v1/files?sort=date&order=desc'));
    const dateAsc = names(await call(routes, 'u1', 'GET', '/v1/files?sort=date&order=asc'));
    expect(dateAsc).toEqual([...dateDesc].reverse());
    // Default is date desc; the newest ingested file with content-less zip (day 4) comes first.
    expect(names(await call(routes, 'u1', 'GET', '/v1/files'))[0]).toBe('archive.zip');

    const p1 = await call(routes, 'u1', 'GET', '/v1/files?sort=name&order=asc&limit=2&offset=0');
    const p2 = await call(routes, 'u1', 'GET', '/v1/files?sort=name&order=asc&limit=2&offset=2');
    const p3 = await call(routes, 'u1', 'GET', '/v1/files?sort=name&order=asc&limit=2&offset=4');
    expect(p1.body.total).toBe(5);
    expect([...names(p1), ...names(p2), ...names(p3)]).toEqual(names(byName));
    expect((await call(routes, 'u1', 'GET', '/v1/files?offset=99')).body.files).toEqual([]);
  });

  it('rejects invalid query values', async () => {
    const { routes } = setup();
    for (const q of ['kind=video', 'direction=sideways', 'sort=color', 'order=up', 'limit=0', 'limit=abc', 'offset=-1']) {
      const res = await call(routes, 'u1', 'GET', `/v1/files?${q}`);
      expect(res.status, q).toBe(400);
      expect(res.body.error.code).toBe('INVALID_INPUT');
    }
    expect((await call(routes, 'u1', 'POST', '/v1/files')).status).toBe(405);
  });

  it('returns a single file and 404s unknown, malformed and cross-owner ids', async () => {
    const { routes } = setup();
    const list = await call(routes, 'u1', 'GET', '/v1/files');
    const f = list.body.files.find((x: any) => x.filename === 'photo.png');
    const one = await call(routes, 'u1', 'GET', `/v1/files/${f.id}`);
    expect(one.status).toBe(200);
    expect(one.body.file).toEqual(f);

    const otherList = await call(routes, 'u2', 'GET', '/v1/files');
    const otherId = otherList.body.files[0].id;
    expect((await call(routes, 'u1', 'GET', `/v1/files/${otherId}`)).status).toBe(404);
    expect((await call(routes, 'u1', 'GET', `/v1/files/${otherId}/content`)).status).toBe(404);
    expect((await call(routes, 'u2', 'GET', `/v1/files/${f.id}`)).status).toBe(404);
    expect((await call(routes, 'u2', 'GET', `/v1/files/${f.id}/content`)).body.error.code).toBe('FILE_NOT_FOUND');

    for (const bad of ['!!!', 'AAAA', encodeFileId('msg_nope', 'x'), encodeFileId(f.messageId, 'wrong-att')]) {
      const res = await call(routes, 'u1', 'GET', `/v1/files/${bad}`);
      expect(res.status, bad).toBe(404);
      expect(res.body.error.code).toBe('FILE_NOT_FOUND');
    }
    expect((await call(routes, 'u1', 'GET', `/v1/files/${f.id}/other`)).status).toBe(404);
  });

  it('does not expose files from Trash or Spam by id', async () => {
    const { routes, inbox } = setup();
    const trashed = inbox.listThreads('u1', { folder: 'TRASH' })[0]!;
    const msg = trashed.messages[0]!;
    const id = encodeFileId(msg.id, 'a-trash');
    expect((await call(routes, 'u1', 'GET', `/v1/files/${id}`)).status).toBe(404);
    expect((await call(routes, 'u1', 'GET', `/v1/files/${id}/content`)).status).toBe(404);
  });

  it('serves content inline for safe previewable types with hardened headers', async () => {
    const { routes } = setup();
    const list = await call(routes, 'u1', 'GET', '/v1/files');
    const png = list.body.files.find((x: any) => x.filename === 'photo.png');
    const res = await call(routes, 'u1', 'GET', `/v1/files/${png.id}/content`);
    expect(res.status).toBe(200);
    expect(Buffer.compare(res.raw as Buffer, PNG_BYTES)).toBe(0);
    expect(res.headers['Content-Type']).toBe('image/png');
    expect(res.headers['Content-Disposition']).toBe(`inline; filename="photo.png"; filename*=UTF-8''photo.png`);
    expect(res.headers['X-Content-Type-Options']).toBe('nosniff');
    expect(res.headers['Content-Security-Policy']).toBe("sandbox; default-src 'none'");
    expect(res.headers['Cache-Control']).toBe('private, no-store');

    const pdf = list.body.files.find((x: any) => x.filename === 'report.pdf');
    const pdfRes = await call(routes, 'u1', 'GET', `/v1/files/${pdf.id}/content`);
    expect(pdfRes.headers['Content-Type']).toBe('application/pdf');
    expect(pdfRes.headers['Content-Disposition']).toMatch(/^inline;/);
    expect((pdfRes.raw as Buffer).toString()).toBe('%PDF-1.4 fake');
  });

  it('forces attachment for download=1 and for non-previewable types', async () => {
    const { routes } = setup();
    const list = await call(routes, 'u1', 'GET', '/v1/files');
    const png = list.body.files.find((x: any) => x.filename === 'photo.png');
    const dl = await call(routes, 'u1', 'GET', `/v1/files/${png.id}/content?download=1`);
    expect(dl.headers['Content-Disposition']).toMatch(/^attachment;/);
    expect(dl.headers['Content-Type']).toBe('image/png');

    const xlsx = list.body.files.find((x: any) => x.filename === 'numbers.xlsx');
    const x = await call(routes, 'u1', 'GET', `/v1/files/${xlsx.id}/content`);
    expect(x.headers['Content-Disposition']).toMatch(/^attachment;/);
    expect(x.headers['Content-Type']).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  });

  it('serves unsafe declared types as octet-stream attachments and sanitizes filenames', async () => {
    const inbox = new SmartInboxEngine();
    ingest(inbox, {
      subject: 'Nasty files',
      attachments: [
        { id: 'h', filename: 'page.html', contentType: 'text/html', contentBase64: b64('<script>alert(1)</script>') },
        { id: 's', filename: 'pic.svg', contentType: 'image/svg+xml', contentBase64: b64('<svg onload=alert(1)/>') },
        { id: 'j', filename: 'x.js', contentType: 'application/javascript; charset=utf-8', contentBase64: b64('alert(1)') },
        { id: 'n', filename: 'résumé "final";\r\nX-Evil: 1/../ü.pdf', contentType: 'application/pdf', contentBase64: b64('%PDF') },
      ],
    });
    const routes = createFilesRoutes({ inbox });
    const list = await call(routes, 'u1', 'GET', '/v1/files?limit=10');
    const by = (n: string): any => list.body.files.find((f: any) => f.filename === n);
    for (const name of ['page.html', 'pic.svg', 'x.js']) {
      const r = await call(routes, 'u1', 'GET', `/v1/files/${by(name).id}/content`);
      expect(r.status).toBe(200);
      expect(r.headers['Content-Type'], name).toBe('application/octet-stream');
      expect(r.headers['Content-Disposition'], name).toMatch(/^attachment;/);
      expect(r.headers['X-Content-Type-Options']).toBe('nosniff');
    }
    expect(by('pic.svg').kind).toBe('image');

    const nasty = list.body.files.find((f: any) => f.filename.startsWith('résumé'));
    const r = await call(routes, 'u1', 'GET', `/v1/files/${nasty.id}/content`);
    const cd = r.headers['Content-Disposition']!;
    expect(cd).not.toMatch(/[\r\n]/);
    expect(cd).toContain("filename*=UTF-8''r%C3%A9sum%C3%A9");
    expect(cd).not.toContain('/../');
    const asciiPart = /filename="([^"]*)"/.exec(cd)![1]!;
    expect(asciiPart).toMatch(/^[\x20-\x7e]+$/);
    expect(asciiPart).not.toMatch(/[";\\/]/);
  });

  it('returns 404 CONTENT_UNAVAILABLE when no bytes are stored', async () => {
    const { routes } = setup();
    const list = await call(routes, 'u1', 'GET', '/v1/files');
    const meta = list.body.files.find((x: any) => x.filename === 'archive.zip');
    expect(meta.hasContent).toBe(false);
    const res = await call(routes, 'u1', 'GET', `/v1/files/${meta.id}/content`);
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('CONTENT_UNAVAILABLE');
    // Metadata is still available.
    expect((await call(routes, 'u1', 'GET', `/v1/files/${meta.id}`)).status).toBe(200);
  });

  it('lists a file once per message in multi-message threads', async () => {
    const inbox = new SmartInboxEngine();
    ingest(inbox, {
      subject: 'Design review',
      messageId: '<root@t>',
      attachments: [{ id: 'v1', filename: 'design-v1.png', contentType: 'image/png', contentBase64: b64(PNG_BYTES) }],
    });
    ingest(inbox, {
      from: 'me@quantmail.in',
      to: 'sender@partner.com',
      folder: 'SENT',
      subject: 'Re: Design review',
      inReplyTo: '<root@t>',
      references: ['<root@t>'],
      attachments: [{ id: 'v2', filename: 'design-v2.png', contentType: 'image/png', contentBase64: b64(PNG_BYTES) }],
    });
    const routes = createFilesRoutes({ inbox });
    const res = await call(routes, 'u1', 'GET', '/v1/files?sort=name&order=asc');
    expect(names(res)).toEqual(['design-v1.png', 'design-v2.png']);
    expect(res.body.files[0].threadId).toBe(res.body.files[1].threadId);
    expect(res.body.files.map((f: any) => f.direction)).toEqual(['received', 'sent']);
  });
});
