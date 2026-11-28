/**
 * QuantMail Mobile - Persistent & Offline Storage Abstraction
 * High-performance dual-tier storage combining fast in-memory caching with AsyncStorage persistence.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Account, Thread, Folder } from '../types';

export const STORAGE_KEYS = {
  ACCOUNTS: 'quantmail:accounts',
  ACTIVE_ACCOUNT_ID: 'quantmail:active_account_id',
  OFFLINE_THREADS_PREFIX: 'quantmail:threads:',
  CUSTOM_SERVER_URL: 'quantmail:custom_server_url',
  OFFLINE_DRAFTS: 'quantmail:drafts',
} as const;

export class StorageClient {
  private memoryCache: Map<string, string> = new Map();

  /**
   * Safely retrieves a raw string value from memory cache or AsyncStorage.
   */
  async getItem(key: string): Promise<string | null> {
    if (this.memoryCache.has(key)) {
      return this.memoryCache.get(key) ?? null;
    }

    try {
      const val = await AsyncStorage.getItem(key);
      if (val !== null) {
        this.memoryCache.set(key, val);
      }
      return val;
    } catch {
      return null;
    }
  }

  /**
   * Sets a raw string value into both in-memory cache and AsyncStorage.
   */
  async setItem(key: string, value: string): Promise<void> {
    this.memoryCache.set(key, value);
    try {
      await AsyncStorage.setItem(key, value);
    } catch {
      // In-memory fallback persists across app session
    }
  }

  /**
   * Removes a key from both in-memory cache and AsyncStorage.
   */
  async removeItem(key: string): Promise<void> {
    this.memoryCache.delete(key);
    try {
      await AsyncStorage.removeItem(key);
    } catch {
      // Fallback
    }
  }

  /**
   * Retrieves all cached Accounts.
   */
  async getAccounts(): Promise<Account[]> {
    const raw = await this.getItem(STORAGE_KEYS.ACCOUNTS);
    if (!raw) return [];
    try {
      return JSON.parse(raw) as Account[];
    } catch {
      return [];
    }
  }

  /**
   * Saves updated Accounts to storage.
   */
  async saveAccounts(accounts: Account[]): Promise<void> {
    await this.setItem(STORAGE_KEYS.ACCOUNTS, JSON.stringify(accounts));
  }

  /**
   * Retrieves the currently active account ID.
   */
  async getActiveAccountId(): Promise<string | null> {
    return this.getItem(STORAGE_KEYS.ACTIVE_ACCOUNT_ID);
  }

  /**
   * Updates the active account ID.
   */
  async setActiveAccountId(accountId: string | null): Promise<void> {
    if (accountId === null) {
      await this.removeItem(STORAGE_KEYS.ACTIVE_ACCOUNT_ID);
    } else {
      await this.setItem(STORAGE_KEYS.ACTIVE_ACCOUNT_ID, accountId);
    }
  }

  /**
   * Retrieves cached offline threads for a given folder.
   */
  async getOfflineThreads(folder: Folder = 'INBOX'): Promise<Thread[]> {
    const key = `${STORAGE_KEYS.OFFLINE_THREADS_PREFIX}${folder}`;
    const raw = await this.getItem(key);
    if (!raw) return [];
    try {
      return JSON.parse(raw) as Thread[];
    } catch {
      return [];
    }
  }

  /**
   * Persists threads for offline browsing.
   */
  async saveOfflineThreads(threads: Thread[], folder: Folder = 'INBOX'): Promise<void> {
    const key = `${STORAGE_KEYS.OFFLINE_THREADS_PREFIX}${folder}`;
    await this.setItem(key, JSON.stringify(threads));
  }

  /**
   * Retrieves custom server URL override (e.g. self-hosted Mox instance or tunnel).
   */
  async getCustomServerUrl(): Promise<string | null> {
    return this.getItem(STORAGE_KEYS.CUSTOM_SERVER_URL);
  }

  /**
   * Sets custom server URL override.
   */
  async setCustomServerUrl(url: string | null): Promise<void> {
    if (url === null || url.trim() === '') {
      await this.removeItem(STORAGE_KEYS.CUSTOM_SERVER_URL);
    } else {
      await this.setItem(STORAGE_KEYS.CUSTOM_SERVER_URL, url.trim());
    }
  }

  /**
   * Clears all cached data in storage.
   */
  async clearAll(): Promise<void> {
    this.memoryCache.clear();
    try {
      await AsyncStorage.clear();
    } catch {
      // Ignored
    }
  }
}

export const storage = new StorageClient();
