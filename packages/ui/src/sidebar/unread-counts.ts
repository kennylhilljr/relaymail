import { isInInbox, type FolderMap, type Thread } from '@relaymail/mail-core';

/** Unread conversations by place, using the keys that `placeOf` makes. */
export function countUnread(threads: readonly Thread[], folders: FolderMap): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  const add = (place: string) => counts.set(place, (counts.get(place) ?? 0) + 1);
  for (const thread of threads) {
    if (thread.unreadCount === 0) continue;
    if (isInInbox(thread, folders)) {
      add('inbox:all');
      add(`inbox:${thread.accountId}`);
      add(`category:${thread.category}`);
    }
    for (const id of thread.folderIds) add(`folder:${id}`);
  }
  return counts;
}
