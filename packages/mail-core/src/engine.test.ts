import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ChangeRejectedError,
  SignInNeededError,
  SyncExpiredError,
  UncertainError,
  UnreachableError,
  type MailAdapter,
} from './adapters/types';
import { createDemoAdapter, createDemoArrival } from './demo/demo-adapter';
import { createDemoMailbox } from './demo/mailbox';
import { MailEngine } from './engine';
import { INTERRUPTED_MESSAGE } from './outbox';
import type { Draft, Message, SyncPage } from './schemas';
import { openSqliteStore } from './store/sqlite-store';
import type { MailStore } from './store/types';
import { createMemoryDriver } from './testing';
import { threadsInView, type ThreadView } from './views';

const start = new Date(2026, 11, 24, 15).getTime();
const mailbox = createDemoMailbox({ now: start, threads: 60 });
const work = mailbox.accounts[0]!;
let clock = start;
let store: MailStore;
let engine: MailEngine;
let apply: MailAdapter['apply'];
/** Stands in for the demo provider's own sync when a test sets it. */
let sync: MailAdapter['sync'] | null;
/** What happens to a message instead of being sent. */
let offline: Error | null;
/** The ids of the messages that were handed to the provider. */
let sent: string[];

function open(): Promise<MailEngine> {
  return MailEngine.open({
    store,
    now: () => clock,
    adapterFor: (account) => {
      const demo = createDemoAdapter(account, { mailbox: () => mailbox, files: new Map() });
      return {
        ...demo,
        apply: (change) => apply(change),
        sync: (cursor) => (sync ?? demo.sync)(cursor),
        send: (message) => {
          if (offline) return Promise.reject(offline);
          sent.push(message.id);
          return demo.send(message);
        },
      };
    },
  });
}

beforeEach(async () => {
  clock = start;
  apply = vi.fn(() => Promise.resolve({}));
  sync = null;
  offline = null;
  sent = [];
  store = await openSqliteStore(createMemoryDriver());
  await store.accounts.put(mailbox.accounts);
  engine = await open();
  for (const account of mailbox.accounts) await engine.sync(account.id);
});

const subjects = (view: ThreadView) =>
  threadsInView(engine.threads, view, engine.folders).map((t) => t.subject);
const inbox: ThreadView = { kind: 'inbox', accountId: null, tab: 'all' };
const rowsIn = (role: string) =>
  threadsInView(engine.threads, { kind: 'folder', folderId: `demo-work/${role}` }, engine.folders);
const threadOf = (subject: string) => engine.threads.find((thread) => thread.subject === subject)!;
const budget = 'Q3 budget: where we landed';

function draftTo(email: string): Draft {
  return {
    ...mailbox.drafts[0]!,
    id: 'draft',
    to: [{ name: '', email }],
    html: '<p>Two numbers: 25 and 15.</p>',
  };
}

