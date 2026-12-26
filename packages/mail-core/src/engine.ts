import { z } from 'zod';
import {
  changesBetween,
  editMessages,
  editThread,
  replayEdit,
  reverseEdit,
  revertMessage,
  revertThread,
  type ThreadAction,
} from './actions';
import {
  ChangeRejectedError,
  SignInNeededError,
  SyncExpiredError,
  UnreachableError,
  type MailAdapter,
} from './adapters/types';
import { newId } from './id';
import { Outbox } from './outbox';
import {
  OutgoingMessageSchema,
  type Account,
  type Attachment,
  type Folder,
  type Label,
  type Message,
  type OutboxItem,
  type SyncPage,
  type Thread,
} from './schemas';
import {
  COLLECTION_NAMES,
  type CollectionName,
  type Collections,
  type MailStore,
  type StoredTypes,
} from './store/types';
import { htmlToText } from './text';
import { buildThread, byDate, conversationIdOf, inItsThread, siblingIds } from './threads';

export type ChangeKind = CollectionName | 'settings' | 'sync';

export interface EngineChange {
  kinds: ReadonlySet<ChangeKind>;
  /** Threads that were added, edited or removed. */
  threadIds: readonly string[];
  /** New unread mail in an inbox, worth a notification. */
  arrived: readonly Message[];
  /** Everything was read again and nothing new happened, so other tabs don't need to hear about it. */
  reloaded: boolean;
  /** Why the provider didn't accept an edit. By now, the edit has been taken back here as well. */
  refused: string | null;
}

export interface SyncState {
  status: 'idle' | 'syncing' | 'failed';
  error: string | null;
  /** The provider refused the stored sign-in, so trying again won't help. */
  needsSignIn: boolean;
}

export interface Conversation {
  messages: Message[];
  /** Messages of the same conversation that are in the trash or in spam. */
  hidden: Message[];
}

/** What `ingest` accepts. An adapter always sends a whole page. */
export type News = Pick<SyncPage, 'messages'> & Partial<SyncPage>;

const ProgressSchema = z.object({
  cursor: z.string().nullable(),
  /** When the account was first synced. */
  since: z.number(),
  /** Everything is being fetched again because the provider forgot the cursor. */
  rebuilding: z.boolean(),
});
type Progress = z.infer<typeof ProgressSchema>;

export interface EngineOptions {
  store: MailStore;
  adapterFor(account: Account): MailAdapter;
  now?: () => number;
}

export type Undo = () => Promise<void>;

/** Whole conversations, with the threads their messages are in. */
interface Snapshot {
  threads: ReadonlyMap<string, Thread>;
  messages: readonly Message[];
}

/** Collections the UI edits directly. Threads and messages go through `act` and `sync` instead. */
export type EditableName = 'accounts' | 'tasks' | 'events' | 'notes' | 'drafts' | 'snippets' | 'blobs';

/** After this many tries a change is taken back, so one bad edit can't block an account for good. */
const MAX_ATTEMPTS = 10;

function groupByThread(messages: readonly Message[]): Map<string, Message[]> {
  const groups = new Map<string, Message[]>();
  for (const message of messages) {
    const group = groups.get(message.threadId);
    if (group) group.push(message);
    else groups.set(message.threadId, [message]);
  }
  return groups;
}

const IDLE: SyncState = { status: 'idle', error: null, needsSignIn: false };

function isSameList(a: readonly { id: string }[], b: readonly { id: string }[]): boolean {
  const text = (items: readonly { id: string }[]) =>
    JSON.stringify([...items].sort((x, y) => (x.id < y.id ? -1 : 1)));
  return text(a) === text(b);
}

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : 'Something went wrong.');

/**
 * Everything the app does with mail goes through here. Edits are saved locally first and sent to the provider
 * afterwards, so the UI never waits for the network. Thread rows stay in memory, message bodies don't.
 */
