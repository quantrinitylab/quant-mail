import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { sanitizeMailHtml } from '../src/html-sanitizer.js';
import { stripHeaderControls } from '../src/mail-rules.js';
import { EmailTemplateEngine, stripSubjectControls } from '../src/email-templates.js';
import { parseIcs, rawValue } from '../src/ics.js';

const clean = (html: string, blockRemoteImages = false): string =>
  sanitizeMailHtml(html, { blockRemoteImages }).safeHtml;

describe('sanitizeMailHtml: script execution', () => {
  it.each([
    '<a href="javascript:alert(1)">x</a>',
    '<a href="JaVaScRiPt:alert(1)">x</a>',
    '<a href="java&#115;cript:alert(1)">x</a>',
    '<a href="&#x6A;avascript:alert(1)">x</a>',
    '<a href="&#0000106avascript:alert(1)">x</a>',
    '<a href="jav&Tab;ascript:alert(1)">x</a>',
    '<a href="jav&#x09;ascript:alert(1)">x</a>',
    '<a href="javascript&colon;alert(1)">x</a>',
    '<a href=" \u0001javascript:alert(1)">x</a>',
    '<a href="vbscript:msgbox(1)">x</a>',
    '<a href="data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==">x</a>',
  ])('drops a script URL: %s', (input) => {
    const out = clean(input);
    expect(out).not.toMatch(/href=/i);
    expect(out).not.toMatch(/script|data:/i);
    expect(out).toContain('>x</a>');
  });

  it('drops event handlers, including slash-separated attributes', () => {
    for (const input of [
      '<img src="cid:a" onerror="alert(1)">',
      '<img/src=x/onerror=alert(1)>',
      '<div onmouseover=alert(1)>hi</div>',
      '<body onload="alert(1)">hi</body>',
    ]) {
      expect(clean(input)).not.toMatch(/\son\w+=/i);
    }
  });

  it('drops script, iframe, svg, math, object, form and base vectors', () => {
    const out = clean(
      '<script>alert(1)</script><iframe src="https://x.example"></iframe>' +
        '<svg onload=alert(1)><circle/></svg><math><mi xlink:href="javascript:alert(1)">m</mi></math>' +
        '<object data="x.swf"></object><embed src="x.swf"><form action="https://x.example"><input name=a></form>' +
        '<base href="https://evil.example/"><meta http-equiv="refresh" content="0;url=https://evil.example">' +
        '<link rel="stylesheet" href="https://evil.example/x.css">',
    );
    expect(out).not.toMatch(/<(script|iframe|svg|math|object|embed|form|input|base|meta|link)\b/i);
    expect(out).not.toMatch(/alert|evil\.example|javascript/i);
  });

  it('does not reassemble nested or split tags', () => {
    for (const input of [
      '<scr<script>x</script>ipt>alert(1)</script>',
      '<<script>script>alert(1)<</script>/script>',
      '<!--><script>alert(1)</script>-->',
      '<svg><style><img src=x onerror=alert(1)></style></svg>',
      '<noscript><p title="</noscript><img src=x onerror=alert(1)>"></noscript>',
      '<textarea><img src=x onerror=alert(1)></textarea>',
    ]) {
      const out = clean(input);
      expect(out).not.toMatch(/<script/i);
      expect(out).not.toMatch(/<img[^>]*onerror/i);
    }
  });

  it('only emits `<` as the start of an allowlisted tag', () => {
    const out = clean('a < b <3 <x-foo>c</x-foo> <p>d</p> <img src="cid:a"> 1<2');
    for (const match of out.matchAll(/<\/?([a-z0-9-]*)/g)) {
      expect(['p', 'img']).toContain(match[1]);
    }
    expect(out).toContain('a &lt; b &lt;3');
  });

  it('drops an unterminated tag or quote instead of guessing', () => {
    expect(clean('ok<img src="cid:a" onerror="alert(1)')).toBe('ok');
    expect(clean('ok<a href="https://x.example>more')).toBe('ok');
    expect(clean('ok<script>alert(1)')).toBe('ok');
  });
});

