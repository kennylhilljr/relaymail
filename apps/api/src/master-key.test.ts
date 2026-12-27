import { mkdtempSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { ownMasterKey } from './master-key';
import { openDatabase, openVault } from './vault';

const newFolder = () => join(mkdtempSync(join(tmpdir(), 'relaymail-')), 'data');

it('makes a key once that only its owner can read, and finds it again', () => {
  const folder = newFolder();
  const key = ownMasterKey(folder);
  expect(key).toHaveLength(32);
  expect(ownMasterKey(folder)).toEqual(key);
  expect(ownMasterKey(newFolder())).not.toEqual(key);
  expect(statSync(join(folder, 'master.key')).mode & 0o777).toBe(0o600);
});

it('makes no new key for sign-ins that were saved with another one', () => {
  const folder = newFolder();
  openVault(openDatabase(join(folder, 'relaymail.db')), Buffer.alloc(32, 1));
  expect(() => ownMasterKey(folder)).toThrow('RELAYMAIL_MASTER_KEY');
});

it('says so when the key is damaged', () => {
  const folder = newFolder();
  ownMasterKey(folder);
  writeFileSync(join(folder, 'master.key'), 'short');
  expect(() => ownMasterKey(folder)).toThrow('damaged');
});