export class MailEngine {
  readonly store: MailStore;
  readonly outbox: Outbox;
  readonly #options: EngineOptions;
  readonly #now: () => number;
  // These two are replaced instead of edited, so a new reference always means new contents.
  #accounts: ReadonlyMap<string, Account> = new Map();
  #folders: ReadonlyMap<string, Folder> = new Map();
  readonly #threads = new Map<string, Thread>();
  readonly #adapters = new Map<string, MailAdapter>();
  readonly #syncStates = new Map<string, SyncState>();
  readonly #flushes = new Map<string, Promise<void>>();
  readonly #turns = new Map<string, Promise<unknown>>();
  /** Messages that were renumbered since the app started, old id to new id. Undo needs them. */
  readonly #newIds = new Map<string, string>();
  readonly #listeners = new Set<(change: EngineChange) => void>();
  #threadList: readonly Thread[] = [];
  #lastEdit: Promise<unknown> = Promise.resolve();
  #cleaning: Promise<void> = Promise.resolve();
  #lastStamp = 0;

  private constructor(options: EngineOptions) {
    this.#options = options;
    this.store = options.store;
    this.#now = options.now ?? Date.now;
    this.outbox = new Outbox({
      items: options.store.outbox,
      deliver: (item) => this.#deliver(item),
      now: this.#now,
      onChange: () => this.#emit(['outbox']),
    });
  }

  static async open(options: EngineOptions): Promise<MailEngine> {
    const engine = new MailEngine(options);
    const leftovers = await engine.#read();
    // The app was closed while an account was being removed.
    if (leftovers.length > 0) engine.#cleanUp(leftovers);
    return engine;
  }

  /** Reads everything again, for example after another tab changed it. */
  reload(): Promise<void> {
    return this.#exclusive(async () => void (await this.#read()));
  }

