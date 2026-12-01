/**
 * QuantMail Mobile - Primary Navigation Shell & Screen Implementations
 * High-performance Obsidian dark theme navigation with bottom tabs and modal stacks.
 */

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  FlatList,
  TextInput,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
  Alert,
  Platform,
} from 'react-native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { useNavigation, useRoute } from '@react-navigation/native';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import {
  Mail as MailIcon,
  Search as SearchIcon,
  Terminal as TerminalIcon,
  Settings as SettingsIcon,
  Inbox as InboxIcon,
  Send as SendIcon,
  Star as StarIcon,
  Trash2 as TrashIcon,
  Archive as ArchiveIcon,
  Clock as ClockIcon,
  ShieldCheck,
  ShieldAlert,
  Key as KeyIcon,
  Globe as GlobeIcon,
  Webhook as WebhookIcon,
  RefreshCw,
  Plus,
  ArrowLeft,
  Copy,
  ChevronRight,
  Filter,
  Sparkles,
  User,
  CheckCircle,
  Calendar as CalendarIcon,
  Users as UsersIcon,
  FileText as FileTextIcon,
} from 'lucide-react-native';

import { colors } from '../theme/colors';
import { spacing, radii, typography, buttonStyles, cardStyles } from '../theme/spacing';
import {
  Thread,
  Message,
  Account,
  Folder,
  Category,
  ApiKey,
  Domain,
  Webhook,
  AnalyticsSummary,
  RootTabParamList,
  RootStackParamList,
} from '../types';
import { apiClient } from '../lib/api-client';
import { storage } from '../lib/storage';
import { OnboardingScreen } from '../screens/OnboardingScreen';
import { CalendarScreen } from '../screens/CalendarScreen';
import { ContactsScreen } from '../screens/ContactsScreen';
import { TemplatesScreen } from '../screens/TemplatesScreen';
import { InboxScreen } from '../screens/InboxScreen';
import { ThreadScreen } from '../screens/ThreadScreen';
import { ComposeScreen as NotionComposeScreen } from '../screens/ComposeScreen';
import { SearchScreen as NotionSearchScreen } from '../screens/SearchScreen';
import { SettingsScreen as NotionSettingsScreen } from '../screens/SettingsScreen';
import * as LucideIcons from 'lucide-react-native';

const Tab = createBottomTabNavigator<RootTabParamList>();
const Stack = createNativeStackNavigator<RootStackParamList>();

const FOLDERS: Folder[] = ['INBOX', 'SENT', 'DRAFTS', 'SNOOZED', 'ARCHIVE', 'TRASH', 'SPAM'];
const CATEGORIES: Category[] = ['PRIMARY', 'UPDATES', 'SOCIAL', 'PROMOTIONS', 'FORUMS'];

// ============================================================================
// Screen 1: Mail (Inbox & Folders)
// ============================================================================

