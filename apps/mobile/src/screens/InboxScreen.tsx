import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { AlertTriangle, Clock, Inbox, Plus, RefreshCw, Search } from 'lucide-react-native';
import { colors } from '../theme/colors';
import { radii, spacing, typography } from '../theme/spacing';
import { Account, Category, Folder, Thread } from '../types';
import { apiClient } from '../lib/api-client';
import { errorMessage, formatScheduledAt, initialsFor, avatarColor, snoozePresets } from '../lib/mail-utils';
import type { SnoozePreset } from '../lib/mail-utils';
import { CategoryChips, FocusTab } from '../components/CategoryChips';
import { FolderDrawer } from '../components/FolderDrawer';
import { ThreadAction, ThreadCard } from '../components/ThreadCard';

export interface InboxScreenProps {
  navigation: {
    navigate: {
      (screen: 'ThreadDetail', params: { threadId: string; subject: string }): void;
      (screen: 'Compose', params?: { threadId?: string; inReplyTo?: string; subject?: string; to?: string[] }): void;
    };
  };
}

const FOLDER_TITLES: Record<Folder, string> = {
  INBOX: 'Inbox',
  SENT: 'Sent',
  DRAFTS: 'Drafts',
  SNOOZED: 'Snoozed',
  SCHEDULED: 'Scheduled',
  ARCHIVE: 'Archive',
  SPAM: 'Spam',
  TRASH: 'Trash',
};

