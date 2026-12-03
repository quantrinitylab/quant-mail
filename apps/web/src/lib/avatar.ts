/**
 * Sender avatars shared by the message list and the reader, so one sender gets
 * the same initials and colour everywhere. Tones map to `.tone-N` classes in
 * styles/mail.css, which use theme variables only.
 */
export const AVATAR_TONES = 6;

function hashString(value: string): number {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) | 0;
  }
  return Math.abs(hash);
}

export function avatarTone(name: string): number {
  return hashString(name.trim().toLowerCase()) % AVATAR_TONES;
}

export function avatarInitials(name: string): string {
  const trimmed = name.trim();
  // A bare address ("alice@example.com") gets one letter from the local part, like Gmail/Outlook.
  if (/^[^\s@<>]+@[^\s@<>]+$/.test(trimmed)) {
    return trimmed.charAt(0).toUpperCase() || '?';
  }
  const words = trimmed
    .replace(/["'<>]/g, ' ')
    .split(/[\s._@-]+/)
    .filter(Boolean);
  if (words.length >= 2) {
    return `${words[0]?.charAt(0) ?? ''}${words[1]?.charAt(0) ?? ''}`.toUpperCase();
  }
  const token = words[0] ?? trimmed;
  return token.slice(0, 2).toUpperCase() || '?';
}
