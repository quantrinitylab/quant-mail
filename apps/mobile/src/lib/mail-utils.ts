import * as ReactNative from 'react-native';
import { colors } from '../theme/colors';
import { Message, MessageAttachment, Thread } from '../types';

interface NativeLinking {
  openURL: (url: string) => Promise<void>;
  canOpenURL: (url: string) => Promise<boolean>;
}

export interface NativeRuntime {
  Animated: any;
  Pressable: any;
  Switch: any;
  Image: any;
  Keyboard: any;
  Easing: any;
  PanResponder: any;
  Linking: NativeLinking;
  Dimensions: { get: (dimension: 'window' | 'screen') => { width: number; height: number } };
}

// Static import so Metro bundles react-native (or react-native-web) normally.
// The namespace is typed loosely through shims.d.ts, hence the cast.
export const rn: NativeRuntime = ReactNative as unknown as NativeRuntime;

export type AddressLike =
  | string
  | { address?: string | null; name?: string | null; raw?: string | null }
  | null
  | undefined;

export type AuthState = 'PASS' | 'FAIL' | 'SOFTFAIL' | 'NEUTRAL' | 'NONE' | 'ERROR' | 'UNKNOWN';

export interface MessageAuthResults {
  spf: AuthState;
  dkim: AuthState;
  dmarc: AuthState;
  source: string;
}

export interface AuthBadge {
  label: string;
  state: 'verified' | 'failed' | 'unknown';
}

export interface SnoozePreset {
  id: string;
  label: string;
  iso: string;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const AVATAR_COLORS = [
  '#1D9BF0',
  '#FF7A00',
  '#00BA7C',
  '#795298',
  '#F91880',
  '#5B8DEF',
  '#D97A2B',
  '#2FB6A8',
];

export function addressOf(value: AddressLike): string {
  if (!value) return '';
  if (typeof value === 'string') return value.trim();
  return (value.address ?? '').trim();
}

export function displayNameOf(value: AddressLike): string {
  if (!value) return '';
  if (typeof value === 'string') return '';
  return (value.name ?? '').trim();
}

export function senderNameOf(message: Message): string {
  const raw = message.from as unknown as AddressLike;
  return message.fromName?.trim() || displayNameOf(raw) || addressOf(raw) || 'Unknown sender';
}

export function senderAddressOf(message: Message): string {
  return addressOf(message.from as unknown as AddressLike);
}

export function recipientListOf(message: Message): string[] {
  const list = message.to as unknown as AddressLike[];
  if (!Array.isArray(list)) return [];
  return list.map(addressOf).filter(Boolean);
}

export function ccListOf(message: Message): string[] {
  const list = message.cc as unknown as AddressLike[];
  if (!Array.isArray(list)) return [];
  return list.map(addressOf).filter(Boolean);
}

export function messageDateOf(message: Message): string {
  const extended = message as unknown as { date?: string; sentAt?: string };
  return extended.sentAt || extended.date || message.createdAt;
}

export function attachmentSizeOf(attachment: MessageAttachment): number {
  if (typeof attachment.size === 'number' && Number.isFinite(attachment.size)) return attachment.size;
  const legacy = (attachment as unknown as { sizeBytes?: number }).sizeBytes;
  return typeof legacy === 'number' && Number.isFinite(legacy) ? legacy : 0;
}

export function attachmentDataUrl(attachment: MessageAttachment): string | null {
  const base64 = (attachment as unknown as { contentBase64?: string }).contentBase64;
  if (base64) {
    return `data:${attachment.contentType || 'application/octet-stream'};base64,${base64}`;
  }
  return attachment.url ?? null;
}

export function threadSenderName(thread: Thread): string {
  const msgs = thread.messages;
  const last = msgs && msgs.length > 0 ? msgs[msgs.length - 1] : undefined;
  if (last) return senderNameOf(last);
  return thread.primarySender || 'Unknown sender';
}

export function threadSenderAddress(thread: Thread): string {
  const msgs = thread.messages;
  const last = msgs && msgs.length > 0 ? msgs[msgs.length - 1] : undefined;
  if (last) return senderAddressOf(last);
  return thread.primarySender || '';
}

export function threadMessages(thread: Thread): Message[] {
  return thread.messages ?? [];
}

export function initialsFor(value: string): string {
  const cleaned = value.trim();
  if (!cleaned) return '?';
  const at = cleaned.indexOf('@');
  const local = at > 0 ? cleaned.slice(0, at) : cleaned;
  const words = local.split(/[\s._-]+/).filter(Boolean);
  if (words.length >= 2 && words[0] && words[1]) {
    return `${words[0][0] ?? ''}${words[1][0] ?? ''}`.toUpperCase();
  }
  return local.slice(0, 2).toUpperCase();
}

export function avatarColor(seed: string): string {
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 31 + seed.charCodeAt(index)) % 100000;
  }
  return AVATAR_COLORS[hash % AVATAR_COLORS.length] ?? colors.accent;
}

function pad(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

function clockTime(date: Date): string {
  const hours = date.getHours();
  const suffix = hours >= 12 ? 'PM' : 'AM';
  const display = hours % 12 === 0 ? 12 : hours % 12;
  return `${display}:${pad(date.getMinutes())} ${suffix}`;
}

function sameCalendarDay(left: Date, right: Date): boolean {
  return (
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate()
  );
}

export function formatMailDate(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  if (sameCalendarDay(date, now)) return clockTime(date);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameCalendarDay(date, yesterday)) return 'Yesterday';
  if (date.getFullYear() === now.getFullYear()) {
    return `${MONTHS[date.getMonth()]} ${date.getDate()}`;
  }
  return `${MONTHS[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`;
}

