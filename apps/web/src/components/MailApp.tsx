'use client';

import {
  Archive,
  ArrowRight,
  Bell,
  Calendar,
  ChevronDown,
  Clock3,
  Code2,
  Contact2,
  FileCode,
  FileEdit,
  Flag,
  Inbox,
  Lock,
  Mail,
  MessagesSquare,
  Plus,
  RefreshCw,
  Reply,
  Search,
  Send,
  Settings,
  ShieldAlert,
  Sparkles,
  Tag,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  MAIL_CATEGORIES,
  ApiError,
  connectAccount,
  createDraft,
  getThread,
  hydrateIdentity,
  listAccounts,
  listDrafts,
  listThreads,
  patchThread,
  reassignCategory,
  sendMail,
  setActiveAccountId,
  setOwnerId,
  snoozeThread,
  type AccountCredentials,
  type AuthSession,
  type MailAccount,
  type MailCategory,
  type MailDraft,
  type MailFolder,
  type MailProviderType,
  type MailThreadSummary,
} from '@/lib/api';
import CalendarView from './CalendarView';
import ComposeModal, { type ComposePrefill } from './ComposeModal';
import CommandPalette from './CommandPalette';
import ContactsModal from './ContactsModal';
import DeveloperConsole from './DeveloperConsole';
import MailList, { type FocusFilter } from './MailList';
import OnboardingModal from './OnboardingModal';
import SettingsModal from './SettingsModal';
import TemplatesModal from './TemplatesModal';
import ThreadView, { type NotifyKind } from './ThreadView';

type View = 'mail' | 'dev' | 'calendar';

const FOLDERS = [
  { key: 'INBOX', label: 'Inbox', short: 'inbox', icon: Inbox },
  { key: 'FLAGGED', label: 'Flagged', short: 'flagged', icon: Flag },
  { key: 'SENT', label: 'Sent', short: 'sent', icon: Send },
  { key: 'DRAFTS', label: 'Drafts', short: 'drafts', icon: FileEdit },
  { key: 'SNOOZED', label: 'Snoozed', short: 'snoozed', icon: Clock3 },
  { key: 'ARCHIVE', label: 'Archive', short: 'archive', icon: Archive },
  { key: 'SPAM', label: 'Spam', short: 'spam', icon: ShieldAlert },
  { key: 'TRASH', label: 'Trash', short: 'trash', icon: Trash2 },
] as const;

type FolderKey = (typeof FOLDERS)[number]['key'];

const CATEGORY_META: Array<{ value: MailCategory; label: string; icon: typeof Mail }> = [
  { value: 'PRIMARY', label: 'Primary', icon: Mail },
  { value: 'UPDATES', label: 'Updates', icon: Bell },
  { value: 'SOCIAL', label: 'Social', icon: Users },
  { value: 'PROMOTIONS', label: 'Promotions', icon: Tag },
  { value: 'FORUMS', label: 'Forums', icon: MessagesSquare },
];

const PROVIDERS: Array<{ value: MailProviderType; label: string }> = [
  { value: 'QUANT_MOX', label: 'Quant Mox (sovereign)' },
  { value: 'GMAIL_OAUTH', label: 'Gmail OAuth' },
  { value: 'OUTLOOK_GRAPH', label: 'Outlook Graph' },
  { value: 'CUSTOM_IMAP', label: 'Custom IMAP / SMTP' },
];

interface Toast {
  id: number;
  message: string;
  kind: NotifyKind;
}

function folderToFolder(key: FolderKey): MailFolder {
  switch (key) {
    case 'FLAGGED':
      return 'INBOX';
    case 'INBOX':
      return 'INBOX';
    case 'SENT':
      return 'SENT';
    case 'DRAFTS':
      return 'DRAFTS';
    case 'SNOOZED':
      return 'SNOOZED';
    case 'ARCHIVE':
      return 'ARCHIVE';
    case 'SPAM':
      return 'SPAM';
    case 'TRASH':
      return 'TRASH';
    default:
      return 'INBOX';
  }
}

function draftToThread(draft: MailDraft): MailThreadSummary {
  return {
    threadId: draft.draftId,
    ownerId: draft.ownerId,
    accountIds: [draft.accountId],
    subject: draft.subject || '(no subject)',
    snippet: draft.body.slice(0, 160),
    participants: [draft.from, ...draft.to],
    primarySender: draft.from,
    folder: 'DRAFTS',
    category: 'PRIMARY',
    focus: 'FOCUSED',
    unread: false,
    flagged: false,
    messageCount: 1,
    lastMessageAt: draft.updatedAt,
    snoozedUntil: null,
    highestPhishingRiskScore: 0,
    phishingVerdict: 'SAFE',
    messages: [],
  };
}

function replySubject(subject: string): string {
  return /^re:/i.test(subject) ? subject : `Re: ${subject || '(no subject)'}`;
}

