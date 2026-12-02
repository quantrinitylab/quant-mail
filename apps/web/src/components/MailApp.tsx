'use client';

import {
  Archive,
  Bell,
  ChevronDown,
  Clock3,
  Eye,
  FileEdit,
  Flag,
  Inbox,
  Loader2,
  LogOut,
  Mail,
  MessagesSquare,
  PanelLeft,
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
  UNAUTHORIZED_EVENT,
  getMe,
  getThread,
  hydrateIdentity,
  listAccounts,
  listDrafts,
  listThreads,
  reassignCategory,
  sendMail,
  setActiveAccountId,
  setOwnerId,
  type AccountCredentials,
  type AuthSession,
  type MailAccount,
  type MailCategory,
  type MailDraft,
  type MailFolder,
  type MailProviderType,
  type MailThreadSummary,
} from '@/lib/api';
import {
  LABEL_COLORS,
  apiErrorMessage,
  createLabel,
  createView,
  getPrefs,
  labelColorVar,
  listLabels,
  listViews,
  moveThread,
  patchThreadState,
  putPrefs,
  resolveHoverActions,
  searchThreadsPage,
  shortcutsEnabled,
  snoozeThreadUntil,
  type Label,
  type LabelColor,
  type MailPrefs,
  type MailThread,
  type MailView,
  type MoveFolder,
  type ThreadFilters,
  type ViewSort,
} from '@/lib/api-mail';
import { composeErrorMessage, undoPendingSend } from '@/lib/api-compose';
import ComposeModal, { type ComposePrefill, type ComposeUndo } from './ComposeModal';
import CommandPalette from './CommandPalette';
import MailList, { EMPTY_LIST_FILTERS, type FocusFilter, type ListFilters } from './MailList';

const PAGE_SIZE = 50;

type MailDialog = { kind: 'label' } | { kind: 'view' } | null;
import AuthFlow from './AuthFlow';
import { logout } from '@/lib/api-settings';
import SettingsModal from './SettingsModal';
import ThreadView, { type NotifyKind } from './ThreadView';

type View = 'mail';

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

interface ToastAction {
  label: string;
  run: () => void | Promise<void>;
}

interface Toast {
  id: number;
  message: string;
  kind: NotifyKind;
  action?: ToastAction;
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
  // Data effects run only while a server-validated session exists.
  const [identityReady, setIdentityReady] = useState(false);
  const [authState, setAuthState] = useState<'checking' | 'anon' | 'authed'>('checking');
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [owner, setOwner] = useState('');
  const [userName, setUserName] = useState('');
  const [view, setView] = useState<View>('mail');