export function MailScreen() {
  const navigation = useNavigation<any>();
  const [threads, setThreads] = useState<Thread[]>([]);
  const [activeFolder, setActiveFolder] = useState<Folder>('INBOX');
  const [activeCategory, setActiveCategory] = useState<Category | 'ALL'>('ALL');
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [activeAccount, setActiveAccount] = useState<Account | null>(null);

  const loadData = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);

    try {
      const [accs, activeId] = await Promise.all([
        storage.getAccounts(),
        storage.getActiveAccountId(),
      ]);

      let currentAccs = accs;
      if (accs.length === 0) {
        try {
          currentAccs = await apiClient.getAccounts();
          await storage.saveAccounts(currentAccs);
        } catch {
          // Fallback to offline
        }
      }
      setAccounts(currentAccs);
      const active = currentAccs.find((a) => a.accountId === activeId) || currentAccs[0] || null;
      setActiveAccount(active);

      // Fetch threads with fallback to offline storage
      try {
        const fetched = await apiClient.getThreads({
          folder: activeFolder,
          category: activeCategory === 'ALL' ? undefined : activeCategory,
          accountId: active?.accountId,
        });
        setThreads(fetched);
        await storage.saveOfflineThreads(fetched, activeFolder);
      } catch {
        const offline = await storage.getOfflineThreads(activeFolder);
        setThreads(offline);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [activeFolder, activeCategory]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const toggleFlag = async (thread: Thread) => {
    try {
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      const updated = await apiClient.updateThread(thread.threadId, {
        flagged: !thread.flagged,
      });
      setThreads((prev) =>
        prev.map((t) => (t.threadId === thread.threadId ? { ...t, flagged: updated.flagged } : t))
      );
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Could not update star status');
    }
  };

  const renderThreadItem = ({ item }: { item: Thread }) => {
    const isUnread = item.unread;
    const isLegit = item.phishingVerdict === 'LEGITIMATE';
    const isPhishing = item.phishingVerdict === 'PHISHING';

    return (
      <TouchableOpacity
        style={[styles.threadItem, isUnread && styles.threadItemUnread]}
        activeOpacity={0.7}
        onPress={() => {
          navigation.navigate('ThreadDetail', {
            threadId: item.threadId,
            subject: item.subject,
          });
        }}
      >
        <View style={styles.threadItemHeader}>
          <View style={styles.senderContainer}>
            <Text style={[styles.senderText, isUnread && styles.textBold]} numberOfLines={1}>
              {item.primarySender}
            </Text>
            {item.category && item.category !== 'PRIMARY' && (
              <View
                style={[
                  styles.categoryPill,
                  { backgroundColor: colors.categories[item.category] || colors.accent },
                ]}
              >
                <Text style={styles.categoryPillText}>{item.category}</Text>
              </View>
            )}
          </View>
          <View style={styles.threadHeaderRight}>
            <Text style={styles.timestampText}>
              {new Date(item.lastMessageAt).toLocaleDateString([], {
                month: 'short',
                day: 'numeric',
              })}
            </Text>
            <TouchableOpacity
              onPress={() => toggleFlag(item)}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              style={styles.starButton}
            >
              <StarIcon
                size={16}
                color={item.flagged ? colors.secondaryAccent : colors.border}
                fill={item.flagged ? colors.secondaryAccent : 'transparent'}
              />
            </TouchableOpacity>
          </View>
        </View>

        <Text style={[styles.subjectText, isUnread && styles.textBold]} numberOfLines={1}>
          {item.subject || '(No Subject)'}
        </Text>

        <Text style={styles.snippetText} numberOfLines={2}>
          {item.snippet}
        </Text>

        <View style={styles.threadFooter}>
          <View style={styles.securityBadge}>
            {isLegit ? (
              <ShieldCheck size={13} color={colors.security.legitimate} />
            ) : isPhishing ? (
              <ShieldAlert size={13} color={colors.security.phishing} />
            ) : (
              <ShieldCheck size={13} color={colors.security.suspicious} />
            )}
            <Text
              style={[
                styles.securityText,
                {
                  color: isLegit
                    ? colors.security.legitimate
                    : isPhishing
                    ? colors.security.phishing
                    : colors.security.suspicious,
                },
              ]}
            >
              {item.phishingVerdict}
            </Text>
          </View>

          {item.messageCount > 1 && (
            <View style={styles.countBadge}>
              <Text style={styles.countBadgeText}>{item.messageCount} msgs</Text>
            </View>
          )}
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <View style={styles.screenContainer}>
      {/* Top Header Bar */}
      <View style={styles.mailTopBar}>
        <View style={styles.accountSelector}>
          <User size={16} color={colors.accent} />
          <Text style={styles.accountEmailText} numberOfLines={1}>
            {activeAccount?.email || 'All Inboxes'}
          </Text>
        </View>
        <TouchableOpacity
          style={styles.iconButton}
          onPress={() => navigation.navigate('AccountConnect')}
        >
          <Plus size={18} color={colors.text} />
        </TouchableOpacity>
      </View>

      {/* Folders Horizontal Selector */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterScroller}
      >
        {FOLDERS.map((folder) => {
          const isActive = activeFolder === folder;
          return (
            <TouchableOpacity
              key={folder}
              style={[styles.folderChip, isActive && styles.folderChipActive]}
              onPress={() => {
                setActiveFolder(folder);
                Haptics.selectionAsync();
              }}
            >
              <Text style={[styles.folderChipText, isActive && styles.folderChipTextActive]}>
                {folder}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* Categories Sub-Filter */}
      {activeFolder === 'INBOX' && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.categoryScroller}
        >
          <TouchableOpacity
            style={[styles.categoryChip, activeCategory === 'ALL' && styles.categoryChipActive]}
            onPress={() => {
              setActiveCategory('ALL');
              Haptics.selectionAsync();
            }}
          >
            <Text
              style={[
                styles.categoryChipText,
                activeCategory === 'ALL' && styles.categoryChipTextActive,
              ]}
            >
              All Mail
            </Text>
          </TouchableOpacity>
          {CATEGORIES.map((cat) => {
            const isActive = activeCategory === cat;
            return (
              <TouchableOpacity
                key={cat}
                style={[styles.categoryChip, isActive && styles.categoryChipActive]}
                onPress={() => {
                  setActiveCategory(cat);
                  Haptics.selectionAsync();
                }}
              >
                <Text
                  style={[
                    styles.categoryChipText,
                    isActive && styles.categoryChipTextActive,
                    isActive && { color: colors.categories[cat] || colors.accent },
                  ]}
                >
                  {cat}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      )}

      {/* Thread List */}
      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={colors.accent} />
          <Text style={styles.loadingText}>Synchronizing mail...</Text>
        </View>
      ) : threads.length === 0 ? (
        <View style={styles.centerBox}>
          <InboxIcon size={44} color={colors.border} />
          <Text style={styles.emptyTitle}>Folder Empty</Text>
          <Text style={styles.emptySubtitle}>No messages in {activeFolder}</Text>
        </View>
      ) : (
        <FlatList
          data={threads}
          keyExtractor={(item: Thread) => item.threadId}
          renderItem={renderThreadItem}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => loadData(true)}
              tintColor={colors.accent}
              colors={[colors.accent]}
            />
          }
          contentContainerStyle={styles.listContent}
        />
      )}

      {/* Floating Compose Button */}
      <TouchableOpacity
        style={styles.fab}
        activeOpacity={0.85}
        onPress={() => navigation.navigate('Compose')}
      >
        <SendIcon size={20} color={colors.text} />
        <Text style={styles.fabText}>Compose</Text>
      </TouchableOpacity>
    </View>
  );
}

// ============================================================================
// Screen 2: Search (Full-Text FTS5)
// ============================================================================

export function SearchScreen() {
  const navigation = useNavigation<any>();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Thread[]>([]);
  const [searching, setSearching] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [flaggedOnly, setFlaggedOnly] = useState(false);

  const executeSearch = async (searchQuery: string) => {
    if (!searchQuery.trim()) {
      setResults([]);
      return;
    }
    setSearching(true);
    try {
      const res = await apiClient.getThreads({
        q: searchQuery.trim(),
        unreadOnly: unreadOnly || undefined,
        flaggedOnly: flaggedOnly || undefined,
        limit: 40,
      });
      setResults(res);
    } catch (err: any) {
      Alert.alert('Search Error', err.message || 'FTS5 search failed');
    } finally {
      setSearching(false);
    }
  };

  return (
    <View style={styles.screenContainer}>
      <View style={styles.searchHeader}>
        <View style={styles.searchInputWrapper}>
          <SearchIcon size={18} color={colors.muted} style={styles.searchIcon} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search all headers, senders, snippets..."
            placeholderTextColor={colors.muted}
            value={query}
            onChangeText={(txt: string) => {
              setQuery(txt);
              executeSearch(txt);
            }}
            returnKeyType="search"
            onSubmitEditing={() => executeSearch(query)}
            autoCapitalize="none"
            autoCorrect={false}
          />
        </View>

        {/* Search Quick Filters */}
        <View style={styles.searchFiltersRow}>
          <TouchableOpacity
            style={[styles.searchFilterChip, unreadOnly && styles.searchFilterChipActive]}
            onPress={() => {
              setUnreadOnly(!unreadOnly);
              executeSearch(query);
            }}
          >
            <Text
              style={[
                styles.searchFilterChipText,
                unreadOnly && styles.searchFilterChipTextActive,
              ]}
            >
              Unread Only
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.searchFilterChip, flaggedOnly && styles.searchFilterChipActive]}
            onPress={() => {
              setFlaggedOnly(!flaggedOnly);
              executeSearch(query);
            }}
          >
            <Text
              style={[
                styles.searchFilterChipText,
                flaggedOnly && styles.searchFilterChipTextActive,
              ]}
            >
              Starred Only
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {searching ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="small" color={colors.accent} />
          <Text style={styles.loadingText}>Searching index...</Text>
        </View>
      ) : results.length === 0 ? (
        <View style={styles.centerBox}>
          <SearchIcon size={40} color={colors.border} />
          <Text style={styles.emptyTitle}>
            {query.trim() ? 'No Matching Threads' : 'Fast FTS5 Search'}
          </Text>
          <Text style={styles.emptySubtitle}>
            {query.trim()
              ? 'Try searching by sender name, subject, or domain.'
              : 'Search indexed messages across all connected accounts.'}
          </Text>
        </View>
      ) : (
        <FlatList
          data={results}
          keyExtractor={(item: Thread) => item.threadId}
          renderItem={({ item }: { item: Thread }) => (
            <TouchableOpacity
              style={styles.threadItem}
              onPress={() =>
                navigation.navigate('ThreadDetail', {
                  threadId: item.threadId,
                  subject: item.subject,
                })
              }
            >
              <View style={styles.threadItemHeader}>
                <Text style={styles.senderText} numberOfLines={1}>
                  {item.primarySender}
                </Text>
                <Text style={styles.timestampText}>
                  {new Date(item.lastMessageAt).toLocaleDateString()}
                </Text>
              </View>
              <Text style={[styles.subjectText, item.unread && styles.textBold]} numberOfLines={1}>
                {item.subject}
              </Text>
              <Text style={styles.snippetText} numberOfLines={2}>
                {item.snippet}
              </Text>
            </TouchableOpacity>
          )}
          contentContainerStyle={styles.listContent}
        />
      )}
    </View>
  );
}

// ============================================================================
// Screen 3: Developer Portal (Resend-Compatible Engine)
// ============================================================================