describe('threads', () => {
  it('archives the inbox messages, leaves my replies in Sent, and undoes both', async () => {
    const { id } = threadOf(budget);
    const undo = await engine.act([id], { type: 'move', to: { role: 'archive' } });
    expect(subjects(inbox)).not.toContain(budget);
    expect((await engine.messages(id)).map((message) => message.folderId)).toEqual([
      'demo-work/archive',
      'demo-work/sent',
      'demo-work/archive',
      'demo-work/archive',
    ]);

    await undo();
    expect(subjects(inbox)).toContain(budget);
  });

  it('takes back only what the action did', async () => {
    const { id } = threadOf(budget);
    const undoArchive = await engine.act([id], { type: 'move', to: { role: 'archive' } });
    await engine.act([id], { type: 'read', read: true });
    await undoArchive();
    expect(subjects(inbox)).toContain(budget);
    expect(threadOf(budget).unreadCount).toBe(0);

    const label = (await store.labels.all()).find(
      ({ id: labelId, accountId }) => accountId === work.id && !threadOf(budget).labelIds.includes(labelId),
    )!;
    const undoLabel = await engine.act([id], { type: 'label', labelId: label.id, on: true });
    const undoSnooze = await engine.act([id], { type: 'snooze', until: start + 60_000 });
    await engine.act([id], { type: 'move', to: { role: 'archive' } });
    await undoLabel();
    await undoSnooze();
    expect(subjects(inbox)).not.toContain(budget);
    expect(threadOf(budget).labelIds).not.toContain(label.id);
  });

  it('keeps a message that arrives between an action and its undo', async () => {
    const thread = threadOf(budget);
    const undo = await engine.act([thread.id], { type: 'read', read: true });
    const reply = { ...createDemoArrival(work, 0, clock), threadId: thread.id };
    await engine.ingest(work.id, { messages: [reply] });
    await undo();
    expect(threadOf(budget)).toMatchObject({ messageCount: thread.messageCount + 1, unreadCount: 2 });
  });

  it('restores a deleted conversation as it was, by undo or from the trash', async () => {
    await engine.act([threadOf(budget).id], {
      type: 'sort',
      category: 'receipt',
      focused: false,
      by: 'user',
    });
    const thread = threadOf(budget);
    const messages = await engine.messages(thread.id);
    const undo = await engine.act([thread.id], { type: 'move', to: { role: 'trash' } });
    expect(rowsIn('trash').map(({ subject }) => subject)).toContain(budget);
    await undo();
    expect(threadOf(budget)).toEqual(thread);

    await engine.act([thread.id], { type: 'move', to: { role: 'trash' } });
    await engine.act([threadOf(budget).id], { type: 'move', to: { role: 'inbox' } });
    expect(threadOf(budget)).toEqual(thread);
    expect(await engine.messages(thread.id)).toEqual(messages);
  });

  it('remembers how a deleted conversation was sorted when a reply comes in before the undo', async () => {
    const { id } = threadOf(budget);
    const sorting = { category: 'receipt', focused: false } as const;
    await engine.act([id], { type: 'sort', ...sorting, by: 'user' });
    const undo = await engine.act([id], { type: 'move', to: { role: 'trash' } });
    await engine.ingest(work.id, { messages: [{ ...createDemoArrival(work, 0, clock), threadId: id }] });
    await undo();
    expect(engine.thread(id)).toMatchObject({ ...sorting, sortedBy: 'user' });
  });

  describe('with a message in Spam that claims to belong to one', () => {
    const spam = (from = 'pay@evil.example'): Message => ({
      ...createDemoArrival(work, 0, clock),
      from: { name: '', email: from },
      threadId: threadOf(budget).id,
      folderId: 'demo-work/spam',
      read: false,
    });
    const folderOf = async ({ id }: Message) => (await store.messages.get(id))?.folderId;

    it('lists the two apart', async () => {
      const thread = threadOf(budget);
      await engine.ingest(work.id, { messages: [spam()] });
      expect(engine.thread(thread.id)).toEqual(thread);
      const row = rowsIn('spam').find(({ participants }) => participants[0]?.email === 'pay@evil.example');
      expect(row).toMatchObject({ messageCount: 1, unreadCount: 1, folderIds: ['demo-work/spam'] });
    });

    it('deletes one without the other', async () => {
      const { id } = threadOf(budget);
      const message = spam();
      await engine.ingest(work.id, { messages: [message] });
      const row = rowsIn('spam').find(({ participants }) => participants[0]?.email === 'pay@evil.example')!;
      const undo = await engine.act([row.id], { type: 'move', to: { role: 'trash' } });
      expect(subjects(inbox)).toContain(budget);
      expect(await folderOf(message)).toBe('demo-work/trash');
      await undo();
      expect(await folderOf(message)).toBe('demo-work/spam');

      const count = threadOf(budget).messageCount;
      await engine.act([id], { type: 'move', to: { role: 'trash' } });
      const deleted = rowsIn('trash').find(({ subject }) => subject === budget)!;
      expect(deleted.messageCount).toBe(count);
      expect(deleted.participants.map(({ email }) => email)).not.toContain('pay@evil.example');
      await engine.act([deleted.id], { type: 'move', to: { role: 'inbox' } });
      expect(await folderOf(message)).toBe('demo-work/spam');
    });

    it('lets it join when it is moved to the inbox, and leaves a snooze alone', async () => {
      const { id, messageCount } = threadOf(budget);
      const message = spam();
      await engine.ingest(work.id, { messages: [message] });
      await engine.act([id], { type: 'snooze', until: start + 60_000 });
      const { hidden } = await engine.conversation(id);
      expect(hidden.map((one) => one.id)).toEqual([message.id]);
      await engine.act([hidden[0]!.threadId], { type: 'move', to: { role: 'inbox' } }, [message.id]);
      expect(engine.thread(id)).toMatchObject({
        messageCount: messageCount + 1,
        snoozedUntil: start + 60_000,
      });
    });

    it('moves it to the inbox also when it was sent in my name', async () => {
      const message = { ...spam(work.email), to: [{ name: '', email: work.email }] };
      await engine.ingest(work.id, { messages: [message] });
      const { hidden } = await engine.conversation(threadOf(budget).id);
      await engine.act([hidden[0]!.threadId], { type: 'move', to: { role: 'inbox' } }, [message.id]);
      expect(await folderOf(message)).toBe('demo-work/inbox');
    });
  });

  it('hides a snoozed thread until it is due, then puts it on top', async () => {
    await engine.act([threadOf(budget).id], { type: 'snooze', until: start + 60_000 });
    expect(subjects(inbox)).not.toContain(budget);
    clock = start + 61_000;
    await engine.tick();
    expect(subjects(inbox)[0]).toBe(budget);
  });

  it('tells the provider about edits, and tries again after a failure', async () => {
    apply = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({});
    await engine.act([threadOf(budget).id], { type: 'star', starred: false });
    await vi.waitFor(async () => expect((await store.pending.all())[0]?.attempts).toBe(1));

    await engine.sync(work.id);
    expect(await store.pending.all()).toEqual([]);
    expect(apply).toHaveBeenLastCalledWith({
      type: 'star',
      starred: false,
      messageIds: [`${threadOf(budget).id}-0`],
    });
  });
});

