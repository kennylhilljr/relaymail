import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { chmodSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const TAG_LENGTH = 16;

/** The name is part of the seal, so a box that is moved to another name can't be opened. */
function seal(key: Buffer, name: string, text: string): Buffer {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv).setAAD(Buffer.from(name));
  const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}

function unseal(key: Buffer, name: string, box: Uint8Array): string {
  const iv = box.subarray(0, IV_LENGTH);
  const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: TAG_LENGTH })
    .setAAD(Buffer.from(name))
    .setAuthTag(box.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH));
  const body = box.subarray(IV_LENGTH + TAG_LENGTH);
  return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
}

/** Opens the server's database. Only the user it runs as may read the file. */
export function openDatabase(path: string): DatabaseSync {
  if (path === ':memory:') return new DatabaseSync(path);
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const database = new DatabaseSync(path);
  chmodSync(path, 0o600);
  return database;
}

/** Keeps passwords and tokens encrypted. The names they are saved under stay readable. */
export interface Vault {
  names(): string[];
  get(name: string): string | undefined;
  set(name: string, value: string): void;
  remove(name: string): void;
}

const KEY_CHECK = 'key-check';

export function openVault(database: DatabaseSync, key: Buffer): Vault {
  database.exec('CREATE TABLE IF NOT EXISTS vault (name TEXT PRIMARY KEY, box BLOB NOT NULL) STRICT');
  const list = database.prepare('SELECT name FROM vault ORDER BY name');
  const read = database.prepare('SELECT box FROM vault WHERE name = ?');
  const write = database.prepare('INSERT OR REPLACE INTO vault (name, box) VALUES (?, ?)');
  const erase = database.prepare('DELETE FROM vault WHERE name = ?');
  const vault: Vault = {
    names: () =>
      list
        .all()
        .map(({ name }) => String(name))
        .filter((name) => name !== KEY_CHECK),
    get(name) {
      const row = read.get(name);
      return row ? unseal(key, name, row.box as Uint8Array) : undefined;
    },
    set: (name, value) => void write.run(name, seal(key, name, value)),
    remove: (name) => void erase.run(name),
  };
  try {
    if (vault.get(KEY_CHECK) === undefined) vault.set(KEY_CHECK, '');
  } catch {
    throw new Error(
      'RELAYMAIL_MASTER_KEY is not the key the saved sign-ins were encrypted with. ' +
        'Set the old key again, or delete the data folder and sign in anew.',
    );
  }
  return vault;
}
