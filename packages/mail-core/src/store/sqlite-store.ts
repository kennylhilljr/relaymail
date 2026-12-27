import type { SqlDriver } from '@relaymail/platform';
import type { Message } from '../schemas';
import { buildCollections, COLLECTION_NAMES, type MailStore } from './types';

/** SQLite limits the number of parameters per statement, so long lists are split. */
const CHUNK = 400;

function chunks<T>(items: readonly T[]): T[][] {
  const result: T[][] = [];
  for (let start = 0; start < items.length; start += CHUNK) result.push(items.slice(start, start + CHUNK));
  return result;
}

const marks = (count: number, mark = '?') => Array<string>(count).fill(mark).join(', ');
const IN_THREADS = "json_extract(doc, '$.threadId') IN";

/**
 * Each collection is a table of JSON documents. Table names come from COLLECTION_NAMES, never from input.
 * A long `put` is several statements, so a crash can leave part of it saved.
 */
export async function openSqliteStore(driver: SqlDriver): Promise<MailStore> {
  for (const name of COLLECTION_NAMES) {
    await driver.execute(`CREATE TABLE IF NOT EXISTS ${name} (id TEXT PRIMARY KEY, doc TEXT NOT NULL)`);
  }
  await driver.execute('CREATE TABLE IF NOT EXISTS settings (id TEXT PRIMARY KEY, doc TEXT NOT NULL)');
  await driver.execute(
    "CREATE INDEX IF NOT EXISTS messages_by_thread ON messages (json_extract(doc, '$.threadId'))",
  );

  const read = async <T>(sql: string, params: readonly unknown[] = []): Promise<T[]> => {
    const rows = await driver.select<{ doc: string }>(sql, params);
    return rows.map((row) => JSON.parse(row.doc) as T);
  };
  const upsert = async (table: string, rows: readonly { id: string; doc: unknown }[]) => {
    for (const chunk of chunks(rows)) {
      await driver.execute(
        `INSERT INTO ${table} (id, doc) VALUES ${marks(chunk.length, '(?, ?)')} ON CONFLICT (id) DO UPDATE SET doc = excluded.doc`,
        chunk.flatMap(({ id, doc }) => [id, JSON.stringify(doc)]),
      );
    }
  };

  return {
    ...buildCollections((name) => ({
      all: () => read(`SELECT doc FROM ${name}`),
      ids: async () => (await driver.select<{ id: string }>(`SELECT id FROM ${name}`)).map(({ id }) => id),
      get: async (id) => (await read<{ id: string }>(`SELECT doc FROM ${name} WHERE id = ?`, [id]))[0],
      put: (items) =>
        upsert(
          name,
          items.map((item) => ({ id: item.id, doc: item })),
        ),
      change: async (id, edit) => {
        for (;;) {
          const [row] = await driver.select<{ doc: string }>(`SELECT doc FROM ${name} WHERE id = ?`, [id]);
          if (!row) return undefined;
          const item = JSON.parse(row.doc) as { id: string };
          const next = edit(item);
          if (next === item) return item;
          // Nothing comes back when the text isn't the one that was read. Then someone was faster, and it starts again.
          const done = await (next === null
            ? driver.select(`DELETE FROM ${name} WHERE id = ? AND doc = ? RETURNING id`, [id, row.doc])
            : driver.select(`UPDATE ${name} SET doc = ? WHERE id = ? AND doc = ? RETURNING id`, [
                JSON.stringify(next),
                id,
                row.doc,
              ]));
          if (done.length > 0) return item;
        }
      },
      remove: async (ids) => {
        for (const chunk of chunks(ids)) {
          await driver.execute(`DELETE FROM ${name} WHERE id IN (${marks(chunk.length)})`, chunk);
        }
      },
    })),
    messagesInThreads: async (threadIds) => {
      const found = await Promise.all(
        chunks(threadIds).map((chunk) =>
          read<Message>(`SELECT doc FROM messages WHERE ${IN_THREADS} (${marks(chunk.length)})`, chunk),
        ),
      );
      return found.flat();
    },
    removeMessagesInThreads: async (threadIds) => {
      for (const chunk of chunks(threadIds)) {
        await driver.execute(`DELETE FROM messages WHERE ${IN_THREADS} (${marks(chunk.length)})`, chunk);
      }
    },
    getSetting: async (key) =>
      (await read<{ value: unknown }>('SELECT doc FROM settings WHERE id = ?', [key]))[0]?.value,
    setSetting: (key, value) => upsert('settings', [{ id: key, doc: { value } }]),
    clear: async () => {
      for (const name of [...COLLECTION_NAMES, 'settings']) await driver.execute(`DELETE FROM ${name}`);
    },
  };
}
