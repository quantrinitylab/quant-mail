import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { parseEmailAddress } from './mox-adapter.js';

export class MultiAccountSyncError extends Error {
  readonly code: string;
  readonly statusCode: number;

  constructor(code: string, message: string, statusCode = 400) {
    super(message);
    this.name = 'MultiAccountSyncError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export type MailProviderType = 'QUANT_MOX' | 'GMAIL_OAUTH' | 'OUTLOOK_GRAPH' | 'CUSTOM_IMAP';

export interface ProviderMetadata {
  readonly provider: MailProviderType;
  readonly displayName: string;
  readonly badgeColor: string;
  readonly protocol: 'mox-webapi' | 'gmail-rest-oauth2' | 'ms-graph-oauth2' | 'imap-smtp';
  readonly cursorField: 'uidValidity' | 'historyId' | 'deltaToken';
}

export const MAIL_PROVIDER_CATALOG: Readonly<Record<MailProviderType, ProviderMetadata>> = {
  QUANT_MOX: {
    provider: 'QUANT_MOX',
    displayName: 'QuantMail Sovereign (Mox)',
    badgeColor: '#FF7A00',
    protocol: 'mox-webapi',
    cursorField: 'uidValidity',
  },
  GMAIL_OAUTH: {
    provider: 'GMAIL_OAUTH',
    displayName: 'Google Gmail (OAuth 2.0)',
    badgeColor: '#EA4335',
    protocol: 'gmail-rest-oauth2',
    cursorField: 'historyId',
  },
  OUTLOOK_GRAPH: {
    provider: 'OUTLOOK_GRAPH',
    displayName: 'Microsoft Outlook (Graph)',
    badgeColor: '#0078D4',
    protocol: 'ms-graph-oauth2',
    cursorField: 'deltaToken',
  },
  CUSTOM_IMAP: {
    provider: 'CUSTOM_IMAP',
    displayName: 'Custom IMAP / SMTP',
    badgeColor: '#6B7280',
    protocol: 'imap-smtp',
    cursorField: 'uidValidity',
  },
} as const;

export interface AccountCredentials {
  /** OAuth 2.0 access token (Gmail / Outlook Graph) */
  accessToken?: string;
  /** OAuth 2.0 refresh token (Gmail / Outlook Graph) */
  refreshToken?: string;
  /** ISO-8601 access token expiry timestamp */
  tokenExpiresAt?: string;
  /** OAuth client identifier / secret if delegated */
  clientId?: string;
  clientSecret?: string;
  /** IMAP / SMTP or Mox WebAPI credentials */
  imapHost?: string;
  imapPort?: number;
  smtpHost?: string;
  smtpPort?: number;
  tls?: boolean;
  username?: string;
  password?: string;
  moxBaseUrl?: string;
  moxApiKey?: string;
}

export interface EncryptedCredentialEnvelope {
  readonly algorithm: 'aes-256-gcm';
  readonly keyId: string;
  /** 12-byte random IV encoded as 24 hex characters */
  readonly ivHex: string;
  /** 16-byte GCM authentication tag encoded as 32 hex characters */
  readonly authTagHex: string;
  /** Base64-encoded AES-256-GCM ciphertext */
  readonly ciphertextB64: string;
  readonly encryptedAt: string;
}

export interface MailAlias {
  email: string;
  displayName?: string;
  isDefault?: boolean;
  verified: boolean;
}

export interface SyncCursor {
  /** Gmail incremental sync cursor (`users.history.list`) */
  historyId?: string;
  /** Microsoft Graph incremental sync cursor (`/messages/delta`) */
  deltaToken?: string;
  /** IMAP / Mox UIDVALIDITY namespace identifier */
  uidValidity?: number;
  /** Highest synced IMAP UID within current `uidValidity` */
  lastUid?: number;
  /** Optional IMAP CONDSTORE HIGHESTMODSEQ */
  modSeq?: string;
  lastSyncedAt?: string;
  syncedMessageCount: number;
  requiresFullResync: boolean;
  syncState: 'IDLE' | 'SYNCING' | 'ERROR';
  lastError?: string | null;
}

export interface RedactedMailAccount {
  accountId: string;
  ownerId: string;
  provider: MailProviderType;
  providerName: string;
  badgeColor: string;
  email: string;
  displayName: string;
  aliases: MailAlias[];
  status: 'CONNECTED' | 'SYNC_ERROR' | 'DISCONNECTED';
  hasCredentials: boolean;
  credentialVault: {
    algorithm: 'aes-256-gcm';
    keyId: string;
    encryptedAt: string;
    fingerprint: string;
  };
  syncCursor: SyncCursor;
  createdAt: string;
  updatedAt: string;
}

export interface ConnectAccountRequest {
  accountId?: string;
  ownerId: string;
  provider: MailProviderType;
  email: string;
  displayName?: string;
  aliases?: Array<{ email: string; displayName?: string; isDefault?: boolean; verified?: boolean }>;
  credentials: AccountCredentials;
  initialCursor?: Partial<Pick<SyncCursor, 'historyId' | 'deltaToken' | 'uidValidity' | 'lastUid' | 'modSeq'>>;
}

export interface SyncCursorPatch {
  historyId?: string;
  deltaToken?: string;
  uidValidity?: number;
  lastUid?: number;
  modSeq?: string;
  syncedDeltaCount?: number;
  syncState?: 'IDLE' | 'SYNCING' | 'ERROR';
  lastError?: string | null;
  syncedAt?: string;
}

export interface ResolveSenderRequest {
  ownerId: string;
  accountId?: string;
  requestedFrom?: string;
  /** Raw recipient headers (`To`, `Cc`, `Delivered-To`) from the message being replied to */
  replyToHeaders?: string[];
}

export interface ResolvedSenderIdentity {
  accountId: string;
  provider: MailProviderType;
  badgeColor: string;
  email: string;
  displayName: string;
  formattedFrom: string;
  matchedBy: 'REQUESTED_ALIAS' | 'REPLY_HEADER_MATCH' | 'ACCOUNT_DEFAULT' | 'PRIMARY_ACCOUNT';
}

interface StoredAccountRecord {
  accountId: string;
  ownerId: string;
  provider: MailProviderType;
  email: string;
  displayName: string;
  aliases: MailAlias[];
  status: 'CONNECTED' | 'SYNC_ERROR' | 'DISCONNECTED';
  encryptedCredentials: EncryptedCredentialEnvelope;
  credentialFingerprint: string;
  syncCursor: SyncCursor;
  createdAt: string;
  updatedAt: string;
}

function resolveMasterKey(masterKey?: Buffer | string): Buffer {
  if (!masterKey) {
    return randomBytes(32);
  }
  if (Buffer.isBuffer(masterKey)) {
    if (masterKey.length !== 32) {
      throw new MultiAccountSyncError(
        'INVALID_VAULT_KEY',
        `AES-256-GCM master key must be exactly 32 bytes (received ${masterKey.length})`,
        500,
      );
    }
    return Buffer.from(masterKey);
  }

  const trimmed = masterKey.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }
  const asBase64 = Buffer.from(trimmed, 'base64');
  if (asBase64.length === 32) {
    return asBase64;
  }

  throw new MultiAccountSyncError(
    'INVALID_VAULT_KEY',
    'AES-256-GCM master key string must be 64 hex chars or 32-byte base64',
    500,
  );
}

/**
 * Real AES-256-GCM credential vault binding every ciphertext with a unique
 * random 12-byte IV, 16-byte GCM authentication tag, and AAD strictly bound to
 * `${accountId}:${ownerId}`.
 */
export class CredentialVault {
  private readonly masterKey: Buffer;
  readonly keyId: string;

