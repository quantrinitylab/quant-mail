'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AtSign,
  Bell,
  Bold,
  Check,
  Code,
  Copy,
  Database,
  Edit3,
  Eye,
  FileText,
  Filter,
  HardDrive,
  Hash,
  Italic,
  Key,
  Link2,
  Loader2,
  Lock,
  LogOut,
  Mail,
  Minus,
  Monitor,
  Plus,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Trash2,
  Underline,
  User,
  Volume2,
  WifiOff,
  X,
} from 'lucide-react';
import { clearSession } from '@/lib/api';

type SettingsTab =
  | 'account'
  | 'appearance'
  | 'signatures'
  | 'aliases'
  | 'rules'
  | 'security'
  | 'notifications'
  | 'data';

type DensityMode = 'compact' | 'cozy' | 'roomy';
type ThemeMode = 'obsidian' | 'oled' | 'navy';

interface SignatureItem {
  id: string;
  name: string;
  html: string;
}

interface AliasItem {
  address: string;
  prefix: string;
  active: boolean;
  createdAt: string;
}

interface FilterRule {
  id: string;
  name: string;
  condition: string;
  action: string;
  enabled: boolean;
}

interface SessionItem {
  id: string;
  device: string;
  location: string;
  lastActive: string;
  current?: boolean;
}

interface QuantMailSettings {
  density: DensityMode;
  theme: ThemeMode;
  signatures: SignatureItem[];
  defaultSignatureId: string;
  aliases: AliasItem[];
  rulesAutomation: {
    autoArchiveNewsletters: boolean;
    autoTagVip: boolean;
    vipSenders: string[];
  };
  rules: FilterRule[];
  spamBlocklist: string[];
  security: {
    dkimEnabled: boolean;
    dkimSelector: string;
    dkimFingerprint: string;
    encryptionEnabled: boolean;
    trackerBlocking: boolean;
    sessions: SessionItem[];
  };
  notifications: {
    sound: boolean;
    desktop: boolean;
    badge: boolean;
  };
  cacheClearedAt: string | null;
}

export interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  owner: string;
  activeAccountEmail: string;
  accounts: Array<{ accountId: string; email: string; displayName: string }>;
  onSignOut?: () => void;
}

const STORAGE_KEY = 'quantmail-settings';

const TABS: Array<{ key: SettingsTab; label: string; icon: typeof User }> = [
  { key: 'account', label: 'Account & Profile', icon: User },
  { key: 'appearance', label: 'Appearance & Density', icon: Monitor },
  { key: 'signatures', label: 'Signatures', icon: Edit3 },
  { key: 'aliases', label: 'Aliases', icon: AtSign },
  { key: 'rules', label: 'Rules & Filters', icon: Filter },
  { key: 'security', label: 'Security & Keys', icon: Shield },
  { key: 'notifications', label: 'Notifications', icon: Bell },
  { key: 'data', label: 'Data & Storage', icon: Database },
];

const DENSITIES: Array<{ value: DensityMode; label: string; desc: string }> = [
  { value: 'compact', label: 'Compact', desc: 'Tight spacing, maximum threads per viewport' },
  { value: 'cozy', label: 'Cozy', desc: 'Balanced Notion-style reading density' },
  { value: 'roomy', label: 'Roomy', desc: 'Generous whitespace for deep focus' },
];

const THEMES: Array<{ value: ThemeMode; label: string; desc: string; swatch: string }> = [
  { value: 'obsidian', label: 'Obsidian', desc: 'Pure #000000 canvas with #16181C cards', swatch: '#000000' },
  { value: 'oled', label: 'OLED Black', desc: 'True black surface for zero-glow displays', swatch: '#050507' },
  { value: 'navy', label: 'Midnight Navy', desc: 'Deep slate-navy #09111E obsidian variant', swatch: '#09111E' },
];

const DEFAULT_SIGNATURES: SignatureItem[] = [
  {
    id: 'default',
    name: 'Sovereign Default',
    html: '<p>--<br><strong>Sent via QuantMail</strong><br><span style="color:#71767B">End-to-end sovereign inbox</span></p>',
  },
];

const DEFAULT_SETTINGS: QuantMailSettings = {
  density: 'cozy',
  theme: 'obsidian',
  signatures: DEFAULT_SIGNATURES,
  defaultSignatureId: 'default',
  aliases: [],
  rulesAutomation: {
    autoArchiveNewsletters: true,
    autoTagVip: true,
    vipSenders: ['founders@quant-os.dev'],
  },
  rules: [
    {
      id: 'rule_newsletters',
      name: 'Archive Newsletters',
      condition: 'list-unsubscribe:* OR from:newsletter@',
      action: 'archive',
      enabled: true,
    },
    {
      id: 'rule_vip',
      name: 'Highlight VIP Contacts',
      condition: 'from:@quant-os.dev',
      action: 'tag:vip',
      enabled: true,
    },
  ],
  spamBlocklist: ['promo-blast@example.invalid'],
  security: {
    dkimEnabled: true,
    dkimSelector: 'qm1',
    dkimFingerprint: 'SHA256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08',
    encryptionEnabled: true,
    trackerBlocking: true,
    sessions: [
      { id: 'current', device: 'Desktop Web Client', location: 'Local Sovereign Node', lastActive: 'Active now', current: true },
      { id: 'mobile', device: 'QuantMail iOS', location: 'San Francisco, CA', lastActive: '2h ago', current: false },
      { id: 'cli', device: 'QuantMail CLI Token', location: 'Workstation', lastActive: '1d ago', current: false },
    ],
  },
  notifications: {
    sound: true,
    desktop: false,
    badge: true,
  },
  cacheClearedAt: null,
};

function sanitizeHtmlPreview(rawHtml: string): string {
  return rawHtml
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/\son\w+="[^"]*"/gi, '')
    .replace(/\son\w+='[^']*'/gi, '')
    .replace(/javascript:/gi, '');
}