export function formatFullDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return `${MONTHS[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()} at ${clockTime(date)}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/.test(value.trim());
}

export function parseRecipientList(value: string): string[] {
  return value
    .split(/[,;\s]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && isValidEmail(part));
}

function normalizeAuthState(token: string | undefined): AuthState {
  switch ((token ?? '').toLowerCase()) {
    case 'pass':
    case 'passed':
      return 'PASS';
    case 'fail':
    case 'failed':
      return 'FAIL';
    case 'softfail':
      return 'SOFTFAIL';
    case 'neutral':
      return 'NEUTRAL';
    case 'none':
      return 'NONE';
    case 'temperror':
    case 'permerror':
      return 'ERROR';
    default:
      return 'UNKNOWN';
  }
}

export function parseAuthResults(raw: string | null | undefined): MessageAuthResults | null {
  if (!raw || !raw.trim()) return null;
  const read = (key: string): AuthState => {
    const match = new RegExp(`${key}\\s*=\\s*([A-Za-z]+)`, 'i').exec(raw);
    return normalizeAuthState(match?.[1]);
  };
  return { spf: read('spf'), dkim: read('dkim'), dmarc: read('dmarc'), source: raw };
}

export function authResultsOf(message: Message): MessageAuthResults | null {
  const direct = (message as unknown as { authResults?: MessageAuthResults | null }).authResults;
  if (direct) return direct;
  return parseAuthResults((message as unknown as { authenticationResults?: string }).authenticationResults);
}

export function authBadgeOf(message: Message): AuthBadge {
  const results = authResultsOf(message);
  if (!results) {
    return { label: 'DKIM/SPF not reported', state: 'unknown' };
  }
  const passed = results.spf === 'PASS' && results.dkim === 'PASS';
  const dmarcPassed = results.dmarc === 'PASS';
  if (passed && dmarcPassed) return { label: 'DKIM/SPF passed', state: 'verified' };
  if (passed) return { label: 'DKIM/SPF passed', state: 'verified' };
  const failed = [results.spf, results.dkim, results.dmarc].some(
    (state) => state === 'FAIL' || state === 'SOFTFAIL' || state === 'ERROR',
  );
  return failed
    ? { label: 'DKIM/SPF failed', state: 'failed' }
    : { label: 'DKIM/SPF inconclusive', state: 'unknown' };
}

export type PhishingKind = 'legitimate' | 'suspicious' | 'phishing' | 'unknown';

export function phishingKindOf(verdict: string | null | undefined): PhishingKind {
  const value = (verdict ?? '').toUpperCase();
  if (value === 'LEGITIMATE' || value === 'SAFE') return 'legitimate';
  if (value === 'SUSPICIOUS') return 'suspicious';
  if (value === 'PHISHING') return 'phishing';
  return 'unknown';
}

export function riskScoreOf(thread: Thread): number {
  const legacy = (thread as unknown as { highestPhishingRiskScore?: number }).highestPhishingRiskScore;
  const score = typeof thread.highestPhishingRisk === 'number' ? thread.highestPhishingRisk : legacy;
  return typeof score === 'number' && Number.isFinite(score) ? score : 0;
}

export function subjectWithPrefix(subject: string, prefix: string): string {
  const pattern = new RegExp(`^\\s*${prefix}\\s*:`, 'i');
  return pattern.test(subject) ? subject : `${prefix}: ${subject}`;
}

export function quoteMessage(message: Message): string {
  const header = `${formatFullDate(messageDateOf(message))}, ${senderNameOf(message)} <${senderAddressOf(message)}> wrote:`;
  const quoted = message.body
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n');
  return `\n\n${header}\n${quoted}`;
}

export function snoozePresets(now: Date = new Date()): SnoozePreset[] {
  const inOneHour = new Date(now.getTime() + 60 * 60 * 1000);
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  tomorrow.setHours(9, 0, 0, 0);
  const evening = new Date(now);
  evening.setHours(18, 0, 0, 0);
  if (evening.getTime() <= now.getTime()) {
    evening.setDate(evening.getDate() + 1);
  }
  const nextWeek = new Date(now);
  const delta = ((8 - nextWeek.getDay()) % 7) || 7;
  nextWeek.setDate(now.getDate() + delta);
  nextWeek.setHours(8, 0, 0, 0);

  return [
    { id: 'hour', label: 'In 1 hour', iso: inOneHour.toISOString() },
    { id: 'evening', label: 'This evening (6 PM)', iso: evening.toISOString() },
    { id: 'tomorrow', label: 'Tomorrow morning (9 AM)', iso: tomorrow.toISOString() },
    { id: 'nextWeek', label: 'Next week', iso: nextWeek.toISOString() },
  ];
}

export function formatScheduledAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Scheduled';
  return `${MONTHS[date.getMonth()]} ${date.getDate()}, ${clockTime(date)}`;
}

export function parseIsoOrNull(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

export async function openExternalUrl(url: string): Promise<boolean> {
  if (!/^(https?:\/\/|mailto:)/i.test(url)) return false;
  try {
    const supported = await rn.Linking.canOpenURL(url);
    if (!supported) return false;
    await rn.Linking.openURL(url);
    return true;
  } catch {
    return false;
  }
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return 'Unexpected network error';
}
