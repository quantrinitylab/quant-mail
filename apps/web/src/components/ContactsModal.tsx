'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Check,
  Copy,
  Edit3,
  FileText,
  Mail,
  MessageSquare,
  Phone,
  Plus,
  Search,
  Send,
  Star,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { MailThreadSummary } from '@/lib/api';

export type ContactCategory = 'Team' | 'External';
export type ContactFilter = 'All' | 'VIP' | 'Team' | 'External';

export interface ContactThreadRef {
  threadId: string;
  subject: string;
  dateLabel: string;
  snippet: string;
}

export interface ContactRecord {
  id: string;
  name: string;
  emails: string[];
  company: string;
  category: ContactCategory;
  vip: boolean;
  phone: string;
  notes: string;
  recentThreads?: ContactThreadRef[];
  createdAt: string;
  updatedAt: string;
}

export interface ContactsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCompose?: (email: string, name?: string) => void;
  threads?: MailThreadSummary[];
  onSelectThread?: (threadId: string) => void;
}

const STORAGE_KEY = 'quantmail.contacts';

const FILTER_TABS: ContactFilter[] = ['All', 'VIP', 'Team', 'External'];

const AVATAR_PALETTE: Array<{ bg: string; fg: string; border: string }> = [
  { bg: 'rgba(29, 155, 240, 0.16)', fg: '#1D9BF0', border: 'rgba(29, 155, 240, 0.45)' },
  { bg: 'rgba(0, 186, 124, 0.16)', fg: '#00BA7C', border: 'rgba(0, 186, 124, 0.45)' },
  { bg: 'rgba(255, 122, 0, 0.16)', fg: '#FF7A00', border: 'rgba(255, 122, 0, 0.45)' },
  { bg: 'rgba(139, 92, 246, 0.18)', fg: '#A78BFA', border: 'rgba(139, 92, 246, 0.45)' },
  { bg: 'rgba(236, 72, 153, 0.16)', fg: '#F472B6', border: 'rgba(236, 72, 153, 0.45)' },
  { bg: 'rgba(56, 189, 248, 0.16)', fg: '#38BDF8', border: 'rgba(56, 189, 248, 0.45)' },
];