export function InboxScreen({ navigation }: InboxScreenProps): React.ReactNode {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [activeAccountId, setActiveAccountId] = useState<string | null>(null);
  const [folder, setFolder] = useState<Folder>('INBOX');
  const [category, setCategory] = useState<Category>('PRIMARY');
  const [focus, setFocus] = useState<FocusTab>('ALL');
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [threads, setThreads] = useState<Thread[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [snoozeTarget, setSnoozeTarget] = useState<Thread | null>(null);
  const [snoozing, setSnoozing] = useState(false);
  const requestSeq = useRef(0);

  const presets: SnoozePreset[] = useMemo(() => snoozePresets(), []);

  useEffect(() => {
    let cancelled = false;
    apiClient
      .getAccounts()
      .then((rows) => {
        if (cancelled) return;
        setAccounts(rows);
        setActiveAccountId((current) => current ?? rows[0]?.accountId ?? null);
      })
      .catch((cause) => {
        if (!cancelled) setError(errorMessage(cause));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query.trim()), 260);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    const seq = requestSeq.current + 1;
    requestSeq.current = seq;
    let cancelled = false;
    setLoading(true);
    setError(null);
    apiClient
      .getThreads({
        accountId: activeAccountId ?? undefined,
        folder,
        category,
        focus: focus === 'ALL' ? undefined : focus,
        q: debouncedQuery || undefined,
      })
      .then((rows) => {
        if (!cancelled && requestSeq.current === seq) setThreads(rows);
      })
      .catch((cause) => {
        if (!cancelled && requestSeq.current === seq) {
          setThreads([]);
          setError(errorMessage(cause));
        }
      })
      .finally(() => {
        if (!cancelled && requestSeq.current === seq) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeAccountId, folder, category, focus, debouncedQuery]);

  const activeAccount = accounts.find((account) => account.accountId === activeAccountId) ?? null;

  const folderUnread = useMemo(() => {
    if (folder !== 'INBOX') return undefined;
    const count = threads.filter((thread) => thread.unread).length;
    return { INBOX: count };
  }, [folder, threads]);

  const replaceThread = (updated: Thread) => {
    setThreads((current) =>
      current.map((thread) => (thread.threadId === updated.threadId ? updated : thread)),
    );
  };

  const removeThread = (threadId: string) => {
    setThreads((current) => current.filter((thread) => thread.threadId !== threadId));
  };

  const refresh = async (): Promise<void> => {
    setRefreshing(true);
    try {
      const rows = await apiClient.getThreads({
        accountId: activeAccountId ?? undefined,
        folder,
        category,
        focus: focus === 'ALL' ? undefined : focus,
        q: debouncedQuery || undefined,
      });
      setThreads(rows);
      setError(null);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setRefreshing(false);
    }
  };

  const sync = async (): Promise<void> => {
    if (!activeAccountId || syncing) return;
    setSyncing(true);
    setError(null);
    try {
      await apiClient.syncAccount(activeAccountId);
      await refresh();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSyncing(false);
    }
  };

  const handleAction = async (action: ThreadAction, thread: Thread): Promise<void> => {
    if (action === 'snooze') {
      setSnoozeTarget(thread);
      return;
    }
    try {
      if (action === 'toggleRead') {
        const updated = await apiClient.updateThread(thread.threadId, { unread: !thread.unread });
        replaceThread(updated);
        return;
      }
      if (action === 'toggleFlag') {
        const updated = await apiClient.updateThread(thread.threadId, { flagged: !thread.flagged });
        replaceThread(updated);
        return;
      }
      if (action === 'archive') {
        const updated = await apiClient.updateThread(thread.threadId, { folder: 'ARCHIVE' });
        if (folder === 'INBOX' || folder === 'ARCHIVE') removeThread(thread.threadId);
        else replaceThread(updated);
        return;
      }
      if (action === 'trash') {
        const updated = await apiClient.updateThread(thread.threadId, { folder: 'TRASH' });
        if (folder === 'INBOX' || folder === 'TRASH') removeThread(thread.threadId);
        else replaceThread(updated);
      }
    } catch (cause) {
      setError(errorMessage(cause));
    }
  };

  const confirmSnooze = async (preset: SnoozePreset): Promise<void> => {
    if (!snoozeTarget || snoozing) return;
    setSnoozing(true);
    try {
      await apiClient.snoozeThread(snoozeTarget.threadId, preset.iso);
      removeThread(snoozeTarget.threadId);
      setSnoozeTarget(null);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSnoozing(false);
    }
  };

  const selectAccount = (account: Account) => {
    setActiveAccountId(account.accountId);
    setDrawerOpen(false);
  };

  const selectFolder = (next: Folder) => {
    setFolder(next);
    setDrawerOpen(false);
  };

  const openThread = (thread: Thread) => {
    navigation.navigate('ThreadDetail', { threadId: thread.threadId, subject: thread.subject });
  };

  const renderHeader = () => (
    <View>
      <View style={styles.header}>
        <TouchableOpacity
          style={[styles.accountAvatar, { backgroundColor: avatarColor(activeAccount?.email ?? 'quantmail') }]}
          onPress={() => setDrawerOpen(true)}
          accessibilityRole="button"
          accessibilityLabel="Open accounts and folders"
        >
          <Text style={styles.accountInitials}>
            {initialsFor(activeAccount?.displayName || activeAccount?.email || 'QM')}
          </Text>
        </TouchableOpacity>

        <View style={styles.headerTitle}>
          <Text style={styles.eyebrow}>{activeAccount?.email ?? 'NO ACCOUNT'}</Text>
          <Text style={styles.title}>{FOLDER_TITLES[folder]}</Text>
        </View>

        <TouchableOpacity
          style={[styles.syncButton, syncing && styles.syncButtonBusy]}
          onPress={() => {
            void sync();
          }}
          disabled={syncing || !activeAccountId}
          accessibilityRole="button"
          accessibilityLabel="Sync mailbox"
          accessibilityState={{ busy: syncing, disabled: syncing || !activeAccountId }}
        >
          {syncing ? (
            <ActivityIndicator size="small" color={colors.accent} />
          ) : (
            <RefreshCw size={15} color={colors.textSecondary} />
          )}
          <Text style={[styles.syncLabel, syncing && { color: colors.accent }]}>
            {syncing ? 'SYNCING' : 'SYNC'}
          </Text>
        </TouchableOpacity>
      </View>

      <View style={styles.searchBar}>
        <Search size={16} color={colors.muted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search sender, subject, or body"
          placeholderTextColor={colors.muted}
          style={styles.searchInput}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          accessibilityLabel="Search mail"
        />
        {query.length > 0 ? (
          <TouchableOpacity
            onPress={() => setQuery('')}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel="Clear search"
          >
            <Text style={styles.clear}>x</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <CategoryChips
        category={category}
        focus={focus}
        onCategoryChange={setCategory}
        onFocusChange={setFocus}
      />

      {error ? (
        <View style={styles.errorBanner}>
          <AlertTriangle size={15} color={colors.warning} />
          <Text style={styles.errorText} numberOfLines={2}>
            {error}
          </Text>
          <TouchableOpacity onPress={() => void refresh()} accessibilityRole="button" accessibilityLabel="Retry loading">
            <Text style={styles.retry}>RETRY</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {loading && threads.length === 0 ? (
        <View style={styles.loadingRow}>
          <ActivityIndicator color={colors.accent} />
          <Text style={styles.loadingLabel}>Loading {FOLDER_TITLES[folder].toLowerCase()}</Text>
        </View>
      ) : null}
    </View>
  );

  return (
    <View style={styles.screen}>
      <FlatList
        data={threads}
        keyExtractor={(item: Thread) => item.threadId}
        renderItem={({ item }: { item: Thread }) => (
          <ThreadCard thread={item} onPress={openThread} onAction={handleAction} />
        )}
        ListHeaderComponent={renderHeader()}
        ListEmptyComponent={
          !loading ? (
            <View style={styles.empty}>
              <Inbox size={34} color={colors.muted} />
              <Text style={styles.emptyTitle}>{debouncedQuery ? 'No matches' : 'Nothing here'}</Text>
              <Text style={styles.emptyBody}>
                {debouncedQuery
                  ? `No ${FOLDER_TITLES[folder].toLowerCase()} messages match "${debouncedQuery}".`
                  : `No messages in ${FOLDER_TITLES[folder].toLowerCase()} for this category and focus.`}
              </Text>
            </View>
          ) : null
        }
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              void refresh();
            }}
            tintColor={colors.accent}
            colors={[colors.accent]}
            progressBackgroundColor={colors.surfaceElevated}
          />
        }
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      />

      <TouchableOpacity
        style={styles.fab}
        onPress={() => navigation.navigate('Compose', {})}
        accessibilityRole="button"
        accessibilityLabel="Compose new message"
        activeOpacity={0.85}
      >
        <Plus size={24} color={colors.textInverse} />
      </TouchableOpacity>

      <FolderDrawer
        visible={drawerOpen}
        accounts={accounts}
        activeAccountId={activeAccountId}
        activeFolder={folder}
        unreadCounts={folderUnread}
        onSelectAccount={selectAccount}
        onSelectFolder={selectFolder}
        onClose={() => setDrawerOpen(false)}
      />

      <Modal
        visible={snoozeTarget !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setSnoozeTarget(null)}
      >
        <View style={styles.sheetOverlay}>
          <TouchableOpacity
            style={styles.sheetBackdrop}
            activeOpacity={1}
            onPress={() => setSnoozeTarget(null)}
            accessibilityLabel="Dismiss snooze options"
          />
          <View style={styles.sheet}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <Clock size={18} color={colors.warning} />
              <Text style={styles.sheetTitle}>Snooze thread</Text>
            </View>
            <Text style={styles.sheetSubject} numberOfLines={1}>
              {snoozeTarget?.subject ?? ''}
            </Text>
            <ScrollView>
              {presets.map((preset) => (
                <TouchableOpacity
                  key={preset.id}
                  style={styles.presetRow}
                  onPress={() => {
                    void confirmSnooze(preset);
                  }}
                  disabled={snoozing}
                  accessibilityRole="button"
                  accessibilityLabel={`Snooze until ${preset.label}`}
                >
                  <Text style={styles.presetLabel}>{preset.label}</Text>
                  <Text style={styles.presetTime}>{formatScheduledAt(preset.iso)}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            {snoozing ? (
              <ActivityIndicator color={colors.accent} style={{ marginTop: spacing.sm }} />
            ) : null}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  listContent: {
    paddingBottom: 120,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.base,
    paddingTop: spacing.quad,
    paddingBottom: spacing.sm,
  },
  accountAvatar: {
    width: 38,
    height: 38,
    borderRadius: radii.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accountInitials: {
    color: colors.textInverse,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.heavy,
  },
  headerTitle: {
    flex: 1,
    minWidth: 0,
  },
  eyebrow: {
    color: colors.muted,
    fontSize: typography.fontSizes.tiny,
    letterSpacing: typography.letterSpacing.wide,
  },
  title: {
    color: colors.text,
    fontSize: typography.fontSizes.xl,
    fontWeight: typography.fontWeights.heavy,
    letterSpacing: typography.letterSpacing.tight,
  },
  syncButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    minWidth: 78,
    justifyContent: 'center',
  },
  syncButtonBusy: {
    borderColor: colors.accent,
    backgroundColor: colors.accentSubtle,
  },
  syncLabel: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.tiny,
    fontWeight: typography.fontWeights.bold,
    letterSpacing: typography.letterSpacing.wide,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginHorizontal: spacing.base,
    marginVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    backgroundColor: colors.surface,
  },
  searchInput: {
    flex: 1,
    color: colors.text,
    fontSize: typography.fontSizes.sm,
    paddingVertical: spacing.sm,
  },
  clear: {
    color: colors.muted,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.bold,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginHorizontal: spacing.base,
    marginBottom: spacing.sm,
    padding: spacing.sm,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.warning,
    backgroundColor: colors.warningSubtle,
  },
  errorText: {
    flex: 1,
    color: colors.textSecondary,
    fontSize: typography.fontSizes.xs,
  },
  retry: {
    color: colors.warning,
    fontSize: typography.fontSizes.tiny,
    fontWeight: typography.fontWeights.heavy,
    letterSpacing: typography.letterSpacing.wide,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.md,
  },
  loadingLabel: {
    color: colors.muted,
    fontSize: typography.fontSizes.xs,
  },
  empty: {
    alignItems: 'center',
    paddingTop: spacing.huge,
    paddingHorizontal: spacing.xl,
    gap: spacing.sm,
  },
  emptyTitle: {
    color: colors.text,
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.semibold,
  },
  emptyBody: {
    color: colors.muted,
    fontSize: typography.fontSizes.sm,
    textAlign: 'center',
    lineHeight: typography.lineHeights.sm,
  },
  fab: {
    position: 'absolute',
    right: spacing.lg,
    bottom: spacing.xxl,
    width: 56,
    height: 56,
    borderRadius: radii.full,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.accentHover,
  },
  sheetOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: colors.overlay,
  },
  sheetBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  sheet: {
    backgroundColor: colors.modalBackground,
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    paddingBottom: spacing.xxxl,
    maxHeight: '70%',
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: radii.full,
    backgroundColor: colors.border,
    marginBottom: spacing.md,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  sheetTitle: {
    color: colors.text,
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.bold,
  },
  sheetSubject: {
    color: colors.muted,
    fontSize: typography.fontSizes.sm,
    marginTop: spacing.xs,
    marginBottom: spacing.md,
  },
  presetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  presetLabel: {
    color: colors.text,
    fontSize: typography.fontSizes.base,
  },
  presetTime: {
    color: colors.muted,
    fontSize: typography.fontSizes.xs,
  },
});