export function DevPortalScreen() {
  const [activeTab, setActiveTab] = useState<'API_KEYS' | 'DOMAINS' | 'WEBHOOKS' | 'ANALYTICS'>(
    'API_KEYS'
  );
  const [apiKeys, setApiKeys] = useState<ApiKey[]>([]);
  const [domains, setDomains] = useState<Domain[]>([]);
  const [webhooks, setWebhooks] = useState<Webhook[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsSummary | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);

  // New Key state
  const [newKeyName, setNewKeyName] = useState('');
  const [createdKey, setCreatedKey] = useState<string | null>(null);

  // New Domain state
  const [newDomainName, setNewDomainName] = useState('');

  const loadPortalData = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);

    try {
      const [keys, doms, hooks, stats] = await Promise.all([
        apiClient.getApiKeys().catch(() => []),
        apiClient.getDomains().catch(() => []),
        apiClient.getWebhooks().catch(() => []),
        apiClient.getAnalytics().catch(() => null),
      ]);
      setApiKeys(keys);
      setDomains(doms);
      setWebhooks(hooks);
      setAnalytics(stats);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadPortalData();
  }, [loadPortalData]);

  const handleCreateKey = async () => {
    if (!newKeyName.trim()) {
      Alert.alert('Validation', 'Enter a name for the API key');
      return;
    }
    try {
      const res = await apiClient.createApiKey({ name: newKeyName.trim() });
      if (res.key) {
        setCreatedKey(res.key);
      }
      setNewKeyName('');
      loadPortalData(true);
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Could not create API key');
    }
  };

  const handleRevokeKey = async (keyId: string) => {
    try {
      await apiClient.revokeApiKey(keyId);
      loadPortalData(true);
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Could not revoke API key');
    }
  };

  const handleCreateDomain = async () => {
    if (!newDomainName.trim()) {
      Alert.alert('Validation', 'Enter domain name (e.g. mail.acme.com)');
      return;
    }
    try {
      await apiClient.createDomain(newDomainName.trim());
      setNewDomainName('');
      loadPortalData(true);
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Could not create domain');
    }
  };

  const handleVerifyDomain = async (domainId: string) => {
    try {
      await apiClient.verifyDomain(domainId);
      Alert.alert('DNS Verify', 'DNS check completed');
      loadPortalData(true);
    } catch (err: any) {
      Alert.alert('Verify Failed', err.message || 'DNS verification incomplete');
    }
  };

  const copyToClipboard = async (text: string, label = 'Copied') => {
    await Clipboard.setStringAsync(text);
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    Alert.alert('Copied', `${label} copied to clipboard`);
  };

  return (
    <View style={styles.screenContainer}>
      {/* Dev Portal Header */}
      <View style={styles.devHeader}>
        <View style={styles.devTitleRow}>
          <TerminalIcon size={20} color={colors.secondaryAccent} />
          <Text style={styles.devTitle}>Developer Portal</Text>
        </View>
        <Text style={styles.devSubtitle}>Resend-compatible Sovereign WebAPI</Text>
      </View>

      {/* Analytics Summary Row */}
      {analytics && (
        <View style={styles.analyticsRow}>
          <View style={styles.statBox}>
            <Text style={styles.statValue}>{analytics.totalSent}</Text>
            <Text style={styles.statLabel}>Total Sent</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={[styles.statValue, { color: colors.success }]}>
              {(analytics.deliveryRate * 100).toFixed(1)}%
            </Text>
            <Text style={styles.statLabel}>Delivery</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={styles.statValue}>{domains.length}</Text>
            <Text style={styles.statLabel}>Domains</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={styles.statValue}>{apiKeys.length}</Text>
            <Text style={styles.statLabel}>API Keys</Text>
          </View>
        </View>
      )}

      {/* Tabs */}
      <View style={styles.devTabRow}>
        {(['API_KEYS', 'DOMAINS', 'WEBHOOKS'] as const).map((tab) => {
          const isActive = activeTab === tab;
          return (
            <TouchableOpacity
              key={tab}
              style={[styles.devTab, isActive && styles.devTabActive]}
              onPress={() => setActiveTab(tab)}
            >
              <Text style={[styles.devTabText, isActive && styles.devTabTextActive]}>
                {tab.replace('_', ' ')}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <ScrollView
        contentContainerStyle={styles.devContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => loadPortalData(true)}
            tintColor={colors.accent}
          />
        }
      >
        {loading ? (
          <ActivityIndicator size="small" color={colors.accent} style={{ marginTop: 24 }} />
        ) : activeTab === 'API_KEYS' ? (
          <View>
            {/* Created Key Banner */}
            {createdKey && (
              <View style={styles.keyAlertCard}>
                <Text style={styles.keyAlertTitle}>New API Key Created</Text>
                <Text style={styles.keyAlertSubtitle}>
                  Copy this key now. It will not be shown again.
                </Text>
                <View style={styles.codeSnippetRow}>
                  <Text style={styles.codeText} numberOfLines={1}>
                    {createdKey}
                  </Text>
                  <TouchableOpacity onPress={() => copyToClipboard(createdKey, 'API Key')}>
                    <Copy size={16} color={colors.accent} />
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* Create API Key Form */}
            <View style={styles.actionCard}>
              <Text style={styles.cardHeader}>Generate API Key</Text>
              <View style={styles.inputWithButton}>
                <TextInput
                  style={styles.formInput}
                  placeholder="Key description (e.g. Production Server)"
                  placeholderTextColor={colors.muted}
                  value={newKeyName}
                  onChangeText={setNewKeyName}
                />
                <TouchableOpacity style={buttonStyles.mox} onPress={handleCreateKey}>
                  <Text style={styles.buttonText}>Generate</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Keys List */}
            <Text style={styles.sectionHeader}>Active Keys</Text>
            {apiKeys.length === 0 ? (
              <Text style={styles.emptyNotice}>No API keys provisioned yet.</Text>
            ) : (
              apiKeys.map((k) => (
                <View key={k.keyId} style={styles.itemCard}>
                  <View style={styles.itemCardHeader}>
                    <View style={styles.keyTitleBox}>
                      <KeyIcon size={16} color={colors.accent} />
                      <Text style={styles.itemName}>{k.name}</Text>
                    </View>
                    <TouchableOpacity
                      onPress={() => handleRevokeKey(k.keyId)}
                      style={styles.revokeButton}
                    >
                      <Text style={styles.revokeText}>Revoke</Text>
                    </TouchableOpacity>
                  </View>
                  <Text style={styles.keyPrefixText}>Prefix: {k.prefix}...</Text>
                  <Text style={styles.itemMetaText}>
                    Created: {new Date(k.createdAt).toLocaleDateString()}
                  </Text>
                </View>
              ))
            )}
          </View>
        ) : activeTab === 'DOMAINS' ? (
          <View>
            {/* Add Domain Form */}
            <View style={styles.actionCard}>
              <Text style={styles.cardHeader}>Add Custom Domain</Text>
              <View style={styles.inputWithButton}>
                <TextInput
                  style={styles.formInput}
                  placeholder="Domain name (e.g. notifications.org)"
                  placeholderTextColor={colors.muted}
                  value={newDomainName}
                  onChangeText={setNewDomainName}
                  autoCapitalize="none"
                />
                <TouchableOpacity style={buttonStyles.primary} onPress={handleCreateDomain}>
                  <Text style={styles.buttonText}>Add Domain</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Domains List */}
            <Text style={styles.sectionHeader}>Registered Domains</Text>
            {domains.length === 0 ? (
              <Text style={styles.emptyNotice}>No custom sending domains registered.</Text>
            ) : (
              domains.map((d) => (
                <View key={d.domainId} style={styles.itemCard}>
                  <View style={styles.itemCardHeader}>
                    <View style={styles.keyTitleBox}>
                      <GlobeIcon size={16} color={colors.secondaryAccent} />
                      <Text style={styles.itemName}>{d.name}</Text>
                    </View>
                    <TouchableOpacity
                      style={[
                        styles.verifyButton,
                        d.status === 'VERIFIED' && styles.verifyButtonSuccess,
                      ]}
                      onPress={() => handleVerifyDomain(d.domainId)}
                    >
                      <Text
                        style={[
                          styles.verifyButtonText,
                          d.status === 'VERIFIED' && styles.verifyButtonTextSuccess,
                        ]}
                      >
                        {d.status}
                      </Text>
                    </TouchableOpacity>
                  </View>
                  {d.dnsRecords && d.dnsRecords.length > 0 && (
                    <View style={styles.dnsSection}>
                      <Text style={styles.dnsTitle}>DNS Configuration Records:</Text>
                      {d.dnsRecords.map((rec, i) => (
                        <View key={i} style={styles.dnsRecordRow}>
                          <Text style={styles.dnsTypePill}>{rec.recordType}</Text>
                          <Text style={styles.dnsHost} numberOfLines={1}>
                            {rec.name}
                          </Text>
                          <Text style={styles.dnsValue} numberOfLines={1}>
                            {rec.value}
                          </Text>
                        </View>
                      ))}
                    </View>
                  )}
                </View>
              ))
            )}
          </View>
        ) : (
          <View>
            <Text style={styles.sectionHeader}>Inbound & Outbound Webhooks</Text>
            {webhooks.length === 0 ? (
              <Text style={styles.emptyNotice}>No webhooks configured.</Text>
            ) : (
              webhooks.map((h) => (
                <View key={h.webhookId} style={styles.itemCard}>
                  <View style={styles.itemCardHeader}>
                    <View style={styles.keyTitleBox}>
                      <WebhookIcon size={16} color={colors.accent} />
                      <Text style={styles.itemName} numberOfLines={1}>
                        {h.url}
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.itemMetaText}>Events: {h.events.join(', ')}</Text>
                </View>
              ))
            )}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

// ============================================================================
// Screen 4: Settings
// ============================================================================

export function SettingsScreen() {
  const navigation = useNavigation<any>();
  const [serverUrl, setServerUrl] = useState('');
  const [ownerId, setOwnerId] = useState('');
  const [healthStatus, setHealthStatus] = useState<string>('Unchecked');
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [userProfile, setUserProfile] = useState<any>(null);

  useEffect(() => {
    (async () => {
      const url = await apiClient.getBaseUrl();
      setServerUrl(url);
      setOwnerId(apiClient.getOwnerId());
      const [accs, prof] = await Promise.all([
        storage.getAccounts(),
        storage.getUserProfile(),
      ]);
      setAccounts(accs);
      setUserProfile(prof);
    })();
  }, []);

  const testConnection = async () => {
    try {
      const res = await apiClient.checkHealth();
      setHealthStatus(`Connected: ${res.status} (v${res.version})`);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (err: any) {
      setHealthStatus(`Error: ${err.message}`);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    }
  };

  const saveSettings = async () => {
    apiClient.setBaseUrl(serverUrl);
    apiClient.setOwnerId(ownerId);
    await storage.setCustomServerUrl(serverUrl);
    Alert.alert('Settings Saved', 'Backend endpoint updated successfully');
  };

  const handleSignOut = () => {
    Alert.alert(
      'Sign Out',
      'Are you sure you want to sign out of QuantMail? Your local session token will be removed.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Sign Out',
          style: 'destructive',
          onPress: async () => {
            await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
            apiClient.setAuthToken(null);
            await storage.removeAuthToken();
            await storage.removeUserProfile();
          },
        },
      ]
    );
  };

  return (
    <ScrollView style={styles.screenContainer} contentContainerStyle={styles.settingsContent}>
      <View style={styles.settingsSection}>
        <Text style={styles.sectionHeader}>Session & Identity</Text>
        <View style={styles.itemCard}>
          <View style={styles.itemCardHeader}>
            <View style={styles.keyTitleBox}>
              <User size={16} color={colors.accent} />
              <Text style={styles.itemName}>
                {userProfile?.displayName || (accounts[0] ? accounts[0].displayName : 'QuantMail User')}
              </Text>
            </View>
            <View style={styles.sovereignBadge}>
              <Text style={styles.sovereignBadgeText}>Sovereign</Text>
            </View>
          </View>
          <Text style={styles.itemMetaText}>
            {userProfile?.email || (accounts[0] ? accounts[0].email : 'Connected')}
          </Text>
          <TouchableOpacity
            style={styles.signOutButton}
            onPress={handleSignOut}
            activeOpacity={0.8}
          >
            <Text style={styles.signOutButtonText}>Sign Out</Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.settingsSection}>
        <Text style={styles.sectionHeader}>Endpoint Configuration</Text>
        <Text style={styles.inputLabel}>Backend Server URL</Text>
        <TextInput
          style={styles.formInput}
          value={serverUrl}
          onChangeText={setServerUrl}
          placeholder="http://localhost:4200 or https://quantmail.in"
          placeholderTextColor={colors.muted}
          autoCapitalize="none"
        />

        <Text style={styles.inputLabel}>Owner ID</Text>
        <TextInput
          style={styles.formInput}
          value={ownerId}
          onChangeText={setOwnerId}
          placeholder="default-owner"
          placeholderTextColor={colors.muted}
          autoCapitalize="none"
        />

        <View style={styles.buttonRow}>
          <TouchableOpacity style={[buttonStyles.secondary, { flex: 1 }]} onPress={testConnection}>
            <Text style={styles.buttonText}>Ping Health</Text>
          </TouchableOpacity>
          <View style={{ width: spacing.md }} />
          <TouchableOpacity style={[buttonStyles.primary, { flex: 1 }]} onPress={saveSettings}>
            <Text style={styles.buttonText}>Save URL</Text>
          </TouchableOpacity>
        </View>

        <Text style={styles.healthStatusText}>Status: {healthStatus}</Text>
      </View>

      <View style={styles.settingsSection}>
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionHeader}>Connected Accounts</Text>
          <TouchableOpacity onPress={() => navigation.navigate('AccountConnect')}>
            <Text style={styles.linkText}>Add Account</Text>
          </TouchableOpacity>
        </View>

        {accounts.length === 0 ? (
          <Text style={styles.emptyNotice}>No accounts linked. Connect Mox or IMAP.</Text>
        ) : (
          accounts.map((acc) => (
            <View key={acc.accountId} style={styles.itemCard}>
              <View style={styles.itemCardHeader}>
                <Text style={styles.itemName}>{acc.displayName || acc.email}</Text>
                <Text style={styles.providerBadge}>{acc.provider}</Text>
              </View>
              <Text style={styles.itemMetaText}>{acc.email}</Text>
            </View>
          ))
        )}
      </View>

      <View style={styles.settingsSection}>
        <Text style={styles.sectionHeader}>Workspace & Tools</Text>
        <TouchableOpacity
          style={styles.itemCard}
          activeOpacity={0.8}
          onPress={() => navigation.navigate('Contacts')}
        >
          <View style={styles.itemCardHeader}>
            <View style={styles.keyTitleBox}>
              <UsersIcon size={16} color={colors.accent} />
              <View>
                <Text style={styles.itemName}>Contacts & VIP Directory</Text>
                <Text style={styles.itemMetaText}>Search contacts, toggle VIP stars, one-tap compose</Text>
              </View>
            </View>
            <ChevronRight size={16} color={colors.muted} />
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.itemCard}
          activeOpacity={0.8}
          onPress={() => navigation.navigate('Templates')}
        >
          <View style={styles.itemCardHeader}>
            <View style={styles.keyTitleBox}>
              <FileTextIcon size={16} color={colors.secondaryAccent} />
              <View>
                <Text style={styles.itemName}>Templates & Snippets</Text>
                <Text style={styles.itemMetaText}>Saved quick replies and reusable email blocks</Text>
              </View>
            </View>
            <ChevronRight size={16} color={colors.muted} />
          </View>
        </TouchableOpacity>
      </View>

      <View style={styles.settingsSection}>
        <Text style={styles.sectionHeader}>Security & Architecture</Text>
        <View style={cardStyles.obsidian}>
          <Text style={styles.aboutTitle}>QuantMail Sovereign Engine</Text>
          <Text style={styles.aboutText}>
            Built with strict RFC 5322 Threading, Mox WebAPI high-speed delivery, AES-256-GCM
            multi-account credential encryption, and real-time phishing analysis.
          </Text>
        </View>
      </View>
    </ScrollView>
  );
}

