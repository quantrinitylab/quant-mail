import { describe, expect, it } from 'vitest';
import { isMoveFolder, moveTargetFor, splitDelete, undoFolderFor, undoGroupsFor } from './mail-undo';

describe('mail-undo', () => {
  it('recognises folders the move API accepts', () => {
    expect(isMoveFolder('INBOX')).toBe(true);
    expect(isMoveFolder('SPAM')).toBe(true);
    expect(isMoveFolder('SENT')).toBe(false);
    expect(isMoveFolder(undefined)).toBe(false);
  });

  it('maps non-movable folders to INBOX', () => {
    expect(moveTargetFor('ARCHIVE')).toBe('ARCHIVE');
    expect(moveTargetFor('DRAFTS')).toBe('INBOX');
  });

  it('offers undo only for a real move from a movable folder', () => {
    expect(undoFolderFor('INBOX', 'ARCHIVE')).toBe('INBOX');
    expect(undoFolderFor('TRASH', 'INBOX')).toBe('TRASH');
    expect(undoFolderFor('INBOX', 'INBOX')).toBeNull();
    expect(undoFolderFor('SENT', 'TRASH')).toBeNull();
    expect(undoFolderFor(undefined, 'TRASH')).toBeNull();
    expect(undoFolderFor('INBOX', null)).toBeNull();
  });

  it('groups batch undo by original folder', () => {
    const previous = new Map<string, string>([
      ['a', 'INBOX'],
      ['b', 'SPAM'],
      ['c', 'INBOX'],
      ['d', 'ARCHIVE'],
      ['e', 'SENT'],
    ]);
    const groups = undoGroupsFor(previous, 'ARCHIVE');
    expect(groups.get('INBOX')).toEqual(['a', 'c']);
    expect(groups.get('SPAM')).toEqual(['b']);
    expect(groups.has('ARCHIVE')).toBe(false);
    expect([...groups.values()].flat()).not.toContain('e');
  });

  it('splits delete into permanent and move-to-trash', () => {
    const folders = new Map<string, string>([
      ['a', 'TRASH'],
      ['b', 'INBOX'],
    ]);
    expect(splitDelete(['a', 'b', 'missing'], folders)).toEqual({ permanent: ['a'], toTrash: ['b', 'missing'] });
  });
});
