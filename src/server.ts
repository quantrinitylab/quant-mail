import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { pathToFileURL } from 'node:url';
import {
  evaluateDomainDnsRecords,
  InMemoryMoxClient,
  MoxAdapterError,
  verifyMoxWebhookSignature,
  type DomainDnsRecordsInput,
  type MoxClientPort,
} from './mox-adapter.js';
import {
  MultiAccountSyncEngine,
  MultiAccountSyncError,
  type ConnectAccountRequest,
} from './multi-account-sync.js';
import {
  isValidMailCategory,
  isValidMailFolder,
  SmartInboxEngine,
  SmartInboxError,
  type CreateDraftInput,
  type IngestEmailInput,
  type MailCategory,
  type MailFolder,
  type SendMailInput,
} from './smart-inbox.js';
import { renderQuantMailHtml } from './quant-mail-ui.js';

export class QuantMailServerError extends Error {
  readonly code: string;
  readonly statusCode: number;

  constructor(code: string, message: string, statusCode = 400) {
    super(message);
    this.name = 'QuantMailServerError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export interface ApprovalGrant {
  approvalGrantId: string;
  toolName: string;
  ownerId: string;
  approvedBy: string;
  issuedAt: string;
  expiresAt: string;
  singleUse: boolean;
  usedAt: string | null;
  revoked: boolean;
}

export interface IssueApprovalGrantInput {
  toolName: string;
  ownerId: string;
  approvedBy: string;
  ttlMs?: number;
  singleUse?: boolean;
}

export type ApprovalGrantCheckResult =
  | { valid: true; grant: ApprovalGrant }
  | {
      valid: false;
      reason:
        | 'MISSING_GRANT'
        | 'UNKNOWN_GRANT'
        | 'GRANT_REVOKED'
        | 'GRANT_EXPIRED'
        | 'TOOL_MISMATCH'
        | 'OWNER_MISMATCH'
        | 'GRANT_ALREADY_USED';
    };

/**
 * Fail-closed approval grant registry guarding destructive Quanty MCP tools (`mail_send`).
 */
export class ApprovalGrantStore {
  private readonly grants = new Map<string, ApprovalGrant>();
  private readonly now: () => number;

  constructor(options: { now?: () => number } = {}) {
    this.now = options.now ?? (() => Date.now());
  }

  issueGrant(input: IssueApprovalGrantInput): ApprovalGrant {
    if (!input.toolName?.trim()) {
      throw new QuantMailServerError('INVALID_TOOL_NAME', 'toolName is required to issue an approval grant', 400);
    }
    if (!input.ownerId?.trim()) {
      throw new QuantMailServerError('INVALID_OWNER_ID', 'ownerId is required to issue an approval grant', 400);
    }
    if (!input.approvedBy?.trim()) {
      throw new QuantMailServerError('INVALID_APPROVER', 'approvedBy is required to issue an approval grant', 400);
    }

    const nowMs = this.now();
    const ttlMs = input.ttlMs ?? 300_000;
    const grant: ApprovalGrant = {
      approvalGrantId: `apr_${randomUUID()}`,
      toolName: input.toolName.trim(),
      ownerId: input.ownerId.trim(),
      approvedBy: input.approvedBy.trim(),
      issuedAt: new Date(nowMs).toISOString(),
      expiresAt: new Date(nowMs + ttlMs).toISOString(),
      singleUse: input.singleUse ?? true,
      usedAt: null,
      revoked: false,
    };

    this.grants.set(grant.approvalGrantId, grant);
    return { ...grant };
  }

  verifyGrant(
    approvalGrantId: string | null | undefined,
    expectedToolName: string,
    expectedOwnerId?: string,
  ): ApprovalGrantCheckResult {
    const trimmed = approvalGrantId?.trim();
    if (!trimmed) {
      return { valid: false, reason: 'MISSING_GRANT' };
    }

    const grant = this.grants.get(trimmed);
    if (!grant) {
      return { valid: false, reason: 'UNKNOWN_GRANT' };
    }
    if (grant.revoked) {
      return { valid: false, reason: 'GRANT_REVOKED' };
    }
    if (this.now() > Date.parse(grant.expiresAt)) {
      return { valid: false, reason: 'GRANT_EXPIRED' };
    }
    if (grant.toolName !== expectedToolName) {
      return { valid: false, reason: 'TOOL_MISMATCH' };
    }
    if (expectedOwnerId && grant.ownerId !== expectedOwnerId) {
      return { valid: false, reason: 'OWNER_MISMATCH' };
    }
    if (grant.singleUse && grant.usedAt !== null) {
      return { valid: false, reason: 'GRANT_ALREADY_USED' };
    }

    return { valid: true, grant: { ...grant } };
  }

