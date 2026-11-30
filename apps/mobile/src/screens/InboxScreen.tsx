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
import {
  AlertTriangle,
  Archive,
  Check,
  ChevronDown,
  Clock,
  Filter,
  Inbox,
  Mail,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  SquarePen,
  Trash2,
  X,
} from 'lucide-react-native';
import { colors } from '../theme/colors';
import { radii, spacing, typography } from '../theme/spacing';
import { Account, Folder, Thread } from '../types';
import { apiClient } from '../lib/api-client';
import {
  avatarColor,
  errorMessage,
  formatScheduledAt,
  initialsFor,
  snoozePresets,
} from '../lib/mail-utils';
import type { SnoozePreset } from '../lib/mail-utils';
import { CategoryChips, CategoryFilter, FocusTab } from '../components/CategoryChips';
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
  const [category, setCategory] = useState<CategoryFilter>('ALL');
  const [focus, setFocus] = useState<FocusTab>('FOCUSED');
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [filterModalOpen, setFilterModalOpen] = useState(false);
  const [filterUnreadOnly, setFilterUnreadOnly] = useState(false);
  const [filterFlaggedOnly, setFilterFlaggedOnly] = useState(false);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [unreadCounts, setUnreadCounts] = useState<{ focused: number; other: number }>({
    focused: 0,
    other: 0,
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [snoozeTarget, setSnoozeTarget] = useState<Thread | null>(null);
  const [snoozing, setSnoozing] = useState(false);
  const [selectedThreadIds, setSelectedThreadIds] = useState<Set<string>>(new Set());
  const [batchActing, setBatchActing] = useState(false);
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

  const loadUnreadCounts = async (accountId?: string, currentFolder: Folder = folder) => {
    try {
      const unreads = await apiClient.getThreads({
        accountId,
        folder: currentFolder,
        unreadOnly: true,
        limit: 100,
      });
      const fCount = unreads.filter((t) => t.focus === 'FOCUSED').length;
      const oCount = unreads.filter((t) => t.focus === 'OTHER').length;
      setUnreadCounts({ focused: fCount, other: oCount });
    } catch {
      // Retain fallback counts from current loaded threads
    }
  };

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
        category: category === 'ALL' ? undefined : category,
        focus: focus === 'ALL' ? undefined : focus,
        q: debouncedQuery || undefined,
        unreadOnly: filterUnreadOnly || undefined,
        flaggedOnly: filterFlaggedOnly || undefined,
      })
      .then((rows) => {
        if (!cancelled && requestSeq.current === seq) {
          setThreads(rows);
        }
      })
      .catch((cause) => {
        if (!cancelled && requestSeq.current === seq) {
          setThreads([]);
          setError(errorMessage(cause));
        }
      })
      .finally(() => {
        if (!cancelled && requestSeq.current === seq) {
          setLoading(false);
        }
      });

    void loadUnreadCounts(activeAccountId ?? undefined, folder);

    return () => {
      cancelled = true;
    };
  }, [
    activeAccountId,
    folder,
    category,
    focus,
    debouncedQuery,
    filterUnreadOnly,
    filterFlaggedOnly,
  ]);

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
    setSelectedThreadIds((current) => {
      if (!current.has(threadId)) return current;
      const next = new Set(current);
      next.delete(threadId);
      return next;
    });
  };

  const refresh = async (): Promise<void> => {
    setRefreshing(true);
    try {
      const rows = await apiClient.getThreads({
        accountId: activeAccountId ?? undefined,
        folder,
        category: category === 'ALL' ? undefined : category,
        focus: focus === 'ALL' ? undefined : focus,
        q: debouncedQuery || undefined,
        unreadOnly: filterUnreadOnly || undefined,
        flaggedOnly: filterFlaggedOnly || undefined,
      });
      setThreads(rows);
      setError(null);
      await loadUnreadCounts(activeAccountId ?? undefined, folder);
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
        void loadUnreadCounts(activeAccountId ?? undefined, folder);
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
        void loadUnreadCounts(activeAccountId ?? undefined, folder);
        return;
      }
      if (action === 'trash') {
        const updated = await apiClient.updateThread(thread.threadId, { folder: 'TRASH' });
        if (folder === 'INBOX' || folder === 'TRASH') removeThread(thread.threadId);
        else replaceThread(updated);
        void loadUnreadCounts(activeAccountId ?? undefined, folder);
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
      void loadUnreadCounts(activeAccountId ?? undefined, folder);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSnoozing(false);
    }
  };

  const selectAccount = (account: Account) => {
    setActiveAccountId(account.accountId);
    setSelectedThreadIds(new Set());
    setDrawerOpen(false);
  };

  const selectFolder = (next: Folder) => {
    setFolder(next);
    setSelectedThreadIds(new Set());
    setDrawerOpen(false);
  };

  const openThread = (thread: Thread) => {
    navigation.navigate('ThreadDetail', { threadId: thread.threadId, subject: thread.subject });
  };

  const isSelectionMode = selectedThreadIds.size > 0;

  const toggleSelectThread = (threadId: string) => {
    setSelectedThreadIds((current) => {
      const next = new Set(current);
      if (next.has(threadId)) {
        next.delete(threadId);
      } else {
        next.add(threadId);
      }
      return next;
    });
  };

  const handleThreadPress = (thread: Thread) => {
    if (isSelectionMode) {
      toggleSelectThread(thread.threadId);
    } else {
      openThread(thread);
    }
  };

  const handleThreadLongPress = (thread: Thread) => {
    if (!isSelectionMode) {
      setSelectedThreadIds(new Set([thread.threadId]));
    } else {
      toggleSelectThread(thread.threadId);
    }
  };

  const handleSelectAll = () => {
    if (selectedThreadIds.size === threads.length) {
      setSelectedThreadIds(new Set());
    } else {
      setSelectedThreadIds(new Set(threads.map((t) => t.threadId)));
    }
  };

  const handleArchiveAll = async (): Promise<void> => {
    if (selectedThreadIds.size === 0 || batchActing) return;
    setBatchActing(true);
    const ids = Array.from(selectedThreadIds);
    try {
      await Promise.all(
        ids.map((threadId) => apiClient.updateThread(threadId, { folder: 'ARCHIVE' })),
      );
      if (folder === 'INBOX' || folder === 'ARCHIVE') {
        setThreads((current) => current.filter((t) => !selectedThreadIds.has(t.threadId)));
      } else {
        setThreads((current) =>
          current.map((t) =>
            selectedThreadIds.has(t.threadId) ? { ...t, folder: 'ARCHIVE' } : t,
          ),
        );
      }
      setSelectedThreadIds(new Set());
      void loadUnreadCounts(activeAccountId ?? undefined, folder);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBatchActing(false);
    }
  };

  const handleDeleteAll = async (): Promise<void> => {
    if (selectedThreadIds.size === 0 || batchActing) return;
    setBatchActing(true);
    const ids = Array.from(selectedThreadIds);
    try {
      await Promise.all(
        ids.map((threadId) => apiClient.updateThread(threadId, { folder: 'TRASH' })),
      );
      if (folder === 'INBOX' || folder === 'TRASH') {
        setThreads((current) => current.filter((t) => !selectedThreadIds.has(t.threadId)));
      } else {
        setThreads((current) =>
          current.map((t) =>
            selectedThreadIds.has(t.threadId) ? { ...t, folder: 'TRASH' } : t,
          ),
        );
      }
      setSelectedThreadIds(new Set());
      void loadUnreadCounts(activeAccountId ?? undefined, folder);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBatchActing(false);
    }
  };

  const handleMarkReadAll = async (): Promise<void> => {
    if (selectedThreadIds.size === 0 || batchActing) return;
    setBatchActing(true);
    const ids = Array.from(selectedThreadIds);
    try {
      await Promise.all(
        ids.map((threadId) => apiClient.updateThread(threadId, { unread: false })),
      );
      setThreads((current) =>
        current.map((t) =>
          selectedThreadIds.has(t.threadId) ? { ...t, unread: false } : t,
        ),
      );
      setSelectedThreadIds(new Set());
      void loadUnreadCounts(activeAccountId ?? undefined, folder);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBatchActing(false);
    }
  };

  const renderHeader = () => (
    <View>
      {isSelectionMode ? (
        <View style={styles.selectionBar}>
          <View style={styles.selectionTopRow}>
            <TouchableOpacity
              style={styles.selectionCloseButton}
              onPress={() => setSelectedThreadIds(new Set())}
              accessibilityRole="button"
              accessibilityLabel="Cancel selection mode"
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <X size={20} color={colors.text} />
            </TouchableOpacity>

            <Text style={styles.selectionCountText}>
              {selectedThreadIds.size} selected
            </Text>

            <View style={styles.selectionSpacer} />

            <TouchableOpacity
              style={styles.selectAllButton}
              onPress={handleSelectAll}
              accessibilityRole="button"
              accessibilityLabel={
                selectedThreadIds.size === threads.length ? 'Deselect all' : 'Select all'
              }
            >
              <Text style={styles.selectAllLabel}>
                {selectedThreadIds.size === threads.length ? 'Deselect All' : 'Select All'}
              </Text>
            </TouchableOpacity>
          </View>

          <View style={styles.selectionActionsRow}>
            <TouchableOpacity
              style={[styles.batchActionButton, styles.batchArchiveButton]}
              onPress={() => void handleArchiveAll()}
              disabled={batchActing}
              accessibilityRole="button"
              accessibilityLabel="Archive all selected threads"
            >
              <Archive size={14} color={colors.success} />
              <Text style={[styles.batchActionText, { color: colors.success }]}>Archive All</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.batchActionButton, styles.batchDeleteButton]}
              onPress={() => void handleDeleteAll()}
              disabled={batchActing}
              accessibilityRole="button"
              accessibilityLabel="Delete all selected threads"
            >
              <Trash2 size={14} color={colors.danger} />
              <Text style={[styles.batchActionText, { color: colors.danger }]}>Delete All</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.batchActionButton, styles.batchReadButton]}
              onPress={() => void handleMarkReadAll()}
              disabled={batchActing}
              accessibilityRole="button"
              accessibilityLabel="Mark all selected threads as read"
            >
              <Mail size={14} color={colors.accent} />
              <Text style={[styles.batchActionText, { color: colors.accent }]}>Mark Read All</Text>
            </TouchableOpacity>

            {batchActing ? (
              <ActivityIndicator size="small" color={colors.accent} style={{ marginLeft: spacing.xs }} />
            ) : null}
          </View>
        </View>
      ) : (
        <View style={styles.header}>
          <TouchableOpacity
            style={styles.accountButton}
            onPress={() => setDrawerOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="Open accounts and folders"
          >
            <View
              style={[
                styles.accountAvatar,
                { backgroundColor: avatarColor(activeAccount?.email ?? 'quantmail') },
              ]}
            >
              <Text style={styles.accountInitials}>
                {initialsFor(activeAccount?.displayName || activeAccount?.email || 'QM')}
              </Text>
            </View>
            <View style={styles.accountInfo}>
              <Text style={styles.accountHandle} numberOfLines={1}>
                @{activeAccount?.displayName || activeAccount?.email?.split('@')[0] || 'me'}
              </Text>
              <View style={styles.folderRow}>
                <Text style={styles.folderTitle}>{FOLDER_TITLES[folder]}</Text>
                <ChevronDown size={14} color={colors.muted} />
              </View>
            </View>
          </TouchableOpacity>

          <View style={styles.headerSpacer} />

          <View style={styles.headerActions}>
            <TouchableOpacity
              style={[
                styles.headerIconButton,
                (filterUnreadOnly || filterFlaggedOnly) && styles.headerIconButtonActive,
              ]}
              onPress={() => setFilterModalOpen(true)}
              accessibilityRole="button"
              accessibilityLabel="Filter threads"
            >
              <SlidersHorizontal
                size={17}
                color={filterUnreadOnly || filterFlaggedOnly ? colors.accent : colors.textSecondary}
              />
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.headerIconButton,
                (searchOpen || query.length > 0) && styles.headerIconButtonActive,
              ]}
              onPress={() => setSearchOpen((prev) => !prev)}
              accessibilityRole="button"
              accessibilityLabel="Toggle search bar"
            >
              <Search
                size={17}
                color={searchOpen || query.length > 0 ? colors.accent : colors.textSecondary}
              />
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.headerComposeButton}
              onPress={() => navigation.navigate('Compose', {})}
              accessibilityRole="button"
              accessibilityLabel="Compose new message"
            >
              <SquarePen size={16} color={colors.accent} />
            </TouchableOpacity>
          </View>
        </View>
      )}

      {searchOpen || query.length > 0 ? (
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
      ) : null}

      {filterUnreadOnly || filterFlaggedOnly ? (
        <View style={styles.activeFilterBar}>
          <Text style={styles.activeFilterLabel}>
            Filtered: {filterUnreadOnly ? 'Unread' : ''}
            {filterUnreadOnly && filterFlaggedOnly ? ', ' : ''}
            {filterFlaggedOnly ? 'Starred' : ''}
          </Text>
          <TouchableOpacity
            onPress={() => {
              setFilterUnreadOnly(false);
              setFilterFlaggedOnly(false);
            }}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
          >
            <Text style={styles.clearFilterText}>RESET</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      <CategoryChips
        category={category}
        focus={focus}
        onCategoryChange={setCategory}
        onFocusChange={setFocus}
        focusedUnreadCount={unreadCounts.focused}
        otherUnreadCount={unreadCounts.other}
      />

      {refreshing || syncing ? (
        <View style={styles.syncBanner}>
          <ActivityIndicator size="small" color={colors.accent} />
          <Text style={styles.syncBannerText}>
            {syncing ? 'Syncing sovereign mailbox...' : 'Updating mailbox...'}
          </Text>
        </View>
      ) : null}

      {error ? (
        <View style={styles.errorBanner}>
          <AlertTriangle size={15} color={colors.warning} />
          <Text style={styles.errorText} numberOfLines={2}>
            {error}
          </Text>
          <TouchableOpacity
            onPress={() => void refresh()}
            accessibilityRole="button"
            accessibilityLabel="Retry loading"
          >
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
      {renderHeader()}
      <FlatList
        data={threads}
        keyExtractor={(item: Thread) => item.threadId}
        renderItem={({ item }: { item: Thread }) => (
          <ThreadCard
            thread={item}
            onPress={handleThreadPress}
            onAction={handleAction}
            onLongPress={handleThreadLongPress}
            selected={selectedThreadIds.has(item.threadId)}
            selectionMode={isSelectionMode}
          />
        )}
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

      {!isSelectionMode ? (
        <TouchableOpacity
          style={styles.fab}
          onPress={() => navigation.navigate('Compose', {})}
          accessibilityRole="button"
          accessibilityLabel="Compose new message"
          activeOpacity={0.85}
        >
          <SquarePen size={22} color="#FFFFFF" />
        </TouchableOpacity>
      ) : null}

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
        visible={filterModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setFilterModalOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <TouchableOpacity
            style={styles.modalBackdrop}
            activeOpacity={1}
            onPress={() => setFilterModalOpen(false)}
          />
          <View style={styles.filterModal}>
            <View style={styles.filterModalHeader}>
              <Filter size={16} color={colors.accent} />
              <Text style={styles.filterModalTitle}>Filter Messages</Text>
            </View>

            <TouchableOpacity
              style={styles.filterOptionRow}
              onPress={() => {
                setFilterUnreadOnly(false);
                setFilterFlaggedOnly(false);
                setFilterModalOpen(false);
              }}
            >
              <Text
                style={[
                  styles.filterOptionText,
                  !filterUnreadOnly && !filterFlaggedOnly && { color: colors.accent },
                ]}
              >
                All Messages
              </Text>
              {!filterUnreadOnly && !filterFlaggedOnly ? (
                <Check size={16} color={colors.accent} />
              ) : null}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.filterOptionRow}
              onPress={() => {
                setFilterUnreadOnly((prev) => !prev);
                setFilterModalOpen(false);
              }}
            >
              <Text style={[styles.filterOptionText, filterUnreadOnly && { color: colors.accent }]}>
                Unread Only
              </Text>
              {filterUnreadOnly ? <Check size={16} color={colors.accent} /> : null}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.filterOptionRow}
              onPress={() => {
                setFilterFlaggedOnly((prev) => !prev);
                setFilterModalOpen(false);
              }}
            >
              <Text
                style={[styles.filterOptionText, filterFlaggedOnly && { color: colors.accent }]}
              >
                Starred Only
              </Text>
              {filterFlaggedOnly ? <Check size={16} color={colors.accent} /> : null}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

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
    paddingHorizontal: spacing.base,
    paddingTop: spacing.quad,
    paddingBottom: spacing.sm,
  },
  accountButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    maxWidth: '65%',
  },
  accountAvatar: {
    width: 38,
    height: 38,
    borderRadius: radii.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accountInitials: {
    color: '#FFFFFF',
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.heavy,
  },
  accountInfo: {
    justifyContent: 'center',
  },
  accountHandle: {
    color: colors.muted,
    fontSize: typography.fontSizes.tiny,
    fontWeight: typography.fontWeights.semibold,
    letterSpacing: typography.letterSpacing.wide,
  },
  folderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  folderTitle: {
    color: colors.text,
    fontSize: typography.fontSizes.lg,
    fontWeight: typography.fontWeights.heavy,
    letterSpacing: typography.letterSpacing.tight,
  },
  headerSpacer: {
    flex: 1,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  headerIconButton: {
    width: 36,
    height: 36,
    borderRadius: radii.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  headerIconButtonActive: {
    borderColor: colors.accent,
    backgroundColor: colors.accentSubtle,
  },
  headerComposeButton: {
    width: 36,
    height: 36,
    borderRadius: radii.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accentSubtle,
    borderWidth: 1,
    borderColor: colors.accent,
  },
  selectionBar: {
    backgroundColor: colors.surfaceElevated,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingTop: spacing.quad,
    paddingBottom: spacing.sm,
    paddingHorizontal: spacing.base,
    gap: spacing.sm,
  },
  selectionTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  selectionCloseButton: {
    padding: spacing.xs,
  },
  selectionCountText: {
    color: colors.text,
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.bold,
  },
  selectionSpacer: {
    flex: 1,
  },
  selectAllButton: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  selectAllLabel: {
    color: colors.accent,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.bold,
    letterSpacing: typography.letterSpacing.wide,
  },
  selectionActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  batchActionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
    borderRadius: radii.md,
    borderWidth: 1,
  },
  batchArchiveButton: {
    backgroundColor: colors.successSubtle,
    borderColor: colors.success,
  },
  batchDeleteButton: {
    backgroundColor: colors.dangerSubtle,
    borderColor: colors.danger,
  },
  batchReadButton: {
    backgroundColor: colors.accentSubtle,
    borderColor: colors.accent,
  },
  batchActionText: {
    fontSize: typography.fontSizes.tiny,
    fontWeight: typography.fontWeights.bold,
    letterSpacing: typography.letterSpacing.wide,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginHorizontal: spacing.base,
    marginVertical: spacing.xs,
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
  activeFilterBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: spacing.base,
    marginTop: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radii.sm,
    backgroundColor: colors.surfaceHover,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  activeFilterLabel: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.medium,
  },
  clearFilterText: {
    color: colors.accent,
    fontSize: typography.fontSizes.tiny,
    fontWeight: typography.fontWeights.heavy,
    letterSpacing: typography.letterSpacing.wide,
  },
  syncBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xs,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  syncBannerText: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.medium,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginHorizontal: spacing.base,
    marginTop: spacing.sm,
    marginBottom: spacing.xs,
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
    backgroundColor: '#1D9BF0',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#1A8CD8',
    shadowColor: '#1D9BF0',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.45,
    shadowRadius: 12,
    elevation: 8,
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.overlay,
  },
  modalBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  filterModal: {
    width: 260,
    backgroundColor: colors.modalBackground,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.base,
    gap: spacing.xs,
  },
  filterModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingBottom: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
    marginBottom: spacing.xs,
  },
  filterModalTitle: {
    color: colors.text,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.bold,
  },
  filterOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
  },
  filterOptionText: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.medium,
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
