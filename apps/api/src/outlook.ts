import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { promisify } from 'node:util';
import type { OutlookAccount } from '@relaymail/platform';
import { z } from 'zod';

const APP = '/Applications/Microsoft Outlook.app';
const OFFICE = join(homedir(), 'Library/Group Containers/UBF8T346G9.Office');

/** Long, because macOS may ask the user first whether RelayMail may read what belongs to another app. */
const TIMEOUT = 60_000;

/** Reads one value from a settings file of an app. The rest of the file stays out of RelayMail. */
export type ReadSetting = (path: string, key: string) => Promise<string>;

const readWithPlutil: ReadSetting = async (path, key) => {
  const args = ['-extract', key, 'raw', '-o', '-', path];
  // A list has to be asked for as JSON, and a single text can't be.
  if (key === 'SortedAccounts') args[2] = 'json';
  return (await promisify(execFile)('/usr/bin/plutil', args, { timeout: TIMEOUT })).stdout.trim();
};

/** Outlook writes its accounts as "kim@example.com_InternetGoogle_HxS". */
const ENTRY = /^(.+@[^@_]+)_([^_]+)_[^_]+$/;

function providerFor(kind: string): OutlookAccount['provider'] {
  if (kind.includes('Google')) return 'gmail';
  return /Microsoft|Exchange|Office/.test(kind) ? 'microsoft' : 'imap';
}

/** The new Outlook for Mac lists its accounts by address and kind. There are no passwords in it. */
function parseAccounts(entries: readonly string[]): OutlookAccount[] {
  const accounts = new Map<string, OutlookAccount>();
  for (const entry of entries) {
    const [, address, kind = ''] = ENTRY.exec(entry) ?? [];
    const email = z.email().safeParse(address?.toLowerCase()).data;
    // Outlook can have the same account twice, connected in two ways.
    if (email && !accounts.has(email)) accounts.set(email, { email, provider: providerFor(kind) });
  }
  return [...accounts.values()];
}

export interface Outlook {
  isHere: () => boolean;
  accounts: () => Promise<OutlookAccount[]>;
}

/** Finds out which accounts the Outlook on this Mac has. Its sign-ins belong to Outlook and stay there. */
export function createOutlook(read: ReadSetting = readWithPlutil): Outlook {
  return {
    isHere: () => process.platform === 'darwin' && existsSync(APP),
    async accounts() {
      const profile = await read(join(OFFICE, 'OutlookProfile.plist'), 'Default_Profile_Name').catch(
        () => 'Main Profile',
      );
      const folder = join(OFFICE, 'Outlook/Outlook 15 Profiles', basename(profile));
      try {
        const list = await read(join(folder, 'ProfilePreferences.plist'), 'SortedAccounts');
        return parseAccounts(z.array(z.string()).parse(JSON.parse(list)));
      } catch {
        // The reason could quote the path, and with it the name of the user.
        throw new Error(
          'macOS does not let RelayMail see the accounts of Outlook, or this is not the new Outlook for Mac. Open System Settings > Privacy & Security > Full Disk Access, switch RelayMail on, and start it again. You can switch it off when your accounts are here.',
        );
      }
    },
  };
}
