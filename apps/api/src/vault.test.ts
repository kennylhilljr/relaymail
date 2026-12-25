import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { openDatabase, openVault } from './vault';

const key = randomBytes(32);

it('writes nothing readable to a file that only its owner can open', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'relaymail-')), 'data', 'relaymail.db');
  const database = openDatabase(path);
  const vault = openVault(database, key);
  vault.set('mail.a', 'refresh-token-1');
  expect(vault.get('mail.a')).toBe('refresh-token-1');
  expect(vault.names()).toEqual(['mail.a']);
  database.close();
  expect(readFileSync(path).includes('refresh-token-1')).toBe(false);
  expect(statSync(path).mode & 0o777).toBe(0o600);
});

it('says so when the master key is not the one from before', () => {
  const database = openDatabase(':memory:');
  openVault(database, key).set('mail.a', 'refresh-token-1');
  expect(openVault(database, key).get('mail.a')).toBe('refresh-token-1');
  expect(() => openVault(database, randomBytes(32))).toThrow('RELAYMAIL_MASTER_KEY');
});

it('refuses a secret that was moved to another account', () => {
  const database = openDatabase(':memory:');
  const vault = openVault(database, key);
  vault.set('mail.a', 'refresh-token-1');
  database.exec("UPDATE vault SET name = 'mail.b' WHERE name = 'mail.a'");
  expect(() => vault.get('mail.b')).toThrow();
});