  consumeGrant(approvalGrantId: string): void {
    const grant = this.grants.get(approvalGrantId);
    if (grant && grant.singleUse && grant.usedAt === null) {
      grant.usedAt = new Date(this.now()).toISOString();
    }
  }

  revokeGrant(approvalGrantId: string): boolean {
    const grant = this.grants.get(approvalGrantId);
    if (!grant) return false;
    grant.revoked = true;
    return true;
  }
}

export interface QuantMailServerDeps {
  moxClient?: MoxClientPort;
  accountSync?: MultiAccountSyncEngine;
  inbox?: SmartInboxEngine;
  approvalGrants?: ApprovalGrantStore;
  moxWebhookSecret?: string;
  masterKey?: Buffer | string;
}

export interface QuantMailServerInstance {
  server: Server;
  moxClient: MoxClientPort;
  accountSync: MultiAccountSyncEngine;
  inbox: SmartInboxEngine;
  approvalGrants: ApprovalGrantStore;
  issueApprovalGrant: (input: IssueApprovalGrantInput) => ApprovalGrant;
  listen: (port?: number, host?: string) => Promise<{ port: number; host: string; url: string }>;
  close: () => Promise<void>;
}

const DEFAULT_PORT = 4200;
const MAX_BODY_BYTES = 2_097_152; // 2 MiB (accommodates raw RFC 5322 emails)

function sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'x-powered-by': 'QuantMail/3.0',
  });
  res.write(body);
  res.end();
}

function sendHtml(res: ServerResponse, statusCode: number, html: string): void {
  res.writeHead(statusCode, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'x-powered-by': 'QuantMail/3.0',
  });
  res.write(html);
  res.end();
}

async function readRawBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > MAX_BODY_BYTES) {
      throw new QuantMailServerError('PAYLOAD_TOO_LARGE', 'Request body exceeds 2 MiB limit', 413);
    }
    chunks.push(buf);
  }

  return Buffer.concat(chunks);
}

function parseJsonBuffer<T>(rawBuffer: Buffer): T {
  const text = rawBuffer.toString('utf8').trim();
  if (!text) {
    return {} as T;
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new QuantMailServerError('INVALID_JSON', 'Request body must be valid JSON', 400);
  }
}

export function getQuantMailMcpManifest() {
  return {
    service: 'quant-mail',
    protocolVersion: '2025-03-26',
    natsPrefix: 'quant.mail',
    endpoint: '/mcp',
    invokeEndpoint: '/mcp/invoke',
    tools: [
      {
        name: 'mail_search',
        category: 'read',
        riskLevel: 'read',
        approvalRequired: false,
        requiredScopes: ['mail:read'],
        description:
          'Search QuantMail conversation threads by query text, owner, connected account, Smart Inbox category, focus, or folder.',
        inputSchema: {
          type: 'object',
          properties: {
            ownerId: { type: 'string', description: 'Quant user ID owning the mailbox' },
            accountId: { type: 'string', description: 'Optional connected account filter' },
            category: {
              type: 'string',
              enum: ['PRIMARY', 'SOCIAL', 'PROMOTIONS', 'UPDATES', 'FORUMS'],
            },
            focus: { type: 'string', enum: ['FOCUSED', 'OTHER'] },
            folder: {
              type: 'string',
              enum: ['INBOX', 'SENT', 'DRAFTS', 'SNOOZED', 'ARCHIVE', 'TRASH', 'SPAM', 'SCHEDULED'],
            },
            q: { type: 'string', description: 'Case-insensitive search text across subject, body, and participants' },
          },
        },
      },
      {
        name: 'mail_create_draft',
        category: 'write',
        riskLevel: 'write',
        approvalRequired: false,
        requiredScopes: ['mail:draft:write'],
        description:
          'Create an email draft in QuantMail with dynamic From alias resolution without transmitting externally.',
        inputSchema: {
          type: 'object',
          required: ['ownerId'],
          properties: {
            ownerId: { type: 'string' },
            accountId: { type: 'string' },
            from: { type: 'string' },
            to: { type: 'array', items: { type: 'string' } },
            cc: { type: 'array', items: { type: 'string' } },
            bcc: { type: 'array', items: { type: 'string' } },
            subject: { type: 'string' },
            body: { type: 'string' },
            htmlBody: { type: 'string' },
            inReplyTo: { type: 'string' },
            references: { type: 'array', items: { type: 'string' } },
            threadId: { type: 'string' },
          },
        },
      },
      {
        name: 'mail_send',
        category: 'destructive',
        riskLevel: 'destructive',
        approvalRequired: true,
        requiredScopes: ['mail:send'],
        description:
          'Transmit an outbound email via Mox WebAPI or schedule delivery. Destructive external action: FAILS CLOSED without a verified user approvalGrantId.',
        inputSchema: {
          type: 'object',
          required: ['ownerId', 'to', 'subject', 'body'],
          properties: {
            ownerId: { type: 'string' },
            accountId: { type: 'string' },
            from: { type: 'string' },
            to: { type: 'array', items: { type: 'string' } },
            cc: { type: 'array', items: { type: 'string' } },
            bcc: { type: 'array', items: { type: 'string' } },
            subject: { type: 'string' },
            body: { type: 'string' },
            htmlBody: { type: 'string' },
            inReplyTo: { type: 'string' },
            references: { type: 'array', items: { type: 'string' } },
            draftId: { type: 'string' },
            scheduledAt: { type: 'string' },
            approvalGrantId: { type: 'string' },
          },
        },
      },
    ],
  };
}

