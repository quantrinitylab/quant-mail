/**
 * QuantMail Mobile - Typed HTTP API Client
 * Seamlessly connects to local development, Android emulator, iOS simulator, or production endpoints.
 */

import { Platform } from 'react-native';
import {
  Account,
  AccountCreateInput,
  Thread,
  ThreadQueryFilters,
  ThreadPatch,
  Message,
  Draft,
  DraftSaveInput,
  SendEmailInput,
  SendEmailResponse,
  ApiKey,
  CreateApiKeyInput,
  Domain,
  Webhook,
  AnalyticsSummary,
  AiAssistRequest,
  AiAssistResponse,
  Category,
  DomainDnsRecord,
} from '../types';
import { storage } from './storage';

export interface ApiClientConfig {
  baseUrl?: string;
  ownerId?: string;
  apiKey?: string;
  timeoutMs?: number;
}

export class ApiClient {
  private customBaseUrl: string | null = null;
  private ownerId: string = 'default-owner';
  private apiKey: string | null = null;
  private timeoutMs: number = 15000;

  constructor(config?: ApiClientConfig) {
    if (config?.baseUrl) this.customBaseUrl = config.baseUrl;
    if (config?.ownerId) this.ownerId = config.ownerId;
    if (config?.apiKey) this.apiKey = config.apiKey;
    if (config?.timeoutMs) this.timeoutMs = config.timeoutMs;
  }

  /**
   * Resolves the active base URL taking into account runtime platform and saved overrides.
   */
  async getBaseUrl(): Promise<string> {
    if (this.customBaseUrl) {
      return this.customBaseUrl;
    }

    const saved = await storage.getCustomServerUrl();
    if (saved && saved.trim() !== '') {
      return saved.trim();
    }

    // Android emulator cannot access localhost directly; 10.0.2.2 routes to host machine loopback
    if (Platform.OS === 'android') {
      return 'http://10.0.2.2:4200';
    }

    // iOS simulator, desktop web, and node testing
    return 'http://localhost:4200';
  }

  setBaseUrl(url: string | null): void {
    this.customBaseUrl = url;
  }

  setOwnerId(ownerId: string): void {
    this.ownerId = ownerId;
  }

  getOwnerId(): string {
    return this.ownerId;
  }

  setApiKey(key: string | null): void {
    this.apiKey = key;
  }