  /** Returns the threads of accounts that no longer exist. Nobody else gets to see them. */
  async #read(): Promise<Thread[]> {
    const [accounts, folders, threads] = await Promise.all([
      this.store.accounts.all(),
      this.store.folders.all(),
      this.store.threads.all(),
    ]);
    this.#accounts = new Map(accounts.map((account) => [account.id, account]));
    const isKnown = ({ accountId }: { accountId: string }) => this.#accounts.has(accountId);
    this.#folders = new Map(folders.filter(isKnown).map((folder) => [folder.id, folder]));
    this.#threadList = threads.filter(isKnown);
    this.#threads.clear();
    for (const thread of this.#threadList) this.#threads.set(thread.id, thread);
    for (const byAccount of [this.#adapters, this.#syncStates, this.#turns]) {
      for (const id of byAccount.keys()) if (!this.#accounts.has(id)) byAccount.delete(id);
    }
    this.#emit([...COLLECTION_NAMES, 'settings'], { reloaded: true });
    return threads.filter((thread) => !isKnown(thread));
  }

  subscribe(listener: (change: EngineChange) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** The same array until a thread changes, so it is safe to memoize on. */
  get threads(): readonly Thread[] {
    return this.#threadList;
  }

  get accounts(): ReadonlyMap<string, Account> {
    return this.#accounts;
  }

  get folders(): ReadonlyMap<string, Folder> {
    return this.#folders;
  }

  thread(id: string): Thread | undefined {
    return this.#threads.get(id);
  }

  async conversation(threadId: string): Promise<Conversation> {
    const ids = threadId === conversationIdOf(threadId) ? siblingIds(threadId) : [threadId];
    const all = byDate(await this.store.messagesInThreads(ids));
    const isShown = (message: Message) => message.threadId === threadId;
    return { messages: all.filter(isShown), hidden: all.filter((message) => !isShown(message)) };
  }

  async messages(threadId: string): Promise<Message[]> {
    return (await this.conversation(threadId)).messages;
  }

  syncState(accountId: string): SyncState {
    return this.#syncStates.get(accountId) ?? IDLE;
  }

  attachment(message: Message, attachment: Attachment): Promise<string> {
    return this.#adapter(message.accountId).fetchAttachment(message.id, attachment);
  }

  /** Applies an action to threads, or only to some of their messages, and returns the function that takes it back. */
  act(threadIds: readonly string[], action: ThreadAction, messageIds?: readonly string[]): Promise<Undo> {
    return this.#exclusive(async () => {
      const chosen = new Set(threadIds.filter((id) => this.#threads.has(id)));
      const some = messageIds && new Set(messageIds.map((id) => this.#currentId(id)));
      const before = await this.#wholeConversations(chosen);
      const edited = new Map<string, Message>();
      for (const [threadId, own] of groupByThread(before.messages)) {
        const thread = before.threads.get(threadId);
        if (!thread || !chosen.has(threadId)) continue;
        const affected = byDate(some ? own.filter(({ id }) => some.has(id)) : own);
        const account = this.#account(thread.accountId);
        for (const message of editMessages(affected, action, account, this.#folders)) {
          edited.set(message.id, inItsThread(message, this.#folders));
        }
      }
      const messages = before.messages.map((message) => edited.get(message.id) ?? message);
      const threads = this.#buildThreads(before, messages, (id) => {
        const thread = before.threads.get(id);
        return thread && chosen.has(id) ? editThread(thread, action) : thread;
      });
      await this.#commit(before, messages, threads);
      return () => this.#undo(before, { threads, messages });
    });
  }

  /** Takes back what an action did. Mail that has arrived since stays, and so does everything done since. */
  #undo(before: Snapshot, after: Snapshot): Promise<void> {
    return this.#exclusive(async () => {
      const byCurrentId = ({ messages }: Snapshot) =>
        new Map(messages.map((message) => [this.#currentId(message.id), message]));
      const [old, edited] = [byCurrentId(before), byCurrentId(after)];
      const current = await this.#wholeConversations(before.threads.keys());
      const messages = current.messages.map((message) => {
        const [was, became] = [old.get(message.id), edited.get(message.id)];
        return was && became ? inItsThread(revertMessage(message, was, became), this.#folders) : message;
      });
      const threads = this.#buildThreads(current, messages, (id) => {
        const [was, became, now] = [before.threads.get(id), after.threads.get(id), current.threads.get(id)];
        if (!was || !now) return now ?? was;
        if (became) return revertThread(now, was, became);
        // The action had ended this thread, and a reply has started it again. The user's sorting still counts.
        const { category, focused, sortedBy } = was;
        return now.sortedBy === 'rules' ? { ...now, category, focused, sortedBy } : now;
      });
      await this.#commit(current, messages, threads);
    });
  }

  /** Reads everything that belongs to the same conversations as these threads. */
  async #wholeConversations(threadIds: Iterable<string>): Promise<Snapshot> {
    const ids = [...new Set([...threadIds].flatMap(siblingIds))];
    const threads = ids.flatMap((id) => this.#threads.get(id) ?? []);
    const messages = await this.store.messagesInThreads(ids);
    return {
      threads: new Map(threads.map((thread) => [thread.id, thread])),
      messages: messages.filter(({ accountId }) => this.#accounts.has(accountId)),
    };
  }

  /**
   * Builds the threads that messages are in now. `stateOf` returns what no provider knows about a thread: how it is
   * sorted, and whether it is snoozed. One that comes into being is sorted like the one its messages were in before.
   */
  #buildThreads(
    before: Snapshot,
    messages: readonly Message[],
    stateOf: (threadId: string) => Thread | undefined,
  ): ReadonlyMap<string, Thread> {
    const oldPlaces = new Map(before.messages.map(({ id, threadId }) => [id, threadId]));
    const threads = [...groupByThread(messages)].map(([id, own]) => {
      const oldPlace = own.map((message) => oldPlaces.get(message.id)).find((place) => place !== undefined);
      const origin = oldPlace === undefined ? undefined : stateOf(oldPlace);
      const previous = stateOf(id) ?? (origin && { ...origin, snoozedUntil: null, resurfacedAt: null });
      const accountId = own[0]?.accountId ?? '';
      return [id, buildThread(own, this.#account(accountId).email, previous)] as const;
    });
    return new Map(threads);
  }

  async #commit(
    before: Snapshot,
    messages: readonly Message[],
    threads: ReadonlyMap<string, Thread>,
  ): Promise<void> {
    const accountIds = new Set([...threads.values()].map((thread) => thread.accountId));
    const pending = [...accountIds].flatMap((accountId) => {
      const own = (message: Message) => message.accountId === accountId;
      const changes = changesBetween(before.messages.filter(own), messages.filter(own), this.#folders);
      return changes.map((change) => ({
        id: newId(),
        accountId,
        change,
        createdAt: this.#nextStamp(),
        attempts: 0,
      }));
    });
    const touched = new Set(pending.flatMap(({ change }) => change.messageIds));
    // A folder can have become the trash since these were stored, and then they are in another thread now.
    const oldPlaces = new Map(before.messages.map(({ id, threadId }) => [id, threadId]));
    const isChanged = ({ id, threadId }: Message) => touched.has(id) || oldPlaces.get(id) !== threadId;
    await this.store.messages.put(messages.filter(isChanged));
    await this.store.pending.put(pending);
    const threadIds = await this.#replaceThreads(before, threads);
    this.#emit(['threads', 'messages'], { threadIds });
    // Failures stay in `pending` and are tried again on the next sync, which reports them.
    for (const accountId of accountIds) void this.#flush(accountId).catch(() => undefined);
  }

  /** Stores the threads that conversations have now in place of the old ones. Returns the ids of both. */
  async #replaceThreads(before: Snapshot, threads: ReadonlyMap<string, Thread>): Promise<string[]> {
    const gone = [...before.threads.keys()].filter((id) => !threads.has(id));
    await this.#saveThreads([...threads.values()], gone);
    return [...threads.keys(), ...gone];
  }

  async save<Name extends EditableName>(name: Name, items: readonly StoredTypes[Name][]): Promise<void> {
    if (name === 'accounts') return this.#saveAccounts(items as readonly Account[]);
    const collections: Collections = this.store;
    await collections[name].put(items);
    this.#emit([name]);
  }

  /** Edits one item in a single step, so that nothing another tab saves is lost. Returns it as it was before. */
  async change<Name extends 'tasks' | 'events' | 'notes'>(
    name: Name,
    id: string,
    edit: (item: StoredTypes[Name]) => StoredTypes[Name] | null,
  ): Promise<StoredTypes[Name] | undefined> {
    const collections: Collections = this.store;
    const before = await collections[name].change(id, edit);
    this.#emit([name]);
    return before;
  }

  #saveAccounts(accounts: readonly Account[]): Promise<void> {
    return this.#exclusive(async () => {
      // An account that comes back must not run into its own removal.
      await this.#cleaning;
      await this.store.accounts.put(accounts);
      const saved = accounts.map((account) => [account.id, account] as const);
      this.#accounts = new Map([...this.#accounts, ...saved]);
      this.#emit(['accounts']);
    });
  }

  async remove(name: Exclude<EditableName, 'accounts'>, ids: readonly string[]): Promise<void> {
    await this.store[name].remove(ids);
    this.#emit([name]);
  }

  /**
   * Deletes the local copy of these accounts. Mail on the provider's side is not touched. The accounts themselves
   * go first, so the screen doesn't wait for thousands of messages, and so `open` can tell what is left over if the
   * app is closed before the end.
   */
  async removeAccounts(accountIds: readonly string[]): Promise<void> {
    await this.#exclusive(async () => {
      await this.store.accounts.remove(accountIds);
      this.#cleanUp(await this.#read());
    });
    await this.#cleaning;
  }

  /**
   * Deletes files that belong to no draft and no waiting message. They stay when a draft is deleted or a file is
   * taken out of it, because both can be undone. Only run this while no other tab is open.
   */
  async removeLostFiles(): Promise<void> {
    const ids = await this.store.blobs.ids();
    if (ids.length === 0) return;
    const waiting = (await this.store.outbox.all()).map(({ draft }) => draft);
    const drafts = [...(await this.store.drafts.all()), ...waiting];
    const used = new Set(drafts.flatMap(({ attachments }) => attachments.map(({ id }) => id)));
    await this.store.blobs.remove(ids.filter((id) => !used.has(id)));
  }

  /** Runs beside everything else, since nobody can see this mail anymore. If it fails, the next start tries again. */
  #cleanUp(leftovers: readonly Thread[]): void {
    this.#cleaning = this.#cleaning.then(() => this.#deleteLeftovers(leftovers)).catch(() => undefined);
  }

