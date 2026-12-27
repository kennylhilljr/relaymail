import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const LENGTH = 32;

/**
 * The key for a server that got none in its settings. It is made once and kept next to the database, where only
 * the user it runs as may read it.
 */
export function ownMasterKey(dataDir: string): Buffer {
  const path = join(dataDir, 'master.key');
  if (existsSync(path)) {
    const key = Buffer.from(readFileSync(path, 'utf8'), 'base64');
    if (key.length !== LENGTH) throw new Error(`${path} is damaged, so the saved sign-ins can't be read.`);
    return key;
  }
  if (existsSync(join(dataDir, 'relaymail.db'))) {
    throw new Error(
      'The saved sign-ins were encrypted with a RELAYMAIL_MASTER_KEY that is no longer set. ' +
        `Set it again, or delete the folder ${dataDir} and sign in anew.`,
    );
  }
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const key = randomBytes(LENGTH);
  writeFileSync(path, key.toString('base64'), { flag: 'wx', mode: 0o600 });
  return key;
}
