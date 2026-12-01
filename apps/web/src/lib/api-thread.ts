/**
 * Thread reading-pane endpoints (W-Thread). Builds on the shared `request`
 * helper from `./api` and follows the PARITY.md backend contract.
 */
import { getOwnerId, request, type MailThreadSummary } from './api';

export type MoveFolder = 'INBOX' | 'ARCHIVE' | 'TRASH' | 'SPAM';
export type ReportReason = 'SPAM' | 'PHISHING' | 'ABUSE' | 'OTHER';

export interface LabelRule {
  field: 'from' | 'to' | 'subject' | 'body';
  op: 'contains' | 'equals' | 'domain';
  value: string;
}

export interface Label {
  id: string;
  name: string;
  color: string;
  icon?: string;
  rules?: LabelRule[];
  createdAt: string;
}

/** Thread shape once the backend adds label metadata (optional until then). */
export type LabeledThread = MailThreadSummary & {
  labels?: string[];
  hasAttachments?: boolean;
};

export interface ThreadPrefs {
  hideSignatures?: boolean;
  [key: string]: unknown;
}

const MAX_LABEL_NAME = 64;
const MAX_REPORT_NOTE = 1000;
const EMAIL_PATTERN = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]+$/;

function threadPath(threadId: string, suffix = ''): string {
  const id = threadId.trim();
  if (!id) throw new Error('Missing thread id');
  return `/v1/mail/threads/${encodeURIComponent(id)}${suffix}`;
}

export function normalizeAddress(address: string): string {
  return address.trim().toLowerCase();
}

export function isValidAddress(address: string): boolean {
  const value = address.trim();
  return value.length > 3 && value.length <= 254 && EMAIL_PATTERN.test(value);
}

export async function getThreadPrefs(): Promise<ThreadPrefs> {
  const data = await request<{ prefs?: ThreadPrefs } | undefined>('/v1/prefs', { ownerOverride: getOwnerId() });
  return data?.prefs && typeof data.prefs === 'object' ? data.prefs : {};
}

export async function moveThread(threadId: string, folder: MoveFolder): Promise<void> {
  await request(threadPath(threadId, '/move'), {
    method: 'POST',
    body: { ownerId: getOwnerId(), folder },
  });
}

export async function listLabels(): Promise<Label[]> {
  const data = await request<{ labels?: Label[] } | undefined>('/v1/labels', { ownerOverride: getOwnerId() });
  return Array.isArray(data?.labels) ? data.labels : [];
}

export async function createLabel(name: string): Promise<Label> {
  const clean = name.trim();
  if (!clean) throw new Error('Label name is required');
  if (clean.length > MAX_LABEL_NAME) throw new Error(`Label names are limited to ${MAX_LABEL_NAME} characters`);
  const data = await request<{ label: Label }>('/v1/labels', {
    method: 'POST',
    body: { ownerId: getOwnerId(), name: clean },
  });
  if (!data?.label?.id) throw new Error('Label was not created');
  return data.label;
}

export async function setThreadLabels(
  threadId: string,
  change: { add?: string[]; remove?: string[] },
): Promise<LabeledThread | null> {
  const add = (change.add ?? []).filter(Boolean);
  const remove = (change.remove ?? []).filter(Boolean);
  if (add.length === 0 && remove.length === 0) return null;
  const data = await request<{ thread?: LabeledThread } | undefined>(threadPath(threadId, '/labels'), {
    method: 'POST',
    body: { ownerId: getOwnerId(), add, remove },
  });
  return data?.thread ?? null;
}

export async function reportThread(threadId: string, reason: ReportReason, note?: string): Promise<void> {
  const trimmed = note?.trim().slice(0, MAX_REPORT_NOTE);
  await request(threadPath(threadId, '/report'), {
    method: 'POST',
    body: { ownerId: getOwnerId(), reason, ...(trimmed ? { note: trimmed } : {}) },
  });
}

type BlockedEntry = string | { address?: string; email?: string };

export async function listBlockedSenders(): Promise<string[]> {
  const data = await request<
    { blockedSenders?: BlockedEntry[]; senders?: BlockedEntry[]; addresses?: BlockedEntry[] } | undefined
  >('/v1/blocked-senders', { ownerOverride: getOwnerId() });
  const entries = data?.blockedSenders ?? data?.senders ?? data?.addresses ?? [];
  return entries
    .map((entry) => (typeof entry === 'string' ? entry : entry.address ?? entry.email ?? ''))
    .filter(Boolean)
    .map(normalizeAddress);
}

export async function blockSender(address: string): Promise<void> {
  if (!isValidAddress(address)) throw new Error('That sender address is not valid');
  await request('/v1/blocked-senders', {
    method: 'POST',
    body: { ownerId: getOwnerId(), email: normalizeAddress(address) },
  });
}

/** One-click unsubscribe for the sender of a thread (server resolves List-Unsubscribe). */
export async function unsubscribeThread(threadId: string): Promise<void> {
  const id = threadId.trim();
  if (!id) throw new Error('Missing thread id');
  await request(`/v1/unsubscribe/${encodeURIComponent(id)}`, {
    method: 'POST',
    body: { ownerId: getOwnerId() },
  });
}

export async function unblockSender(address: string): Promise<void> {
  if (!isValidAddress(address)) throw new Error('That sender address is not valid');
  await request(`/v1/blocked-senders/${encodeURIComponent(normalizeAddress(address))}`, {
    method: 'DELETE',
    ownerOverride: getOwnerId(),
  });
}