  constructor(options: { masterKey?: Buffer | string; keyId?: string } = {}) {
    this.masterKey = resolveMasterKey(options.masterKey);
    this.keyId = options.keyId?.trim() || `kv-${createHash('sha256').update(this.masterKey).digest('hex').slice(0, 12)}`;
  }

  private buildAad(accountId: string, ownerId: string): Buffer {
    if (!accountId.trim() || !ownerId.trim()) {
      throw new MultiAccountSyncError('INVALID_AAD_CONTEXT', 'Both accountId and ownerId are required for AAD binding', 400);
    }
    return Buffer.from(`${accountId}:${ownerId}`, 'utf8');
  }

  encrypt(credentials: AccountCredentials, accountId: string, ownerId: string): EncryptedCredentialEnvelope {
    const iv = randomBytes(12); // Strict 96-bit NIST-recommended GCM IV
    const aad = this.buildAad(accountId, ownerId);
    const cipher = createCipheriv('aes-256-gcm', this.masterKey, iv, { authTagLength: 16 });
    cipher.setAAD(aad);

    const plaintext = Buffer.from(JSON.stringify(credentials), 'utf8');
    const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const authTag = cipher.getAuthTag();

    return {
      algorithm: 'aes-256-gcm',
      keyId: this.keyId,
      ivHex: iv.toString('hex'),
      authTagHex: authTag.toString('hex'),
      ciphertextB64: encrypted.toString('base64'),
      encryptedAt: new Date().toISOString(),
    };
  }