  private async request<T>(
    endpoint: string,
    options: {
      method?: 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'PUT';
      body?: unknown;
      params?: Record<string, string | number | boolean | undefined>;
      headers?: Record<string, string>;
    } = {}
  ): Promise<T> {
    const baseUrl = await this.getBaseUrl();
    const url = new URL(endpoint, baseUrl);

    // Append ownerId as default query param if not set
    const params = {
      ownerId: this.ownerId,
      ...(options.params || {}),
    };

    for (const [key, val] of Object.entries(params)) {
      if (val !== undefined && val !== null) {
        url.searchParams.set(key, String(val));
      }
    }

    const headers: Record<string, string> = {
      'Accept': 'application/json',
      'Content-Type': 'application/json',
      'x-quant-owner-id': this.ownerId,
      ...(this.apiKey ? { 'Authorization': `Bearer ${this.apiKey}` } : {}),
      ...(options.headers || {}),
    };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await fetch(url.toString(), {
        method: options.method ?? 'GET',
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
      });

      if (!response.ok) {
        let errBody: { error?: string; message?: string; code?: string } = {};
        try {
          errBody = await response.json();
        } catch {
          // ignore json parse error
        }
        const message = errBody.message || errBody.error || `HTTP ${response.status} ${response.statusText}`;
        throw new Error(message);
      }

      if (response.status === 204) {
        return undefined as T;
      }

      return (await response.json()) as T;
    } finally {
      clearTimeout(timer);
    }
  }

  // ==========================================================================
  // Health & System
  // ==========================================================================

  async checkHealth(): Promise<{ status: string; version: string; moxConnected?: boolean }> {
    return this.request<{ status: string; version: string; moxConnected?: boolean }>('/health');
  }

  // ==========================================================================
  // Accounts
  // ==========================================================================

  async getAccounts(ownerId?: string): Promise<Account[]> {
    const res = await this.request<{ accounts: Account[] }>('/v1/accounts', {
      params: ownerId ? { ownerId } : undefined,
    });
    return res.accounts ?? [];
  }

  async createAccount(input: AccountCreateInput, ownerId?: string): Promise<Account> {
    const res = await this.request<{ account: Account }>('/v1/accounts', {
      method: 'POST',
      body: {
        ownerId: ownerId ?? this.ownerId,
        ...input,
      },
    });
    return res.account;
  }

  async syncAccount(accountId: string, ownerId?: string): Promise<{ syncedCount: number; errors?: string[] }> {
    return this.request<{ syncedCount: number; errors?: string[] }>(`/v1/accounts/${accountId}/sync`, {
      method: 'POST',
      body: { ownerId: ownerId ?? this.ownerId },
    });
  }

  async deleteAccount(accountId: string, ownerId?: string): Promise<void> {
    await this.request<void>(`/v1/accounts/${accountId}`, {
      method: 'DELETE',
      params: ownerId ? { ownerId } : undefined,
    });
  }

  // ==========================================================================
  // Threads & Mailbox
  // ==========================================================================

  async getThreads(filters: ThreadQueryFilters = {}): Promise<Thread[]> {
    const params: Record<string, string | number | boolean | undefined> = {
      ownerId: filters.ownerId ?? this.ownerId,
      accountId: filters.accountId,
      folder: filters.folder,
      category: filters.category,
      focus: filters.focus,
      q: filters.q,
      unreadOnly: filters.unreadOnly,
      flaggedOnly: filters.flaggedOnly,
      limit: filters.limit ?? 50,
      offset: filters.offset ?? 0,
    };

    const res = await this.request<{ threads: Thread[] }>('/v1/mail/threads', { params });
    return res.threads ?? [];
  }

  async getThread(threadId: string, ownerId?: string): Promise<{ thread: Thread; messages: Message[] }> {
    return this.request<{ thread: Thread; messages: Message[] }>(`/v1/mail/threads/${threadId}`, {
      params: ownerId ? { ownerId } : undefined,
    });
  }

  async updateThread(threadId: string, patch: ThreadPatch, ownerId?: string): Promise<Thread> {
    const res = await this.request<{ thread: Thread }>(`/v1/mail/threads/${threadId}`, {
      method: 'PATCH',
      body: {
        ownerId: ownerId ?? this.ownerId,
        ...patch,
      },
    });
    return res.thread;
  }

  async snoozeThread(threadId: string, snoozeUntilIso: string, ownerId?: string): Promise<Thread> {
    const res = await this.request<{ thread: Thread }>(`/v1/mail/threads/${threadId}/snooze`, {
      method: 'POST',
      body: {
        ownerId: ownerId ?? this.ownerId,
        snoozeUntil: snoozeUntilIso,
      },
    });
    return res.thread;
  }

  async setThreadCategory(
    threadId: string,
    category: Category,
    overrideSender?: boolean,
    ownerId?: string
  ): Promise<Thread> {
    const res = await this.request<{ thread: Thread }>(`/v1/mail/threads/${threadId}/category`, {
      method: 'PATCH',
      body: {
        ownerId: ownerId ?? this.ownerId,
        category,
        overrideSender: !!overrideSender,
      },
    });
    return res.thread;
  }

  // ==========================================================================
  // Drafts & Sending
  // ==========================================================================

  async getDrafts(ownerId?: string): Promise<Draft[]> {
    const res = await this.request<{ drafts: Draft[] }>('/v1/mail/drafts', {
      params: ownerId ? { ownerId } : undefined,
    });
    return res.drafts ?? [];
  }

  async saveDraft(draft: DraftSaveInput, ownerId?: string): Promise<Draft> {
    const res = await this.request<{ draft: Draft }>('/v1/mail/drafts', {
      method: 'POST',
      body: {
        ownerId: ownerId ?? this.ownerId,
        ...draft,
      },
    });
    return res.draft;
  }

  async deleteDraft(draftId: string, ownerId?: string): Promise<void> {
    await this.request<void>(`/v1/mail/drafts/${draftId}`, {
      method: 'DELETE',
      params: ownerId ? { ownerId } : undefined,
    });
  }

  async sendEmail(input: SendEmailInput, ownerId?: string): Promise<SendEmailResponse> {
    return this.request<SendEmailResponse>('/v1/mail/send', {
      method: 'POST',
      body: {
        ownerId: ownerId ?? this.ownerId,
        ...input,
      },
    });
  }

  // ==========================================================================
  // AI Assist
  // ==========================================================================

  async aiAssist(req: AiAssistRequest, ownerId?: string): Promise<AiAssistResponse> {
    return this.request<AiAssistResponse>('/v1/mail/ai/assist', {
      method: 'POST',
      body: {
        ownerId: ownerId ?? this.ownerId,
        ...req,
      },
    });
  }

  // ==========================================================================
  // Developer Portal (Resend-Compatible)
  // ==========================================================================

  async getApiKeys(ownerId?: string): Promise<ApiKey[]> {
    const res = await this.request<{ apiKeys: ApiKey[] }>('/v1/api-keys', {
      params: ownerId ? { ownerId } : undefined,
    });
    return res.apiKeys ?? [];
  }

  async createApiKey(input: CreateApiKeyInput, ownerId?: string): Promise<ApiKey> {
    const res = await this.request<{ apiKey: ApiKey }>('/v1/api-keys', {
      method: 'POST',
      body: {
        ownerId: ownerId ?? this.ownerId,
        ...input,
      },
    });
    return res.apiKey;
  }

  async revokeApiKey(keyId: string, ownerId?: string): Promise<void> {
    await this.request<void>(`/v1/api-keys/${keyId}`, {
      method: 'DELETE',
      params: ownerId ? { ownerId } : undefined,
    });
  }

  async getDomains(ownerId?: string): Promise<Domain[]> {
    const res = await this.request<{ domains: Domain[] }>('/v1/domains', {
      params: ownerId ? { ownerId } : undefined,
    });
    return res.domains ?? [];
  }

  async createDomain(name: string, ownerId?: string): Promise<Domain> {
    const res = await this.request<{ domain: Domain }>('/v1/domains', {
      method: 'POST',
      body: {
        ownerId: ownerId ?? this.ownerId,
        name,
      },
    });
    return res.domain;
  }

  async verifyDomain(domainId: string, ownerId?: string): Promise<Domain> {
    const res = await this.request<{ domain: Domain }>(`/v1/domains/${domainId}/verify`, {
      method: 'POST',
      body: { ownerId: ownerId ?? this.ownerId },
    });
    return res.domain;
  }

  async deleteDomain(domainId: string, ownerId?: string): Promise<void> {
    await this.request<void>(`/v1/domains/${domainId}`, {
      method: 'DELETE',
      params: ownerId ? { ownerId } : undefined,
    });
  }

  async checkDomainDns(domain: string): Promise<{ records: DomainDnsRecord[]; verified: boolean }> {
    return this.request<{ records: DomainDnsRecord[]; verified: boolean }>('/v1/domains/dns-check', {
      method: 'POST',
      body: { domain },
    });
  }

  async getWebhooks(ownerId?: string): Promise<Webhook[]> {
    const res = await this.request<{ webhooks: Webhook[] }>('/v1/webhooks', {
      params: ownerId ? { ownerId } : undefined,
    });
    return res.webhooks ?? [];
  }

  async createWebhook(url: string, events: string[], ownerId?: string): Promise<Webhook> {
    const res = await this.request<{ webhook: Webhook }>('/v1/webhooks', {
      method: 'POST',
      body: {
        ownerId: ownerId ?? this.ownerId,
        url,
        events,
      },
    });
    return res.webhook;
  }

  async deleteWebhook(webhookId: string, ownerId?: string): Promise<void> {
    await this.request<void>(`/v1/webhooks/${webhookId}`, {
      method: 'DELETE',
      params: ownerId ? { ownerId } : undefined,
    });
  }

  async getAnalytics(ownerId?: string): Promise<AnalyticsSummary> {
    const res = await this.request<{ analytics: AnalyticsSummary }>('/v1/analytics', {
      params: ownerId ? { ownerId } : undefined,
    });
    return res.analytics;
  }
}

export const apiClient = new ApiClient();
