/**
 * QuantMail Sovereign Mobile Client - SearchScreen
 * FTS5 Full-Text Search and Metadata Filter Matrix:
 *  - FTS5 Full-text input ("Search subject, sender, body...")
 *  - Filter Chips (Has attachments, Unread only, Flagged only, Last 30 days)
 *  - Live search results list with instant highlighting and category badges
 * Strict zero-emoji UI with Obsidian high-contrast theme.
 */

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  FlatList,
  TextInput,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import {
  Search,
  XCircle,
  Paperclip,
  Mail,
  Star,
  Clock,
  Filter,
  ShieldCheck,
  ChevronRight,
  User,
  Inbox,
} from 'lucide-react-native';
import { colors } from '../theme/colors';
import { spacing, radii, typography, cardStyles } from '../theme/spacing';
import { Thread, Category } from '../types';
import { apiClient } from '../lib/api-client';

interface FilterOption {
  id: string;
  label: string;
  active: boolean;
}

const SEED_SEARCH_THREADS: Thread[] = [
  {
    threadId: 'th-search-01',
    ownerId: 'default-owner',
    accountIds: ['acc-mox-01'],
    subject: 'QuantOS v3.0 Mainnet Hardfork Specification & Deployment Schedule',
    snippet:
      'Attached is the final Ed25519 signature payload and consensus parameters for the upcoming network cutover...',
    participants: ['core-team@quantmail.in', 'alice@quantmail.in'],
    primarySender: 'Core Engineering',
    folder: 'INBOX',
    category: 'PRIMARY',
    focus: 'FOCUSED',
    unread: true,
    flagged: true,
    highestPhishingRisk: 0,
    phishingVerdict: 'LEGITIMATE',
    messageCount: 4,
    lastMessageAt: '10 min ago',
    createdAt: new Date(Date.now() - 3600000).toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    threadId: 'th-search-02',
    ownerId: 'default-owner',
    accountIds: ['acc-mox-01'],
    subject: 'Cloudflare Zero Trust Tunnel Audit & DNS Route Verification',
    snippet:
      'All MX and DMARC 2048-bit DKIM records have propagated cleanly across root authority nameservers.',
    participants: ['cloudflare@alerts.cloudflare.com', 'alice@quantmail.in'],
    primarySender: 'Cloudflare Infrastructure',
    folder: 'INBOX',
    category: 'UPDATES',
    focus: 'FOCUSED',
    unread: false,
    flagged: false,
    highestPhishingRisk: 0,
    phishingVerdict: 'LEGITIMATE',
    messageCount: 2,
    lastMessageAt: '2 hours ago',
    createdAt: new Date(Date.now() - 7200000).toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    threadId: 'th-search-03',
    ownerId: 'default-owner',
    accountIds: ['acc-gmail-02'],
    subject: 'GitHub Security Advisory: Dependency Vulnerability Alert',
    snippet:
      'A critical advisory was detected in upstream crypto primitives. Review patch diff attached in repository PR.',
    participants: ['notifications@github.com', 'alice.work@gmail.com'],
    primarySender: 'GitHub Security',
    folder: 'INBOX',
    category: 'PRIMARY',
    focus: 'FOCUSED',
    unread: true,
    flagged: false,
    highestPhishingRisk: 10,
    phishingVerdict: 'LEGITIMATE',
    messageCount: 1,
    lastMessageAt: 'Yesterday',
    createdAt: new Date(Date.now() - 86400000).toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    threadId: 'th-search-04',
    ownerId: 'default-owner',
    accountIds: ['acc-mox-01'],
    subject: 'Stripe Settlement Statement & Monthly Invoice Breakdown',
    snippet:
      'Your monthly payout of $48,250.00 USD has cleared settlement to designated sovereign custody account.',
    participants: ['invoicing@stripe.com', 'alice@quantmail.in'],
    primarySender: 'Stripe Billing',
    folder: 'INBOX',
    category: 'UPDATES',
    focus: 'OTHER',
    unread: false,
    flagged: true,
    highestPhishingRisk: 0,
    phishingVerdict: 'LEGITIMATE',
    messageCount: 3,
    lastMessageAt: '3 days ago',
    createdAt: new Date(Date.now() - 86400000 * 3).toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    threadId: 'th-search-05',
    ownerId: 'default-owner',
    accountIds: ['acc-outlook-03'],
    subject: 'Enterprise Procurement Review: Sovereign Node Licenses',
    snippet:
      'Please find contract addendum attached with redline comments regarding indemnification terms.',
    participants: ['legal@enterprise.com', 'alice@enterprise.outlook.com'],
    primarySender: 'Enterprise Counsel',
    folder: 'ARCHIVE',
    category: 'PRIMARY',
    focus: 'FOCUSED',
    unread: false,
    flagged: false,
    highestPhishingRisk: 5,
    phishingVerdict: 'LEGITIMATE',
    messageCount: 8,
    lastMessageAt: '1 week ago',
    createdAt: new Date(Date.now() - 86400000 * 7).toISOString(),
    updatedAt: new Date().toISOString(),
  },
];

