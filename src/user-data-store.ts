import { randomBytes, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export type UserDataErrorCode = 'LABEL_EXISTS' | 'INVALID_PREFS' | 'INVALID_INPUT' | 'NOT_FOUND';

export class UserDataError extends Error {
  readonly code: UserDataErrorCode;
  readonly status: number;

  constructor(code: UserDataErrorCode, status: number, message: string) {
    super(message);
    this.name = 'UserDataError';
    this.code = code;
    this.status = status;
  }
}

const invalid = (message: string): UserDataError => new UserDataError('INVALID_INPUT', 400, message);
const notFound = (what: string): UserDataError => new UserDataError('NOT_FOUND', 404, `${what} not found`);

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export interface UserDataStoreOptions {
  /** SQLite file path. Omit (or pass ':memory:') for an in-memory database. */
  dbPath?: string;
  /** Clock override, mainly for tests. */
  now?: () => Date;
}

export interface Label {
  id: string;
  ownerId: string;
  name: string;
  color: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ViewFilters {
  q?: string;
  folder?: string;
  label?: string;
  from?: string;
  unread?: boolean;
  hasAttachment?: boolean;
}

export interface SavedView {
  id: string;
  ownerId: string;
  name: string;
  icon: string | null;
  filters: ViewFilters;
  createdAt: string;
  updatedAt: string;
}

export type Theme = 'system' | 'light' | 'dark';

export interface UserPrefs {
  theme: Theme;
  highContrast: boolean;
  language: string;
  hideSignatures: boolean;
  sidebarHidden: boolean;
  /** `true`/`false` toggles the default set; a list picks specific actions. */
  hoverActions: boolean | string[];
  /** Each side is one action, or an ordered list of up to 2 (mobile full/partial swipe). */
  swipeActions: { left: string | string[]; right: string | string[] };
  undoSendSeconds: number;
  notifications: Record<string, unknown>;
  /** `true`/`false` toggles keyboard shortcuts; an object maps action -> key binding. */
  shortcuts: boolean | Record<string, string>;
}

const ACTION_NAME = /^[A-Za-z][A-Za-z0-9_-]{0,49}$/;

function isActionList(v: unknown, max: number): v is string[] {
  return Array.isArray(v) && v.length <= max && v.every((a) => typeof a === 'string' && ACTION_NAME.test(a));
}

function isSwipeSide(v: unknown): boolean {
  return (typeof v === 'string' && v.length <= 50) || isActionList(v, 2);
}

export const DEFAULT_PREFS: Readonly<UserPrefs> = Object.freeze({
  theme: 'system',
  highContrast: false,
  language: 'en',
  hideSignatures: false,
  sidebarHidden: false,
  hoverActions: true,
  swipeActions: { left: 'archive', right: 'markRead' },
  undoSendSeconds: 5,
  notifications: { push: true, desktop: true, sound: false },
  shortcuts: true,
});

export interface BlockedSender {
  email: string;
  createdAt: string;
}

export interface Feedback {
  id: string;
  ownerId: string;
  kind: string;
  message: string;
  rating: number | null;
  createdAt: string;
}

export interface Announcement {
  id: string;
  title: string;
  body: string;
  publishedAt: string;
  seen: boolean;
}

export type DevicePlatform = 'ios' | 'android' | 'web';

export interface PushDevice {
  id: string;
  ownerId: string;
  token: string;
  platform: DevicePlatform;
  createdAt: string;
  updatedAt: string;
}

export interface Referral {
  code: string;
  invitedCount: number;
  createdAt: string;
}

export type SupportSender = 'user' | 'agent';

export interface SupportMessage {
  id: string;
  ownerId: string;
  body: string;
  from: SupportSender;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Schema
// ---------------------------------------------------------------------------

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS ud_labels (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,
  color TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (owner_id, name_key)
);
CREATE TABLE IF NOT EXISTS ud_views (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  name TEXT NOT NULL,
  icon TEXT,
  filters_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ud_views_owner ON ud_views (owner_id);
CREATE TABLE IF NOT EXISTS ud_prefs (
  owner_id TEXT PRIMARY KEY,
  prefs_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS ud_blocked_senders (
  owner_id TEXT NOT NULL,
  email TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (owner_id, email)
);
CREATE TABLE IF NOT EXISTS ud_feedback (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  message TEXT NOT NULL,
  rating INTEGER,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS ud_revoked_tokens (
  jti TEXT PRIMARY KEY,
  expires_at TEXT NOT NULL,
  revoked_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ud_revoked_tokens_expiry ON ud_revoked_tokens (expires_at);
CREATE TABLE IF NOT EXISTS ud_announcements (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  published_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS ud_announcement_seen (
  owner_id TEXT NOT NULL,
  announcement_id TEXT NOT NULL REFERENCES ud_announcements (id) ON DELETE CASCADE,
  seen_at TEXT NOT NULL,
  PRIMARY KEY (owner_id, announcement_id)
);
CREATE TABLE IF NOT EXISTS ud_push_devices (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  token TEXT NOT NULL UNIQUE,
  platform TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ud_push_devices_owner ON ud_push_devices (owner_id);
CREATE TABLE IF NOT EXISTS ud_referrals (
  owner_id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS ud_referral_invites (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  invitee_email TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (owner_id, invitee_email)
);
CREATE TABLE IF NOT EXISTS ud_support_messages (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  body TEXT NOT NULL,
  sender TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ud_support_messages_owner ON ud_support_messages (owner_id);
`;

// ---------------------------------------------------------------------------
// Validation helpers
// ---------------------------------------------------------------------------

type Row = Record<string, unknown>;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

function requireText(value: unknown, field: string, max: number): string {
  if (typeof value !== 'string') throw invalid(`${field} must be a string`);
  const trimmed = value.trim();
  if (trimmed.length === 0) throw invalid(`${field} must not be empty`);
  if (trimmed.length > max) throw invalid(`${field} must be at most ${max} characters`);
  return trimmed;
}

function optionalText(value: unknown, field: string, max: number): string | null {
  if (value === undefined || value === null) return null;
  return requireText(value, field, max);
}

function requireOwner(ownerId: unknown): string {
  if (typeof ownerId !== 'string' || ownerId.length === 0) throw invalid('ownerId is required');
  return ownerId;
}

function normalizeEmail(value: unknown, field = 'email'): string {
  const email = requireText(value, field, 320).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+$/.test(email)) throw invalid(`${field} is not a valid email address`);
  return email;
}

function toIso(value: unknown, field: string): string {
  const date = value instanceof Date ? value : typeof value === 'string' || typeof value === 'number' ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) throw invalid(`${field} must be a valid date`);
  return date.toISOString();
}

const VIEW_FILTER_TYPES: Record<keyof ViewFilters, 'string' | 'boolean'> = {
  q: 'string',
  folder: 'string',
  label: 'string',
  from: 'string',
  unread: 'boolean',
  hasAttachment: 'boolean',
};

function validateFilters(value: unknown): ViewFilters {
  if (!isPlainObject(value)) throw invalid('filters must be an object');
  const out: Record<string, string | boolean> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (raw === undefined) continue;
    const expected = VIEW_FILTER_TYPES[key as keyof ViewFilters];
    if (!expected) throw invalid(`unknown filter: ${key}`);
    if (typeof raw !== expected) throw invalid(`filter ${key} must be a ${expected}`);
    if (expected === 'string' && (raw as string).length > 500) throw invalid(`filter ${key} is too long`);
    out[key] = raw as string | boolean;
  }
  return out as ViewFilters;
}

const PREF_VALIDATORS: Record<keyof UserPrefs, (value: unknown) => boolean> = {
  theme: (v) => v === 'system' || v === 'light' || v === 'dark',
  highContrast: (v) => typeof v === 'boolean',
  language: (v) => typeof v === 'string' && v.trim().length > 0 && v.length <= 35,
  hideSignatures: (v) => typeof v === 'boolean',
  sidebarHidden: (v) => typeof v === 'boolean',
  hoverActions: (v) => typeof v === 'boolean' || isActionList(v, 8),
  swipeActions: (v) =>
    isPlainObject(v) &&
    Object.keys(v).every((k) => k === 'left' || k === 'right') &&
    isSwipeSide(v.left) &&
    isSwipeSide(v.right),
  undoSendSeconds: (v) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 30,
  notifications: (v) => isPlainObject(v),
  shortcuts: (v) =>
    typeof v === 'boolean' ||
    (isPlainObject(v) &&
      Object.keys(v).length <= 100 &&
      Object.entries(v).every(([k, b]) => k.length <= 50 && typeof b === 'string' && b.length <= 30)),
};

function cloneDefaults(): UserPrefs {
  return structuredClone(DEFAULT_PREFS) as UserPrefs;
}

const REFERRAL_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 symbols, no 0/O/1/I

function generateReferralCode(): string {
  const bytes = randomBytes(8);
  let code = '';
  for (const byte of bytes) code += REFERRAL_ALPHABET[byte & 31];
  return code;
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Error && /UNIQUE constraint failed/i.test(error.message);
}

// Row readers -------------------------------------------------------------

function str(row: Row, key: string): string {
  const value = row[key];
  if (typeof value !== 'string') throw new Error(`user-data-store: column ${key} is not text`);
  return value;
}

function strOrNull(row: Row, key: string): string | null {
  const value = row[key];
  return typeof value === 'string' ? value : null;
}

function num(row: Row, key: string): number {
  const value = row[key];
  if (typeof value === 'number') return value;
  if (typeof value === 'bigint') return Number(value);
  throw new Error(`user-data-store: column ${key} is not numeric`);
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export class UserDataStore {
  private readonly db: DatabaseSync;
  private readonly clock: () => Date;

  constructor(options: UserDataStoreOptions = {}) {
    this.db = new DatabaseSync(options.dbPath ?? ':memory:');
    this.clock = options.now ?? (() => new Date());
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec(SCHEMA_SQL);
  }

  close(): void {
    this.db.close();
  }

  private nowIso(): string {
    return this.clock().toISOString();
  }

  // ---- Labels -------------------------------------------------------------

  listLabels(ownerId: string): Label[] {
    requireOwner(ownerId);
    const rows = this.db
      .prepare('SELECT * FROM ud_labels WHERE owner_id = ? ORDER BY name_key, rowid')
      .all(ownerId) as Row[];
    return rows.map(toLabel);
  }

  createLabel(ownerId: string, input: { name: string; color?: string | null }): Label {
    requireOwner(ownerId);
    if (!isPlainObject(input)) throw invalid('label input must be an object');
    const name = requireText(input.name, 'name', 100);
    const color = optionalText(input.color, 'color', 64);
    const key = name.toLowerCase();
    this.assertLabelNameFree(ownerId, key, null);
    const id = randomUUID();
    const now = this.nowIso();
    try {
      this.db
        .prepare(
          'INSERT INTO ud_labels (id, owner_id, name, name_key, color, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        )
        .run(id, ownerId, name, key, color, now, now);
    } catch (error) {
      if (isUniqueViolation(error)) throw labelExists(name);
      throw error;
    }
    return { id, ownerId, name, color, createdAt: now, updatedAt: now };
  }

  updateLabel(ownerId: string, id: string, patch: { name?: string; color?: string | null }): Label {
    requireOwner(ownerId);
    if (!isPlainObject(patch)) throw invalid('label patch must be an object');
    const row = this.db.prepare('SELECT * FROM ud_labels WHERE id = ? AND owner_id = ?').get(id, ownerId) as
      | Row
      | undefined;
    if (!row) throw notFound('label');
    const current = toLabel(row);
    const name = patch.name === undefined ? current.name : requireText(patch.name, 'name', 100);
    const color = patch.color === undefined ? current.color : optionalText(patch.color, 'color', 64);
    const key = name.toLowerCase();
    this.assertLabelNameFree(ownerId, key, id);
    const now = this.nowIso();
    try {
      this.db
        .prepare('UPDATE ud_labels SET name = ?, name_key = ?, color = ?, updated_at = ? WHERE id = ? AND owner_id = ?')
        .run(name, key, color, now, id, ownerId);
    } catch (error) {
      if (isUniqueViolation(error)) throw labelExists(name);
      throw error;
    }
    return { ...current, name, color, updatedAt: now };
  }

  deleteLabel(ownerId: string, id: string): boolean {
    requireOwner(ownerId);
    const result = this.db.prepare('DELETE FROM ud_labels WHERE id = ? AND owner_id = ?').run(id, ownerId);
    return Number(result.changes) > 0;
  }

  private assertLabelNameFree(ownerId: string, key: string, exceptId: string | null): void {
    const clash = this.db
      .prepare('SELECT id, name FROM ud_labels WHERE owner_id = ? AND name_key = ? AND id IS NOT ?')
      .get(ownerId, key, exceptId) as Row | undefined;
    if (clash) throw labelExists(str(clash, 'name'));
  }

  // ---- Saved views --------------------------------------------------------

  listViews(ownerId: string): SavedView[] {
    requireOwner(ownerId);
    const rows = this.db.prepare('SELECT * FROM ud_views WHERE owner_id = ? ORDER BY rowid').all(ownerId) as Row[];
    return rows.map(toView);
  }

  createView(ownerId: string, input: { name: string; icon?: string | null; filters: ViewFilters }): SavedView {
    requireOwner(ownerId);
    if (!isPlainObject(input)) throw invalid('view input must be an object');
    const name = requireText(input.name, 'name', 100);
    const icon = optionalText(input.icon, 'icon', 64);
    const filters = validateFilters(input.filters);
    const id = randomUUID();
    const now = this.nowIso();
    this.db
      .prepare(
        'INSERT INTO ud_views (id, owner_id, name, icon, filters_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run(id, ownerId, name, icon, JSON.stringify(filters), now, now);
    return { id, ownerId, name, icon, filters, createdAt: now, updatedAt: now };
  }

  updateView(
    ownerId: string,
    id: string,
    patch: { name?: string; icon?: string | null; filters?: ViewFilters },
  ): SavedView {
    requireOwner(ownerId);
    if (!isPlainObject(patch)) throw invalid('view patch must be an object');
    const row = this.db.prepare('SELECT * FROM ud_views WHERE id = ? AND owner_id = ?').get(id, ownerId) as
      | Row
      | undefined;
    if (!row) throw notFound('view');
    const current = toView(row);
    const name = patch.name === undefined ? current.name : requireText(patch.name, 'name', 100);
    const icon = patch.icon === undefined ? current.icon : optionalText(patch.icon, 'icon', 64);
    const filters = patch.filters === undefined ? current.filters : validateFilters(patch.filters);
    const now = this.nowIso();
    this.db
      .prepare('UPDATE ud_views SET name = ?, icon = ?, filters_json = ?, updated_at = ? WHERE id = ? AND owner_id = ?')
      .run(name, icon, JSON.stringify(filters), now, id, ownerId);
    return { ...current, name, icon, filters, updatedAt: now };
  }

  deleteView(ownerId: string, id: string): boolean {
    requireOwner(ownerId);
    const result = this.db.prepare('DELETE FROM ud_views WHERE id = ? AND owner_id = ?').run(id, ownerId);
    return Number(result.changes) > 0;
  }

  // ---- Preferences --------------------------------------------------------

  getPrefs(ownerId: string): UserPrefs {
    requireOwner(ownerId);
    const prefs = cloneDefaults();
    const row = this.db.prepare('SELECT prefs_json FROM ud_prefs WHERE owner_id = ?').get(ownerId) as Row | undefined;
    if (!row) return prefs;
    let stored: unknown;
    try {
      stored = JSON.parse(str(row, 'prefs_json'));
    } catch {
      return prefs;
    }
    if (!isPlainObject(stored)) return prefs;
    const target = prefs as unknown as Record<string, unknown>;
    for (const [key, value] of Object.entries(stored)) {
      const validate = PREF_VALIDATORS[key as keyof UserPrefs];
      // Ignore keys dropped from the schema or values that no longer validate.
      if (validate && validate(value)) target[key] = value;
    }
    return prefs;
  }

  /** Shallow-merges `partial` over the stored prefs. Nested objects are replaced, not merged. */
  putPrefs(ownerId: string, partial: Partial<UserPrefs>): UserPrefs {
    requireOwner(ownerId);
    if (!isPlainObject(partial)) throw new UserDataError('INVALID_PREFS', 400, 'prefs must be an object');
    for (const [key, value] of Object.entries(partial)) {
      const validate = PREF_VALIDATORS[key as keyof UserPrefs];
      if (!validate) throw new UserDataError('INVALID_PREFS', 400, `unknown preference: ${key}`);
      if (!validate(value)) throw new UserDataError('INVALID_PREFS', 400, `invalid value for preference: ${key}`);
    }
    const merged = { ...this.getPrefs(ownerId), ...structuredClone(partial) } as UserPrefs;
    this.db
      .prepare(
        `INSERT INTO ud_prefs (owner_id, prefs_json, updated_at) VALUES (?, ?, ?)
         ON CONFLICT (owner_id) DO UPDATE SET prefs_json = excluded.prefs_json, updated_at = excluded.updated_at`,
      )
      .run(ownerId, JSON.stringify(merged), this.nowIso());
    return merged;
  }

  // ---- Blocked senders ----------------------------------------------------

  listBlockedSenders(ownerId: string): BlockedSender[] {
    requireOwner(ownerId);
    const rows = this.db
      .prepare('SELECT email, created_at FROM ud_blocked_senders WHERE owner_id = ? ORDER BY email')
      .all(ownerId) as Row[];
    return rows.map((r) => ({ email: str(r, 'email'), createdAt: str(r, 'created_at') }));
  }

  /** Idempotent: blocking an already-blocked sender returns the existing entry. */
  addBlockedSender(ownerId: string, email: string): BlockedSender {
    requireOwner(ownerId);
    const normalized = normalizeEmail(email);
    this.db
      .prepare('INSERT OR IGNORE INTO ud_blocked_senders (owner_id, email, created_at) VALUES (?, ?, ?)')
      .run(ownerId, normalized, this.nowIso());
    const row = this.db
      .prepare('SELECT email, created_at FROM ud_blocked_senders WHERE owner_id = ? AND email = ?')
      .get(ownerId, normalized) as Row;
    return { email: str(row, 'email'), createdAt: str(row, 'created_at') };
  }

  removeBlockedSender(ownerId: string, email: string): boolean {
    requireOwner(ownerId);
    const normalized = normalizeEmail(email);
    const result = this.db
      .prepare('DELETE FROM ud_blocked_senders WHERE owner_id = ? AND email = ?')
      .run(ownerId, normalized);
    return Number(result.changes) > 0;
  }

  isBlocked(ownerId: string, email: string): boolean {
    requireOwner(ownerId);
    if (typeof email !== 'string') return false;
    const normalized = email.trim().toLowerCase();
    if (!normalized) return false;
    const row = this.db
      .prepare('SELECT 1 AS hit FROM ud_blocked_senders WHERE owner_id = ? AND email = ?')
      .get(ownerId, normalized);
    return row !== undefined;
  }

  // ---- Feedback -----------------------------------------------------------

  addFeedback(ownerId: string, input: { kind: string; message: string; rating?: number | null }): Feedback {
    requireOwner(ownerId);
    if (!isPlainObject(input)) throw invalid('feedback input must be an object');
    const kind = requireText(input.kind, 'kind', 50);
    const message = requireText(input.message, 'message', 5000);
    let rating: number | null = null;
    if (input.rating !== undefined && input.rating !== null) {
      if (typeof input.rating !== 'number' || !Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) {
        throw invalid('rating must be an integer from 1 to 5');
      }
      rating = input.rating;
    }
    const id = randomUUID();
    const now = this.nowIso();
    this.db
      .prepare('INSERT INTO ud_feedback (id, owner_id, kind, message, rating, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, ownerId, kind, message, rating, now);
    return { id, ownerId, kind, message, rating, createdAt: now };
  }

  listFeedback(ownerId: string): Feedback[] {
    requireOwner(ownerId);
    const rows = this.db.prepare('SELECT * FROM ud_feedback WHERE owner_id = ? ORDER BY rowid').all(ownerId) as Row[];
    return rows.map((r) => ({
      id: str(r, 'id'),
      ownerId: str(r, 'owner_id'),
      kind: str(r, 'kind'),
      message: str(r, 'message'),
      rating: r.rating === null ? null : num(r, 'rating'),
      createdAt: str(r, 'created_at'),
    }));
  }

  // ---- Token denylist -----------------------------------------------------

  /** Revokes a token id until `expiresAt`. Re-revoking keeps the later expiry. */
  revokeToken(jti: string, expiresAt: Date | string | number): void {
    const id = requireText(jti, 'jti', 512);
    const expiry = toIso(expiresAt, 'expiresAt');
    this.db
      .prepare(
        `INSERT INTO ud_revoked_tokens (jti, expires_at, revoked_at) VALUES (?, ?, ?)
         ON CONFLICT (jti) DO UPDATE SET expires_at = max(expires_at, excluded.expires_at)`,
      )
      .run(id, expiry, this.nowIso());
  }

  /** True while the jti is on the denylist (until pruned), regardless of expiry. Fails closed. */
  isTokenRevoked(jti: string): boolean {
    if (typeof jti !== 'string' || jti.length === 0) return false;
    return this.db.prepare('SELECT 1 AS hit FROM ud_revoked_tokens WHERE jti = ?').get(jti) !== undefined;
  }

  /** Removes denylist entries whose token has already expired. Returns the number removed. */
  pruneExpired(): number {
    const result = this.db.prepare('DELETE FROM ud_revoked_tokens WHERE expires_at <= ?').run(this.nowIso());
    return Number(result.changes);
  }

  // ---- Announcements ------------------------------------------------------

  createAnnouncement(input: { title: string; body: string; publishedAt?: Date | string }): Announcement {
    if (!isPlainObject(input)) throw invalid('announcement input must be an object');
    const title = requireText(input.title, 'title', 200);
    const body = requireText(input.body, 'body', 10_000);
    const now = this.nowIso();
    const publishedAt = input.publishedAt === undefined ? now : toIso(input.publishedAt, 'publishedAt');
    const id = randomUUID();
    this.db
      .prepare('INSERT INTO ud_announcements (id, title, body, published_at, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, title, body, publishedAt, now);
    return { id, title, body, publishedAt, seen: false };
  }

  /** Published announcements (publishedAt <= now), newest first, with a per-owner seen flag. */
  listAnnouncements(ownerId: string): Announcement[] {
    requireOwner(ownerId);
    const rows = this.db
      .prepare(
        `SELECT a.id, a.title, a.body, a.published_at, s.seen_at
         FROM ud_announcements a
         LEFT JOIN ud_announcement_seen s ON s.announcement_id = a.id AND s.owner_id = ?
         WHERE a.published_at <= ?
         ORDER BY a.published_at DESC, a.rowid DESC`,
      )
      .all(ownerId, this.nowIso()) as Row[];
    return rows.map((r) => ({
      id: str(r, 'id'),
      title: str(r, 'title'),
      body: str(r, 'body'),
      publishedAt: str(r, 'published_at'),
      seen: strOrNull(r, 'seen_at') !== null,
    }));
  }

  markAnnouncementSeen(ownerId: string, announcementId: string): void {
    requireOwner(ownerId);
    const exists = this.db.prepare('SELECT 1 AS hit FROM ud_announcements WHERE id = ?').get(announcementId);
    if (!exists) throw notFound('announcement');
    this.db
      .prepare('INSERT OR IGNORE INTO ud_announcement_seen (owner_id, announcement_id, seen_at) VALUES (?, ?, ?)')
      .run(ownerId, announcementId, this.nowIso());
  }

  // ---- Push devices -------------------------------------------------------

  /** Upserts by token. A token re-registered by another owner moves to that owner. */
  registerDevice(ownerId: string, input: { token: string; platform: DevicePlatform }): PushDevice {
    requireOwner(ownerId);
    if (!isPlainObject(input)) throw invalid('device input must be an object');
    const token = requireText(input.token, 'token', 4096);
    const platform = input.platform;
    if (platform !== 'ios' && platform !== 'android' && platform !== 'web') {
      throw invalid("platform must be 'ios', 'android' or 'web'");
    }
    const now = this.nowIso();
    this.db
      .prepare(
        `INSERT INTO ud_push_devices (id, owner_id, token, platform, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (token) DO UPDATE SET owner_id = excluded.owner_id, platform = excluded.platform,
           updated_at = excluded.updated_at`,
      )
      .run(randomUUID(), ownerId, token, platform, now, now);
    const row = this.db.prepare('SELECT * FROM ud_push_devices WHERE token = ?').get(token) as Row;
    return toDevice(row);
  }

  listDevices(ownerId: string): PushDevice[] {
    requireOwner(ownerId);
    const rows = this.db
      .prepare('SELECT * FROM ud_push_devices WHERE owner_id = ? ORDER BY rowid')
      .all(ownerId) as Row[];
    return rows.map(toDevice);
  }

  unregisterDevice(ownerId: string, token: string): boolean {
    requireOwner(ownerId);
    if (typeof token !== 'string') return false;
    const result = this.db
      .prepare('DELETE FROM ud_push_devices WHERE owner_id = ? AND token = ?')
      .run(ownerId, token.trim());
    return Number(result.changes) > 0;
  }

  // ---- Referrals ----------------------------------------------------------

  /** Returns the owner's referral code (created on first call, stable afterwards) and invite count. */
  getReferral(ownerId: string): Referral {
    requireOwner(ownerId);
    const select = this.db.prepare('SELECT code, created_at FROM ud_referrals WHERE owner_id = ?');
    let row = select.get(ownerId) as Row | undefined;
    for (let attempt = 0; !row && attempt < 8; attempt += 1) {
      // OR IGNORE also absorbs a code collision; the re-select then misses and we retry with a new code.
      this.db
        .prepare('INSERT OR IGNORE INTO ud_referrals (owner_id, code, created_at) VALUES (?, ?, ?)')
        .run(ownerId, generateReferralCode(), this.nowIso());
      row = select.get(ownerId) as Row | undefined;
    }
    if (!row) throw new Error('user-data-store: could not allocate a referral code');
    const count = this.db
      .prepare('SELECT COUNT(*) AS n FROM ud_referral_invites WHERE owner_id = ?')
      .get(ownerId) as Row;
    return { code: str(row, 'code'), invitedCount: num(count, 'n'), createdAt: str(row, 'created_at') };
  }

  /** Records an invite sent by the owner. Idempotent per invitee email. Returns the updated referral. */
  addReferralInvite(ownerId: string, inviteeEmail: string): Referral {
    requireOwner(ownerId);
    const email = normalizeEmail(inviteeEmail, 'inviteeEmail');
    this.db
      .prepare(
        'INSERT OR IGNORE INTO ud_referral_invites (id, owner_id, invitee_email, created_at) VALUES (?, ?, ?, ?)',
      )
      .run(randomUUID(), ownerId, email, this.nowIso());
    return this.getReferral(ownerId);
  }

  /** Resolves a referral code to its owner, or null. Case-insensitive. */
  findReferralOwner(code: string): string | null {
    if (typeof code !== 'string') return null;
    const row = this.db
      .prepare('SELECT owner_id FROM ud_referrals WHERE code = ?')
      .get(code.trim().toUpperCase()) as Row | undefined;
    return row ? str(row, 'owner_id') : null;
  }

  // ---- Support chat -------------------------------------------------------

  listSupportMessages(ownerId: string): SupportMessage[] {
    requireOwner(ownerId);
    const rows = this.db
      .prepare('SELECT * FROM ud_support_messages WHERE owner_id = ? ORDER BY created_at, rowid')
      .all(ownerId) as Row[];
    return rows.map((r) => ({
      id: str(r, 'id'),
      ownerId: str(r, 'owner_id'),
      body: str(r, 'body'),
      from: str(r, 'sender') as SupportSender,
      createdAt: str(r, 'created_at'),
    }));
  }

  addSupportMessage(ownerId: string, input: { body: string; from: SupportSender }): SupportMessage {
    requireOwner(ownerId);
    if (!isPlainObject(input)) throw invalid('support message input must be an object');
    const body = requireText(input.body, 'body', 10_000);
    if (input.from !== 'user' && input.from !== 'agent') throw invalid("from must be 'user' or 'agent'");
    const id = randomUUID();
    const now = this.nowIso();
    this.db
      .prepare('INSERT INTO ud_support_messages (id, owner_id, body, sender, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, ownerId, body, input.from, now);
    return { id, ownerId, body, from: input.from, createdAt: now };
  }
}

// ---------------------------------------------------------------------------
// Row mappers
// ---------------------------------------------------------------------------

function labelExists(name: string): UserDataError {
  return new UserDataError('LABEL_EXISTS', 409, `a label named "${name}" already exists`);
}

function toLabel(r: Row): Label {
  return {
    id: str(r, 'id'),
    ownerId: str(r, 'owner_id'),
    name: str(r, 'name'),
    color: strOrNull(r, 'color'),
    createdAt: str(r, 'created_at'),
    updatedAt: str(r, 'updated_at'),
  };
}

function toView(r: Row): SavedView {
  return {
    id: str(r, 'id'),
    ownerId: str(r, 'owner_id'),
    name: str(r, 'name'),
    icon: strOrNull(r, 'icon'),
    filters: JSON.parse(str(r, 'filters_json')) as ViewFilters,
    createdAt: str(r, 'created_at'),
    updatedAt: str(r, 'updated_at'),
  };
}

function toDevice(r: Row): PushDevice {
  return {
    id: str(r, 'id'),
    ownerId: str(r, 'owner_id'),
    token: str(r, 'token'),
    platform: str(r, 'platform') as DevicePlatform,
    createdAt: str(r, 'created_at'),
    updatedAt: str(r, 'updated_at'),
  };
}
