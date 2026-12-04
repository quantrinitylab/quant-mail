/**
 * Decides when QuantMail may deliver straight to the recipient's MX on port 25 instead of
 * handing mail to a relay. Direct delivery is only safe when:
 *  - outbound port 25 is open (many clouds drop it by default),
 *  - the HELO name has forward-confirmed reverse DNS (Gmail/Outlook junk or refuse mail without it),
 *  - the sending IP is listed in the domain's SPF record.
 * In `auto` mode all three are checked in the background and re-checked periodically, so the
 * send path never waits on a probe. `on` skips the checks; `off` disables direct delivery.
 */

import { createHash } from 'node:crypto';
import { promises as dns } from 'node:dns';

import { probeSmtpPort } from './sovereign-mail-engine.js';

export type DirectMxMode = 'off' | 'auto' | 'on';

export interface DirectMxStatus {
  mode: DirectMxMode;
  active: boolean;
  port25: 'open' | 'closed' | 'unknown';
  reverseDns: 'ok' | 'missing' | 'unknown';
  spf: 'ok' | 'missing' | 'unknown';
  share: number;
  sentToday: number;
  dailyCap: number;
  checkedAt?: string;
}

export interface DirectMxResolver {
  resolve4(hostname: string): Promise<string[]>;
  reverse(ip: string): Promise<string[]>;
  resolveTxt(hostname: string): Promise<string[][]>;
}

export interface DirectMxControllerOptions {
  mode: DirectMxMode;
  heloName: string;
  /** Domains whose SPF we control; only senders on these domains go out directly. */
  senderDomains: string[];
  /** Fraction (0-1) of eligible messages sent directly, for IP warm-up. */
  share?: number;
  /** Most direct deliveries per UTC day (warm-up cap). 0 means no cap. */
  dailyCap?: number;
  probeHost?: string;
  probeIntervalMs?: number;
  probe?: (host: string) => Promise<boolean>;
  resolver?: DirectMxResolver;
  log?: (message: string) => void;
  now?: () => number;
}

export function parseDirectMxMode(value: string | undefined): DirectMxMode {
  const normalized = (value ?? '').trim().toLowerCase();
  if (normalized === 'on' || normalized === 'true' || normalized === '1') return 'on';
  if (normalized === 'auto') return 'auto';
  return 'off';
}

/** Stable 0-1 bucket for a message, so a retried message keeps the same route choice. */
function bucketOf(messageId: string): number {
  const digest = createHash('sha256').update(messageId).digest();
  return digest.readUInt32BE(0) / 0x1_0000_0000;
}

export class DirectMxController {
  private readonly options: DirectMxControllerOptions;
  private readonly resolver: DirectMxResolver;
  private readonly senderDomains: Set<string>;
  private readonly share: number;
  private readonly dailyCap: number;
  private readonly now: () => number;
  private port25: DirectMxStatus['port25'] = 'unknown';
  private reverseDns: DirectMxStatus['reverseDns'] = 'unknown';
  private spf: DirectMxStatus['spf'] = 'unknown';
  private checkedAt?: number;
  private day = '';
  private sentToday = 0;
  private timer?: NodeJS.Timeout;
  private lastSummary = '';

  constructor(options: DirectMxControllerOptions) {
    this.options = options;
    this.resolver = options.resolver ?? dns;
    this.senderDomains = new Set(options.senderDomains.map((domain) => domain.trim().toLowerCase()).filter(Boolean));
    this.share = Math.min(1, Math.max(0, options.share ?? 1));
    this.dailyCap = Math.max(0, Math.floor(options.dailyCap ?? 0));
    this.now = options.now ?? Date.now;
  }