const SEED_CONTACTS: ContactRecord[] = [
  {
    id: 'contact-founder',
    name: 'Founder',
    emails: ['founder@quantmail.in'],
    company: 'quantmail.in',
    category: 'Team',
    vip: true,
    phone: '+1 (415) 555-0101',
    notes: 'Sovereign inbox owner and architecture lead. Prioritize product, infrastructure, and partner escalations.',
    recentThreads: [
      {
        threadId: 'seed-founder-1',
        subject: 'Q4 Sovereign Release & Obsidian UI Review',
        dateLabel: 'Today',
        snippet: 'Finalizing keyboard-first triage shortcuts, DKIM defaults, and local storage vault checks.',
      },
      {
        threadId: 'seed-founder-2',
        subject: 'Mox WebAPI Latency Telemetry',
        dateLabel: '2d ago',
        snippet: 'P99 thread fetch holding steady under 18ms across sovereign nodes.',
      },
    ],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'contact-quanty',
    name: 'Quanty AI',
    emails: ['quanty@quantmail.in'],
    company: 'quantmail.in',
    category: 'Team',
    vip: true,
    phone: '',
    notes: 'Sovereign AI copilot for thread summarization, reply suggestions, and tone rewriting.',
    recentThreads: [
      {
        threadId: 'seed-quanty-1',
        subject: 'Daily Focused Inbox Briefing',
        dateLabel: 'Today',
        snippet: '3 priority threads summarized with suggested follow-up actions.',
      },
      {
        threadId: 'seed-quanty-2',
        subject: 'Rewrite Model Calibration Notes',
        dateLabel: '4d ago',
        snippet: 'Concise and formal preset benchmarks verified against zero-retention policy.',
      },
    ],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'contact-security',
    name: 'Security Team',
    emails: ['security@quantmail.in', 'abuse@quantmail.in'],
    company: 'quantmail.in',
    category: 'Team',
    vip: false,
    phone: '+1 (415) 555-0199',
    notes: 'Phishing triage, DKIM/DMARC rotation, and AES-256-GCM vault key custody escalation desk.',
    recentThreads: [
      {
        threadId: 'seed-security-1',
        subject: 'DKIM Selector qm1 Verification Complete',
        dateLabel: 'Yesterday',
        snippet: 'All outbound domain records passed SPF, DKIM, DMARC, and MTA-STS checks.',
      },
    ],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

function hashString(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash * 31 + value.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

function getAvatarTone(seed: string): { bg: string; fg: string; border: string } {
  const index = hashString(seed.toLowerCase()) % AVATAR_PALETTE.length;
  return AVATAR_PALETTE[index] ?? AVATAR_PALETTE[0];
}

function getInitials(name: string, email: string): string {
  const source = name.trim() || email.trim();
  const parts = source
    .replace(/["'<>]/g, ' ')
    .split(/[\s._@-]+/)
    .filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]?.charAt(0) ?? ''}${parts[1]?.charAt(0) ?? ''}`.toUpperCase();
  }
  return (parts[0] ?? source).slice(0, 2).toUpperCase() || '?';
}

function inferDomain(email: string): string {
  const atIndex = email.indexOf('@');
  if (atIndex === -1) return 'quantmail.in';
  return email.slice(atIndex + 1).trim().toLowerCase() || 'quantmail.in';
}

function normalizeContacts(raw: unknown): ContactRecord[] {
  if (!Array.isArray(raw)) return SEED_CONTACTS;
  const parsed: ContactRecord[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Partial<ContactRecord> & { email?: string };
    const emails = Array.isArray(record.emails)
      ? record.emails.map((e) => String(e).trim()).filter(Boolean)
      : typeof record.email === 'string' && record.email.trim()
        ? [record.email.trim()]
        : [];
    if (typeof record.name !== 'string' || !record.name.trim() || emails.length === 0) continue;
    const primaryEmail = emails[0] ?? '';
    parsed.push({
      id: typeof record.id === 'string' && record.id ? record.id : `contact-${Date.now()}-${parsed.length}`,
      name: record.name.trim(),
      emails,
      company: typeof record.company === 'string' && record.company.trim() ? record.company.trim() : inferDomain(primaryEmail),
      category: record.category === 'External' ? 'External' : 'Team',
      vip: Boolean(record.vip),
      phone: typeof record.phone === 'string' ? record.phone : '',
      notes: typeof record.notes === 'string' ? record.notes : '',
      recentThreads: Array.isArray(record.recentThreads) ? record.recentThreads : undefined,
      createdAt: typeof record.createdAt === 'string' ? record.createdAt : new Date().toISOString(),
      updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : new Date().toISOString(),
    });
  }
  return parsed.length > 0 ? parsed : SEED_CONTACTS;
}

function formatThreadTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

interface ContactDraft {
  name: string;
  emailsText: string;
  company: string;
  category: ContactCategory;
  vip: boolean;
  phone: string;
  notes: string;
}

const EMPTY_DRAFT: ContactDraft = {
  name: '',
  emailsText: '',
  company: '',
  category: 'External',
  vip: false,
  phone: '',
  notes: '',
};

export default function ContactsModal({
  isOpen,
  onClose,
  onCompose,
  threads,
  onSelectThread,
}: ContactsModalProps) {
  const [contacts, setContacts] = useState<ContactRecord[]>(SEED_CONTACTS);
  const [hydrated, setHydrated] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<ContactFilter>('All');
  const [selectedId, setSelectedId] = useState<string>(SEED_CONTACTS[0]?.id ?? '');
  const [formMode, setFormMode] = useState<'none' | 'create' | 'edit'>('none');
  const [draft, setDraft] = useState<ContactDraft>(EMPTY_DRAFT);
  const [formError, setFormError] = useState<string | null>(null);
  const [copiedEmail, setCopiedEmail] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let initial = SEED_CONTACTS;
    try {
      const stored = window.localStorage.getItem(STORAGE_KEY);
      if (stored) {
        initial = normalizeContacts(JSON.parse(stored));
      } else {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(SEED_CONTACTS));
      }
    } catch {
      initial = SEED_CONTACTS;
    }
    setContacts(initial);
    setSelectedId((prev) => (initial.some((c) => c.id === prev) ? prev : (initial[0]?.id ?? '')));
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(contacts));
    } catch {
      // Ignore storage quota errors
    }
  }, [contacts, hydrated]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (formMode !== 'none') {
          setFormMode('none');
          setFormError(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.setTimeout(() => searchInputRef.current?.focus(), 0);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [formMode, isOpen, onClose]);

  const filteredContacts = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return contacts.filter((contact) => {
      if (filter === 'VIP' && !contact.vip) return false;
      if (filter === 'Team' && contact.category !== 'Team') return false;
      if (filter === 'External' && contact.category !== 'External') return false;
      if (!needle) return true;
      return (
        contact.name.toLowerCase().includes(needle) ||
        contact.company.toLowerCase().includes(needle) ||
        contact.phone.toLowerCase().includes(needle) ||
        contact.notes.toLowerCase().includes(needle) ||
        contact.emails.some((email) => email.toLowerCase().includes(needle))
      );
    });
  }, [contacts, filter, search]);

  const selectedContact = useMemo(
    () => contacts.find((c) => c.id === selectedId) ?? filteredContacts[0] ?? null,
    [contacts, filteredContacts, selectedId],
  );

  const matchingThreads = useMemo<ContactThreadRef[]>(() => {
    if (!selectedContact) return [];
    const emailSet = new Set(selectedContact.emails.map((e) => e.trim().toLowerCase()));
    if (threads && threads.length > 0) {
      const liveMatches = threads
        .filter((thread) => {
          const sender = thread.primarySender.toLowerCase();
          if (Array.from(emailSet).some((addr) => sender.includes(addr))) return true;
          return thread.participants.some((p) => {
            const lower = p.toLowerCase();
            return Array.from(emailSet).some((addr) => lower.includes(addr));
          });
        })
        .slice(0, 5)
        .map((thread) => ({
          threadId: thread.threadId,
          subject: thread.subject || '(no subject)',
          dateLabel: formatThreadTime(thread.lastMessageAt),
          snippet: thread.snippet,
        }));
      if (liveMatches.length > 0) return liveMatches;
    }
    return selectedContact.recentThreads ?? [];
  }, [selectedContact, threads]);

  const handleToggleVip = useCallback((contactId: string, event: React.MouseEvent) => {
    event.stopPropagation();
    setContacts((prev) =>
      prev.map((c) =>
        c.id === contactId ? { ...c, vip: !c.vip, updatedAt: new Date().toISOString() } : c,
      ),
    );
  }, []);

  const openCreateForm = useCallback(() => {
    setFormMode('create');
    setDraft(EMPTY_DRAFT);
    setFormError(null);
  }, []);

  const openEditForm = useCallback((contact: ContactRecord) => {
    setFormMode('edit');
    setDraft({
      name: contact.name,
      emailsText: contact.emails.join(', '),
      company: contact.company,
      category: contact.category,
      vip: contact.vip,
      phone: contact.phone,
      notes: contact.notes,
    });
    setFormError(null);
  }, []);

  const handleSaveContact = useCallback(
    (event: React.FormEvent) => {
      event.preventDefault();
      const cleanName = draft.name.trim();
      const parsedEmails = draft.emailsText
        .split(/[,;\n]/)
        .map((part) => part.trim())
        .filter(Boolean);

      if (!cleanName) {
        setFormError('Full name is required.');
        return;
      }
      if (parsedEmails.length === 0 || !parsedEmails.every((addr) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr))) {
        setFormError('Provide at least one valid email address.');
        return;
      }

      const now = new Date().toISOString();
      const company = draft.company.trim() || inferDomain(parsedEmails[0] ?? '');

      if (formMode === 'edit' && selectedContact) {
        setContacts((prev) =>
          prev.map((c) =>
            c.id === selectedContact.id
              ? {
                  ...c,
                  name: cleanName,
                  emails: parsedEmails,
                  company,
                  category: draft.category,
                  vip: draft.vip,
                  phone: draft.phone.trim(),
                  notes: draft.notes.trim(),
                  updatedAt: now,
                }
              : c,
          ),
        );
        setFormMode('none');
        setFormError(null);
        return;
      }

      const created: ContactRecord = {
        id: `contact-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: cleanName,
        emails: parsedEmails,
        company,
        category: draft.category,
        vip: draft.vip,
        phone: draft.phone.trim(),
        notes: draft.notes.trim(),
        recentThreads: [],
        createdAt: now,
        updatedAt: now,
      };
      setContacts((prev) => [created, ...prev]);
      setSelectedId(created.id);
      setFormMode('none');
      setFormError(null);
    },
    [draft, formMode, selectedContact],
  );

  const handleDeleteContact = useCallback(
    (contactId: string) => {
      setContacts((prev) => {
        const next = prev.filter((c) => c.id !== contactId);
        if (selectedId === contactId) {
          setSelectedId(next[0]?.id ?? '');
        }
        return next;
      });
      setFormMode('none');
    },
    [selectedId],
  );

  const handleCopyEmail = useCallback((email: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(email);
      setCopiedEmail(email);
      window.setTimeout(() => {
        setCopiedEmail((curr) => (curr === email ? null : curr));
      }, 1800);
    }
  }, []);

  if (!isOpen) return null;

  return (
    <div
      className="overlay"
      role="presentation"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
      style={{ background: 'var(--overlay)' }}
    >
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label="Contacts & Directory"
        style={{
          maxWidth: 940,
          height: '82vh',
          maxHeight: 740,
          background: 'var(--obsidian)',
          border: '1px solid var(--border)',
          color: 'var(--text)',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div
          className="modal-head"
          style={{
            borderBottom: '1px solid var(--border)',
            background: 'var(--obsidian)',
            flexWrap: 'wrap',
            gap: 10,
            padding: '14px 16px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginRight: 6 }}>
            <Users size={17} color="var(--accent)" aria-hidden />
            <h2 className="modal-title" style={{ color: 'var(--text)', margin: 0 }}>
              Contacts &amp; Directory
            </h2>
            <span className="badge neutral mono">{contacts.length}</span>
          </div>

          <div
            style={{
              flex: '1 1 220px',
              minWidth: 180,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              height: 34,
              padding: '0 10px',
              borderRadius: 999,
              background: 'var(--card)',
              border: '1px solid var(--border)',
            }}
          >
            <Search size={14} color="var(--muted)" aria-hidden />
            <input
              ref={searchInputRef}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, email, domain..."
              aria-label="Search contacts"
              style={{
                flex: 1,
                minWidth: 0,
                background: 'transparent',
                border: 0,
                outline: 'none',
                fontSize: 13,
                color: 'var(--text)',
              }}
            />
            {search ? (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                style={{ color: 'var(--muted)', display: 'grid', placeItems: 'center' }}
              >
                <X size={13} aria-hidden />
              </button>
            ) : null}
          </div>

          <div
            role="tablist"
            aria-label="Contact category filter"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 3,
              padding: 3,
              borderRadius: 999,
              background: 'var(--card)',
              border: '1px solid var(--border)',
            }}
          >
            {FILTER_TABS.map((tab) => {
              const active = filter === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(tab)}
                  style={{
                    padding: '4px 10px',
                    borderRadius: 999,
                    fontSize: 12,
                    fontWeight: 600,
                    color: active ? 'var(--obsidian)' : 'var(--muted)',
                    background: active ? 'var(--text)' : 'transparent',
                    transition: 'background 120ms ease, color 120ms ease',
                  }}
                >
                  {tab}
                </button>
              );
            })}
          </div>

          <button type="button" className="btn primary sm" onClick={openCreateForm}>
            <Plus size={14} aria-hidden />
            New Contact
          </button>

          <button type="button" className="act" onClick={onClose} aria-label="Close contacts">
            <X size={16} aria-hidden />
          </button>
        </div>

        {/* Two-column body */}
        <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
          {/* Left contact list */}
          <div
            style={{
              width: 340,
              minWidth: 260,
              borderRight: '1px solid var(--border)',
              background: 'var(--obsidian)',
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            {filteredContacts.length === 0 ? (
              <div
                style={{
                  padding: '48px 20px',
                  textAlign: 'center',
                  color: 'var(--muted)',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 10,
                }}
              >
                <Users size={24} color="var(--muted)" aria-hidden />
                <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>No matching contacts</div>
                <div style={{ fontSize: 12 }}>
                  Adjust your filter or add a new contact to your directory.
                </div>
              </div>
            ) : (
              filteredContacts.map((contact) => {
                const primaryEmail = contact.emails[0] ?? '';
                const isSelected = formMode !== 'create' && selectedContact?.id === contact.id;
                const tone = getAvatarTone(contact.name || primaryEmail);
                const initials = getInitials(contact.name, primaryEmail);

                return (
                  <div
                    key={contact.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      setSelectedId(contact.id);
                      if (formMode !== 'none') {
                        setFormMode('none');
                        setFormError(null);
                      }
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        setSelectedId(contact.id);
                        if (formMode !== 'none') {
                          setFormMode('none');
                          setFormError(null);
                        }
                      }
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 11,
                      padding: '12px 14px',
                      borderBottom: '1px solid var(--border)',
                      background: isSelected ? 'var(--card)' : 'transparent',
                      borderLeft: isSelected ? '2px solid var(--accent)' : '2px solid transparent',
                      cursor: 'pointer',
                      transition: 'background 120ms ease',
                    }}
                  >
                    <div
                      style={{
                        width: 38,
                        height: 38,
                        borderRadius: 10,
                        background: tone.bg,
                        color: tone.fg,
                        border: `1px solid ${tone.border}`,
                        display: 'grid',
                        placeItems: 'center',
                        fontSize: 12,
                        fontWeight: 800,
                        letterSpacing: '0.02em',
                        flex: 'none',
                      }}
                    >
                      {initials}
                    </div>

                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span
                          style={{
                            fontSize: 13.5,
                            fontWeight: 700,
                            color: 'var(--text)',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {contact.name}
                        </span>
                        <span
                          style={{
                            fontSize: 10,
                            fontWeight: 700,
                            padding: '1px 6px',
                            borderRadius: 999,
                            border: '1px solid var(--border)',
                            color: contact.category === 'Team' ? 'var(--accent)' : 'var(--muted)',
                            background: contact.category === 'Team' ? 'color-mix(in srgb, var(--accent) 12%, transparent)' : 'var(--card)',
                            flex: 'none',
                          }}
                        >
                          {contact.category}
                        </span>
                      </div>

                      <div
                        className="mono"
                        style={{
                          fontSize: 11.5,
                          color: 'var(--muted)',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          marginTop: 2,
                        }}
                      >
                        {primaryEmail}
                      </div>

                      <div
                        style={{
                          fontSize: 11,
                          color: 'var(--muted)',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 4,
                          marginTop: 2,
                        }}
                      >
                        <Building2 size={11} aria-hidden />
                        <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {contact.company}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(event) => handleToggleVip(contact.id, event)}
                      aria-label={contact.vip ? `Remove ${contact.name} from VIP` : `Mark ${contact.name} as VIP`}
                      title={contact.vip ? 'VIP contact' : 'Mark as VIP'}
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: 999,
                        display: 'grid',
                        placeItems: 'center',
                        color: contact.vip ? 'var(--accent)' : 'var(--muted)',
                        background: contact.vip ? 'color-mix(in srgb, var(--accent) 12%, transparent)' : 'transparent',
                        flex: 'none',
                      }}
                    >
                      <Star size={14} fill={contact.vip ? 'var(--accent)' : 'none'} aria-hidden />
                    </button>
                  </div>
                );
              })
            )}
          </div>

          {/* Right detail / form panel */}
          <div
            style={{
              flex: 1,
              minWidth: 0,
              overflowY: 'auto',
              padding: 22,
              background: 'var(--obsidian)',
            }}
          >
            {formMode !== 'none' ? (
              <form onSubmit={handleSaveContact} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <UserPlus size={16} color="var(--accent)" aria-hidden />
                    <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: 'var(--text)' }}>
                      {formMode === 'create' ? 'Add New Contact' : `Edit ${selectedContact?.name ?? 'Contact'}`}
                    </h3>
                  </div>
                  <button
                    type="button"
                    className="btn ghost sm"
                    onClick={() => {
                      setFormMode('none');
                      setFormError(null);
                    }}
                  >
                    Cancel
                  </button>
                </div>

                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="contact-name">Full Name</label>
                    <input
                      id="contact-name"
                      className="input"
                      value={draft.name}
                      onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
                      placeholder="Ada Lovelace"
                      style={{ background: 'var(--card)', borderColor: 'var(--border)', color: 'var(--text)' }}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="contact-company">Company / Domain</label>
                    <input
                      id="contact-company"
                      className="input"
                      value={draft.company}
                      onChange={(e) => setDraft((prev) => ({ ...prev, company: e.target.value }))}
                      placeholder="quantmail.in"
                      style={{ background: 'var(--card)', borderColor: 'var(--border)', color: 'var(--text)' }}
                    />
                  </div>
                </div>

                <div className="field">
                  <label htmlFor="contact-emails">Email Addresses (comma-separated)</label>
                  <input
                    id="contact-emails"
                    className="input mono"
                    value={draft.emailsText}
                    onChange={(e) => setDraft((prev) => ({ ...prev, emailsText: e.target.value }))}
                    placeholder="ada@quantmail.in, ada.lovelace@example.com"
                    style={{ background: 'var(--card)', borderColor: 'var(--border)', color: 'var(--text)' }}
                  />
                </div>

                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="contact-phone">Phone</label>
                    <input
                      id="contact-phone"
                      className="input"
                      value={draft.phone}
                      onChange={(e) => setDraft((prev) => ({ ...prev, phone: e.target.value }))}
                      placeholder="+1 (415) 555-0140"
                      style={{ background: 'var(--card)', borderColor: 'var(--border)', color: 'var(--text)' }}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="contact-category">Category</label>
                    <select
                      id="contact-category"
                      className="select"
                      value={draft.category}
                      onChange={(e) => setDraft((prev) => ({ ...prev, category: e.target.value as ContactCategory }))}
                      style={{ background: 'var(--card)', borderColor: 'var(--border)', color: 'var(--text)' }}
                    >
                      <option value="Team">Team</option>
                      <option value="External">External</option>
                    </select>
                  </div>
                </div>

                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '10px 12px',
                    borderRadius: 10,
                    background: 'var(--card)',
                    border: '1px solid var(--border)',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={draft.vip}
                    onChange={(e) => setDraft((prev) => ({ ...prev, vip: e.target.checked }))}
                    style={{ accentColor: 'var(--accent)', width: 16, height: 16 }}
                  />
                  <Star size={14} color="var(--accent)" fill={draft.vip ? 'var(--accent)' : 'none'} aria-hidden />
                  <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>Mark as VIP contact</span>
                </label>

                <div className="field">
                  <label htmlFor="contact-notes">Notes</label>
                  <textarea
                    id="contact-notes"
                    className="textarea"
                    value={draft.notes}
                    onChange={(e) => setDraft((prev) => ({ ...prev, notes: e.target.value }))}
                    placeholder="Context, role, timezone, or preferences..."
                    style={{ background: 'var(--card)', borderColor: 'var(--border)', color: 'var(--text)', minHeight: 96 }}
                  />
                </div>

                {formError ? <div className="inline-error">{formError}</div> : null}

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => {
                      setFormMode('none');
                      setFormError(null);
                    }}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="btn primary">
                    <Check size={14} aria-hidden />
                    {formMode === 'create' ? 'Save Contact' : 'Update Contact'}
                  </button>
                </div>
              </form>
            ) : selectedContact ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
                {/* Identity header */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    justifyContent: 'space-between',
                    gap: 14,
                    padding: 16,
                    borderRadius: 12,
                    background: 'var(--card)',
                    border: '1px solid var(--border)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 14, minWidth: 0 }}>
                    {(() => {
                      const primaryEmail = selectedContact.emails[0] ?? '';
                      const tone = getAvatarTone(selectedContact.name || primaryEmail);
                      return (
                        <div
                          style={{
                            width: 52,
                            height: 52,
                            borderRadius: 14,
                            background: tone.bg,
                            color: tone.fg,
                            border: `1px solid ${tone.border}`,
                            display: 'grid',
                            placeItems: 'center',
                            fontSize: 17,
                            fontWeight: 800,
                            flex: 'none',
                          }}
                        >
                          {getInitials(selectedContact.name, primaryEmail)}
                        </div>
                      );
                    })()}
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: 'var(--text)' }}>
                          {selectedContact.name}
                        </h3>
                        {selectedContact.vip ? (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              fontSize: 10.5,
                              fontWeight: 700,
                              padding: '2px 8px',
                              borderRadius: 999,
                              color: 'var(--accent)',
                              background: 'color-mix(in srgb, var(--accent) 14%, transparent)',
                              border: '1px solid color-mix(in srgb, var(--accent) 40%, transparent)',
                            }}
                          >
                            <Star size={10} fill="var(--accent)" aria-hidden />
                            VIP
                          </span>
                        ) : null}
                        <span
                          style={{
                            fontSize: 10.5,
                            fontWeight: 700,
                            padding: '2px 8px',
                            borderRadius: 999,
                            color: 'var(--muted)',
                            background: 'var(--obsidian)',
                            border: '1px solid var(--border)',
                          }}
                        >
                          {selectedContact.category}
                        </span>
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          marginTop: 4,
                          fontSize: 12.5,
                          color: 'var(--muted)',
                        }}
                      >
                        <Building2 size={13} aria-hidden />
                        <span>{selectedContact.company}</span>
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn primary sm"
                      onClick={() => {
                        const primary = selectedContact.emails[0];
                        if (!primary) return;
                        if (onCompose) {
                          onCompose(primary, selectedContact.name);
                        } else {
                          handleCopyEmail(primary);
                        }
                      }}
                    >
                      <Send size={13} aria-hidden />
                      Compose Email
                    </button>
                    <button
                      type="button"
                      className="btn ghost sm"
                      onClick={() => openEditForm(selectedContact)}
                      aria-label="Edit contact"
                    >
                      <Edit3 size={13} aria-hidden />
                    </button>
                    <button
                      type="button"
                      className="btn ghost sm danger"
                      onClick={() => handleDeleteContact(selectedContact.id)}
                      aria-label="Delete contact"
                    >
                      <Trash2 size={13} aria-hidden />
                    </button>
                  </div>
                </div>

                {/* Emails & Phone */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <div
                    style={{
                      padding: 14,
                      borderRadius: 10,
                      background: 'var(--card)',
                      border: '1px solid var(--border)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        fontSize: 10.5,
                        fontWeight: 700,
                        letterSpacing: '0.08em',
                        textTransform: 'uppercase',
                        color: 'var(--muted)',
                      }}
                    >
                      <Mail size={12} color="var(--accent)" aria-hidden />
                      Email Addresses
                    </div>
                    {selectedContact.emails.map((email, index) => (
                      <div
                        key={email}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          padding: '6px 8px',
                          borderRadius: 7,
                          background: 'var(--obsidian)',
                          border: '1px solid var(--border)',
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div
                            className="mono"
                            style={{
                              fontSize: 12,
                              color: 'var(--text)',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {email}
                          </div>
                          {index === 0 ? (
                            <span style={{ fontSize: 10, color: 'var(--accent)', fontWeight: 600 }}>Primary</span>
                          ) : null}
                        </div>
                        <button
                          type="button"
                          className="btn ghost sm"
                          onClick={() => handleCopyEmail(email)}
                          aria-label={`Copy ${email}`}
                        >
                          {copiedEmail === email ? <Check size={12} color="var(--ok)" /> : <Copy size={12} />}
                        </button>
                      </div>
                    ))}
                  </div>

                  <div
                    style={{
                      padding: 14,
                      borderRadius: 10,
                      background: 'var(--card)',
                      border: '1px solid var(--border)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        fontSize: 10.5,
                        fontWeight: 700,
                        letterSpacing: '0.08em',
                        textTransform: 'uppercase',
                        color: 'var(--muted)',
                      }}
                    >
                      <Phone size={12} color="var(--accent)" aria-hidden />
                      Phone
                    </div>
                    <div
                      className="mono"
                      style={{
                        fontSize: 13,
                        color: selectedContact.phone ? 'var(--text)' : 'var(--muted)',
                        padding: '8px 10px',
                        borderRadius: 7,
                        background: 'var(--obsidian)',
                        border: '1px solid var(--border)',
                      }}
                    >
                      {selectedContact.phone || 'Not provided'}
                    </div>
                  </div>
                </div>

                {/* Notes */}
                <div
                  style={{
                    padding: 14,
                    borderRadius: 10,
                    background: 'var(--card)',
                    border: '1px solid var(--border)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: 10.5,
                      fontWeight: 700,
                      letterSpacing: '0.08em',
                      textTransform: 'uppercase',
                      color: 'var(--muted)',
                    }}
                  >
                    <FileText size={12} color="var(--accent)" aria-hidden />
                    Notes
                  </div>
                  <div style={{ fontSize: 13, lineHeight: 1.55, color: selectedContact.notes ? 'var(--text)' : 'var(--muted)' }}>
                    {selectedContact.notes || 'No notes recorded for this contact.'}
                  </div>
                </div>

                {/* Recent threads */}
                <div
                  style={{
                    padding: 14,
                    borderRadius: 10,
                    background: 'var(--card)',
                    border: '1px solid var(--border)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        fontSize: 10.5,
                        fontWeight: 700,
                        letterSpacing: '0.08em',
                        textTransform: 'uppercase',
                        color: 'var(--muted)',
                      }}
                    >
                      <MessageSquare size={12} color="var(--accent)" aria-hidden />
                      Recent Email Threads ({matchingThreads.length})
                    </div>
                  </div>

                  {matchingThreads.length === 0 ? (
                    <div style={{ fontSize: 12.5, color: 'var(--muted)', padding: '6px 0' }}>
                      No recent threads with {selectedContact.name}.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {matchingThreads.map((thread) => (
                        <button
                          key={thread.threadId}
                          type="button"
                          onClick={() => {
                            if (onSelectThread) {
                              onSelectThread(thread.threadId);
                              onClose();
                            }
                          }}
                          style={{
                            width: '100%',
                            textAlign: 'left',
                            padding: '10px 12px',
                            borderRadius: 8,
                            background: 'var(--obsidian)',
                            border: '1px solid var(--border)',
                            cursor: onSelectThread ? 'pointer' : 'default',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                            <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)' }}>{thread.subject}</span>
                            <span className="mono" style={{ fontSize: 11, color: 'var(--muted)', flex: 'none' }}>
                              {thread.dateLabel}
                            </span>
                          </div>
                          <div
                            style={{
                              fontSize: 12,
                              color: 'var(--muted)',
                              marginTop: 4,
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {thread.snippet}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div
                style={{
                  height: '100%',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 10,
                  color: 'var(--muted)',
                  textAlign: 'center',
                }}
              >
                <Users size={28} aria-hidden />
                <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>Select a contact</div>
                <div style={{ fontSize: 12.5, maxWidth: 280 }}>
                  Choose someone from the directory or create a new contact to view details and threads.
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
