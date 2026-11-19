import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

export class MoxAdapterError extends Error {
  readonly code: string;
  readonly statusCode: number;

  constructor(code: string, message: string, statusCode = 400) {
    super(message);
    this.name = 'MoxAdapterError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export interface MoxSendRequest {
  from: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  replyTo?: string;
  subject: string;
  text?: string;
  html?: string;
  messageId?: string;
  inReplyTo?: string;
  references?: string[];
  headers?: Record<string, string>;
}

export interface MoxSendResult {
  messageId: string;
  submitId: string;
  acceptedAt: string;
  status: 'ACCEPTED';
  provider: 'mox-webapi';
}

export interface MoxSuppressionEntry {
  email: string;
  reason: string;
  createdAt: string;
}

export interface MoxHealthResult {
  reachable: boolean;
  baseUrl: string;
  statusCode?: number;
}

export interface MoxClientPort {
  sendMessage(request: MoxSendRequest): Promise<MoxSendResult>;
  getSuppressionList(): Promise<MoxSuppressionEntry[]>;
  addSuppression(email: string, reason: string): Promise<MoxSuppressionEntry>;
  healthCheck(): Promise<MoxHealthResult>;
}

export interface MoxWebApiClientConfig {
  baseUrl: string;
  username: string;
  password: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

function normalizeMessageId(rawId: string | undefined, domain = 'quantmail.in'): string {
  const trimmed = rawId?.trim();
  if (trimmed) {
    if (trimmed.startsWith('<') && trimmed.endsWith('>')) {
      return trimmed;
    }
    return `<${trimmed.replace(/^<+|>+$/g, '')}>`;
  }
  return `<${randomUUID()}@${domain}>`;
}

function extractDomainFromEmail(address: string): string {
  const parsed = parseEmailAddress(address);
  const email = parsed?.address ?? address;
  const atIndex = email.lastIndexOf('@');
  if (atIndex === -1) return 'quantmail.in';
  const domain = email.slice(atIndex + 1).trim().toLowerCase();
  return domain || 'quantmail.in';
}

/**
 * Production HTTP client for `mjl-/mox` (MIT) WebAPI v0 (`/webapi/v0/*`).
 * Uses HTTP Basic authentication per Mox WebAPI specification with zero third-party deps.
 */
export class MoxWebApiClient implements MoxClientPort {
  private readonly baseUrl: string;
  private readonly authHeader: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(config: MoxWebApiClientConfig) {
    const trimmedUrl = config.baseUrl.trim().replace(/\/+$/, '');
    if (!trimmedUrl || !/^https?:\/\//i.test(trimmedUrl)) {
      throw new MoxAdapterError('INVALID_MOX_CONFIG', 'Mox WebAPI baseUrl must be a valid http(s) URL', 400);
    }
    if (!config.username.trim() || !config.password) {
      throw new MoxAdapterError('INVALID_MOX_CONFIG', 'Mox WebAPI username and password are required', 400);
    }
    this.baseUrl = trimmedUrl;
    this.authHeader = `Basic ${Buffer.from(`${config.username}:${config.password}`, 'utf8').toString('base64')}`;
    this.timeoutMs = config.timeoutMs ?? 15_000;
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  async sendMessage(request: MoxSendRequest): Promise<MoxSendResult> {
    if (!request.from.trim()) {
      throw new MoxAdapterError('INVALID_SEND_REQUEST', 'Sender "from" address is required', 400);
    }
    if (!Array.isArray(request.to) || request.to.length === 0) {
      throw new MoxAdapterError('INVALID_SEND_REQUEST', 'At least one "to" recipient is required', 400);
    }

    const fromDomain = extractDomainFromEmail(request.from);
    const messageId = normalizeMessageId(request.messageId, fromDomain);
    const headers: Array<[string, string]> = [];
    if (request.inReplyTo) {
      headers.push(['In-Reply-To', normalizeMessageId(request.inReplyTo, fromDomain)]);
    }
    if (request.references && request.references.length > 0) {
      headers.push(['References', request.references.map((ref) => normalizeMessageId(ref, fromDomain)).join(' ')]);
    }
    if (request.headers) {
      for (const [key, value] of Object.entries(request.headers)) {
        headers.push([key, value]);
      }
    }

    const payload = {
      From: [{ Address: parseEmailAddress(request.from)?.address ?? request.from }],
      To: request.to.map((addr) => ({ Address: parseEmailAddress(addr)?.address ?? addr })),
      CC: (request.cc ?? []).map((addr) => ({ Address: parseEmailAddress(addr)?.address ?? addr })),
      BCC: (request.bcc ?? []).map((addr) => ({ Address: parseEmailAddress(addr)?.address ?? addr })),
      ReplyTo: request.replyTo ? [{ Address: parseEmailAddress(request.replyTo)?.address ?? request.replyTo }] : undefined,
      Subject: request.subject,
      Text: request.text ?? '',
      HTML: request.html ?? '',
      MessageID: messageId,
      Headers: headers,
    };

    const response = await this.requestJson<{ MessageID?: string; Submissions?: Array<{ QueueMsgID?: number | string }> }>(
      '/webapi/v0/Send',
      'POST',
      payload,
    );

    const firstSubmit = response.Submissions?.[0]?.QueueMsgID;
    return {
      messageId: response.MessageID ? normalizeMessageId(response.MessageID, fromDomain) : messageId,
      submitId: firstSubmit !== undefined ? String(firstSubmit) : `mox-${randomUUID()}`,
      acceptedAt: new Date().toISOString(),
      status: 'ACCEPTED',
      provider: 'mox-webapi',
    };
  }

  async getSuppressionList(): Promise<MoxSuppressionEntry[]> {
    const response = await this.requestJson<{
      Suppressions?: Array<{ Account?: string; BaseAddress?: string; Created?: string; Reason?: string }>;
    }>('/webapi/v0/SuppressionList', 'POST', {});

    return (response.Suppressions ?? [])
      .filter((entry): entry is { BaseAddress: string; Created?: string; Reason?: string } => Boolean(entry.BaseAddress))
      .map((entry) => ({
        email: entry.BaseAddress.toLowerCase(),
        reason: entry.Reason ?? 'suppressed',
        createdAt: entry.Created ?? new Date().toISOString(),
      }));
  }

  async addSuppression(email: string, reason: string): Promise<MoxSuppressionEntry> {
    const normalized = (parseEmailAddress(email)?.address ?? email).trim().toLowerCase();
    if (!normalized.includes('@')) {
      throw new MoxAdapterError('INVALID_EMAIL', `Invalid suppression address '${email}'`, 400);
    }

    await this.requestJson('/webapi/v0/SuppressionAdd', 'POST', {
      EmailAddress: normalized,
      Manual: true,
      Reason: reason.trim() || 'manual-suppression',
    });

    return {
      email: normalized,
      reason: reason.trim() || 'manual-suppression',
      createdAt: new Date().toISOString(),
    };
  }

  async healthCheck(): Promise<MoxHealthResult> {
    try {
      const response = await this.fetchImpl(`${this.baseUrl}/webapi/v0/SuppressionList`, {
        method: 'POST',
        headers: {
          authorization: this.authHeader,
          'content-type': 'application/json',
        },
        body: '{}',
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      return {
        reachable: response.ok,
        baseUrl: this.baseUrl,
        statusCode: response.status,
      };
    } catch {
      return {
        reachable: false,
        baseUrl: this.baseUrl,
      };
    }
  }

  private async requestJson<T>(path: string, method: 'GET' | 'POST', body?: unknown): Promise<T> {
    const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method,
      headers: {
        authorization: this.authHeader,
        'content-type': 'application/json; charset=utf-8',
        accept: 'application/json',
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    const text = await response.text();
    if (!response.ok) {
      throw new MoxAdapterError(
        'MOX_WEBAPI_ERROR',
        `Mox WebAPI ${method} ${path} failed with HTTP ${response.status}: ${text.slice(0, 300)}`,
        response.status >= 400 && response.status < 600 ? response.status : 502,
      );
    }

    if (!text.trim()) {
      return {} as T;
    }

    try {
      return JSON.parse(text) as T;
    } catch {
      throw new MoxAdapterError('MOX_INVALID_RESPONSE', `Mox WebAPI ${path} returned non-JSON response`, 502);
    }
  }
}

export interface RecordedMoxDelivery {
  request: MoxSendRequest;
  result: MoxSendResult;
}

/**
 * Deterministic in-memory Mox WebAPI port for local development & automated verification
 * when a remote Go Mox daemon is not attached.
 */
export class InMemoryMoxClient implements MoxClientPort {
  readonly deliveries: RecordedMoxDelivery[] = [];
  private readonly suppressions = new Map<string, MoxSuppressionEntry>();

  async sendMessage(request: MoxSendRequest): Promise<MoxSendResult> {
    if (!request.from.trim()) {
      throw new MoxAdapterError('INVALID_SEND_REQUEST', 'Sender "from" address is required', 400);
    }
    if (!Array.isArray(request.to) || request.to.length === 0) {
      throw new MoxAdapterError('INVALID_SEND_REQUEST', 'At least one "to" recipient is required', 400);
    }

    const allRecipients = [...request.to, ...(request.cc ?? []), ...(request.bcc ?? [])];
    for (const recipient of allRecipients) {
      const normalized = (parseEmailAddress(recipient)?.address ?? recipient).trim().toLowerCase();
      if (this.suppressions.has(normalized)) {
        throw new MoxAdapterError(
          'RECIPIENT_SUPPRESSED',
          `Recipient '${normalized}' is on the Mox suppression list`,
          422,
        );
      }
    }

    const fromDomain = extractDomainFromEmail(request.from);
    const result: MoxSendResult = {
      messageId: normalizeMessageId(request.messageId, fromDomain),
      submitId: `mox-local-${randomUUID()}`,
      acceptedAt: new Date().toISOString(),
      status: 'ACCEPTED',
      provider: 'mox-webapi',
    };

    this.deliveries.push({
      request: {
        ...request,
        to: [...request.to],
        cc: request.cc ? [...request.cc] : undefined,
        bcc: request.bcc ? [...request.bcc] : undefined,
        references: request.references ? [...request.references] : undefined,
        headers: request.headers ? { ...request.headers } : undefined,
      },
      result,
    });

    return result;
  }

  async getSuppressionList(): Promise<MoxSuppressionEntry[]> {
    return [...this.suppressions.values()];
  }

  async addSuppression(email: string, reason: string): Promise<MoxSuppressionEntry> {
    const normalized = (parseEmailAddress(email)?.address ?? email).trim().toLowerCase();
    if (!normalized.includes('@')) {
      throw new MoxAdapterError('INVALID_EMAIL', `Invalid suppression address '${email}'`, 400);
    }
    const entry: MoxSuppressionEntry = {
      email: normalized,
      reason: reason.trim() || 'manual-suppression',
      createdAt: new Date().toISOString(),
    };
    this.suppressions.set(normalized, entry);
    return entry;
  }

  async healthCheck(): Promise<MoxHealthResult> {
    return {
      reachable: true,
      baseUrl: 'in-memory://mox-webapi',
      statusCode: 200,
    };
  }
}

export interface WebhookSignatureOptions {
  /** Optional Unix timestamp (seconds) bound into signed payload `${timestampSec}.${rawBody}` */
  timestampSec?: number;
  /** Maximum allowed replay skew in seconds when `timestampSec` is provided (default: 300s) */
  maxSkewSeconds?: number;
  /** Clock override for deterministic verification tests */
  nowMs?: number;
}

export interface WebhookSignatureVerificationResult {
  valid: boolean;
  algorithm: 'hmac-sha256';
  reason?: string;
}

function buildWebhookSigningBuffer(rawBody: string | Buffer, timestampSec?: number): Buffer {
  const bodyBuf = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody, 'utf8');
  if (timestampSec === undefined) {
    return bodyBuf;
  }
  return Buffer.concat([Buffer.from(`${timestampSec}.`, 'utf8'), bodyBuf]);
}

/**
 * Computes an HMAC-SHA256 signature for Mox inbound webhook payloads.
 */
export function signMoxWebhookPayload(
  rawBody: string | Buffer,
  secret: string | Buffer,
  options: { prefix?: 'sha256=' | ''; timestampSec?: number } = {},
): string {
  const secretBuf = Buffer.isBuffer(secret) ? secret : Buffer.from(secret, 'utf8');
  if (secretBuf.length === 0) {
    throw new MoxAdapterError('INVALID_WEBHOOK_SECRET', 'Webhook signing secret must not be empty', 400);
  }
  const payload = buildWebhookSigningBuffer(rawBody, options.timestampSec);
  const digestHex = createHmac('sha256', secretBuf).update(payload).digest('hex');
  const prefix = options.prefix ?? 'sha256=';
  return `${prefix}${digestHex}`;
}

/**
 * Constant-time HMAC-SHA256 inbound webhook signature verifier using `crypto.timingSafeEqual`.
 * Fails closed on empty secrets, malformed hex, mismatched lengths, or expired replay windows.
 */
export function verifyMoxWebhookSignature(
  rawBody: string | Buffer,
  signatureHeader: string | null | undefined,
  secret: string | Buffer,
  options: WebhookSignatureOptions = {},
): WebhookSignatureVerificationResult {
  const secretBuf = Buffer.isBuffer(secret) ? secret : Buffer.from(secret, 'utf8');
  if (secretBuf.length === 0) {
    return { valid: false, algorithm: 'hmac-sha256', reason: 'EMPTY_SECRET' };
  }

  if (!signatureHeader || !signatureHeader.trim()) {
    return { valid: false, algorithm: 'hmac-sha256', reason: 'MISSING_SIGNATURE' };
  }

  if (options.timestampSec !== undefined) {
    if (!Number.isFinite(options.timestampSec)) {
      return { valid: false, algorithm: 'hmac-sha256', reason: 'INVALID_TIMESTAMP' };
    }
    const maxSkew = options.maxSkewSeconds ?? 300;
    const nowSec = Math.floor((options.nowMs ?? Date.now()) / 1000);
    if (Math.abs(nowSec - options.timestampSec) > maxSkew) {
      return { valid: false, algorithm: 'hmac-sha256', reason: 'TIMESTAMP_OUT_OF_WINDOW' };
    }
  }

  const trimmed = signatureHeader.trim();
  const normalizedHex = trimmed.replace(/^(?:sha256=|v1=)/i, '');
  if (!/^[0-9a-fA-F]{64}$/.test(normalizedHex)) {
    return { valid: false, algorithm: 'hmac-sha256', reason: 'MALFORMED_SIGNATURE_FORMAT' };
  }

  const providedBuf = Buffer.from(normalizedHex, 'hex');
  const payload = buildWebhookSigningBuffer(rawBody, options.timestampSec);
  const expectedBuf = createHmac('sha256', secretBuf).update(payload).digest();

  if (providedBuf.length !== expectedBuf.length) {
    return { valid: false, algorithm: 'hmac-sha256', reason: 'DIGEST_LENGTH_MISMATCH' };
  }

  const matches = timingSafeEqual(expectedBuf, providedBuf);
  if (!matches) {
    return { valid: false, algorithm: 'hmac-sha256', reason: 'SIGNATURE_MISMATCH' };
  }

  return { valid: true, algorithm: 'hmac-sha256' };
}

export interface ParsedEmailAddress {
  name?: string;
  address: string;
  raw: string;
}

export interface ParsedRawEmail {
  from: ParsedEmailAddress | null;
  fromRaw: string;
  to: ParsedEmailAddress[];
  cc: ParsedEmailAddress[];
  bcc: ParsedEmailAddress[];
  replyTo: ParsedEmailAddress[];
  subject: string;
  messageId: string;
  inReplyTo: string | null;
  references: string[];
  date: string;
  dateRaw: string;
  body: string;
  textBody: string;
  htmlBody?: string;
  contentType: string;
  listUnsubscribe?: string;
  listId?: string;
  precedence?: string;
  autoSubmitted?: string;
  headers: Record<string, string[]>;
}

/**
 * Decodes RFC 2047 encoded-word header tokens (`=?UTF-8?B?...?=` and `=?UTF-8?Q?...?=`).
 */
export function decodeRfc2047(input: string): string {
  // Collapse whitespace strictly between adjacent encoded words per RFC 2047 §6.2
  const collapsed = input.replace(/(\?=\s+)(?==\?)/g, '?=');
  return collapsed.replace(/=\?([^?]+)\?([bBqQ])\?([^?]*)\?=/g, (full, _charset: string, encoding: string, data: string) => {
    try {
      if (encoding.toUpperCase() === 'B') {
        return Buffer.from(data, 'base64').toString('utf8');
      }
      const bytes: number[] = [];
      for (let i = 0; i < data.length; i += 1) {
        const ch = data[i] ?? '';
        if (ch === '_') {
          bytes.push(0x20);
        } else if (ch === '=' && i + 2 < data.length) {
          const hex = data.slice(i + 1, i + 3);
          if (/^[0-9a-fA-F]{2}$/.test(hex)) {
            bytes.push(Number.parseInt(hex, 16));
            i += 2;
          } else {
            bytes.push(ch.charCodeAt(0));
          }
        } else {
          bytes.push(ch.charCodeAt(0));
        }
      }
      return Buffer.from(bytes).toString('utf8');
    } catch {
      return full;
    }
  });
}

function splitHeaderAddressTokens(value: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let inQuotes = false;
  let angleDepth = 0;
  let escaped = false;

  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i] ?? '';
    if (escaped) {
      current += ch;
      escaped = false;
      continue;
    }
    if (ch === '\\' && inQuotes) {
      current += ch;
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inQuotes = !inQuotes;
      current += ch;
      continue;
    }
    if (!inQuotes) {
      if (ch === '<') {
        angleDepth += 1;
      } else if (ch === '>' && angleDepth > 0) {
        angleDepth -= 1;
      } else if (ch === ',' && angleDepth === 0) {
        if (current.trim()) {
          tokens.push(current.trim());
        }
        current = '';
        continue;
      }
    }
    current += ch;
  }

  if (current.trim()) {
    tokens.push(current.trim());
  }
  return tokens;
}

export function parseEmailAddress(raw: string): ParsedEmailAddress | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const angleMatch = /^(.*?)<([^<>\s]+@[^<>\s]+)>\s*$/.exec(trimmed);
  if (angleMatch) {
    const rawName = (angleMatch[1] ?? '').trim().replace(/^"(.*)"$/, '$1').replace(/\\"/g, '"').trim();
    const address = (angleMatch[2] ?? '').trim().toLowerCase();
    const name = rawName ? decodeRfc2047(rawName) : undefined;
    return name ? { name, address, raw: trimmed } : { address, raw: trimmed };
  }

  const bareMatch = /([A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)/.exec(trimmed);
  if (bareMatch && bareMatch[1]) {
    return {
      address: bareMatch[1].toLowerCase(),
      raw: trimmed,
    };
  }

  return null;
}

export function parseEmailAddressList(headerValue: string | undefined): ParsedEmailAddress[] {
  if (!headerValue || !headerValue.trim()) {
    return [];
  }
  const results: ParsedEmailAddress[] = [];
  for (const token of splitHeaderAddressTokens(headerValue)) {
    const parsed = parseEmailAddress(token);
    if (parsed) {
      results.push(parsed);
    }
  }
  return results;
}

export function extractMessageIds(headerValue: string | undefined): string[] {
  if (!headerValue || !headerValue.trim()) {
    return [];
  }
  const ids: string[] = [];
  const seen = new Set<string>();
  const angleMatches = headerValue.match(/<[^<>\s]+>/g);
  if (angleMatches && angleMatches.length > 0) {
    for (const id of angleMatches) {
      const normalized = id.trim();
      if (!seen.has(normalized)) {
        seen.add(normalized);
        ids.push(normalized);
      }
    }
    return ids;
  }

  for (const part of headerValue.trim().split(/\s+/)) {
    if (part.includes('@')) {
      const normalized = `<${part.replace(/^<+|>+$/g, '')}>`;
      if (!seen.has(normalized)) {
        seen.add(normalized);
        ids.push(normalized);
      }
    }
  }
  return ids;
}

function decodeQuotedPrintable(input: string): string {
  const softUnwrapped = input.replace(/=\r?\n/g, '');
  const bytes: number[] = [];
  for (let i = 0; i < softUnwrapped.length; i += 1) {
    const ch = softUnwrapped[i] ?? '';
    if (ch === '=' && i + 2 < softUnwrapped.length) {
      const hex = softUnwrapped.slice(i + 1, i + 3);
      if (/^[0-9a-fA-F]{2}$/.test(hex)) {
        bytes.push(Number.parseInt(hex, 16));
        i += 2;
        continue;
      }
    }
    const charBytes = Buffer.from(ch, 'utf8');
    for (const b of charBytes) {
      bytes.push(b);
    }
  }
  return Buffer.from(bytes).toString('utf8');
}

function decodeTransferBody(body: string, encoding: string | undefined): string {
  const enc = (encoding ?? '').trim().toLowerCase();
  if (enc === 'base64') {
    const cleaned = body.replace(/\s+/g, '');
    try {
      return Buffer.from(cleaned, 'base64').toString('utf8');
    } catch {
      return body;
    }
  }
  if (enc === 'quoted-printable') {
    return decodeQuotedPrintable(body);
  }
  return body;
}

function stripHtmlTags(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parseRawHeaderBlock(headerBlock: string): Record<string, string[]> {
  const headers: Record<string, string[]> = {};
  const unfoldedLines: string[] = [];
  const rawLines = headerBlock.split(/\r?\n/);

  for (const line of rawLines) {
    if ((line.startsWith(' ') || line.startsWith('\t')) && unfoldedLines.length > 0) {
      const prevIndex = unfoldedLines.length - 1;
      unfoldedLines[prevIndex] = `${unfoldedLines[prevIndex]} ${line.trim()}`;
    } else if (line.trim().length > 0) {
      unfoldedLines.push(line);
    }
  }

  for (const line of unfoldedLines) {
    const colonIndex = line.indexOf(':');
    if (colonIndex <= 0) continue;
    const key = line.slice(0, colonIndex).trim().toLowerCase();
    const value = line.slice(colonIndex + 1).trim();
    const existing = headers[key];
    if (existing) {
      existing.push(value);
    } else {
      headers[key] = [value];
    }
  }

  return headers;
}

function extractMultipartBodies(
  rawBody: string,
  contentType: string,
): { textBody?: string; htmlBody?: string } {
  const boundaryMatch = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType);
  const boundary = boundaryMatch?.[1] ?? boundaryMatch?.[2];
  if (!boundary) {
    return {};
  }

  const delimiter = `--${boundary}`;
  const segments = rawBody.split(delimiter);
  let textBody: string | undefined;
  let htmlBody: string | undefined;

  for (const segment of segments) {
    const trimmedSegment = segment.trim();
    if (!trimmedSegment || trimmedSegment === '--' || trimmedSegment.startsWith('--')) {
      continue;
    }

    const splitMatch = /\r?\n\r?\n/.exec(segment);
    if (!splitMatch) continue;

    const partHeaderBlock = segment.slice(0, splitMatch.index).trim();
    const partBodyRaw = segment.slice(splitMatch.index + splitMatch[0].length).replace(/\r?\n$/, '');
    const partHeaders = parseRawHeaderBlock(partHeaderBlock);
    const partContentType = (partHeaders['content-type']?.[0] ?? 'text/plain').toLowerCase();
    const partEncoding = partHeaders['content-transfer-encoding']?.[0];

    if (partContentType.startsWith('multipart/')) {
      const nested = extractMultipartBodies(partBodyRaw, partHeaders['content-type']?.[0] ?? partContentType);
      if (!textBody && nested.textBody) textBody = nested.textBody;
      if (!htmlBody && nested.htmlBody) htmlBody = nested.htmlBody;
    } else if (partContentType.startsWith('text/plain') && textBody === undefined) {
      textBody = decodeTransferBody(partBodyRaw, partEncoding).trim();
    } else if (partContentType.startsWith('text/html') && htmlBody === undefined) {
      htmlBody = decodeTransferBody(partBodyRaw, partEncoding).trim();
    }
  }

  return { textBody, htmlBody };
}

/**
 * RFC 5322 raw email parser supporting header unfolding, RFC 2047 encoded words,
 * structured address lists, Message-ID / In-Reply-To / References extraction,
 * transfer-encoding decoding, and multipart MIME text/HTML extraction.
 */
export function parseRawEmail(rawEmail: string): ParsedRawEmail {
  if (typeof rawEmail !== 'string' || !rawEmail.trim()) {
    throw new MoxAdapterError('INVALID_RAW_EMAIL', 'Raw RFC 5322 email input must be a non-empty string', 400);
  }

  const separatorMatch = /\r?\n\r?\n/.exec(rawEmail);
  const headerBlock = separatorMatch ? rawEmail.slice(0, separatorMatch.index) : rawEmail;
  const rawBody = separatorMatch ? rawEmail.slice(separatorMatch.index + separatorMatch[0].length) : '';

  const headers = parseRawHeaderBlock(headerBlock);
  const firstHeader = (name: string): string | undefined => headers[name]?.[0];
  const joinedHeader = (name: string): string | undefined => {
    const vals = headers[name];
    return vals && vals.length > 0 ? vals.join(', ') : undefined;
  };

  const fromRaw = firstHeader('from') ?? '';
  const from = parseEmailAddress(fromRaw);
  const to = parseEmailAddressList(joinedHeader('to'));
  const cc = parseEmailAddressList(joinedHeader('cc'));
  const bcc = parseEmailAddressList(joinedHeader('bcc'));
  const replyTo = parseEmailAddressList(joinedHeader('reply-to'));

  const subjectRaw = firstHeader('subject') ?? '';
  const subject = decodeRfc2047(subjectRaw).trim();

  const messageIds = extractMessageIds(firstHeader('message-id'));
  const messageId = messageIds[0] ?? `<generated-${randomUUID()}@quantmail.in>`;

  const inReplyToIds = extractMessageIds(firstHeader('in-reply-to'));
  const inReplyTo = inReplyToIds[0] ?? null;

  const referencesHeader = headers['references']?.join(' ');
  const references = extractMessageIds(referencesHeader);

  const dateRaw = firstHeader('date') ?? '';
  const parsedDate = dateRaw ? new Date(dateRaw) : null;
  const date =
    parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate.toISOString() : new Date().toISOString();

  const contentType = firstHeader('content-type') ?? 'text/plain; charset=utf-8';
  const transferEncoding = firstHeader('content-transfer-encoding');

  let textBody = '';
  let htmlBody: string | undefined;

  if (/^multipart\//i.test(contentType)) {
    const extracted = extractMultipartBodies(rawBody, contentType);
    textBody = extracted.textBody ?? (extracted.htmlBody ? stripHtmlTags(extracted.htmlBody) : rawBody.trim());
    htmlBody = extracted.htmlBody;
  } else if (/^text\/html/i.test(contentType)) {
    htmlBody = decodeTransferBody(rawBody, transferEncoding).trim();
    textBody = stripHtmlTags(htmlBody);
  } else {
    textBody = decodeTransferBody(rawBody, transferEncoding).trim();
  }

  return {
    from,
    fromRaw,
    to,
    cc,
    bcc,
    replyTo,
    subject,
    messageId,
    inReplyTo,
    references,
    date,
    dateRaw,
    body: textBody,
    textBody,
    htmlBody,
    contentType,
    listUnsubscribe: firstHeader('list-unsubscribe'),
    listId: firstHeader('list-id'),
    precedence: firstHeader('precedence'),
    autoSubmitted: firstHeader('auto-submitted'),
    headers,
  };
}

export type DnsCheckStatus = 'pass' | 'warn' | 'fail';

export interface DnsRecordCheckResult {
  status: DnsCheckStatus;
  score: number;
  maxScore: number;
  summary: string;
  issues: string[];
  recommendations: string[];
  recordsChecked: string[];
}

export interface DomainDnsRecordsInput {
  mx?: Array<string | { priority: number; exchange: string }>;
  spf?: string | string[];
  dkim?: string | { selector?: string; record: string } | Array<{ selector?: string; record: string }>;
  dmarc?: string | string[];
  mtaSts?: string | string[];
  mtaStsPolicy?: string;
  tlsRpt?: string;
}

export interface DomainDnsReadinessReport {
  domain: string;
  ready: boolean;
  score: number;
  grade: 'A+' | 'A' | 'B' | 'C' | 'D' | 'F';
  checks: {
    mx: DnsRecordCheckResult;
    spf: DnsRecordCheckResult;
    dkim: DnsRecordCheckResult;
    dmarc: DnsRecordCheckResult;
    mtaSts: DnsRecordCheckResult;
  };
  tlsRpt?: {
    present: boolean;
    valid: boolean;
    record?: string;
  };
  evaluatedAt: string;
}

const FQDN_RE = /^(?=.{1,253}$)(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}\.?$/;
const IPV4_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/;

function toArray(value: string | string[] | undefined): string[] {
  if (!value) return [];
  return Array.isArray(value) ? value.map((v) => v.trim()).filter(Boolean) : [value.trim()].filter(Boolean);
}

function evaluateMxRecords(mxInput: DomainDnsRecordsInput['mx']): DnsRecordCheckResult {
  const issues: string[] = [];
  const recommendations: string[] = [];
  const recordsChecked: string[] = [];

  if (!mxInput || mxInput.length === 0) {
    return {
      status: 'fail',
      score: 0,
      maxScore: 20,
      summary: 'No MX records configured',
      issues: ['Missing MX record: inbound SMTP servers cannot route mail to this domain.'],
      recommendations: ['Add an MX record pointing to your sovereign Mox mail host (e.g. `10 mail.<domain>`).'],
      recordsChecked,
    };
  }

  let validCount = 0;
  for (const item of mxInput) {
    let priority: number;
    let exchange: string;

    if (typeof item === 'string') {
      const trimmed = item.trim();
      recordsChecked.push(trimmed);
      const parts = trimmed.split(/\s+/);
      if (parts.length !== 2) {
        issues.push(`Malformed MX record '${trimmed}' (expected '<priority> <hostname>').`);
        continue;
      }
      priority = Number(parts[0]);
      exchange = (parts[1] ?? '').trim();
    } else {
      priority = item.priority;
      exchange = item.exchange.trim();
      recordsChecked.push(`${priority} ${exchange}`);
    }

    if (!Number.isInteger(priority) || priority < 0 || priority > 65535) {
      issues.push(`Invalid MX priority '${priority}' (must be an integer between 0 and 65535).`);
      continue;
    }

    if (exchange === '.') {
      issues.push('Null MX (`.`) explicitly signals domain does not accept email.');
      continue;
    }

    if (IPV4_RE.test(exchange) || exchange.includes(':')) {
      issues.push(`MX target '${exchange}' must be a hostname FQDN, not an IP address (RFC 5321).`);
      continue;
    }

    if (!FQDN_RE.test(exchange)) {
      issues.push(`MX target '${exchange}' is not a valid FQDN.`);
      continue;
    }

    validCount += 1;
  }

  if (validCount === 0 || issues.length > 0) {
    return {
      status: 'fail',
      score: 0,
      maxScore: 20,
      summary: `MX validation failed (${issues.length} issue${issues.length === 1 ? '' : 's'})`,
      issues,
      recommendations: ['Fix MX entries so every record has integer priority 0-65535 and a valid FQDN target.'],
      recordsChecked,
    };
  }

  if (validCount === 1) {
    recommendations.push('Consider adding a secondary MX or high-availability failover if SLA requires multi-region ingress.');
  }

  return {
    status: 'pass',
    score: 20,
    maxScore: 20,
    summary: `${validCount} valid MX record${validCount === 1 ? '' : 's'} configured`,
    issues,
    recommendations,
    recordsChecked,
  };
}

function evaluateSpfRecords(spfInput: DomainDnsRecordsInput['spf']): DnsRecordCheckResult {
  const allTxt = toArray(spfInput);
  const spfRecords = allTxt.filter((r) => /^v=spf1(?:\s|$)/i.test(r));
  const issues: string[] = [];
  const recommendations: string[] = [];

  if (spfRecords.length === 0) {
    return {
      status: 'fail',
      score: 0,
      maxScore: 20,
      summary: 'Missing SPF record',
      issues: ['No TXT record starting with `v=spf1` was found.'],
      recommendations: ['Publish `v=spf1 mx -all` (or explicit Mox IPv4/IPv6 ranges with `-all`).'],
      recordsChecked: allTxt,
    };
  }

  if (spfRecords.length > 1) {
    return {
      status: 'fail',
      score: 0,
      maxScore: 20,
      summary: 'Multiple SPF records detected (RFC 7208 PermError)',
      issues: [`Found ${spfRecords.length} SPF records; RFC 7208 strictly permits at most one v=spf1 record.`],
      recommendations: ['Merge all authorized senders into a single `v=spf1 ... -all` TXT record.'],
      recordsChecked: spfRecords,
    };
  }

  const record = spfRecords[0] ?? '';
  const tokens = record.split(/\s+/).slice(1);
  let dnsLookupCount = 0;
  let allQualifier: string | null = null;

  for (const token of tokens) {
    const lower = token.toLowerCase();
    if (/^[+\-~?]?all$/.test(lower)) {
      allQualifier = lower.length === 3 ? '+' : (lower[0] ?? '+');
      continue;
    }
    if (
      /^[+\-~?]?(?:include:|a(?:[:/]|$)|mx(?:[:/]|$)|ptr(?:[:/]|$)|exists:)/.test(lower) ||
      lower.startsWith('redirect=')
    ) {
      dnsLookupCount += 1;
    }
  }

  if (dnsLookupCount > 10) {
    issues.push(`SPF triggers ${dnsLookupCount} DNS-lookup mechanisms (exceeds RFC 7208 hard limit of 10).`);
  }

  if (allQualifier === '+' || allQualifier === '?') {
    issues.push(`SPF uses insecure '${allQualifier}all' mechanism, allowing unauthorized senders.`);
  } else if (allQualifier === null && !tokens.some((t) => t.toLowerCase().startsWith('redirect='))) {
    issues.push('SPF record lacks an explicit `-all` or `~all` termination mechanism.');
  }

  if (issues.length > 0) {
    return {
      status: 'fail',
      score: 0,
      maxScore: 20,
      summary: `SPF validation failed (${issues.length} issue${issues.length === 1 ? '' : 's'})`,
      issues,
      recommendations: ['Enforce `-all` (hard fail) and keep DNS-lookup mechanisms <= 10.'],
      recordsChecked: spfRecords,
    };
  }

  if (allQualifier === '~') {
    recommendations.push('Tighten SPF softfail (`~all`) to hardfail (`-all`) once all outbound senders are verified.');
    return {
      status: 'warn',
      score: 17,
      maxScore: 20,
      summary: `SPF valid with softfail (~all), ${dnsLookupCount}/10 DNS lookups`,
      issues,
      recommendations,
      recordsChecked: spfRecords,
    };
  }

  return {
    status: 'pass',
    score: 20,
    maxScore: 20,
    summary: `Strict SPF (-all) configured with ${dnsLookupCount}/10 DNS lookups`,
    issues,
    recommendations,
    recordsChecked: spfRecords,
  };
}

function parseSemicolonTags(record: string): Map<string, string> {
  const tags = new Map<string, string>();
  for (const segment of record.split(';')) {
    const trimmed = segment.trim();
    if (!trimmed) continue;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = trimmed.slice(0, eqIndex).trim().toLowerCase();
    const val = trimmed.slice(eqIndex + 1).trim();
    tags.set(key, val);
  }
  return tags;
}

function evaluateDkimRecords(dkimInput: DomainDnsRecordsInput['dkim']): DnsRecordCheckResult {
  const entries: Array<{ selector: string; record: string }> = [];
  if (typeof dkimInput === 'string' && dkimInput.trim()) {
    entries.push({ selector: 'default', record: dkimInput.trim() });
  } else if (Array.isArray(dkimInput)) {
    for (const item of dkimInput) {
      if (item.record.trim()) {
        entries.push({ selector: item.selector?.trim() || 'default', record: item.record.trim() });
      }
    }
  } else if (dkimInput && typeof dkimInput === 'object' && dkimInput.record.trim()) {
    entries.push({ selector: dkimInput.selector?.trim() || 'default', record: dkimInput.record.trim() });
  }

  const recordsChecked = entries.map((e) => `${e.selector}._domainkey: ${e.record}`);
  const issues: string[] = [];
  const recommendations: string[] = [];

  if (entries.length === 0) {
    return {
      status: 'fail',
      score: 0,
      maxScore: 20,
      summary: 'No DKIM TXT record configured',
      issues: ['Missing DKIM public key record under `<selector>._domainkey.<domain>`.'],
      recommendations: ['Generate an Ed25519 or 2048-bit RSA DKIM key in Mox and publish `v=DKIM1; k=ed25519; p=...`.'],
      recordsChecked,
    };
  }

  let hasWarn = false;
  for (const entry of entries) {
    const tags = parseSemicolonTags(entry.record);
    const version = tags.get('v');
    if (version && version.toUpperCase() !== 'DKIM1') {
      issues.push(`DKIM selector '${entry.selector}' has invalid version 'v=${version}' (expected DKIM1).`);
    }
    if (!tags.has('p')) {
      issues.push(`DKIM selector '${entry.selector}' is missing required public key tag 'p='. `);
      continue;
    }
    const pubKey = (tags.get('p') ?? '').replace(/\s+/g, '');
    if (pubKey.length === 0) {
      issues.push(`DKIM selector '${entry.selector}' has an empty 'p=' tag (key explicitly revoked).`);
      continue;
    }
    if (!/^[A-Za-z0-9+/]+=*$/.test(pubKey)) {
      issues.push(`DKIM selector '${entry.selector}' public key 'p=' is not valid Base64.`);
      continue;
    }
    const keyType = (tags.get('k') ?? 'rsa').toLowerCase();
    if (keyType !== 'rsa' && keyType !== 'ed25519') {
      issues.push(`DKIM selector '${entry.selector}' uses unsupported key type 'k=${keyType}'.`);
    } else if (keyType === 'rsa' && pubKey.length < 180) {
      hasWarn = true;
      recommendations.push(`DKIM selector '${entry.selector}' RSA key appears shorter than 1024 bits; upgrade to 2048-bit RSA or Ed25519.`);
    }
  }

  if (issues.length > 0) {
    return {
      status: 'fail',
      score: 0,
      maxScore: 20,
      summary: `DKIM validation failed (${issues.length} issue${issues.length === 1 ? '' : 's'})`,
      issues,
      recommendations: ['Publish an active `v=DKIM1; k=rsa|ed25519; p=<base64>` record.'],
      recordsChecked,
    };
  }

  if (hasWarn) {
    return {
      status: 'warn',
      score: 16,
      maxScore: 20,
      summary: `DKIM configured (${entries.length} selector) with key strength advisory`,
      issues,
      recommendations,
      recordsChecked,
    };
  }

  return {
    status: 'pass',
    score: 20,
    maxScore: 20,
    summary: `DKIM active across ${entries.length} selector${entries.length === 1 ? '' : 's'}`,
    issues,
    recommendations,
    recordsChecked,
  };
}

function evaluateDmarcRecords(dmarcInput: DomainDnsRecordsInput['dmarc']): DnsRecordCheckResult {
  const allTxt = toArray(dmarcInput);
  const dmarcRecords = allTxt.filter((r) => /^v=DMARC1(?:\s*;|$)/i.test(r));
  const issues: string[] = [];
  const recommendations: string[] = [];

  if (dmarcRecords.length === 0) {
    return {
      status: 'fail',
      score: 0,
      maxScore: 20,
      summary: 'Missing DMARC record',
      issues: ['No `_dmarc.<domain>` TXT record starting with `v=DMARC1` found.'],
      recommendations: ['Publish `v=DMARC1; p=reject; rua=mailto:dmarc@<domain>; adkim=s; aspf=s`.'],
      recordsChecked: allTxt,
    };
  }

  if (dmarcRecords.length > 1) {
    return {
      status: 'fail',
      score: 0,
      maxScore: 20,
      summary: 'Multiple DMARC records detected',
      issues: ['Multiple `v=DMARC1` records violate RFC 7489 and cause receivers to ignore DMARC.'],
      recommendations: ['Keep exactly one `_dmarc` TXT record.'],
      recordsChecked: dmarcRecords,
    };
  }

  const tags = parseSemicolonTags(dmarcRecords[0] ?? '');
  const policy = (tags.get('p') ?? '').toLowerCase();
  if (policy !== 'none' && policy !== 'quarantine' && policy !== 'reject') {
    issues.push(`Invalid or missing DMARC policy 'p=${policy || '(missing)'}' (must be reject, quarantine, or none).`);
    return {
      status: 'fail',
      score: 0,
      maxScore: 20,
      summary: 'Invalid DMARC policy tag',
      issues,
      recommendations: ['Set `p=quarantine` or `p=reject` on `_dmarc.<domain>`.'],
      recordsChecked: dmarcRecords,
    };
  }

  const rua = tags.get('rua');
  if (!rua || !rua.toLowerCase().includes('mailto:')) {
    recommendations.push('Add `rua=mailto:dmarc@<domain>` to receive DMARC aggregate authentication reports.');
  }

  if (policy === 'none') {
    recommendations.push('DMARC is in monitoring-only mode (`p=none`); upgrade to `p=quarantine` or `p=reject` to block spoofing.');
    return {
      status: 'warn',
      score: 12,
      maxScore: 20,
      summary: 'DMARC present in monitoring mode (p=none)',
      issues,
      recommendations,
      recordsChecked: dmarcRecords,
    };
  }

  return {
    status: 'pass',
    score: policy === 'reject' ? 20 : 18,
    maxScore: 20,
    summary: `DMARC enforced with p=${policy}${rua ? ' + aggregate reporting (rua)' : ''}`,
    issues,
    recommendations,
    recordsChecked: dmarcRecords,
  };
}

function evaluateMtaStsRecords(
  mtaStsInput: DomainDnsRecordsInput['mtaSts'],
  mtaStsPolicy?: string,
): DnsRecordCheckResult {
  const records = toArray(mtaStsInput);
  const stsRecords = records.filter((r) => /^v=STSv1(?:\s*;|$)/i.test(r));
  const issues: string[] = [];
  const recommendations: string[] = [];

  if (stsRecords.length === 0) {
    return {
      status: 'fail',
      score: 0,
      maxScore: 20,
      summary: 'Missing MTA-STS DNS record',
      issues: ['No `_mta-sts.<domain>` TXT record starting with `v=STSv1` found.'],
      recommendations: [
        'Publish `_mta-sts.<domain>` TXT `v=STSv1; id=<YYYYMMDDHHMMSS>` and serve `https://mta-sts.<domain>/.well-known/mta-sts.txt`.',
      ],
      recordsChecked: records,
    };
  }

  if (stsRecords.length > 1) {
    return {
      status: 'fail',
      score: 0,
      maxScore: 20,
      summary: 'Multiple MTA-STS TXT records detected',
      issues: ['RFC 8461 permits only a single `_mta-sts` TXT record.'],
      recommendations: ['Remove duplicate `_mta-sts` TXT entries.'],
      recordsChecked: stsRecords,
    };
  }

  const tags = parseSemicolonTags(stsRecords[0] ?? '');
  const id = tags.get('id');
  if (!id || !/^[A-Za-z0-9]{1,32}$/.test(id)) {
    issues.push(`Invalid or missing MTA-STS 'id=' tag ('${id ?? ''}'); must be 1-32 alphanumeric characters.`);
  }

  let policyWarn = false;
  if (mtaStsPolicy !== undefined) {
    const lines = mtaStsPolicy
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const policyMap = new Map<string, string[]>();
    for (const line of lines) {
      const idx = line.indexOf(':');
      if (idx <= 0) continue;
      const key = line.slice(0, idx).trim().toLowerCase();
      const val = line.slice(idx + 1).trim();
      const existing = policyMap.get(key) ?? [];
      existing.push(val);
      policyMap.set(key, existing);
    }

    if (policyMap.get('version')?.[0] !== 'STSv1') {
      issues.push('MTA-STS policy file must declare `version: STSv1`.');
    }
    const mode = policyMap.get('mode')?.[0]?.toLowerCase();
    if (mode !== 'enforce' && mode !== 'testing') {
      issues.push(`MTA-STS policy mode '${mode ?? '(missing)'}' does not protect TLS transport (use 'enforce' or 'testing').`);
    } else if (mode === 'testing') {
      policyWarn = true;
      recommendations.push('Promote MTA-STS policy from `mode: testing` to `mode: enforce` to stop SMTP downgrade attacks.');
    }
    if (!policyMap.get('mx') || (policyMap.get('mx')?.length ?? 0) === 0) {
      issues.push('MTA-STS policy file must declare at least one `mx:` pattern.');
    }
    const maxAge = Number(policyMap.get('max_age')?.[0]);
    if (!Number.isInteger(maxAge) || maxAge < 86400) {
      issues.push('MTA-STS policy `max_age` must be an integer >= 86400 seconds (1 day).');
    }
  }

  if (issues.length > 0) {
    return {
      status: 'fail',
      score: 0,
      maxScore: 20,
      summary: `MTA-STS validation failed (${issues.length} issue${issues.length === 1 ? '' : 's'})`,
      issues,
      recommendations: ['Ensure valid `_mta-sts` TXT `v=STSv1; id=<alnum>` and compliant HTTPS policy document.'],
      recordsChecked: stsRecords,
    };
  }

  if (policyWarn) {
    return {
      status: 'warn',
      score: 16,
      maxScore: 20,
      summary: `MTA-STS TXT valid (id=${id}) with policy in testing mode`,
      issues,
      recommendations,
      recordsChecked: stsRecords,
    };
  }

  return {
    status: 'pass',
    score: 20,
    maxScore: 20,
    summary: `MTA-STS valid (id=${id})${mtaStsPolicy ? ' + enforce policy verified' : ''}`,
    issues,
    recommendations,
    recordsChecked: stsRecords,
  };
}

/**
 * Evaluates full sovereign email DNS deliverability readiness across MX, SPF, DKIM, DMARC, and MTA-STS.
 */
export function evaluateDomainDnsRecords(
  domain: string,
  records: DomainDnsRecordsInput,
): DomainDnsReadinessReport {
  const normalizedDomain = domain.trim().toLowerCase().replace(/\.$/, '');
  if (!normalizedDomain || !FQDN_RE.test(normalizedDomain)) {
    throw new MoxAdapterError('INVALID_DOMAIN', `Invalid domain name '${domain}'`, 400);
  }

  const mx = evaluateMxRecords(records.mx);
  const spf = evaluateSpfRecords(records.spf);
  const dkim = evaluateDkimRecords(records.dkim);
  const dmarc = evaluateDmarcRecords(records.dmarc);
  const mtaSts = evaluateMtaStsRecords(records.mtaSts, records.mtaStsPolicy);

  const checks = { mx, spf, dkim, dmarc, mtaSts };
  const ready = Object.values(checks).every((c) => c.status !== 'fail');
  const score = mx.score + spf.score + dkim.score + dmarc.score + mtaSts.score;

  let grade: DomainDnsReadinessReport['grade'] = 'F';
  if (score >= 95 && ready) grade = 'A+';
  else if (score >= 85 && ready) grade = 'A';
  else if (score >= 75) grade = 'B';
  else if (score >= 60) grade = 'C';
  else if (score >= 40) grade = 'D';

  const tlsRpt =
    records.tlsRpt !== undefined
      ? {
          present: Boolean(records.tlsRpt.trim()),
          valid: /^v=TLSRPTv1;\s*rua=/i.test(records.tlsRpt.trim()),
          record: records.tlsRpt.trim() || undefined,
        }
      : undefined;

  return {
    domain: normalizedDomain,
    ready,
    score,
    grade,
    checks,
    tlsRpt,
    evaluatedAt: new Date().toISOString(),
  };
}