  /** Runs the first check and schedules re-checks. Does nothing when the mode is `off`. */
  start(): void {
    if (this.options.mode !== 'auto' || this.timer) return;
    void this.refresh();
    this.timer = setInterval(() => void this.refresh(), this.options.probeIntervalMs ?? 15 * 60_000);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  /** Re-checks port 25, reverse DNS and SPF. Never throws. */
  async refresh(): Promise<DirectMxStatus> {
    const probe = this.options.probe ?? ((host: string) => probeSmtpPort(host, 25, 5_000));
    const [open, ips] = await Promise.all([
      probe(this.options.probeHost ?? 'gmail-smtp-in.l.google.com').catch(() => false),
      this.resolver.resolve4(this.options.heloName).catch(() => [] as string[]),
    ]);
    this.port25 = open ? 'open' : 'closed';
    this.reverseDns = (await this.hasForwardConfirmedPtr(ips)) ? 'ok' : 'missing';
    this.spf = (await this.spfListsAll(ips)) ? 'ok' : 'missing';
    this.checkedAt = this.now();
    const summary = `port25=${this.port25} reverseDns=${this.reverseDns} spf=${this.spf}`;
    if (summary !== this.lastSummary) {
      this.lastSummary = summary;
      this.options.log?.(`[quant-mail] direct-to-MX ${this.isActive() ? 'active' : 'inactive'} (${summary})`);
    }
    return this.status();
  }

  isActive(): boolean {
    if (this.options.mode === 'on') return true;
    if (this.options.mode === 'off') return false;
    return this.port25 === 'open' && this.reverseDns === 'ok' && this.spf === 'ok';
  }

  /** Engine `directGate`: true when this message should be tried direct-to-MX first. */
  gate(info: { messageId: string; envelopeFrom: string }): boolean {
    if (!this.isActive()) return false;
    const at = info.envelopeFrom.lastIndexOf('@');
    const senderDomain = at === -1 ? '' : info.envelopeFrom.slice(at + 1).toLowerCase();
    if (!this.senderDomains.has(senderDomain)) return false;
    if (this.share < 1 && bucketOf(info.messageId) >= this.share) return false;
    this.rollDay();
    if (this.dailyCap > 0 && this.sentToday >= this.dailyCap) return false;
    this.sentToday += 1;
    return true;
  }

  status(): DirectMxStatus {
    this.rollDay();
    return {
      mode: this.options.mode,
      active: this.isActive(),
      port25: this.port25,
      reverseDns: this.reverseDns,
      spf: this.spf,
      share: this.share,
      sentToday: this.sentToday,
      dailyCap: this.dailyCap,
      ...(this.checkedAt ? { checkedAt: new Date(this.checkedAt).toISOString() } : {}),
    };
  }

  private rollDay(): void {
    const today = new Date(this.now()).toISOString().slice(0, 10);
    if (today !== this.day) {
      this.day = today;
      this.sentToday = 0;
    }
  }

  private async hasForwardConfirmedPtr(ips: string[]): Promise<boolean> {
    if (ips.length === 0) return false;
    const helo = this.options.heloName.toLowerCase().replace(/\.$/, '');
    for (const ip of ips) {
      const names = await this.resolver.reverse(ip).catch(() => [] as string[]);
      if (names.some((name) => name.toLowerCase().replace(/\.$/, '') === helo)) return true;
    }
    return false;
  }

  /** True when every sender domain's SPF record lists one of our IPs explicitly. */
  private async spfListsAll(ips: string[]): Promise<boolean> {
    if (ips.length === 0 || this.senderDomains.size === 0) return false;
    for (const domain of this.senderDomains) {
      const records = await this.resolver.resolveTxt(domain).catch(() => [] as string[][]);
      const spf = records.map((parts) => parts.join('')).find((record) => /^v=spf1\b/i.test(record));
      if (!spf) return false;
      const listed = ips.some((ip) => new RegExp(`(^|\\s)[+]?ip4:${ip.replace(/\./g, '\\.')}(/32)?(\\s|$)`, 'i').test(spf));
      if (!listed) return false;
    }
    return true;
  }
}