  decrypt(envelope: EncryptedCredentialEnvelope, accountId: string, ownerId: string): AccountCredentials {
    if (envelope.algorithm !== 'aes-256-gcm') {
      throw new MultiAccountSyncError('UNSUPPORTED_CIPHER', `Unsupported vault algorithm '${envelope.algorithm}'`, 500);
    }
    if (!/^[0-9a-fA-F]{24}$/.test(envelope.ivHex)) {
      throw new MultiAccountSyncError('INVALID_IV', 'AES-256-GCM IV must be exactly 12 bytes (24 hex chars)', 500);
    }
    if (!/^[0-9a-fA-F]{32}$/.test(envelope.authTagHex)) {
      throw new MultiAccountSyncError('INVALID_AUTH_TAG', 'AES-256-GCM auth tag must be exactly 16 bytes (32 hex chars)', 500);
    }

    const iv = Buffer.from(envelope.ivHex, 'hex');
    const authTag = Buffer.from(envelope.authTagHex, 'hex');
    const ciphertext = Buffer.from(envelope.ciphertextB64, 'base64');
    const aad = this.buildAad(accountId, ownerId);

    try {
      const decipher = createDecipheriv('aes-256-gcm', this.masterKey, iv, { authTagLength: 16 });
      decipher.setAAD(aad);
      decipher.setAuthTag(authTag);
      const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
      return JSON.parse(decrypted) as AccountCredentials;
    } catch {
      throw new MultiAccountSyncError(
        'CREDENTIAL_DECRYPTION_FAILED',
        'AES-256-GCM credential authentication failed (tampered ciphertext, invalid tag, or mismatched accountId:ownerId AAD)',
        403,
      );
    }
  }
}

function normalizeEmail(input: string): string {
  const parsed = parseEmailAddress(input);
  const email = (parsed?.address ?? input).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new MultiAccountSyncError('INVALID_EMAIL', `Invalid email address '${input}'`, 400);
  }
  return email;
}