describe('syncing', () => {
  const page = (news: Partial<SyncPage>): SyncPage => ({
    messages: [],
    removed: [],
    edits: [],
    cursor: 'next',
    more: false,
    ...news,
  });
  const latest = async (subject: string) => (await engine.messages(threadOf(subject).id)).at(-1)!;

  it('keeps an edit for as long as the provider is out of reach', async () => {
    apply = vi.fn().mockRejectedValue(new UnreachableError());
    await engine.act([threadOf(budget).id], { type: 'star', starred: false });
    for (let minute = 0; minute < 20; minute++) await engine.sync(work.id);
    expect(await store.pending.all()).toHaveLength(1);
  });

  it('takes an edit back when the provider refuses it, and says why', async () => {
    apply = vi.fn().mockRejectedValue(new ChangeRejectedError('This folder is read-only.'));
    const reasons: (string | null)[] = [];
    engine.subscribe(({ refused }) => reasons.push(refused));
    await engine.act([threadOf(budget).id], { type: 'move', to: { role: 'archive' } });
    await vi.waitFor(() => expect(subjects(inbox)).toContain(budget));
    await vi.waitFor(() => expect(reasons).toContain('This folder is read-only.'));
    expect(await store.pending.all()).toEqual([]);
  });

  it('fetches mail although an edit fails, and still reports the edit', async () => {
    const arrival = createDemoArrival(work, 0, clock);
    sync = () => Promise.resolve(page({ messages: [arrival] }));
    apply = vi.fn().mockRejectedValue(new Error('No such label'));
    await engine.act([threadOf(budget).id], { type: 'star', starred: false });
    await engine.sync(work.id);
    expect(subjects(inbox)).toContain(arrival.subject);
    expect(engine.syncState(work.id)).toMatchObject({ status: 'failed', error: 'No such label' });
  });

  it('keeps showing a problem while it tries again', async () => {
    sync = () => Promise.reject(new SignInNeededError('The password is wrong.'));
    await engine.sync(work.id);
    const again = engine.sync(work.id);
    expect(engine.syncState(work.id)).toEqual({
      status: 'syncing',
      error: 'The password is wrong.',
      needsSignIn: true,
    });
    await again;
    sync = () => Promise.resolve(page({}));
    await engine.sync(work.id);
    expect(engine.syncState(work.id)).toEqual({ status: 'idle', error: null, needsSignIn: false });
  });

  it('does not undo an edit that is made while a page is on its way', async () => {
    const { id } = threadOf(budget);
    const old = await engine.messages(id);
    let deliver = (_: SyncPage) => {};
    sync = vi.fn(() => new Promise<SyncPage>((resolve) => (deliver = resolve)));
    apply = () => new Promise(() => undefined);
    const syncing = engine.sync(work.id);
    await vi.waitFor(() => expect(sync).toHaveBeenCalled());
    await engine.act([id], { type: 'move', to: { role: 'archive' } });
    deliver(page({ messages: old }));
    await syncing;
    expect(subjects(inbox)).not.toContain(budget);
  });

  it('follows a message to its new id, also when the move is undone', async () => {
    const message = await latest(budget);
    const moved = `${message.id} moved`;
    apply = vi.fn(() => Promise.resolve({ [message.id]: moved }));
    const undo = await engine.act([message.threadId], { type: 'move', to: { role: 'archive' } });
    await vi.waitFor(async () => expect(await store.pending.all()).toEqual([]));
    await undo();
    expect(await latest(budget)).toEqual({ ...message, id: moved });
    await vi.waitFor(() =>
      expect(apply).toHaveBeenLastCalledWith(
        expect.objectContaining({ messageIds: expect.arrayContaining([moved]) as unknown }),
      ),
    );
  });

  it('applies what was done in another mail program', async () => {
    const { id, threadId } = await latest(budget);
    const edits: SyncPage['edits'] = [
      { type: 'read', messageIds: [id, 'never seen here'], read: false },
      { type: 'label', messageIds: [id], labelId: 'demo-work/label-urgent', on: true },
    ];
    sync = () => Promise.resolve(page({ edits }));
    await engine.sync(work.id);
    expect(engine.thread(threadId)).toMatchObject({
      unreadCount: 1,
      labelIds: expect.arrayContaining(['demo-work/label-urgent']) as unknown,
    });
  });

  it('takes messages out of their conversation when their folder becomes the trash', async () => {
    const { id } = threadOf(budget);
    await engine.act([id], { type: 'move', to: { role: 'archive' } });
    const folders = [...engine.folders.values()]
      .filter(({ accountId }) => accountId === work.id)
      .map((folder) => (folder.role === 'archive' ? { ...folder, role: 'trash' as const } : folder));
    sync = () => Promise.resolve(page({ folders }));
    await engine.sync(work.id);
    expect(engine.thread(id)).toMatchObject({ messageCount: 1, folderIds: ['demo-work/sent'] });
    expect((await engine.conversation(id)).hidden).toHaveLength(3);
  });

  it('ignores a removal from a folder the message has already left', async () => {
    const message = await latest(budget);
    const archived = { ...message, folderId: 'demo-work/archive' };
    const removal = { id: message.id, folderId: message.folderId };
    sync = (cursor) =>
      Promise.resolve(
        cursor === 'left'
          ? page({ removed: [removal] })
          : page({ messages: [archived], cursor: 'left', more: true }),
      );
    await engine.sync(work.id);
    expect(await latest(budget)).toEqual(archived);
  });

  it('starts over when the provider has forgotten the cursor, and drops what is gone', async () => {
    const first = await engine.messages(threadOf(budget).id);
    const second = await engine.messages(threadOf('Carrier API cutover plan').id);
    sync = vi.fn((cursor: string | null) => {
      if (cursor === null) return Promise.resolve(page({ messages: first, cursor: 'half', more: true }));
      if (cursor === 'half') return Promise.resolve(page({ messages: second }));
      return Promise.reject(new SyncExpiredError());
    });
    await engine.sync(work.id);
    const left = engine.threads.filter(({ accountId }) => accountId === work.id);
    expect(left.map(({ subject }) => subject).sort()).toEqual(['Carrier API cutover plan', budget]);
  });

  it('stops starting over when the provider keeps forgetting', async () => {
    sync = vi.fn((cursor: string | null) =>
      cursor === null
        ? Promise.resolve(page({ cursor: 'half', more: true }))
        : Promise.reject(new SyncExpiredError()),
    );
    await engine.sync(work.id);
    expect(sync).toHaveBeenCalledTimes(3);
    expect(engine.syncState(work.id).status).toBe('failed');
  });

  it('announces new mail, but not the old mail of an account that was just added', async () => {
    const arrived: string[] = [];
    engine.subscribe((change) => arrived.push(...change.arrived.map(({ id }) => id)));
    const mail = (id: string, sentAt: number): Message => ({
      ...createDemoArrival(work, 0, sentAt),
      id,
      threadId: id,
    });
    sync = () => Promise.resolve(page({ messages: [mail('old', start - 1000), mail('new', start + 1000)] }));
    await engine.sync(work.id);
    expect(arrived).toEqual(['new']);
  });
});

