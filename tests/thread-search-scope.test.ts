import { describe, expect, it } from 'vitest';
import { SmartInboxEngine, type MailFolder } from '../src/smart-inbox.js';

function setup(): SmartInboxEngine {
  const inbox = new SmartInboxEngine();
  const folders: MailFolder[] = ['INBOX', 'SENT', 'ARCHIVE', 'TRASH', 'SPAM'];
  folders.forEach((folder, index) => {
    inbox.ingestEmail({
      ownerId: 'u1',
      accountId: 'acc1',
      from: folder === 'SENT' ? 'me@quantmail.in' : `sender${index}@partner.com`,
      to: folder === 'SENT' ? 'carol@partner.com' : 'me@quantmail.in',
      folder,
      subject: `Budget review ${folder}`,
      body: 'Numbers for the budget review are attached.',
      messageId: `<scope-${folder}@test>`,
      date: new Date(Date.UTC(2026, 10, index + 1, 12)).toISOString(),
    });
  });
  return inbox;
}

const foldersOf = (threads: { folder: string }[]): string[] => threads.map((t) => t.folder).sort();

describe('thread search scope', () => {
  it('searches every folder when no folder filter is given', () => {
    const inbox = setup();
    const all = inbox.listThreads('u1', { q: 'budget review' });
    expect(foldersOf(all)).toEqual(['ARCHIVE', 'INBOX', 'SENT', 'SPAM', 'TRASH']);
  });

  it('leaves out excluded folders in both the list and the count', () => {
    const inbox = setup();
    const filters = { q: 'budget review', excludeFolders: ['TRASH', 'SPAM'] as MailFolder[] };
    const threads = inbox.listThreads('u1', filters);
    expect(foldersOf(threads)).toEqual(['ARCHIVE', 'INBOX', 'SENT']);
    expect(inbox.countThreads('u1', filters)).toBe(3);
  });

  it('keeps pagination consistent with the excluded folders', () => {
    const inbox = setup();
    const filters = { q: 'budget review', excludeFolders: ['TRASH', 'SPAM'] as MailFolder[] };
    const first = inbox.listThreads('u1', { ...filters, limit: 2, offset: 0 });
    const second = inbox.listThreads('u1', { ...filters, limit: 2, offset: 2 });
    expect(first).toHaveLength(2);
    expect(second).toHaveLength(1);
    expect(foldersOf([...first, ...second])).toEqual(['ARCHIVE', 'INBOX', 'SENT']);
  });

  it('still honours a folder filter', () => {
    const inbox = setup();
    const sent = inbox.listThreads('u1', { q: 'budget review', folder: 'SENT' });
    expect(foldersOf(sent)).toEqual(['SENT']);
  });
});