  /** Deletes everything that accounts have left behind. The threads go last, because they lead to the messages. */
  async #deleteLeftovers(threads: readonly Thread[]): Promise<void> {
    const threadIds = threads.map(({ id }) => id);
    // An account that comes back has to load its old mail again.
    for (const id of new Set(threads.map(({ accountId }) => accountId))) {
      await this.store.setSetting(progressKey(id), null);
    }
    for (const name of ['folders', 'labels', 'drafts', 'pending', 'outbox'] as const) {
      const items = await this.store[name].all();
      // Another tab may have just added an account. That is saved before anything in it, so it has to be read last.
      const accounts = new Set((await this.store.accounts.all()).map(({ id }) => id));
      const accountIdOf = (item: (typeof items)[number]) =>
        'draft' in item ? item.draft.accountId : item.accountId;
      const orphans = items.filter((item) => !accounts.has(accountIdOf(item)));
      await this.store[name].remove(orphans.map(({ id }) => id));
    }
    this.#emit(COLLECTION_NAMES, { threadIds });
    // In small steps, so that other reads and edits get through in between.
    for (let start = 0; start < threadIds.length; start += 500) {
      const some = threadIds.slice(start, start + 500);
      await this.store.removeMessagesInThreads(some);
      await this.store.threads.remove(some);
    }
  }

  async getSetting(key: string): Promise<unknown> {
    return this.store.getSetting(key);
  }

  async setSetting(key: string, value: unknown): Promise<void> {
    await this.store.setSetting(key, value);
    this.#emit(['settings']);
  }

  /** Sends waiting edits, then pulls everything that is new. Problems end up in `syncState`. */
  async sync(accountId: string): Promise<void> {
    if (!this.#accounts.has(accountId) || this.syncState(accountId).status === 'syncing') return;
    const adapter = this.#adapter(accountId);
    // The last problem stands until this attempt has worked, or it would blink away every minute.
    this.#setSyncState(accountId, { ...this.syncState(accountId), status: 'syncing' });
    let result = IDLE;
    try {
      // An edit the provider won't take is no reason to stop fetching mail.
      const [flushed] = await Promise.allSettled([this.#flush(accountId)]);
      await this.#pull(accountId, adapter);
      if (flushed.status === 'rejected') throw flushed.reason;
    } catch (error) {
      const needsSignIn = error instanceof SignInNeededError;
      result = { status: 'failed', error: reasonOf(error), needsSignIn };
    }
    if (this.#isInUse(accountId, adapter)) this.#setSyncState(accountId, result);
  }

  /** False once the account was removed, also when it has been added again since. */
  #isInUse(accountId: string, adapter: MailAdapter): boolean {
    return this.#adapters.get(accountId) === adapter;
  }

  async #pull(accountId: string, adapter: MailAdapter): Promise<void> {
    const key = progressKey(accountId);
    const saved = ProgressSchema.safeParse(await this.store.getSetting(key)).data;
    const since = saved?.since ?? this.#now();
    let rebuilding = saved?.rebuilding ?? false;
    // What a rebuild has seen is not saved, so one that was cut short starts over.
    let cursor = saved && !rebuilding ? saved.cursor : null;
    const seen = new Set<string>();
    let hasRestarted = false;

    for (;;) {
      const page = await this.#inTurn(accountId, async () => {
        try {
          const news = await adapter.sync(cursor);
          await this.ingest(accountId, news, { since });
          return news;
        } catch (error) {
          if (error instanceof SyncExpiredError && cursor !== null && !hasRestarted) return null;
          throw error;
        }
      });
      if (!page) {
        hasRestarted = true;
        cursor = null;
        rebuilding = true;
        seen.clear();
        continue;
      }
      ({ cursor } = page);
      if (rebuilding) {
        for (const { id } of page.messages) seen.add(id);
        if (!page.more) await this.#forgetUnseen(accountId, seen);
        rebuilding = page.more;
      }
      if (!this.#isInUse(accountId, adapter)) return;
      await this.store.setSetting(key, { cursor, since, rebuilding } satisfies Progress);
      if (!page.more) return;
    }
  }

  /** Removes what the provider no longer has, once everything has been fetched again. */
  async #forgetUnseen(accountId: string, seen: ReadonlySet<string>): Promise<void> {
    const threadIds = this.#threadList.filter((thread) => thread.accountId === accountId).map(({ id }) => id);
    const removed: { id: string; folderId: null }[] = [];
    for (let start = 0; start < threadIds.length; start += 200) {
      for (const { id } of await this.store.messagesInThreads(threadIds.slice(start, start + 200))) {
        if (!seen.has(id)) removed.push({ id, folderId: null });
      }
    }
    await this.ingest(accountId, { messages: [], removed });
  }

  /** Stores news from a provider and rebuilds the threads it touches. Mail from before `since` isn't announced. */
  ingest(accountId: string, news: News, { since = 0 } = {}): Promise<void> {
    return this.#exclusive(async () => {
      const account = this.#account(accountId);
      const kinds = new Set<ChangeKind>();
      const removed = new Map((news.removed ?? []).map(({ id, folderId }) => [id, folderId]));
      /** Their folder may have become the trash, for example, and then they belong in another thread. */
      const recast: string[] = [];
      if (news.folders) {
        const displaced = await this.#replaceFolders(accountId, news.folders);
        if (displaced) kinds.add('folders');
        for (const { id, folderId } of displaced ?? []) {
          if (this.#folders.has(folderId)) recast.push(id);
          else removed.set(id, folderId);
        }
      }
      if (news.labels && (await this.#replaceLabels(accountId, news.labels))) kinds.add('labels');

      const waiting = (await this.store.pending.all())
        .filter((item) => item.accountId === accountId)
        .sort((a, b) => a.createdAt - b.createdAt);
      /** The provider hasn't heard about the waiting edits, so its copy is behind ours. */
      const catchUp = (message: Message) => {
        const ours = waiting.reduce(
          (copy, { change }) => replayEdit(copy, change, account, this.#folders),
          message,
        );
        return inItsThread(ours, this.#folders);
      };
      const fresh = news.messages.map(catchUp);

      const edits = news.edits ?? [];
      const affected = new Set([
        ...removed.keys(),
        ...recast,
        ...edits.flatMap(({ messageIds }) => messageIds),
      ]);
      for (const { id } of fresh) affected.delete(id);
      const stored = await this.#messagesWithIds(affected);
      const isGone = ({ id, folderId }: Message) => {
        const from = removed.get(id);
        return from === null || from === folderId;
      };
      const gone = stored.filter(isGone);
      const edited = stored
        .filter((message) => !isGone(message))
        .map((message) =>
          catchUp(edits.reduce((copy, edit) => replayEdit(copy, edit, account, this.#folders), message)),
        );

      const before = await this.#wholeConversations(
        [...fresh, ...edited, ...gone].map((one) => one.threadId),
      );
      const known = new Map(before.messages.map((message) => [message.id, message]));
      const arrived = fresh.filter(
        (message) =>
          !known.has(message.id) &&
          !message.read &&
          message.sentAt >= since &&
          this.#folders.get(message.folderId)?.role === 'inbox' &&
          message.from.email.toLowerCase() !== account.email.toLowerCase(),
      );
      const woken = new Set(arrived.map((message) => message.threadId));
      for (const message of [...fresh, ...edited]) known.set(message.id, message);
      for (const { id } of gone) known.delete(id);

      const threads = this.#buildThreads(before, [...known.values()], (id) => {
        const thread = before.threads.get(id);
        // A new reply ends the snooze, as it does in Gmail.
        return thread && woken.has(id) ? { ...thread, snoozedUntil: null } : thread;
      });
      await this.store.messages.put([...fresh, ...edited]);
      await this.store.messages.remove(gone.map(({ id }) => id));
      const threadIds = await this.#replaceThreads(before, threads);
      if (threadIds.length > 0) kinds.add('threads').add('messages');
      if (kinds.size > 0) this.#emit(kinds, { threadIds, arrived });
    });
  }

  /** Returns the messages whose folder is gone or has another role now, or null when the list is the one we have. */
  async #replaceFolders(accountId: string, folders: readonly Folder[]): Promise<Message[] | null> {
    const own = [...this.#folders.values()].filter((folder) => folder.accountId === accountId);
    if (isSameList(own, folders)) return null;
    const roles = new Map(folders.map(({ id, role }) => [id, role]));
    const changed = new Set(own.filter(({ id, role }) => roles.get(id) !== role).map(({ id }) => id));
    await this.store.folders.remove([...changed].filter((id) => !roles.has(id)));
    await this.store.folders.put(folders);
    const others = [...this.#folders.values()].filter((folder) => folder.accountId !== accountId);
    this.#folders = new Map([...others, ...folders].map((folder) => [folder.id, folder]));

    const threads = this.#threadList.filter(({ folderIds }) => folderIds.some((id) => changed.has(id)));
    const messages = await this.store.messagesInThreads(threads.map(({ id }) => id));
    return messages.filter(({ folderId }) => changed.has(folderId));
  }

  /** Returns whether anything changed. */
  async #replaceLabels(accountId: string, labels: readonly Label[]): Promise<boolean> {
    const own = (await this.store.labels.all()).filter((label) => label.accountId === accountId);
    if (isSameList(own, labels)) return false;
    const kept = new Set(labels.map(({ id }) => id));
    await this.store.labels.remove(own.map(({ id }) => id).filter((id) => !kept.has(id)));
    await this.store.labels.put(labels);
    return true;
  }

  async #messagesWithIds(ids: Iterable<string>): Promise<Message[]> {
    const found = await Promise.all([...ids].map((id) => this.store.messages.get(id)));
    return found.filter((message) => message !== undefined);
  }

  /** Call about once a second. Sends mail that is due and brings back snoozed threads. */
  async tick(): Promise<void> {
    await this.outbox.sendDue();
    const now = this.#now();
    const isDue = (thread: Thread) => thread.snoozedUntil !== null && thread.snoozedUntil <= now;
    if (!this.#threadList.some(isDue)) return;
    await this.#exclusive(async () => {
      const woken = this.#threadList
        .filter(isDue)
        .map((thread) => ({ ...thread, snoozedUntil: null, resurfacedAt: now }));
      await this.#saveThreads(woken, []);
      this.#emit(['threads'], { threadIds: woken.map((thread) => thread.id) });
    });
  }

  async #deliver(item: OutboxItem): Promise<void> {
    const { draft } = item;
    const html = draft.html + (draft.quote ?? '');
    const account = this.#accounts.get(draft.accountId);
    if (!account) throw new Error('The account this was written from has been removed.');
    // An image that was inserted and then deleted from the text is still in the list.
    const used = draft.attachments.filter(
      ({ contentId }) => contentId === null || html.includes(`cid:${contentId}`),
    );
    const attachments = await Promise.all(
      used.map(async ({ id, name, mimeType, contentId }) => {
        const blob = await this.store.blobs.get(id);
        if (!blob) throw new Error(`The file ${name} is missing. Attach it again.`);
        return { name, mimeType, contentId, base64: blob.base64 };
      }),
    );
    const outgoing = OutgoingMessageSchema.parse({
      id: item.id,
      from: { name: account.name, email: account.email },
      to: draft.to,
      cc: draft.cc,
      bcc: draft.bcc,
      subject: draft.subject,
      html,
      text: htmlToText(html),
      attachments,
      threadId: draft.threadId,
      inReplyTo: draft.inReplyTo,
      references: draft.references,
    });
    const sent = await this.#adapter(account.id).send(outgoing);
    try {
      await this.ingest(account.id, { messages: [sent] });
      await this.store.blobs.remove(draft.attachments.map((file) => file.id));
    } catch {
      // It has left, so this must not look like a failure. The next sync brings the copy.
    }
  }

  /** Sends the waiting edits one by one. While that is going on, every caller gets the same promise. */
  #flush(accountId: string): Promise<void> {
    const running = this.#flushes.get(accountId);
    if (running) return running;
    const sendAll = async () => {
      while (await this.#inTurn(accountId, () => this.#sendNextChange(accountId)));
    };
    const flush = sendAll().finally(() => this.#flushes.delete(accountId));
    this.#flushes.set(accountId, flush);
    return flush;
  }

  /** Returns false when nothing is waiting. */
  async #sendNextChange(accountId: string): Promise<boolean> {
    const waiting = (await this.store.pending.all()).filter((item) => item.accountId === accountId);
    const next = waiting.sort((a, b) => a.createdAt - b.createdAt)[0];
    if (!next) return false;
    try {
      await this.#renumber(await this.#adapter(accountId).apply(next.change));
      await this.store.pending.remove([next.id]);
    } catch (error) {
      if (error instanceof UnreachableError || error instanceof SignInNeededError) throw error;
      const attempts = next.attempts + 1;
      if (!(error instanceof ChangeRejectedError) && attempts < MAX_ATTEMPTS) {
        await this.store.pending.put([{ ...next, attempts }]);
        throw error;
      }
      // The provider kept its version, so ours has to follow.
      await this.store.pending.remove([next.id]);
      await this.ingest(accountId, { messages: [], edits: [reverseEdit(next.change)] });
      this.#emit([], { refused: reasonOf(error) });
    }
    return true;
  }

  /** Follows messages that got a new id from the provider. */
  #renumber(newIds: Readonly<Record<string, string>>): Promise<void> {
    if (Object.keys(newIds).length === 0) return Promise.resolve();
    return this.#exclusive(async () => {
      for (const [from, to] of Object.entries(newIds)) this.#newIds.set(from, to);
      const moved = await this.#messagesWithIds(Object.keys(newIds));
      await this.store.messages.put(
        moved.map((message) => ({ ...message, id: this.#currentId(message.id) })),
      );
      await this.store.messages.remove(moved.map(({ id }) => id));

      const waiting = (await this.store.pending.all()).filter(({ change }) =>
        change.messageIds.some((id) => id in newIds),
      );
      await this.store.pending.put(
        waiting.map((item) => ({
          ...item,
          change: { ...item.change, messageIds: item.change.messageIds.map((id) => this.#currentId(id)) },
        })),
      );
      this.#emit(['messages'], { threadIds: moved.flatMap(({ threadId }) => siblingIds(threadId)) });
    });
  }

  #currentId(id: string): string {
    const next = this.#newIds.get(id);
    return next === undefined ? id : this.#currentId(next);
  }

  /**
   * Lets an account read a page or send an edit, never both at once. A page that was read before an edit is then
   * always stored before the edit stops waiting, so `ingest` can put the edit back on top.
   */
  #inTurn<T>(accountId: string, job: () => Promise<T>): Promise<T> {
    const run = (this.#turns.get(accountId) ?? Promise.resolve()).then(job);
    this.#turns.set(
      accountId,
      run.catch(() => undefined),
    );
    return run;
  }

  /** Runs edits one after another, so two of them never work from the same old copy. */
  #exclusive<T>(job: () => Promise<T>): Promise<T> {
    const run = this.#lastEdit.then(job);
    this.#lastEdit = run.catch(() => undefined);
    return run;
  }

  async #saveThreads(threads: readonly Thread[], removedIds: readonly string[]): Promise<void> {
    await this.store.threads.put(threads);
    await this.store.threads.remove(removedIds);
    for (const thread of threads) this.#threads.set(thread.id, thread);
    for (const id of removedIds) this.#threads.delete(id);
    this.#threadList = [...this.#threads.values()];
  }

  #account(id: string): Account {
    const account = this.#accounts.get(id);
    if (!account) throw new Error(`Unknown account ${id}`);
    return account;
  }

  #adapter(accountId: string): MailAdapter {
    const existing = this.#adapters.get(accountId);
    if (existing) return existing;
    const adapter = this.#options.adapterFor(this.#account(accountId));
    this.#adapters.set(accountId, adapter);
    return adapter;
  }

  #nextStamp(): number {
    this.#lastStamp = Math.max(this.#now(), this.#lastStamp + 1);
    return this.#lastStamp;
  }

  #setSyncState(accountId: string, state: SyncState): void {
    this.#syncStates.set(accountId, state);
    this.#emit(['sync']);
  }

  #emit(kinds: Iterable<ChangeKind>, details: Partial<Omit<EngineChange, 'kinds'>> = {}): void {
    const nothing = { threadIds: [], arrived: [], reloaded: false, refused: null };
    const change: EngineChange = { ...nothing, ...details, kinds: new Set(kinds) };
    for (const listener of this.#listeners) listener(change);
  }
}

function progressKey(accountId: string): string {
  return `sync.${accountId}`;
}
