import { createServerHost } from '@relaymail/mail-core';
import { expect, it } from 'vitest';
import { createApp } from './app';
import { loadConfig } from './config';
import { createOutlook, type ReadSetting } from './outlook';

const SERVER = 'http://localhost:7993';
const PASSWORD = 'correct horse battery';
const ENTRIES = [
  'Kim@Studio.example_InternetGoogle_HxS',
  'kim_rivera@gmail.com_InternetGoogle_HxS',
  'kim_rivera@gmail.com_InternetGoogle_Direct',
  'kim@hotmail.com_ActiveSyncMicrosoft_HxS',
  'kim@mail.example_InternetMailIMAP_HxS',
  'something else',
];

function hostWith(read: ReadSetting, env: NodeJS.ProcessEnv = {}) {
  const outlook = { ...createOutlook(read), isHere: () => true };
  const app = createApp({ config: loadConfig(env), database: null, outlook });
  const Authorization = `Basic ${btoa(`any:${PASSWORD}`)}`;
  return createServerHost({
    request: async (path, init) =>
      app.request(`${SERVER}${path}`, { ...init, headers: { ...init.headers, Authorization } }),
    open: () => Promise.resolve(),
  });
}

it('lists the accounts of Outlook, each one once', async () => {
  const asked: string[] = [];
  const host = hostWith((path, key) => {
    asked.push(`${path.split('/').slice(-2).join('/')} ${key}`);
    return Promise.resolve(key === 'SortedAccounts' ? JSON.stringify(ENTRIES) : '../Work');
  });
  expect((await host.status()).hasOutlook).toBe(true);
  // Nothing of another app is read before the user wants that.
  expect(asked).toEqual([]);
  expect(await host.outlookAccounts()).toEqual([
    { email: 'kim@studio.example', provider: 'gmail' },
    { email: 'kim_rivera@gmail.com', provider: 'gmail' },
    { email: 'kim@hotmail.com', provider: 'microsoft' },
    { email: 'kim@mail.example', provider: 'imap' },
  ]);
  expect(asked).toEqual([
    'UBF8T346G9.Office/OutlookProfile.plist Default_Profile_Name',
    'Work/ProfilePreferences.plist SortedAccounts',
  ]);
});

it('says what to do when macOS or an older Outlook keeps the list back', async () => {
  const host = hostWith(() => Promise.reject(new Error('/Users/kim/Library: not permitted')));
  await expect(host.outlookAccounts()).rejects.toThrow(/^RelayMail could not read.*choose Allow/);
});

it('does not offer the Outlook of a server that is used from other computers', async () => {
  const host = hostWith(() => Promise.resolve(JSON.stringify(ENTRIES)), {
    RELAYMAIL_PUBLIC_URL: 'https://mail.example.com',
    RELAYMAIL_ACCESS_PASSWORD: PASSWORD,
  });
  expect(await host.status()).toMatchObject({ problem: 'no-storage', hasOutlook: false });
  await expect(host.outlookAccounts()).rejects.toThrow('on this Mac');
});