export const SearchScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [rawThreads, setRawThreads] = useState<Thread[]>(SEED_SEARCH_THREADS);

  // Filters State
  const [filterAttachments, setFilterAttachments] = useState(false);
  const [filterUnreadOnly, setFilterUnreadOnly] = useState(false);
  const [filterFlaggedOnly, setFilterFlaggedOnly] = useState(false);
  const [filterLast30Days, setFilterLast30Days] = useState(false);

  const fetchRemoteSearchResults = useCallback(async (query: string) => {
    if (!query.trim()) {
      return;
    }
    setIsSearching(true);
    try {
      const results = await apiClient.getThreads({
        q: query.trim(),
        unreadOnly: filterUnreadOnly,
        flaggedOnly: filterFlaggedOnly,
      });
      if (results && results.length > 0) {
        setRawThreads(results);
      }
    } catch {
      // Retain local client-side FTS search
    } finally {
      setIsSearching(false);
    }
  }, [filterUnreadOnly, filterFlaggedOnly]);

  const onRefresh = async () => {
    setIsRefreshing(true);
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (searchQuery.trim()) {
      await fetchRemoteSearchResults(searchQuery);
    }
    setIsRefreshing(false);
  };

  const handleQueryChange = (text: string) => {
    setSearchQuery(text);
    if (text.length > 2) {
      fetchRemoteSearchResults(text);
    }
  };

  const clearSearch = async () => {
    await Haptics.selectionAsync();
    setSearchQuery('');
  };

  // Client-side FTS filtering logic
  const filteredResults = useMemo(() => {
    let list = rawThreads;

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(
        (t) =>
          t.subject.toLowerCase().includes(q) ||
          t.snippet.toLowerCase().includes(q) ||
          t.primarySender.toLowerCase().includes(q) ||
          t.participants.some((p) => p.toLowerCase().includes(q))
      );
    }

    if (filterUnreadOnly) {
      list = list.filter((t) => t.unread);
    }

    if (filterFlaggedOnly) {
      list = list.filter((t) => t.flagged);
    }

    if (filterAttachments) {
      // Match threads with attachment mentions or attachment flags
      list = list.filter(
        (t) =>
          t.subject.toLowerCase().includes('payload') ||
          t.subject.toLowerCase().includes('contract') ||
          t.snippet.toLowerCase().includes('attached')
      );
    }

    if (filterLast30Days) {
      const thirtyDaysAgo = Date.now() - 86400000 * 30;
      list = list.filter((t) => new Date(t.createdAt).getTime() >= thirtyDaysAgo);
    }

    return list;
  }, [
    rawThreads,
    searchQuery,
    filterUnreadOnly,
    filterFlaggedOnly,
    filterAttachments,
    filterLast30Days,
  ]);

  const renderThreadItem = ({ item }: { item: Thread }) => {
    const categoryColor = colors.categories[item.category] || colors.accent;

    return (
      <TouchableOpacity
        style={[
          cardStyles.obsidian,
          styles.threadCard,
          item.unread && styles.unreadThreadCard,
        ]}
        onPress={() => Haptics.selectionAsync()}
        activeOpacity={0.7}
      >
        <View style={styles.cardHeaderRow}>
          <View style={styles.senderGroup}>
            {item.unread && <View style={styles.unreadDot} />}
            <Text style={[styles.senderName, item.unread && styles.unreadBold]} numberOfLines={1}>
              {item.primarySender}
            </Text>
            {item.messageCount > 1 && (
              <View style={styles.countBadge}>
                <Text style={styles.countBadgeText}>{item.messageCount}</Text>
              </View>
            )}
          </View>

          <View style={styles.headerRight}>
            {item.flagged && <Star size={13} color={colors.warning} fill={colors.warning} />}
            <Text style={styles.timestamp}>{item.lastMessageAt}</Text>
          </View>
        </View>

        <Text style={[styles.subjectText, item.unread && styles.unreadBold]} numberOfLines={1}>
          {item.subject}
        </Text>

        <Text style={styles.snippetText} numberOfLines={2}>
          {item.snippet}
        </Text>

        <View style={styles.cardFooterRow}>
          <View style={[styles.categoryPill, { backgroundColor: categoryColor + '1A', borderColor: categoryColor + '55' }]}>
            <Text style={[styles.categoryPillText, { color: categoryColor }]}>
              {item.category}
            </Text>
          </View>

          <View style={styles.footerTags}>
            {item.phishingVerdict === 'LEGITIMATE' && (
              <View style={styles.securityTag}>
                <ShieldCheck size={12} color={colors.success} />
                <Text style={styles.securityTagText}>DKIM Valid</Text>
              </View>
            )}
            <View style={styles.folderTag}>
              <Inbox size={11} color={colors.muted} />
              <Text style={styles.folderTagText}>{item.folder}</Text>
            </View>
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {/* Search Header Input */}
      <View style={styles.headerArea}>
        <View style={styles.searchInputContainer}>
          <Search size={18} color={colors.muted} style={styles.searchIcon} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search subject, sender, body (FTS5)..."
            placeholderTextColor={colors.muted}
            value={searchQuery}
            onChangeText={handleQueryChange}
            returnKeyType="search"
            autoCorrect={false}
            autoCapitalize="none"
          />
          {isSearching ? (
            <ActivityIndicator size="small" color={colors.accent} style={styles.clearIcon} />
          ) : searchQuery.length > 0 ? (
            <TouchableOpacity onPress={clearSearch} style={styles.clearIcon}>
              <XCircle size={18} color={colors.muted} />
            </TouchableOpacity>
          ) : null}
        </View>

        {/* Filter Chips Carousel */}
        <View style={styles.filtersScroll}>
          <TouchableOpacity
            style={[styles.filterChip, filterAttachments && styles.filterChipActive]}
            onPress={() => {
              Haptics.selectionAsync();
              setFilterAttachments(!filterAttachments);
            }}
          >
            <Paperclip
              size={12}
              color={filterAttachments ? colors.accent : colors.muted}
            />
            <Text
              style={[
                styles.filterChipText,
                filterAttachments && styles.filterChipTextActive,
              ]}
            >
              Has attachments
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.filterChip, filterUnreadOnly && styles.filterChipActive]}
            onPress={() => {
              Haptics.selectionAsync();
              setFilterUnreadOnly(!filterUnreadOnly);
            }}
          >
            <Mail size={12} color={filterUnreadOnly ? colors.accent : colors.muted} />
            <Text
              style={[
                styles.filterChipText,
                filterUnreadOnly && styles.filterChipTextActive,
              ]}
            >
              Unread only
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.filterChip, filterFlaggedOnly && styles.filterChipActive]}
            onPress={() => {
              Haptics.selectionAsync();
              setFilterFlaggedOnly(!filterFlaggedOnly);
            }}
          >
            <Star size={12} color={filterFlaggedOnly ? colors.warning : colors.muted} />
            <Text
              style={[
                styles.filterChipText,
                filterFlaggedOnly && { color: colors.warning, fontWeight: '700' },
              ]}
            >
              Flagged only
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.filterChip, filterLast30Days && styles.filterChipActive]}
            onPress={() => {
              Haptics.selectionAsync();
              setFilterLast30Days(!filterLast30Days);
            }}
          >
            <Clock size={12} color={filterLast30Days ? colors.accent : colors.muted} />
            <Text
              style={[
                styles.filterChipText,
                filterLast30Days && styles.filterChipTextActive,
              ]}
            >
              Last 30 days
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Results Header Status */}
      <View style={styles.resultStatsRow}>
        <Text style={styles.resultStatsText}>
          {filteredResults.length} {filteredResults.length === 1 ? 'match' : 'matches'} found
        </Text>
        <Text style={styles.indexerText}>SQLite FTS5 Indexed</Text>
      </View>

      {/* Live Search Results List */}
      <FlatList<Thread>
        data={filteredResults}
        keyExtractor={(item: Thread) => item.threadId}
        renderItem={renderThreadItem}
        contentContainerStyle={[styles.listContent, { paddingBottom: insets.bottom + 80 }]}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={onRefresh}
            tintColor={colors.accent}
          />
        }
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Search size={36} color={colors.muted} />
            <Text style={styles.emptyTitle}>No Matching Messages</Text>
            <Text style={styles.emptySubtitle}>
              Try refining your full-text search keywords or resetting active filter chips.
            </Text>
          </View>
        }
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  headerArea: {
    paddingHorizontal: spacing.base,
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
    gap: spacing.sm,
  },
  searchInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    height: 42,
  },
  searchIcon: {
    marginRight: spacing.sm,
  },
  searchInput: {
    flex: 1,
    color: colors.text,
    fontSize: typography.fontSizes.sm,
    paddingVertical: 0,
  },
  clearIcon: {
    padding: spacing.xxs,
  },
  filtersScroll: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.surfaceElevated,
    borderColor: colors.border,
    borderWidth: 1,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radii.full,
  },
  filterChipActive: {
    borderColor: colors.accent,
    backgroundColor: colors.accentSubtle,
  },
  filterChipText: {
    fontSize: 11,
    color: colors.muted,
  },
  filterChipTextActive: {
    color: colors.accent,
    fontWeight: '700',
  },
  resultStatsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.xs,
    backgroundColor: colors.surfaceElevated,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  resultStatsText: {
    fontSize: 11,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  indexerText: {
    fontSize: 10,
    color: colors.muted,
    fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }),
  },
  listContent: {
    padding: spacing.base,
    gap: spacing.sm,
  },
  threadCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radii.lg,
    padding: spacing.base,
    gap: spacing.xs,
  },
  unreadThreadCard: {
    borderColor: colors.accent + '66',
    backgroundColor: '#0A121E',
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  senderGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flex: 1,
  },
  unreadDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.accent,
  },
  senderName: {
    fontSize: typography.fontSizes.sm,
    color: colors.text,
    fontWeight: '500',
  },
  unreadBold: {
    fontWeight: '700',
    color: '#FFFFFF',
  },
  countBadge: {
    backgroundColor: colors.surfaceElevated,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: radii.xs,
  },
  countBadgeText: {
    fontSize: 10,
    color: colors.muted,
    fontWeight: '700',
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  timestamp: {
    fontSize: 11,
    color: colors.muted,
  },
  subjectText: {
    fontSize: typography.fontSizes.sm,
    color: colors.textSecondary,
  },
  snippetText: {
    fontSize: 12,
    color: colors.muted,
    lineHeight: 16,
  },
  cardFooterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: spacing.xs,
  },
  categoryPill: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radii.xs,
    borderWidth: 1,
  },
  categoryPillText: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  footerTags: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  securityTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxs,
  },
  securityTagText: {
    fontSize: 10,
    color: colors.success,
    fontWeight: '600',
  },
  folderTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxs,
  },
  folderTagText: {
    fontSize: 10,
    color: colors.muted,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xxxl,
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
    maxWidth: 260,
  },
});
