import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MailAdapter } from './adapters/types';
import { createDemoAdapter, createDemoArrival } from './demo/demo-adapter';
import { createDemoMailbox } from './demo/mailbox';
import { MailEngine } from './engine';
import { INTERRUPTED_MESSAGE } from './outbox';
import type { Draft } from './schemas';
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

function open(): Promise<MailEngine> {
  return MailEngine.open({
    store,
    now: () => clock,
    adapterFor: (account) => ({
      ...createDemoAdapter(account, { mailbox: () => mailbox, files: store.blobs }),
      apply: (change) => apply(change),
    }),
  });
}

beforeEach(async () => {
  clock = start;
  apply = vi.fn(() => Promise.resolve());
  store = await openSqliteStore(createMemoryDriver());
  await store.accounts.put(mailbox.accounts);
  engine = await open();
  for (const account of mailbox.accounts) await engine.sync(account.id);
});

const subjects = (view: ThreadView) =>
  threadsInView(engine.threads, view, engine.folders).map((t) => t.subject);
const inbox: ThreadView = { kind: 'inbox', accountId: null, tab: 'all' };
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

  it('keeps a message that arrives between an action and its undo', async () => {
    const thread = threadOf(budget);
    const undo = await engine.act([thread.id], { type: 'read', read: true });
    const reply = { ...createDemoArrival(work, 0, clock), threadId: thread.id };
    await engine.ingest(work.id, { messages: [reply], removedMessageIds: [] });
    await undo();
    expect(threadOf(budget)).toMatchObject({ messageCount: thread.messageCount + 1, unreadCount: 2 });
  });

  it('hides a snoozed thread until it is due, then puts it on top', async () => {
    await engine.act([threadOf(budget).id], { type: 'snooze', until: start + 60_000 });
    expect(subjects(inbox)).not.toContain(budget);
    clock = start + 61_000;
    await engine.tick();
    expect(subjects(inbox)[0]).toBe(budget);
  });

  it('tells the provider about edits, and tries again after a failure', async () => {
    apply = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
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

describe('sending', () => {
  it('can be undone until the delay is over', async () => {
    const item = await engine.outbox.queue(draftTo('sarah.chen@harborline.example'), {
      sendAt: start + 5000,
      scheduled: false,
    });
    clock = start + 4000;
    await engine.tick();
    expect(await engine.outbox.cancel(item.id)).toMatchObject({ id: 'draft' });
    clock = start + 60_000;
    await engine.tick();
    expect(threadOf('Renewal before our quarter closes').messageCount).toBe(2);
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
    clock = start + 60_000;
    await engine.tick();
    expect(await store.outbox.all()).toMatchObject([{ state: 'failed', error: INTERRUPTED_MESSAGE }]);
  });

  it('keeps the message when an address is refused', async () => {
    await engine.outbox.queue(draftTo('not an address'), { sendAt: start, scheduled: false });
    clock = start + 1000;
    await engine.tick();
    expect(await store.outbox.all()).toMatchObject([{ state: 'failed' }]);
  });
});
