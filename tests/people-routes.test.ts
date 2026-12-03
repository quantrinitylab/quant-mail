import { describe, expect, it } from 'vitest';
import { RouteError, type RouteContext } from '../src/route-context.js';
import { createPeopleRoutes, type PeopleRoutes, type PeopleRoutesOptions } from '../src/people-routes.js';

interface Res {
  status: number;
  body: any;
  raw?: Buffer | string;
  headers: Record<string, string>;
}

async function call(
  routes: PeopleRoutes,
  ownerId: string,
  method: string,
  url: string,
  body?: Record<string, unknown>,
): Promise<Res> {
  const parsed = new URL(url, 'http://localhost');
  let out: Res | null = null;
  const ctx: RouteContext = {
    method,
    pathname: parsed.pathname,
    query: parsed.searchParams,
    ownerId,
    req: {} as RouteContext['req'],
    res: {} as RouteContext['res'],
    readJson: async () => body ?? {},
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

const make = (extra: Partial<PeopleRoutesOptions> = {}): PeopleRoutes =>
  createPeopleRoutes({ dbPath: ':memory:', ...extra });

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)]);
const pngUrl = `data:image/png;base64,${PNG.toString('base64')}`;

describe('people routes', () => {
  it('ignores unrelated paths', async () => {
    const r = make();
    expect((await call(r, 'u1', 'GET', '/v1/other')).status).toBe(-1);
    expect((await call(r, 'u1', 'GET', '/v1/peopleX')).status).toBe(-1);
    r.close();
  });

  it('creates, reads, updates and deletes a contact', async () => {
    const r = make();
    const created = await call(r, 'u1', 'POST', '/v1/people', {
      givenName: 'Ada',
      surname: 'Lovelace',
      company: 'Analytical Engines',
      emails: [{ type: 'work', address: 'Ada@Example.com' }],
      phones: [{ type: 'mobile', number: '+1 555 0100' }],
      birthday: '1815-12-10',
      categories: ['VIP'],
    });
    expect(created.status).toBe(201);
    const c = created.body.contact;
    expect(c.displayName).toBe('Ada Lovelace');
    expect(c.initials).toBe('AL');
    expect(c.emails[0].address).toBe('ada@example.com');
    expect(c.favorite).toBe(false);
    expect(c.hasPhoto).toBe(false);
    expect(c.ownerId).toBe('u1');

    const got = await call(r, 'u1', 'GET', `/v1/people/${c.id}`);
    expect(got.body.contact.company).toBe('Analytical Engines');

    const patched = await call(r, 'u1', 'PATCH', `/v1/people/${c.id}`, { favorite: true, company: null, nickname: 'Countess' });
    expect(patched.status).toBe(200);
    expect(patched.body.contact.favorite).toBe(true);
    expect(patched.body.contact.company).toBeUndefined();
    expect(patched.body.contact.nickname).toBe('Countess');
    expect(patched.body.contact.displayName).toBe('Ada Lovelace');

    const renamed = await call(r, 'u1', 'PATCH', `/v1/people/${c.id}`, { givenName: 'Augusta' });
    expect(renamed.body.contact.displayName).toBe('Augusta Lovelace');

    expect((await call(r, 'u1', 'DELETE', `/v1/people/${c.id}`)).status).toBe(204);
    expect((await call(r, 'u1', 'GET', `/v1/people/${c.id}`)).status).toBe(404);
    r.close();
  });

  it('derives displayName from email or phone and requires one identifying field', async () => {
    const r = make();
    const byEmail = await call(r, 'u1', 'POST', '/v1/people', { emails: [{ type: 'home', address: 'jo@x.org' }] });
    expect(byEmail.body.contact.displayName).toBe('jo@x.org');
    expect(byEmail.body.contact.initials).toBe('J');
    const byPhone = await call(r, 'u1', 'POST', '/v1/people', { phones: [{ type: 'work', number: '555-1234' }] });
    expect(byPhone.body.contact.displayName).toBe('555-1234');
    const empty = await call(r, 'u1', 'POST', '/v1/people', { company: 'Nobody Inc' });
    expect(empty.status).toBe(400);
    expect(empty.body.error.code).toBe('INVALID_INPUT');
    r.close();
  });

  it('validates input', async () => {
    const r = make();
    const bad: Array<Record<string, unknown>> = [
      { displayName: 'x'.repeat(201) },
      { displayName: 'A', emails: [{ type: 'work', address: 'not-an-email' }] },
      { displayName: 'A', emails: [{ type: 'bogus', address: 'a@b.co' }] },
      { displayName: 'A', phones: [{ type: 'mobile', number: 'abc' }] },
      { displayName: 'A', phones: [{ type: 'fax', number: '123' }] },
      { displayName: 'A', birthday: '1990-02-30' },
      { displayName: 'A', birthday: '10/12/1990' },
      { displayName: 'A', website: 'javascript:alert(1)' },
      { displayName: 'A', favorite: 'yes' },
      { displayName: 'A', categories: 'VIP' },
      { displayName: 'A', addresses: [{ type: 'castle' }] },
      { displayName: 'A', notes: 'n'.repeat(10_001) },
      { displayName: 42 },
    ];
    for (const body of bad) {
      const res = await call(r, 'u1', 'POST', '/v1/people', body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(res.body.error.code).toBe('INVALID_INPUT');
    }
    const tooMany = await call(r, 'u1', 'POST', '/v1/people', {
      displayName: 'A',
      emails: Array.from({ length: 21 }, (_, i) => ({ type: 'work', address: `a${i}@x.com` })),
    });
    expect(tooMany.status).toBe(400);
    r.close();
  });

  it('isolates owners (404, never 403)', async () => {
    const r = make();
    const a = await call(r, 'u1', 'POST', '/v1/people', { displayName: 'Secret Person', emails: [{ type: 'work', address: 'secret@x.com' }] });
    const id = a.body.contact.id;
    expect((await call(r, 'u2', 'GET', `/v1/people/${id}`)).status).toBe(404);
    expect((await call(r, 'u2', 'PATCH', `/v1/people/${id}`, { favorite: true })).status).toBe(404);
    expect((await call(r, 'u2', 'DELETE', `/v1/people/${id}`)).status).toBe(404);
    expect((await call(r, 'u2', 'PUT', `/v1/people/${id}/photo`, { dataUrl: pngUrl })).status).toBe(404);
    expect((await call(r, 'u2', 'GET', `/v1/people/${id}/photo`)).status).toBe(404);
    expect((await call(r, 'u2', 'GET', '/v1/people')).body.total).toBe(0);
    expect(r.searchSaved('u2', 'secret', 10)).toEqual([]);
    expect(r.searchSaved('u1', 'secret', 10)).toHaveLength(1);
    expect((await call(r, 'u2', 'GET', '/v1/people/export.vcf')).raw).toBe('');
    // Still intact for the owner.
    expect((await call(r, 'u1', 'GET', `/v1/people/${id}`)).status).toBe(200);
    r.close();
  });

  it('searches case-insensitively across name, company, email and phone', async () => {
    const r = make();
    await call(r, 'u1', 'POST', '/v1/people', { givenName: 'Grace', surname: 'Hopper', company: 'Navy', emails: [{ type: 'work', address: 'grace@navy.mil' }], phones: [{ type: 'work', number: '(555) 010-2000' }] });
    await call(r, 'u1', 'POST', '/v1/people', { givenName: 'Alan', surname: 'Turing', company: 'Bletchley', emails: [{ type: 'home', address: 'alan@bletchley.uk' }] });
    const find = async (q: string): Promise<string[]> =>
      (await call(r, 'u1', 'GET', `/v1/people?q=${encodeURIComponent(q)}`)).body.contacts.map((c: any) => c.displayName);
    expect(await find('GRACE')).toEqual(['Grace Hopper']);
    expect(await find('hopper')).toEqual(['Grace Hopper']);
    expect(await find('bletchley')).toEqual(['Alan Turing']);
    expect(await find('navy.mil')).toEqual(['Grace Hopper']);
    expect(await find('5550102000')).toEqual(['Grace Hopper']);
    expect(await find('grace hopper')).toEqual(['Grace Hopper']);
    expect(await find('nobody')).toEqual([]);
    r.close();
  });

  it('sorts by first, last and company, and paginates with cursors', async () => {
    const r = make();
    const people = [
      ['Bob', 'Zed', 'Acme'],
      ['alice', 'Young', 'Zeta'],
      ['Carl', 'Xu', ''],
      ['Dana', 'Allen', 'Beta'],
    ];
    for (const [g, s, c] of people) {
      await call(r, 'u1', 'POST', '/v1/people', { givenName: g, surname: s, ...(c ? { company: c } : {}) });
    }
    const names = async (sort: string): Promise<string[]> =>
      (await call(r, 'u1', 'GET', `/v1/people?sort=${sort}`)).body.contacts.map((c: any) => c.givenName);
    expect(await names('first')).toEqual(['alice', 'Bob', 'Carl', 'Dana']);
    expect(await names('last')).toEqual(['Dana', 'Carl', 'alice', 'Bob']);
    expect(await names('company')).toEqual(['Bob', 'Dana', 'alice', 'Carl']);

    const p1 = await call(r, 'u1', 'GET', '/v1/people?limit=3');
    expect(p1.body.contacts).toHaveLength(3);
    expect(p1.body.total).toBe(4);
    expect(typeof p1.body.nextCursor).toBe('string');
    const p2 = await call(r, 'u1', 'GET', `/v1/people?limit=3&cursor=${encodeURIComponent(p1.body.nextCursor)}`);
    expect(p2.body.contacts).toHaveLength(1);
    expect(p2.body.nextCursor).toBeUndefined();
    expect((await call(r, 'u1', 'GET', '/v1/people?sort=bogus')).status).toBe(400);
    expect((await call(r, 'u1', 'GET', '/v1/people?cursor=!!!')).status).toBe(400);
    expect((await call(r, 'u1', 'GET', '/v1/people?limit=0')).status).toBe(400);
    r.close();
  });

  it('filters favorites and categories', async () => {
    const r = make();
    const a = await call(r, 'u1', 'POST', '/v1/people', { displayName: 'Fav One', favorite: true, categories: ['Work'] });
    await call(r, 'u1', 'POST', '/v1/people', { displayName: 'Plain Two', categories: ['Family'] });
    const favs = await call(r, 'u1', 'GET', '/v1/people?favorite=true');
    expect(favs.body.contacts.map((c: any) => c.id)).toEqual([a.body.contact.id]);
    const nonFavs = await call(r, 'u1', 'GET', '/v1/people?favorite=false');
    expect(nonFavs.body.contacts).toHaveLength(1);
    const fam = await call(r, 'u1', 'GET', '/v1/people?category=family');
    expect(fam.body.contacts.map((c: any) => c.displayName)).toEqual(['Plain Two']);
    expect((await call(r, 'u1', 'GET', '/v1/people?favorite=maybe')).status).toBe(400);
    r.close();
  });

  it('manages categories with counts and cascades deletes into contacts', async () => {
    const r = make();
    const made = await call(r, 'u1', 'POST', '/v1/people/categories', { name: 'Clients', color: 'green' });
    expect(made.status).toBe(201);
    expect(made.body.category).toMatchObject({ name: 'Clients', color: 'green', count: 0 });
    expect((await call(r, 'u1', 'POST', '/v1/people/categories', { name: 'clients', color: 'red' })).status).toBe(409);
    expect((await call(r, 'u1', 'POST', '/v1/people/categories', { name: 'X', color: 'chartreuse' })).status).toBe(400);
    expect((await call(r, 'u1', 'POST', '/v1/people/categories', { name: '' })).status).toBe(400);

    await call(r, 'u1', 'POST', '/v1/people', { displayName: 'A', categories: ['Clients', 'Adhoc'] });
    await call(r, 'u1', 'POST', '/v1/people', { displayName: 'B', categories: ['clients'] });
    const list = await call(r, 'u1', 'GET', '/v1/people/categories');
    expect(list.body.categories).toEqual([
      { name: 'Adhoc', color: 'gray', count: 1 },
      { name: 'Clients', color: 'green', count: 2 },
    ]);
    expect((await call(r, 'u2', 'GET', '/v1/people/categories')).body.categories).toEqual([]);

    expect((await call(r, 'u1', 'DELETE', '/v1/people/categories/Clients')).status).toBe(204);
    const after = await call(r, 'u1', 'GET', '/v1/people/categories');
    expect(after.body.categories).toEqual([{ name: 'Adhoc', color: 'gray', count: 1 }]);
    expect((await call(r, 'u1', 'DELETE', '/v1/people/categories/Missing')).status).toBe(404);
    r.close();
  });

  it('stores, serves and deletes photos with validation', async () => {
    const r = make();
    const c = (await call(r, 'u1', 'POST', '/v1/people', { displayName: 'Photo Person' })).body.contact;
    expect((await call(r, 'u1', 'GET', `/v1/people/${c.id}/photo`)).status).toBe(404);

    const put = await call(r, 'u1', 'PUT', `/v1/people/${c.id}/photo`, { dataUrl: pngUrl });
    expect(put.status).toBe(200);
    expect(put.body.contact.hasPhoto).toBe(true);

    const got = await call(r, 'u1', 'GET', `/v1/people/${c.id}/photo`);
    expect(got.status).toBe(200);
    expect(got.headers['Content-Type']).toBe('image/png');
    expect(got.headers['X-Content-Type-Options']).toBe('nosniff');
    expect(Buffer.compare(got.raw as Buffer, PNG)).toBe(0);

    expect((await call(r, 'u1', 'PUT', `/v1/people/${c.id}/photo`, { dataUrl: 'data:image/gif;base64,R0lGODlh' })).status).toBe(400);
    expect((await call(r, 'u1', 'PUT', `/v1/people/${c.id}/photo`, { dataUrl: 'data:image/svg+xml;base64,PHN2Zz4=' })).status).toBe(400);
    expect((await call(r, 'u1', 'PUT', `/v1/people/${c.id}/photo`, { dataUrl: 'not a url' })).status).toBe(400);
    expect((await call(r, 'u1', 'PUT', `/v1/people/${c.id}/photo`, {})).status).toBe(400);
    // Declared png but bytes are not.
    const fake = `data:image/png;base64,${Buffer.from('hello world, definitely not png').toString('base64')}`;
    expect((await call(r, 'u1', 'PUT', `/v1/people/${c.id}/photo`, { dataUrl: fake })).status).toBe(400);
    const big = Buffer.concat([PNG, Buffer.alloc(512 * 1024, 7)]);
    const tooBig = await call(r, 'u1', 'PUT', `/v1/people/${c.id}/photo`, { dataUrl: `data:image/png;base64,${big.toString('base64')}` });
    expect(tooBig.status).toBe(413);
    expect(tooBig.body.error.code).toBe('PHOTO_TOO_LARGE');
    // Failed uploads leave the previous photo intact.
    expect((await call(r, 'u1', 'GET', `/v1/people/${c.id}/photo`)).status).toBe(200);

    expect((await call(r, 'u1', 'DELETE', `/v1/people/${c.id}/photo`)).status).toBe(204);
    expect((await call(r, 'u1', 'GET', `/v1/people/${c.id}/photo`)).status).toBe(404);
    expect((await call(r, 'u1', 'GET', `/v1/people/${c.id}`)).body.contact.hasPhoto).toBe(false);
    r.close();
  });

  it('searchSaved returns one entry per saved address', async () => {
    const r = make();
    await call(r, 'u1', 'POST', '/v1/people', {
      displayName: 'Multi Mail',
      emails: [{ type: 'work', address: 'multi@work.com' }, { type: 'home', address: 'multi@home.com' }],
    });
    await call(r, 'u1', 'POST', '/v1/people', { displayName: 'No Email', phones: [{ type: 'mobile', number: '555-0000' }] });
    expect(r.searchSaved('u1', 'multi', 10)).toEqual([
      { name: 'Multi Mail', email: 'multi@work.com' },
      { name: 'Multi Mail', email: 'multi@home.com' },
    ]);
    expect(r.searchSaved('u1', undefined, 10)).toHaveLength(2);
    expect(r.searchSaved('u1', 'multi', 1)).toHaveLength(1);
    expect(r.searchSaved('u1', 'home.com', 10)).toEqual([{ name: 'Multi Mail', email: 'multi@home.com' }]);
    expect(r.searchSaved('u1', 'no email', 10)).toEqual([]);
    r.close();
  });

  it('suggestions exclude already-saved addresses', async () => {
    const seen: Array<string | undefined> = [];
    const r = make({
      frequentContacts: (_owner, q) => {
        seen.push(q);
        return [
          { name: 'Saved Sam', email: 'sam@x.com', count: 9 },
          { name: 'New Nina', email: 'Nina@x.com', count: 5, lastContactedAt: '2026-01-01T00:00:00Z' },
          { name: 'Dup Nina', email: 'nina@x.com', count: 1 },
          { name: 'Other Omar', email: 'omar@x.com', count: 2 },
        ];
      },
    });
    await call(r, 'u1', 'POST', '/v1/people', { displayName: 'Sam', emails: [{ type: 'work', address: 'SAM@x.com' }] });
    const res = await call(r, 'u1', 'GET', '/v1/people/suggestions?q=n&limit=10');
    expect(res.status).toBe(200);
    expect(res.body.suggestions.map((s: any) => s.email)).toEqual(['nina@x.com', 'omar@x.com']);
    expect(seen).toEqual(['n']);
    const limited = await call(r, 'u1', 'GET', '/v1/people/suggestions?limit=1');
    expect(limited.body.suggestions).toHaveLength(1);
    // Another owner has not saved sam.
    const other = await call(r, 'u2', 'GET', '/v1/people/suggestions');
    expect(other.body.suggestions.map((s: any) => s.email)).toContain('sam@x.com');
    r.close();
    const bare = make();
    expect((await call(bare, 'u1', 'GET', '/v1/people/suggestions')).body.suggestions).toEqual([]);
    bare.close();
  });

  it('exports vCard 3.0 and round-trips through import', async () => {
    const src = make();
    await call(src, 'u1', 'POST', '/v1/people', {
      givenName: 'Zoë',
      surname: 'O\'Brien; Jr, III',
      nickname: 'Z',
      company: 'Acme, Inc.',
      department: 'R&D; Labs',
      jobTitle: 'Chief of Everything',
      emails: [{ type: 'work', address: 'zoe@acme.com' }, { type: 'home', address: 'zoe@home.org' }],
      phones: [{ type: 'mobile', number: '+1 (555) 123-4567' }, { type: 'work', number: '555-9999' }],
      addresses: [{ type: 'work', street: '1 Main St\nSuite 2', city: 'Springfield', region: 'IL', postalCode: '62701', country: 'USA' }],
      birthday: '1990-05-17',
      website: 'https://zoe.example.com/me',
      notes: 'Line one\nLine two, with comma; semicolon and \\ backslash. ' + 'long '.repeat(40),
      categories: ['VIP', 'Friends, Close'],
      favorite: true,
    });
    await call(src, 'u1', 'POST', '/v1/people', { displayName: 'Phone Only', phones: [{ type: 'other', number: '555-0001' }] });

    const exp = await call(src, 'u1', 'GET', '/v1/people/export.vcf');
    expect(exp.status).toBe(200);
    expect(exp.headers['Content-Type']).toContain('text/vcard');
    expect(exp.headers['Content-Disposition']).toContain('attachment');
    const text = exp.raw as string;
    expect(text).toContain('BEGIN:VCARD\r\nVERSION:3.0');
    expect(text).toContain('EMAIL;TYPE=INTERNET,WORK:zoe@acme.com');
    expect(text).toContain('TEL;TYPE=CELL:');
    expect(text).toContain('BDAY:1990-05-17');
    expect(text.match(/END:VCARD/g)).toHaveLength(2);
    // Folding: no physical line over 75 octets; continuation lines start with a space.
    for (const line of text.split('\r\n')) expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);
    expect(text).toMatch(/\r\n [^\r\n]/);

    const dst = make();
    const imp = await call(dst, 'u2', 'POST', '/v1/people/import', { vcf: text });
    expect(imp.body).toEqual({ imported: 2, skipped: 0 });

    const a = (await call(src, 'u1', 'GET', '/v1/people?q=zo')).body.contacts[0];
    const b = (await call(dst, 'u2', 'GET', '/v1/people?q=zo')).body.contacts[0];
    for (const key of ['displayName', 'givenName', 'surname', 'nickname', 'company', 'department', 'jobTitle', 'emails', 'phones', 'addresses', 'birthday', 'website', 'notes', 'categories', 'favorite']) {
      expect(b[key], key).toEqual(a[key]);
    }

    // Re-import is idempotent: duplicates are skipped.
    const again = await call(dst, 'u2', 'POST', '/v1/people/import', { vcf: text });
    expect(again.body).toEqual({ imported: 0, skipped: 2 });
    src.close();
    dst.close();
  });

  it('imports foreign vCards (LF endings, folding, groups, bad cards)', async () => {
    const r = make();
    const vcf = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Folded Fiona',
      'N:Fiona;Folded;;;',
      'item1.EMAIL;type=INTERNET;type=pref:fiona@example.com',
      'TEL;TYPE=CELL,VOICE:+44 20 7946 0000',
      'NOTE:first part',
      ' continued',
      'ORG:Initech',
      'BDAY:19800102',
      'END:VCARD',
      'BEGIN:VCARD',
      'VERSION:3.0',
      'NOTE:no identity at all',
      'END:VCARD',
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Bad Email Bob',
      'EMAIL:nope',
      'END:VCARD',
    ].join('\n');
    const res = await call(r, 'u1', 'POST', '/v1/people/import', { vcf });
    expect(res.body).toEqual({ imported: 2, skipped: 1 });
    const fiona = (await call(r, 'u1', 'GET', '/v1/people?q=fiona')).body.contacts[0];
    expect(fiona.emails).toEqual([{ type: 'other', address: 'fiona@example.com' }]);
    expect(fiona.phones[0].type).toBe('mobile');
    expect(fiona.notes).toBe('first partcontinued');
    expect(fiona.birthday).toBe('1980-01-02');
    expect(fiona.company).toBe('Initech');
    expect((await call(r, 'u1', 'POST', '/v1/people/import', { vcf: '' })).status).toBe(400);
    expect((await call(r, 'u1', 'POST', '/v1/people/import', {})).status).toBe(400);
    r.close();
  });

  it('rejects unsupported methods and unknown subroutes', async () => {
    const r = make();
    const c = (await call(r, 'u1', 'POST', '/v1/people', { displayName: 'X' })).body.contact;
    expect((await call(r, 'u1', 'PUT', '/v1/people')).status).toBe(405);
    expect((await call(r, 'u1', 'POST', `/v1/people/${c.id}`)).status).toBe(405);
    expect((await call(r, 'u1', 'GET', `/v1/people/${c.id}/nope`)).status).toBe(404);
    expect((await call(r, 'u1', 'GET', '/v1/people/%E0%A4%A')).status).toBe(400);
    r.close();
  });

  it('persists to a file database across instances', async () => {
    const { mkdtempSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const dir = mkdtempSync(join(tmpdir(), 'qm-people-'));
    try {
      const dbPath = join(dir, 'people.sqlite');
      const r1 = make({ dbPath });
      const id = (await call(r1, 'u1', 'POST', '/v1/people', { displayName: 'Durable' })).body.contact.id;
      r1.close();
      const r2 = make({ dbPath });
      expect((await call(r2, 'u1', 'GET', `/v1/people/${id}`)).body.contact.displayName).toBe('Durable');
      r2.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('uses the injected clock for timestamps', async () => {
    const r = make({ now: () => new Date('2026-03-04T05:06:07.000Z') });
    const c = (await call(r, 'u1', 'POST', '/v1/people', { displayName: 'Clocked' })).body.contact;
    expect(c.createdAt).toBe('2026-03-04T05:06:07.000Z');
    expect(c.updatedAt).toBe('2026-03-04T05:06:07.000Z');
    r.close();
  });
});
