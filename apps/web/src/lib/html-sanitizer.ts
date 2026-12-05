/**
 * Dependency-free mail HTML sanitizer. Kept separate from smart-inbox so the
 * mobile and web clients can bundle it without pulling in Node-only modules.
 *
 * apps/web/src/lib/html-sanitizer.ts is a copy of this file (the web app cannot
 * import from the package root). Keep both in sync.
 *
 * Design: a single-pass, linear tokenizer that re-serializes everything it keeps.
 * Only allowlisted elements and attributes are emitted, attribute values are
 * entity-decoded, checked, and re-escaped once, and anything the tokenizer cannot
 * parse (unterminated tags, quotes, comments, raw-text elements) is dropped.
 * Text between tags is passed through and never contains `<`.
 */

export interface SanitizeMailHtmlOptions {
  /** Replace remote `<img src>` and CSS `url(http...)` with a blocked marker */
  blockRemoteImages?: boolean;
}

export interface SanitizeMailHtmlResult {
  safeHtml: string;
  blockedTrackersCount: number;
}

const BLOCKED_SRC_ATTR = 'data-quant-blocked-src';

const ALLOWED_ELEMENTS = new Set([
  'a', 'abbr', 'acronym', 'address', 'area', 'article', 'aside', 'b', 'bdi', 'bdo', 'big',
  'blockquote', 'body', 'br', 'caption', 'center', 'cite', 'code', 'col', 'colgroup', 'dd',
  'del', 'details', 'dfn', 'div', 'dl', 'dt', 'em', 'fieldset', 'figcaption', 'figure', 'font',
  'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'head', 'header', 'hr', 'html', 'i', 'img',
  'ins', 'kbd', 'label', 'legend', 'li', 'main', 'map', 'mark', 'nav', 'ol', 'p', 'pre', 'q',
  'rp', 'rt', 'ruby', 's', 'samp', 'section', 'small', 'span', 'strike', 'strong', 'sub',
  'summary', 'sup', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'time', 'tr', 'tt', 'u',
  'ul', 'var', 'wbr',
]);
const VOID_ELEMENTS = new Set(['area', 'br', 'col', 'hr', 'img', 'wbr']);
/** Elements whose whole content is dropped, up to the matching end tag. */
const DROP_WITH_CONTENT = new Set([
  'script', 'template', 'textarea', 'title', 'xmp', 'noembed', 'noframes', 'noscript', 'iframe',
  'plaintext',
]);
const SAFE_ATTRIBUTES = new Set([
  'abbr', 'align', 'alt', 'axis', 'bgcolor', 'border', 'cellpadding', 'cellspacing', 'char',
  'charoff', 'class', 'clear', 'color', 'cols', 'colspan', 'compact', 'coords', 'datetime', 'dir',
  'face', 'headers', 'height', 'hreflang', 'hspace', 'id', 'label', 'lang', 'name', 'noshade',
  'nowrap', 'open', 'reversed', 'role', 'rows', 'rowspan', 'rules', 'scope', 'shape', 'size',
  'span', 'start', 'summary', 'title', 'translate', 'type', 'valign', 'value', 'vspace', 'width',
]);
const BACKGROUND_ELEMENTS = new Set(['table', 'td', 'th', 'body']);
const DATA_IMAGE_RE = /^data:image\/(?:png|jpe?g|gif|webp|bmp)[;,]/i;
const SCHEME_RE = /^([a-zA-Z][a-zA-Z0-9+.-]*):/;
const EXTRA_ATTR_NAME_RE = /^(?:aria|data)-[a-z0-9_.-]+$/;
const DANGEROUS_CSS_RE = /expression\s*\(|behavior\s*:|-moz-binding|javascript:|vbscript:/i;

const NAMED_ENTITIES = new Map<string, string>([
  ['amp', '&'], ['AMP', '&'], ['lt', '<'], ['LT', '<'], ['gt', '>'], ['GT', '>'],
  ['quot', '"'], ['QUOT', '"'], ['apos', "'"], ['nbsp', '\u00a0'], ['Tab', '\t'],
  ['NewLine', '\n'], ['colon', ':'], ['semi', ';'], ['comma', ','], ['period', '.'],
  ['sol', '/'], ['bsol', '\\'], ['lpar', '('], ['rpar', ')'], ['lsqb', '['], ['rsqb', ']'],
  ['lbrack', '['], ['rbrack', ']'], ['lcub', '{'], ['rcub', '}'], ['lbrace', '{'],
  ['rbrace', '}'], ['excl', '!'], ['quest', '?'], ['num', '#'], ['dollar', '$'],
  ['percnt', '%'], ['plus', '+'], ['equals', '='], ['commat', '@'], ['lowbar', '_'],
  ['grave', '`'], ['Hat', '^'], ['verbar', '|'], ['vert', '|'], ['VerticalLine', '|'],
  ['ast', '*'], ['midast', '*'], ['hyphen', '\u2010'], ['dash', '\u2010'], ['copy', '\u00a9'],
  ['COPY', '\u00a9'], ['reg', '\u00ae'], ['REG', '\u00ae'], ['trade', '\u2122'],
  ['hellip', '\u2026'], ['mdash', '\u2014'], ['ndash', '\u2013'], ['lsquo', '\u2018'],
  ['rsquo', '\u2019'], ['ldquo', '\u201c'], ['rdquo', '\u201d'], ['sbquo', '\u201a'],
  ['bdquo', '\u201e'], ['bull', '\u2022'], ['middot', '\u00b7'], ['laquo', '\u00ab'],
  ['raquo', '\u00bb'], ['euro', '\u20ac'], ['pound', '\u00a3'], ['yen', '\u00a5'],
  ['cent', '\u00a2'], ['sect', '\u00a7'], ['para', '\u00b6'], ['deg', '\u00b0'],
  ['times', '\u00d7'], ['divide', '\u00f7'], ['shy', '\u00ad'], ['zwnj', '\u200c'],
  ['zwj', '\u200d'], ['ensp', '\u2002'], ['emsp', '\u2003'], ['thinsp', '\u2009'],
  ['iexcl', '\u00a1'], ['iquest', '\u00bf'],
]);
/** Entities browsers also decode without a trailing semicolon. */
const LEGACY_ENTITIES = new Set(['amp', 'AMP', 'lt', 'LT', 'gt', 'GT', 'quot', 'QUOT', 'nbsp', 'copy', 'COPY', 'reg', 'REG']);

interface SanitizeContext {
  blockRemoteImages: boolean;
  blockedTrackersCount: number;
}

function asciiLower(value: string): string {
  return value.replace(/[A-Z]+/g, (run) => run.toLowerCase());
}

function isHtmlSpace(code: number): boolean {
  return code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0c || code === 0x0d;
}

function isAsciiAlpha(code: number): boolean {
  return (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a);
}

function isAsciiDigit(code: number): boolean {
  return code >= 0x30 && code <= 0x39;
}

function isHexDigit(code: number): boolean {
  return isAsciiDigit(code) || (code >= 0x41 && code <= 0x46) || (code >= 0x61 && code <= 0x66);
}

function codePointToString(codePoint: number): string {
  if (!Number.isFinite(codePoint) || codePoint === 0 || codePoint > 0x10ffff) return '\ufffd';
  if (codePoint >= 0xd800 && codePoint <= 0xdfff) return '\ufffd';
  return String.fromCodePoint(codePoint);
}

function escapeHtmlAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** Decodes character references in an attribute value the way an HTML parser does. */
function decodeEntities(value: string): string {
  let out = '';
  let index = 0;
  while (index < value.length) {
    const amp = value.indexOf('&', index);
    if (amp < 0) {
      out += value.slice(index);
      break;
    }
    out += value.slice(index, amp);
    index = amp + 1;
    if (value.charCodeAt(index) === 0x23 /* # */) {
      let cursor = index + 1;
      const hex = value[cursor] === 'x' || value[cursor] === 'X';
      if (hex) cursor += 1;
      const digitsStart = cursor;
      while (cursor < value.length && (hex ? isHexDigit : isAsciiDigit)(value.charCodeAt(cursor))) cursor += 1;
      if (cursor === digitsStart) {
        out += '&';
        continue;
      }
      const digits = value.slice(digitsStart, cursor).replace(/^0+/, '');
      const codePoint = digits.length > 8 ? Number.POSITIVE_INFINITY : Number.parseInt(digits || '0', hex ? 16 : 10);
      if (value[cursor] === ';') cursor += 1;
      out += codePointToString(codePoint);
      index = cursor;
      continue;
    }
    let cursor = index;
    while (cursor < value.length && cursor - index < 32) {
      const code = value.charCodeAt(cursor);
      if (!isAsciiAlpha(code) && !isAsciiDigit(code)) break;
      cursor += 1;
    }
    const word = value.slice(index, cursor);
    const decoded = NAMED_ENTITIES.get(word);
    if (decoded !== undefined && value[cursor] === ';') {
      out += decoded;
      index = cursor + 1;
      continue;
    }
    if (decoded !== undefined && LEGACY_ENTITIES.has(word) && value[cursor] !== '=') {
      out += decoded;
      index = cursor;
      continue;
    }
    out += '&';
  }
  return out.replace(/\u0000/g, '\ufffd');
}

/** Mirrors the URL parser: trim C0 controls and spaces, drop tab/newline, backslash is a slash. */
function normalizeUrl(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && value.charCodeAt(start) <= 0x20) start += 1;
  while (end > start && value.charCodeAt(end - 1) <= 0x20) end -= 1;
  return value.slice(start, end).replace(/[\t\n\r]/g, '').replace(/\\/g, '/');
}

