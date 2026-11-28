'use client';

import {
  Activity,
  BadgeCheck,
  Check,
  Copy,
  Globe2,
  KeyRound,
  Layers,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Terminal,
  Webhook,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  addDomain,
  addSuppression,
  apiBase,
  checkDns,
  createApiKey,
  createWebhook,
  deleteDomain,
  deleteSuppression,
  deleteWebhook,
  getAnalytics,
  listApiKeys,
  listDomains,
  listSuppressions,
  listTemplates,
  listWebhooks,
  revokeApiKey,
  verifyDomain,
  type ApiKeyRecord,
  type ApiKeyScope,
  type DomainDnsReadinessReport,
  type DomainRecord,
  type EmailAnalytics,
  type EmailTemplate,
  type SuppressionRecord,
  type WebhookRecord,
} from '@/lib/api';
import type { NotifyKind } from './ThreadView';

interface DeveloperConsoleProps {
  ownerId: string;
  notify: (message: string, kind?: NotifyKind) => void;
}

type DevTab = 'keys' | 'domains' | 'templates' | 'webhooks';

const TABS: Array<{ id: DevTab; label: string; icon: typeof KeyRound }> = [
  { id: 'keys', label: 'API Keys', icon: KeyRound },
  { id: 'domains', label: 'Domains & DNS', icon: Globe2 },
  { id: 'templates', label: 'Templates', icon: Layers },
  { id: 'webhooks', label: 'Webhooks & Logs', icon: Webhook },
];

const KEY_SCOPES: Array<{ value: ApiKeyScope; label: string; hint: string }> = [
  { value: 'full_access', label: 'Full Access', hint: 'Send, read, and manage domains' },
  { value: 'sending_access', label: 'Sending Access', hint: 'Transactional send only' },
  { value: 'sandbox', label: 'Sandbox Test', hint: 'Test mode, never delivers' },
];

const WEBHOOK_EVENTS = [
  'email.sent',
  'email.delivered',
  'email.bounced',
  'email.complained',
  'email.unsubscribed',
];

const TEMPLATE_SAMPLES: Record<string, Record<string, string>> = {
  welcome: { name: 'Ava', brandName: 'QuantMail', actionUrl: 'https://mail.quantmail.in' },
  otp: { code: '048213', brandName: 'QuantMail', expiresIn: '10 minutes' },
  'password-reset': { brandName: 'QuantMail', actionUrl: 'https://mail.quantmail.in/reset' },
  'quantgit-deploy': {
    statusIcon: 'PASS',
    repository: 'quant-os/core',
    buildNumber: '1284',
    statusText: 'succeeded',
    branch: 'main',
    commitMessage: 'harden SMTP relay timeouts',
  },
  'quantcloud-alert': {
    severity: 'CRITICAL',
    alertTitle: 'Relay queue saturation',
    resourceName: 'mq-relay-03',
    region: 'eu-central',
    triggeredAt: '14:22 UTC',
    ruleId: 'rule_queue_depth',
  },
  newsletter: { digestTitle: 'Sovereign Dispatch', issueDate: 'Issue 41' },
};

const FALLBACK_TEMPLATES: EmailTemplate[] = [
  ['welcome', 'Welcome Onboarding'],
  ['otp', 'One-Time Verification Code'],
  ['quantgit-deploy', 'QuantGit CI/CD Deploy Notification'],
  ['quantcloud-alert', 'QuantCloud Infrastructure Alert'],
  ['newsletter', 'Newsletter / Digest'],
].map(([id, name]) => ({
  id: id ?? '',
  name: name ?? '',
  subject: `Preview of ${name}`,
  html: `<div style="font-family:sans-serif;padding:24px"><h1 style="margin:0 0 8px">${name}</h1><p style="color:#555">Live template body unavailable. Built-in ${id} renders once the engine is reachable.</p></div>`,
  createdAt: new Date(0).toISOString(),
  updatedAt: new Date(0).toISOString(),
}));

const DNS_LABELS: Record<string, string> = {
  mx: 'MX',
  spf: 'SPF',
  dkim: 'DKIM',
  dmarc: 'DMARC',
  mtaSts: 'MTA-STS',
};

function renderSample(template: EmailTemplate): string {
  const samples = TEMPLATE_SAMPLES[template.id] ?? {};
  let html = template.html;
  for (const [key, value] of Object.entries(samples)) {
    html = html.split(`{{${key}}}`).join(value);
  }
  return html;
}