interface McpInvokeBody {
  tool?: string;
  toolName?: string;
  arguments?: Record<string, unknown>;
  args?: Record<string, unknown>;
  approvalGrantId?: string;
}

interface DnsCheckBody {
  domain?: string;
  records?: DomainDnsRecordsInput;
}

interface ReassignCategoryBody {
  ownerId?: string;
  category?: MailCategory;
  learnSenderOverride?: boolean;
}

interface SendEmailHttpBody {
  ownerId?: string;
  accountId?: string;
  from?: string;
  to?: string[];
  cc?: string[];
  bcc?: string[];
  subject?: string;
  body?: string;
  htmlBody?: string;
  inReplyTo?: string;
  references?: string[];
  replyToHeaders?: string[];
  draftId?: string;
  scheduledAt?: string;
  approvalGrantId?: string;
}

interface CreateDraftHttpBody {
  ownerId?: string;
  accountId?: string;
  from?: string;
  to?: string[];
  cc?: string[];
  bcc?: string[];
  subject?: string;
  body?: string;
  htmlBody?: string;
  inReplyTo?: string;
  references?: string[];
  replyToHeaders?: string[];
  threadId?: string;
}

export function createQuantMailServer(deps: QuantMailServerDeps = {}): QuantMailServerInstance {
  const moxClient: MoxClientPort = deps.moxClient ?? new InMemoryMoxClient();
  const accountSync = deps.accountSync ?? new MultiAccountSyncEngine({ masterKey: deps.masterKey });
  const inbox = deps.inbox ?? new SmartInboxEngine();
  const approvalGrants = deps.approvalGrants ?? new ApprovalGrantStore();
  const moxWebhookSecret = deps.moxWebhookSecret;

  const resolveOutboundIdentity = (params: {
    ownerId: string;
    accountId?: string;
    from?: string;
    replyToHeaders?: string[];
  }): { accountId: string; from: string } => {
    const ownerAccounts = accountSync.listAccounts(params.ownerId);
    if (ownerAccounts.length > 0) {
      const resolved = accountSync.resolveSenderIdentity({
        ownerId: params.ownerId,
        accountId: params.accountId,
        requestedFrom: params.from,
        replyToHeaders: params.replyToHeaders,
      });
      return {
        accountId: resolved.accountId,
        from: resolved.formattedFrom,
      };
    }

    if (!params.from?.trim()) {
      throw new QuantMailServerError(
        'MISSING_SENDER',
        'Either connect a mail account for ownerId or provide an explicit "from" address',
        400,
      );
    }

    return {
      accountId: params.accountId?.trim() || 'default-mox',
      from: params.from.trim(),
    };
  };

  const mailUiHtml = renderQuantMailHtml();

  const server = createServer(async (req, res) => {
    const method = req.method ?? 'GET';
    const parsedUrl = new URL(req.url ?? '/', 'http://localhost');
    const pathname = parsedUrl.pathname;

    try {
      // GET / — Flagship 4-Pane Outlook-Benchmark Luxury Obsidian Webmail UI
      if ((method === 'GET' || method === 'HEAD') && (pathname === '/' || pathname === '')) {
        if (method === 'HEAD') {
          res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'x-powered-by': 'QuantMail/3.0' });
          res.end();
          return;
        }
        sendHtml(res, 200, mailUiHtml);
        return;
      }

      // GET /health
      if (method === 'GET' && pathname === '/health') {
        const inboxStats = inbox.getStats();
        sendJson(res, 200, {
          status: 'ok',
          service: 'quant-mail',
          version: '0.1.0',
          stats: {
            accounts: accountSync.listAccounts().length,
            ...inboxStats,
          },
          timestamp: new Date().toISOString(),
        });
        return;
      }

      // GET /mcp
      if (method === 'GET' && pathname === '/mcp') {
        sendJson(res, 200, getQuantMailMcpManifest());
        return;
      }

      // POST /mcp/invoke
      if (method === 'POST' && pathname === '/mcp/invoke') {
        const rawBuf = await readRawBody(req);
        const payload = parseJsonBuffer<McpInvokeBody>(rawBuf);
        const toolName = (payload.tool ?? payload.toolName ?? '').trim();
        const args = (payload.arguments ?? payload.args ?? {}) as Record<string, unknown>;

        if (!toolName) {
          throw new QuantMailServerError('MISSING_TOOL', 'Field "tool" is required', 400);
        }

        if (toolName === 'mail_search') {
          const categoryArg = args['category'];
          const folderArg = args['folder'];
          const focusArg = args['focus'];

          if (categoryArg !== undefined && !isValidMailCategory(categoryArg)) {
            throw new QuantMailServerError('INVALID_CATEGORY', `Invalid category '${String(categoryArg)}'`, 400);
          }
          if (folderArg !== undefined && !isValidMailFolder(folderArg)) {
            throw new QuantMailServerError('INVALID_FOLDER', `Invalid folder '${String(folderArg)}'`, 400);
          }
          if (focusArg !== undefined && focusArg !== 'FOCUSED' && focusArg !== 'OTHER') {
            throw new QuantMailServerError('INVALID_FOCUS', `Invalid focus '${String(focusArg)}'`, 400);
          }

          const threads = inbox.listThreads({
            ownerId: typeof args['ownerId'] === 'string' ? args['ownerId'] : undefined,
            accountId: typeof args['accountId'] === 'string' ? args['accountId'] : undefined,
            category: categoryArg as MailCategory | undefined,
            focus: focusArg as 'FOCUSED' | 'OTHER' | undefined,
            folder: folderArg as MailFolder | undefined,
            q: typeof args['q'] === 'string' ? args['q'] : undefined,
          });

          sendJson(res, 200, {
            ok: true,
            tool: 'mail_search',
            riskLevel: 'read',
            result: { threads, total: threads.length },
          });
          return;
        }

        if (toolName === 'mail_create_draft') {
          const ownerId = typeof args['ownerId'] === 'string' ? args['ownerId'].trim() : '';
          if (!ownerId) {
            throw new QuantMailServerError('INVALID_OWNER_ID', 'arguments.ownerId is required', 400);
          }

          const identity = resolveOutboundIdentity({
            ownerId,
            accountId: typeof args['accountId'] === 'string' ? args['accountId'] : undefined,
            from: typeof args['from'] === 'string' ? args['from'] : undefined,
          });

          const draft = inbox.createDraft({
            ownerId,
            accountId: identity.accountId,
            from: identity.from,
            to: Array.isArray(args['to']) ? (args['to'] as string[]) : [],
            cc: Array.isArray(args['cc']) ? (args['cc'] as string[]) : [],
            bcc: Array.isArray(args['bcc']) ? (args['bcc'] as string[]) : [],
            subject: typeof args['subject'] === 'string' ? args['subject'] : '',
            body: typeof args['body'] === 'string' ? args['body'] : '',
            htmlBody: typeof args['htmlBody'] === 'string' ? args['htmlBody'] : undefined,
            inReplyTo: typeof args['inReplyTo'] === 'string' ? args['inReplyTo'] : undefined,
            references: Array.isArray(args['references']) ? (args['references'] as string[]) : undefined,
            threadId: typeof args['threadId'] === 'string' ? args['threadId'] : undefined,
          });

          sendJson(res, 200, {
            ok: true,
            tool: 'mail_create_draft',
            riskLevel: 'write',
            result: { draft },
          });
          return;
        }

        if (toolName === 'mail_send') {
          const ownerId = typeof args['ownerId'] === 'string' ? args['ownerId'].trim() : '';
          const grantId =
            payload.approvalGrantId ??
            (typeof args['approvalGrantId'] === 'string' ? args['approvalGrantId'] : undefined);

          const check = approvalGrants.verifyGrant(grantId, 'mail_send', ownerId || undefined);
          if (!check.valid) {
            const nowMs = Date.now();
            const toList = Array.isArray(args['to']) ? args['to'].map(String) : [];
            sendJson(res, 403, {
              ok: false,
              error: {
                code: 'APPROVAL_REQUIRED',
                reason: check.reason,
                message: `Destructive MCP tool 'mail_send' failed closed (${check.reason}): a valid user approvalGrantId is required.`,
              },
              approvalCard: {
                approvalId: `card_${randomUUID()}`,
                toolName: 'mail_send',
                service: 'quant-mail',
                riskLevel: 'destructive',
                summary: `Send email "${typeof args['subject'] === 'string' ? args['subject'] : '(no subject)'}" to ${toList.join(', ') || '(unspecified)'}`,
                argumentsPreview: {
                  ownerId: ownerId || undefined,
                  to: toList,
                  subject: typeof args['subject'] === 'string' ? args['subject'] : '',
                  scheduledAt: typeof args['scheduledAt'] === 'string' ? args['scheduledAt'] : undefined,
                },
                issuedAt: new Date(nowMs).toISOString(),
                expiresAt: new Date(nowMs + 300_000).toISOString(),
              },
            });
            return;
          }

          if (!ownerId) {
            throw new QuantMailServerError('INVALID_OWNER_ID', 'arguments.ownerId is required', 400);
          }

          const to = Array.isArray(args['to']) ? args['to'].map(String) : [];
          if (to.length === 0) {
            throw new QuantMailServerError('INVALID_RECIPIENTS', 'arguments.to must be a non-empty string array', 400);
          }

          const identity = resolveOutboundIdentity({
            ownerId,
            accountId: typeof args['accountId'] === 'string' ? args['accountId'] : undefined,
            from: typeof args['from'] === 'string' ? args['from'] : undefined,
          });

          const sendInput: SendMailInput = {
            ownerId,
            accountId: identity.accountId,
            from: identity.from,
            to,
            cc: Array.isArray(args['cc']) ? args['cc'].map(String) : undefined,
            bcc: Array.isArray(args['bcc']) ? args['bcc'].map(String) : undefined,
            subject: typeof args['subject'] === 'string' ? args['subject'] : '',
            body: typeof args['body'] === 'string' ? args['body'] : '',
            htmlBody: typeof args['htmlBody'] === 'string' ? args['htmlBody'] : undefined,
            inReplyTo: typeof args['inReplyTo'] === 'string' ? args['inReplyTo'] : undefined,
            references: Array.isArray(args['references']) ? args['references'].map(String) : undefined,
            draftId: typeof args['draftId'] === 'string' ? args['draftId'] : undefined,
            scheduledAt: typeof args['scheduledAt'] === 'string' ? args['scheduledAt'] : undefined,
            approvalGrantId: check.grant.approvalGrantId,
          };

          const result = await inbox.queueOrSendEmail(sendInput, moxClient);
          approvalGrants.consumeGrant(check.grant.approvalGrantId);

          sendJson(res, 200, {
            ok: true,
            tool: 'mail_send',
            riskLevel: 'destructive',
            approvalGrantId: check.grant.approvalGrantId,
            result,
          });
          return;
        }

        sendJson(res, 404, {
          ok: false,
          error: {
            code: 'UNKNOWN_MCP_TOOL',
            message: `Unknown QuantMail MCP tool '${toolName}'`,
          },
        });
        return;
      }

      // POST /v1/accounts
      if (method === 'POST' && pathname === '/v1/accounts') {
        const rawBuf = await readRawBody(req);
        const body = parseJsonBuffer<ConnectAccountRequest>(rawBuf);
        const account = accountSync.connectAccount(body);
        sendJson(res, 201, { account });
        return;
      }

      // GET /v1/accounts
      if (method === 'GET' && pathname === '/v1/accounts') {
        const ownerId = parsedUrl.searchParams.get('ownerId') ?? undefined;
        const accounts = accountSync.listAccounts(ownerId);
        sendJson(res, 200, { accounts, total: accounts.length });
        return;
      }

      // POST /v1/webhooks/mox (strict HMAC-SHA256 verified inbound Mox webhook)
      if (method === 'POST' && pathname === '/v1/webhooks/mox') {
        const rawBuf = await readRawBody(req);
        if (!moxWebhookSecret) {
          sendJson(res, 401, {
            error: {
              code: 'WEBHOOK_SECRET_NOT_CONFIGURED',
              message: 'Mox webhook secret is not configured on this server instance',
            },
          });
          return;
        }

        const sigHeader = req.headers['x-mox-signature'];
        const tsHeader = req.headers['x-mox-timestamp'];
        const signature = Array.isArray(sigHeader) ? sigHeader[0] : sigHeader;
        const timestampSec =
          typeof tsHeader === 'string' && tsHeader.trim() ? Number(tsHeader.trim()) : undefined;

        const verification = verifyMoxWebhookSignature(rawBuf, signature, moxWebhookSecret, {
          timestampSec,
        });
        if (!verification.valid) {
          sendJson(res, 401, {
            error: {
              code: 'INVALID_WEBHOOK_SIGNATURE',
              reason: verification.reason,
              message: 'Mox inbound webhook HMAC-SHA256 signature verification failed',
            },
          });
          return;
        }

        const body = parseJsonBuffer<IngestEmailInput>(rawBuf);
        const ingested = inbox.ingestEmail(body);
        sendJson(res, 201, ingested);
        return;
      }

      // POST /v1/mail/ingest
      if (method === 'POST' && pathname === '/v1/mail/ingest') {
        const rawBuf = await readRawBody(req);
        const sigHeader = req.headers['x-mox-signature'];
        const signature = Array.isArray(sigHeader) ? sigHeader[0] : sigHeader;

        if (signature !== undefined) {
          if (!moxWebhookSecret) {
            sendJson(res, 401, {
              error: {
                code: 'INVALID_WEBHOOK_SIGNATURE',
                message: 'Signature header provided but server has no moxWebhookSecret configured',
              },
            });
            return;
          }
          const verification = verifyMoxWebhookSignature(rawBuf, signature, moxWebhookSecret);
          if (!verification.valid) {
            sendJson(res, 401, {
              error: {
                code: 'INVALID_WEBHOOK_SIGNATURE',
                reason: verification.reason,
                message: 'Inbound webhook HMAC-SHA256 verification failed',
              },
            });
            return;
          }
        }

        const body = parseJsonBuffer<IngestEmailInput>(rawBuf);
        const ingested = inbox.ingestEmail(body);
        sendJson(res, 201, ingested);
        return;
      }

      // GET /v1/mail/threads
      if (method === 'GET' && pathname === '/v1/mail/threads') {
        const ownerId = parsedUrl.searchParams.get('ownerId') ?? undefined;
        const accountId = parsedUrl.searchParams.get('accountId') ?? undefined;
        const categoryParam = parsedUrl.searchParams.get('category') ?? undefined;
        const focusParam = parsedUrl.searchParams.get('focus') ?? undefined;
        const folderParam = parsedUrl.searchParams.get('folder') ?? undefined;
        const q = parsedUrl.searchParams.get('q') ?? undefined;
        const flaggedOnly = parsedUrl.searchParams.get('flaggedOnly') === 'true' ? true : undefined;

        if (categoryParam && !isValidMailCategory(categoryParam)) {
          throw new QuantMailServerError('INVALID_CATEGORY', `Invalid category filter '${categoryParam}'`, 400);
        }
        if (folderParam && !isValidMailFolder(folderParam)) {
          throw new QuantMailServerError('INVALID_FOLDER', `Invalid folder filter '${folderParam}'`, 400);
        }
        if (focusParam && focusParam !== 'FOCUSED' && focusParam !== 'OTHER') {
          throw new QuantMailServerError('INVALID_FOCUS', `Invalid focus filter '${focusParam}'`, 400);
        }

        const threads = inbox.listThreads({
          ownerId,
          accountId,
          category: categoryParam as MailCategory | undefined,
          focus: focusParam as 'FOCUSED' | 'OTHER' | undefined,
          folder: folderParam as MailFolder | undefined,
          q,
          flaggedOnly,
        });

        sendJson(res, 200, { threads, total: threads.length });
        return;
      }

      // GET /v1/mail/threads/:threadId
      const singleThreadMatch = /^\/v1\/mail\/threads\/([^/]+)$/.exec(pathname);
      if (method === 'GET' && singleThreadMatch) {
        const threadId = decodeURIComponent(singleThreadMatch[1] ?? '');
        const ownerId = parsedUrl.searchParams.get('ownerId') ?? undefined;
        const thread = inbox.getThread(threadId, ownerId);
        if (!thread) {
          throw new QuantMailServerError('THREAD_NOT_FOUND', `Thread '${threadId}' not found`, 404);
        }
        sendJson(res, 200, { thread });
        return;
      }

      // PATCH /v1/mail/threads/:threadId (unread, flagged, folder moves)
      if (method === 'PATCH' && singleThreadMatch) {
        const threadId = decodeURIComponent(singleThreadMatch[1] ?? '');
        const rawBuf = await readRawBody(req);
        const body = parseJsonBuffer<{
          ownerId?: string;
          unread?: boolean;
          flagged?: boolean;
          folder?: MailFolder;
        }>(rawBuf);
        if (!body.ownerId?.trim()) {
          throw new QuantMailServerError('INVALID_OWNER_ID', 'ownerId is required', 400);
        }
        const thread = inbox.updateThreadState(body.ownerId.trim(), threadId, {
          unread: body.unread,
          flagged: body.flagged,
          folder: body.folder,
        });
        sendJson(res, 200, { thread });
        return;
      }

      // POST /v1/mail/threads/:threadId/snooze
      const snoozeMatch = /^\/v1\/mail\/threads\/([^/]+)\/snooze$/.exec(pathname);
      if (method === 'POST' && snoozeMatch) {
        const threadId = decodeURIComponent(snoozeMatch[1] ?? '');
        const rawBuf = await readRawBody(req);
        const body = parseJsonBuffer<{ ownerId?: string; snoozeUntil?: string }>(rawBuf);
        if (!body.ownerId?.trim()) {
          throw new QuantMailServerError('INVALID_OWNER_ID', 'ownerId is required', 400);
        }
        if (!body.snoozeUntil?.trim()) {
          throw new QuantMailServerError('INVALID_SNOOZE_TIME', 'snoozeUntil ISO timestamp is required', 400);
        }
        const thread = inbox.snoozeThread(body.ownerId.trim(), threadId, body.snoozeUntil.trim());
        sendJson(res, 200, { thread });
        return;
      }

      // PATCH /v1/mail/threads/:threadId/category
      const categoryMatch = /^\/v1\/mail\/threads\/([^/]+)\/category$/.exec(pathname);
      if (method === 'PATCH' && categoryMatch) {
        const threadId = decodeURIComponent(categoryMatch[1] ?? '');
        const rawBuf = await readRawBody(req);
        const body = parseJsonBuffer<ReassignCategoryBody>(rawBuf);

        if (!body.ownerId?.trim()) {
          throw new QuantMailServerError('INVALID_OWNER_ID', 'ownerId is required', 400);
        }
        if (!isValidMailCategory(body.category)) {
          throw new QuantMailServerError('INVALID_CATEGORY', `Invalid category '${String(body.category)}'`, 400);
        }

        const updated = inbox.reassignThreadCategory(body.ownerId.trim(), threadId, body.category, {
          learnSenderOverride: body.learnSenderOverride,
        });
        sendJson(res, 200, updated);
        return;
      }

      // POST /v1/mail/drafts
      if (method === 'POST' && pathname === '/v1/mail/drafts') {
        const rawBuf = await readRawBody(req);
        const body = parseJsonBuffer<CreateDraftHttpBody>(rawBuf);
        if (!body.ownerId?.trim()) {
          throw new QuantMailServerError('INVALID_OWNER_ID', 'ownerId is required', 400);
        }

        const identity = resolveOutboundIdentity({
          ownerId: body.ownerId.trim(),
          accountId: body.accountId,
          from: body.from,
          replyToHeaders: body.replyToHeaders,
        });

        const draftInput: CreateDraftInput = {
          ownerId: body.ownerId.trim(),
          accountId: identity.accountId,
          from: identity.from,
          to: body.to,
          cc: body.cc,
          bcc: body.bcc,
          subject: body.subject,
          body: body.body,
          htmlBody: body.htmlBody,
          inReplyTo: body.inReplyTo,
          references: body.references,
          threadId: body.threadId,
        };

        const draft = inbox.createDraft(draftInput);
        sendJson(res, 201, { draft });
        return;
      }

      // GET /v1/mail/drafts
      if (method === 'GET' && pathname === '/v1/mail/drafts') {
        const ownerId = parsedUrl.searchParams.get('ownerId') ?? undefined;
        const drafts = inbox.listDrafts(ownerId);
        sendJson(res, 200, { drafts, total: drafts.length });
        return;
      }

      // POST /v1/mail/send
      if (method === 'POST' && pathname === '/v1/mail/send') {
        const rawBuf = await readRawBody(req);
        const body = parseJsonBuffer<SendEmailHttpBody>(rawBuf);
        if (!body.ownerId?.trim()) {
          throw new QuantMailServerError('INVALID_OWNER_ID', 'ownerId is required', 400);
        }
        if (!Array.isArray(body.to) || body.to.length === 0) {
          throw new QuantMailServerError('INVALID_RECIPIENTS', 'At least one "to" recipient is required', 400);
        }

        if (body.approvalGrantId !== undefined) {
          const check = approvalGrants.verifyGrant(body.approvalGrantId, 'mail_send', body.ownerId.trim());
          if (!check.valid) {
            sendJson(res, 403, {
              error: {
                code: 'APPROVAL_REQUIRED',
                reason: check.reason,
                message: `Supplied approvalGrantId is invalid (${check.reason})`,
              },
            });
            return;
          }
        }

        const identity = resolveOutboundIdentity({
          ownerId: body.ownerId.trim(),
          accountId: body.accountId,
          from: body.from,
          replyToHeaders: body.replyToHeaders,
        });

        const result = await inbox.queueOrSendEmail(
          {
            ownerId: body.ownerId.trim(),
            accountId: identity.accountId,
            from: identity.from,
            to: body.to,
            cc: body.cc,
            bcc: body.bcc,
            subject: body.subject ?? '',
            body: body.body ?? '',
            htmlBody: body.htmlBody,
            inReplyTo: body.inReplyTo,
            references: body.references,
            draftId: body.draftId,
            scheduledAt: body.scheduledAt,
            approvalGrantId: body.approvalGrantId,
          },
          moxClient,
        );

        if (body.approvalGrantId) {
          approvalGrants.consumeGrant(body.approvalGrantId);
        }

        sendJson(res, result.status === 'SCHEDULED' ? 202 : 201, result);
        return;
      }

      // POST /v1/domains/dns-check
      if (method === 'POST' && pathname === '/v1/domains/dns-check') {
        const rawBuf = await readRawBody(req);
        const body = parseJsonBuffer<DnsCheckBody>(rawBuf);
        if (!body.domain?.trim()) {
          throw new QuantMailServerError('INVALID_DOMAIN', 'Field "domain" is required', 400);
        }
        const report = evaluateDomainDnsRecords(body.domain, body.records ?? {});
        sendJson(res, 200, report);
        return;
      }

      sendJson(res, 404, {
        error: {
          code: 'NOT_FOUND',
          message: `Route ${method} ${pathname} not found`,
        },
      });
    } catch (error) {
      if (
        error instanceof QuantMailServerError ||
        error instanceof MoxAdapterError ||
        error instanceof MultiAccountSyncError ||
        error instanceof SmartInboxError
      ) {
        sendJson(res, error.statusCode, {
          error: {
            code: error.code,
            message: error.message,
          },
        });
        return;
      }

      sendJson(res, 500, {
        error: {
          code: 'INTERNAL_SERVER_ERROR',
          message: 'An unexpected error occurred in QuantMail server',
        },
      });
    }
  });

  const listen = (port = DEFAULT_PORT, host = '127.0.0.1'): Promise<{ port: number; host: string; url: string }> =>
    new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, () => {
        server.off('error', reject);
        const address = server.address();
        const boundPort = typeof address === 'object' && address ? address.port : port;
        const boundHost = typeof address === 'object' && address ? address.address : host;
        resolve({
          port: boundPort,
          host: boundHost,
          url: `http://${boundHost}:${boundPort}`,
        });
      });
    });

  const close = (): Promise<void> =>
    new Promise((resolve, reject) => {
      server.close((err) => {
        if (err) reject(err);
        else resolve();
      });
    });

  return {
    server,
    moxClient,
    accountSync,
    inbox,
    approvalGrants,
    issueApprovalGrant: (input: IssueApprovalGrantInput) => approvalGrants.issueGrant(input),
    listen,
    close,
  };
}

// Direct CLI entrypoint (`node dist/src/server.js`)
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env['PORT'] ?? DEFAULT_PORT);
  const host = process.env['HOST'] ?? '127.0.0.1';
  const instance = createQuantMailServer({
    moxWebhookSecret: process.env['MOX_WEBHOOK_SECRET'],
    masterKey: process.env['QUANT_MAIL_VAULT_KEY'],
  });
  instance
    .listen(port, host)
    .then(({ url }) => {
      console.log(`[quant-mail] Sovereign Mail Engine listening on ${url}`);
    })
    .catch((err) => {
      console.error('[quant-mail] Failed to start server:', err);
      process.exitCode = 1;
    });
}
