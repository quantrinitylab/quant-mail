/**
 * Compose body format: a small markdown-like source string.
 *   **bold**  *italic*  ++underline++  [label](https://url)
 *   "- item" bullet lines, "1. item" numbered lines, "> quote" lines.
 * The source is converted to `htmlBody` and `body` (plain text) at save/send time,
 * which are the two fields POST /v1/mail/send and /v1/mail/drafts accept.
 */

export type InlineKind = 'bold' | 'italic' | 'underline';
export type ListKind = 'bullet' | 'numbered';

export interface TextSelection {
  start: number;
  end: number;
}

export interface EditResult {
  text: string;
  selection: TextSelection;
}

const MARKERS: Record<InlineKind, string> = {
  bold: '**',
  italic: '*',
  underline: '++',
};

function runBefore(text: string, char: string): number {
  let count = 0;
  for (let index = text.length - 1; index >= 0 && text[index] === char; index -= 1) count += 1;
  return count;
}

function runAfter(text: string, char: string): number {
  let count = 0;
  for (let index = 0; index < text.length && text[index] === char; index += 1) count += 1;
  return count;
}

function surrounded(before: string, after: string, kind: InlineKind): boolean {
  const marker = MARKERS[kind];
  if (kind === 'underline') return before.endsWith(marker) && after.startsWith(marker);
  const left = runBefore(before, '*');
  const right = runAfter(after, '*');
  if (kind === 'bold') return left >= 2 && right >= 2;
  return left % 2 === 1 && right % 2 === 1;
}

export interface ActiveFormats {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  bullet: boolean;
  numbered: boolean;
}

export function activeFormats(text: string, selection: TextSelection): ActiveFormats {
  const start = Math.max(0, Math.min(selection.start, text.length));
  const end = Math.max(start, Math.min(selection.end, text.length));
  const before = text.slice(0, start);
  const middle = text.slice(start, end);
  const after = text.slice(end);
  const check = (kind: InlineKind): boolean => {
    const marker = MARKERS[kind];
    if (surrounded(before, after, kind)) return true;
    return (
      middle.length >= marker.length * 2 &&
      middle.startsWith(marker) &&
      middle.endsWith(marker) &&
      !(kind === 'italic' && middle.startsWith('**'))
    );
  };
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  const lineBreak = text.indexOf('\n', start);
  const line = text.slice(lineStart, lineBreak === -1 ? text.length : lineBreak);
  return {
    bold: check('bold'),
    italic: check('italic'),
    underline: check('underline'),
    bullet: BULLET_PREFIX.test(line),
    numbered: NUMBER_PREFIX.test(line),
  };
}

export function toggleInline(text: string, selection: TextSelection, kind: InlineKind): EditResult {
  const marker = MARKERS[kind];
  const start = Math.max(0, Math.min(selection.start, text.length));
  const end = Math.max(start, Math.min(selection.end, text.length));
  const before = text.slice(0, start);
  const middle = text.slice(start, end);
  const after = text.slice(end);

  if (surrounded(before, after, kind)) {
    return {
      text: before.slice(0, before.length - marker.length) + middle + after.slice(marker.length),
      selection: { start: start - marker.length, end: end - marker.length },
    };
  }

  if (
    middle.length >= marker.length * 2 &&
    middle.startsWith(marker) &&
    middle.endsWith(marker) &&
    !(kind === 'italic' && middle.startsWith('**'))
  ) {
    const inner = middle.slice(marker.length, middle.length - marker.length);
    return { text: before + inner + after, selection: { start, end: start + inner.length } };
  }

  if (start === end) {
    return {
      text: `${before}${marker}${marker}${after}`,
      selection: { start: start + marker.length, end: start + marker.length },
    };
  }

  return {
    text: `${before}${marker}${middle}${marker}${after}`,
    selection: { start: start + marker.length, end: end + marker.length },
  };
}

const BULLET_PREFIX = /^- /;
const NUMBER_PREFIX = /^\d+\.\s/;

export function toggleList(text: string, selection: TextSelection, kind: ListKind): EditResult {
  const start = Math.max(0, Math.min(selection.start, text.length));
  const end = Math.max(start, Math.min(selection.end, text.length));
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  const searchFrom = end > start && text[end - 1] === '\n' ? end - 1 : end;
  const nextBreak = text.indexOf('\n', searchFrom);
  const lineEnd = nextBreak === -1 ? text.length : nextBreak;
  const lines = text.slice(lineStart, lineEnd).split('\n');
  const own = kind === 'bullet' ? BULLET_PREFIX : NUMBER_PREFIX;
  const filled = lines.filter((line) => line.trim().length > 0);
  const allOwn = filled.length > 0 && filled.every((line) => own.test(line));

  let counter = 0;
  const rewritten = lines.map((line) => {
    if (line.trim().length === 0) return line;
    const stripped = line.replace(BULLET_PREFIX, '').replace(NUMBER_PREFIX, '');
    if (allOwn) return stripped;
    counter += 1;
    return kind === 'bullet' ? `- ${stripped}` : `${counter}. ${stripped}`;
  });

  const block = rewritten.join('\n');
  const nextText = text.slice(0, lineStart) + block + text.slice(lineEnd);
  const blockEnd = lineStart + block.length;
  return {
    text: nextText,
    selection: start === end ? { start: blockEnd, end: blockEnd } : { start: lineStart, end: blockEnd },
  };
}