describe('removing accounts', () => {
  const isWork = (item: { accountId: string }) => item.accountId === work.id;

  it('tells other tabs and the search which conversations are gone', async () => {
    const own = engine.threads.filter(isWork).map(({ id }) => id);
    const gone: string[] = [];
    engine.subscribe(({ kinds, threadIds, reloaded }) => {
      if (kinds.has('accounts') && !reloaded) gone.push(...threadIds);
    });
    await engine.removeAccounts([work.id]);
    expect(gone.sort()).toEqual(own.sort());
  });

  it('starts from the beginning when an account comes back, whatever was still on its way', async () => {
    const asked: (string | null)[] = [];
    let answer: (page: SyncPage) => void = () => undefined;
    sync = (cursor) =>
      new Promise((resolve) => {
        asked.push(cursor);
        answer = resolve;
      });
    const late = engine.sync(work.id);
    await vi.waitFor(() => expect(asked).toHaveLength(1));
    await engine.removeAccounts([work.id]);
    await engine.save('accounts', [work]);
    answer({ messages: [], removed: [], edits: [], cursor: 'late', more: false });
    await late;

    void engine.sync(work.id);
    await vi.waitFor(() => expect(asked).toHaveLength(2));
    expect(asked[1]).toBeNull();
  });

  it('finishes at the next start when the app was closed in the middle', async () => {
    const whole = store;
    store = { ...whole, removeMessagesInThreads: () => new Promise(() => undefined) };
    engine = await open();
    void engine.removeAccounts([work.id]);
    await vi.waitFor(() => expect(engine.threads.some(isWork)).toBe(false));

    store = whole;
    engine = await open();
    expect(engine.threads.some(isWork)).toBe(false);
    for (const name of ['messages', 'threads', 'folders', 'labels', 'drafts', 'pending'] as const) {
      await vi.waitFor(async () => expect((await store[name].all()).filter(isWork)).toEqual([]));
    }
    expect((await store.messages.all()).length).toBeGreaterThan(0);
  });
});

