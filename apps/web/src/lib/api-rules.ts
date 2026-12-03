/**
 * Mail rules API client. Routes: /v1/mail/rules (see the backend contract).
 * Errors keep the shared ApiError shape; callers turn them into inline messages.
 */
import { ApiError, request } from './api';

export type RuleImportance = 'low' | 'normal' | 'high';
export type RuleFolder = 'INBOX' | 'ARCHIVE' | 'SPAM' | 'TRASH';

export interface RuleConditions {
  from?: string[];
  to?: string[];
  subjectContains?: string[];
  bodyContains?: string[];
  hasAttachments?: boolean;
  importance?: RuleImportance;
  sentOnlyToMe?: boolean;
}

export interface RuleActions {
  moveToFolder?: RuleFolder;
  labelIds?: string[];
  markRead?: boolean;
  flag?: boolean;
  pin?: boolean;
  importance?: RuleImportance;
  forwardTo?: string[];
}

export interface MailRule {
  id: string;
  name: string;
  enabled: boolean;
  conditions: RuleConditions;
  exceptions: RuleConditions;
  actions: RuleActions;
  stopProcessing: boolean;
  order: number;
  createdAt: string;
  updatedAt: string;
}

export type RuleInput = Omit<MailRule, 'id' | 'order' | 'createdAt' | 'updatedAt'>;

export const RULE_FOLDERS: Array<{ value: RuleFolder; label: string }> = [
  { value: 'INBOX', label: 'Inbox' },
  { value: 'ARCHIVE', label: 'Archive' },
  { value: 'SPAM', label: 'Spam' },
  { value: 'TRASH', label: 'Trash' },
];

const enc = (value: string) => encodeURIComponent(value);

export function emptyRuleInput(): RuleInput {
  return { name: '', enabled: true, conditions: {}, exceptions: {}, actions: {}, stopProcessing: false };
}

/** True when at least one condition field is set. */
export function hasConditions(cond: RuleConditions | undefined): boolean {
  if (!cond) return false;
  return (
    Boolean(cond.from?.length) ||
    Boolean(cond.to?.length) ||
    Boolean(cond.subjectContains?.length) ||
    Boolean(cond.bodyContains?.length) ||
    cond.hasAttachments !== undefined ||
    cond.importance !== undefined ||
    cond.sentOnlyToMe !== undefined
  );
}

/** True when at least one action is set. */
export function hasActions(actions: RuleActions | undefined): boolean {
  if (!actions) return false;
  return (
    actions.moveToFolder !== undefined ||
    Boolean(actions.labelIds?.length) ||
    actions.markRead !== undefined ||
    actions.flag !== undefined ||
    actions.pin !== undefined ||
    actions.importance !== undefined ||
    Boolean(actions.forwardTo?.length)
  );
}

/** Client-side validation matching the server's INVALID_RULE checks. Returns a message or null. */
export function validateRule(input: Pick<RuleInput, 'name' | 'actions'>): string | null {
  if (!input.name.trim()) return 'Give the rule a name.';
  if (input.name.trim().length > 120) return 'The rule name must be 120 characters or fewer.';
  if (!hasActions(input.actions)) return 'Choose at least one action.';
  return null;
}

function normalizeRule(raw: Partial<MailRule>): MailRule {
  return {
    id: String(raw.id ?? ''),
    name: String(raw.name ?? ''),
    enabled: raw.enabled !== false,
    conditions: raw.conditions ?? {},
    exceptions: raw.exceptions ?? {},
    actions: raw.actions ?? {},
    stopProcessing: raw.stopProcessing === true,
    order: typeof raw.order === 'number' ? raw.order : 0,
    createdAt: raw.createdAt ?? '',
    updatedAt: raw.updatedAt ?? '',
  };
}

function sorted(rules: MailRule[]): MailRule[] {
  return [...rules].sort((a, b) => a.order - b.order);
}

export async function listRules(): Promise<MailRule[]> {
  const data = await request<{ rules?: Array<Partial<MailRule>> }>('/v1/mail/rules');
  return sorted(Array.isArray(data?.rules) ? data.rules.map(normalizeRule) : []);
}

export async function createRule(input: RuleInput): Promise<MailRule> {
  const data = await request<{ rule?: Partial<MailRule> }>('/v1/mail/rules', { method: 'POST', body: input });
  if (!data?.rule) throw new ApiError('The server returned no rule', 502, 'INVALID_RESPONSE');
  return normalizeRule(data.rule);
}

export async function updateRule(id: string, patch: Partial<RuleInput>): Promise<MailRule> {
  const data = await request<{ rule?: Partial<MailRule> }>(`/v1/mail/rules/${enc(id)}`, {
    method: 'PATCH',
    body: patch,
  });
  if (!data?.rule) throw new ApiError('The server returned no rule', 502, 'INVALID_RESPONSE');
  return normalizeRule(data.rule);
}

export async function deleteRule(id: string): Promise<void> {
  await request(`/v1/mail/rules/${enc(id)}`, { method: 'DELETE' });
}

export async function reorderRules(ids: string[]): Promise<MailRule[]> {
  const data = await request<{ rules?: Array<Partial<MailRule>> }>('/v1/mail/rules/order', {
    method: 'PUT',
    body: { ids },
  });
  return sorted(Array.isArray(data?.rules) ? data.rules.map(normalizeRule) : []);
}

/** Applies the rule to existing mail. Returns how many threads matched. */
export async function runRule(id: string, folder?: string): Promise<number> {
  const data = await request<{ matched?: number }>(`/v1/mail/rules/${enc(id)}/run`, {
    method: 'POST',
    body: folder ? { folder } : {},
  });
  return typeof data?.matched === 'number' ? data.matched : 0;
}

/** One-line description of what a rule does, for the list. */
export function summarizeRule(rule: Pick<MailRule, 'conditions' | 'actions'>, labelName: (id: string) => string): string {
  const c = rule.conditions;
  const when: string[] = [];
  if (c.from?.length) when.push(`from ${c.from.join(', ')}`);
  if (c.to?.length) when.push(`to ${c.to.join(', ')}`);
  if (c.subjectContains?.length) when.push(`subject contains ${c.subjectContains.map((s) => `“${s}”`).join(', ')}`);
  if (c.bodyContains?.length) when.push(`body contains ${c.bodyContains.map((s) => `“${s}”`).join(', ')}`);
  if (c.hasAttachments !== undefined) when.push(c.hasAttachments ? 'has attachments' : 'has no attachments');
  if (c.importance) when.push(`${c.importance} importance`);
  if (c.sentOnlyToMe) when.push('sent only to me');
  const a = rule.actions;
  const then: string[] = [];
  if (a.moveToFolder) then.push(`move to ${RULE_FOLDERS.find((f) => f.value === a.moveToFolder)?.label ?? a.moveToFolder}`);
  if (a.labelIds?.length) then.push(`label ${a.labelIds.map(labelName).join(', ')}`);
  if (a.markRead !== undefined) then.push(a.markRead ? 'mark as read' : 'mark as unread');
  if (a.flag !== undefined) then.push(a.flag ? 'flag' : 'unflag');
  if (a.pin !== undefined) then.push(a.pin ? 'pin' : 'unpin');
  if (a.importance) then.push(`set ${a.importance} importance`);
  if (a.forwardTo?.length) then.push(`forward to ${a.forwardTo.join(', ')}`);
  const left = when.length ? `If ${when.join(' and ')}` : 'For every message';
  return `${left}: ${then.length ? then.join(', ') : 'no action'}`;
}
