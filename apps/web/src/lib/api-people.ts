/**
 * People (saved contacts) API helpers. Owned by the web people/files workstream.
 * JSON calls go through `request` from lib/api.ts; photos and vCard export are binary
 * and need the bearer token, so they are fetched as blobs here.
 */
import { ApiError, apiBase, getSessionToken, request } from './api';

export type ContactEmailType = 'work' | 'home' | 'other';
export type ContactPhoneType = 'mobile' | 'work' | 'home' | 'other';
export type ContactAddressType = 'work' | 'home' | 'other';

export interface ContactEmail {
  type: ContactEmailType;
  address: string;
}

export interface ContactPhone {
  type: ContactPhoneType;
  number: string;
}

export interface ContactAddress {
  type: ContactAddressType;
  street?: string;
  city?: string;
  region?: string;
  postalCode?: string;
  country?: string;
}

export interface Contact {
  id: string;
  ownerId: string;
  displayName: string;
  givenName?: string;
  surname?: string;
  nickname?: string;
  company?: string;
  jobTitle?: string;
  department?: string;
  emails: ContactEmail[];
  phones: ContactPhone[];
  addresses: ContactAddress[];
  birthday?: string;
  website?: string;
  notes?: string;
  categories: string[];
  favorite: boolean;
  hasPhoto: boolean;
  initials: string;
  createdAt: string;
  updatedAt: string;
}

/** Writable contact fields. For PATCH, a cleared text field is sent as an empty string. */
export interface ContactInput {
  displayName?: string;
  givenName?: string;
  surname?: string;
  nickname?: string;
  company?: string;
  jobTitle?: string;
  department?: string;
  emails?: ContactEmail[];
  phones?: ContactPhone[];
  addresses?: ContactAddress[];
  birthday?: string;
  website?: string;
  notes?: string;
  categories?: string[];
  favorite?: boolean;
}

export const CATEGORY_COLORS = [
  'blue',
  'green',
  'orange',
  'red',
  'purple',
  'teal',
  'pink',
  'yellow',
  'gray',
] as const;
export type CategoryColor = (typeof CATEGORY_COLORS)[number];

export interface PeopleCategory {
  name: string;
  color: string;
  count: number;
}

export interface ContactSuggestion {
  name: string;
  email: string;
  count?: number;
  lastContactedAt?: string;
}

export type ContactSort = 'first' | 'last' | 'company';

export interface ListContactsParams {
  q?: string;
  favorite?: boolean;
  category?: string;
  sort?: ContactSort;
  limit?: number;
  cursor?: string;
}

export interface ContactsPage {
  contacts: Contact[];
  nextCursor?: string;
  total: number;
}

export const MAX_PHOTO_BYTES = 512 * 1024;
const PHOTO_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

/** Maps an API failure to text for an error state. */
export function peopleErrorMessage(cause: unknown): string {
  if (cause instanceof ApiError) {
    if (cause.status === 404 || cause.status === 501) {
      return 'This service is not available yet. Try again in a moment.';
    }
    if (cause.status === 0) return 'Cannot reach QuantMail. Check your connection.';
    return cause.message;
  }
  return cause instanceof Error ? cause.message : 'Something went wrong.';
}

function enc(value: string): string {
  return encodeURIComponent(value);
}

export async function listContacts(params: ListContactsParams = {}): Promise<ContactsPage> {
  const query = new URLSearchParams();
  if (params.q && params.q.trim()) query.set('q', params.q.trim());
  if (params.favorite) query.set('favorite', 'true');
  if (params.category) query.set('category', params.category);
  query.set('sort', params.sort ?? 'first');
  query.set('limit', String(params.limit ?? 50));
  if (params.cursor) query.set('cursor', params.cursor);
  const data = await request<Partial<ContactsPage>>(`/v1/people?${query.toString()}`);
  const contacts = data?.contacts ?? [];
  return { contacts, nextCursor: data?.nextCursor || undefined, total: data?.total ?? contacts.length };
}

export async function getContact(id: string): Promise<Contact> {
  const data = await request<{ contact: Contact }>(`/v1/people/${enc(id)}`);
  return data.contact;
}

export async function createContact(input: ContactInput): Promise<Contact> {
  const data = await request<{ contact: Contact }>('/v1/people', { method: 'POST', body: input });
  return data.contact;
}