export function normalizeUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^mailto:/i.test(trimmed)) return trimmed;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  return /^https?:\/\/[^\s]+\.[^\s]+/i.test(withScheme) ? withScheme : null;
}

export function insertLink(text: string, selection: TextSelection, rawUrl: string): EditResult | null {
  const url = normalizeUrl(rawUrl);
  if (!url) return null;
  const start = Math.max(0, Math.min(selection.start, text.length));
  const end = Math.max(start, Math.min(selection.end, text.length));
  const label = text.slice(start, end) || url.replace(/^https?:\/\//i, '');
  const link = `[${label}](${url})`;
  const nextText = text.slice(0, start) + link + text.slice(end);
  const cursor = start + link.length;
  return { text: nextText, selection: { start: cursor, end: cursor } };
}

/**
 * Continues (or ends) a list when the user presses return on a list line.
 * Returns null when the change is not a single newline insertion on a list line.
 */
export function continueList(previous: string, next: string): EditResult | null {
  if (next.length !== previous.length + 1) return null;
  let index = 0;
  while (index < previous.length && previous[index] === next[index]) index += 1;
  if (next[index] !== '\n' || next.slice(index + 1) !== previous.slice(index)) return null;

  const lineStart = next.lastIndexOf('\n', index - 1) + 1;
  const line = next.slice(lineStart, index);
  const bullet = /^- (.*)$/.exec(line);
  const numbered = /^(\d+)\.\s(.*)$/.exec(line);
  if (!bullet && !numbered) return null;

  const content = bullet ? bullet[1] : numbered ? numbered[2] : '';
  if (!content || content.trim().length === 0) {
    return {
      text: next.slice(0, lineStart) + next.slice(index + 1),
      selection: { start: lineStart, end: lineStart },
    };
  }
  const prefix = bullet ? '- ' : `${Number(numbered ? numbered[1] : '0') + 1}. `;
  const cursor = index + 1 + prefix.length;
  return {
    text: next.slice(0, index + 1) + prefix + next.slice(index + 1),
    selection: { start: cursor, end: cursor },
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const LINK_PATTERN = /\[([^\]\n]+)\]\(((?:https?:\/\/|mailto:)[^)\s]+)\)/gi;

function formatInlineHtml(raw: string): string {
  const links: Array<{ label: string; url: string }> = [];
  const tokenized = raw.replace(LINK_PATTERN, (_match: string, label: string, url: string) => {
    links.push({ label, url });
    return `\u0000${links.length - 1}\u0000`;
  });
  let html = escapeHtml(tokenized)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\+\+(.+?)\+\+/g, '<u>$1</u>')
    .replace(/\*([^*\s](?:[^*]*[^*\s])?)\*/g, '<em>$1</em>');
  html = html.replace(/\u0000(\d+)\u0000/g, (_match: string, id: string) => {
    const link = links[Number(id)];
    if (!link) return '';
    return `<a href="${escapeHtml(link.url)}">${formatInlineHtml(link.label)}</a>`;
  });
  return html;
}

export function markdownToHtml(source: string): string {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let paragraph: string[] = [];
  let quote: string[] = [];
  let list: { tag: 'ul' | 'ol'; items: string[] } | null = null;

  const flushParagraph = (): void => {
    if (paragraph.length > 0) out.push(`<p style="margin:0 0 12px 0">${paragraph.join('<br>')}</p>`);
    paragraph = [];
  };
  const flushQuote = (): void => {
    if (quote.length > 0) {
      out.push(
        `<blockquote style="margin:0 0 12px 0;padding-left:12px;border-left:3px solid #cfd9de;color:#536471">${quote.join('<br>')}</blockquote>`,
      );
    }
    quote = [];
  };
  const flushList = (): void => {
    if (list) {
      out.push(`<${list.tag} style="margin:0 0 12px 0;padding-left:24px">${list.items.map((item) => `<li>${item}</li>`).join('')}</${list.tag}>`);
    }
    list = null;
  };

  for (const line of lines) {
    const quoted = /^>\s?(.*)$/.exec(line);
    const bullet = /^- (.*)$/.exec(line);
    const numbered = /^\d+\.\s(.*)$/.exec(line);
    if (quoted) {
      flushParagraph();
      flushList();
      quote.push(formatInlineHtml(quoted[1] ?? ''));
    } else if (bullet || numbered) {
      flushParagraph();
      flushQuote();
      const tag: 'ul' | 'ol' = bullet ? 'ul' : 'ol';
      if (!list || list.tag !== tag) {
        flushList();
        list = { tag, items: [] };
      }
      list.items.push(formatInlineHtml((bullet ? bullet[1] : numbered ? numbered[1] : '') ?? ''));
    } else if (line.trim().length === 0) {
      flushParagraph();
      flushQuote();
      flushList();
    } else {
      flushQuote();
      flushList();
      paragraph.push(formatInlineHtml(line));
    }
  }
  flushParagraph();
  flushQuote();
  flushList();
  return `<div>${out.join('')}</div>`;
}

export function markdownToPlain(source: string): string {
  return source
    .replace(LINK_PATTERN, (_match: string, label: string, url: string) =>
      label.trim() === url.trim() ? url : `${label} (${url})`,
    )
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\+\+(.+?)\+\+/g, '$1')
    .replace(/\*([^*\s](?:[^*]*[^*\s])?)\*/g, '$1');
}
