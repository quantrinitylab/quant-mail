import type { MoveFolder } from './api-mail';

const MOVE_FOLDERS: readonly MoveFolder[] = ['INBOX', 'ARCHIVE', 'TRASH', 'SPAM'];

/** True when `folder` is one a thread can be moved back into. */
export function isMoveFolder(folder: string | null | undefined): folder is MoveFolder {
  return typeof folder === 'string' && (MOVE_FOLDERS as readonly string[]).includes(folder);
}

/** Maps any mail folder to the move target the API accepts. */
export function moveTargetFor(folder: string): MoveFolder {
  return isMoveFolder(folder) ? folder : 'INBOX';
}

/**
 * Folder an Undo should move the thread back to, or null when Undo
 * makes no sense (no move, same folder, or a folder the API cannot target).
 */
export function undoFolderFor(previous: string | null | undefined, target: MoveFolder | null): MoveFolder | null {
  if (!target || !isMoveFolder(previous) || previous === target) return null;
  return previous;
}

/**
 * Groups thread ids by the folder Undo must return them to.
 * Ids whose move cannot be undone are left out.
 */
export function undoGroupsFor(
  previousById: ReadonlyMap<string, string | null | undefined>,
  target: MoveFolder,
): Map<MoveFolder, string[]> {
  const groups = new Map<MoveFolder, string[]>();
  for (const [threadId, previous] of previousById) {
    const folder = undoFolderFor(previous, target);
    if (!folder) continue;
    const list = groups.get(folder);
    if (list) list.push(threadId);
    else groups.set(folder, [threadId]);
  }
  return groups;
}

/** Splits a delete request into permanent deletes (already in Trash) and moves to Trash. */
export function splitDelete(
  ids: readonly string[],
  folderById: ReadonlyMap<string, string | null | undefined>,
): { permanent: string[]; toTrash: string[] } {
  const permanent: string[] = [];
  const toTrash: string[] = [];
  for (const threadId of ids) {
    if (folderById.get(threadId) === 'TRASH') permanent.push(threadId);
    else toTrash.push(threadId);
  }
  return { permanent, toTrash };
}