export default function MailApp() {
  const [identityReady, setIdentityReady] = useState(false);
  const [owner, setOwner] = useState('founder-1');
  const [ownerDraft, setOwnerDraft] = useState('founder-1');
  const [view, setView] = useState<View>('mail');

  const [folderKey, setFolderKey] = useState<FolderKey>('INBOX');
  const [category, setCategory] = useState<MailCategory | ''>('');
  const [focus, setFocus] = useState<FocusFilter>('');
  const [query, setQuery] = useState('');
  const [reloadToken, setReloadToken] = useState(0);

  const [threads, setThreads] = useState<MailThreadSummary[]>([]);
  const [drafts, setDrafts] = useState<MailDraft[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [thread, setThread] = useState<MailThreadSummary | null>(null);
  const [threadLoading, setThreadLoading] = useState(false);
  const [threadError, setThreadError] = useState<string | null>(null);
  const [readerOpen, setReaderOpen] = useState(false);

  const [accounts, setAccounts] = useState<MailAccount[]>([]);
  const [activeAccountId, setActiveAccount] = useState<string | undefined>(undefined);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [connectOpen, setConnectOpen] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [onboardingScreen, setOnboardingScreen] = useState(1);

  const [counts, setCounts] = useState<{ inboxUnread: number; flagged: number }>({ inboxUnread: 0, flagged: 0 });

  const [composeOpen, setComposeOpen] = useState(false);
  const [composePrefill, setComposePrefill] = useState<ComposePrefill | null>(null);

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const [paletteIndex, setPaletteIndex] = useState(0);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [contactsOpen, setContactsOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);

  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastSeq = useRef(0);
  const listSeq = useRef(0);

  const notify = useCallback((message: string, kind: NotifyKind = 'info') => {
    toastSeq.current += 1;
    const id = toastSeq.current;
    setToasts((current) => [...current.slice(-2), { id, message, kind }]);
    window.setTimeout(() => {
      setToasts((current) => current.filter((toast) => toast.id !== id));
    }, 3800);
  }, []);

  useEffect(() => {
    const identity = hydrateIdentity();
    setOwner(identity.ownerId);
    setOwnerDraft(identity.ownerId);
    setActiveAccount(identity.accountId);
    setIdentityReady(true);
    if (!identity.sessionToken) {
      setShowOnboarding(true);
    }
  }, []);

  const refreshAccounts = useCallback(async () => {
    try {
      const list = await listAccounts();
      setAccounts(list);
      if (!activeAccountId && list.length > 0) {
        const first = list[0];
        if (first) {
          setActiveAccount(first.accountId);
          setActiveAccountId(first.accountId);
        }
      }
    } catch {
      setAccounts([]);
    }
  }, [activeAccountId]);

  const refreshCounts = useCallback(async () => {
    try {
      const inbox = await listThreads({ folder: 'INBOX' });
      setCounts({
        inboxUnread: inbox.filter((item) => item.unread).length,
        flagged: inbox.filter((item) => item.flagged).length,
      });
    } catch {
      setCounts((current) => current);
    }
  }, []);

  useEffect(() => {
    if (!identityReady) return;
    void refreshAccounts();
    void refreshCounts();
  }, [identityReady, refreshAccounts, refreshCounts, owner]);

  const folder = useMemo(() => FOLDERS.find((item) => item.key === folderKey) ?? FOLDERS[0], [folderKey]);
  const flaggedOnly = folderKey === 'FLAGGED';

  useEffect(() => {
    if (!identityReady) return;
    const seq = ++listSeq.current;
    setListLoading(true);
    setListError(null);

    if (folderKey === 'DRAFTS') {
      listDrafts()
        .then((items) => {
          if (seq !== listSeq.current) return;
          setDrafts(items);
          setThreads([]);
        })
        .catch((cause: unknown) => {
          if (seq !== listSeq.current) return;
          setListError(cause instanceof Error ? cause.message : 'Could not load drafts');
          setDrafts([]);
        })
        .finally(() => {
          if (seq === listSeq.current) setListLoading(false);
        });
      return;
    }

    listThreads({
      folder: folderToFolder(folderKey),
      focus: focus || undefined,
      category: category || undefined,
      q: query,
      flaggedOnly,
      accountId: activeAccountId,
    })
      .then((items) => {
        if (seq !== listSeq.current) return;
        setThreads(items);
        setDrafts([]);
      })
      .catch((cause: unknown) => {
        if (seq !== listSeq.current) return;
        setListError(cause instanceof Error ? cause.message : 'Could not load threads');
        setThreads([]);
      })
      .finally(() => {
        if (seq === listSeq.current) setListLoading(false);
      });
  }, [activeAccountId, category, flaggedOnly, focus, folderKey, identityReady, owner, query, reloadToken]);

  const displayThreads = useMemo(
    () => (folderKey === 'DRAFTS' ? drafts.map(draftToThread) : threads),
    [drafts, folderKey, threads],
  );

  const reloadAll = useCallback(() => {
    setReloadToken((token) => token + 1);
    void refreshCounts();
    void refreshAccounts();
  }, [refreshAccounts, refreshCounts]);

  const handleOnboardingComplete = useCallback(
    (session: AuthSession) => {
      setShowOnboarding(false);
      const newOwner = session.user.id || session.user.handle;
      setOwner(newOwner);
      setOwnerDraft(newOwner);
      setOwnerId(newOwner);
      if (session.account) {
        setActiveAccount(session.account.accountId);
        setActiveAccountId(session.account.accountId);
      }
      notify(`Welcome to QuantMail, ${session.user.name}!`, 'ok');
      reloadAll();
    },
    [notify, reloadAll],
  );

  const openThread = useCallback(
    async (item: MailThreadSummary) => {
      if (folderKey === 'DRAFTS') {
        const draft = drafts.find((entry) => entry.draftId === item.threadId);
        if (draft) {
          setComposePrefill({
            to: draft.to,
            cc: draft.cc,
            bcc: draft.bcc,
            subject: draft.subject,
            body: draft.body,
            draftId: draft.draftId,
            inReplyTo: draft.inReplyTo,
            references: draft.references,
            threadId: draft.threadId,
            attachments: (draft.attachments ?? []).map((attachment) => ({
              filename: attachment.filename,
              contentType: attachment.contentType,
              sizeBytes: attachment.sizeBytes,
              contentBase64: attachment.contentBase64 ?? '',
            })),
          });
          setComposeOpen(true);
        }
        return;
      }

      setSelectedId(item.threadId);
      setReaderOpen(true);
      setThread(null);
      setThreadLoading(true);
      setThreadError(null);
      try {
        const loaded = await getThread(item.threadId);
        setThread(loaded);
        if (item.unread) {
          await patchThread(item.threadId, { unread: false });
          setThreads((current) =>
            current.map((entry) =>
              entry.threadId === item.threadId ? { ...entry, unread: false } : entry,
            ),
          );
          setThread((current) => (current ? { ...current, unread: false } : current));
          void refreshCounts();
        }
      } catch (cause) {
        setThreadError(cause instanceof Error ? cause.message : 'Could not load thread');
      } finally {
        setThreadLoading(false);
      }
    },
    [drafts, folderKey, refreshCounts],
  );

  const openThreadById = useCallback(
    async (threadId: string) => {
      const match = threads.find((entry) => entry.threadId === threadId);
      if (match) {
        await openThread(match);
      } else {
        setSelectedId(threadId);
        setReaderOpen(true);
        setThread(null);
        setThreadLoading(true);
        setThreadError(null);
        try {
          const loaded = await getThread(threadId);
          setThread(loaded);
        } catch (cause) {
          setThreadError(cause instanceof Error ? cause.message : 'Could not load thread');
        } finally {
          setThreadLoading(false);
        }
      }
    },
    [threads, openThread],
  );

  const refreshThread = useCallback(async () => {
    if (!selectedId) return;
    try {
      const loaded = await getThread(selectedId);
      setThread(loaded);
    } catch {
      setThread(null);
    }
  }, [selectedId]);

  const mutateThread = useCallback(
    async (patch: { unread?: boolean; flagged?: boolean; folder?: MailFolder }, message: string) => {
      if (!thread) return;
      try {
        await patchThread(thread.threadId, patch);
        notify(message, 'ok');
        if (patch.folder) {
          setSelectedId(null);
          setThread(null);
          setReaderOpen(false);
        } else {
          await refreshThread();
        }
        reloadAll();
      } catch (cause) {
        notify(cause instanceof Error ? cause.message : 'Update failed', 'error');
      }
    },
    [notify, reloadAll, refreshThread, thread],
  );

  const archiveCurrent = useCallback(() => {
    void mutateThread({ folder: 'ARCHIVE' }, 'Archived');
  }, [mutateThread]);

  const deleteCurrent = useCallback(() => {
    void mutateThread({ folder: 'TRASH' }, 'Moved to Trash');
  }, [mutateThread]);

  const snoozeCurrent = useCallback(
    async (minutes: number) => {
      if (!thread) return;
      const until =
        minutes < 0
          ? (() => {
              const date = new Date();
              date.setDate(date.getDate() + 1);
              date.setHours(9, 0, 0, 0);
              return date;
            })()
          : new Date(Date.now() + minutes * 60_000);
      try {
        await snoozeThread(thread.threadId, until.toISOString());
        notify(`Snoozed until ${until.toLocaleString()}`, 'ok');
        setSelectedId(null);
        setThread(null);
        setReaderOpen(false);
        reloadAll();
      } catch (cause) {
        notify(cause instanceof Error ? cause.message : 'Snooze failed', 'error');
      }
    },
    [notify, reloadAll, thread],
  );

  const changeCategory = useCallback(
    async (next: MailCategory) => {
      if (!thread) return;
      try {
        await reassignCategory(thread.threadId, next, true);
        notify(`Smart Inbox trained: ${next.toLowerCase()}`, 'ok');
        await refreshThread();
        reloadAll();
      } catch (cause) {
        notify(cause instanceof Error ? cause.message : 'Category update failed', 'error');
      }
    },
    [notify, reloadAll, refreshThread, thread],
  );

  const replyPayload = useCallback(
    (body: string) => {
      if (!thread) return null;
      const last = thread.messages[thread.messages.length - 1];
      if (!last) return null;
      const references = [...last.references, last.messageId];
      return {
        accountId: thread.accountIds[0],
        from: accounts.find((account) => account.accountId === thread.accountIds[0])?.email,
        to: [last.from.address],
        subject: replySubject(thread.subject),
        body,
        inReplyTo: last.messageId,
        references,
      };
    },
    [accounts, thread],
  );

  const sendReply = useCallback(
    async (body: string) => {
      const payload = replyPayload(body);
      if (!payload) {
        notify('Nothing to reply to.', 'error');
        return;
      }
      try {
        await sendMail(payload);
        notify('Reply sent.', 'ok');
        await refreshThread();
        reloadAll();
      } catch (cause) {
        notify(cause instanceof Error ? cause.message : 'Reply failed', 'error');
      }
    },
    [notify, reloadAll, refreshThread, replyPayload],
  );

  const saveReplyDraft = useCallback(
    async (body: string) => {
      const payload = replyPayload(body);
      if (!payload) {
        notify('Nothing to save.', 'error');
        return;
      }
      try {
        await createDraft(payload);
        notify('Reply saved to Drafts.', 'ok');
        void refreshCounts();
      } catch (cause) {
        notify(cause instanceof Error ? cause.message : 'Draft save failed', 'error');
      }
    },
    [notify, refreshCounts, replyPayload],
  );

  const openCompose = useCallback((prefill: ComposePrefill | null = null) => {
    setComposePrefill(prefill);
    setComposeOpen(true);
  }, []);

  const focusSearch = useCallback(() => {
    setView('mail');
    window.setTimeout(() => document.getElementById('mail-search')?.focus(), 0);
  }, []);

  const openComposeReply = useCallback(() => {
    if (!thread) return;
    const last = thread.messages[thread.messages.length - 1];
    openCompose({
      to: last ? [last.from.address] : [],
      subject: replySubject(thread.subject),
      inReplyTo: last?.messageId,
      references: last ? [...last.references, last.messageId] : undefined,
      threadId: thread.threadId,
    });
  }, [openCompose, thread]);

  const handlePaletteCompose = useCallback(() => {
    openCompose(null);
  }, [openCompose]);

  const handlePaletteOpenSettings = useCallback(() => {
    setSettingsOpen(true);
  }, []);

  const handlePaletteOpenCalendar = useCallback(() => {
    setView('calendar');
  }, []);

  const handlePaletteOpenContacts = useCallback(() => {
    setContactsOpen(true);
  }, []);

  const handlePaletteOpenDevConsole = useCallback(() => {
    setView('dev');
  }, []);

  const handlePaletteToggleDensity = useCallback(() => {
    const densities: Array<'compact' | 'cozy' | 'roomy'> = ['compact', 'cozy', 'roomy'];
    const current = document.documentElement.getAttribute('data-density') || 'cozy';
    const next = densities[(densities.indexOf(current as 'compact' | 'cozy' | 'roomy') + 1) % densities.length];
    document.documentElement.setAttribute('data-density', next);
    notify(`Density: ${next}`, 'info');
  }, [notify]);

  const handlePaletteMarkAllRead = useCallback(async () => {
    try {
      const inbox = await listThreads({ folder: 'INBOX' });
      const unread = inbox.filter((t) => t.unread);
      for (const thread of unread) {
        await patchThread(thread.threadId, { unread: false });
      }
      notify(`Marked ${unread.length} threads as read`, 'ok');
      reloadAll();
    } catch {
      notify('Failed to mark all read', 'error');
    }
  }, [notify, reloadAll]);

  const defaultFrom = useMemo(() => {
    const account = accounts.find((entry) => entry.accountId === activeAccountId);
    return account?.email ?? `${owner}@quantmail.in`;
  }, [accounts, activeAccountId, owner]);

  const selectFolder = useCallback((key: FolderKey) => {
    setFolderKey(key);
    setCategory('');
    setFocus('');
    setSelectedId(null);
    setThread(null);
    setReaderOpen(false);
  }, []);

  const handlePaletteNavigate = useCallback(
    (folder: string) => {
      selectFolder(folder as FolderKey);
    },
    [selectFolder],
  );

  const selectCategory = useCallback((next: MailCategory) => {
    setCategory(next);
    setFolderKey('INBOX');
    setFocus('');
    setSelectedId(null);
    setThread(null);
    setReaderOpen(false);
  }, []);

  const commitOwner = useCallback(() => {
    const next = ownerDraft.trim();
    if (!next || next === owner) return;
    setOwnerId(next);
    setOwner(next);
    setSelectedId(null);
    setThread(null);
    notify(`Owner scope: ${next}`, 'info');
  }, [notify, owner, ownerDraft]);

  const commands = useMemo(
    () => [
      { id: 'compose', label: 'Compose new message', hint: 'c', icon: Plus, run: () => openCompose(null) },
      {
        id: 'reply',
        label: 'Reply to selected thread',
        hint: 'r',
        icon: Reply,
        run: () => {
          setView('mail');
          document.getElementById('inline-reply')?.focus();
        },
      },
      { id: 'archive', label: 'Archive selected thread', hint: 'e', icon: Archive, run: archiveCurrent },
      { id: 'delete', label: 'Delete selected thread', hint: '#', icon: Trash2, run: deleteCurrent },
      {
        id: 'inbox',
        label: 'Go to Inbox',
        hint: 'g i',
        icon: Inbox,
        run: () => {
          setView('mail');
          selectFolder('INBOX');
        },
      },
      {
        id: 'drafts',
        label: 'Go to Drafts',
        hint: '',
        icon: FileEdit,
        run: () => {
          setView('mail');
          selectFolder('DRAFTS');
        },
      },
      {
        id: 'search',
        label: 'Focus search',
        hint: '/',
        icon: Search,
        run: focusSearch,
      },
      {
        id: 'developer',
        label: 'Open Developer Platform',
        hint: '',
        icon: Code2,
        run: () => setView('dev'),
      },
      {
        id: 'refresh',
        label: 'Sync inbox',
        hint: '',
        icon: RefreshCw,
        run: () => {
          reloadAll();
          notify('Inbox synced.', 'ok');
        },
      },
    ],
    [archiveCurrent, deleteCurrent, focusSearch, notify, openCompose, reloadAll, selectFolder],
  );

  const filteredCommands = useMemo(() => {
    const needle = paletteQuery.trim().toLowerCase();
    return needle
      ? commands.filter((command) => command.label.toLowerCase().includes(needle))
      : commands;
  }, [commands, paletteQuery]);

  const runCommand = useCallback(
    (id: string) => {
      const command = commands.find((entry) => entry.id === id);
      setPaletteOpen(false);
      setPaletteQuery('');
      command?.run();
    },
    [commands],
  );

  useEffect(() => {
    setPaletteIndex(0);
  }, [paletteQuery]);

  useEffect(() => {
    if (paletteIndex > 0 && paletteIndex >= filteredCommands.length) {
      setPaletteIndex(Math.max(0, filteredCommands.length - 1));
    }
  }, [filteredCommands.length, paletteIndex]);

  useEffect(() => {
    const isEditable = (target: EventTarget | null): boolean => {
      const element = target as HTMLElement | null;
      if (!element) return false;
      const tag = element.tagName?.toLowerCase() ?? '';
      return element.isContentEditable || tag === 'input' || tag === 'textarea' || tag === 'select';
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey;

      if (mod && (event.key === 'k' || event.key === 'K')) {
        event.preventDefault();
        setPaletteOpen((open) => !open);
        setPaletteQuery('');
        return;
      }

      if (event.key === 'Escape') {
        setPaletteOpen(false);
        setAccountMenuOpen(false);
        return;
      }

      if (isEditable(event.target) || mod || event.altKey) return;
      if (composeOpen || connectOpen) return;

      if (event.key === '/') {
        event.preventDefault();
        focusSearch();
        return;
      }

      if (view !== 'mail') return;

      if (event.key === 'c') {
        event.preventDefault();
        openCompose(null);
      } else if (event.key === 'r') {
        event.preventDefault();
        document.getElementById('inline-reply')?.focus();
      } else if (event.key === 'e') {
        event.preventDefault();
        archiveCurrent();
      } else if (event.key === '#') {
        event.preventDefault();
        deleteCurrent();
      } else if (event.key === 'j' || event.key === 'k') {
        event.preventDefault();
        const ids = displayThreads.map((entry) => entry.threadId);
        if (ids.length === 0) return;
        const currentIndex = selectedId ? ids.indexOf(selectedId) : -1;
        const nextIndex = Math.max(
          0,
          Math.min(ids.length - 1, currentIndex + (event.key === 'j' ? 1 : -1)),
        );
        const target = displayThreads[nextIndex];
        if (target) void openThread(target);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    archiveCurrent,
    composeOpen,
    connectOpen,
    deleteCurrent,
    displayThreads,
    focusSearch,
    openCompose,
    openThread,
    selectedId,
    view,
  ]);

  const handleAccountSelect = useCallback(
    (account: MailAccount) => {
      setActiveAccount(account.accountId);
      setActiveAccountId(account.accountId);
      setAccountMenuOpen(false);
      setSelectedId(null);
      setThread(null);
      notify(`Switched to ${account.email}`, 'info');
    },
    [notify],
  );

  const activeAccount = useMemo(
    () => accounts.find((entry) => entry.accountId === activeAccountId) ?? null,
    [accounts, activeAccountId],
  );

  const avatarLabel = (activeAccount?.displayName || owner).slice(0, 2).toUpperCase();
  const listTitle = category ? CATEGORY_META.find((item) => item.value === category)?.label ?? 'Inbox' : folder.label;

  return (
    <div className={`app${readerOpen ? ' reader-open' : ''}`} data-view={view}>
      <nav className="rail" aria-label="Primary">
        <div className="rail-top">
          <span className="rail-mark" title="QuantMail">
            <Mail size={18} aria-hidden />
          </span>
          <button type="button" className="rail-compose" onClick={() => openCompose(null)} aria-label="Compose (c)" title="Compose (c)">
            <Plus size={19} aria-hidden />
          </button>
          <div className="rail-nav">
            <button
              type="button"
              className="rail-btn"
              aria-current={view === 'mail'}
              onClick={() => setView('mail')}
              aria-label="Mailbox"
              title="Mailbox"
            >
              <Inbox size={19} aria-hidden />
            </button>
            <button
              type="button"
              className="rail-btn"
              aria-current={view === 'calendar'}
              onClick={() => setView('calendar')}
              aria-label="Calendar"
              title="Calendar"
            >
              <Calendar size={19} aria-hidden />
            </button>
            <button
              type="button"
              className="rail-btn"
              onClick={() => setContactsOpen(true)}
              aria-label="Contacts & Directory"
              title="Contacts & Directory"
            >
              <Contact2 size={19} aria-hidden />
            </button>
            <button
              type="button"
              className="rail-btn"
              onClick={() => setTemplatesOpen(true)}
              aria-label="Templates & Snippets"
              title="Templates & Snippets"
            >
              <FileCode size={19} aria-hidden />
            </button>
            <button
              type="button"
              className="rail-btn"
              aria-current={view === 'dev'}
              onClick={() => setView('dev')}
              aria-label="Developer Platform"
              title="Developer Platform"
            >
              <Code2 size={19} aria-hidden />
            </button>
            <button
              type="button"
              className="rail-btn"
              onClick={focusSearch}
              aria-label="Search"
              title="Search (/)"
            >
              <Search size={18} aria-hidden />
            </button>
            <button
              type="button"
              className="rail-btn"
              onClick={() => {
                reloadAll();
                notify('Inbox synced.', 'ok');
              }}
              aria-label="Refresh"
              title="Refresh"
            >
              <RefreshCw size={17} aria-hidden />
            </button>
            <span className="rail-divider" aria-hidden />
            <button
              type="button"
              className="rail-btn"
              onClick={() => setPaletteOpen(true)}
              aria-label="Command palette"
              title="Command palette (Ctrl+K)"
            >
              <Sparkles size={17} aria-hidden />
            </button>
          </div>
        </div>
        <div className="rail-bottom">
          <button
            type="button"
            className="rail-btn"
            onClick={() => setSettingsOpen(true)}
            aria-label="Settings"
            title="Settings (,)"
            style={{ marginBottom: 8 }}
          >
            <Settings size={18} aria-hidden />
          </button>
          <button
            type="button"
            className="avatar mox"
            onClick={() => {
              setOnboardingScreen(1);
              setShowOnboarding(true);
            }}
            title={`Account: ${owner} - Click to switch or create account`}
            style={{ cursor: 'pointer', border: 'none', background: 'transparent', padding: 0 }}
          >
            {avatarLabel}
          </button>
        </div>
      </nav>

      <aside className="pane nav" aria-label="Folders">
        <div className="nav-head">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 2px' }}>
            <span style={{ fontWeight: 800, fontSize: 14, letterSpacing: '-0.02em' }}>QuantMail</span>
            <span className="badge mox">sovereign</span>
          </div>

          <button
            type="button"
            className="account-switcher"
            onClick={() => setAccountMenuOpen((open) => !open)}
            aria-expanded={accountMenuOpen}
          >
            <span className="avatar" aria-hidden>
              {avatarLabel}
            </span>
            <span className="account-meta">
              <span className="account-name">{activeAccount?.displayName || 'Owner inbox'}</span>
              <span className="account-addr">{activeAccount?.email || defaultFrom}</span>
            </span>
            <ChevronDown size={14} aria-hidden style={{ color: 'var(--dim)' }} />
          </button>

          {accountMenuOpen ? (
            <div className="account-list" role="listbox" aria-label="Accounts">
              {accounts.length === 0 ? (
                <span className="account-option" style={{ cursor: 'default' }}>
                  No accounts connected
                </span>
              ) : (
                accounts.map((account) => (
                  <button
                    key={account.accountId}
                    type="button"
                    role="option"
                    aria-selected={account.accountId === activeAccountId}
                    className="account-option"
                    onClick={() => handleAccountSelect(account)}
                  >
                    <span className={`nav-dot`} style={{ background: account.badgeColor || 'var(--accent)' }} aria-hidden />
                    <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {account.email}
                    </span>
                  </button>
                ))
              )}
              <button
                type="button"
                className="account-option"
                onClick={() => {
                  setAccountMenuOpen(false);
                  setConnectOpen(true);
                }}
              >
                <Plus size={13} aria-hidden />
                <span>Connect account</span>
              </button>
              <button
                type="button"
                className="account-option"
                onClick={() => {
                  setAccountMenuOpen(false);
                  setOnboardingScreen(1);
                  setShowOnboarding(true);
                }}
              >
                <Sparkles size={13} aria-hidden />
                <span>Create Sovereign Account</span>
              </button>
              <button
                type="button"
                className="account-option"
                onClick={() => {
                  setAccountMenuOpen(false);
                  setOnboardingScreen(10);
                  setShowOnboarding(true);
                }}
              >
                <Lock size={13} aria-hidden />
                <span>Sign In</span>
              </button>
            </div>
          ) : null}
        </div>

        <div className="nav-scroll">
          <div className="nav-section">
            <div className="nav-label">Mailbox</div>
            {FOLDERS.map((item) => {
              const Icon = item.icon;
              const active = folderKey === item.key;
              const count =
                item.key === 'INBOX'
                  ? counts.inboxUnread
                  : item.key === 'FLAGGED'
                    ? counts.flagged
                    : 0;
              return (
                <button
                  key={item.key}
                  type="button"
                  className="nav-item"
                  aria-current={active}
                  onClick={() => selectFolder(item.key)}
                >
                  <Icon size={15} aria-hidden />
                  <span>{item.label}</span>
                  {count > 0 ? <span className={`nav-count${item.key === 'INBOX' ? ' strong' : ''}`}>{count}</span> : null}
                </button>
              );
            })}
          </div>

          <div className="nav-section">
            <div className="nav-label">Categories</div>
            {CATEGORY_META.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.value}
                  type="button"
                  className="nav-item"
                  aria-current={category === item.value}
                  onClick={() => selectCategory(item.value)}
                >
                  <Icon size={15} aria-hidden />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          <div className="nav-section">
            <div className="nav-label">Workspace</div>
            <button
              type="button"
              className="nav-item"
              aria-current={view === 'calendar'}
              onClick={() => setView('calendar')}
            >
              <Calendar size={15} aria-hidden />
              <span>Calendar</span>
            </button>
            <button
              type="button"
              className="nav-item"
              onClick={() => setContactsOpen(true)}
            >
              <Contact2 size={15} aria-hidden />
              <span>Contacts</span>
            </button>
            <button
              type="button"
              className="nav-item"
              onClick={() => setTemplatesOpen(true)}
            >
              <FileCode size={15} aria-hidden />
              <span>Templates</span>
            </button>
            <button
              type="button"
              className="nav-item"
              onClick={() => setSettingsOpen(true)}
            >
              <Settings size={15} aria-hidden />
              <span>Settings</span>
            </button>
          </div>

          <div className="nav-section">
            <div className="nav-label">Platform</div>
            <button
              type="button"
              className="nav-item"
              aria-current={view === 'dev'}
              onClick={() => setView('dev')}
            >
              <Code2 size={15} aria-hidden />
              <span>Developer Platform</span>
              <ArrowRight size={12} aria-hidden />
            </button>
          </div>
        </div>

        <div className="nav-foot">
          <div className="owner-field">
            <label htmlFor="owner-scope">Owner scope</label>
            <input
              id="owner-scope"
              className="owner-input"
              value={ownerDraft}
              onChange={(event) => setOwnerDraft(event.target.value)}
              onBlur={commitOwner}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  commitOwner();
                }
              }}
              spellCheck={false}
              autoComplete="off"
            />
          </div>
          <span className="rail-owner">{accounts.length} account{accounts.length === 1 ? '' : 's'} - AES-256-GCM</span>
        </div>
      </aside>

      {view === 'mail' ? (
        <>
          <MailList
            title={listTitle}
            subtitle={category ? 'category' : folder.short}
            threads={displayThreads}
            loading={listLoading}
            error={listError}
            query={query}
            focus={focus}
            selectedId={selectedId}
            onQueryChange={setQuery}
            onFocusChange={setFocus}
            onSelect={(item) => void openThread(item)}
            onRefresh={reloadAll}
            keyboardEnabled={
              view === 'mail' && !composeOpen && !connectOpen && !paletteOpen && !showOnboarding && !settingsOpen
            }
            onNotify={notify}
          />

          <ThreadView
            thread={thread}
            loading={threadLoading}
            error={threadError}
            category={category}
            onBack={() => {
              setReaderOpen(false);
              setSelectedId(null);
              setThread(null);
            }}
            onPatch={(patch, message) => void mutateThread(patch, message)}
            onArchive={archiveCurrent}
            onDelete={deleteCurrent}
            onSnooze={(minutes) => void snoozeCurrent(minutes)}
            onCategory={(next) => void changeCategory(next)}
            onReplySend={sendReply}
            onReplyDraft={saveReplyDraft}
            notify={notify}
          />
        </>
      ) : null}

      {view === 'calendar' ? (
        <section className="calendar-shell" style={{ flex: 1, height: '100%', overflow: 'hidden' }} aria-label="Calendar">
          <CalendarView
            ownerId={owner}
            onOpenThread={(threadId) => {
              setView('mail');
              void openThreadById(threadId);
            }}
            onComposeMeeting={(attendees, subject) => {
              openCompose({
                to: attendees,
                subject,
                body: `Hi,\n\nLooking forward to our meeting.\n\nBest,\n${owner}`,
              });
            }}
          />
        </section>
      ) : null}

      <section className="dev-shell" aria-label="Developer platform">
        <DeveloperConsole ownerId={owner} notify={notify} />
      </section>

      <ComposeModal
        open={composeOpen}
        prefill={composePrefill}
        accounts={accounts}
        defaultFrom={defaultFrom}
        onClose={() => setComposeOpen(false)}
        onSent={(message) => {
          notify(message, 'ok');
          reloadAll();
        }}
        notify={notify}
      />

      {connectOpen ? (
        <ConnectModal
          onClose={() => setConnectOpen(false)}
          onConnected={(account) => {
            setConnectOpen(false);
            notify(`Connected ${account.email}`, 'ok');
            void refreshAccounts();
          }}
          notify={notify}
        />
      ) : null}

      <OnboardingModal
        isOpen={showOnboarding}
        initialScreen={onboardingScreen}
        onClose={() => setShowOnboarding(false)}
        onComplete={handleOnboardingComplete}
      />

      <CommandPalette
        isOpen={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onCompose={handlePaletteCompose}
        onNavigate={handlePaletteNavigate}
        onOpenSettings={handlePaletteOpenSettings}
        onOpenCalendar={handlePaletteOpenCalendar}
        onOpenContacts={handlePaletteOpenContacts}
        onOpenDevConsole={handlePaletteOpenDevConsole}
        onToggleDensity={handlePaletteToggleDensity}
        onMarkAllRead={handlePaletteMarkAllRead}
      />

      <SettingsModal
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        owner={owner}
        activeAccountEmail={activeAccount?.email || defaultFrom}
        accounts={accounts}
      />

      <ContactsModal
        isOpen={contactsOpen}
        onClose={() => setContactsOpen(false)}
        threads={threads}
        onCompose={(email) => {
          setContactsOpen(false);
          openCompose({ to: [email] });
        }}
        onSelectThread={(threadId) => {
          setContactsOpen(false);
          setView('mail');
          void openThreadById(threadId);
        }}
      />

      <TemplatesModal
        isOpen={templatesOpen}
        onClose={() => setTemplatesOpen(false)}
        onInsertTemplate={(tpl) => {
          setTemplatesOpen(false);
          openCompose({
            subject: tpl.subject,
            body: tpl.body,
          });
        }}
      />

      <div className="toast-wrap" aria-live="polite">
        {toasts.map((toast) => (
          <div key={toast.id} className={`toast${toast.kind === 'error' ? ' error' : toast.kind === 'ok' ? ' ok' : ''}`}>
            {toast.kind === 'error' ? <ShieldAlert size={13} aria-hidden /> : null}
            {toast.message}
          </div>
        ))}
      </div>
    </div>
  );
}

interface ConnectModalProps {
  onClose: () => void;
  onConnected: (account: MailAccount) => void;
  notify: (message: string, kind?: NotifyKind) => void;
}

function ConnectModal({ onClose, onConnected, notify }: ConnectModalProps) {
  const [provider, setProvider] = useState<MailProviderType>('QUANT_MOX');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [secretField, setSecretField] = useState('');
  const [imapHost, setImapHost] = useState('');
  const [smtpHost, setSmtpHost] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = useCallback(async () => {
    if (busy) return;
    if (!email.trim()) {
      setError('Email address is required.');
      return;
    }
    const credentials: AccountCredentials = {};
    if (provider === 'QUANT_MOX') {
      if (!secretField.trim()) {
        setError('Mox WebAPI key is required.');
        return;
      }
      credentials.moxApiKey = secretField.trim();
    } else if (provider === 'CUSTOM_IMAP') {
      if (!imapHost.trim() || !username.trim() || !password) {
        setError('IMAP host, username, and password are required.');
        return;
      }
      credentials.imapHost = imapHost.trim();
      credentials.imapPort = 993;
      credentials.smtpHost = smtpHost.trim() || imapHost.trim();
      credentials.smtpPort = 587;
      credentials.username = username.trim();
      credentials.password = password;
    } else {
      if (!secretField.trim()) {
        setError('OAuth access token is required.');
        return;
      }
      credentials.accessToken = secretField.trim();
    }

    setBusy(true);
    setError(null);
    try {
      const account = await connectAccount({
        provider,
        email: email.trim(),
        displayName: displayName.trim() || email.trim(),
        credentials,
      });
      onConnected(account);
    } catch (cause) {
      const message =
        cause instanceof ApiError || cause instanceof Error ? cause.message : 'Connection failed';
      setError(message);
      notify(message, 'error');
    } finally {
      setBusy(false);
    }
  }, [busy, displayName, email, imapHost, notify, onConnected, password, provider, secretField, smtpHost, username]);

  return (
    <div className="overlay" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="modal narrow" role="dialog" aria-modal="true" aria-label="Connect mail account">
        <div className="modal-head">
          <h2 className="modal-title">Connect account</h2>
          <button type="button" className="act" onClick={onClose} aria-label="Close">
            <X size={16} aria-hidden />
          </button>
        </div>
        <div className="modal-body">
          <div className="field">
            <label htmlFor="connect-provider">Provider</label>
            <select
              id="connect-provider"
              className="select"
              value={provider}
              onChange={(event) => setProvider(event.target.value as MailProviderType)}
            >
              {PROVIDERS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="connect-email">Email address</label>
            <input
              id="connect-email"
              className="input"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="founder@quantmail.in"
              autoComplete="off"
              spellCheck={false}
            />
          </div>
          <div className="field">
            <label htmlFor="connect-name">Display name</label>
            <input
              id="connect-name"
              className="input"
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              placeholder="Founder"
              autoComplete="off"
            />
          </div>

          {provider === 'QUANT_MOX' ? (
            <div className="field">
              <label htmlFor="connect-mox">Mox WebAPI key</label>
              <input
                id="connect-mox"
                className="input mono"
                type="password"
                value={secretField}
                onChange={(event) => setSecretField(event.target.value)}
                autoComplete="off"
              />
            </div>
          ) : null}

          {provider === 'GMAIL_OAUTH' || provider === 'OUTLOOK_GRAPH' ? (
            <div className="field">
              <label htmlFor="connect-token">OAuth access token</label>
              <input
                id="connect-token"
                className="input mono"
                type="password"
                value={secretField}
                onChange={(event) => setSecretField(event.target.value)}
                autoComplete="off"
              />
            </div>
          ) : null}

          {provider === 'CUSTOM_IMAP' ? (
            <>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="connect-imap">IMAP host</label>
                  <input
                    id="connect-imap"
                    className="input mono"
                    value={imapHost}
                    onChange={(event) => setImapHost(event.target.value)}
                    placeholder="imap.example.com"
                    spellCheck={false}
                  />
                </div>
                <div className="field">
                  <label htmlFor="connect-smtp">SMTP host</label>
                  <input
                    id="connect-smtp"
                    className="input mono"
                    value={smtpHost}
                    onChange={(event) => setSmtpHost(event.target.value)}
                    placeholder="smtp.example.com"
                    spellCheck={false}
                  />
                </div>
              </div>
              <div className="field">
                <label htmlFor="connect-user">Username</label>
                <input
                  id="connect-user"
                  className="input"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                />
              </div>
              <div className="field">
                <label htmlFor="connect-pass">Password</label>
                <input
                  id="connect-pass"
                  className="input"
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="new-password"
                />
              </div>
            </>
          ) : null}

          <p className="hint">Credentials are sealed with AES-256-GCM and bound to this owner scope.</p>
          {error ? <div className="inline-error">{error}</div> : null}
        </div>
        <div className="modal-foot">
          <button type="button" className="btn primary" onClick={() => void submit()} disabled={busy}>
            {busy ? <span className="spinner" aria-hidden /> : null}
            Connect
          </button>
          <span className="act-spacer" />
          <button type="button" className="btn ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
