import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { beforeEach, describe, expect, it } from 'vitest';
import { createDemoMailbox } from '../demo/mailbox';
import { createMemoryDriver } from '../testing';
import { openDexieStore } from './dexie-store';
import { openSqliteStore } from './sqlite-store';
import type { MailStore } from './types';

it('adds what is new to a browser that already has mail', async () => {
  const name = 'store-test-old';
  const old = new Dexie(name);
  const names = 'accounts folders labels threads tasks events drafts outbox snippets pending blobs';
  old.version(1).stores({
    ...Object.fromEntries(names.split(' ').map((table) => [table, 'id'])),
    messages: 'id, threadId',
    settings: 'key',
  });
  await old.table('settings').put({ key: 'app', value: 1 });
  old.close();
  const store = openDexieStore(name);
  expect(await store.getSetting('app')).toBe(1);
  const note = { id: 'n', text: 'Hi', createdAt: 1, updatedAt: 1, threadId: null };
  await store.notes.put([note]);
  expect(await store.notes.all()).toEqual([note]);
});

let databases = 0;
const stores: [string, () => Promise<MailStore>][] = [
  ['IndexedDB', () => Promise.resolve(openDexieStore(`store-test-${++databases}`))],
  ['SQLite', () => openSqliteStore(createMemoryDriver())],
];
const mailbox = createDemoMailbox({ now: Date.now(), threads: 900 });
const messages = mailbox.threads.flat();
const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);

/** Both stores have to pass every test here. */
describe.each(stores)('%s store', (_name, open) => {
  let store: MailStore;
  beforeEach(async () => {
    store = await open();
  });

  it('returns what was saved', async () => {
    await store.messages.put(messages);
    expect((await store.messages.all()).sort(byId)).toEqual([...messages].sort(byId));
    expect(await store.messages.get(messages[3]!.id)).toEqual(messages[3]);
    expect(await store.messages.get('nope')).toBeUndefined();
  });

  it('replaces an item that has the same id', async () => {
    const [task] = mailbox.tasks;
    await store.tasks.put([task!]);
    await store.tasks.put([{ ...task!, done: true }]);
    expect(await store.tasks.all()).toEqual([{ ...task, done: true }]);
  });

  it('removes items and ignores ids it does not know', async () => {
    await store.events.put(mailbox.events);
    await store.events.remove([mailbox.events[0]!.id, 'nope']);
    expect(await store.events.all()).toHaveLength(mailbox.events.length - 1);
  });

  it('lists ids', async () => {
    await store.events.put(mailbox.events);
    expect((await store.events.ids()).sort()).toEqual(mailbox.events.map(({ id }) => id).sort());
  });

  it('edits an item in one step, so nothing gets lost between two tabs', async () => {
    const [snippet] = mailbox.snippets;
    await store.snippets.put([{ ...snippet!, name: '' }]);
    const add = (letter: string) =>
      store.snippets.change(snippet!.id, (now) => ({ ...now, name: now.name + letter }));
    await Promise.all(['a', 'b', 'c', 'd'].map(add));
    const { name } = (await store.snippets.get(snippet!.id))!;
    expect([...name].sort().join('')).toBe('abcd');

    expect(await store.snippets.change(snippet!.id, (now) => now)).toMatchObject({ name });
    expect(await store.snippets.change(snippet!.id, () => null)).toMatchObject({ name });
    expect(await store.snippets.change(snippet!.id, (now) => now)).toBeUndefined();
  });

  it('accepts empty lists', async () => {
    await store.labels.put([]);
    await store.labels.remove([]);
    expect(await store.messagesInThreads([])).toEqual([]);
  });

  it('finds and removes the messages of many threads at once', { timeout: 30_000 }, async () => {
    await store.messages.put(messages);
    const wanted = mailbox.threads.slice(100);
    const found = await store.messagesInThreads(wanted.map(([first]) => first!.threadId));
    expect(found.sort(byId)).toEqual(wanted.flat().sort(byId));
    await store.removeMessagesInThreads(wanted.map(([first]) => first!.threadId));
    expect((await store.messages.all()).sort(byId)).toEqual(mailbox.threads.slice(0, 100).flat().sort(byId));
  });

  it('keeps settings of any shape', async () => {
    expect(await store.getSetting('theme')).toBeUndefined();
    await store.setSetting('theme', { mode: 'dark', panes: [240, 380] });
    await store.setSetting('cursor', null);
    expect(await store.getSetting('theme')).toEqual({ mode: 'dark', panes: [240, 380] });
    expect(await store.getSetting('cursor')).toBeNull();
  });

  it('forgets everything on clear', async () => {
    await store.accounts.put(mailbox.accounts);
    await store.setSetting('theme', 'dark');
    await store.clear();
    expect(await store.accounts.all()).toEqual([]);
    expect(await store.getSetting('theme')).toBeUndefined();
  });
});
