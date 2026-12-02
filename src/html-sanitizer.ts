/**
 * Dependency-free mail HTML sanitizer. Kept separate from smart-inbox so the
 * mobile and web clients can bundle it without pulling in Node-only modules.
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
const URL_BEARING_ATTRIBUTES = new Set([
  'href',
  'src',
  'action',
  'formaction',
  'poster',
  'background',
  'srcset',
  'xlink:href',
  'data-src',
]);
const DANGEROUS_ELEMENTS = ['script', 'iframe', 'object', 'embed', 'applet', 'template', 'noscript'];

function escapeHtmlAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function isUnsafeUrl(value: string): boolean {
  const normalized = value.replace(/[\u0000-\u0020]+/g, '').toLowerCase();
  return (
    normalized.startsWith('javascript:') ||
    normalized.startsWith('vbscript:') ||
    normalized.startsWith('data:text/html') ||
    normalized.startsWith('data:application/xhtml') ||
    normalized.startsWith('data:image/svg+xml')
  );
}

function isRemoteUrl(value: string): boolean {
  const trimmed = value.trim();
  return /^https?:\/\//i.test(trimmed) || trimmed.startsWith('//');
}

function attrValue(attrs: Map<string, string>, name: string): string {
  return attrs.get(name)?.trim().toLowerCase() ?? '';
}

function isTrackingPixel(tagName: string, attrs: Map<string, string>): boolean {
  if (tagName !== 'img') return false;
  const dimension = (name: string): number | null => {
    const raw = attrValue(attrs, name).replace(/px$/, '');
    if (!/^\d+$/.test(raw)) return null;
    return Number.parseInt(raw, 10);
  };
  const width = dimension('width');
  const height = dimension('height');
  if ((width !== null && width <= 1) || (height !== null && height <= 1)) {
    return true;
  }
  const style = attrValue(attrs, 'style');
  return (
    /(?:width|height)\s*:\s*(?:0|1)(?:px)?\b/.test(style) ||
    /display\s*:\s*none\b/.test(style) ||
    /visibility\s*:\s*hidden\b/.test(style)
  );
}

const HTML_TAG_RE = /<([a-zA-Z][A-Za-z0-9:_-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g;
const HTML_ATTR_RE = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

/**
 * Sanitizes untrusted mail HTML for safe rendering:
 * - Removes `<script>`, `<iframe>`, `<object>`, `<embed>`, `<template>`, `<noscript>`, `<base>`, `<link>`, `<meta>`
 * - Unwraps `<form>` (tags removed, content preserved)
 * - Strips `on*` event handlers, `javascript:` / `vbscript:` / `data:text/html` URLs
 * - Blocks 1x1 tracking pixels unconditionally and, optionally, all remote images
 */
