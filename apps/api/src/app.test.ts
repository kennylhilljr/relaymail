import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRemoteAdapter, createServerHost, UnreachableError } from '@relaymail/mail-core';
import { expect, it } from 'vitest';
import { createApp } from './app';
import { loadConfig } from './config';
import { createMailServers, EMAIL, letter, PASSWORD } from './testing/mail-servers';
import { openDatabase } from './vault';

const SERVER = 'http://localhost:7993';
const PAGE = 'http://localhost:5173';
const KEY = Buffer.alloc(32, 7).toString('base64');

const createServer = (env: NodeJS.ProcessEnv = {}) =>
  createApp({
    config: loadConfig(env),
    database: null,
    outlook: { isHere: () => false, accounts: () => Promise.resolve([]) },
  });

it('works without a master key, but says that it can keep no accounts', async () => {
  const app = createServer();
  expect(await (await app.request(`${SERVER}/api/health`)).json()).toEqual({ ok: true });
  const status = await app.request(`${SERVER}/api/status`);
  expect(await status.json()).toEqual({
    problem: 'no-storage',
    signIns: [],
    callbackUrl: SERVER,
    hasOutlook: false,
  });
});

it.each([
  ['a foreign name for this machine', 421, 'http://evil.example:7993', { Origin: PAGE }],
  ['another website', 403, SERVER, { Origin: 'https://evil.example' }],
  ['a page that hides where it is from', 403, SERVER, { Origin: 'null' }],
  ['a form, which any website can send', 415, SERVER, { Origin: PAGE, 'Content-Type': 'text/plain' }],
])('refuses %s', async (_, status, server, headers) => {
  const init = { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: '{}' };
  expect((await createServer().request(`${server}/api/accounts`, init)).status).toBe(status);
});

it('asks for the access password everywhere except for the health check', async () => {
  const app = createServer({ RELAYMAIL_ACCESS_PASSWORD: PASSWORD });
  const status = async (path: string, password?: string) => {
    const headers = password === undefined ? {} : { Authorization: `Basic ${btoa(`alex:${password}`)}` };
    return (await app.request(`${SERVER}${path}`, { headers })).status;
  };
  expect(await status('/api/health')).toBe(200);
  expect(await status('/api/status')).toBe(401);
  expect(await status('/')).toBe(401);
  expect(await status('/api/status', 'wrong')).toBe(401);
  expect(await status('/api/status', PASSWORD)).toBe(200);
});

it('tells the Mac app about the access password, since it has no prompt to enter one', async () => {
  const app = createServer({ RELAYMAIL_ACCESS_PASSWORD: PASSWORD });
  const host = createServerHost({
    request: async (path, init) => app.request(`${SERVER}${path}`, init),
    open: () => Promise.resolve(),
  });
  expect(await host.status()).toEqual({
    problem: 'locked',
    signIns: [],
    callbackUrl: null,
    hasOutlook: false,
  });
  // Nothing is wrong with the account itself, so its changes wait until the server lets the app in.
  const adapter = createRemoteAdapter((operation, input) => host.call('imap-1', operation, input));
  const sync = adapter.sync(null);
  await expect(sync).rejects.toBeInstanceOf(UnreachableError);
  await expect(sync).rejects.toThrow('access password');
});

it('shows the built web app, and keeps other pages from putting it in a frame', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'relaymail-web-'));
  mkdirSync(join(folder, 'assets'));
  writeFileSync(join(folder, 'index.html'), '<title>RelayMail</title>');
  writeFileSync(join(folder, 'assets', 'app-1234.js'), 'start()');
  const app = createServer({ RELAYMAIL_WEB_DIR: folder });
  const page = await app.request(`${SERVER}/`);
  expect(await page.text()).toBe('<title>RelayMail</title>');
  expect(page.headers.get('Content-Security-Policy')).toBe("frame-ancestors 'none'");
  expect(page.headers.get('Cache-Control')).toBe('no-cache');
  const script = await app.request(`${SERVER}/assets/app-1234.js`);
  expect(script.headers.get('Cache-Control')).toContain('immutable');
  expect((await app.request(`${SERVER}/api/nothing`)).status).toBe(404);
});

it('adds an account with a password, and never gives the password back', async () => {
  const mail = createMailServers({ storage: { INBOX: { messages: [{ raw: letter('Rates') }] }, '': {} } });
  const logged: unknown[] = [];
  const answers: string[] = [];
  const app = createApp({
    config: loadConfig({ RELAYMAIL_MASTER_KEY: KEY }),
    database: openDatabase(':memory:'),
    network: mail.network,
    log: (...line) => logged.push(line),
  });
  const host = createServerHost({
    async request(path, init) {
      const headers = { ...init.headers, Origin: PAGE };
      const response = await app.request(`${SERVER}${path}`, { ...init, headers });
      answers.push(await response.clone().text());
      return response;
    },
    open: () => Promise.resolve(),
  });
  const settings = { name: 'Alex Rivera', email: EMAIL, password: PASSWORD, ...mail.servers };

  await expect(host.addImap({ ...settings, password: 'wrong' })).rejects.toThrow('refused the user name');
  const inTheClear = { host: 'mail.example', port: 143, security: 'none' as const };
  await expect(host.addImap({ ...settings, imap: inTheClear })).rejects.toThrow('in the clear');
  await expect(host.addImap({ ...settings, email: 'alex' })).rejects.toThrow('did not understand');
  expect(await host.accounts()).toEqual([]);

  const account = await host.addImap(settings);
  expect(await host.accounts()).toEqual([account]);
  const adapter = createRemoteAdapter((operation, input) => host.call(account.id, operation, input));
  expect((await adapter.sync(null)).messages.map(({ subject }) => subject)).toEqual(['Rates']);

  await host.remove(account.id);
  expect(await host.accounts()).toEqual([]);
  await expect(adapter.sync(null)).rejects.toThrow('no longer on the RelayMail server');
  expect(answers.join()).not.toContain(PASSWORD);
  expect(JSON.stringify(logged)).not.toMatch(new RegExp(`${PASSWORD}|${EMAIL}|Rates`));
});
