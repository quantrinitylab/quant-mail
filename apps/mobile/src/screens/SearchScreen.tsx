/**
 * QuantMail Mobile - SearchScreen
 * Search flow modeled on the Notion Mail iOS "searching" reference:
 *  - Autofocused search field with clear and cancel
 *  - 300 ms debounced query against the real threads API (q param)
 *  - Recent searches persisted through the generic storage helpers
 *  - Results grouped into People (derived from thread participants) and Messages
 *  - Highlighted match text, empty / loading / error / no-results states
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  FlatList,
  TextInput,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { Search, XCircle, Clock, User, Mail } from 'lucide-react-native';
import { colors } from '../theme/colors';
import { spacing, radii, typography } from '../theme/spacing';
import { Thread } from '../types';
import { apiClient } from '../lib/api-client';
import { storage } from '../lib/storage';

const RECENTS_KEY = 'quantmail:search:recents';
const RECENTS_MAX = 8;
const DEBOUNCE_MS = 300;
const RESULT_LIMIT = 40;
const PEOPLE_MAX = 5;

type SearchStatus = 'idle' | 'loading' | 'done' | 'error';

interface PersonRow {
  address: string;
  messageCount: number;
}

type ListRow =
  | { key: string; kind: 'header'; title: string }
  | { key: string; kind: 'person'; person: PersonRow }
  | { key: string; kind: 'thread'; thread: Thread };

/** Renders text with every case-insensitive occurrence of `needle` highlighted. */
function renderHighlighted(
  text: string,
  needle: string,
  baseStyle: object,
  numberOfLines?: number
): React.ReactElement {
  const target = needle.trim().toLowerCase();
  if (!target || !text) {
    return (
      <Text style={baseStyle} numberOfLines={numberOfLines}>
        {text}
      </Text>
    );
  }

  const lower = text.toLowerCase();
  const parts: React.ReactNode[] = [];
  let cursor = 0;
  let idx = lower.indexOf(target, cursor);

  while (idx !== -1) {
    if (idx > cursor) {
      parts.push(<Text key={`p-${cursor}`}>{text.slice(cursor, idx)}</Text>);
    }
    parts.push(
      <Text key={`h-${idx}`} style={styles.highlight}>
        {text.slice(idx, idx + target.length)}
      </Text>
    );
    cursor = idx + target.length;
    idx = lower.indexOf(target, cursor);
  }

  if (cursor < text.length) {
    parts.push(<Text key={`p-${cursor}`}>{text.slice(cursor)}</Text>);
  }

  return (
    <Text style={baseStyle} numberOfLines={numberOfLines}>
      {parts}
    </Text>
  );
}

function parseRecents(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v) => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