export async function updateContact(id: string, patch: ContactInput): Promise<Contact> {
  const data = await request<{ contact: Contact }>(`/v1/people/${enc(id)}`, {
    method: 'PATCH',
    body: patch,
  });
  return data.contact;
}

export async function deleteContact(id: string): Promise<void> {
  await request<void>(`/v1/people/${enc(id)}`, { method: 'DELETE' });
}

export async function uploadContactPhoto(id: string, dataUrl: string): Promise<void> {
  await request<unknown>(`/v1/people/${enc(id)}/photo`, { method: 'PUT', body: { dataUrl } });
}

export async function deleteContactPhoto(id: string): Promise<void> {
  await request<void>(`/v1/people/${enc(id)}/photo`, { method: 'DELETE' });
}

export async function listCategories(): Promise<PeopleCategory[]> {
  const data = await request<{ categories?: PeopleCategory[] }>('/v1/people/categories');
  return data?.categories ?? [];
}

export async function createCategory(name: string, color: string): Promise<void> {
  await request<unknown>('/v1/people/categories', { method: 'POST', body: { name, color } });
}

export async function deleteCategory(name: string): Promise<void> {
  await request<void>(`/v1/people/categories/${enc(name)}`, { method: 'DELETE' });
}

export async function listSuggestions(q?: string, limit = 6): Promise<ContactSuggestion[]> {
  const query = new URLSearchParams({ limit: String(limit) });
  if (q && q.trim()) query.set('q', q.trim());
  const data = await request<{ suggestions?: ContactSuggestion[]; contacts?: ContactSuggestion[] }>(
    `/v1/people/suggestions?${query.toString()}`,
  );
  return data?.suggestions ?? data?.contacts ?? [];
}

export async function importVcf(vcf: string): Promise<{ imported: number; skipped: number }> {
  const data = await request<{ imported?: number; skipped?: number }>('/v1/people/import', {
    method: 'POST',
    body: { vcf },
  });
  return { imported: data?.imported ?? 0, skipped: data?.skipped ?? 0 };
}

async function fetchBlob(path: string): Promise<Blob> {
  const headers: Record<string, string> = {};
  const token = getSessionToken();
  if (token) headers['authorization'] = `Bearer ${token}`;
  let response: Response;
  try {
    response = await fetch(`${apiBase()}${path}`, { headers, cache: 'no-store' });
  } catch (cause) {
    throw new ApiError(cause instanceof Error ? cause.message : 'Network unreachable', 0, 'NETWORK_ERROR');
  }
  if (!response.ok) {
    let message = `Request failed with status ${response.status}`;
    let code = 'REQUEST_FAILED';
    try {
      const envelope = (await response.json()) as { error?: { code?: string; message?: string } };
      message = envelope.error?.message ?? message;
      code = envelope.error?.code ?? code;
    } catch {
      /* body was not JSON */
    }
    throw new ApiError(message, response.status, code);
  }
  return response.blob();
}

/** Fetches a contact photo with auth and returns an object URL (caller owns revocation). */
export async function fetchContactPhotoUrl(id: string): Promise<string> {
  const blob = await fetchBlob(`/v1/people/${enc(id)}/photo`);
  if (!blob.type.startsWith('image/')) throw new ApiError('Unexpected photo type', 415, 'BAD_PHOTO');
  return URL.createObjectURL(blob);
}

/** Downloads export.vcf for all contacts. */
export async function downloadContactsVcf(): Promise<void> {
  const blob = await fetchBlob('/v1/people/export.vcf');
  const url = URL.createObjectURL(new Blob([blob], { type: 'text/vcard' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'export.vcf';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** Validates an image file (png/jpeg/webp, <= 512 KiB) and returns a data URL. */
export function readPhotoDataUrl(file: File): Promise<string> {
  if (!PHOTO_TYPES.includes(file.type)) {
    return Promise.reject(new Error('Choose a PNG, JPEG or WebP image.'));
  }
  if (file.size > MAX_PHOTO_BYTES) {
    return Promise.reject(new Error('Photo must be 512 KB or smaller.'));
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read the image.'));
    };
    reader.onerror = () => reject(new Error('Could not read the image.'));
    reader.readAsDataURL(file);
  });
}

export function primaryEmail(contact: Pick<Contact, 'emails'>): string | undefined {
  return contact.emails.find((entry) => entry.address.trim())?.address;
}