// ============================================================================
// Modal Screen: Thread Detail
// ============================================================================

export function ThreadDetailScreen() {
  const route = useRoute<any>();
  const navigation = useNavigation<any>();
  const { threadId, subject } = route.params || {};

  const [thread, setThread] = useState<Thread | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [aiSummary, setAiSummary] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);

  const fetchDetail = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiClient.getThread(threadId);
      setThread(data.thread);
      setMessages(data.messages);
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Could not load conversation thread');
    } finally {
      setLoading(false);
    }
  }, [threadId]);

  useEffect(() => {
    fetchDetail();
  }, [fetchDetail]);

  const requestAiSummary = async () => {
    setAiLoading(true);
    try {
      const res = await apiClient.aiAssist({
        threadId,
        action: 'SUMMARIZE_THREAD',
      });
      setAiSummary(res.summary || res.result);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (err: any) {
      Alert.alert('AI Error', err.message || 'Failed to generate thread summary');
    } finally {
      setAiLoading(false);
    }
  };

  const handleArchive = async () => {
    try {
      await apiClient.updateThread(threadId, { folder: 'ARCHIVE' });
      navigation.goBack();
    } catch (err: any) {
      Alert.alert('Error', err.message);
    }
  };

  const handleTrash = async () => {
    try {
      await apiClient.updateThread(threadId, { folder: 'TRASH' });
      navigation.goBack();
    } catch (err: any) {
      Alert.alert('Error', err.message);
    }
  };

  return (
    <View style={styles.screenContainer}>
      <View style={styles.detailHeader}>
        <TouchableOpacity style={styles.backButton} onPress={() => navigation.goBack()}>
          <ArrowLeft size={20} color={colors.text} />
        </TouchableOpacity>
        <Text style={styles.detailHeaderTitle} numberOfLines={1}>
          {subject || 'Thread'}
        </Text>
        <View style={styles.detailActions}>
          <TouchableOpacity onPress={handleArchive} style={styles.iconButton}>
            <ArchiveIcon size={18} color={colors.text} />
          </TouchableOpacity>
          <TouchableOpacity onPress={handleTrash} style={styles.iconButton}>
            <TrashIcon size={18} color={colors.danger} />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.detailContent}>
        {/* Security Assessment Card */}
        {thread && (
          <View style={styles.securityAlertCard}>
            <ShieldCheck size={16} color={colors.security.legitimate} />
            <Text style={styles.securityAlertText}>
              Security Assessment: {thread.phishingVerdict} (Risk Score:{' '}
              {thread.highestPhishingRisk}/100)
            </Text>
          </View>
        )}

        {/* AI Summarizer Trigger */}
        <TouchableOpacity
          style={styles.aiButton}
          onPress={requestAiSummary}
          disabled={aiLoading}
        >
          <Sparkles size={16} color={colors.secondaryAccent} />
          <Text style={styles.aiButtonText}>
            {aiLoading ? 'Synthesizing with Quanty AI...' : 'Summarize Thread'}
          </Text>
        </TouchableOpacity>

        {aiSummary && (
          <View style={styles.aiResultCard}>
            <Text style={styles.aiResultTitle}>Executive Summary</Text>
            <Text style={styles.aiResultBody}>{aiSummary}</Text>
          </View>
        )}

        {/* Messages in Conversation */}
        {loading ? (
          <ActivityIndicator size="large" color={colors.accent} style={{ marginTop: 40 }} />
        ) : (
          messages.map((msg) => (
            <View key={msg.id} style={styles.messageCard}>
              <View style={styles.messageHeader}>
                <View>
                  <Text style={styles.messageSender}>{msg.fromName || msg.from}</Text>
                  <Text style={styles.messageRecipients}>To: {msg.to.join(', ')}</Text>
                </View>
                <Text style={styles.timestampText}>
                  {new Date(msg.sentAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </Text>
              </View>

              <Text style={styles.messageBody}>{msg.body}</Text>
            </View>
          ))
        )}
      </ScrollView>

      {/* Reply Action Footer */}
      <View style={styles.replyFooter}>
        <TouchableOpacity
          style={buttonStyles.primary}
          onPress={() =>
            navigation.navigate('Compose', {
              threadId,
              subject: `Re: ${subject}`,
              to: messages[0]?.from ? [messages[0].from] : [],
            })
          }
        >
          <Text style={styles.buttonText}>Reply</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

// ============================================================================
// Modal Screen: Compose Mail
// ============================================================================

export function ComposeScreen() {
  const route = useRoute<any>();
  const navigation = useNavigation<any>();
  const params = route.params || {};

  const [to, setTo] = useState<string>(params.to ? params.to.join(', ') : '');
  const [subject, setSubject] = useState<string>(params.subject || '');
  const [body, setBody] = useState<string>(params.body || '');
  const [sending, setSending] = useState(false);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState<string>('');

  useEffect(() => {
    if (params.to && params.to.length > 0) {
      setTo(params.to.join(', '));
    }
    if (typeof params.subject === 'string') {
      setSubject(params.subject);
    }
    if (typeof params.body === 'string') {
      setBody(params.body);
    }
  }, [params.to, params.subject, params.body]);

  useEffect(() => {
    (async () => {
      const accs = await storage.getAccounts();
      setAccounts(accs);
      if (accs.length > 0) {
        setSelectedAccountId(accs[0].accountId);
      }
    })();
  }, []);

  const handleSend = async () => {
    const toRecipients = to.split(',').map((s) => s.trim()).filter(Boolean);
    if (toRecipients.length === 0) {
      Alert.alert('Validation', 'Please provide at least one recipient email address.');
      return;
    }
    if (!subject.trim()) {
      Alert.alert('Validation', 'Subject cannot be empty.');
      return;
    }

    setSending(true);
    try {
      const activeAcc = accounts.find((a) => a.accountId === selectedAccountId) || accounts[0];
      await apiClient.sendEmail({
        accountId: selectedAccountId || 'primary-account',
        from: activeAcc?.email || 'user@quantmail.in',
        to: toRecipients,
        subject: subject.trim(),
        body: body.trim(),
        threadId: params.threadId,
        inReplyTo: params.inReplyTo,
      });

      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      navigation.goBack();
    } catch (err: any) {
      Alert.alert('Send Error', err.message || 'Failed to dispatch email');
    } finally {
      setSending(false);
    }
  };

  return (
    <View style={styles.screenContainer}>
      <View style={styles.composeHeader}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
          <ArrowLeft size={20} color={colors.text} />
        </TouchableOpacity>
        <Text style={styles.composeTitle}>New Message</Text>
        <TouchableOpacity
          onPress={() => navigation.navigate('Templates', { returnToCompose: true })}
          style={[styles.iconButton, { marginRight: spacing.xs }]}
        >
          <FileTextIcon size={18} color={colors.accent} />
        </TouchableOpacity>
        <TouchableOpacity
          style={[buttonStyles.mox, styles.sendButtonHeader]}
          onPress={handleSend}
          disabled={sending}
        >
          {sending ? (
            <ActivityIndicator size="small" color={colors.text} />
          ) : (
            <Text style={styles.buttonText}>Send</Text>
          )}
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.composeContent}>
        <View style={styles.composeInputRow}>
          <Text style={styles.composeLabel}>To:</Text>
          <TextInput
            style={styles.composeInput}
            value={to}
            onChangeText={setTo}
            placeholder="recipient@example.com"
            placeholderTextColor={colors.muted}
            keyboardType="email-address"
            autoCapitalize="none"
          />
        </View>

        <View style={styles.composeInputRow}>
          <Text style={styles.composeLabel}>Subject:</Text>
          <TextInput
            style={styles.composeInput}
            value={subject}
            onChangeText={setSubject}
            placeholder="Subject line"
            placeholderTextColor={colors.muted}
          />
        </View>

        <TextInput
          style={styles.bodyTextArea}
          value={body}
          onChangeText={setBody}
          placeholder="Compose message in Sovereign Markdown or plain text..."
          placeholderTextColor={colors.muted}
          multiline
          textAlignVertical="top"
        />
      </ScrollView>
    </View>
  );
}

// ============================================================================
// Modal Screen: Account Connect
// ============================================================================

export function AccountConnectScreen() {
  const navigation = useNavigation<any>();
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [provider, setProvider] = useState<'QUANT_MOX' | 'GMAIL' | 'OUTLOOK' | 'IMAP'>('QUANT_MOX');
  const [password, setPassword] = useState('');
  const [host, setHost] = useState('');
  const [port, setPort] = useState('993');
  const [connecting, setConnecting] = useState(false);

  const handleConnect = async () => {
    if (!email.trim() || !displayName.trim()) {
      Alert.alert('Validation', 'Provide both email address and display name.');
      return;
    }

    setConnecting(true);
    try {
      const created = await apiClient.createAccount({
        email: email.trim(),
        displayName: displayName.trim(),
        provider,
        password: password || undefined,
        host: host || undefined,
        port: port ? parseInt(port, 10) : undefined,
      });

      const existing = await storage.getAccounts();
      const updated = [...existing, created];
      await storage.saveAccounts(updated);
      await storage.setActiveAccountId(created.accountId);

      Alert.alert('Connected', `Account ${created.email} configured successfully.`);
      navigation.goBack();
    } catch (err: any) {
      Alert.alert('Connection Failed', err.message || 'Could not verify account credentials');
    } finally {
      setConnecting(false);
    }
  };

  return (
    <ScrollView style={styles.screenContainer} contentContainerStyle={styles.connectContent}>
      <View style={styles.composeHeader}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
          <ArrowLeft size={20} color={colors.text} />
        </TouchableOpacity>
        <Text style={styles.composeTitle}>Connect Account</Text>
      </View>

      <Text style={styles.sectionHeader}>Choose Provider</Text>
      <View style={styles.providerSelectRow}>
        {(['QUANT_MOX', 'IMAP', 'GMAIL', 'OUTLOOK'] as const).map((p) => (
          <TouchableOpacity
            key={p}
            style={[styles.providerOption, provider === p && styles.providerOptionActive]}
            onPress={() => setProvider(p)}
          >
            <Text
              style={[
                styles.providerOptionText,
                provider === p && styles.providerOptionTextActive,
              ]}
            >
              {p.replace('_', ' ')}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <Text style={styles.inputLabel}>Display Name</Text>
      <TextInput
        style={styles.formInput}
        placeholder="Ada Lovelace"
        placeholderTextColor={colors.muted}
        value={displayName}
        onChangeText={setDisplayName}
      />

      <Text style={styles.inputLabel}>Email Address</Text>
      <TextInput
        style={styles.formInput}
        placeholder="ada@quantmail.in"
        placeholderTextColor={colors.muted}
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        keyboardType="email-address"
      />

      <Text style={styles.inputLabel}>Password / App Token</Text>
      <TextInput
        style={styles.formInput}
        placeholder="Credentials (encrypted with AES-256-GCM)"
        placeholderTextColor={colors.muted}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
      />

      {provider === 'IMAP' && (
        <View>
          <Text style={styles.inputLabel}>IMAP Host</Text>
          <TextInput
            style={styles.formInput}
            placeholder="imap.mailserver.com"
            placeholderTextColor={colors.muted}
            value={host}
            onChangeText={setHost}
            autoCapitalize="none"
          />
          <Text style={styles.inputLabel}>Port</Text>
          <TextInput
            style={styles.formInput}
            placeholder="993"
            placeholderTextColor={colors.muted}
            value={port}
            onChangeText={setPort}
            keyboardType="numeric"
          />
        </View>
      )}

      <TouchableOpacity
        style={[buttonStyles.primary, { marginTop: spacing.xl }]}
        onPress={handleConnect}
        disabled={connecting}
      >
        {connecting ? (
          <ActivityIndicator size="small" color={colors.text} />
        ) : (
          <Text style={styles.buttonText}>Authenticate & Sync</Text>
        )}
      </TouchableOpacity>
    </ScrollView>
  );
}

// ============================================================================
// Route adapters for the standalone screens in ../screens
// ============================================================================

function InboxRoute() {
  const navigation = useNavigation<any>();
  return <InboxScreen navigation={navigation} />;
}

function ThreadRoute() {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  return <ThreadScreen navigation={navigation} route={route} />;
}

function ComposeRoute() {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  return <NotionComposeScreen navigation={navigation} route={route} />;
}

// ============================================================================
// Main Tab Navigator
// ============================================================================

export function MainTabNavigator() {
  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
          borderTopWidth: 1,
          height: 60,
          paddingBottom: 8,
          paddingTop: 6,
        },
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.muted,
        tabBarLabelStyle: {
          fontSize: 10,
          fontWeight: '600',
        },
      }}
    >
      <Tab.Screen
        name="Mail"
        component={InboxRoute}
        options={{
          tabBarLabel: 'Mail',
          tabBarIcon: ({ color, size }: { color: string; size: number }) => (
            <MailIcon size={size} color={color} />
          ),
        }}
      />
      <Tab.Screen
        name="Search"
        component={NotionSearchScreen}
        options={{
          tabBarLabel: 'Search',
          tabBarIcon: ({ color, size }: { color: string; size: number }) => (
            <SearchIcon size={size} color={color} />
          ),
        }}
      />
      <Tab.Screen
        name="Calendar"
        component={CalendarScreen}
        options={{
          tabBarLabel: 'Calendar',
          tabBarIcon: ({ color, size }: { color: string; size: number }) => (
            <CalendarIcon size={size} color={color} />
          ),
        }}
      />
      <Tab.Screen
        name="Settings"
        component={NotionSettingsScreen}
        options={{
          tabBarLabel: 'Settings',
          tabBarIcon: ({ color, size }: { color: string; size: number }) => (
            <SettingsIcon size={size} color={color} />
          ),
        }}
      />
      <Tab.Screen
        name="DevPortal"
        component={DevPortalScreen}
        options={{
          tabBarLabel: 'Dev Portal',
          tabBarIcon: ({ color, size }: { color: string; size: number }) => (
            <TerminalIcon size={size} color={color} />
          ),
        }}
      />
    </Tab.Navigator>
  );
}

// ============================================================================
// Root Stack Navigator
// ============================================================================

export function RootNavigator() {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null);

  useEffect(() => {
    let isMounted = true;
    storage.getAuthToken().then((token) => {
      if (isMounted) {
        setIsAuthenticated(!!token);
      }
    });

    const unsubscribe = storage.onAuthChange((token) => {
      if (isMounted) {
        setIsAuthenticated(!!token);
      }
    });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, []);

  if (isAuthenticated === null) {
    return (
      <View style={[styles.screenContainer, styles.loadingCenter]}>
        <ActivityIndicator size="large" color={colors.accent} />
      </View>
    );
  }

  if (!isAuthenticated) {
    return <OnboardingScreen onComplete={() => setIsAuthenticated(true)} />;
  }

  return (
    <Stack.Navigator
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      <Stack.Screen name="MainTabs" component={MainTabNavigator} />
      <Stack.Screen name="ThreadDetail" component={ThreadRoute} />
      <Stack.Screen
        name="Compose"
        component={ComposeRoute}
        options={{ presentation: 'modal' }}
      />
      <Stack.Screen
        name="AccountConnect"
        component={AccountConnectScreen}
        options={{ presentation: 'modal' }}
      />
      <Stack.Screen name="Contacts" component={ContactsScreen} />
      <Stack.Screen name="Templates" component={TemplatesScreen} />
    </Stack.Navigator>
  );
}

// ============================================================================
// Stylesheet - Obsidian Design Tokens
// ============================================================================

const styles = StyleSheet.create({
  screenContainer: {
    flex: 1,
    backgroundColor: colors.background,
  },
  mailTopBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing.base,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
    backgroundColor: colors.background,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  accountSelector: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.md,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.border,
  },
  accountEmailText: {
    color: colors.text,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.medium,
    marginLeft: spacing.sm,
  },
  iconButton: {
    padding: spacing.sm,
    borderRadius: radii.md,
  },
  filterScroller: {
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.sm,
    gap: spacing.sm,
  },
  folderChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radii.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  folderChipActive: {
    backgroundColor: colors.surfaceActive,
    borderColor: colors.accent,
  },
  folderChipText: {
    color: colors.muted,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.medium,
  },
  folderChipTextActive: {
    color: colors.text,
    fontWeight: typography.fontWeights.semibold,
  },
  categoryScroller: {
    paddingHorizontal: spacing.base,
    paddingBottom: spacing.sm,
    gap: spacing.xs,
  },
  categoryChip: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xxs,
    borderRadius: radii.sm,
    backgroundColor: colors.surface,
  },
  categoryChipActive: {
    backgroundColor: colors.surfaceElevated,
  },
  categoryChipText: {
    color: colors.muted,
    fontSize: typography.fontSizes.tiny,
    fontWeight: typography.fontWeights.medium,
  },
  categoryChipTextActive: {
    color: colors.text,
  },
  listContent: {
    paddingHorizontal: spacing.base,
    paddingBottom: 90,
  },
  threadItem: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: radii.lg,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  threadItemUnread: {
    borderColor: colors.border,
    backgroundColor: colors.surfaceElevated,
  },
  threadItemHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.xs,
  },
  senderContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: spacing.sm,
  },
  senderText: {
    color: colors.text,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.medium,
  },
  textBold: {
    fontWeight: typography.fontWeights.bold,
  },
  threadHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  timestampText: {
    color: colors.muted,
    fontSize: typography.fontSizes.xs,
  },
  starButton: {
    padding: spacing.xxs,
  },
  subjectText: {
    color: colors.text,
    fontSize: typography.fontSizes.base,
    fontWeight: typography.fontWeights.medium,
    marginBottom: spacing.xs,
  },
  snippetText: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.sm,
    lineHeight: typography.lineHeights.sm,
    marginBottom: spacing.sm,
  },
  threadFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  securityBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  securityText: {
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.medium,
  },
  categoryPill: {
    paddingHorizontal: spacing.xs,
    paddingVertical: spacing.xxs,
    borderRadius: radii.xs,
    marginLeft: spacing.xs,
  },
  categoryPillText: {
    color: colors.textInverse,
    fontSize: typography.fontSizes.tiny,
    fontWeight: typography.fontWeights.bold,
  },
  countBadge: {
    backgroundColor: colors.surfaceActive,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xxs,
    borderRadius: radii.full,
  },
  countBadgeText: {
    color: colors.muted,
    fontSize: typography.fontSizes.tiny,
  },
  centerBox: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
  },
  loadingText: {
    color: colors.muted,
    marginTop: spacing.md,
    fontSize: typography.fontSizes.sm,
  },
  emptyTitle: {
    color: colors.text,
    fontSize: typography.fontSizes.lg,
    fontWeight: typography.fontWeights.bold,
    marginTop: spacing.md,
  },
  emptySubtitle: {
    color: colors.muted,
    fontSize: typography.fontSizes.sm,
    marginTop: spacing.xs,
    textAlign: 'center',
  },
  fab: {
    position: 'absolute',
    bottom: 24,
    right: 20,
    backgroundColor: colors.secondaryAccent,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    borderRadius: radii.full,
    elevation: 4,
    gap: spacing.sm,
  },
  fabText: {
    color: colors.text,
    fontSize: typography.fontSizes.base,
    fontWeight: typography.fontWeights.semibold,
  },
  searchHeader: {
    padding: spacing.base,
    backgroundColor: colors.background,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  searchInputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
  },
  searchIcon: {
    marginRight: spacing.sm,
  },
  searchInput: {
    flex: 1,
    color: colors.text,
    fontSize: typography.fontSizes.base,
    paddingVertical: spacing.md,
  },
  searchFiltersRow: {
    flexDirection: 'row',
    marginTop: spacing.sm,
    gap: spacing.sm,
  },
  searchFilterChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radii.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  searchFilterChipActive: {
    borderColor: colors.accent,
    backgroundColor: colors.surfaceElevated,
  },
  searchFilterChipText: {
    color: colors.muted,
    fontSize: typography.fontSizes.xs,
  },
  searchFilterChipTextActive: {
    color: colors.accent,
    fontWeight: typography.fontWeights.semibold,
  },
  devHeader: {
    padding: spacing.base,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  devTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  devTitle: {
    color: colors.text,
    fontSize: typography.fontSizes.xl,
    fontWeight: typography.fontWeights.bold,
  },
  devSubtitle: {
    color: colors.muted,
    fontSize: typography.fontSizes.sm,
    marginTop: spacing.xxs,
  },
  analyticsRow: {
    flexDirection: 'row',
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.md,
    gap: spacing.sm,
  },
  statBox: {
    flex: 1,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: radii.md,
    padding: spacing.sm,
    alignItems: 'center',
  },
  statValue: {
    color: colors.text,
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.bold,
  },
  statLabel: {
    color: colors.muted,
    fontSize: typography.fontSizes.tiny,
    marginTop: spacing.xxs,
  },
  devTabRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  devTab: {
    flex: 1,
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  devTabActive: {
    borderBottomWidth: 2,
    borderBottomColor: colors.secondaryAccent,
  },
  devTabText: {
    color: colors.muted,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.medium,
  },
  devTabTextActive: {
    color: colors.text,
    fontWeight: typography.fontWeights.bold,
  },
  devContent: {
    padding: spacing.base,
  },
  keyAlertCard: {
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.secondaryAccent,
    borderRadius: radii.lg,
    padding: spacing.base,
    marginBottom: spacing.base,
  },
  keyAlertTitle: {
    color: colors.secondaryAccent,
    fontSize: typography.fontSizes.base,
    fontWeight: typography.fontWeights.bold,
  },
  keyAlertSubtitle: {
    color: colors.muted,
    fontSize: typography.fontSizes.xs,
    marginTop: spacing.xxs,
  },
  codeSnippetRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.background,
    padding: spacing.md,
    borderRadius: radii.md,
    marginTop: spacing.sm,
  },
  codeText: {
    color: colors.accent,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    fontSize: typography.fontSizes.xs,
    flex: 1,
  },
  actionCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: spacing.base,
    marginBottom: spacing.base,
  },
  cardHeader: {
    color: colors.text,
    fontSize: typography.fontSizes.base,
    fontWeight: typography.fontWeights.semibold,
    marginBottom: spacing.sm,
  },
  inputWithButton: {
    gap: spacing.sm,
  },
  formInput: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    color: colors.text,
    padding: spacing.md,
    fontSize: typography.fontSizes.sm,
  },
  buttonText: {
    color: colors.text,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.semibold,
  },
  sectionHeader: {
    color: colors.text,
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.bold,
    marginTop: spacing.base,
    marginBottom: spacing.sm,
  },
  emptyNotice: {
    color: colors.muted,
    fontSize: typography.fontSizes.sm,
    fontStyle: 'italic',
  },
  itemCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: radii.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  itemCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  keyTitleBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
  },
  itemName: {
    color: colors.text,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.semibold,
  },
  revokeButton: {
    paddingVertical: spacing.xxs,
    paddingHorizontal: spacing.sm,
    backgroundColor: colors.dangerSubtle,
    borderRadius: radii.sm,
  },
  revokeText: {
    color: colors.danger,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.medium,
  },
  keyPrefixText: {
    color: colors.muted,
    fontSize: typography.fontSizes.xs,
    marginTop: spacing.xs,
  },
  itemMetaText: {
    color: colors.muted,
    fontSize: typography.fontSizes.tiny,
    marginTop: spacing.xxs,
  },
  verifyButton: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xxs,
    borderRadius: radii.xs,
    borderWidth: 1,
    borderColor: colors.border,
  },
  verifyButtonSuccess: {
    borderColor: colors.success,
    backgroundColor: colors.successSubtle,
  },
  verifyButtonText: {
    color: colors.muted,
    fontSize: typography.fontSizes.tiny,
  },
  verifyButtonTextSuccess: {
    color: colors.success,
    fontWeight: typography.fontWeights.bold,
  },
  dnsSection: {
    marginTop: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  dnsTitle: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.xs,
    marginBottom: spacing.xs,
  },
  dnsRecordRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginVertical: spacing.xxs,
  },
  dnsTypePill: {
    color: colors.accent,
    fontSize: typography.fontSizes.tiny,
    fontWeight: typography.fontWeights.bold,
    width: 45,
  },
  dnsHost: {
    color: colors.text,
    fontSize: typography.fontSizes.xs,
    flex: 1,
  },
  dnsValue: {
    color: colors.muted,
    fontSize: typography.fontSizes.tiny,
    flex: 1,
  },
  settingsContent: {
    padding: spacing.base,
  },
  settingsSection: {
    marginBottom: spacing.xl,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  inputLabel: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.xs,
    marginTop: spacing.sm,
    marginBottom: spacing.xs,
  },
  buttonRow: {
    flexDirection: 'row',
    marginTop: spacing.md,
  },
  healthStatusText: {
    color: colors.muted,
    fontSize: typography.fontSizes.xs,
    marginTop: spacing.sm,
  },
  linkText: {
    color: colors.accent,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.medium,
  },
  providerBadge: {
    color: colors.accent,
    fontSize: typography.fontSizes.tiny,
    fontWeight: typography.fontWeights.bold,
  },
  aboutTitle: {
    color: colors.text,
    fontSize: typography.fontSizes.base,
    fontWeight: typography.fontWeights.bold,
    marginBottom: spacing.xs,
  },
  aboutText: {
    color: colors.muted,
    fontSize: typography.fontSizes.sm,
    lineHeight: typography.lineHeights.sm,
  },
  detailHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.base,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  backButton: {
    padding: spacing.sm,
    marginRight: spacing.sm,
  },
  detailHeaderTitle: {
    flex: 1,
    color: colors.text,
    fontSize: typography.fontSizes.base,
    fontWeight: typography.fontWeights.bold,
  },
  detailActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  detailContent: {
    padding: spacing.base,
    paddingBottom: 80,
  },
  securityAlertCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    borderRadius: radii.md,
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  securityAlertText: {
    color: colors.text,
    fontSize: typography.fontSizes.xs,
  },
  aiButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.secondaryAccent,
    borderRadius: radii.md,
    padding: spacing.md,
    gap: spacing.sm,
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  aiButtonText: {
    color: colors.secondaryAccent,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.semibold,
  },
  aiResultCard: {
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  aiResultTitle: {
    color: colors.secondaryAccent,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.bold,
    marginBottom: spacing.xs,
  },
  aiResultBody: {
    color: colors.text,
    fontSize: typography.fontSizes.sm,
    lineHeight: typography.lineHeights.base,
  },
  messageCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: radii.lg,
    padding: spacing.base,
    marginBottom: spacing.md,
  },
  messageHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  messageSender: {
    color: colors.text,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.bold,
  },
  messageRecipients: {
    color: colors.muted,
    fontSize: typography.fontSizes.xs,
    marginTop: spacing.xxs,
  },
  messageBody: {
    color: colors.text,
    fontSize: typography.fontSizes.base,
    lineHeight: typography.lineHeights.base,
  },
  replyFooter: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    padding: spacing.base,
  },
  composeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.base,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  composeTitle: {
    color: colors.text,
    fontSize: typography.fontSizes.base,
    fontWeight: typography.fontWeights.bold,
    flex: 1,
    marginLeft: spacing.sm,
  },
  sendButtonHeader: {
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.md,
  },
  composeContent: {
    padding: spacing.base,
    flex: 1,
  },
  composeInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
    paddingVertical: spacing.sm,
  },
  composeLabel: {
    color: colors.muted,
    fontSize: typography.fontSizes.sm,
    width: 65,
  },
  composeInput: {
    flex: 1,
    color: colors.text,
    fontSize: typography.fontSizes.sm,
  },
  bodyTextArea: {
    flex: 1,
    color: colors.text,
    fontSize: typography.fontSizes.base,
    paddingTop: spacing.md,
    lineHeight: typography.lineHeights.base,
  },
  connectContent: {
    padding: spacing.base,
  },
  providerSelectRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  providerOption: {
    flex: 1,
    paddingVertical: spacing.sm,
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.sm,
  },
  providerOptionActive: {
    borderColor: colors.accent,
    backgroundColor: colors.surfaceElevated,
  },
  providerOptionText: {
    color: colors.muted,
    fontSize: typography.fontSizes.xs,
  },
  providerOptionTextActive: {
    color: colors.text,
    fontWeight: typography.fontWeights.bold,
  },
  loadingCenter: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  signOutButton: {
    marginTop: spacing.md,
    backgroundColor: colors.dangerSubtle,
    borderWidth: 1,
    borderColor: colors.danger,
    borderRadius: radii.md,
    paddingVertical: spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  signOutButtonText: {
    color: colors.danger,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.semibold,
  },
  sovereignBadge: {
    backgroundColor: colors.accentSubtle,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xxs,
    borderRadius: radii.full,
  },
  sovereignBadgeText: {
    color: colors.accent,
    fontSize: typography.fontSizes.tiny,
    fontWeight: typography.fontWeights.bold,
  },
});