export function sanitizeMailHtml(
  rawHtml: string,
  options: SanitizeMailHtmlOptions = {},
): SanitizeMailHtmlResult {
  if (typeof rawHtml !== 'string' || rawHtml.trim() === '') {
    return { safeHtml: '', blockedTrackersCount: 0 };
  }

  const blockRemoteImages = options.blockRemoteImages ?? false;
  let blockedTrackersCount = 0;
  let html = rawHtml;

  // Comments can hide conditional payloads.
  html = html.replace(/<!--[\s\S]*?-->/g, '');

  for (const tag of DANGEROUS_ELEMENTS) {
    html = html.replace(new RegExp(`<${tag}\\b[\\s\\S]*?<\\/${tag}\\s*>`, 'gi'), '');
    html = html.replace(new RegExp(`<\\/?${tag}\\b[^>]*>`, 'gi'), '');
  }
  html = html.replace(/<\/?(?:base|link|meta)\b[^>]*>/gi, '');
  html = html.replace(/<\/?form\b[^>]*>/gi, '');

  html = html.replace(HTML_TAG_RE, (full, rawTagName: string, rawAttrs: string) => {
    const tagName = rawTagName.toLowerCase();
    const selfClosing = /\/\s*$/.test(rawAttrs);
    const attrs = new Map<string, string>();
    const ordered: Array<{ name: string; value?: string }> = [];

    for (const match of rawAttrs.matchAll(HTML_ATTR_RE)) {
      const name = match[1] ?? '';
      if (!name) continue;
      const value = match[2] ?? match[3] ?? match[4];
      const lower = name.toLowerCase();
      if (lower.startsWith('on')) continue;
      ordered.push({ name, value });
      if (value !== undefined) attrs.set(lower, value);
    }

    const trackerPixel = isTrackingPixel(tagName, attrs);
    const blockedNames = new Set<string>();
    let blockedSrc: string | undefined;
    let countedThisTag = false;

    const markBlocked = (name: string, value: string): void => {
      blockedNames.add(name);
      blockedSrc = blockedSrc ?? value;
      if (!countedThisTag) {
        blockedTrackersCount += 1;
        countedThisTag = true;
      }
    };

    const imageAttributes = new Set(['src', 'srcset', 'poster', 'background', 'data-src', 'xlink:href']);

    for (const attr of ordered) {
      const lower = attr.name.toLowerCase();
      if (attr.value === undefined || blockedNames.has(lower)) continue;

      if (lower === 'style') {
        let style = attr.value;
        style = style.replace(/expression\s*\([^)]*\)/gi, '');
        if (blockRemoteImages) {
          style = style.replace(/url\(\s*(['"]?)(?:https?:)?\/\/[^)]*\1\s*\)/gi, () => {
            if (!countedThisTag) {
              blockedTrackersCount += 1;
              countedThisTag = true;
            }
            return `url("${BLOCKED_SRC_ATTR}")`;
          });
        }
        attr.value = style;
        continue;
      }

      if (isUnsafeUrl(attr.value)) {
        attr.value = undefined;
        blockedNames.add(lower);
        continue;
      }

      if (!URL_BEARING_ATTRIBUTES.has(lower)) continue;

      const value = attr.value ?? '';
      if (!imageAttributes.has(lower)) continue;

      const remoteCandidates =
        lower === 'srcset'
          ? value.split(',').map((part) => part.trim().split(/\s+/)[0] ?? '')
          : [value.trim()];
      const hasRemote = remoteCandidates.some((candidate) => isRemoteUrl(candidate));

      if ((blockRemoteImages && hasRemote) || (trackerPixel && lower === 'src')) {
        attr.value = undefined;
        markBlocked(lower, value);
      }
    }

    if (trackerPixel && !countedThisTag) {
      blockedTrackersCount += 1;
      countedThisTag = true;
      if (attrs.has('src') && !blockedNames.has('src')) {
        blockedSrc = blockedSrc ?? attrs.get('src');
        blockedNames.add('src');
        for (const attr of ordered) {
          if (attr.name.toLowerCase() === 'src') attr.value = undefined;
        }
      }
    }

    const parts: string[] = [];
    for (const attr of ordered) {
      if (blockedNames.has(attr.name.toLowerCase()) && attr.value === undefined) continue;
      if (attr.value === undefined) {
        parts.push(attr.name);
      } else {
        parts.push(`${attr.name}="${escapeHtmlAttribute(attr.value)}"`);
      }
    }
    if (blockedSrc !== undefined) {
      parts.push(`${BLOCKED_SRC_ATTR}="${escapeHtmlAttribute(blockedSrc)}"`);
    }

    const rendered = parts.length > 0 ? ` ${parts.join(' ')}` : '';
    return `<${rawTagName}${rendered}${selfClosing ? ' /' : ''}>`;
  });

  // CSS in <style> blocks: strip remote imports and remote url() references.
  html = html.replace(/<style\b[^>]*>([\s\S]*?)<\/style>/gi, (full, css: string) => {
    if (!css.trim()) return full;
    let safeCss = css.replace(/expression\s*\([^)]*\)/gi, '');
    if (blockRemoteImages) {
      safeCss = safeCss.replace(/@import\s+[^;]+;?/gi, '');
      safeCss = safeCss.replace(/url\(\s*(['"]?)(?:https?:)?\/\/[^)]*\1\s*\)/gi, () => {
        blockedTrackersCount += 1;
        return `url("${BLOCKED_SRC_ATTR}")`;
      });
    }
    return full.replace(css, () => safeCss);
  });

  return { safeHtml: html, blockedTrackersCount };
}
