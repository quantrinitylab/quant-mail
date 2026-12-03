'use client';

/**
 * Contact avatar: authenticated photo (blob object URL) or tinted initials.
 * Photo URLs are cached per contact version and revoked when the module unmounts.
 */
import { useEffect, useState } from 'react';
import { avatarInitials, avatarTone } from '@/lib/avatar';
import { fetchContactPhotoUrl } from '@/lib/api-people';

const urlCache = new Map<string, string>();
const pending = new Map<string, Promise<string | null>>();
let generation = 0;

/** Revokes every cached photo URL. Called when the People module unmounts. */
export function clearPhotoCache(): void {
  generation += 1;
  for (const url of urlCache.values()) URL.revokeObjectURL(url);
  urlCache.clear();
  pending.clear();
}

function loadPhoto(id: string, version: string): Promise<string | null> {
  const key = `${id}:${version}`;
  const cached = urlCache.get(key);
  if (cached) return Promise.resolve(cached);
  const inFlight = pending.get(key);
  if (inFlight) return inFlight;
  const started = generation;
  const task = fetchContactPhotoUrl(id)
    .then((url) => {
      if (started !== generation) {
        URL.revokeObjectURL(url);
        return null;
      }
      for (const [otherKey, otherUrl] of urlCache) {
        if (otherKey.startsWith(`${id}:`) && otherKey !== key) {
          URL.revokeObjectURL(otherUrl);
          urlCache.delete(otherKey);
        }
      }
      urlCache.set(key, url);
      return url;
    })
    .catch(() => null)
    .finally(() => {
      pending.delete(key);
    });
  pending.set(key, task);
  return task;
}

export interface AvatarContact {
  id: string;
  hasPhoto: boolean;
  updatedAt: string;
  displayName: string;
  initials?: string;
}

function usePhotoUrl(contact: AvatarContact, enabled: boolean): string | null {
  const { id, hasPhoto, updatedAt } = contact;
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled || !hasPhoto) {
      setUrl(null);
      return;
    }
    let cancelled = false;
    void loadPhoto(id, updatedAt).then((next) => {
      if (!cancelled) setUrl(next);
    });
    return () => {
      cancelled = true;
    };
  }, [id, hasPhoto, updatedAt, enabled]);
  return url;
}

interface ContactAvatarProps {
  contact: AvatarContact;
  size?: 'sm' | 'md' | 'xl';
  /** undefined: use the contact's stored photo. null: no photo. string: show this image (data URL). */
  photoOverride?: string | null;
}

export default function ContactAvatar({ contact, size = 'md', photoOverride }: ContactAvatarProps) {
  const fetched = usePhotoUrl(contact, photoOverride === undefined);
  const src = photoOverride === undefined ? fetched : photoOverride;
  const label = contact.initials?.trim() || avatarInitials(contact.displayName);
  const tone = avatarTone(contact.displayName || contact.id);
  return (
    <span className={`qp-av qp-av-${size} tone-${tone}`} aria-hidden="true">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" draggable={false} />
      ) : (
        <span className="qp-av-initials">{label}</span>
      )}
    </span>
  );
}