describe('sanitizeMailHtml: CSS', () => {
  it.each([
    '<div style="width:expression(alert(1))">x</div>',
    '<div style="width:exp/**/ression(alert(1))">x</div>',
    '<div style="width:\\65xpression(alert(1))">x</div>',
    '<div style="behavior:url(x.htc)">x</div>',
    '<div style="-moz-binding:url(https://x.example/x.xml#x)">x</div>',
    '<div style="background:url(&quot;javascript:alert(1)&quot;)">x</div>',
  ])('drops script-capable CSS: %s', (input) => {
    const out = clean(input);
    expect(out).not.toMatch(/expression|behavior|binding|javascript/i);
    expect(out).toContain('>x</div>');
  });

  it('neutralizes @import, fixed overlays and unsafe url() targets', () => {
    const out = clean(
      '<style>@import url(https://evil.example/x.css); .a{position:fixed;background:url(/api/me)}</style>' +
        '<div style="background:url(\'data:image/svg+xml,<svg onload=alert(1)>\')">x</div>',
    );
    expect(out).not.toMatch(/@import|position:\s*fixed|\/api\/me|svg/i);
    expect(out).toContain('position:static');
  });

  it('keeps a safe remote url() as a quoted CSS string', () => {
    expect(clean('<td style="background:url(https://cdn.example/a.png)">x</td>')).toContain(
      'url(&quot;https://cdn.example/a.png&quot;)',
    );
  });

  it('cannot close a <style> element from inside the stylesheet', () => {
    const out = clean('<style>a{content:"\\3c/style><script>alert(1)</script>"}</style>');
    expect(out).not.toMatch(/<script/i);
    expect(out.match(/<\/style>/g)?.length ?? 0).toBeLessThanOrEqual(1);
  });
});

describe('sanitizeMailHtml: URLs and attributes', () => {
  it('escapes & exactly once in attribute values', () => {
    const out = clean('<a href="https://a.example/?a=1&amp;b=2&c=3">x</a>');
    expect(out).toContain('href="https://a.example/?a=1&amp;b=2&amp;c=3"');
    expect(out).not.toContain('&amp;amp;');
  });

  it('drops relative URLs, which would resolve against the app origin', () => {
    const out = clean('<a href="/api/logout">a</a><img src="api/me.png"><a href="../x">b</a><img src="?q=1">');
    expect(out).not.toMatch(/\shref=|\ssrc=/);
  });

  it('makes protocol-relative and backslash hosts explicit external https links', () => {
    expect(clean('<a href="//x.example/p">a</a>')).toContain('href="https://x.example/p"');
    expect(clean('<a href="\\\\x.example/p">a</a>')).toContain('href="https://x.example/p"');
  });

  it('keeps http(s), mailto and fragment links, and forces a safe target', () => {
    const out = clean(
      '<a href="https://x.example" target="_self" rel="opener">a</a><a href="mailto:a@x.example">b</a><a href="#top">c</a>',
    );
    expect(out).toContain('href="https://x.example"');
    expect(out).toContain('href="mailto:a@x.example"');
    expect(out).toContain('href="#top"');
    expect(out).not.toMatch(/_self|"opener"/);
    expect(out.match(/target="_blank" rel="noopener noreferrer"/g)).toHaveLength(3);
  });

  it('allows only raster data:image and cid on images', () => {
    expect(clean('<img src="data:image/png;base64,iVBORw0KGgo=">')).toContain('src="data:image/png;base64,');
    expect(clean('<img src="cid:logo@x">')).toContain('src="cid:logo@x"');
    expect(clean('<img src="data:image/svg+xml;base64,PHN2Zz4=">')).not.toMatch(/\ssrc=/);
    expect(clean('<img src="data:text/html,<script>alert(1)</script>">')).not.toMatch(/\ssrc=|script/i);
  });

  it('strips DOM-clobbering names and spoofed internal markers', () => {
    const out = clean('<img name="body" id="defaultView" src="cid:a" data-quant-blocked-src="https://x.example">');
    expect(out).not.toMatch(/name=|id=|data-quant-/);
  });
});

