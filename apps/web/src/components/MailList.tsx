'use client';

import { Flag, Inbox, Search, ShieldAlert, X } from 'lucide-react';
import type { InboxFocus, MailThreadSummary } from '@/lib/api';

export type FocusFilter = '' | InboxFocus;

interface MailListProps {
  title: string;
  subtitle: string;
  threads: MailThreadSummary[];
  loading: boolean;
  error: string | null;
  query: string;
  focus: FocusFilter;
  selectedId: string | null;
  onQueryChange: (query: string) => void;
  onFocusChange: (focus: FocusFilter) => void;
  onSelect: (thread: MailThreadSummary) => void;
  onRefresh: () => void;
}

const FOCUS_TABS: Array<{ value: FocusFilter; label: string }> = [
  { value: '', label: 'All' },
  { value: 'FOCUSED', label: 'Focused' },
  { value: 'OTHER', label: 'Other' },
];

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';

  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (sameDay) {
    return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  }

  if (date.getFullYear() === now.getFullYear()) {
    return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: '2-digit' });
}

function senderLabel(thread: MailThreadSummary): string {
  const raw = thread.primarySender || thread.participants[0] || 'Unknown sender';
  const namePart = raw.split('<')[0]?.trim();
  return namePart && namePart.length > 0 ? namePart.replace(/^"|"$/g, '') : raw;
}

function phishingBadge(thread: MailThreadSummary): { className: string; label: string } | null {
  if (thread.phishingVerdict === 'PHISHING') return { className: 'badge danger', label: 'Phishing' };
  if (thread.phishingVerdict === 'SUSPICIOUS') return { className: 'badge warn', label: 'Suspicious' };
  if (thread.highestPhishingRiskScore >= 45) return { className: 'badge warn', label: 'Review' };
  return null;
}

export default function MailList({
  title,
  subtitle,
  threads,
  loading,
  error,
  query,
  focus,
  selectedId,
  onQueryChange,
  onFocusChange,
  onSelect,
  onRefresh,
}: MailListProps) {
  return (
    <section className="pane list" aria-label="Thread list">
      <div className="list-head">
        <div className="list-title-row">
          <h1 className="list-title">{title}</h1>
          <span className="list-count">
            {loading ? 'syncing' : `${threads.length} ${threads.length === 1 ? 'thread' : 'threads'}`}
          </span>
        </div>

        <div className="search">
          <Search size={15} aria-hidden />
          <input
            id="mail-search"
            type="search"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder={`Search ${subtitle.toLowerCase()} - full text`}
            aria-label="Search mail"
            spellCheck={false}
            autoComplete="off"
          />
          {query.length > 0 ? (
            <button
              type="button"
              className="search-clear"
              aria-label="Clear search"
              onClick={() => onQueryChange('')}
            >
              <X size={13} aria-hidden />
            </button>
          ) : null}
        </div>

        <div className="focus-tabs" role="tablist" aria-label="Inbox focus">
          {FOCUS_TABS.map((tab) => (
            <button
              key={tab.label}
              type="button"
              role="tab"
              className="focus-tab"
              aria-selected={focus === tab.value}
              onClick={() => onFocusChange(tab.value)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="list-scroll" role="list">
        {error ? (
          <div className="center-state">
            <ShieldAlert size={22} aria-hidden />
            <span>{error}</span>
            <button type="button" className="btn sm ghost" onClick={onRefresh}>
              Retry
            </button>
          </div>
        ) : null}

        {!error && loading && threads.length === 0
          ? Array.from({ length: 7 }).map((_, index) => (
              <div key={`skeleton-${index}`} className="skeleton" style={{ height: 84 }} aria-hidden />
            ))
          : null}

        {!error && !loading && threads.length === 0 ? (
          <div className="center-state">
            <Inbox size={26} aria-hidden />
            <span>No threads in this view.</span>
            <span style={{ fontSize: 11, color: 'var(--dim)' }}>
              {query ? 'Adjust the search query or focus tab.' : 'Folders populate as messages sync.'}
            </span>
          </div>
        ) : null}

        {!error
          ? threads.map((thread) => {
              const badge = phishingBadge(thread);
              const unread = thread.unread;
              return (
                <button
                  key={thread.threadId}
                  type="button"
                  role="listitem"
                  className={`thread${unread ? ' unread' : ''}`}
                  aria-current={selectedId === thread.threadId}
                  onClick={() => onSelect(thread)}
                  title={thread.subject || '(no subject)'}
                >
                  <div className="thread-gutter">
                    <span className={`unread-dot${unread ? '' : ' read'}`} aria-hidden />
                  </div>
                  <div className="thread-main">
                    <div className="thread-top">
                      <span className="thread-sender">{senderLabel(thread)}</span>
                      {thread.flagged ? <Flag size={12} className="icon-flag" aria-label="Flagged" /> : null}
                      <span className="thread-time">{formatTimestamp(thread.lastMessageAt)}</span>
                    </div>
                    <div className="thread-subject-row">
                      <span className="thread-subject">{thread.subject || '(no subject)'}</span>
                      {badge ? <span className={badge.className}>{badge.label}</span> : null}
                    </div>
                    <p className="thread-snippet">{thread.snippet || 'No preview available.'}</p>
                    <div className="thread-bottom">
                      {thread.messageCount > 1 ? (
                        <span className="thread-count">{thread.messageCount}</span>
                      ) : null}
                      <span className="badge neutral">{thread.category.toLowerCase()}</span>
                      {thread.folder !== 'INBOX' ? (
                        <span className="badge neutral">{thread.folder.toLowerCase()}</span>
                      ) : null}
                    </div>
                  </div>
                </button>
              );
            })
          : null}
      </div>
    </section>
  );
}