it('deletes the files of deleted drafts, and no others', async () => {
  const file = (id: string) => ({
    id,
    name: 'plan.pdf',
    mimeType: 'application/pdf',
    size: 3,
    contentId: null,
  });
  const draft = (id: string) => ({ ...draftTo('jonas@fjordfreight.example'), id, attachments: [file(id)] });
  await store.blobs.put(['written', 'waiting', 'deleted'].map((id) => ({ id, base64: 'YWJj' })));
  await store.drafts.put([draft('written')]);
  await engine.outbox.queue(draft('waiting'), { sendAt: start + 60_000, scheduled: true });
  await engine.removeLostFiles();
  expect((await store.blobs.ids()).sort()).toEqual(['waiting', 'written']);
});

describe('sending', () => {
  it('can be undone until the delay is over', async () => {
    const item = await engine.outbox.queue(draftTo('sarah.chen@harborline.example'), {
      sendAt: start + 5000,
      scheduled: false,
    });
    clock = start + 4000;
    await engine.tick();
    expect(await engine.outbox.cancel(item.id)).toMatchObject({ draft: { id: 'draft' } });
    clock = start + 60_000;
    await engine.tick();
    expect(threadOf('Renewal before our quarter closes').messageCount).toBe(2);
  });

  it('either goes out or is taken back, however close the two are', async () => {
    clock = start + 1000;
    for (let steps = 0; steps < 30; steps++) {
      const { id } = await engine.outbox.queue(draftTo('jonas@fjordfreight.example'), {
        sendAt: start,
        scheduled: false,
      });
      const sending = engine.tick();
      for (let step = 0; step < steps; step++) await Promise.resolve();
      const draft = await engine.outbox.cancel(id);
      await sending;
      expect({ steps, wasSent: sent.includes(id) }).toEqual({ steps, wasSent: draft === null });
    }
  });

  it('goes out once, however many tabs are asked to send it', async () => {
    const otherTab = await open();
    clock = start + 1000;
    for (let steps = 0; steps < 30; steps++) {
      const { id } = await engine.outbox.queue(draftTo('jonas@fjordfreight.example'), {
        sendAt: start,
        scheduled: true,
      });
      const sending = engine.tick();
      for (let step = 0; step < steps; step++) await Promise.resolve();
      await otherTab.outbox.sendNow(id);
      await sending;
      await engine.tick();
      expect({ steps, times: sent.filter((other) => other === id).length }).toEqual({ steps, times: 1 });
    }
  });

  it('leaves a message alone that another tab is sending', async () => {
    const item = await engine.outbox.queue(draftTo('jonas@fjordfreight.example'), {
      sendAt: start,
      scheduled: false,
    });
    await store.outbox.put([{ ...item, state: 'sending' }]);
    await open();
    expect(await store.outbox.all()).toMatchObject([{ state: 'sending' }]);
  });

  it('adds the sent copy to its thread', async () => {
    await engine.outbox.queue(draftTo('jonas@fjordfreight.example'), { sendAt: start, scheduled: false });
    clock = start + 1000;
    await engine.tick();
    expect(await store.outbox.all()).toEqual([]);
    const { id } = threadOf('Renewal before our quarter closes');
    expect((await engine.messages(id)).at(-1)).toMatchObject({
      text: 'Two numbers: 25 and 15.',
      folderId: 'demo-work/sent',
    });
  });

  it('never resends a message that was cut off, and says so', async () => {
    const item = await engine.outbox.queue(draftTo('jonas@fjordfreight.example'), {
      sendAt: start,
      scheduled: false,
    });
    await store.outbox.put([{ ...item, state: 'sending' }]);
    engine = await open();
    await engine.outbox.recover();
    clock = start + 60_000;
    await engine.tick();
    expect(await store.outbox.all()).toMatchObject([
      { state: 'failed', error: INTERRUPTED_MESSAGE, isUncertain: true },
    ]);
  });

  it('waits when there is no connection and sends the message later', async () => {
    offline = new UnreachableError();
    await engine.outbox.queue(draftTo('jonas@fjordfreight.example'), { sendAt: start, scheduled: false });
    clock = start + 1000;
    await engine.tick();
    const [waiting] = await store.outbox.all();
    expect(waiting).toMatchObject({ state: 'queued', error: 'The mail server can’t be reached.' });
    offline = null;
    clock = start + 60_000;
    await engine.tick();
    expect(await store.outbox.all()).toEqual([]);
  });

  it('remembers when nobody knows whether a message got out', async () => {
    offline = new UnreachableError('No answer.', true);
    const { id } = await engine.outbox.queue(draftTo('jonas@fjordfreight.example'), {
      sendAt: start,
      scheduled: false,
    });
    clock = start + 1000;
    await engine.tick();
    expect(await engine.outbox.cancel(id)).toMatchObject({ isUncertain: true });
  });

  it.each([
    { error: new Error('Nobody has this address.'), isUncertain: false },
    { error: new UncertainError(), isUncertain: true },
  ])(
    'tells a refused message from one that may have gone out: $isUncertain',
    async ({ error, isUncertain }) => {
      offline = error;
      await engine.outbox.queue(draftTo('jonas@fjordfreight.example'), { sendAt: start, scheduled: false });
      clock = start + 1000;
      await engine.tick();
      expect(await store.outbox.all()).toMatchObject([
        { state: 'failed', error: error.message, isUncertain },
      ]);
    },
  );

  it('never offers to send a message again because its copy could not be stored', async () => {
    await engine.outbox.queue(draftTo('jonas@fjordfreight.example'), { sendAt: start, scheduled: false });
    vi.spyOn(store.messages, 'put').mockRejectedValue(new Error('The disk is full'));
    clock = start + 1000;
    await engine.tick();
    expect(await store.outbox.all()).toEqual([]);
  });

  it('keeps the message when an address is refused', async () => {
    await engine.outbox.queue(draftTo('not an address'), { sendAt: start, scheduled: false });
    clock = start + 1000;
    await engine.tick();
    expect(await store.outbox.all()).toMatchObject([{ state: 'failed' }]);
  });
});