function formatFromHeader(displayName: string, email: string): string {
  const cleanName = displayName.replace(/[\r\n"]/g, '').trim();
  if (!cleanName) {
    return email;
  }
  if (/[,;<>]/.test(cleanName)) {
    return `"${cleanName}" <${email}>`;
  }
  return `${cleanName} <${email}>`;
}

function validateProviderCredentials(provider: MailProviderType, credentials: AccountCredentials): void {
  if (!credentials || typeof credentials !== 'object') {
    throw new MultiAccountSyncError('MISSING_CREDENTIALS', 'Account credentials payload is required', 400);
  }

  switch (provider) {
    case 'GMAIL_OAUTH':
    case 'OUTLOOK_GRAPH': {
      if (!credentials.accessToken?.trim() && !credentials.refreshToken?.trim()) {
        throw new MultiAccountSyncError(
          'INVALID_OAUTH_CREDENTIALS',
          `${provider} requires at least an OAuth accessToken or refreshToken`,
          400,
        );
      }
      break;
    }
    case 'CUSTOM_IMAP': {
      if (!credentials.imapHost?.trim() || !credentials.username?.trim() || !credentials.password) {
        throw new MultiAccountSyncError(
          'INVALID_IMAP_CREDENTIALS',
          'CUSTOM_IMAP requires imapHost, username, and password',
          400,
        );
      }
      break;
    }
    case 'QUANT_MOX': {
      if (!credentials.moxApiKey?.trim() && !credentials.password) {
        throw new MultiAccountSyncError(
          'INVALID_MOX_CREDENTIALS',
          'QUANT_MOX requires moxApiKey or password',
          400,
        );
      }
      break;
    }
  }
}

export interface MultiAccountSyncEngineOptions {
  vault?: CredentialVault;
  masterKey?: Buffer | string;
}

/**
 * Multi-Account Unified Mail Sync Engine supporting `QUANT_MOX`, `GMAIL_OAUTH`,
 * `OUTLOOK_GRAPH`, and `CUSTOM_IMAP` with AES-256-GCM AAD-bound credential vaulting,
 * incremental sync cursor tracking, and dynamic `From:` alias resolution.
 */
export class MultiAccountSyncEngine {
  private readonly vault: CredentialVault;
  private readonly accounts = new Map<string, StoredAccountRecord>();

  constructor(options: MultiAccountSyncEngineOptions = {}) {
    this.vault = options.vault ?? new CredentialVault({ masterKey: options.masterKey });
  }

  connectAccount(request: ConnectAccountRequest): RedactedMailAccount {
    const ownerId = request.ownerId?.trim();
    if (!ownerId) {
      throw new MultiAccountSyncError('INVALID_OWNER_ID', 'ownerId is required', 400);
    }

    if (!(request.provider in MAIL_PROVIDER_CATALOG)) {
      throw new MultiAccountSyncError('UNSUPPORTED_PROVIDER', `Unsupported mail provider '${String(request.provider)}'`, 400);
    }

    const email = normalizeEmail(request.email);
    validateProviderCredentials(request.provider, request.credentials);

    const accountId = request.accountId?.trim() || `acc_${randomUUID()}`;
    if (this.accounts.has(accountId)) {
      throw new MultiAccountSyncError('ACCOUNT_EXISTS', `Account '${accountId}' already exists`, 409);
    }

    const displayName = request.displayName?.trim() || email.split('@')[0] || email;
    const aliases: MailAlias[] = [];
    const seenAliases = new Set<string>([email]);

    for (const rawAlias of request.aliases ?? []) {
      const normalizedAlias = normalizeEmail(rawAlias.email);
      if (seenAliases.has(normalizedAlias)) continue;
      seenAliases.add(normalizedAlias);
      aliases.push({
        email: normalizedAlias,
        displayName: rawAlias.displayName?.trim() || displayName,
        isDefault: Boolean(rawAlias.isDefault),
        verified: rawAlias.verified ?? true,
      });
    }

    const encryptedCredentials = this.vault.encrypt(request.credentials, accountId, ownerId);
    // Non-reversible fingerprint of ciphertext + iv so logs/status can track rotation without exposing secrets
    const credentialFingerprint = createHash('sha256')
      .update(`${encryptedCredentials.keyId}:${encryptedCredentials.ivHex}:${encryptedCredentials.authTagHex}`)
      .digest('hex')
      .slice(0, 16);

    const now = new Date().toISOString();
    const record: StoredAccountRecord = {
      accountId,
      ownerId,
      provider: request.provider,
      email,
      displayName,
      aliases,
      status: 'CONNECTED',
      encryptedCredentials,
      credentialFingerprint,
      syncCursor: {
        historyId: request.initialCursor?.historyId,
        deltaToken: request.initialCursor?.deltaToken,
        uidValidity: request.initialCursor?.uidValidity,
        lastUid: request.initialCursor?.lastUid,
        modSeq: request.initialCursor?.modSeq,
        syncedMessageCount: 0,
        requiresFullResync: false,
        syncState: 'IDLE',
        lastError: null,
      },
      createdAt: now,
      updatedAt: now,
    };

    this.accounts.set(accountId, record);
    return this.toRedactedAccount(record);
  }

  /**
   * Returns strictly redacted account metadata (NEVER exposes tokens, passwords, or ciphertext).
   */
  getAccount(accountId: string, ownerId?: string): RedactedMailAccount | null {
    const record = this.accounts.get(accountId);
    if (!record) return null;
    if (ownerId && record.ownerId !== ownerId) {
      return null;
    }
    return this.toRedactedAccount(record);
  }

  /**
   * Lists strictly redacted accounts, optionally filtered by `ownerId`.
   */
  listAccounts(ownerId?: string): RedactedMailAccount[] {
    const results: RedactedMailAccount[] = [];
    for (const record of this.accounts.values()) {
      if (ownerId && record.ownerId !== ownerId) continue;
      results.push(this.toRedactedAccount(record));
    }
    return results;
  }

  /**
   * Privileged internal decryption path for background sync workers.
   * Cryptographically verifies `accountId:ownerId` AAD binding via AES-256-GCM.
   */
  decryptAccountCredentials(accountId: string, ownerId: string): AccountCredentials {
    const record = this.accounts.get(accountId);
    if (!record) {
      throw new MultiAccountSyncError('ACCOUNT_NOT_FOUND', `Account '${accountId}' not found`, 404);
    }
    if (record.ownerId !== ownerId) {
      throw new MultiAccountSyncError('OWNER_MISMATCH', 'Not authorized to decrypt credentials for this account', 403);
    }
    return this.vault.decrypt(record.encryptedCredentials, accountId, ownerId);
  }

  /**
   * Rotates account credentials using a freshly generated 12-byte IV.
   */
  rotateAccountCredentials(accountId: string, ownerId: string, newCredentials: AccountCredentials): RedactedMailAccount {
    const record = this.requireOwnedRecord(accountId, ownerId);
    validateProviderCredentials(record.provider, newCredentials);

    const encryptedCredentials = this.vault.encrypt(newCredentials, accountId, ownerId);
    record.encryptedCredentials = encryptedCredentials;
    record.credentialFingerprint = createHash('sha256')
      .update(`${encryptedCredentials.keyId}:${encryptedCredentials.ivHex}:${encryptedCredentials.authTagHex}`)
      .digest('hex')
      .slice(0, 16);
    record.updatedAt = new Date().toISOString();

    return this.toRedactedAccount(record);
  }

  /**
   * Exposes an immutable copy of the encrypted envelope strictly for vault durability/audit
   * persistence — never included in `RedactedMailAccount` API payloads.
   */
  exportEncryptedEnvelope(accountId: string, ownerId: string): EncryptedCredentialEnvelope {
    const record = this.requireOwnedRecord(accountId, ownerId);
    return { ...record.encryptedCredentials };
  }

  /**
   * Updates incremental sync cursor (`historyId` / `deltaToken` / `uidValidity`) and detects
   * RFC 3501 IMAP `UIDVALIDITY` resets that require a full mailbox resync.
   */
  updateSyncCursor(accountId: string, ownerId: string, patch: SyncCursorPatch): RedactedMailAccount {
    const record = this.requireOwnedRecord(accountId, ownerId);
    const cursor = record.syncCursor;

    let requiresFullResync = cursor.requiresFullResync;
    if (patch.uidValidity !== undefined) {
      if (cursor.uidValidity !== undefined && cursor.uidValidity !== patch.uidValidity) {
        requiresFullResync = true;
        cursor.lastUid = undefined;
      } else {
        requiresFullResync = false;
      }
      cursor.uidValidity = patch.uidValidity;
    }

    if (patch.historyId !== undefined) {
      cursor.historyId = patch.historyId;
      requiresFullResync = false;
    }
    if (patch.deltaToken !== undefined) {
      cursor.deltaToken = patch.deltaToken;
      requiresFullResync = false;
    }
    if (patch.lastUid !== undefined) {
      cursor.lastUid = patch.lastUid;
    }
    if (patch.modSeq !== undefined) {
      cursor.modSeq = patch.modSeq;
    }
    if (patch.syncedDeltaCount !== undefined && patch.syncedDeltaCount > 0) {
      cursor.syncedMessageCount += patch.syncedDeltaCount;
    }

    cursor.requiresFullResync = requiresFullResync;
    cursor.syncState = patch.syncState ?? 'IDLE';
    cursor.lastError = patch.lastError !== undefined ? patch.lastError : null;
    cursor.lastSyncedAt = patch.syncedAt ?? new Date().toISOString();

    record.status = cursor.syncState === 'ERROR' ? 'SYNC_ERROR' : 'CONNECTED';
    record.updatedAt = new Date().toISOString();

    return this.toRedactedAccount(record);
  }

  addAlias(
    accountId: string,
    ownerId: string,
    alias: { email: string; displayName?: string; isDefault?: boolean; verified?: boolean },
  ): RedactedMailAccount {
    const record = this.requireOwnedRecord(accountId, ownerId);
    const normalized = normalizeEmail(alias.email);

    if (alias.isDefault) {
      for (const existing of record.aliases) {
        existing.isDefault = false;
      }
    }

    const existing = record.aliases.find((a) => a.email === normalized);
    if (existing) {
      existing.displayName = alias.displayName?.trim() || existing.displayName;
      existing.isDefault = alias.isDefault ?? existing.isDefault;
      existing.verified = alias.verified ?? existing.verified;
    } else if (normalized !== record.email) {
      record.aliases.push({
        email: normalized,
        displayName: alias.displayName?.trim() || record.displayName,
        isDefault: Boolean(alias.isDefault),
        verified: alias.verified ?? true,
      });
    }

    record.updatedAt = new Date().toISOString();
    return this.toRedactedAccount(record);
  }

  /**
   * Dynamically resolves the correct `From:` sender identity and verified alias for outbound
   * mail or replies while preventing unauthorized sender spoofing across accounts/owners.
   */
  resolveSenderIdentity(request: ResolveSenderRequest): ResolvedSenderIdentity {
    const ownerAccounts = [...this.accounts.values()].filter((acc) => acc.ownerId === request.ownerId);
    if (ownerAccounts.length === 0) {
      throw new MultiAccountSyncError(
        'NO_CONNECTED_ACCOUNTS',
        `Owner '${request.ownerId}' has no connected mail accounts`,
        404,
      );
    }

    const scopedAccounts = request.accountId
      ? ownerAccounts.filter((acc) => acc.accountId === request.accountId)
      : ownerAccounts;

    if (request.accountId && scopedAccounts.length === 0) {
      throw new MultiAccountSyncError(
        'ACCOUNT_NOT_FOUND',
        `Account '${request.accountId}' not found for owner '${request.ownerId}'`,
        404,
      );
    }

    const buildIdentity = (
      account: StoredAccountRecord,
      email: string,
      displayName: string,
      matchedBy: ResolvedSenderIdentity['matchedBy'],
    ): ResolvedSenderIdentity => {
      const meta = MAIL_PROVIDER_CATALOG[account.provider];
      return {
        accountId: account.accountId,
        provider: account.provider,
        badgeColor: meta.badgeColor,
        email,
        displayName,
        formattedFrom: formatFromHeader(displayName, email),
        matchedBy,
      };
    };

    // 1. Explicit requestedFrom MUST belong to the owner (verified alias or primary address)
    if (request.requestedFrom?.trim()) {
      const requestedEmail = normalizeEmail(request.requestedFrom);
      for (const account of scopedAccounts) {
        if (account.email === requestedEmail) {
          return buildIdentity(account, account.email, account.displayName, 'REQUESTED_ALIAS');
        }
        const matchedAlias = account.aliases.find((a) => a.email === requestedEmail && a.verified);
        if (matchedAlias) {
          return buildIdentity(
            account,
            matchedAlias.email,
            matchedAlias.displayName ?? account.displayName,
            'REQUESTED_ALIAS',
          );
        }
      }
      throw new MultiAccountSyncError(
        'UNAUTHORIZED_FROM_ALIAS',
        `Sender address '${requestedEmail}' is not a verified address or alias owned by '${request.ownerId}'`,
        403,
      );
    }

    // 2. Dynamic reply alias matching from inbound To / Cc / Delivered-To headers
    if (request.replyToHeaders && request.replyToHeaders.length > 0) {
      const candidateRecipients = new Set<string>();
      for (const rawHeader of request.replyToHeaders) {
        for (const token of rawHeader.split(',')) {
          const parsed = parseEmailAddress(token);
          if (parsed?.address) {
            candidateRecipients.add(parsed.address.toLowerCase());
          }
        }
      }

      for (const account of scopedAccounts) {
        for (const alias of account.aliases) {
          if (alias.verified && candidateRecipients.has(alias.email)) {
            return buildIdentity(
              account,
              alias.email,
              alias.displayName ?? account.displayName,
              'REPLY_HEADER_MATCH',
            );
          }
        }
        if (candidateRecipients.has(account.email)) {
          return buildIdentity(account, account.email, account.displayName, 'REPLY_HEADER_MATCH');
        }
      }
    }

    // 3. Account default alias or primary QUANT_MOX account fallback
    const chosenAccount =
      scopedAccounts.find((a) => a.provider === 'QUANT_MOX') ?? scopedAccounts[0]!;
    const defaultAlias = chosenAccount.aliases.find((a) => a.isDefault && a.verified);
    if (defaultAlias) {
      return buildIdentity(
        chosenAccount,
        defaultAlias.email,
        defaultAlias.displayName ?? chosenAccount.displayName,
        'ACCOUNT_DEFAULT',
      );
    }

    return buildIdentity(
      chosenAccount,
      chosenAccount.email,
      chosenAccount.displayName,
      request.accountId ? 'ACCOUNT_DEFAULT' : 'PRIMARY_ACCOUNT',
    );
  }

  private requireOwnedRecord(accountId: string, ownerId: string): StoredAccountRecord {
    const record = this.accounts.get(accountId);
    if (!record) {
      throw new MultiAccountSyncError('ACCOUNT_NOT_FOUND', `Account '${accountId}' not found`, 404);
    }
    if (record.ownerId !== ownerId) {
      throw new MultiAccountSyncError('OWNER_MISMATCH', `Account '${accountId}' does not belong to owner '${ownerId}'`, 403);
    }
    return record;
  }

  private toRedactedAccount(record: StoredAccountRecord): RedactedMailAccount {
    const meta = MAIL_PROVIDER_CATALOG[record.provider];
    return {
      accountId: record.accountId,
      ownerId: record.ownerId,
      provider: record.provider,
      providerName: meta.displayName,
      badgeColor: meta.badgeColor,
      email: record.email,
      displayName: record.displayName,
      aliases: record.aliases.map((a) => ({ ...a })),
      status: record.status,
      hasCredentials: true,
      credentialVault: {
        algorithm: record.encryptedCredentials.algorithm,
        keyId: record.encryptedCredentials.keyId,
        encryptedAt: record.encryptedCredentials.encryptedAt,
        fingerprint: record.credentialFingerprint,
      },
      syncCursor: { ...record.syncCursor },
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };
  }
}