function formatStamp(iso: string | undefined): string {
  if (!iso) return 'never';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'unknown';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function gradeTone(grade: string): 'ok' | 'warn' | 'bad' {
  if (grade === 'A+' || grade === 'A') return 'ok';
  if (grade === 'B' || grade === 'C') return 'warn';
  return 'bad';
}

function scopeLabel(key: ApiKeyRecord): string {
  if (key.isTest) return 'sandbox';
  return key.permission.replace('_', ' ');
}

function zoneText(domain: DomainRecord): string {
  const lines: string[] = [];
  for (const record of domain.records.mx) {
    lines.push(`${record.name}\t600\tIN\tMX\t${record.priority} ${record.value}`);
  }
  lines.push(`${domain.records.spf.name}\t600\tIN\tTXT\t"${domain.records.spf.value}"`);
  lines.push(`${domain.records.dkim.name}\t600\tIN\tTXT\t"${domain.records.dkim.value}"`);
  lines.push(`${domain.records.dmarc.name}\t600\tIN\tTXT\t"${domain.records.dmarc.value}"`);
  lines.push(`${domain.records.mtaSts.name}\t600\tIN\tTXT\t"${domain.records.mtaSts.value}"`);
  return lines.join('\n');
}

export default function DeveloperConsole({ ownerId, notify }: DeveloperConsoleProps) {
  const [tab, setTab] = useState<DevTab>('keys');

  const [keys, setKeys] = useState<ApiKeyRecord[]>([]);
  const [keysLoading, setKeysLoading] = useState(false);
  const [keysError, setKeysError] = useState<string | null>(null);
  const [keyName, setKeyName] = useState('');
  const [keyScope, setKeyScope] = useState<ApiKeyScope>('sending_access');
  const [secret, setSecret] = useState<string | null>(null);
  const [creatingKey, setCreatingKey] = useState(false);

  const [domains, setDomains] = useState<DomainRecord[]>([]);
  const [domainsLoading, setDomainsLoading] = useState(false);
  const [domainsError, setDomainsError] = useState<string | null>(null);
  const [newDomain, setNewDomain] = useState('');
  const [addingDomain, setAddingDomain] = useState(false);
  const [selectedDomain, setSelectedDomain] = useState<string | null>(null);
  const [dnsMx, setDnsMx] = useState('');
  const [dnsSpf, setDnsSpf] = useState('');
  const [dnsDkim, setDnsDkim] = useState('');
  const [dnsDmarc, setDnsDmarc] = useState('');
  const [dnsCheckDomain, setDnsCheckDomain] = useState('');
  const [dnsReport, setDnsReport] = useState<DomainDnsReadinessReport | null>(null);
  const [dnsLoading, setDnsLoading] = useState(false);
  const [dnsError, setDnsError] = useState<string | null>(null);

  const [templates, setTemplates] = useState<EmailTemplate[]>([]);
  const [templatesError, setTemplatesError] = useState<string | null>(null);
  const [preview, setPreview] = useState<EmailTemplate | null>(null);

  const [hooks, setHooks] = useState<WebhookRecord[]>([]);
  const [hooksError, setHooksError] = useState<string | null>(null);
  const [hookUrl, setHookUrl] = useState('');
  const [hookEvents, setHookEvents] = useState<string[]>(['email.delivered', 'email.bounced']);
  const [creatingHook, setCreatingHook] = useState(false);
  const [suppressions, setSuppressions] = useState<SuppressionRecord[]>([]);
  const [suppressionEmail, setSuppressionEmail] = useState('');
  const [analytics, setAnalytics] = useState<EmailAnalytics | null>(null);

  const [sdkTab, setSdkTab] = useState<'node' | 'curl'>('node');
  const [origin, setOrigin] = useState('https://mail.quantmail.in');

  useEffect(() => {
    if (typeof window !== 'undefined') setOrigin(apiBase() || window.location.origin);
  }, []);

  const copy = useCallback(
    async (value: string, label: string) => {
      try {
        await navigator.clipboard.writeText(value);
        notify(`${label} copied.`, 'ok');
      } catch {
        const area = document.createElement('textarea');
        area.value = value;
        document.body.appendChild(area);
        area.select();
        document.execCommand('copy');
        area.remove();
        notify(`${label} copied.`, 'ok');
      }
    },
    [notify],
  );

  const loadKeys = useCallback(async () => {
    setKeysLoading(true);
    setKeysError(null);
    try {
      setKeys(await listApiKeys());
    } catch (cause) {
      setKeysError(cause instanceof Error ? cause.message : 'Could not load API keys');
    } finally {
      setKeysLoading(false);
    }
  }, []);

  const loadDomains = useCallback(async () => {
    setDomainsLoading(true);
    setDomainsError(null);
    try {
      setDomains(await listDomains());
    } catch (cause) {
      setDomainsError(cause instanceof Error ? cause.message : 'Could not load domains');
    } finally {
      setDomainsLoading(false);
    }
  }, []);

  const loadTemplates = useCallback(async () => {
    setTemplatesError(null);
    try {
      const list = await listTemplates();
      setTemplates(list.length > 0 ? list : FALLBACK_TEMPLATES);
    } catch {
      setTemplates(FALLBACK_TEMPLATES);
      setTemplatesError('Engine unreachable - showing built-in template catalog.');
    }
  }, []);

  const loadWebhooks = useCallback(async () => {
    setHooksError(null);
    try {
      setHooks(await listWebhooks());
    } catch (cause) {
      setHooksError(cause instanceof Error ? cause.message : 'Could not load webhooks');
    }
    try {
      setSuppressions(await listSuppressions());
    } catch {
      setSuppressions([]);
    }
    try {
      setAnalytics(await getAnalytics());
    } catch {
      setAnalytics(null);
    }
  }, []);

  useEffect(() => {
    if (tab === 'keys') void loadKeys();
    else if (tab === 'domains') void loadDomains();
    else if (tab === 'templates') void loadTemplates();
    else void loadWebhooks();
  }, [loadDomains, loadKeys, loadTemplates, loadWebhooks, tab]);

  const handleCreateKey = useCallback(async () => {
    if (creatingKey) return;
    setCreatingKey(true);
    setSecret(null);
    try {
      const created = await createApiKey({ name: keyName.trim() || 'Untitled key', scope: keyScope });
      setSecret(created.token);
      setKeyName('');
      await loadKeys();
      notify('API key created. Copy it now - it is shown once.', 'ok');
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : 'Key creation failed', 'error');
    } finally {
      setCreatingKey(false);
    }
  }, [creatingKey, keyName, keyScope, loadKeys, notify]);

  const handleRevoke = useCallback(
    async (keyId: string) => {
      try {
        await revokeApiKey(keyId);
        await loadKeys();
        notify('API key revoked.', 'ok');
      } catch (cause) {
        notify(cause instanceof Error ? cause.message : 'Revoke failed', 'error');
      }
    },
    [loadKeys, notify],
  );

  const handleAddDomain = useCallback(async () => {
    const name = newDomain.trim();
    if (!name || addingDomain) return;
    setAddingDomain(true);
    try {
      const created = await addDomain(name);
      setNewDomain('');
      await loadDomains();
      setSelectedDomain(created.id);
      setDnsCheckDomain(created.name);
      setDnsMx(created.records.mx.map((record) => `${record.priority} ${record.value}`).join('\n'));
      setDnsSpf(created.records.spf.value);
      setDnsDkim(created.records.dkim.value);
      setDnsDmarc(created.records.dmarc.value);
      notify(`Domain ${created.name} added. Publish the records, then verify.`, 'ok');
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : 'Domain add failed', 'error');
    } finally {
      setAddingDomain(false);
    }
  }, [addingDomain, loadDomains, newDomain, notify]);

  const handleVerifyDomain = useCallback(
    async (domainId: string) => {
      try {
        const updated = await verifyDomain(domainId);
        await loadDomains();
        notify(
          updated.status === 'verified'
            ? `${updated.domain} verified.`
            : `${updated.domain} still ${updated.status}.`,
          updated.status === 'verified' ? 'ok' : 'error',
        );
      } catch (cause) {
        notify(cause instanceof Error ? cause.message : 'Verification failed', 'error');
      }
    },
    [loadDomains, notify],
  );

  const handleDeleteDomain = useCallback(
    async (domainId: string) => {
      try {
        await deleteDomain(domainId);
        await loadDomains();
        notify('Domain removed.', 'ok');
      } catch (cause) {
        notify(cause instanceof Error ? cause.message : 'Domain removal failed', 'error');
      }
    },
    [loadDomains, notify],
  );

  const selectDomainForDns = useCallback((domain: DomainRecord) => {
    setSelectedDomain(domain.domainId);
    setDnsCheckDomain(domain.domain);
    setDnsMx(domain.records.mx.map((record) => `${record.priority} ${record.value}`).join('\n'));
    setDnsSpf(domain.records.spf.value);
    setDnsDkim(domain.records.dkim.value);
    setDnsDmarc(domain.records.dmarc.value);
    setDnsReport(null);
    setDnsError(null);
  }, []);

  const handleDnsCheck = useCallback(async () => {
    const domain = dnsCheckDomain.trim();
    if (!domain || dnsLoading) return;
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain)) {
      setDnsError('Enter a valid fully qualified domain name.');
      return;
    }
    setDnsLoading(true);
    setDnsError(null);
    try {
      const mx = dnsMx
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const parts = line.split(/\s+/);
          const priority = Number(parts[0]);
          const exchange = parts.slice(1).join(' ');
          return Number.isFinite(priority) && exchange
            ? { priority, exchange }
            : { priority: 10, exchange: line };
        });
      const report = await checkDns(domain, {
        mx,
        spf: dnsSpf.trim() || undefined,
        dkim: dnsDkim.trim() || undefined,
        dmarc: dnsDmarc.trim() || undefined,
      });
      setDnsReport(report);
      notify(`Deliverability grade ${report.grade} (${report.score}/100).`, report.ready ? 'ok' : 'error');
    } catch (cause) {
      setDnsError(cause instanceof Error ? cause.message : 'DNS check failed');
    } finally {
      setDnsLoading(false);
    }
  }, [dnsDkim, dnsDmarc, dnsLoading, dnsMx, dnsSpf, dnsCheckDomain, notify]);

  const toggleHookEvent = useCallback((event: string) => {
    setHookEvents((current) =>
      current.includes(event) ? current.filter((item) => item !== event) : [...current, event],
    );
  }, []);

  const handleCreateHook = useCallback(async () => {
    const url = hookUrl.trim();
    if (!url || creatingHook) return;
    setCreatingHook(true);
    try {
      await createWebhook(url, hookEvents);
      setHookUrl('');
      await loadWebhooks();
      notify('Webhook endpoint registered.', 'ok');
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : 'Webhook creation failed', 'error');
    } finally {
      setCreatingHook(false);
    }
  }, [creatingHook, hookEvents, hookUrl, loadWebhooks, notify]);

  const handleDeleteHook = useCallback(
    async (webhookId: string) => {
      try {
        await deleteWebhook(webhookId);
        await loadWebhooks();
        notify('Webhook deleted.', 'ok');
      } catch (cause) {
        notify(cause instanceof Error ? cause.message : 'Webhook delete failed', 'error');
      }
    },
    [loadWebhooks, notify],
  );

  const handleAddSuppression = useCallback(async () => {
    const email = suppressionEmail.trim();
    if (!email) return;
    try {
      await addSuppression(email, 'MANUAL');
      setSuppressionEmail('');
      await loadWebhooks();
      notify(`${email} suppressed.`, 'ok');
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : 'Suppression failed', 'error');
    }
  }, [loadWebhooks, notify, suppressionEmail]);

  const handleRemoveSuppression = useCallback(
    async (email: string) => {
      try {
        await deleteSuppression(email);
        await loadWebhooks();
        notify(`${email} removed from suppression list.`, 'ok');
      } catch (cause) {
        notify(cause instanceof Error ? cause.message : 'Removal failed', 'error');
      }
    },
    [loadWebhooks, notify],
  );

  const nodeSnippet = useMemo(
    () => `import { Resend } from 'resend';

const resend = new Resend(process.env.QUANTMAIL_API_KEY);

await resend.emails.send({
  from: 'quanty@${ownerId}.quantmail.in',
  to: 'ada@example.com',
  subject: 'Deploy complete',
  html: '<strong>Build 1284 shipped.</strong>',
});`,
    [ownerId],
  );

  const curlSnippet = useMemo(
    () => `curl -X POST ${origin}/v1/emails \\
  -H "authorization: Bearer $QUANTMAIL_API_KEY" \\
  -H "content-type: application/json" \\
  -d '{
    "from": "quanty@${ownerId}.quantmail.in",
    "to": "ada@example.com",
    "subject": "Deploy complete",
    "html": "<strong>Build 1284 shipped.</strong>"
  }'`,
    [origin, ownerId],
  );

  const selected = useMemo(
    () => domains.find((domain) => domain.domainId === selectedDomain) ?? null,
    [domains, selectedDomain],
  );

  return (
    <div className="dev">
      <div className="dev-inner">
        <div className="dev-head">
          <div className="dev-head-text">
            <span className="dev-eyebrow">
              <Sparkles size={12} aria-hidden />
              Sovereign developer platform
            </span>
            <h1 className="dev-title">Transactional email, no vendor lock-in</h1>
            <p className="dev-sub">
              Issue scoped keys, publish DKIM and MTA-STS, preview system templates, and stream delivery events.
              Resend-compatible request shapes over your own Mox relay.
            </p>
          </div>
          <div className="dev-owner" title="Active owner scope">
            <BadgeCheck size={13} aria-hidden />
            <span>{ownerId}</span>
          </div>
        </div>

        <div className="dev-tabs" role="tablist" aria-label="Developer sections">
          {TABS.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                className="dev-tab"
                aria-selected={tab === item.id}
                onClick={() => setTab(item.id)}
              >
                <Icon size={14} aria-hidden />
                {item.label}
              </button>
            );
          })}
        </div>

        {tab === 'keys' ? (
          <div className="stack">
            <div className="dev-grid">
              <div className="card">
                <h2 className="card-title">
                  <KeyRound size={14} aria-hidden />
                  Create key
                </h2>
                <p className="card-sub">Secrets are returned once. Store them in your vault immediately.</p>
                <div className="field" style={{ marginBottom: 10 }}>
                  <label htmlFor="key-name">Key name</label>
                  <input
                    id="key-name"
                    className="input"
                    value={keyName}
                    onChange={(event) => setKeyName(event.target.value)}
                    placeholder="ci-deployer"
                    autoComplete="off"
                    spellCheck={false}
                  />
                </div>
                <div className="field" style={{ marginBottom: 12 }}>
                  <label htmlFor="key-scope">Scope</label>
                  <select
                    id="key-scope"
                    className="select"
                    value={keyScope}
                    onChange={(event) => setKeyScope(event.target.value as ApiKeyScope)}
                  >
                    {KEY_SCOPES.map((scope) => (
                      <option key={scope.value} value={scope.value}>
                        {scope.label} - {scope.hint}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  className="btn mox"
                  onClick={() => void handleCreateKey()}
                  disabled={creatingKey}
                >
                  {creatingKey ? <span className="spinner" aria-hidden /> : <Plus size={14} aria-hidden />}
                  Create API key
                </button>
                {secret ? (
                  <div style={{ marginTop: 12 }}>
                    <div className="secret">
                      <code>{secret}</code>
                      <button type="button" className="copy-btn" onClick={() => void copy(secret, 'API key')}>
                        <Copy size={11} aria-hidden />
                        Copy
                      </button>
                    </div>
                    <p className="hint" style={{ marginTop: 6 }}>
                      Shown once. Revoke and reissue if it leaks.
                    </p>
                  </div>
                ) : null}
              </div>

              <div className="card">
                <h2 className="card-title">
                  <ShieldAlert size={14} aria-hidden />
                  Scope guidance
                </h2>
                <p className="card-sub">Least privilege by default. Sending keys cannot read the mailbox.</p>
                <div className="stack" style={{ gap: 8 }}>
                  {KEY_SCOPES.map((scope) => (
                    <div key={scope.value} className="attach-pill">
                      <span className="badge accent">{scope.label}</span>
                      <span style={{ color: 'var(--muted)', fontSize: 11.5 }}>{scope.hint}</span>
                    </div>
                  ))}
                </div>
                <p className="hint" style={{ marginTop: 10 }}>
                  Keys authenticate as Bearer tokens on <span className="mono">/v1/emails</span> and inherit the
                  owner scope shown above.
                </p>
              </div>
            </div>

            <div className="section-head">
              <h3>Issued keys</h3>
              <button type="button" className="btn ghost sm" onClick={() => void loadKeys()} disabled={keysLoading}>
                {keysLoading ? <span className="spinner" aria-hidden /> : <RefreshCw size={12} aria-hidden />}
                Refresh
              </button>
            </div>

            {keysError ? <div className="inline-error">{keysError}</div> : null}

            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Scope</th>
                    <th>Prefix</th>
                    <th>Created</th>
                    <th>Last used</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {keys.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="table-empty">
                        No keys issued yet.
                      </td>
                    </tr>
                  ) : (
                    keys.map((key) => (
                      <tr key={key.keyId}>
                        <td>{key.name}</td>
                        <td>
                          <span className={`badge ${key.isTest ? 'warn' : 'neutral'}`}>{scopeLabel(key)}</span>
                        </td>
                        <td className="mono">{key.keyPrefix}...</td>
                        <td className="mono">{formatStamp(key.createdAt)}</td>
                        <td className="mono">{formatStamp(key.lastUsedAt ?? undefined)}</td>
                        <td style={{ textAlign: 'right' }}>
                          <button
                            type="button"
                            className="mini-link danger"
                            onClick={() => void handleRevoke(key.keyId)}
                          >
                            Revoke
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}

        {tab === 'domains' ? (
          <div className="stack">
            <div className="dev-grid">
              <div className="card">
                <h2 className="card-title">
                  <Globe2 size={14} aria-hidden />
                  Add sending domain
                </h2>
                <p className="card-sub">
                  Generates a 2048-bit DKIM keypair plus MX, SPF, DMARC, and MTA-STS records to publish.
                </p>
                <div className="card-row">
                  <input
                    className="input"
                    value={newDomain}
                    onChange={(event) => setNewDomain(event.target.value)}
                    placeholder="quantmail.in"
                    aria-label="Domain name"
                    spellCheck={false}
                  />
                  <button
                    type="button"
                    className="btn mox"
                    onClick={() => void handleAddDomain()}
                    disabled={addingDomain}
                  >
                    {addingDomain ? <span className="spinner" aria-hidden /> : <Plus size={14} aria-hidden />}
                    Add domain
                  </button>
                </div>
              </div>

              <div className="card">
                <h2 className="card-title">
                  <Activity size={14} aria-hidden />
                  Deliverability posture
                </h2>
                <p className="card-sub">Grades MX, SPF, DKIM, DMARC, and MTA-STS from 0 to 100.</p>
                <div className="stat-grid">
                  <div className="stat">
                    <div className="stat-value">{domains.filter((domain) => domain.status === 'verified').length}</div>
                    <div className="stat-label">verified</div>
                  </div>
                  <div className="stat">
                    <div className="stat-value">{domains.filter((domain) => domain.status !== 'verified').length}</div>
                    <div className="stat-label">pending</div>
                  </div>
                  <div className="stat">
                    <div className="stat-value">{analytics ? analytics.bounced : 0}</div>
                    <div className="stat-label">bounces</div>
                  </div>
                </div>
              </div>
            </div>

            {domainsError ? <div className="inline-error">{domainsError}</div> : null}

            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Domain</th>
                    <th>Status</th>
                    <th>DKIM selector</th>
                    <th>Added</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {domains.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="table-empty">
                        {domainsLoading ? 'Loading domains...' : 'No domains added yet.'}
                      </td>
                    </tr>
                  ) : (
                    domains.map((domain) => (
                      <tr key={domain.domainId}>
                        <td className="mono">{domain.domain}</td>
                        <td>
                          <span
                            className={`badge ${
                              domain.status === 'verified'
                                ? 'safe'
                                : domain.status === 'failed'
                                  ? 'danger'
                                  : 'warn'
                            }`}
                          >
                            {domain.status}
                          </span>
                        </td>
                        <td className="mono">{domain.dkimSelector}</td>
                        <td className="mono">{formatStamp(domain.createdAt)}</td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <button type="button" className="mini-link" onClick={() => selectDomainForDns(domain)}>
                            Records
                          </button>
                          <span style={{ color: 'var(--border)' }}> | </span>
                          <button type="button" className="mini-link" onClick={() => void handleVerifyDomain(domain.domainId)}>
                            Verify
                          </button>
                          <span style={{ color: 'var(--border)' }}> | </span>
                          <button type="button" className="mini-link danger" onClick={() => void handleDeleteDomain(domain.domainId)}>
                            Delete
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {selected ? (
              <div className="card">
                <div className="section-head">
                  <h3>{selected.domain} records</h3>
                  <span className={`badge ${selected.status === 'verified' ? 'safe' : 'warn'}`}>{selected.status}</span>
                  <button type="button" className="btn ghost sm" onClick={() => void copy(zoneText(selected), 'Zone records')}>
                    <Copy size={12} aria-hidden />
                    Copy zone file
                  </button>
                </div>
                <div className="dns-records">
                  {selected.records.mx.map((record) => (
                    <div key={`${record.name}-${record.priority}`} className="dns-record">
                      <span className="dns-type">MX</span>
                      <div>
                        <div className="dns-value">
                          {record.priority} {record.value}
                        </div>
                        <div className="dns-name">{record.name}</div>
                      </div>
                      <button
                        type="button"
                        className="copy-btn"
                        onClick={() => void copy(`${record.name} MX ${record.priority} ${record.value}`, 'MX record')}
                      >
                        <Copy size={11} aria-hidden />
                        Copy
                      </button>
                    </div>
                  ))}
                  {[
                    { type: 'SPF', record: selected.records.spf },
                    { type: 'DKIM', record: selected.records.dkim },
                    { type: 'DMARC', record: selected.records.dmarc },
                    { type: 'MTA-STS', record: selected.records.mtaSts },
                  ].map((item) => (
                    <div key={item.type} className="dns-record">
                      <span className="dns-type">{item.type}</span>
                      <div>
                        <div className="dns-value">{item.record.value}</div>
                        <div className="dns-name">{item.record.name}</div>
                      </div>
                      <button
                        type="button"
                        className="copy-btn"
                        onClick={() => void copy(item.record.value, `${item.type} record`)}
                      >
                        <Copy size={11} aria-hidden />
                        Copy
                      </button>
                    </div>
                  ))}
                </div>
                <p className="hint" style={{ marginTop: 10 }}>
                  MTA-STS policy also needs <span className="mono">https://mta-sts.{selected.domain}/.well-known/mta-sts.txt</span>.
                </p>
              </div>
            ) : null}

            <div className="card">
              <div className="section-head">
                <h3>Live DNS check</h3>
                <button
                  type="button"
                  className="btn mox sm"
                  onClick={() => void handleDnsCheck()}
                  disabled={dnsLoading}
                >
                  {dnsLoading ? <span className="spinner" aria-hidden /> : <Activity size={12} aria-hidden />}
                  Run check
                </button>
              </div>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="dns-domain">Domain</label>
                  <input
                    id="dns-domain"
                    className="input"
                    value={dnsCheckDomain}
                    onChange={(event) => setDnsCheckDomain(event.target.value)}
                    placeholder="select a domain or type one"
                    spellCheck={false}
                  />
                </div>
                <div className="field">
                  <label htmlFor="dns-mx">MX targets (priority host, one per line)</label>
                  <textarea
                    id="dns-mx"
                    className="input mono"
                    style={{ minHeight: 62 }}
                    value={dnsMx}
                    onChange={(event) => setDnsMx(event.target.value)}
                    spellCheck={false}
                  />
                </div>
              </div>
              <div className="field" style={{ marginTop: 10 }}>
                <label htmlFor="dns-spf">SPF</label>
                <input id="dns-spf" className="input mono" value={dnsSpf} onChange={(event) => setDnsSpf(event.target.value)} spellCheck={false} />
              </div>
              <div className="field" style={{ marginTop: 10 }}>
                <label htmlFor="dns-dkim">DKIM</label>
                <textarea id="dns-dkim" className="input mono" style={{ minHeight: 60 }} value={dnsDkim} onChange={(event) => setDnsDkim(event.target.value)} spellCheck={false} />
              </div>
              <div className="field" style={{ marginTop: 10 }}>
                <label htmlFor="dns-dmarc">DMARC</label>
                <input id="dns-dmarc" className="input mono" value={dnsDmarc} onChange={(event) => setDnsDmarc(event.target.value)} spellCheck={false} />
              </div>

              {dnsError ? <div className="inline-error" style={{ marginTop: 10 }}>{dnsError}</div> : null}

              {dnsReport ? (
                <div style={{ marginTop: 14 }}>
                  <div className="card-row">
                    <span className={`grade ${gradeTone(dnsReport.grade)}`}>{dnsReport.grade}</span>
                    <div style={{ flex: 1, minWidth: 160 }}>
                      <div className="mono" style={{ color: 'var(--muted)' }}>
                        {dnsReport.score}/100 - {dnsReport.ready ? 'ready to send' : 'not ready'}
                      </div>
                      <div className="score-bar">
                        <div
                          className="score-fill"
                          style={{
                            width: `${dnsReport.score}%`,
                            background: dnsReport.ready ? 'var(--ok)' : 'var(--warn)',
                          }}
                        />
                      </div>
                    </div>
                  </div>
                  <div style={{ marginTop: 10 }}>
                    {(Object.keys(dnsReport.checks) as Array<keyof typeof dnsReport.checks>).map((key) => {
                      const check = dnsReport.checks[key];
                      return (
                        <div key={key} className="dns-check">
                          <span className="dns-key">{DNS_LABELS[key] ?? key}</span>
                          <span className={`badge ${check.status === 'pass' ? 'safe' : check.status === 'warn' ? 'warn' : 'danger'}`}>
                            {check.status} {check.score}/{check.maxScore}
                          </span>
                          <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                            {check.summary}
                            {check.recommendations[0] ? ` ${check.recommendations[0]}` : ''}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        {tab === 'templates' ? (
          <div className="stack">
            <div className="section-head">
              <h3>System templates</h3>
              <span className="badge neutral">{templates.length} available</span>
              <button type="button" className="btn ghost sm" onClick={() => void loadTemplates()}>
                <RefreshCw size={12} aria-hidden />
                Reload
              </button>
            </div>
            {templatesError ? <div className="inline-error">{templatesError}</div> : null}
            <div className="dev-grid">
              {templates.map((template) => (
                <div key={template.id} className="template-card">
                  <div className="template-thumb">
                    <iframe title={`${template.name} thumbnail`} sandbox="allow-popups" srcDoc={renderSample(template)} />
                  </div>
                  <div className="template-meta">
                    <span className="template-slug mono">{template.id}</span>
                    <span className="template-name">{template.name}</span>
                    <span className="template-subject">{template.subject}</span>
                    <div className="card-row" style={{ marginTop: 6 }}>
                      <button type="button" className="btn ghost sm" onClick={() => setPreview(template)}>
                        Preview
                      </button>
                      <button type="button" className="copy-btn" onClick={() => void copy(template.id, 'Template id')}>
                        <Copy size={11} aria-hidden />
                        id
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <p className="hint">
              Reference a template from <span className="mono">/v1/emails</span> with{" "}
              <span className="mono">{'templateId'}</span> and a <span className="mono">variables</span> object.
            </p>
          </div>
        ) : null}

        {tab === 'webhooks' ? (
          <div className="stack">
            <div className="dev-grid">
              <div className="card">
                <h2 className="card-title">
                  <Webhook size={14} aria-hidden />
                  Register endpoint
                </h2>
                <p className="card-sub">Every payload is HMAC-SHA256 signed with the endpoint secret.</p>
                <div className="card-row">
                  <input
                    className="input mono"
                    value={hookUrl}
                    onChange={(event) => setHookUrl(event.target.value)}
                    placeholder="https://ops.quantmail.in/hooks"
                    aria-label="Webhook URL"
                    spellCheck={false}
                  />
                  <button type="button" className="btn mox" onClick={() => void handleCreateHook()} disabled={creatingHook}>
                    {creatingHook ? <span className="spinner" aria-hidden /> : <Plus size={14} aria-hidden />}
                    Add
                  </button>
                </div>
                <div className="card-row" style={{ marginTop: 10 }}>
                  {WEBHOOK_EVENTS.map((event) => (
                    <button
                      key={event}
                      type="button"
                      className={`chip${hookEvents.includes(event) ? '' : ' ghost'}`}
                      onClick={() => toggleHookEvent(event)}
                      aria-pressed={hookEvents.includes(event)}
                    >
                      <span>{event}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="card">
                <h2 className="card-title">
                  <Activity size={14} aria-hidden />
                  Delivery stream
                </h2>
                <p className="card-sub">Counters from the live engine. Retries back off automatically.</p>
                <div className="stat-grid">
                  <div className="stat">
                    <div className="stat-value">{analytics ? analytics.sent : 0}</div>
                    <div className="stat-label">sent</div>
                  </div>
                  <div className="stat">
                    <div className="stat-value" style={{ color: 'var(--ok)' }}>{analytics ? analytics.delivered : 0}</div>
                    <div className="stat-label">delivered</div>
                  </div>
                  <div className="stat">
                    <div className="stat-value" style={{ color: 'var(--warn)' }}>{analytics ? analytics.bounced : 0}</div>
                    <div className="stat-label">bounced</div>
                  </div>
                  <div className="stat">
                    <div className="stat-value" style={{ color: 'var(--danger)' }}>{analytics ? analytics.complained : 0}</div>
                    <div className="stat-label">complaints</div>
                  </div>
                </div>
              </div>
            </div>

            {hooksError ? <div className="inline-error">{hooksError}</div> : null}

            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Endpoint</th>
                    <th>Events</th>
                    <th>Status</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {hooks.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="table-empty">
                        No webhook endpoints registered.
                      </td>
                    </tr>
                  ) : (
                    hooks.map((hook) => (
                      <tr key={hook.webhookId}>
                        <td className="mono">{hook.url}</td>
                        <td>
                          <div className="card-row">
                            {hook.events.map((event) => (
                              <span key={event} className="event-pill">
                                {event}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td>
                          <span className={`badge ${hook.status === 'active' ? 'safe' : 'warn'}`}>{hook.status}</span>
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <button type="button" className="mini-link danger" onClick={() => void handleDeleteHook(hook.webhookId)}>
                            Delete
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div>
              <div className="section-head">
                <h3>Suppression list</h3>
                <span className="badge neutral">
                  {suppressions.length} address{suppressions.length === 1 ? '' : 'es'}
                </span>
              </div>
              <div className="card-row" style={{ marginBottom: 10 }}>
                <input
                  className="input mono"
                  value={suppressionEmail}
                  onChange={(event) => setSuppressionEmail(event.target.value)}
                  placeholder="bounced@example.com"
                  aria-label="Suppress email address"
                  spellCheck={false}
                />
                <button type="button" className="btn ghost" onClick={() => void handleAddSuppression()}>
                  <Plus size={14} aria-hidden />
                  Suppress
                </button>
              </div>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Address</th>
                      <th>Reason</th>
                      <th>Since</th>
                      <th aria-label="Actions" />
                    </tr>
                  </thead>
                  <tbody>
                    {suppressions.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="table-empty">
                          Nothing suppressed.
                        </td>
                      </tr>
                    ) : (
                      suppressions.map((entry) => (
                        <tr key={entry.id}>
                          <td className="mono">{entry.email}</td>
                          <td>
                            <span className="badge warn">{entry.reason.toLowerCase().replace('_', ' ')}</span>
                          </td>
                          <td className="mono">{formatStamp(entry.createdAt)}</td>
                          <td style={{ textAlign: 'right' }}>
                            <button type="button" className="mini-link" onClick={() => void handleRemoveSuppression(entry.email)}>
                              Remove
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card">
              <div className="section-head">
                <h3>Drop-in SDK quickstart</h3>
                <div className="card-row">
                  <button
                    type="button"
                    className={`tool${sdkTab === 'node' ? ' mox' : ''}`}
                    onClick={() => setSdkTab('node')}
                  >
                    <Terminal size={12} aria-hidden />
                    Node
                  </button>
                  <button
                    type="button"
                    className={`tool${sdkTab === 'curl' ? ' mox' : ''}`}
                    onClick={() => setSdkTab('curl')}
                  >
                    curl
                  </button>
                </div>
              </div>
              <p className="card-sub">
                Point the Resend SDK at <span className="mono">{origin}</span> with{" "}
                <span className="mono">QUANTMAIL_API_KEY</span>.
              </p>
              <div className="code-block">
                <button
                  type="button"
                  className="copy-btn"
                  onClick={() => void copy(sdkTab === 'node' ? nodeSnippet : curlSnippet, 'Snippet')}
                >
                  <Copy size={11} aria-hidden />
                  Copy
                </button>
                {sdkTab === 'node' ? nodeSnippet : curlSnippet}
              </div>
            </div>
          </div>
        ) : null}
      </div>

      {preview ? (
        <div className="overlay" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setPreview(null)}>
          <div className="modal" role="dialog" aria-modal="true" aria-label={`${preview.name} preview`}>
            <div className="modal-head">
              <h2 className="modal-title">{preview.name}</h2>
              <span className="badge neutral mono">{preview.id}</span>
              <button type="button" className="act" onClick={() => setPreview(null)} aria-label="Close preview">
                <X size={16} aria-hidden />
              </button>
            </div>
            <div className="modal-body" style={{ padding: 0 }}>
              <iframe
                title={`${preview.name} full preview`}
                sandbox="allow-popups"
                srcDoc={renderSample(preview)}
                style={{ width: '100%', height: 520, border: 0, background: '#fff' }}
              />
            </div>
            <div className="modal-foot">
              <button type="button" className="btn ghost" onClick={() => void copy(preview.subject, 'Subject')}>
                <Copy size={13} aria-hidden />
                Copy subject
              </button>
              <span className="act-spacer" />
              <button type="button" className="btn primary" onClick={() => setPreview(null)}>
                <Check size={13} aria-hidden />
                Done
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
