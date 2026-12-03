/**
 * QuantMail Mobile - Files API (contract: Files API in qm-engines-contract.md).
 * Files are the attachments found across the user's mail.
 */

import { apiClient } from './api-client';
import { AuthedImageSource } from './api-people';

export type FileKind = 'image' | 'pdf' | 'document' | 'spreadsheet' | 'presentation' | 'archive' | 'other';

export interface FileItem {
  id: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  kind: FileKind;
  threadId: string;
  messageId: string;
  subject: string;
  from: { name?: string; address: string };
  date: string;
  direction: 'received' | 'sent';
  hasContent: boolean;
}

export interface FileQuery {
  q?: string;
  kind?: FileKind;
  direction?: 'received' | 'sent';
  sort?: 'date' | 'name' | 'size';
  order?: 'asc' | 'desc';
  limit?: number;
  offset?: number;
}

export async function listFiles(query: FileQuery = {}): Promise<{ files: FileItem[]; total: number }> {
  const res = await apiClient.call<{ files?: FileItem[]; total?: number }>('/v1/files', {
    params: {
      q: query.q?.trim() || undefined,
      kind: query.kind,
      direction: query.direction,
      sort: query.sort ?? 'date',
      order: query.order ?? (query.sort === 'name' ? 'asc' : 'desc'),
      limit: query.limit ?? 50,
      offset: query.offset ?? 0,
    },
  });
  const files = res?.files ?? [];
  return { files, total: typeof res?.total === 'number' ? res.total : files.length };
}

export async function getFile(id: string): Promise<FileItem> {
  const res = await apiClient.call<{ file: FileItem }>(`/v1/files/${encodeURIComponent(id)}`);
  return res.file;
}

/** Image source for the file bytes, with the session token so `<Image>` can fetch it. */
export async function fileContentSource(id: string): Promise<AuthedImageSource> {
  const base = await apiClient.getBaseUrl();
  const token = await apiClient.getAuthToken();
  const url = new URL(`/v1/files/${encodeURIComponent(id)}/content`, base);
  return { uri: url.toString(), headers: token ? { Authorization: `Bearer ${token}` } : {} };
}