/**
 * Returns the URL to emit, or null to drop it. Links allow http(s), mailto, and
 * `#fragment`; images allow http(s), cid, and raster `data:image/*`.
 */
function safeUrl(raw: string, kind: 'link' | 'image'): string | null {
  const url = normalizeUrl(raw);
  if (!url) return null;
  const match = SCHEME_RE.exec(url);
  if (match) {
    const scheme = asciiLower(match[1] ?? '');
    if (scheme === 'http' || scheme === 'https') return url;
    if (kind === 'link') return scheme === 'mailto' ? url : null;
    if (scheme === 'cid') return url;
    if (scheme === 'data') return DATA_IMAGE_RE.test(url) ? url : null;
    return null;
  }
  if (url.startsWith('//')) return `https:${url}`;
  if (kind === 'link' && url.startsWith('#')) return url;
  return null;
}

function isRemoteUrl(url: string): boolean {
  return /^https?:/i.test(url);
}

function escapeCssString(value: string): string {
  return value.replace(/["\\<\n\r\f]/g, (ch) => `\\${ch.charCodeAt(0).toString(16)} `);
}

/**
 * Decodes CSS escapes so detection sees what the browser sees. Characters that came
 * from an escape and would change tokenization (quotes, backslash, newline) are
 * re-escaped, and every `<` is escaped so a `<style>` body can never close early.
 */
function decodeCssEscapes(css: string): string {
  let out = '';
  for (let index = 0; index < css.length; index += 1) {
    const ch = css[index] as string;
    if (ch === '<') {
      out += '\\3c ';
      continue;
    }
    if (ch === '\u0000') {
      out += '\ufffd';
      continue;
    }
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    let cursor = index + 1;
    while (cursor < css.length && cursor - index <= 6 && isHexDigit(css.charCodeAt(cursor))) cursor += 1;
    let decoded: string;
    if (cursor > index + 1) {
      decoded = codePointToString(Number.parseInt(css.slice(index + 1, cursor), 16));
      if (css[cursor] === '\r' && css[cursor + 1] === '\n') cursor += 2;
      else if (cursor < css.length && isHtmlSpace(css.charCodeAt(cursor))) cursor += 1;
      index = cursor - 1;
    } else {
      if (cursor >= css.length) break;
      const next = css[cursor] as string;
      index = cursor;
      if (next === '\n' || next === '\r' || next === '\f') continue;
      decoded = next;
    }
    out += /["'\\<\n\r\f]/.test(decoded) ? `\\${decoded.charCodeAt(0).toString(16)} ` : decoded;
  }
  return out;
}

function stripCssComments(css: string): string {
  let out = '';
  let index = 0;
  while (index < css.length) {
    const start = css.indexOf('/*', index);
    if (start < 0) {
      out += css.slice(index);
      break;
    }
    // Joined without a space so `exp/**/ression(` is still seen as `expression(`.
    out += css.slice(index, start);
    const end = css.indexOf('*/', start + 2);
    if (end < 0) break;
    index = end + 2;
  }
  return out;
}

/**
 * Neutralizes script-capable and fetch-capable CSS. `onRemoteBlocked` fires for each
 * remote `url()` replaced because remote images are blocked.
 */
function sanitizeCss(rawCss: string, ctx: SanitizeContext, onRemoteBlocked: () => void): string {
  let css = decodeCssEscapes(stripCssComments(rawCss));
  // Script-capable CSS fails closed: drop the whole style attribute or stylesheet.
  if (DANGEROUS_CSS_RE.test(css)) return '';
  css = css
    .replace(/position\s*:\s*(?:fixed|sticky)/gi, 'position:static')
    .replace(/@import/gi, '@x-import')
    // Functions that accept a bare string URL and would fetch it outside url().
    .replace(/(image-set|cross-fade|image|element|paint)\s*\(/gi, 'x-$1(');

  const lower = asciiLower(css);
  let out = '';
  let index = 0;
  while (index < css.length) {
    const start = lower.indexOf('url(', index);
    if (start < 0) {
      out += css.slice(index);
      break;
    }
    out += css.slice(index, start);
    let cursor = start + 4;
    while (cursor < css.length && isHtmlSpace(css.charCodeAt(cursor))) cursor += 1;
    const quote = css[cursor];
    let inner: string;
    let close: number;
    if (quote === '"' || quote === "'") {
      // Escaped quotes were re-escaped by decodeCssEscapes, so the next raw quote ends the string.
      const endQuote = css.indexOf(quote, cursor + 1);
      if (endQuote < 0) break;
      inner = css.slice(cursor + 1, endQuote);
      close = endQuote + 1;
      while (close < css.length && isHtmlSpace(css.charCodeAt(close))) close += 1;
      if (css[close] !== ')') break;
    } else {
      close = css.indexOf(')', cursor);
      if (close < 0) break;
      inner = css.slice(cursor, close).trim();
      if (/["'(\\\s]/.test(inner)) inner = '';
    }
    const url = inner ? safeUrl(inner, 'image') : null;
    if (!url) {
      out += 'none';
    } else if (ctx.blockRemoteImages && isRemoteUrl(url)) {
      // `none`, not a marker URL: any relative url() would resolve against the
      // parent (API) origin and trigger a same-origin fetch.
      onRemoteBlocked();
      out += 'none';
    } else {
      out += `url("${escapeCssString(url)}")`;
    }
    index = close + 1;
  }
  return out;
}

function isTrackingPixel(attrs: Map<string, string | null>): boolean {
  const dimension = (name: string): number | null => {
    const raw = (attrs.get(name) ?? '').trim().toLowerCase().replace(/px$/, '');
    if (!/^\d+$/.test(raw)) return null;
    return Number.parseInt(raw, 10);
  };
  const width = dimension('width');
  const height = dimension('height');
  if ((width !== null && width <= 1) || (height !== null && height <= 1)) return true;
  const style = asciiLower(decodeCssEscapes(stripCssComments(attrs.get('style') ?? '')));
  return (
    /(?:width|height)\s*:\s*(?:0|1)(?:px)?\b/.test(style) ||
    /display\s*:\s*none\b/.test(style) ||
    /visibility\s*:\s*hidden\b/.test(style)
  );
}

function renderStartTag(
  tagName: string,
  rawAttrs: Array<[string, string | null]>,
  ctx: SanitizeContext,
): string {
  const attrs = new Map<string, string | null>();
  for (const [name, value] of rawAttrs) attrs.set(name, value === null ? null : decodeEntities(value));

  let counted = false;
  const countBlocked = (): void => {
    if (!counted) {
      counted = true;
      ctx.blockedTrackersCount += 1;
    }
  };
  const trackerPixel = tagName === 'img' && isTrackingPixel(attrs);
  const parts: string[] = [];
  let blockedSrc: string | undefined;

  for (const [name, value] of attrs) {
    if (name.startsWith('on') || name.startsWith('data-quant-') || name === 'target' || name === 'rel') continue;
    if (name === 'href') {
      if ((tagName !== 'a' && tagName !== 'area') || value === null) continue;
      const url = safeUrl(value, 'link');
      if (url) parts.push(`href="${escapeHtmlAttribute(url)}"`);
      continue;
    }
    if (name === 'src') {
      if (tagName !== 'img' || value === null) continue;
      const url = safeUrl(value, 'image');
      if (!url) continue;
      if (trackerPixel || (ctx.blockRemoteImages && isRemoteUrl(url))) {
        blockedSrc = url;
        countBlocked();
        continue;
      }
      parts.push(`src="${escapeHtmlAttribute(url)}"`);
      continue;
    }
    if (name === 'background') {
      if (!BACKGROUND_ELEMENTS.has(tagName) || value === null) continue;
      const url = safeUrl(value, 'image');
      if (!url) continue;
      if (ctx.blockRemoteImages && isRemoteUrl(url)) {
        countBlocked();
        continue;
      }
      parts.push(`background="${escapeHtmlAttribute(url)}"`);
      continue;
    }
    if (name === 'style') {
      if (value === null) continue;
      const css = sanitizeCss(value, ctx, countBlocked).trim();
      if (css) parts.push(`style="${escapeHtmlAttribute(css)}"`);
      continue;
    }
    // `name`/`id` on <img> clobber document properties the parent frame reads.
    if (name === 'name' && tagName !== 'a' && tagName !== 'map') continue;
    if (name === 'id' && tagName === 'img') continue;
    if (!SAFE_ATTRIBUTES.has(name) && !EXTRA_ATTR_NAME_RE.test(name)) continue;
    parts.push(value === null ? name : `${name}="${escapeHtmlAttribute(value)}"`);
  }

  if (trackerPixel) countBlocked();
  if (blockedSrc !== undefined) parts.push(`${BLOCKED_SRC_ATTR}="${escapeHtmlAttribute(blockedSrc)}"`);
  if (tagName === 'a' || tagName === 'area') parts.push('target="_blank"', 'rel="noopener noreferrer"');

  const rendered = parts.length > 0 ? ` ${parts.join(' ')}` : '';
  return `<${tagName}${rendered}${VOID_ELEMENTS.has(tagName) ? ' /' : ''}>`;
}

/** Finds `</name` (ASCII case-insensitive, followed by space, `/`, `>` or EOF). */
function findEndTag(html: string, from: number, tagName: string): { start: number; end: number } | null {
  let cursor = from;
  while (cursor < html.length) {
    const start = html.indexOf('</', cursor);
    if (start < 0) return null;
    const nameEnd = start + 2 + tagName.length;
    const after = html.charCodeAt(nameEnd);
    if (
      asciiLower(html.slice(start + 2, nameEnd)) === tagName &&
      (nameEnd >= html.length || isHtmlSpace(after) || after === 0x2f || after === 0x3e)
    ) {
      const close = html.indexOf('>', nameEnd);
      return { start, end: close < 0 ? html.length : close + 1 };
    }
    cursor = start + 2;
  }
  return null;
}

/** Index after the `>` that ends a tag, honoring quotes; -1 if the tag never ends. */
function skipTag(html: string, from: number): number {
  let cursor = from;
  while (cursor < html.length) {
    const ch = html[cursor];
    if (ch === '>') return cursor + 1;
    if (ch === '"' || ch === "'") {
      const close = html.indexOf(ch, cursor + 1);
      if (close < 0) return -1;
      cursor = close + 1;
      continue;
    }
    cursor += 1;
  }
  return -1;
}

/**
 * Sanitizes untrusted mail HTML for safe rendering:
 * - Keeps only allowlisted elements and attributes; drops `<script>`, `<iframe>`,
 *   `<object>`, `<embed>`, `<form>` controls, `<base>`, `<meta>`, `<link>`, SVG and MathML
 * - Drops every `on*` handler; links allow http(s), mailto and `#fragment` only,
 *   images allow http(s), cid and raster `data:image/*`
 * - Neutralizes CSS `expression()`, `behavior`, `-moz-binding`, `@import` and unsafe `url()`
 * - Blocks 1x1 tracking pixels unconditionally and, optionally, all remote images
 */
export function sanitizeMailHtml(
  rawHtml: string,
  options: SanitizeMailHtmlOptions = {},
): SanitizeMailHtmlResult {
  if (typeof rawHtml !== 'string' || rawHtml.trim() === '') {
    return { safeHtml: '', blockedTrackersCount: 0 };
  }

  const ctx: SanitizeContext = {
    blockRemoteImages: options.blockRemoteImages ?? false,
    blockedTrackersCount: 0,
  };
  const html = rawHtml;
  const length = html.length;
  const out: string[] = [];
  let index = 0;

  while (index < length) {
    const lt = html.indexOf('<', index);
    if (lt < 0) {
      out.push(html.slice(index));
      break;
    }
    if (lt > index) out.push(html.slice(index, lt));
    index = lt;
    const next = html.charCodeAt(index + 1);

    if (html.startsWith('<!--', index)) {
      const end = html.indexOf('-->', index + 2);
      index = end < 0 ? length : end + 3;
      continue;
    }
    if (next === 0x21 /* ! */ || next === 0x3f /* ? */) {
      const end = html.indexOf('>', index + 2);
      index = end < 0 ? length : end + 1;
      continue;
    }
    if (next === 0x2f /* / */) {
      const nameStart = index + 2;
      if (!isAsciiAlpha(html.charCodeAt(nameStart))) {
        const end = html.indexOf('>', nameStart);
        index = end < 0 ? length : end + 1;
        continue;
      }
      let nameEnd = nameStart;
      while (nameEnd < length) {
        const code = html.charCodeAt(nameEnd);
        if (isHtmlSpace(code) || code === 0x2f || code === 0x3e) break;
        nameEnd += 1;
      }
      const end = skipTag(html, nameEnd);
      if (end < 0) break;
      const tagName = asciiLower(html.slice(nameStart, nameEnd));
      if (ALLOWED_ELEMENTS.has(tagName) && !VOID_ELEMENTS.has(tagName)) {
        out.push(`</${tagName}>`);
      }
      index = end;
      continue;
    }
    if (!isAsciiAlpha(next)) {
      out.push('&lt;');
      index += 1;
      continue;
    }

    // Start tag.
    let cursor = index + 1;
    while (cursor < length) {
      const code = html.charCodeAt(cursor);
      if (isHtmlSpace(code) || code === 0x2f || code === 0x3e) break;
      cursor += 1;
    }
    const tagName = asciiLower(html.slice(index + 1, cursor));
    const attrs: Array<[string, string | null]> = [];
    const seen = new Set<string>();
    let closed = false;
    while (cursor < length) {
      const code = html.charCodeAt(cursor);
      if (code === 0x3e) {
        closed = true;
        cursor += 1;
        break;
      }
      if (isHtmlSpace(code) || code === 0x2f) {
        cursor += 1;
        continue;
      }
      let nameEnd = cursor + 1;
      while (nameEnd < length) {
        const c = html.charCodeAt(nameEnd);
        if (isHtmlSpace(c) || c === 0x2f || c === 0x3e || c === 0x3d) break;
        nameEnd += 1;
      }
      const attrName = asciiLower(html.slice(cursor, nameEnd));
      cursor = nameEnd;
      while (cursor < length && isHtmlSpace(html.charCodeAt(cursor))) cursor += 1;
      let value: string | null = null;
      if (html[cursor] === '=') {
        cursor += 1;
        while (cursor < length && isHtmlSpace(html.charCodeAt(cursor))) cursor += 1;
        const quote = html[cursor];
        if (quote === '"' || quote === "'") {
          const close = html.indexOf(quote, cursor + 1);
          if (close < 0) {
            cursor = length;
            break;
          }
          value = html.slice(cursor + 1, close);
          cursor = close + 1;
        } else {
          const valueStart = cursor;
          while (cursor < length) {
            const c = html.charCodeAt(cursor);
            if (isHtmlSpace(c) || c === 0x3e) break;
            cursor += 1;
          }
          value = html.slice(valueStart, cursor);
        }
      }
      if (!seen.has(attrName)) {
        seen.add(attrName);
        attrs.push([attrName, value]);
      }
    }
    // An unterminated tag swallows the rest of the document, as in a browser.
    if (!closed) break;
    index = cursor;

    if (tagName === 'plaintext') break;
    if (DROP_WITH_CONTENT.has(tagName)) {
      const endTag = findEndTag(html, index, tagName);
      index = endTag ? endTag.end : length;
      continue;
    }
    if (tagName === 'style') {
      const endTag = findEndTag(html, index, tagName);
      const css = html.slice(index, endTag ? endTag.start : length);
      index = endTag ? endTag.end : length;
      const safeCss = sanitizeCss(css, ctx, () => {
        ctx.blockedTrackersCount += 1;
      });
      if (safeCss.trim()) out.push(`<style>${safeCss}</style>`);
      continue;
    }
    if (ALLOWED_ELEMENTS.has(tagName)) out.push(renderStartTag(tagName, attrs, ctx));
    // Any other element (svg, math, form, object, meta, base, link, ...) is dropped;
    // its children are still parsed and sanitized.
  }

  return { safeHtml: out.join(''), blockedTrackersCount: ctx.blockedTrackersCount };
}
