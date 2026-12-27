import type {
  Account,
  CalendarEvent,
  Draft,
  Folder,
  Label,
  Message,
  Note,
  OutboxItem,
  PendingChange,
  Snippet,
  StoredBlob,
  Task,
  Thread,
} from '../schemas';

export interface StoredTypes {
  accounts: Account;
  folders: Folder;
  labels: Label;
  threads: Thread;
  messages: Message;
  tasks: Task;
  events: CalendarEvent;
  notes: Note;
  drafts: Draft;
  outbox: OutboxItem;
  snippets: Snippet;
  pending: PendingChange;
  blobs: StoredBlob;
}
export type CollectionName = keyof StoredTypes;

export const COLLECTION_NAMES = [
  'accounts',
  'folders',
  'labels',
  'threads',
  'messages',
  'tasks',
  'events',
  'notes',
  'drafts',
  'outbox',
  'snippets',
  'pending',
  'blobs',
] as const satisfies readonly CollectionName[];

export interface Collection<T extends { id: string }> {
  all(): Promise<T[]>;
  /** For collections whose items are too large to read them all. */
  ids(): Promise<string[]>;
  get(id: string): Promise<T | undefined>;
  /** Adds new items and replaces the ones that share an id. */
  put(items: readonly T[]): Promise<void>;
  /**
   * Edits one item in a single step, so that two tabs never both act on the same old copy. `edit` returns the new
   * item, the same one to leave it alone, or null to remove it. Resolves to the item as it was before.
   */
  change(id: string, edit: (item: T) => T | null): Promise<T | undefined>;
  remove(ids: readonly string[]): Promise<void>;
}

export type Collections = { readonly [Name in CollectionName]: Collection<StoredTypes[Name]> };

/** Local storage for one user. The browser and the Mac app each have an implementation. */
export interface MailStore extends Collections {
  messagesInThreads(threadIds: readonly string[]): Promise<Message[]>;
  /** Deletes messages without reading them first, which matters when there are thousands. */
  removeMessagesInThreads(threadIds: readonly string[]): Promise<void>;
  /** Settings are untyped here. Whoever reads one parses it with its schema. */
  getSetting(key: string): Promise<unknown>;
  setSetting(key: string, value: unknown): Promise<void>;
  /** Deletes everything, including settings. */
  clear(): Promise<void>;
}

export function buildCollections(create: (name: CollectionName) => Collection<{ id: string }>): Collections {
  return Object.fromEntries(COLLECTION_NAMES.map((name) => [name, create(name)])) as unknown as Collections;
}
