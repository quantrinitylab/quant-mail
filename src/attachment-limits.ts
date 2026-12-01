/**
 * Outgoing attachment validation and size limits.
 *
 * Attachments arrive base64-encoded; limits are enforced on the decoded byte
 * size so the cap matches what the recipient actually receives.
 */

export const MAX_TOTAL_ATTACHMENT_BYTES = 20 * 1024 * 1024;

export type OutgoingAttachment = {
  filename: string;
  contentType?: string;
  /** Base64-encoded file content. Whitespace (e.g. line wraps) is ignored. */
  content: string;
  /** Declared size; informational only. Limits use the decoded size. */
  size?: number;
  contentId?: string;
  inline?: boolean;
};

export class AttachmentLimitError extends Error {
  readonly code = 'ATTACHMENTS_TOO_LARGE';
  readonly status = 413;
  /** Alias of `status` for handlers that read `statusCode` (e.g. MoxAdapterError). */
  readonly statusCode = 413;
  readonly totalBytes: number;
  readonly limit: number;

  constructor(totalBytes: number, limit = MAX_TOTAL_ATTACHMENT_BYTES) {
    super(`Attachments total ${totalBytes} bytes, exceeding the ${limit}-byte limit`);
    this.name = 'AttachmentLimitError';
    this.totalBytes = totalBytes;
    this.limit = limit;
  }
}

export class InvalidAttachmentError extends Error {
  readonly code = 'INVALID_ATTACHMENT';
  readonly status = 400;
  readonly statusCode = 400;

  constructor(message: string) {
    super(message);
    this.name = 'InvalidAttachmentError';
  }
}

const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/;

/** Returns the base64 content with whitespace removed. */
export function normalizeBase64(content: string): string {
  return content.replace(/\s+/g, '');
}

export function isValidBase64(content: string): boolean {
  const clean = normalizeBase64(content);
  return clean.length % 4 === 0 && BASE64_RE.test(clean);
}

/** Decoded byte length of an attachment, computed from its base64 length. */
export function decodedSize(att: Pick<OutgoingAttachment, 'content'>): number {
  const clean = normalizeBase64(att.content ?? '');
  if (clean.length === 0) return 0;
  const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  return Math.floor((clean.length * 3) / 4) - padding;
}

/**
 * Validates every attachment and the total decoded size.
 * Throws InvalidAttachmentError (code INVALID_ATTACHMENT) for a missing
 * filename or non-base64 content, and AttachmentLimitError when the total
 * exceeds MAX_TOTAL_ATTACHMENT_BYTES.
 */
export function assertAttachmentsWithinLimit(
  atts: OutgoingAttachment[] | undefined,
  limit = MAX_TOTAL_ATTACHMENT_BYTES,
): void {
  if (!atts || atts.length === 0) return;
  let total = 0;
  atts.forEach((att, index) => {
    if (!att || typeof att.filename !== 'string' || att.filename.trim() === '') {
      throw new InvalidAttachmentError(`Attachment ${index} is missing a filename`);
    }
    if (typeof att.content !== 'string' || !isValidBase64(att.content)) {
      throw new InvalidAttachmentError(`Attachment "${att.filename}" content is not valid base64`);
    }
    total += decodedSize(att);
  });
  if (total > limit) {
    throw new AttachmentLimitError(total, limit);
  }
}
