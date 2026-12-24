import type { Account, Category, Folder, FolderRole, MailChange, Message, Thread } from './schemas';
import type { FolderMap } from './views';

/** A folder, or a role that every account resolves to its own folder. */
export type MoveTarget = { folderId: string } | { role: Exclude<FolderRole, 'custom'> };

export type ThreadAction =
  | { type: 'read'; read: boolean }
  | { type: 'star'; starred: boolean }
  | { type: 'label'; labelId: string; on: boolean }
  | { type: 'move'; to: MoveTarget }
  | { type: 'snooze'; until: number | null }
  | { type: 'sort'; category: Category; focused: boolean; by: 'ai' | 'user' };

export function folderWithRole(folders: FolderMap, accountId: string, role: FolderRole): Folder {
  for (const folder of folders.values()) {
    if (folder.accountId === accountId && folder.role === role) return folder;
  }
  throw new Error(`Account ${accountId} has no ${role} folder`);
}

function moveMessage(message: Message, target: MoveTarget, account: Account, folders: FolderMap): Message {
  const { accountId } = message;
  const to =
    'role' in target ? folderWithRole(folders, accountId, target.role) : folders.get(target.folderId);
  if (!to || to.accountId !== accountId) throw new Error('That folder belongs to another account');
  if (to.role === 'trash' || to.role === 'spam') return { ...message, folderId: to.id };

  // Filing a conversation leaves your own replies in Sent, and puts them back there after a restore.
  const isMine = message.from.email.toLowerCase() === account.email.toLowerCase();
  return { ...message, folderId: isMine ? folderWithRole(folders, accountId, 'sent').id : to.id };
}

/** Applies an action to one thread's messages, given in date order. Actions on the thread itself change none. */
export function editMessages(
  messages: readonly Message[],
  action: ThreadAction,
  account: Account,
  folders: FolderMap,
): Message[] {
  switch (action.type) {
    case 'read':
      return messages.map((message) => ({ ...message, read: action.read }));
    case 'star':
      // Like Gmail: adding a star marks the latest message, removing it clears them all.
      return messages.map((message, index) => ({
        ...message,
        starred: action.starred && (message.starred || index === messages.length - 1),
      }));
    case 'label':
      return messages.map((message) => {
        const others = message.labelIds.filter((id) => id !== action.labelId);
        return { ...message, labelIds: action.on ? [...others, action.labelId] : others };
      });
    case 'move':
      return messages.map((message) => moveMessage(message, action.to, account, folders));
    case 'snooze':
    case 'sort':
      return [...messages];
  }
}

export function editThread(thread: Thread, action: ThreadAction): Thread {
  switch (action.type) {
    case 'snooze':
      return { ...thread, snoozedUntil: action.until, resurfacedAt: null };
    case 'sort':
      return { ...thread, category: action.category, focused: action.focused, sortedBy: action.by };
    case 'move':
      return { ...thread, snoozedUntil: null };
    default:
      return thread;
  }
}

/** Lists what the provider has to change to get from `before` to `after`. Swap the arguments to undo it. */
export function changesBetween(
  before: readonly Message[],
  after: readonly Message[],
  folders: FolderMap,
): MailChange[] {
  const previous = new Map(before.map((message) => [message.id, message]));
  const grouped = new Map<string, MailChange>();
  const add = (key: string, change: MailChange, id: string) => {
    const existing = grouped.get(key) ?? change;
    existing.messageIds.push(id);
    grouped.set(key, existing);
  };

  for (const message of after) {
    const old = previous.get(message.id);
    if (!old) continue;
    const { id, read, starred } = message;
    if (old.read !== read) add(`read:${read}`, { type: 'read', messageIds: [], read }, id);
    if (old.starred !== starred) add(`star:${starred}`, { type: 'star', messageIds: [], starred }, id);
    const from = folders.get(old.folderId);
    const to = folders.get(message.folderId);
    if (from && to && from.id !== to.id) {
      add(`move:${from.id}:${to.id}`, { type: 'move', messageIds: [], from, to }, id);
    }
    for (const labelId of new Set([...old.labelIds, ...message.labelIds])) {
      const on = message.labelIds.includes(labelId);
      if (on !== old.labelIds.includes(labelId)) {
        add(`label:${labelId}:${on}`, { type: 'label', messageIds: [], labelId, on }, id);
      }
    }
  }
  return [...grouped.values()];
}