export const SearchScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();
  const inputRef = useRef<any>(null);
  const requestSeq = useRef(0);

  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [focused, setFocused] = useState(false);
  const [recents, setRecents] = useState<string[]>([]);
  const [results, setResults] = useState<Thread[]>([]);
  const [status, setStatus] = useState<SearchStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  // Autofocus the field on mount.
  useEffect(() => {
    const timer = setTimeout(() => inputRef.current?.focus(), 50);
    return () => clearTimeout(timer);
  }, []);

  // Load persisted recent searches.
  useEffect(() => {
    let active = true;
    storage
      .getItem(RECENTS_KEY)
      .then((raw) => {
        if (active) setRecents(parseRecents(raw));
      })
      .catch(() => {
        // Recents are optional; ignore storage read failures.
      });
    return () => {
      active = false;
    };
  }, []);

  // Debounce the raw query.
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query.trim()), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query]);

  // Run the search for the debounced query against the real API.
  useEffect(() => {
    const seq = ++requestSeq.current;
    if (!debouncedQuery) {
      setResults([]);
      setErrorMessage(null);
      setStatus('idle');
      return;
    }

    setStatus('loading');
    setErrorMessage(null);
    apiClient
      .getThreads({ q: debouncedQuery, limit: RESULT_LIMIT })
      .then((rows) => {
        if (seq !== requestSeq.current) return;
        setResults(rows ?? []);
        setStatus('done');
      })
      .catch((err: any) => {
        if (seq !== requestSeq.current) return;
        setResults([]);
        setErrorMessage(err?.message || 'Search request failed.');
        setStatus('error');
      });
  }, [debouncedQuery, retryToken]);

  const persistRecent = (term: string) => {
    const value = term.trim();
    if (!value) return;
    setRecents((prev) => {
      const next = [value, ...prev.filter((r) => r.toLowerCase() !== value.toLowerCase())].slice(
        0,
        RECENTS_MAX
      );
      storage.setItem(RECENTS_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  };

  const clearRecents = () => {
    setRecents([]);
    storage.removeItem(RECENTS_KEY).catch(() => {});
  };

  const clearQuery = () => {
    setQuery('');
    inputRef.current?.focus();
  };

  const cancelSearch = () => {
    setQuery('');
    inputRef.current?.blur();
    if (navigation.canGoBack && navigation.canGoBack()) {
      navigation.goBack();
    }
  };

  const openThread = (thread: Thread) => {
    persistRecent(debouncedQuery || query);
    navigation.navigate('ThreadDetail', {
      threadId: thread.threadId,
      subject: thread.subject,
    });
  };

  // People are derived from thread participants, since no contacts search endpoint is wired up.
  const people = useMemo<PersonRow[]>(() => {
    const q = debouncedQuery.toLowerCase();
    if (!q) return [];
    const counts = new Map<string, number>();
    for (const thread of results) {
      for (const address of thread.participants ?? []) {
        if (!address.toLowerCase().includes(q)) continue;
        counts.set(address, (counts.get(address) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, PEOPLE_MAX)
      .map(([address, messageCount]) => ({ address, messageCount }));
  }, [results, debouncedQuery]);

  // Flatten grouped results into one list so a single FlatList renders headers and rows.
  const rows = useMemo<ListRow[]>(() => {
    const out: ListRow[] = [];
    if (people.length > 0) {
      out.push({ key: 'h-people', kind: 'header', title: 'People' });
      people.forEach((person) =>
        out.push({ key: `p-${person.address}`, kind: 'person', person })
      );
    }
    if (results.length > 0) {
      out.push({ key: 'h-messages', kind: 'header', title: 'Messages' });
      results.forEach((thread) =>
        out.push({ key: `t-${thread.threadId}`, kind: 'thread', thread })
      );
    }
    return out;
  }, [people, results]);

  const renderPerson = (person: PersonRow) => (
    <TouchableOpacity
      style={styles.row}
      activeOpacity={0.7}
      onPress={() => {
        persistRecent(debouncedQuery || query);
        setQuery(person.address);
      }}
    >
      <View style={styles.avatar}>
        <User size={16} color={colors.muted} />
      </View>
      <View style={styles.rowBody}>
        {renderHighlighted(person.address, debouncedQuery, styles.personAddress, 1)}
        <Text style={styles.metaText}>
          {person.messageCount} {person.messageCount === 1 ? 'thread' : 'threads'}
        </Text>
      </View>
    </TouchableOpacity>
  );

  const renderThread = (thread: Thread) => (
    <TouchableOpacity style={styles.row} activeOpacity={0.7} onPress={() => openThread(thread)}>
      <View style={styles.rowBody}>
        <View style={styles.threadHeaderRow}>
          <Text style={[styles.senderText, thread.unread && styles.unreadText]} numberOfLines={1}>
            {thread.primarySender || 'Unknown sender'}
          </Text>
          <Text style={styles.metaText}>{thread.lastMessageAt}</Text>
        </View>
        {renderHighlighted(thread.subject, debouncedQuery, styles.subjectText, 1)}
        {renderHighlighted(thread.snippet, debouncedQuery, styles.snippetText, 2)}
      </View>
    </TouchableOpacity>
  );

  const trimmedQuery = query.trim();
  const awaitingDebounce = trimmedQuery.length > 0 && trimmedQuery !== debouncedQuery;

  const renderBody = () => {
    // No query: show recents or the idle prompt.
    if (!trimmedQuery) {
      if (recents.length === 0) {
        return (
          <View style={styles.centerBox}>
            <Search size={36} color={colors.border} />
            <Text style={styles.emptyTitle}>Search your email</Text>
            <Text style={styles.emptySubtitle}>
              Search by sender, subject, or message content across connected accounts.
            </Text>
          </View>
        );
      }
      return (
        <FlatList
          data={recents}
          keyExtractor={(item: string) => item}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingBottom: insets.bottom + 80 }}
          ListHeaderComponent={
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionHeaderText}>Recent searches</Text>
              <TouchableOpacity onPress={clearRecents} hitSlop={8}>
                <Text style={styles.clearRecentsText}>Clear</Text>
              </TouchableOpacity>
            </View>
          }
          renderItem={({ item }: { item: string }) => (
            <TouchableOpacity style={styles.row} activeOpacity={0.7} onPress={() => setQuery(item)}>
              <Clock size={16} color={colors.muted} />
              <Text style={styles.recentText} numberOfLines={1}>
                {item}
              </Text>
            </TouchableOpacity>
          )}
        />
      );
    }

    if (awaitingDebounce || status === 'loading') {
      return (
        <View style={styles.centerBox}>
          <ActivityIndicator size="small" color={colors.accent} />
          <Text style={styles.metaText}>Searching...</Text>
        </View>
      );
    }

    if (status === 'error') {
      return (
        <View style={styles.centerBox}>
          <Text style={styles.emptyTitle}>Search failed</Text>
          <Text style={styles.emptySubtitle}>{errorMessage}</Text>
          <TouchableOpacity
            style={styles.retryButton}
            onPress={() => setRetryToken((n) => n + 1)}
            activeOpacity={0.7}
          >
            <Text style={styles.retryText}>Try again</Text>
          </TouchableOpacity>
        </View>
      );
    }

    if (status === 'done' && rows.length === 0) {
      return (
        <View style={styles.centerBox}>
          <Mail size={36} color={colors.border} />
          <Text style={styles.emptyTitle}>No results</Text>
          <Text style={styles.emptySubtitle}>
            Nothing matched "{debouncedQuery}". Try a different sender, subject, or keyword.
          </Text>
        </View>
      );
    }

    return (
      <FlatList
        data={rows}
        keyExtractor={(item: ListRow) => item.key}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ paddingBottom: insets.bottom + 80 }}
        renderItem={({ item }: { item: ListRow }) => {
          if (item.kind === 'header') {
            return (
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionHeaderText}>{item.title}</Text>
              </View>
            );
          }
          if (item.kind === 'person') return renderPerson(item.person);
          return renderThread(item.thread);
        }}
      />
    );
  };

  const showCancel = focused || query.length > 0;

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={styles.headerRow}>
        <View style={styles.inputWrapper}>
          <Search size={18} color={colors.muted} style={styles.searchIcon} />
          <TextInput
            ref={inputRef}
            style={styles.input}
            placeholder="Search emails"
            placeholderTextColor={colors.muted}
            value={query}
            onChangeText={setQuery}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onSubmitEditing={() => persistRecent(query)}
            returnKeyType="search"
            autoCorrect={false}
            autoCapitalize="none"
            autoFocus
            clearButtonMode="never"
            accessibilityLabel="Search emails"
          />
          {query.length > 0 && (
            <TouchableOpacity onPress={clearQuery} style={styles.clearButton} hitSlop={8}>
              <XCircle size={18} color={colors.muted} />
            </TouchableOpacity>
          )}
        </View>
        {showCancel && (
          <TouchableOpacity onPress={cancelSearch} style={styles.cancelButton} hitSlop={8}>
            <Text style={styles.cancelText}>Cancel</Text>
          </TouchableOpacity>
        )}
      </View>

      <View style={styles.bodyArea}>{renderBody()}</View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.sm,
    gap: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  inputWrapper: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    height: 40,
  },
  searchIcon: {
    marginRight: spacing.sm,
  },
  input: {
    flex: 1,
    color: colors.text,
    fontSize: typography.fontSizes.sm,
    paddingVertical: 0,
  },
  clearButton: {
    padding: spacing.xxs,
  },
  cancelButton: {
    paddingVertical: spacing.xs,
  },
  cancelText: {
    color: colors.accent,
    fontSize: typography.fontSizes.sm,
    fontWeight: '600',
  },
  bodyArea: {
    flex: 1,
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xxxl,
    paddingHorizontal: spacing.base,
    gap: spacing.sm,
  },
  emptyTitle: {
    fontSize: typography.fontSizes.md,
    fontWeight: '700',
    color: colors.text,
  },
  emptySubtitle: {
    fontSize: typography.fontSizes.sm,
    color: colors.muted,
    textAlign: 'center',
    maxWidth: 280,
  },
  retryButton: {
    marginTop: spacing.xs,
    borderWidth: 1,
    borderColor: colors.accent,
    borderRadius: radii.full,
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.xs,
  },
  retryText: {
    color: colors.accent,
    fontSize: typography.fontSizes.sm,
    fontWeight: '600',
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.sm,
    backgroundColor: colors.background,
  },
  sectionHeaderText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.muted,
    textTransform: 'uppercase',
  },
  clearRecentsText: {
    fontSize: 12,
    color: colors.accent,
    fontWeight: '600',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  rowBody: {
    flex: 1,
    gap: 2,
  },
  avatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  personAddress: {
    fontSize: typography.fontSizes.sm,
    color: colors.text,
  },
  recentText: {
    flex: 1,
    fontSize: typography.fontSizes.sm,
    color: colors.text,
  },
  threadHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.sm,
  },
  senderText: {
    flex: 1,
    fontSize: typography.fontSizes.sm,
    color: colors.textSecondary,
  },
  unreadText: {
    color: colors.text,
    fontWeight: '700',
  },
  subjectText: {
    fontSize: typography.fontSizes.sm,
    color: colors.text,
  },
  snippetText: {
    fontSize: 12,
    lineHeight: 16,
    color: colors.muted,
  },
  metaText: {
    fontSize: 11,
    color: colors.muted,
  },
  highlight: {
    color: colors.accent,
    fontWeight: '700',
    backgroundColor: colors.accentSubtle,
  },
});