  const [folderKey, setFolderKey] = useState<FolderKey>('INBOX');
  const [category, setCategory] = useState<MailCategory | ''>('');
  const [focus, setFocus] = useState<FocusFilter>('');
  const [query, setQuery] = useState('');
  const [reloadToken, setReloadToken] = useState(0);
  const [listFilters, setListFilters] = useState<ListFilters>(EMPTY_LIST_FILTERS);
  const [pageOffset, setPageOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [activeLabelId, setActiveLabelId] = useState<string | null>(null);
  const [activeViewId, setActiveViewId] = useState<string | null>(null);

  const [labels, setLabels] = useState<Label[]>([]);
  const [views, setViews] = useState<MailView[]>([]);
  const [prefs, setPrefs] = useState<MailPrefs | null>(null);
  const [sidebarHidden, setSidebarHidden] = useState(false);
  const [labelsOpen, setLabelsOpen] = useState(true);
  const [viewsOpen, setViewsOpen] = useState(true);
  const [dialog, setDialog] = useState<MailDialog>(null);

  const [threads, setThreads] = useState<MailThread[]>([]);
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
  const [railMenuOpen, setRailMenuOpen] = useState(false);
  const [navDrawerOpen, setNavDrawerOpen] = useState(false);
  const [connectOpen, setConnectOpen] = useState(false);

  const [counts, setCounts] = useState<{ inboxUnread: number; flagged: number }>({ inboxUnread: 0, flagged: 0 });

  const [composeOpen, setComposeOpen] = useState(false);
  const [composePrefill, setComposePrefill] = useState<ComposePrefill | null>(null);

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const [paletteIndex, setPaletteIndex] = useState(0);

  const [settingsOpen, setSettingsOpen] = useState(false);

  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastSeq = useRef(0);
  const listSeq = useRef(0);

  const dismissToast = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const notify = useCallback(
    (message: string, kind: NotifyKind = 'info', action?: ToastAction, ttlMs = 3800) => {
      toastSeq.current += 1;
      const id = toastSeq.current;
      setToasts((current) => [...current.slice(-2), { id, message, kind, action }]);
      window.setTimeout(() => dismissToast(id), ttlMs);
    },
    [dismissToast],
  );

  const resetMailboxState = useCallback(() => {
    setIdentityReady(false);
    setOwner('');
    setUserName('');
    setAccounts([]);
    setActiveAccount(undefined);
    setThreads([]);
    setDrafts([]);
    setLabels([]);
    setViews([]);
    setSelectedId(null);
    setThread(null);
    setReaderOpen(false);
    setAccountMenuOpen(false);
    setRailMenuOpen(false);
    setSettingsOpen(false);
    setComposeOpen(false);
    setConnectOpen(false);
    setCounts({ inboxUnread: 0, flagged: 0 });
  }, []);

  // Sign-in gate. A stored token is trusted only after /v1/auth/me accepts it;
  // without one the user sees AuthFlow and no mailbox request is made.
  useEffect(() => {
    let cancelled = false;
    const identity = hydrateIdentity();
    if (!identity.sessionToken) {
      setAuthState('anon');
      return;
    }
    getMe()
      .then(({ user }) => {
        if (cancelled) return;
        if (!user) {
          setAuthNotice('Your session ended. Sign in again.');
          setAuthState('anon');
          return;
        }
        const raw = user as typeof user & { displayName?: string };
        const nextOwner = user.id || user.handle || identity.ownerId;
        setOwnerId(nextOwner);
        setOwner(nextOwner);
        setUserName(raw.displayName || user.name || user.handle);
        setActiveAccount(identity.accountId);
        setAuthState('authed');
        setIdentityReady(true);
      })
      .catch(() => {
        if (cancelled) return;
        // Network or server error: keep the stored session and let the mailbox show its own errors.
        setOwner(identity.ownerId);
        setActiveAccount(identity.accountId);
        setAuthState('authed');
        setIdentityReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onUnauthorized = () => {
      resetMailboxState();
      setAuthNotice('Your session ended. Sign in again.');
      setAuthState('anon');
    };
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, [resetMailboxState]);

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

  const refreshLabels = useCallback(async () => {
    try {
      setLabels(await listLabels());
    } catch {
      setLabels([]);
    }
  }, []);

  const refreshViews = useCallback(async () => {
    try {
      setViews(await listViews());
    } catch {
      setViews([]);
    }
  }, []);

  useEffect(() => {
    if (!identityReady) return;
    void refreshLabels();
    void refreshViews();
    getPrefs()
      .then((loaded) => {
        setPrefs(loaded);
        setSidebarHidden(Boolean(loaded.sidebarHidden));
      })
      .catch(() => setPrefs(null));
  }, [identityReady, owner, refreshLabels, refreshViews]);

  const toggleSidebar = useCallback(() => {
    const next = !sidebarHidden;
    setSidebarHidden(next);
    // Server merges partial prefs, so send only the changed key.
    putPrefs({ sidebarHidden: next })
      .then((saved) => setPrefs(saved))
      .catch((cause: unknown) => notify(apiErrorMessage(cause, 'Save sidebar preference'), 'error'));
  }, [notify, sidebarHidden]);

  const hoverActions = useMemo(() => resolveHoverActions(prefs), [prefs]);
  const shortcutsOn = useMemo(() => shortcutsEnabled(prefs), [prefs]);
  const activeView = useMemo(() => views.find((entry) => entry.id === activeViewId) ?? null, [activeViewId, views]);
  const activeLabel = useMemo(() => labels.find((entry) => entry.id === activeLabelId) ?? null, [activeLabelId, labels]);

  // Reset to the first page whenever the query shape changes.
  useEffect(() => {
    setPageOffset(0);
  }, [activeAccountId, activeLabelId, activeViewId, category, focus, folderKey, listFilters, query]);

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

    const viewFilters: ThreadFilters = activeView?.filters ?? {};
    const labelFilter = activeLabelId ?? (listFilters.label || viewFilters.label || undefined);
    const scoped = Boolean(activeLabelId || activeView);
    searchThreadsPage({
      ...viewFilters,
      folder: scoped ? viewFilters.folder : folderToFolder(folderKey),
      focus: (focus || viewFilters.focus) || undefined,
      category: (category || viewFilters.category) || undefined,
      q: query || viewFilters.q,
      flaggedOnly: scoped ? viewFilters.flaggedOnly : flaggedOnly,
      label: labelFilter,
      from: listFilters.from || viewFilters.from,
      unread: listFilters.unread || viewFilters.unread,
      hasAttachment: listFilters.hasAttachment || viewFilters.hasAttachment,
      accountId: activeAccountId,
      limit: PAGE_SIZE,
      offset: pageOffset,
    })
      .then((page) => {
        if (seq !== listSeq.current) return;
        setThreads(page.threads);
        setHasMore(page.hasMore);
        setDrafts([]);
      })
      .catch((cause: unknown) => {
        if (seq !== listSeq.current) return;
        setListError(apiErrorMessage(cause, 'Load threads'));
        setThreads([]);
        setHasMore(false);
      })
      .finally(() => {
        if (seq === listSeq.current) setListLoading(false);
      });
  }, [
    activeAccountId,
    activeLabelId,
    activeView,
    category,
    flaggedOnly,
    focus,
    folderKey,
    identityReady,
    listFilters,
    owner,
    pageOffset,
    query,
    reloadToken,
  ]);

  const displayThreads = useMemo(
    () => (folderKey === 'DRAFTS' ? drafts.map(draftToThread) : threads),
    [drafts, folderKey, threads],
  );

  const reloadAll = useCallback(() => {
    setReloadToken((token) => token + 1);
    void refreshCounts();
    void refreshAccounts();
  }, [refreshAccounts, refreshCounts]);

  const handleAuthenticated = useCallback(
    (session: AuthSession) => {
      const newOwner = session.user.id || session.user.handle;
      setOwner(newOwner);
      setOwnerId(newOwner);
      setUserName(session.user.name);
      if (session.account) {
        setActiveAccount(session.account.accountId);
        setActiveAccountId(session.account.accountId);
      }
      setAuthNotice(null);
      setAuthState('authed');
      setIdentityReady(true);
      notify(`Signed in as ${session.account?.email || session.user.name}`, 'ok');
      reloadAll();
    },
    [notify, reloadAll],
  );

  const signOut = useCallback(async () => {
    await logout();
    resetMailboxState();
    setAuthNotice(null);
    setAuthState('anon');
  }, [resetMailboxState]);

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
          await patchThreadState(item.threadId, { unread: false });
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
        const { folder: nextFolder, ...state } = patch;
        if (nextFolder) {
          const target: MoveFolder =
            nextFolder === 'ARCHIVE' || nextFolder === 'TRASH' || nextFolder === 'SPAM' ? nextFolder : 'INBOX';
          await moveThread(thread.threadId, target);
        }
        if (state.unread !== undefined || state.flagged !== undefined) {
          await patchThreadState(thread.threadId, state);
        }
        notify(message, 'ok');
        if (nextFolder) {
          setSelectedId(null);
          setThread(null);
          setReaderOpen(false);
        } else {
          await refreshThread();
        }
        reloadAll();
      } catch (cause) {
        notify(apiErrorMessage(cause, message), 'error');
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
        await snoozeThreadUntil(thread.threadId, until.toISOString());
        notify(`Snoozed until ${until.toLocaleString()}`, 'ok');
        setSelectedId(null);
        setThread(null);
        setReaderOpen(false);
        reloadAll();
      } catch (cause) {
        notify(apiErrorMessage(cause, 'Snooze'), 'error');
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
        await patchThreadState(thread.threadId, { unread: false });
      }
      notify(`Marked ${unread.length} threads as read`, 'ok');
      reloadAll();
    } catch (cause) {
      notify(apiErrorMessage(cause, 'Mark all read'), 'error');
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
    setActiveLabelId(null);
    setActiveViewId(null);
    setSelectedId(null);
    setThread(null);
    setReaderOpen(false);
  }, []);

  const selectLabel = useCallback((labelId: string) => {
    setActiveLabelId(labelId);
    setActiveViewId(null);
    setCategory('');
    setFocus('');
    setListFilters(EMPTY_LIST_FILTERS);
    setSelectedId(null);
    setThread(null);
    setReaderOpen(false);
  }, []);

  const selectView = useCallback((viewId: string) => {
    setActiveViewId(viewId);
    setActiveLabelId(null);
    setCategory('');
    setFocus('');
    setListFilters(EMPTY_LIST_FILTERS);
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
    setActiveLabelId(null);
    setActiveViewId(null);
    setSelectedId(null);
    setThread(null);
    setReaderOpen(false);
  }, []);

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
        id: 'refresh',
        label: 'Sync inbox',
        hint: '',
        icon: RefreshCw,
        run: () => {
          reloadAll();
          notify('Inbox synced.', 'ok');
        },
      },
      { id: 'new-label', label: 'Create label', hint: '', icon: Tag, run: () => setDialog({ kind: 'label' }) },
      { id: 'new-view', label: 'Create view', hint: '', icon: Sparkles, run: () => setDialog({ kind: 'view' }) },
      {
        id: 'toggle-sidebar',
        label: sidebarHidden ? 'Show sidebar' : 'Hide sidebar',
        hint: '',
        icon: MessagesSquare,
        run: toggleSidebar,
      },
      ...labels.map((entry) => ({
        id: `label:${entry.id}`,
        label: `Go to label: ${entry.name}`,
        hint: '',
        icon: Tag,
        run: () => {
          setView('mail');
          selectLabel(entry.id);
        },
      })),
      ...views.map((entry) => ({
        id: `view:${entry.id}`,
        label: `Go to view: ${entry.name}`,
        hint: '',
        icon: Sparkles,
        run: () => {
          setView('mail');
          selectView(entry.id);
        },
      })),
    ],
    [
      archiveCurrent,
      deleteCurrent,
      focusSearch,
      labels,
      notify,
      openCompose,
      reloadAll,
      selectFolder,
      selectLabel,
      selectView,
      sidebarHidden,
      toggleSidebar,
      views,
    ],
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
        setDialog(null);
        return;
      }

      if (isEditable(event.target) || mod || event.altKey) return;
      if (composeOpen || connectOpen || dialog) return;
      if (!shortcutsOn) return;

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
    dialog,
    displayThreads,
    focusSearch,
    openCompose,
    openThread,
    selectedId,
    shortcutsOn,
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
  const listTitle = activeLabel
    ? activeLabel.name
    : activeView
      ? activeView.name
      : category
        ? CATEGORY_META.find((item) => item.value === category)?.label ?? 'Inbox'
        : folder.label;
  const listSubtitle = activeLabel ? 'label' : activeView ? 'view' : category ? 'category' : folder.short;

  // One account menu, opened from the sidebar switcher or the rail avatar.
  const renderAccountMenu = (variant: 'nav' | 'rail' = 'nav') => (
    <div
      className={`account-list${variant === 'rail' ? ' account-list-rail' : ''}`}
      role="menu"
      aria-label="Accounts"
    >
      {variant === 'rail' ? (
        <div className="account-list-head">
          <span className="account-name">{userName || activeAccount?.displayName || 'Signed in'}</span>
          <span className="account-addr">{activeAccount?.email || defaultFrom}</span>
        </div>
      ) : null}
      {accounts.length === 0 ? (
        <span className="account-option" style={{ cursor: 'default' }}>
          No accounts connected
        </span>
      ) : (
        accounts.map((account) => (
          <button
            key={account.accountId}
            type="button"
            role="menuitemradio"
            aria-checked={account.accountId === activeAccountId}
            aria-selected={account.accountId === activeAccountId}
            className="account-option"
            onClick={() => {
              setAccountMenuOpen(false);
              setRailMenuOpen(false);
              handleAccountSelect(account);
            }}
          >
            <span className="nav-dot" style={{ background: account.badgeColor || 'var(--accent)' }} aria-hidden />
            <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{account.email}</span>
          </button>
        ))
      )}
      <button
        type="button"
        role="menuitem"
        className="account-option"
        onClick={() => {
          setAccountMenuOpen(false);
          setRailMenuOpen(false);
          setConnectOpen(true);
        }}
      >
        <Plus size={13} aria-hidden />
        <span>Add account</span>
      </button>
      <button
        type="button"
        role="menuitem"
        className="account-option"
        onClick={() => {
          setAccountMenuOpen(false);
          setRailMenuOpen(false);
          void signOut();
        }}
      >
        <LogOut size={13} aria-hidden />
        <span>Sign out</span>
      </button>
    </div>
  );

  if (authState === 'checking') {
    return (
      <div className="auth-page" style={{ alignItems: 'center', justifyContent: 'center' }} aria-busy="true">
        <Loader2 size={24} className="auth-spin" aria-label="Loading" />
      </div>
    );
  }

  if (authState === 'anon') {
    return <AuthFlow onAuthenticated={handleAuthenticated} notice={authNotice} />;
  }

  return (
    <div
      className={`app${readerOpen ? ' reader-open' : ''}${sidebarHidden ? ' nav-hidden' : ''}${navDrawerOpen ? ' nav-drawer-open' : ''}`}
      data-view={view}
    >
      {navDrawerOpen ? (
        <div className="nav-scrim" onClick={() => setNavDrawerOpen(false)} aria-hidden />
      ) : null}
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
            <button
              type="button"
              className="rail-btn rail-folders"
              onClick={() => setNavDrawerOpen(true)}
              aria-label="Folders"
              title="Folders"
            >
              <PanelLeft size={17} aria-hidden />
            </button>
            <span className="rail-divider" aria-hidden />
            <button
              type="button"
              className="rail-btn"
              onClick={toggleSidebar}
              aria-label={sidebarHidden ? 'Show sidebar' : 'Hide sidebar'}
              aria-pressed={!sidebarHidden}
              title={sidebarHidden ? 'Show sidebar' : 'Hide sidebar'}
            >
              <PanelLeft size={17} aria-hidden />
            </button>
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
        <div className="rail-bottom" style={{ position: 'relative' }}>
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
              setAccountMenuOpen(false);
              setRailMenuOpen((open) => !open);
            }}
            title={`${userName || activeAccount?.email || 'Account'} - Accounts`}
            aria-label="Accounts"
            aria-haspopup="menu"
            aria-expanded={railMenuOpen}
            style={{ cursor: 'pointer', border: 'none', background: 'transparent', padding: 0 }}
          >
            {avatarLabel}
          </button>
          {railMenuOpen ? (
            <>
              <div className="account-menu-scrim" onClick={() => setRailMenuOpen(false)} aria-hidden />
              {renderAccountMenu('rail')}
            </>
          ) : null}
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

          {accountMenuOpen ? renderAccountMenu() : null}
        </div>

        <div
          className="nav-scroll"
          onClick={(event) => {
            if ((event.target as HTMLElement).closest('.nav-item')) setNavDrawerOpen(false);
          }}
        >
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
                  aria-current={active && !activeLabelId && !activeViewId && !category}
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
            <div className="nav-section-head">
              <button
                type="button"
                className="nav-label nav-section-toggle"
                aria-expanded={labelsOpen}
                onClick={() => setLabelsOpen((open) => !open)}
              >
                <ChevronDown size={11} aria-hidden />
                Labels
              </button>
              <button
                type="button"
                className="nav-section-add"
                onClick={() => setDialog({ kind: 'label' })}
                aria-label="Create label"
                title="Create label"
              >
                <Plus size={13} aria-hidden />
              </button>
            </div>
            {labelsOpen ? (
              labels.length === 0 ? (
                <div className="nav-empty">No labels yet</div>
              ) : (
                labels.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className="nav-item"
                    aria-current={activeLabelId === entry.id}
                    onClick={() => selectLabel(entry.id)}
                  >
                    <span className="label-dot" style={{ background: labelColorVar(entry.color) }} aria-hidden />
                    <span>{entry.name}</span>
                  </button>
                ))
              )
            ) : null}
          </div>

          <div className="nav-section">
            <div className="nav-section-head">
              <button
                type="button"
                className="nav-label nav-section-toggle"
                aria-expanded={viewsOpen}
                onClick={() => setViewsOpen((open) => !open)}
              >
                <ChevronDown size={11} aria-hidden />
                Views
              </button>
              <button
                type="button"
                className="nav-section-add"
                onClick={() => setDialog({ kind: 'view' })}
                aria-label="Create view"
                title="Create view"
              >
                <Plus size={13} aria-hidden />
              </button>
            </div>
            {viewsOpen ? (
              views.length === 0 ? (
                <div className="nav-empty">Save a search as a view</div>
              ) : (
                views.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className="nav-item"
                    aria-current={activeViewId === entry.id}
                    onClick={() => selectView(entry.id)}
                  >
                    <Eye size={15} aria-hidden />
                    <span>{entry.name}</span>
                  </button>
                ))
              )
            ) : null}
          </div>

          <div className="nav-section">
            <div className="nav-label">Workspace</div>
            <button
              type="button"
              className="nav-item"
              onClick={() => setSettingsOpen(true)}
            >
              <Settings size={15} aria-hidden />
              <span>Settings</span>
            </button>
          </div>
        </div>

        <div className="nav-foot">
          <span className="rail-owner">
            {accounts.length} account{accounts.length === 1 ? '' : 's'}
          </span>
        </div>
      </aside>

      {view === 'mail' ? (
        <header className="m-bar">
          <button
            type="button"
            className="avatar mox m-bar-avatar"
            onClick={() => setNavDrawerOpen(true)}
            aria-label="Open folders and accounts"
            title={userName || activeAccount?.email || 'Folders'}
          >
            {avatarLabel}
          </button>
          <span className="m-bar-title">{listTitle}</span>
          <button type="button" className="m-bar-btn" onClick={focusSearch} aria-label="Search" title="Search">
            <Search size={19} aria-hidden />
          </button>
        </header>
      ) : null}

      {view === 'mail' ? (
        <button
          type="button"
          className="m-fab"
          onClick={() => openCompose(null)}
          aria-label="Compose"
        >
          <Plus size={20} aria-hidden />
          <span>New mail</span>
        </button>
      ) : null}

      {view === 'mail' ? (
        <>
          <MailList
            title={listTitle}
            subtitle={listSubtitle}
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
              shortcutsOn &&
              view === 'mail' &&
              !composeOpen &&
              !connectOpen &&
              !paletteOpen &&
              !settingsOpen &&
              !dialog
            }
            onNotify={notify}
            labels={labels}
            hoverActions={hoverActions}
            filters={listFilters}
            onFiltersChange={setListFilters}
            page={folderKey === 'DRAFTS' ? undefined : { offset: pageOffset, limit: PAGE_SIZE, hasMore }}
            onPageChange={setPageOffset}
            onLabelsChanged={() => void refreshLabels()}
            onCreateLabel={() => setDialog({ kind: 'label' })}
            emptyHint={folderKey === 'SNOOZED' && !activeLabel && !activeView ? 'Snoozed threads come back here when they wake up.' : undefined}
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

      <ComposeModal
        open={composeOpen}
        prefill={composePrefill}
        accounts={accounts}
        defaultFrom={defaultFrom}
        onClose={() => setComposeOpen(false)}
        onSent={(message: string, undo?: ComposeUndo) => {
          if (undo) {
            notify(
              'Sending message',
              'info',
              {
                label: 'Undo',
                run: async () => {
                  try {
                    await undoPendingSend(undo.jobId);
                    openCompose(undo.restore);
                    notify('Send cancelled. Your message is back in the editor.', 'ok');
                  } catch (cause) {
                    notify(composeErrorMessage(cause, 'Too late to undo. The message was sent.'), 'error');
                  } finally {
                    reloadAll();
                  }
                },
              },
              Math.max(undo.seconds, 1) * 1000,
            );
            // The server dispatches the held message at window end (+250ms); refresh so Sent shows it.
            window.setTimeout(() => reloadAll(), Math.max(undo.seconds, 1) * 1000 + 1500);
          } else {
            notify(message, 'ok');
          }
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

      <CommandPalette
        isOpen={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onCompose={handlePaletteCompose}
        onNavigate={handlePaletteNavigate}
        onOpenSettings={handlePaletteOpenSettings}
        onToggleDensity={handlePaletteToggleDensity}
        onMarkAllRead={handlePaletteMarkAllRead}
        labels={labels}
        views={views}
        onOpenLabel={(labelId) => {
          setView('mail');
          selectLabel(labelId);
        }}
        onOpenView={(viewId) => {
          setView('mail');
          selectView(viewId);
        }}
        onCreateLabel={() => setDialog({ kind: 'label' })}
        onCreateView={() => setDialog({ kind: 'view' })}
        onToggleSidebar={toggleSidebar}
      />

      {dialog ? (
        <CreateDialog
          kind={dialog.kind}
          searchFilters={{
            q: query || undefined,
            folder: activeLabelId || activeView ? undefined : folderToFolder(folderKey),
            label: activeLabelId ?? (listFilters.label || undefined),
            from: listFilters.from || undefined,
            unread: listFilters.unread || undefined,
            hasAttachment: listFilters.hasAttachment || undefined,
            category: category || undefined,
            focus: focus || undefined,
          }}
          nextPosition={views.length}
          onClose={() => setDialog(null)}
          onCreated={(created) => {
            setDialog(null);
            if (created.kind === 'label') {
              notify(`Label "${created.label.name}" created`, 'ok');
              setLabels((current) => [...current.filter((entry) => entry.id !== created.label.id), created.label]);
              void refreshLabels();
            } else {
              notify(`View "${created.view.name}" saved`, 'ok');
              setViews((current) => [...current.filter((entry) => entry.id !== created.view.id), created.view]);
              void refreshViews();
              setView('mail');
              selectView(created.view.id);
            }
          }}
        />
      ) : null}

      <SettingsModal
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        owner={owner}
        activeAccountEmail={activeAccount?.email || defaultFrom}
        accounts={accounts}
        onSignOut={() => {
          setSettingsOpen(false);
          void signOut();
        }}
      />

      <div className="toast-wrap" aria-live="polite">
        {toasts.map((toast) => (
          <div key={toast.id} className={`toast${toast.kind === 'error' ? ' error' : toast.kind === 'ok' ? ' ok' : ''}`}>
            {toast.kind === 'error' ? <ShieldAlert size={13} aria-hidden /> : null}
            {toast.message}
            {toast.action ? (
              <button
                type="button"
                className="toast-action"
                onClick={() => {
                  dismissToast(toast.id);
                  void toast.action?.run();
                }}
              >
                {toast.action.label}
              </button>
            ) : null}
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

type CreatedEntity = { kind: 'label'; label: Label } | { kind: 'view'; view: MailView };

interface CreateDialogProps {
  kind: 'label' | 'view';
  searchFilters: ThreadFilters;
  nextPosition: number;
  onClose: () => void;
  onCreated: (created: CreatedEntity) => void;
}

function compactFilters(filters: ThreadFilters): ThreadFilters {
  const out: ThreadFilters = {};
  for (const [key, value] of Object.entries(filters) as Array<[keyof ThreadFilters, unknown]>) {
    if (value === undefined || value === '' || value === false) continue;
    (out as Record<string, unknown>)[key] = value;
  }
  return out;
}

function describeFilters(filters: ThreadFilters): string[] {
  const parts: string[] = [];
  if (filters.folder) parts.push(`in:${filters.folder.toLowerCase()}`);
  if (filters.q) parts.push(`"${filters.q}"`);
  if (filters.from) parts.push(`from:${filters.from}`);
  if (filters.label) parts.push('has label');
  if (filters.unread) parts.push('unread');
  if (filters.hasAttachment) parts.push('has:attachment');
  if (filters.category) parts.push(`category:${filters.category.toLowerCase()}`);
  if (filters.focus) parts.push(filters.focus.toLowerCase());
  return parts;
}

function CreateDialog({ kind, searchFilters, nextPosition, onClose, onCreated }: CreateDialogProps) {
  const [name, setName] = useState('');
  const [color, setColor] = useState<LabelColor>('accent');
  const [fromRule, setFromRule] = useState('');
  const [sort, setSort] = useState<ViewSort>('newest');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filters = useMemo(() => compactFilters(searchFilters), [searchFilters]);
  const filterParts = useMemo(() => describeFilters(filters), [filters]);
  const isLabel = kind === 'label';
  const title = isLabel ? 'Create label' : 'Save view';

  const submit = async () => {
    if (busy) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Name is required');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (isLabel) {
        const rule = fromRule.trim();
        const label = await createLabel({
          name: trimmed,
          color,
          rules: rule ? [{ field: 'from', op: 'contains', value: rule }] : undefined,
        });
        onCreated({ kind: 'label', label });
      } else {
        const view = await createView({ name: trimmed, filters, sort, position: nextPosition });
        onCreated({ kind: 'view', view });
      }
    } catch (cause) {
      setError(apiErrorMessage(cause, title));
      setBusy(false);
    }
  };

  return (
    <div className="overlay" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="modal narrow" role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2 className="modal-title">{title}</h2>
          <button type="button" className="btn ghost" onClick={onClose} aria-label="Close" disabled={busy}>
            <X size={14} aria-hidden />
          </button>
        </div>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <div className="modal-body">
            {error ? (
              <p className="mail-dialog-error" role="alert">
                {error}
              </p>
            ) : null}
            <label className="mail-dialog-field">
              <span>Name</span>
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={64}
                placeholder={isLabel ? 'e.g. Receipts' : 'e.g. Unread from team'}
                autoFocus
                autoComplete="off"
                spellCheck={false}
              />
            </label>

            {isLabel ? (
              <>
                <div className="mail-dialog-field">
                  <span id="label-color-heading">Color</span>
                  <div className="color-swatches" role="radiogroup" aria-labelledby="label-color-heading">
                    {LABEL_COLORS.map((swatch) => (
                      <button
                        key={swatch}
                        type="button"
                        role="radio"
                        aria-checked={color === swatch}
                        aria-label={swatch}
                        className="color-swatch"
                        style={{ background: labelColorVar(swatch) }}
                        onClick={() => setColor(swatch)}
                      />
                    ))}
                  </div>
                </div>
                <label className="mail-dialog-field">
                  <span>Auto-apply to mail from (optional)</span>
                  <input
                    value={fromRule}
                    onChange={(event) => setFromRule(event.target.value)}
                    placeholder="name@company.com or company.com"
                    autoComplete="off"
                    spellCheck={false}
                  />
                </label>
              </>
            ) : (
              <>
                <div className="mail-dialog-field">
                  <span>Filters from current search</span>
                  <div className="nav-empty" style={{ padding: 0 }}>
                    {filterParts.length > 0 ? filterParts.join(' · ') : 'No filters: this view shows the inbox'}
                  </div>
                </div>
                <label className="mail-dialog-field">
                  <span>Sort</span>
                  <select value={sort} onChange={(event) => setSort(event.target.value as ViewSort)}>
                    <option value="newest">Newest first</option>
                    <option value="oldest">Oldest first</option>
                  </select>
                </label>
              </>
            )}
          </div>
          <div className="modal-foot">
            <button type="submit" className="btn primary" disabled={busy}>
              {busy ? <span className="spinner" aria-hidden /> : null}
              {isLabel ? 'Create' : 'Save view'}
            </button>
            <span className="act-spacer" />
            <button type="button" className="btn ghost" onClick={onClose} disabled={busy}>
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
