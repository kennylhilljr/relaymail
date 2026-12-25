import Dexie from 'dexie';
import type { Message } from '../schemas';
import { buildCollections, COLLECTION_NAMES, type MailStore } from './types';

interface Setting {
  key: string;
  value: unknown;
}

export function openDexieStore(name: string): MailStore {
  const db = new Dexie(name);
  db.version(1).stores({
    ...Object.fromEntries(COLLECTION_NAMES.map((collection) => [collection, 'id'])),
    messages: 'id, threadId',
    settings: 'key',
  });
  const settings = db.table<Setting, string>('settings');
  const inThreads = (threadIds: readonly string[]) =>
    db
      .table<Message, string>('messages')
      .where('threadId')
      .anyOf([...threadIds]);

  return {
    ...buildCollections((collection) => {
      const table = db.table<{ id: string }, string>(collection);
      return {
        all: () => table.toArray(),
        ids: () => table.toCollection().primaryKeys(),
        get: (id) => table.get(id),
        put: async (items) => void (await table.bulkPut([...items])),
        change: (id, edit) =>
          db.transaction('rw', table, async () => {
            const item = await table.get(id);
            if (!item) return undefined;
            const next = edit(item);
            if (next === null) await table.delete(id);
            else if (next !== item) await table.put(next);
            return item;
          }),
        remove: (ids) => table.bulkDelete([...ids]),
      };
    }),
    messagesInThreads: (threadIds) => inThreads(threadIds).toArray(),
    removeMessagesInThreads: async (threadIds) => void (await inThreads(threadIds).delete()),
    getSetting: async (key) => (await settings.get(key))?.value,
    setSetting: async (key, value) => void (await settings.put({ key, value })),
    clear: async () => {
      await db.transaction('rw', db.tables, () => Promise.all(db.tables.map((table) => table.clear())));
    },
  };
}