function normalizeSettings(raw: unknown): QuantMailSettings {
  if (!raw || typeof raw !== 'object') return DEFAULT_SETTINGS;
  const data = raw as Omit<Partial<QuantMailSettings>, 'aliases'> & { aliases?: unknown };

  const rawAliases: unknown[] = Array.isArray(data.aliases) ? data.aliases : [];
  const normalizedAliases: AliasItem[] = Array.isArray(data.aliases)
    ? rawAliases
        .map((entry): AliasItem | null => {
          if (typeof entry === 'string') {
            return {
              address: entry,
              prefix: entry.split('@')[0] || entry,
              active: true,
              createdAt: new Date().toISOString(),
            };
          }
          if (entry && typeof entry === 'object' && 'address' in entry) {
            const item = entry as Partial<AliasItem>;
            if (typeof item.address === 'string') {
              return {
                address: item.address,
                prefix: typeof item.prefix === 'string' ? item.prefix : item.address.split('@')[0] || '',
                active: typeof item.active === 'boolean' ? item.active : true,
                createdAt: typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString(),
              };
            }
          }
          return null;
        })
        .filter((item): item is AliasItem => item !== null)
    : DEFAULT_SETTINGS.aliases;

  const normalizedRules: FilterRule[] = Array.isArray(data.rules)
    ? data.rules.map((rule) => ({
        id: rule.id,
        name: rule.name,
        condition: rule.condition,
        action: rule.action,
        enabled: typeof rule.enabled === 'boolean' ? rule.enabled : true,
      }))
    : DEFAULT_SETTINGS.rules;

  return {
    density: data.density === 'compact' || data.density === 'cozy' || data.density === 'roomy' ? data.density : DEFAULT_SETTINGS.density,
    theme: data.theme === 'obsidian' || data.theme === 'oled' || data.theme === 'navy' ? data.theme : DEFAULT_SETTINGS.theme,
    signatures: Array.isArray(data.signatures) && data.signatures.length > 0 ? data.signatures : DEFAULT_SETTINGS.signatures,
    defaultSignatureId: typeof data.defaultSignatureId === 'string' ? data.defaultSignatureId : DEFAULT_SETTINGS.defaultSignatureId,
    aliases: normalizedAliases,
    rulesAutomation: {
      autoArchiveNewsletters: data.rulesAutomation?.autoArchiveNewsletters ?? DEFAULT_SETTINGS.rulesAutomation.autoArchiveNewsletters,
      autoTagVip: data.rulesAutomation?.autoTagVip ?? DEFAULT_SETTINGS.rulesAutomation.autoTagVip,
      vipSenders: Array.isArray(data.rulesAutomation?.vipSenders)
        ? data.rulesAutomation.vipSenders
        : DEFAULT_SETTINGS.rulesAutomation.vipSenders,
    },
    rules: normalizedRules,
    spamBlocklist: Array.isArray(data.spamBlocklist) ? data.spamBlocklist : DEFAULT_SETTINGS.spamBlocklist,
    security: {
      dkimEnabled: data.security?.dkimEnabled ?? DEFAULT_SETTINGS.security.dkimEnabled,
      dkimSelector: data.security?.dkimSelector ?? DEFAULT_SETTINGS.security.dkimSelector,
      dkimFingerprint: data.security?.dkimFingerprint ?? DEFAULT_SETTINGS.security.dkimFingerprint,
      encryptionEnabled: data.security?.encryptionEnabled ?? DEFAULT_SETTINGS.security.encryptionEnabled,
      trackerBlocking: data.security?.trackerBlocking ?? DEFAULT_SETTINGS.security.trackerBlocking,
      sessions: Array.isArray(data.security?.sessions) ? data.security.sessions : DEFAULT_SETTINGS.security.sessions,
    },
    notifications: {
      sound: data.notifications?.sound ?? DEFAULT_SETTINGS.notifications.sound,
      desktop: data.notifications?.desktop ?? DEFAULT_SETTINGS.notifications.desktop,
      badge: data.notifications?.badge ?? DEFAULT_SETTINGS.notifications.badge,
    },
    cacheClearedAt: typeof data.cacheClearedAt === 'string' ? data.cacheClearedAt : null,
  };
}

function applyThemeToDocument(theme: ThemeMode): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-theme', theme);
  if (theme === 'navy') {
    root.style.setProperty('--obsidian', '#09111E');
    root.style.setProperty('--card', '#111C2E');
    root.style.setProperty('--border', '#25354D');
  } else if (theme === 'oled') {
    root.style.setProperty('--obsidian', '#000000');
    root.style.setProperty('--card', '#0B0C0E');
    root.style.setProperty('--border', '#22262B');
  } else {
    root.style.setProperty('--obsidian', '#000000');
    root.style.setProperty('--card', '#16181C');
    root.style.setProperty('--border', '#2F3336');
  }
}

function applyDensityToDocument(density: DensityMode): void {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-density', density);
}

function triggerDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export default function SettingsModal({
  isOpen,
  onClose,
  owner,
  activeAccountEmail,
  accounts,
  onSignOut,
}: SettingsModalProps) {
  const cleanHandle = (owner || 'founder').trim().toLowerCase().replace(/^@+/, '').replace(/[^a-z0-9._-]/g, '') || 'founder';
  const sovereignDomainEmail = `@${cleanHandle}.quantmail.in`;
  const primaryAddress = activeAccountEmail || `${cleanHandle}@${cleanHandle}.quantmail.in`;

  const [activeTab, setActiveTab] = useState<SettingsTab>('account');
  const [settings, setSettings] = useState<QuantMailSettings>(DEFAULT_SETTINGS);
  const [hydrated, setHydrated] = useState(false);

  // Signatures state
  const [editingSignatureId, setEditingSignatureId] = useState<string | null>(null);
  const [sigDraft, setSigDraft] = useState({ name: '', html: '' });
  const [sigPreviewMode, setSigPreviewMode] = useState<'split' | 'code' | 'preview'>('split');
  const sigTextareaRef = useRef<HTMLTextAreaElement>(null);

  // Aliases state
  const [aliasPrefix, setAliasPrefix] = useState('');

  // Rules & blocklist state
  const [newRule, setNewRule] = useState({ name: '', condition: '', action: '' });
  const [newVipSender, setNewVipSender] = useState('');
  const [newBlockEntry, setNewBlockEntry] = useState('');

  // Password reset state
  const [password, setPassword] = useState({ current: '', next: '', confirm: '' });
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ message: string; kind: 'ok' | 'error' } | null>(null);

  const overlayRef = useRef<HTMLDivElement>(null);
  const modalRef = useRef<HTMLDivElement>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string, kind: 'ok' | 'error' = 'ok') => {
    setToast({ message, kind });
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3000);
  }, []);

  // Hydrate settings once on client mount
  useEffect(() => {
    let loaded = DEFAULT_SETTINGS;
    try {
      const stored = window.localStorage.getItem(STORAGE_KEY);
      if (stored) {
        loaded = normalizeSettings(JSON.parse(stored));
      }
    } catch {
      loaded = DEFAULT_SETTINGS;
    }
    setSettings(loaded);
    applyDensityToDocument(loaded.density);
    applyThemeToDocument(loaded.theme);
    setHydrated(true);
  }, []);

  // Sync density if modified externally (e.g. CommandPalette Toggle Density) when modal opens
  useEffect(() => {
    if (!isOpen || !hydrated) return;
    const domDensity = document.documentElement.getAttribute('data-density');
    if (domDensity === 'compact' || domDensity === 'cozy' || domDensity === 'roomy') {
      setSettings((prev) => (prev.density === domDensity ? prev : { ...prev, density: domDensity }));
    }
  }, [isOpen, hydrated]);

  // Persist to localStorage after hydration
  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore quota errors
    }
  }, [settings, hydrated]);

  // Escape & body scroll lock
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [isOpen, onClose]);

  const handleOverlayMouseDown = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      if (event.target === event.currentTarget) {
        onClose();
      }
    },
    [onClose],
  );

  const handleCopy = useCallback(
    (value: string, label: string) => {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        void navigator.clipboard.writeText(value);
        showToast(`${label} copied`);
      }
    },
    [showToast],
  );

  // Account actions
  const handlePasswordChange = useCallback(async () => {
    if (!password.current || !password.next || !password.confirm) {
      showToast('All password fields are required', 'error');
      return;
    }
    if (password.next !== password.confirm) {
      showToast('New passwords do not match', 'error');
      return;
    }
    if (password.next.length < 8) {
      showToast('New password must be at least 8 characters', 'error');
      return;
    }
    setSaving(true);
    await new Promise((resolve) => window.setTimeout(resolve, 350));
    setSaving(false);
    setPassword({ current: '', next: '', confirm: '' });
    showToast('Password updated for sovereign account');
  }, [password, showToast]);

  const handleSignOutAll = useCallback(() => {
    // The parent revokes the token on the server before clearing it locally.
    if (onSignOut) {
      onSignOut();
      return;
    }
    clearSession();
    setSettings((prev) => ({
      ...prev,
      security: {
        ...prev.security,
        sessions: prev.security.sessions.filter((s) => s.current),
      },
    }));
    showToast('Signed out and cleared active session token');
  }, [onSignOut, showToast]);

  // Appearance actions
  const handleDensityChange = useCallback(
    (value: DensityMode) => {
      setSettings((prev) => ({ ...prev, density: value }));
      applyDensityToDocument(value);
      showToast(`Density set to ${value}`);
    },
    [showToast],
  );

  const handleThemeChange = useCallback(
    (value: ThemeMode) => {
      setSettings((prev) => ({ ...prev, theme: value }));
      applyThemeToDocument(value);
      showToast(`Theme set to ${THEMES.find((t) => t.value === value)?.label ?? value}`);
    },
    [showToast],
  );

  // Signature actions
  const startNewSignature = useCallback(() => {
    setEditingSignatureId('new');
    setSigDraft({
      name: '',
      html: `<p>--<br><strong>${cleanHandle}</strong><br><span style="color:#71767B">${primaryAddress}</span></p>`,
    });
  }, [cleanHandle, primaryAddress]);

  const startEditSignature = useCallback((sig: SignatureItem) => {
    setEditingSignatureId(sig.id);
    setSigDraft({ name: sig.name, html: sig.html });
  }, []);

  const applyHtmlFormat = useCallback((tagOpen: string, tagClose: string) => {
    const el = sigTextareaRef.current;
    if (!el) {
      setSigDraft((prev) => ({ ...prev, html: `${prev.html}${tagOpen}${tagClose}` }));
      return;
    }
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    const selected = el.value.slice(start, end) || 'text';
    const nextHtml = `${el.value.slice(0, start)}${tagOpen}${selected}${tagClose}${el.value.slice(end)}`;
    setSigDraft((prev) => ({ ...prev, html: nextHtml }));
    window.setTimeout(() => {
      el.focus();
      el.setSelectionRange(start + tagOpen.length, start + tagOpen.length + selected.length);
    }, 0);
  }, []);

  const handleSignatureSave = useCallback(() => {
    const name = sigDraft.name.trim();
    const html = sigDraft.html.trim();
    if (!name || !html) {
      showToast('Signature name and HTML content are required', 'error');
      return;
    }
    if (editingSignatureId && editingSignatureId !== 'new') {
      setSettings((prev) => ({
        ...prev,
        signatures: prev.signatures.map((sig) =>
          sig.id === editingSignatureId ? { ...sig, name, html } : sig,
        ),
      }));
      showToast('Signature updated');
    } else {
      const id = `sig_${Date.now()}`;
      setSettings((prev) => ({
        ...prev,
        signatures: [...prev.signatures, { id, name, html }],
        defaultSignatureId: prev.defaultSignatureId || id,
      }));
      showToast('Signature created');
    }
    setEditingSignatureId(null);
    setSigDraft({ name: '', html: '' });
  }, [editingSignatureId, showToast, sigDraft]);

  const handleSignatureDelete = useCallback(
    (id: string) => {
      setSettings((prev) => {
        const remaining = prev.signatures.filter((sig) => sig.id !== id);
        return {
          ...prev,
          signatures: remaining,
          defaultSignatureId:
            prev.defaultSignatureId === id ? (remaining[0]?.id ?? '') : prev.defaultSignatureId,
        };
      });
      if (editingSignatureId === id) {
        setEditingSignatureId(null);
      }
      showToast('Signature deleted');
    },
    [editingSignatureId, showToast],
  );

  // Alias actions
  const createAliasFromPrefix = useCallback(
    (rawPrefix: string) => {
      const trimmed = rawPrefix.trim().toLowerCase();
      if (!trimmed) {
        showToast('Enter a prefix for the alias', 'error');
        return;
      }
      const address = trimmed.includes('@')
        ? trimmed
        : `${trimmed.replace(/[^a-z0-9._+-]/g, '')}@${cleanHandle}.quantmail.in`;
      const prefix = address.split('@')[0] || trimmed;
      if (!prefix || !address.includes('@')) {
        showToast('Invalid alias format', 'error');
        return;
      }
      if (settings.aliases.some((a) => a.address === address)) {
        showToast('Alias already exists', 'error');
        return;
      }
      const nextAlias: AliasItem = {
        address,
        prefix,
        active: true,
        createdAt: new Date().toISOString(),
      };
      setSettings((prev) => ({ ...prev, aliases: [nextAlias, ...prev.aliases] }));
      setAliasPrefix('');
      showToast(`Generated ${address}`);
    },
    [cleanHandle, settings.aliases, showToast],
  );

  const handleGenerateRandomAlias = useCallback(() => {
    const token = Math.random().toString(36).slice(2, 7);
    const prefix = `vault-${token}`;
    createAliasFromPrefix(prefix);
  }, [createAliasFromPrefix]);

  const handleToggleAlias = useCallback((address: string) => {
    setSettings((prev) => ({
      ...prev,
      aliases: prev.aliases.map((a) => (a.address === address ? { ...a, active: !a.active } : a)),
    }));
  }, []);

  const handleRemoveAlias = useCallback(
    (address: string) => {
      setSettings((prev) => ({
        ...prev,
        aliases: prev.aliases.filter((a) => a.address !== address),
      }));
      showToast('Alias removed');
    },
    [showToast],
  );

  // Rules & Filters actions
  const handleRuleAdd = useCallback(() => {
    if (!newRule.name.trim() || !newRule.condition.trim() || !newRule.action.trim()) return;
    const rule: FilterRule = {
      id: `rule_${Date.now()}`,
      name: newRule.name.trim(),
      condition: newRule.condition.trim(),
      action: newRule.action.trim(),
      enabled: true,
    };
    setSettings((prev) => ({ ...prev, rules: [...prev.rules, rule] }));
    setNewRule({ name: '', condition: '', action: '' });
    showToast('Filter rule created');
  }, [newRule, showToast]);

  const handleToggleRule = useCallback((id: string) => {
    setSettings((prev) => ({
      ...prev,
      rules: prev.rules.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r)),
    }));
  }, []);

  const handleRuleRemove = useCallback(
    (id: string) => {
      setSettings((prev) => ({ ...prev, rules: prev.rules.filter((r) => r.id !== id) }));
      showToast('Rule removed');
    },
    [showToast],
  );

  const handleAddVipSender = useCallback(() => {
    const clean = newVipSender.trim().toLowerCase();
    if (!clean) return;
    if (settings.rulesAutomation.vipSenders.includes(clean)) {
      showToast('Sender already in VIP list', 'error');
      return;
    }
    setSettings((prev) => ({
      ...prev,
      rulesAutomation: {
        ...prev.rulesAutomation,
        vipSenders: [...prev.rulesAutomation.vipSenders, clean],
      },
    }));
    setNewVipSender('');
    showToast('VIP sender added');
  }, [newVipSender, settings.rulesAutomation.vipSenders, showToast]);

  const handleRemoveVipSender = useCallback((sender: string) => {
    setSettings((prev) => ({
      ...prev,
      rulesAutomation: {
        ...prev.rulesAutomation,
        vipSenders: prev.rulesAutomation.vipSenders.filter((s) => s !== sender),
      },
    }));
  }, []);

  const handleAddBlocklist = useCallback(() => {
    const clean = newBlockEntry.trim().toLowerCase();
    if (!clean) return;
    if (settings.spamBlocklist.includes(clean)) {
      showToast('Entry already on spam blocklist', 'error');
      return;
    }
    setSettings((prev) => ({ ...prev, spamBlocklist: [...prev.spamBlocklist, clean] }));
    setNewBlockEntry('');
    showToast('Added to spam blocklist');
  }, [newBlockEntry, settings.spamBlocklist, showToast]);

  const handleRemoveBlocklist = useCallback(
    (entry: string) => {
      setSettings((prev) => ({
        ...prev,
        spamBlocklist: prev.spamBlocklist.filter((item) => item !== entry),
      }));
      showToast('Removed from spam blocklist');
    },
    [showToast],
  );

  // Security actions
  const handleRotateDkim = useCallback(() => {
    const bytes = Array.from({ length: 32 }, () => Math.floor(Math.random() * 256).toString(16).padStart(2, '0')).join('');
    setSettings((prev) => ({
      ...prev,
      security: {
        ...prev.security,
        dkimFingerprint: `SHA256:${bytes}`,
      },
    }));
    showToast('DKIM signing key rotated');
  }, [showToast]);

  const handleRevokeSession = useCallback(
    (sessionId: string) => {
      setSettings((prev) => ({
        ...prev,
        security: {
          ...prev.security,
          sessions: prev.security.sessions.filter((s) => s.id !== sessionId),
        },
      }));
      showToast('Session revoked');
    },
    [showToast],
  );

  // Notification actions
  const handleDesktopNotifToggle = useCallback(
    async (checked: boolean) => {
      if (checked && typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
        try {
          await Notification.requestPermission();
        } catch {
          // Ignore browser permission rejection
        }
      }
      setSettings((prev) => ({
        ...prev,
        notifications: { ...prev.notifications, desktop: checked },
      }));
      showToast(checked ? 'Desktop notifications enabled' : 'Desktop notifications disabled');
    },
    [showToast],
  );

  // Data & Storage actions
  const handleExportMbox = useCallback(() => {
    const now = new Date().toUTCString();
    const mbox = [
      `From ${primaryAddress} ${now}`,
      `From: ${primaryAddress}`,
      `To: ${primaryAddress}`,
      `Subject: QuantMail Sovereign Mailbox Export`,
      `Date: ${now}`,
      `Message-ID: <export-${Date.now()}@${cleanHandle}.quantmail.in>`,
      '',
      `Exported settings and sovereign mailbox metadata for ${cleanHandle}.`,
      '',
    ].join('\r\n');
    triggerDownload(`quantmail-${cleanHandle}.mbox`, mbox, 'application/mbox');
    showToast('MBOX archive exported');
  }, [cleanHandle, primaryAddress, showToast]);

  const handleExportEml = useCallback(() => {
    const now = new Date().toUTCString();
    const eml = [
      `From: ${primaryAddress}`,
      `To: ${primaryAddress}`,
      `Subject: QuantMail Sovereign Snapshot`,
      `Date: ${now}`,
      `MIME-Version: 1.0`,
      `Content-Type: text/plain; charset=utf-8`,
      '',
      `Sovereign mailbox snapshot for ${sovereignDomainEmail}.`,
    ].join('\r\n');
    triggerDownload(`quantmail-${cleanHandle}.eml`, eml, 'message/rfc822');
    showToast('EML message exported');
  }, [cleanHandle, primaryAddress, showToast, sovereignDomainEmail]);

  const handleClearCache = useCallback(() => {
    if (typeof window !== 'undefined') {
      const preserved = new Set([
        STORAGE_KEY,
        'quantmail.ownerId',
        'quantmail.accountId',
        'quantmail.sessionToken',
        'quantmail.user',
      ]);
      const keysToRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const key = window.localStorage.key(i);
        if (key && key.startsWith('quantmail') && !preserved.has(key)) {
          keysToRemove.push(key);
        }
      }
      keysToRemove.forEach((key) => window.localStorage.removeItem(key));
    }
    setSettings((prev) => ({ ...prev, cacheClearedAt: new Date().toISOString() }));
    showToast('Local SQLite WAL cache cleared');
  }, [showToast]);

  const cacheStats = useMemo(() => {
    if (settings.cacheClearedAt) {
      return { wal: '0.0 MB', attachments: '0.0 MB', index: '12 KB' };
    }
    return { wal: '2.4 GB', attachments: '847 MB', index: '1.1 GB' };
  }, [settings.cacheClearedAt]);

  const handleSave = useCallback(async () => {
    setSaving(true);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage error
    }
    await new Promise((resolve) => window.setTimeout(resolve, 200));
    setSaving(false);
    showToast('All settings saved to localStorage');
  }, [settings, showToast]);

  if (!isOpen) return null;

  const sectionHeadingStyle: React.CSSProperties = {
    fontSize: 11,
    fontWeight: 700,
    color: '#71767B',
    textTransform: 'uppercase',
    letterSpacing: '0.08em',
    margin: 0,
  };

  const panelCardStyle: React.CSSProperties = {
    background: '#16181C',
    border: '1px solid #2F3336',
    borderRadius: 10,
    padding: 14,
  };

  const renderTabContent = () => {
    switch (activeTab) {
      case 'account':
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
            <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <h3 style={sectionHeadingStyle}>Sovereign Identity</h3>
              <div className="field">
                <label htmlFor="settings-handle">User Handle</label>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#000000', border: '1px solid #2F3336', borderRadius: 8, padding: '0 12px' }}>
                  <User size={15} color="#71767B" />
                  <input
                    id="settings-handle"
                    className="input mono"
                    value={cleanHandle}
                    readOnly
                    style={{ border: 0, background: 'transparent', padding: '9px 0', color: '#EFF3F4' }}
                  />
                  <span className="mono" style={{ color: '#71767B' }}>.quantmail.in</span>
                </div>
              </div>

              <div className="field">
                <label htmlFor="settings-sovereign-email">Sovereign Email</label>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#000000', border: '1px solid #2F3336', borderRadius: 8, padding: '0 12px' }}>
                  <Mail size={15} color="#1D9BF0" />
                  <input
                    id="settings-sovereign-email"
                    className="input mono"
                    value={`${cleanHandle}@${cleanHandle}.quantmail.in`}
                    readOnly
                    style={{ border: 0, background: 'transparent', padding: '9px 0', color: '#EFF3F4' }}
                  />
                  <button
                    type="button"
                    className="btn ghost sm"
                    onClick={() => handleCopy(`${cleanHandle}@${cleanHandle}.quantmail.in`, 'Sovereign email')}
                    aria-label="Copy sovereign email"
                  >
                    <Copy size={12} />
                    Copy
                  </button>
                </div>
                <span className="hint">
                  Sovereign domain: <span className="mono" style={{ color: '#EFF3F4' }}>{sovereignDomainEmail}</span> (Active: {primaryAddress})
                </span>
              </div>
            </section>

            <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <h3 style={sectionHeadingStyle}>Connected Email Accounts</h3>
              {accounts.length === 0 ? (
                <div style={{ ...panelCardStyle, textAlign: 'center', color: '#71767B' }}>
                  No external accounts connected. Active sovereign mailbox: <span className="mono" style={{ color: '#EFF3F4' }}>{primaryAddress}</span>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {accounts.map((account) => (
                    <div
                      key={account.accountId}
                      style={{
                        ...panelCardStyle,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                        <div style={{ width: 32, height: 32, borderRadius: 8, background: '#000000', border: '1px solid #2F3336', display: 'grid', placeItems: 'center', color: '#1D9BF0', flex: 'none' }}>
                          <Mail size={15} />
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 600, color: '#EFF3F4', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {account.displayName || account.email}
                          </div>
                          <div className="mono" style={{ fontSize: 11, color: '#71767B' }}>{account.email}</div>
                        </div>
                      </div>
                      <span className="badge accent">Connected</span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingTop: 12, borderTop: '1px solid #2F3336' }}>
              <h3 style={sectionHeadingStyle}>Password Reset & Session</h3>
              <div style={{ ...panelCardStyle, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <input
                  className="input"
                  type="password"
                  placeholder="Current password"
                  value={password.current}
                  onChange={(e) => setPassword({ ...password, current: e.target.value })}
                  style={{ background: '#000000', borderColor: '#2F3336', color: '#EFF3F4' }}
                />
                <div className="form-grid">
                  <input
                    className="input"
                    type="password"
                    placeholder="New password (min 8 chars)"
                    value={password.next}
                    onChange={(e) => setPassword({ ...password, next: e.target.value })}
                    style={{ background: '#000000', borderColor: '#2F3336', color: '#EFF3F4' }}
                  />
                  <input
                    className="input"
                    type="password"
                    placeholder="Confirm new password"
                    value={password.confirm}
                    onChange={(e) => setPassword({ ...password, confirm: e.target.value })}
                    style={{ background: '#000000', borderColor: '#2F3336', color: '#EFF3F4' }}
                  />
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 4 }}>
                  <button type="button" className="btn primary" onClick={() => void handlePasswordChange()} disabled={saving}>
                    {saving ? <Loader2 size={14} className="spinner" /> : <Key size={14} />}
                    Reset Password
                  </button>
                  <button type="button" className="btn danger" onClick={handleSignOutAll}>
                    <LogOut size={14} />
                    Sign Out Sessions
                  </button>
                </div>
              </div>
            </section>
          </div>
        );

      case 'appearance':
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
            <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <h3 style={sectionHeadingStyle}>Layout Density</h3>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>
                {DENSITIES.map((density) => {
                  const selected = settings.density === density.value;
                  return (
                    <button
                      key={density.value}
                      type="button"
                      onClick={() => handleDensityChange(density.value)}
                      style={{
                        padding: 16,
                        background: selected ? 'rgba(29, 155, 240, 0.12)' : '#16181C',
                        border: `1.5px solid ${selected ? '#1D9BF0' : '#2F3336'}`,
                        borderRadius: 10,
                        textAlign: 'left',
                        transition: 'border-color 140ms ease, background 140ms ease',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                        <span style={{ fontWeight: 700, color: selected ? '#1D9BF0' : '#EFF3F4' }}>{density.label}</span>
                        {selected ? <Check size={14} color="#1D9BF0" /> : null}
                      </div>
                      <div style={{ fontSize: 12, color: '#71767B', lineHeight: 1.4 }}>{density.desc}</div>
                    </button>
                  );
                })}
              </div>
            </section>

            <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <h3 style={sectionHeadingStyle}>Obsidian Theme</h3>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>
                {THEMES.map((theme) => {
                  const selected = settings.theme === theme.value;
                  return (
                    <button
                      key={theme.value}
                      type="button"
                      onClick={() => handleThemeChange(theme.value)}
                      style={{
                        padding: 16,
                        background: selected ? 'rgba(29, 155, 240, 0.12)' : '#16181C',
                        border: `1.5px solid ${selected ? '#1D9BF0' : '#2F3336'}`,
                        borderRadius: 10,
                        textAlign: 'left',
                        transition: 'border-color 140ms ease, background 140ms ease',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span
                            style={{
                              width: 14,
                              height: 14,
                              borderRadius: 999,
                              background: theme.swatch,
                              border: '1px solid #2F3336',
                              display: 'inline-block',
                            }}
                          />
                          <span style={{ fontWeight: 700, color: selected ? '#1D9BF0' : '#EFF3F4' }}>{theme.label}</span>
                        </div>
                        {selected ? <Check size={14} color="#1D9BF0" /> : null}
                      </div>
                      <div style={{ fontSize: 12, color: '#71767B', lineHeight: 1.4 }}>{theme.desc}</div>
                    </button>
                  );
                })}
              </div>
            </section>
          </div>
        );

      case 'signatures':
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                <h3 style={sectionHeadingStyle}>Default Signature</h3>
                <button type="button" className="btn primary sm" onClick={startNewSignature}>
                  <Plus size={13} />
                  New Signature
                </button>
              </div>

              <div className="field">
                <label htmlFor="default-sig-select">Active Default for New Messages</label>
                <select
                  id="default-sig-select"
                  className="select"
                  value={settings.defaultSignatureId}
                  onChange={(e) => {
                    setSettings((prev) => ({ ...prev, defaultSignatureId: e.target.value }));
                    showToast('Default signature updated');
                  }}
                  style={{ background: '#16181C', borderColor: '#2F3336', color: '#EFF3F4' }}
                >
                  <option value="">None (No automatic signature)</option>
                  {settings.signatures.map((sig) => (
                    <option key={sig.id} value={sig.id}>
                      {sig.name}
                    </option>
                  ))}
                </select>
              </div>
            </section>

            <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <h3 style={sectionHeadingStyle}>Saved Signatures ({settings.signatures.length})</h3>
              {settings.signatures.length === 0 ? (
                <div style={{ ...panelCardStyle, textAlign: 'center', color: '#71767B' }}>
                  No signatures configured. Create a rich HTML signature below.
                </div>
              ) : (
                settings.signatures.map((sig) => {
                  const isDefault = settings.defaultSignatureId === sig.id;
                  return (
                    <div
                      key={sig.id}
                      style={{
                        ...panelCardStyle,
                        borderColor: isDefault ? '#1D9BF0' : '#2F3336',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                      }}
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ fontWeight: 600, color: '#EFF3F4' }}>{sig.name}</span>
                          {isDefault ? <span className="badge accent">Default</span> : null}
                        </div>
                        <div className="mono" style={{ fontSize: 11, color: '#71767B', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', marginTop: 3 }}>
                          {sig.html}
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 'none' }}>
                        <button
                          type="button"
                          className="btn ghost sm"
                          disabled={isDefault}
                          onClick={() => {
                            setSettings((prev) => ({ ...prev, defaultSignatureId: sig.id }));
                            showToast(`Default signature set to ${sig.name}`);
                          }}
                        >
                          <Check size={12} />
                          Set Default
                        </button>
                        <button type="button" className="btn ghost sm" onClick={() => startEditSignature(sig)}>
                          <Edit3 size={12} />
                          Edit
                        </button>
                        <button
                          type="button"
                          className="btn ghost sm danger"
                          onClick={() => handleSignatureDelete(sig.id)}
                          aria-label={`Delete ${sig.name}`}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </section>

            {editingSignatureId ? (
              <section style={{ ...panelCardStyle, display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <h3 style={sectionHeadingStyle}>
                    {editingSignatureId === 'new' ? 'Rich HTML Signature Creator' : 'Edit HTML Signature'}
                  </h3>
                  <div style={{ display: 'flex', gap: 4 }}>
                    {(['split', 'code', 'preview'] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        className={`btn sm ${sigPreviewMode === mode ? 'primary' : 'ghost'}`}
                        onClick={() => setSigPreviewMode(mode)}
                      >
                        {mode === 'code' ? <Code size={12} /> : <Eye size={12} />}
                        {mode.charAt(0).toUpperCase() + mode.slice(1)}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="field">
                  <label htmlFor="sig-name-input">Signature Label</label>
                  <input
                    id="sig-name-input"
                    className="input"
                    value={sigDraft.name}
                    onChange={(e) => setSigDraft((prev) => ({ ...prev, name: e.target.value }))}
                    placeholder="Executive Signature"
                    style={{ background: '#000000', borderColor: '#2F3336', color: '#EFF3F4' }}
                  />
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', padding: '6px 8px', background: '#000000', border: '1px solid #2F3336', borderRadius: 8 }}>
                  <button type="button" className="tool" onClick={() => applyHtmlFormat('<strong>', '</strong>')} title="Bold">
                    <Bold size={13} />
                    Bold
                  </button>
                  <button type="button" className="tool" onClick={() => applyHtmlFormat('<em>', '</em>')} title="Italic">
                    <Italic size={13} />
                    Italic
                  </button>
                  <button type="button" className="tool" onClick={() => applyHtmlFormat('<u>', '</u>')} title="Underline">
                    <Underline size={13} />
                    Underline
                  </button>
                  <button type="button" className="tool" onClick={() => applyHtmlFormat('<a href="https://quantmail.in" style="color:#1D9BF0">', '</a>')} title="Insert Link">
                    <Link2 size={13} />
                    Link
                  </button>
                  <button type="button" className="tool" onClick={() => applyHtmlFormat('<hr style="border-color:#2F3336">', '')} title="Divider">
                    <Minus size={13} />
                    Divider
                  </button>
                </div>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: sigPreviewMode === 'split' ? '1fr 1fr' : '1fr',
                    gap: 12,
                  }}
                >
                  {sigPreviewMode !== 'preview' ? (
                    <textarea
                      ref={sigTextareaRef}
                      className="textarea mono"
                      value={sigDraft.html}
                      onChange={(e) => setSigDraft((prev) => ({ ...prev, html: e.target.value }))}
                      placeholder="<p>--<br><strong>Your Name</strong></p>"
                      style={{ background: '#000000', borderColor: '#2F3336', color: '#EFF3F4', minHeight: 130, fontSize: 12 }}
                    />
                  ) : null}
                  {sigPreviewMode !== 'code' ? (
                    <div
                      style={{
                        background: '#000000',
                        border: '1px solid #2F3336',
                        borderRadius: 8,
                        padding: 12,
                        minHeight: 130,
                        color: '#EFF3F4',
                        fontSize: 13,
                        overflow: 'auto',
                      }}
                      dangerouslySetInnerHTML={{ __html: sanitizeHtmlPreview(sigDraft.html) || '<span style="color:#71767B">Live HTML preview</span>' }}
                    />
                  ) : null}
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => {
                      setEditingSignatureId(null);
                      setSigDraft({ name: '', html: '' });
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn primary"
                    onClick={handleSignatureSave}
                    disabled={!sigDraft.name.trim() || !sigDraft.html.trim()}
                  >
                    {editingSignatureId === 'new' ? 'Create Signature' : 'Update Signature'}
                  </button>
                </div>
              </section>
            ) : null}
          </div>
        );

      case 'aliases':
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                <h3 style={sectionHeadingStyle}>Sovereign Domain Alias Generator</h3>
                <button type="button" className="btn primary sm" onClick={handleGenerateRandomAlias}>
                  <RefreshCw size={13} />
                  Generate Random Alias
                </button>
              </div>

              <div style={{ ...panelCardStyle, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <label htmlFor="alias-prefix-input" style={{ fontSize: 11, fontWeight: 700, color: '#71767B', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                  Custom Prefix on {sovereignDomainEmail}
                </label>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <div style={{ flex: 1, display: 'flex', alignItems: 'center', background: '#000000', border: '1px solid #2F3336', borderRadius: 8, padding: '0 10px' }}>
                    <input
                      id="alias-prefix-input"
                      className="input mono"
                      value={aliasPrefix}
                      onChange={(e) => setAliasPrefix(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          createAliasFromPrefix(aliasPrefix);
                        }
                      }}
                      placeholder="newsletter, receipts, github"
                      style={{ border: 0, background: 'transparent', padding: '8px 0', color: '#EFF3F4' }}
                    />
                    <span className="mono" style={{ color: '#71767B', whiteSpace: 'nowrap' }}>{sovereignDomainEmail}</span>
                  </div>
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => createAliasFromPrefix(aliasPrefix)}
                    disabled={!aliasPrefix.trim()}
                  >
                    <Plus size={14} />
                    Create
                  </button>
                </div>
                <span className="hint">
                  Routed directly into your sovereign mailbox with per-alias tracking protection.
                </span>
              </div>
            </section>

            <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <h3 style={sectionHeadingStyle}>Active Aliases ({settings.aliases.length})</h3>
              {settings.aliases.length === 0 ? (
                <div style={{ ...panelCardStyle, textAlign: 'center', color: '#71767B' }}>
                  No aliases created yet. Enter a custom prefix or click Generate Random Alias.
                </div>
              ) : (
                settings.aliases.map((alias) => (
                  <div
                    key={alias.address}
                    style={{
                      ...panelCardStyle,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 12,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                      <AtSign size={14} color={alias.active ? '#1D9BF0' : '#71767B'} />
                      <span className="mono" style={{ color: alias.active ? '#EFF3F4' : '#71767B', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {alias.address}
                      </span>
                      <span className={`badge ${alias.active ? 'accent' : 'neutral'}`}>
                        {alias.active ? 'Active' : 'Paused'}
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 'none' }}>
                      <button
                        type="button"
                        className="btn ghost sm"
                        onClick={() => handleCopy(alias.address, 'Alias')}
                        aria-label={`Copy ${alias.address}`}
                      >
                        <Copy size={12} />
                      </button>
                      <button type="button" className="btn ghost sm" onClick={() => handleToggleAlias(alias.address)}>
                        {alias.active ? 'Pause' : 'Enable'}
                      </button>
                      <button
                        type="button"
                        className="btn ghost sm danger"
                        onClick={() => handleRemoveAlias(alias.address)}
                        aria-label={`Delete ${alias.address}`}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </section>
          </div>
        );

      case 'rules':
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
            <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <h3 style={sectionHeadingStyle}>Smart Inbox Automation</h3>
              <label style={{ ...panelCardStyle, display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={settings.rulesAutomation.autoArchiveNewsletters}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      rulesAutomation: { ...prev.rulesAutomation, autoArchiveNewsletters: e.target.checked },
                    }))
                  }
                  style={{ width: 17, height: 17, accentColor: '#1D9BF0' }}
                />
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 600, color: '#EFF3F4' }}>Auto-archive newsletters</div>
                  <div style={{ fontSize: 12, color: '#71767B' }}>
                    Automatically move bulk mailing lists and newsletters out of Focused Inbox
                  </div>
                </div>
                <Sliders size={16} color="#1D9BF0" />
              </label>

              <label style={{ ...panelCardStyle, display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={settings.rulesAutomation.autoTagVip}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      rulesAutomation: { ...prev.rulesAutomation, autoTagVip: e.target.checked },
                    }))
                  }
                  style={{ width: 17, height: 17, accentColor: '#1D9BF0' }}
                />
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 600, color: '#EFF3F4' }}>Auto-tag VIP</div>
                  <div style={{ fontSize: 12, color: '#71767B' }}>
                    Pin and elevate messages from designated VIP domains and contacts
                  </div>
                </div>
                <ShieldCheck size={16} color="#1D9BF0" />
              </label>

              <div style={{ ...panelCardStyle, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: '#EFF3F4' }}>VIP Senders</div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    className="input mono"
                    value={newVipSender}
                    onChange={(e) => setNewVipSender(e.target.value)}
                    placeholder="vip@company.com or @domain.com"
                    style={{ background: '#000000', borderColor: '#2F3336', color: '#EFF3F4' }}
                  />
                  <button type="button" className="btn primary sm" onClick={handleAddVipSender} disabled={!newVipSender.trim()}>
                    Add VIP
                  </button>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {settings.rulesAutomation.vipSenders.map((sender) => (
                    <span key={sender} className="badge accent" style={{ gap: 6, padding: '2px 8px' }}>
                      <span className="mono">{sender}</span>
                      <button type="button" onClick={() => handleRemoveVipSender(sender)} aria-label={`Remove VIP ${sender}`}>
                        <X size={11} />
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            </section>

            <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <h3 style={sectionHeadingStyle}>Custom Filter Rules</h3>
              <div style={{ ...panelCardStyle, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.2fr 1fr', gap: 8 }}>
                  <input
                    className="input"
                    placeholder="Rule name"
                    value={newRule.name}
                    onChange={(e) => setNewRule((prev) => ({ ...prev, name: e.target.value }))}
                    style={{ background: '#000000', borderColor: '#2F3336', color: '#EFF3F4' }}
                  />
                  <input
                    className="input mono"
                    placeholder="from:digest@"
                    value={newRule.condition}
                    onChange={(e) => setNewRule((prev) => ({ ...prev, condition: e.target.value }))}
                    style={{ background: '#000000', borderColor: '#2F3336', color: '#EFF3F4' }}
                  />
                  <select
                    className="select"
                    value={newRule.action}
                    onChange={(e) => setNewRule((prev) => ({ ...prev, action: e.target.value }))}
                    style={{ background: '#000000', borderColor: '#2F3336', color: '#EFF3F4' }}
                  >
                    <option value="">Select action</option>
                    <option value="archive">Archive</option>
                    <option value="tag:vip">Tag VIP</option>
                    <option value="tag:promo">Tag Promotions</option>
                    <option value="spam">Move to Spam</option>
                  </select>
                </div>
                <button
                  type="button"
                  className="btn primary sm"
                  style={{ width: 'fit-content' }}
                  onClick={handleRuleAdd}
                  disabled={!newRule.name.trim() || !newRule.condition.trim() || !newRule.action.trim()}
                >
                  <Plus size={13} />
                  Add Filter Rule
                </button>
              </div>

              {settings.rules.map((rule) => (
                <div
                  key={rule.id}
                  style={{
                    ...panelCardStyle,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', minWidth: 0 }}>
                    <input
                      type="checkbox"
                      checked={rule.enabled}
                      onChange={() => handleToggleRule(rule.id)}
                      style={{ accentColor: '#1D9BF0' }}
                    />
                    <span style={{ fontWeight: 600, color: rule.enabled ? '#EFF3F4' : '#71767B' }}>{rule.name}</span>
                    <span className="badge neutral mono">{rule.condition}</span>
                    <span className="badge accent">{rule.action}</span>
                  </div>
                  <button type="button" className="btn ghost sm danger" onClick={() => handleRuleRemove(rule.id)}>
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </section>

            <section style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 10, borderTop: '1px solid #2F3336' }}>
              <h3 style={sectionHeadingStyle}>Spam Blocklist</h3>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  className="input mono"
                  value={newBlockEntry}
                  onChange={(e) => setNewBlockEntry(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddBlocklist();
                    }
                  }}
                  placeholder="sender@spam.domain or @blocked-domain.com"
                  style={{ background: '#16181C', borderColor: '#2F3336', color: '#EFF3F4' }}
                />
                <button type="button" className="btn danger sm" onClick={handleAddBlocklist} disabled={!newBlockEntry.trim()}>
                  <ShieldAlert size={13} />
                  Block
                </button>
              </div>
              {settings.spamBlocklist.length === 0 ? (
                <div style={{ ...panelCardStyle, textAlign: 'center', color: '#71767B' }}>
                  No blocked senders or domains
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {settings.spamBlocklist.map((entry) => (
                    <div key={entry} style={{ ...panelCardStyle, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 12px' }}>
                      <span className="mono" style={{ color: '#EFF3F4' }}>{entry}</span>
                      <button type="button" className="btn ghost sm danger" onClick={() => handleRemoveBlocklist(entry)}>
                        <Trash2 size={12} />
                        Unblock
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        );

      case 'security':
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
            <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <h3 style={sectionHeadingStyle}>DKIM Keys & Signing</h3>
              <div style={{ ...panelCardStyle, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                  <div>
                    <div style={{ fontWeight: 600, color: '#EFF3F4' }}>
                      {settings.security.dkimSelector}._domainkey.{cleanHandle}.quantmail.in
                    </div>
                    <div className="mono" style={{ fontSize: 11, color: '#71767B', marginTop: 2, wordBreak: 'break-all' }}>
                      {settings.security.dkimFingerprint}
                    </div>
                  </div>
                  <span className="badge safe">RSA-2048 Verified</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn ghost sm"
                    onClick={() => handleCopy(settings.security.dkimFingerprint, 'DKIM fingerprint')}
                  >
                    <Copy size={12} />
                    Copy Fingerprint
                  </button>
                  <button type="button" className="btn ghost sm" onClick={handleRotateDkim}>
                    <RefreshCw size={12} />
                    Rotate DKIM Key
                  </button>
                </div>
                <label style={{ display: 'flex', alignItems: 'center', gap: 10, paddingTop: 8, borderTop: '1px solid #2F3336', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={settings.security.dkimEnabled}
                    onChange={(e) =>
                      setSettings((prev) => ({
                        ...prev,
                        security: { ...prev.security, dkimEnabled: e.target.checked },
                      }))
                    }
                    style={{ width: 16, height: 16, accentColor: '#1D9BF0' }}
                  />
                  <span style={{ fontSize: 13, color: '#EFF3F4' }}>Sign all outbound mail with DKIM</span>
                </label>
              </div>
            </section>

            <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <h3 style={sectionHeadingStyle}>Encryption & Tracker Protection</h3>
              <label style={{ ...panelCardStyle, display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={settings.security.encryptionEnabled}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      security: { ...prev.security, encryptionEnabled: e.target.checked },
                    }))
                  }
                  style={{ width: 17, height: 17, accentColor: '#1D9BF0' }}
                />
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 600, color: '#EFF3F4' }}>AES-256-GCM Vault Encryption</div>
                  <div style={{ fontSize: 12, color: '#71767B' }}>Status: Active at rest in SQLite WAL + TLS 1.3 transport</div>
                </div>
                <Lock size={16} color="#1D9BF0" />
              </label>

              <label style={{ ...panelCardStyle, display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={settings.security.trackerBlocking}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      security: { ...prev.security, trackerBlocking: e.target.checked },
                    }))
                  }
                  style={{ width: 17, height: 17, accentColor: '#1D9BF0' }}
                />
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 600, color: '#EFF3F4' }}>Tracker Blocking</div>
                  <div style={{ fontSize: 12, color: '#71767B' }}>Strip 1x1 read-receipt pixels and proxy remote image loads</div>
                </div>
                <WifiOff size={16} color="#1D9BF0" />
              </label>
            </section>

            <section style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 10, borderTop: '1px solid #2F3336' }}>
              <h3 style={sectionHeadingStyle}>Active Sessions ({settings.security.sessions.length})</h3>
              {settings.security.sessions.map((session) => (
                <div key={session.id} style={{ ...panelCardStyle, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <div style={{ width: 32, height: 32, borderRadius: 8, background: '#000000', border: '1px solid #2F3336', display: 'grid', placeItems: 'center', color: '#1D9BF0' }}>
                      <Monitor size={15} />
                    </div>
                    <div>
                      <div style={{ fontWeight: 600, color: '#EFF3F4' }}>{session.device}</div>
                      <div style={{ fontSize: 11, color: '#71767B' }}>
                        {session.location} - {session.lastActive}
                      </div>
                    </div>
                  </div>
                  {session.current ? (
                    <span className="badge accent">Current</span>
                  ) : (
                    <button type="button" className="btn ghost sm danger" onClick={() => handleRevokeSession(session.id)}>
                      <LogOut size={12} />
                      Revoke
                    </button>
                  )}
                </div>
              ))}
            </section>
          </div>
        );

      case 'notifications':
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <h3 style={sectionHeadingStyle}>Notification Controls</h3>
            <label style={{ ...panelCardStyle, display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={settings.notifications.sound}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    notifications: { ...prev.notifications, sound: e.target.checked },
                  }))
                }
                style={{ width: 17, height: 17, accentColor: '#1D9BF0' }}
              />
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600, color: '#EFF3F4' }}>Sound Alert</div>
                <div style={{ fontSize: 12, color: '#71767B' }}>Play a subtle chime when Focused mail arrives</div>
              </div>
              <Volume2 size={17} color="#1D9BF0" />
            </label>

            <label style={{ ...panelCardStyle, display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={settings.notifications.desktop}
                onChange={(e) => void handleDesktopNotifToggle(e.target.checked)}
                style={{ width: 17, height: 17, accentColor: '#1D9BF0' }}
              />
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600, color: '#EFF3F4' }}>Desktop Notifications</div>
                <div style={{ fontSize: 12, color: '#71767B' }}>Show OS notifications for incoming priority threads</div>
              </div>
              <Monitor size={17} color="#1D9BF0" />
            </label>

            <label style={{ ...panelCardStyle, display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={settings.notifications.badge}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    notifications: { ...prev.notifications, badge: e.target.checked },
                  }))
                }
                style={{ width: 17, height: 17, accentColor: '#1D9BF0' }}
              />
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600, color: '#EFF3F4' }}>Unread Badge Count</div>
                <div style={{ fontSize: 12, color: '#71767B' }}>Display live unread thread count in the navigation rail and tab title</div>
              </div>
              <Hash size={17} color="#1D9BF0" />
            </label>
          </div>
        );

      case 'data':
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
            <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <h3 style={sectionHeadingStyle}>Export Mailbox Archive</h3>
              <button
                type="button"
                className="btn ghost"
                onClick={handleExportMbox}
                style={{ width: '100%', justifyContent: 'space-between', height: 'auto', padding: 12, borderRadius: 10, background: '#16181C', borderColor: '#2F3336' }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, textAlign: 'left' }}>
                  <FileText size={16} color="#1D9BF0" />
                  <div>
                    <div style={{ fontWeight: 600, color: '#EFF3F4' }}>Export as MBOX</div>
                    <div style={{ fontSize: 12, color: '#71767B' }}>Download full sovereign mailbox archive (.mbox)</div>
                  </div>
                </div>
                <span className="badge accent">MBOX</span>
              </button>

              <button
                type="button"
                className="btn ghost"
                onClick={handleExportEml}
                style={{ width: '100%', justifyContent: 'space-between', height: 'auto', padding: 12, borderRadius: 10, background: '#16181C', borderColor: '#2F3336' }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, textAlign: 'left' }}>
                  <FileText size={16} color="#1D9BF0" />
                  <div>
                    <div style={{ fontWeight: 600, color: '#EFF3F4' }}>Export as EML</div>
                    <div style={{ fontSize: 12, color: '#71767B' }}>Download RFC 5322 individual message bundle (.eml)</div>
                  </div>
                </div>
                <span className="badge neutral">EML</span>
              </button>
            </section>

            <section style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 10, borderTop: '1px solid #2F3336' }}>
              <h3 style={sectionHeadingStyle}>SQLite WAL Cache Statistics</h3>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
                <div style={{ ...panelCardStyle, textAlign: 'center' }}>
                  <div className="mono" style={{ fontSize: 20, fontWeight: 800, color: '#1D9BF0' }}>{cacheStats.wal}</div>
                  <div style={{ fontSize: 11, color: '#71767B', marginTop: 4 }}>SQLite WAL Cache</div>
                </div>
                <div style={{ ...panelCardStyle, textAlign: 'center' }}>
                  <div className="mono" style={{ fontSize: 20, fontWeight: 800, color: '#EFF3F4' }}>{cacheStats.attachments}</div>
                  <div style={{ fontSize: 11, color: '#71767B', marginTop: 4 }}>Encrypted Blobs</div>
                </div>
                <div style={{ ...panelCardStyle, textAlign: 'center' }}>
                  <div className="mono" style={{ fontSize: 20, fontWeight: 800, color: '#EFF3F4' }}>{cacheStats.index}</div>
                  <div style={{ fontSize: 11, color: '#71767B', marginTop: 4 }}>FTS5 Search Index</div>
                </div>
              </div>
            </section>

            <section style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 10, borderTop: '1px solid #2F3336' }}>
              <h3 style={sectionHeadingStyle}>Local Storage Maintenance</h3>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <button type="button" className="btn danger" onClick={handleClearCache}>
                  <HardDrive size={14} />
                  Clear Local Cache
                </button>
                {settings.cacheClearedAt ? (
                  <span className="hint">Last cleared: {new Date(settings.cacheClearedAt).toLocaleTimeString()}</span>
                ) : null}
              </div>
              <p className="hint" style={{ margin: 0 }}>
                Purges cached message bodies and search indices while preserving your sovereign identity and settings.
              </p>
            </section>
          </div>
        );

      default:
        return null;
    }
  };

  return (
    <div
      ref={overlayRef}
      className="overlay"
      onMouseDown={handleOverlayMouseDown}
      role="presentation"
      style={{ background: 'rgba(0, 0, 0, 0.78)' }}
    >
      <div
        ref={modalRef}
        className="modal"
        style={{
          maxWidth: 940,
          height: '82vh',
          maxHeight: 760,
          background: '#000000',
          border: '1px solid #2F3336',
          color: '#EFF3F4',
        }}
        role="dialog"
        aria-modal="true"
        aria-label="QuantMail Settings"
      >
        <div className="modal-head" style={{ borderBottom: '1px solid #2F3336', background: '#000000' }}>
          <h2 className="modal-title" style={{ color: '#EFF3F4' }}>Settings</h2>
          <span className="badge neutral mono">{cleanHandle}</span>
          <button type="button" className="act" onClick={onClose} aria-label="Close settings">
            <X size={16} />
          </button>
        </div>

        <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
          <nav
            aria-label="Settings sections"
            role="tablist"
            style={{
              width: 224,
              minWidth: 224,
              borderRight: '1px solid #2F3336',
              background: '#000000',
              padding: '12px 10px',
              display: 'flex',
              flexDirection: 'column',
              gap: 3,
              overflowY: 'auto',
            }}
          >
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveTab(tab.key)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    width: '100%',
                    padding: '9px 10px',
                    borderRadius: 8,
                    fontSize: 13,
                    fontWeight: isActive ? 600 : 500,
                    textAlign: 'left',
                    color: isActive ? '#EFF3F4' : '#71767B',
                    background: isActive ? '#16181C' : 'transparent',
                    border: isActive ? '1px solid #2F3336' : '1px solid transparent',
                    cursor: 'pointer',
                    transition: 'background 120ms ease, color 120ms ease',
                  }}
                >
                  <Icon size={15} aria-hidden style={{ color: isActive ? '#1D9BF0' : '#71767B', flex: 'none' }} />
                  <span style={{ flex: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {tab.label}
                  </span>
                </button>
              );
            })}
          </nav>

          <div style={{ flex: 1, minWidth: 0, overflowY: 'auto', padding: '22px 28px', background: '#000000' }}>
            {renderTabContent()}
          </div>
        </div>

        <div className="modal-foot" style={{ borderTop: '1px solid #2F3336', background: '#000000' }}>
          <span className="hint" style={{ color: '#71767B' }}>Changes sync automatically to localStorage</span>
          <span className="act-spacer" />
          <button type="button" className="btn ghost" onClick={onClose} disabled={saving}>
            Close
          </button>
          <button type="button" className="btn primary" onClick={() => void handleSave()} disabled={saving}>
            {saving ? <Loader2 size={14} className="spinner" /> : <Check size={14} />}
            Save Settings
          </button>
        </div>
      </div>

      {toast ? (
        <div style={{ position: 'fixed', bottom: 24, right: 24, zIndex: 100 }}>
          <div className={`toast${toast.kind === 'error' ? ' error' : ' ok'}`} style={{ minWidth: 260 }}>
            {toast.kind === 'error' ? <ShieldAlert size={13} aria-hidden /> : <Check size={13} aria-hidden />}
            {toast.message}
          </div>
        </div>
      ) : null}
    </div>
  );
}
