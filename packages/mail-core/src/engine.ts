import { z } from 'zod';
import { changesBetween, editMessages, editThread, type ThreadAction } from './actions';
import { ChangeRejectedError, type MailAdapter, type SyncPage } from './adapters/types';
import { newId } from './id';
import { Outbox } from './outbox';
import {
  OutgoingMessageSchema,
  type Account,
  type Attachment,
  type Folder,
  type Message,
  type OutboxItem,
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
import { buildThread, byDate } from './threads';

export type ChangeKind = CollectionName | 'settings' | 'sync';

export interface EngineChange {
  kinds: ReadonlySet<ChangeKind>;
  /** Threads that were added, edited or removed. */
  threadIds: readonly string[];
  /** New unread mail in an inbox, worth a notification. */
  arrived: readonly Message[];
  /** Everything was read again and nothing new happened, so other tabs don't need to hear about it. */
  reloaded: boolean;
}

export interface SyncState {
  status: 'idle' | 'syncing' | 'failed';
  error: string | null;
}

export interface EngineOptions {
  store: MailStore;
  adapterFor(account: Account): MailAdapter;
  now?: () => number;
}

export type Undo = () => Promise<void>;

/** Collections the UI edits directly. Threads and messages go through `act` and `sync` instead. */
export type EditableName = 'accounts' | 'tasks' | 'events' | 'drafts' | 'snippets' | 'blobs';

/** After this many tries a change is dropped, so one bad edit can't block an account for good. */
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

const IDLE: SyncState = { status: 'idle', error: null };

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
  readonly #flushing = new Set<string>();
  readonly #listeners = new Set<(change: EngineChange) => void>();
  #threadList: readonly Thread[] = [];
  #lastEdit: Promise<unknown> = Promise.resolve();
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
    await engine.#read();
    await engine.outbox.recover();
    return engine;
  }

  /** Reads everything again, for example after another tab changed it. */
  reload(): Promise<void> {
    return this.#exclusive(() => this.#read());
  }

  async #read(): Promise<void> {
    const [accounts, folders, threads] = await Promise.all([
      this.store.accounts.all(),
      this.store.folders.all(),
      this.store.threads.all(),
    ]);
    this.#accounts = new Map(accounts.map((account) => [account.id, account]));
    this.#folders = new Map(folders.map((folder) => [folder.id, folder]));
    this.#threads.clear();
    for (const thread of threads) this.#threads.set(thread.id, thread);
    this.#threadList = threads;
    this.#emit([...COLLECTION_NAMES, 'settings'], [], [], true);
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

  async messages(threadId: string): Promise<Message[]> {
    return byDate(await this.store.messagesInThreads([threadId]));
  }

  syncState(accountId: string): SyncState {
    return this.#syncStates.get(accountId) ?? IDLE;
  }

  attachment(message: Message, attachment: Attachment): Promise<string> {
    return this.#adapter(message.accountId).fetchAttachment(message, attachment);
  }

  /** Applies an action to whole threads and returns the function that takes it back. */
  act(threadIds: readonly string[], action: ThreadAction): Promise<Undo> {
    return this.#exclusive(async () => {
      const oldThreads = threadIds.flatMap((id) => this.#threads.get(id) ?? []);
      const before = await this.store.messagesInThreads(oldThreads.map((thread) => thread.id));
      const groups = groupByThread(before);
      const after: Message[] = [];
      const threads = oldThreads.map((thread) => {
        const account = this.#account(thread.accountId);
        const edited = editMessages(byDate(groups.get(thread.id) ?? []), action, account, this.#folders);
        after.push(...edited);
        return buildThread(edited, account.email, editThread(thread, action));
      });
      await this.#commit(before, after, threads);
      return () => this.#undo(before, oldThreads);
    });
  }

  /** Puts messages back as they were. Mail that arrived in the meantime stays. */
  #undo(before: readonly Message[], oldThreads: readonly Thread[]): Promise<void> {
    return this.#exclusive(async () => {
      const old = new Map(before.map((message) => [message.id, message]));
      const current = await this.store.messagesInThreads(oldThreads.map((thread) => thread.id));
      const restored = current.map((message) => old.get(message.id) ?? message);
      const groups = groupByThread(restored);
      const threads = oldThreads.flatMap((thread) => {
        const messages = groups.get(thread.id);
        return messages ? buildThread(messages, this.#account(thread.accountId).email, thread) : [];
      });
      await this.#commit(current, restored, threads);
    });
  }

  async #commit(
    before: readonly Message[],
    after: readonly Message[],
    threads: readonly Thread[],
  ): Promise<void> {
    const accountIds = new Set(threads.map((thread) => thread.accountId));
    const pending = [...accountIds].flatMap((accountId) => {
      const own = (message: Message) => message.accountId === accountId;
      return changesBetween(before.filter(own), after.filter(own), this.#folders).map((change) => ({
        id: newId(),
        accountId,
        change,
        createdAt: this.#nextStamp(),
        attempts: 0,
      }));
    });
    const touched = new Set(pending.flatMap(({ change }) => change.messageIds));
    await this.store.messages.put(after.filter((message) => touched.has(message.id)));
    await this.store.pending.put(pending);
    await this.#saveThreads(threads, []);
    this.#emit(
      ['threads', 'messages'],
      threads.map((thread) => thread.id),
    );
    // Failures stay in `pending` and are tried again on the next sync, which reports them.
    for (const accountId of accountIds) void this.#flush(accountId).catch(() => undefined);
  }

  async save<Name extends EditableName>(name: Name, items: readonly StoredTypes[Name][]): Promise<void> {
    const collections: Collections = this.store;
    await collections[name].put(items);
    if (name === 'accounts') {
      const saved = (items as readonly Account[]).map((account) => [account.id, account] as const);
      this.#accounts = new Map([...this.#accounts, ...saved]);
    }
    this.#emit([name]);
  }

  async remove(name: Exclude<EditableName, 'accounts'>, ids: readonly string[]): Promise<void> {
    await this.store[name].remove(ids);
    this.#emit([name]);
  }

  /** Deletes the account's local copy. Mail on the provider's side is not touched. */
  removeAccount(accountId: string): Promise<void> {
    return this.#exclusive(async () => {
      const own = (item: { accountId: string }) => item.accountId === accountId;
      const ids = (items: readonly { id: string; accountId: string }[]) =>
        items.filter(own).map((item) => item.id);
      const threadIds = ids(this.#threadList);
      const messages = await this.store.messagesInThreads(threadIds);
      const outbox = (await this.store.outbox.all()).filter((item) => own(item.draft));
      await this.store.messages.remove(messages.map((message) => message.id));
      await this.store.labels.remove(ids(await this.store.labels.all()));
      await this.store.pending.remove(ids(await this.store.pending.all()));
      await this.store.drafts.remove(ids(await this.store.drafts.all()));
      await this.store.outbox.remove(outbox.map((item) => item.id));
      await this.store.folders.remove(ids([...this.#folders.values()]));
      await this.store.accounts.remove([accountId]);
      await this.store.setSetting(cursorKey(accountId), null);
      await this.#saveThreads([], threadIds);
      this.#adapters.delete(accountId);
      this.#syncStates.delete(accountId);
      await this.#read();
    });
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
    if (this.syncState(accountId).status === 'syncing') return;
    this.#setSyncState(accountId, { status: 'syncing', error: null });
    try {
      await this.#flush(accountId);
      const adapter = this.#adapter(accountId);
      let cursor =
        z
          .string()
          .nullish()
          .parse(await this.store.getSetting(cursorKey(accountId))) ?? null;
      const firstSync = cursor === null;
      let more = true;
      while (more) {
        const page = await adapter.sync(cursor);
        await this.ingest(accountId, page, { quiet: firstSync });
        ({ cursor, more } = page);
        await this.store.setSetting(cursorKey(accountId), cursor);
      }
      this.#setSyncState(accountId, { status: 'idle', error: null });
    } catch (error) {
      this.#setSyncState(accountId, { status: 'failed', error: reasonOf(error) });
    }
  }

  /** Stores mail from a provider and rebuilds the threads it touches. */
  ingest(
    accountId: string,
    page: Pick<SyncPage, 'messages' | 'removedMessageIds' | 'folders' | 'labels'>,
    { quiet = false } = {},
  ): Promise<void> {
    return this.#exclusive(async () => {
      const account = this.#account(accountId);
      const kinds = new Set<ChangeKind>(['threads', 'messages']);
      if (page.folders) {
        const gone = [...this.#folders.values()].filter(
          (folder) => folder.accountId === accountId && !page.folders?.some(({ id }) => id === folder.id),
        );
        await this.store.folders.remove(gone.map((folder) => folder.id));
        await this.store.folders.put(page.folders);
        const kept = [...this.#folders.values()].filter((folder) => folder.accountId !== accountId);
        this.#folders = new Map([...kept, ...page.folders].map((folder) => [folder.id, folder]));
        kinds.add('folders');
      }
      if (page.labels) {
        const gone = (await this.store.labels.all()).filter(
          (label) => label.accountId === accountId && !page.labels?.some(({ id }) => id === label.id),
        );
        await this.store.labels.remove(gone.map((label) => label.id));
        await this.store.labels.put(page.labels);
        kinds.add('labels');
      }

      const removed = await Promise.all(page.removedMessageIds.map((id) => this.store.messages.get(id)));
      const threadIds = [
        ...new Set(
          [...page.messages, ...removed.filter((message) => message !== undefined)].map((m) => m.threadId),
        ),
      ];
      const known = new Map(
        (await this.store.messagesInThreads(threadIds)).map((message) => [message.id, message]),
      );
      const arrived = page.messages.filter(
        (message) =>
          !known.has(message.id) &&
          !message.read &&
          this.#folders.get(message.folderId)?.role === 'inbox' &&
          message.from.email.toLowerCase() !== account.email.toLowerCase(),
      );
      const woken = new Set(arrived.map((message) => message.threadId));
      for (const message of page.messages) known.set(message.id, message);
      for (const id of page.removedMessageIds) known.delete(id);

      const groups = groupByThread([...known.values()]);
      const threads = [...groups].map(([id, messages]) => {
        const previous = this.#threads.get(id);
        // A new reply ends the snooze, as it does in Gmail.
        return buildThread(
          messages,
          account.email,
          previous && woken.has(id) ? { ...previous, snoozedUntil: null } : previous,
        );
      });
      await this.store.messages.put(page.messages);
      await this.store.messages.remove(page.removedMessageIds);
      await this.#saveThreads(
        threads,
        threadIds.filter((id) => !groups.has(id)),
      );
      this.#emit(kinds, threadIds, quiet ? [] : arrived);
    });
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
      this.#emit(
        ['threads'],
        woken.map((thread) => thread.id),
      );
    });
  }

  async #deliver(item: OutboxItem): Promise<void> {
    const { draft } = item;
    const html = draft.html + (draft.quote ?? '');
    const account = this.#accounts.get(draft.accountId);
    if (!account) throw new Error('The account this was written from has been removed.');
    const original = draft.replyToMessageId
      ? await this.store.messages.get(draft.replyToMessageId)
      : undefined;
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
      inReplyTo: original?.messageId ?? null,
      references: original
        ? [...original.references, ...(original.messageId ? [original.messageId] : [])]
        : [],
    });
    const sent = await this.#adapter(account.id).send(outgoing);
    await this.ingest(account.id, { messages: [sent], removedMessageIds: [] });
    await this.store.blobs.remove(draft.attachments.map((file) => file.id));
  }

  async #flush(accountId: string): Promise<void> {
    if (this.#flushing.has(accountId)) return;
    this.#flushing.add(accountId);
    try {
      for (;;) {
        const waiting = (await this.store.pending.all()).filter((item) => item.accountId === accountId);
        const next = waiting.sort((a, b) => a.createdAt - b.createdAt)[0];
        if (!next) return;
        try {
          await this.#adapter(accountId).apply(next.change);
        } catch (error) {
          const attempts = next.attempts + 1;
          if (!(error instanceof ChangeRejectedError) && attempts < MAX_ATTEMPTS) {
            await this.store.pending.put([{ ...next, attempts }]);
            throw error;
          }
        }
        await this.store.pending.remove([next.id]);
      }
    } finally {
      this.#flushing.delete(accountId);
    }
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

  #emit(
    kinds: Iterable<ChangeKind>,
    threadIds: readonly string[] = [],
    arrived: readonly Message[] = [],
    reloaded = false,
  ): void {
    const change: EngineChange = { kinds: new Set(kinds), threadIds, arrived, reloaded };
    for (const listener of this.#listeners) listener(change);
  }
}

function cursorKey(accountId: string): string {
  return `sync.cursor.${accountId}`;
}
