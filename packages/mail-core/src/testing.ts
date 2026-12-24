import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { SqlDriver } from '@relaymail/platform';

/** The Mac app's storage without the Mac app: the same SQL, run by Node's own SQLite. */
export function createMemoryDriver(): SqlDriver {
  const db = new DatabaseSync(':memory:');
  const run = (sql: string, params: readonly unknown[]) =>
    db.prepare(sql).all(...(params as SQLInputValue[]));
  return {
    execute: (sql, params = []) => Promise.resolve(void run(sql, params)),
    select: <Row>(sql: string, params: readonly unknown[] = []) => Promise.resolve(run(sql, params) as Row[]),
  };
}