describe('sanitizeMailHtml: remote images and trackers', () => {
  it('moves remote image sources into the blocked marker and counts them', () => {
    const result = sanitizeMailHtml(
      '<img src="https://img.example/a.png"><div style="background:url(https://img.example/b.png)">x</div>' +
        '<table background="https://img.example/c.png"><tr><td>y</td></tr></table>',
      { blockRemoteImages: true },
    );
    expect(result.safeHtml).toContain('data-quant-blocked-src="https://img.example/a.png"');
    expect(result.safeHtml).not.toMatch(/\ssrc=|\sbackground=|url\(/);
    expect(result.blockedTrackersCount).toBe(3);
  });

  it('always blocks tracking pixels, even with remote images allowed', () => {
    const result = sanitizeMailHtml(
      '<img src="https://t.example/o.gif" width="1" height="1"><img src="https://t.example/p.gif" style="display:none">' +
        '<img src="https://img.example/real.png" width="600">',
    );
    expect(result.blockedTrackersCount).toBe(2);
    expect(result.safeHtml).toContain('src="https://img.example/real.png"');
    expect(result.safeHtml).not.toMatch(/\ssrc="https:\/\/t\.example/);
  });

  it('keeps the existing API shape', () => {
    expect(sanitizeMailHtml('')).toEqual({ safeHtml: '', blockedTrackersCount: 0 });
    expect(sanitizeMailHtml('   ')).toEqual({ safeHtml: '', blockedTrackersCount: 0 });
    expect(sanitizeMailHtml('<p>Hello</p>')).toEqual({ safeHtml: '<p>Hello</p>', blockedTrackersCount: 0 });
  });
});

describe('sanitizeMailHtml: performance', () => {
  it.each([
    ['unterminated attributes', `<a${' x'.repeat(100_000)}`],
    ['unterminated script', `<script>${'a'.repeat(300_000)}`],
    ['many open comments', '<!--'.repeat(50_000)],
    ['many lone brackets', '<'.repeat(200_000)],
    ['many end tags', '</a'.repeat(100_000)],
    ['many entities', `<a href="${'&#'.repeat(100_000)}">x</a>`],
    ['many css urls', `<div style="${'url('.repeat(50_000)}">x</div>`],
    ['many css comments', `<div style="${'/*'.repeat(50_000)}">x</div>`],
  ])('finishes quickly on %s', (_label, input) => {
    const started = performance.now();
    sanitizeMailHtml(input, { blockRemoteImages: true });
    expect(performance.now() - started).toBeLessThan(1500);
  });
});

describe('web sanitizer copy', () => {
  it('is identical to the package sanitizer', () => {
    const read = (path: string): string =>
      readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    expect(read('../apps/web/src/lib/html-sanitizer.ts')).toBe(read('../src/html-sanitizer.ts'));
  });
});

describe('CR/LF injection', () => {
  it('folds control characters out of forwarded header values', () => {
    expect(stripHeaderControls('Invoice\r\nBcc: victim@example.com')).toBe('Invoice Bcc: victim@example.com');
    expect(stripHeaderControls('a\u0000b\u2028c')).toBe('a b c');
    expect(stripHeaderControls(undefined)).toBe('');
  });

  it('keeps a rendered template subject on one line', () => {
    const engine = new EmailTemplateEngine();
    const rendered = engine.render('welcome', { brandName: 'QuantMail\r\nBcc: victim@example.com' });
    expect(rendered.subject).toBeDefined();
    expect(rendered.subject).not.toMatch(/[\r\n]/);
    expect(stripSubjectControls('a\nb')).toBe('a b');
  });

  it('strips control characters from raw ICS property values', () => {
    expect(rawValue('uid@x\r\nATTENDEE:mailto:evil@example.com')).toBe('uid@xATTENDEE:mailto:evil@example.com');
    expect(rawValue(undefined)).toBe('');
  });

  it('does not keep escaped newlines in imported UID and URL values', () => {
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:abc\\nATTENDEE:mailto:evil@example.com',
      'DTSTART:20270101T100000Z',
      'DTEND:20270101T110000Z',
      'SUMMARY:Hello',
      'URL:https://meet.example/x\\nORGANIZER:mailto:evil@example.com',
      'END:VEVENT',
      'END:VCALENDAR',
      '',
    ].join('\r\n');
    const [event] = parseIcs(ics);
    expect(event).toBeDefined();
    expect(event?.uid).not.toMatch(/[\r\n]/);
    expect(event?.onlineMeetingUrl ?? '').not.toMatch(/[\r\n]/);
  });
});
