import type { Category, Folder, FolderRole, Thread } from './schemas';

export type InboxTab = 'focused' | 'other' | 'all';

/** What the message list is showing. Drafts and scheduled mail are not threads, so they live elsewhere. */
export type ThreadView =
  | { kind: 'inbox'; accountId: string | null; tab: InboxTab }
  | { kind: 'folder'; folderId: string }
  | { kind: 'label'; labelId: string }
  | { kind: 'category'; category: Category }
  | { kind: 'starred' }
  | { kind: 'snoozed' }
  | { kind: 'sent' }
  | { kind: 'all' };

export type FolderMap = ReadonlyMap<string, Folder>;

export function hasRole(thread: Thread, role: FolderRole, folders: FolderMap): boolean {
  return thread.folderIds.some((id) => folders.get(id)?.role === role);
}

/** Every message is in the trash or marked as spam, so only those two folders show it. */
export function isDiscarded(thread: Thread, folders: FolderMap): boolean {
  return thread.folderIds.every((id) => {
    const role = folders.get(id)?.role;
    return role === 'trash' || role === 'spam';
  });
}

export function isInInbox(thread: Thread, folders: FolderMap): boolean {
  return thread.snoozedUntil === null && hasRole(thread, 'inbox', folders);
}

function matches(thread: Thread, view: ThreadView, folders: FolderMap): boolean {
  if (view.kind === 'folder') return thread.folderIds.includes(view.folderId);
  if (isDiscarded(thread, folders)) return false;
  switch (view.kind) {
    case 'inbox':
      return (
        isInInbox(thread, folders) &&
        (view.accountId === null || thread.accountId === view.accountId) &&
        (view.tab === 'all' || thread.focused === (view.tab === 'focused'))
      );
    case 'label':
      return thread.labelIds.includes(view.labelId);
    case 'category':
      return thread.category === view.category && isInInbox(thread, folders);
    case 'starred':
      return thread.starred;
    case 'snoozed':
      return thread.snoozedUntil !== null;
    case 'sent':
      return hasRole(thread, 'sent', folders);
    case 'all':
      return true;
  }
}

export function sortTime(thread: Thread): number {
  return Math.max(thread.lastMessageAt, thread.resurfacedAt ?? 0);
}

export function threadsInView(threads: readonly Thread[], view: ThreadView, folders: FolderMap): Thread[] {
  const found = threads.filter((thread) => matches(thread, view, folders));
  return view.kind === 'snoozed'
    ? found.sort((a, b) => (a.snoozedUntil ?? 0) - (b.snoozedUntil ?? 0))
    : found.sort((a, b) => sortTime(b) - sortTime(a));
}
