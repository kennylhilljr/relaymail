import {
  createRemoteAdapter,
  createServerHost,
  SignInNeededError,
  SyncExpiredError,
  UnreachableError,
} from '@relaymail/mail-core';
import type { SignInProvider } from '@relaymail/platform';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createApp } from './app';
import { loadConfig } from './config';
import { CLIENT, createFakeProvider, PUBLIC_CLIENT, type Answer } from './testing/fake-provider';
import { openDatabase } from './vault';

const HOUR = 3_600_000;
const SERVER = 'http://localhost:7993';
const PAGE = 'http://localhost:5173';
const GOOGLE_TOKENS = 'https://oauth2.googleapis.com/token';
const env = {
  RELAYMAIL_MASTER_KEY: Buffer.alloc(32, 7).toString('base64'),
  RELAYMAIL_GOOGLE_CLIENT_ID: CLIENT.id,
  RELAYMAIL_GOOGLE_CLIENT_SECRET: CLIENT.secret,
  RELAYMAIL_MICROSOFT_CLIENT_ID: CLIENT.id,
  RELAYMAIL_MICROSOFT_CLIENT_SECRET: CLIENT.secret,
};

let time: number;
let provider: ReturnType<typeof createFakeProvider>;
let database: ReturnType<typeof openDatabase>;
let isOffline: boolean;
/** Everything that was logged or sent to a page. */
let shown: string[];

beforeEach(() => {
  time = Date.UTC(2026, 11, 24, 9);
  provider = createFakeProvider();
  database = openDatabase(':memory:');
  isOffline = false;
  shown = [];
});

afterEach(() => {
  expect(shown.join('\n')).not.toMatch(/access-|refresh-|secret-of-the-client/);
});

function startServer(settings: NodeJS.ProcessEnv = env) {
  const app = createApp({
    config: loadConfig(settings),
    database,
    outlook: { isHere: () => false, accounts: () => Promise.resolve([]) },
    fetch: (url, init) =>
      isOffline ? Promise.reject(new Error('socket hang up')) : provider.fetch(url, init),
    clock: { now: () => time, sleep: () => Promise.resolve() },
    log: (...line) => shown.push(JSON.stringify(line)),
  });
  async function visit(address: string, init: RequestInit = {}): Promise<Response> {
    const headers = { Origin: PAGE, ...init.headers };
    const response = await app.request(new URL(address, SERVER).href, { ...init, headers });
    shown.push(await response.clone().text());
    return response;
  }
  const host = createServerHost({ request: visit, open: () => Promise.resolve() });
  return {
    visit,
    host,
    adapter: (id: string) => createRemoteAdapter((operation, input) => host.call(id, operation, input)),
  };
}
type Server = ReturnType<typeof startServer>;

/** Goes to the provider's page and returns the way back: an address, and the cookie the browser has by then. */
async function begin({ visit }: Server, name: SignInProvider, answer?: Answer, query = '') {
  const start = await visit(`/api/oauth/${name}/start${query}`);
  const address = start.headers.get('Location') ?? '';
  const [Cookie = ''] = (start.headers.get('Set-Cookie') ?? '').split(';');
  return { address, back: provider.answer(address, answer), cookie: { headers: { Cookie } } };
}

/** Signs in and returns the page it ends on, without the server's name. */
async function signIn(server: Server, name: SignInProvider, answer?: Answer): Promise<string> {
  const { back, cookie } = await begin(server, name, answer);
  const end = await server.visit(back, cookie);
  return (end.headers.get('Location') ?? '').replace(PAGE, '');
}

async function addAccount(server: Server, name: SignInProvider, answer?: Answer) {
  const [, id = ''] = (await signIn(server, name, answer)).split('/?signed-in=');
  return { id, adapter: server.adapter(id) };
}

it.each(['gmail', 'microsoft'] as const)('signs in at %s and reads mail with that', async (name) => {
  const server = startServer();
  expect(await server.host.status()).toEqual({
    problem: null,
    signIns: ['gmail', 'microsoft'],
    callbackUrl: SERVER,
    hasOutlook: false,
  });
  const { id, adapter } = await addAccount(server, name);
  expect(await server.host.accounts()).toEqual([
    {
      id,
      provider: name,
      name: 'Alex Rivera',
      email: 'alex@harborline.example',
      signature: '',
      servers: null,
    },
  ]);
  expect((await adapter.sync(null)).more).toBe(false);
  expect(
    Buffer.concat(
      database
        .prepare('SELECT box FROM vault')
        .all()
        .map(({ box }) => box as Buffer),
    ),
  ).not.toContain('refresh-');
});

it('goes back to the page when the person says no, or leaves out the mail', async () => {
  const server = startServer();
  expect(await signIn(server, 'gmail', { deny: true })).toBe('/?sign-in-error=denied');
  expect(await signIn(server, 'gmail', { scope: 'openid' })).toBe('/?sign-in-error=permission-missing');
  expect(await server.host.accounts()).toEqual([]);
});

it('accepts an answer only once, from the browser that asked, and within ten minutes', async () => {
  const server = startServer();
  const expectRefusal = async (address: string, cookie = {}) => {
    const end = await server.visit(address, cookie);
    expect(end.headers.get('Location')).toBe(`${PAGE}/?sign-in-error=expired`);
  };
  const { back, cookie } = await begin(server, 'gmail');
  await expectRefusal(back);
  await expectRefusal(back.replace(/state=[^&]+/, 'state=made-up'), cookie);
  await expectRefusal(back.replace('/gmail/', '/microsoft/'), cookie);
  time += 11 * 60_000;
  await expectRefusal(back, cookie);
  expect(provider.requests).toEqual([]);

  const second = await begin(server, 'gmail');
  await server.visit(second.back, second.cookie);
  await expectRefusal(second.back, second.cookie);
});

it('renews a token once for all requests that need it', async () => {
  const { adapter } = await addAccount(startServer(), 'gmail');
  await adapter.sync(null);
  const renewals = () => provider.requests.filter((url) => url === GOOGLE_TOKENS).length;
  const before = renewals();
  time += HOUR;
  await Promise.all([adapter.sync(null), adapter.sync(null), adapter.sync(null)]);
  expect(renewals()).toBe(before + 1);
  // The provider may take a token back before its time.
  provider.forgetAccessTokens();
  await adapter.sync(null);
  expect(renewals()).toBe(before + 2);
});

it('keeps the new refresh token that Microsoft sends each time', async () => {
  const { id, adapter } = await addAccount(startServer(), 'microsoft');
  await adapter.sync(null);
  time += HOUR;
  await adapter.sync(null);
  time += HOUR;
  const afterRestart = startServer().adapter(id);
  await expect(afterRestart.sync(null)).resolves.toMatchObject({ more: false });
});

it('tells a sign-in that has ended from a provider that is out of reach', async () => {
  const { adapter } = await addAccount(startServer(), 'gmail');
  isOffline = true;
  await expect(adapter.sync(null)).rejects.toBeInstanceOf(UnreachableError);
  isOffline = false;
  provider.forgetSignIns();
  await expect(adapter.sync(null)).rejects.toBeInstanceOf(SignInNeededError);
});

it('asks for a new sign-in when the provider no longer knows this server', async () => {
  const { id } = await addAccount(startServer(), 'gmail');
  const changed = startServer({ ...env, RELAYMAIL_GOOGLE_CLIENT_SECRET: 'another' });
  await expect(changed.adapter(id).sync(null)).rejects.toThrow('client ID or secret');
  const removed = startServer({ RELAYMAIL_MASTER_KEY: env.RELAYMAIL_MASTER_KEY });
  await expect(removed.adapter(id).sync(null)).rejects.toThrow('not set up');
});

it('never sends a token to an address that a page made up', async () => {
  const { adapter } = await addAccount(startServer(), 'microsoft');
  const links = { 'folder-1': 'https://evil.example/collect' };
  const cursor = JSON.stringify({
    special: { 'folder-1': 'inbox' },
    since: '2026-01-01',
    links,
    todo: ['folder-1'],
  });
  await expect(adapter.sync(cursor)).rejects.toBeInstanceOf(SyncExpiredError);
  expect(provider.requests.join()).not.toContain('evil.example');
});

it('signs in to a known account again and keeps its place', async () => {
  const server = startServer();
  const { id, adapter } = await addAccount(server, 'gmail');
  provider.forgetSignIns();
  const { address, back, cookie } = await begin(server, 'gmail', undefined, `?account=${id}`);
  expect(new URL(address).searchParams.get('login_hint')).toBe('alex@harborline.example');
  expect(new URL(address).searchParams.get('prompt')).toBe('consent');
  await server.visit(back, cookie);
  expect((await server.host.accounts()).map((account) => account.id)).toEqual([id]);
  await expect(adapter.sync(null)).resolves.toMatchObject({ more: false });
});

it('asks for the right person when an account is added by its address', async () => {
  const { address } = await begin(startServer(), 'gmail', undefined, '?account=kim%40studio.example');
  expect(new URL(address).searchParams.get('login_hint')).toBe('kim@studio.example');
  const other = await begin(startServer(), 'gmail', undefined, '?account=made-up');
  expect(new URL(other.address).searchParams.has('login_hint')).toBe(false);
});

it('gives the permission back when an account is removed', async () => {
  const server = startServer();
  const { id, adapter } = await addAccount(server, 'gmail');
  await server.host.remove(id);
  expect(provider.requests).toContain('https://oauth2.googleapis.com/revoke');
  await expect(adapter.sync(null)).rejects.toBeInstanceOf(SignInNeededError);
});

it('ends on a page of its own when the Mac app started it', async () => {
  const server = startServer();
  const { back, cookie } = await begin(server, 'gmail', undefined, '?app=1');
  const end = await server.visit(back, cookie);
  expect(end.headers.get('Location')).toBeNull();
  expect(await end.text()).toContain('You are signed in');
});

it('says in the browser why a sign-in from the Mac app did not work', async () => {
  const server = startServer();
  const { back, cookie } = await begin(server, 'gmail', { deny: true }, '?app=1');
  const text = await (await server.visit(back, cookie)).text();
  expect(text).toContain('You are not signed in');
  expect(text).toContain('did not give RelayMail access');
});

it.each(['gmail', 'microsoft'] as const)(
  'keeps several accounts from %s next to each other',
  async (name) => {
    const server = startServer();
    const { address } = await begin(server, name);
    // Without this, the browser signs in whoever it already knows, and the second account never gets a chance.
    expect(new URL(address).searchParams.get('prompt')).toContain('select_account');
    const emails = ['alex@harborline.example', 'kim@harborline.example', 'noor@harborline.example'];
    const added: Awaited<ReturnType<typeof addAccount>>[] = [];
    for (const email of emails) added.push(await addAccount(server, name, { email }));
    expect((await server.host.accounts()).map(({ email }) => email).sort()).toEqual(emails);
    time += HOUR;
    for (const { adapter } of added) await expect(adapter.sync(null)).resolves.toMatchObject({ more: false });

    await server.host.remove(added[1]?.id ?? '');
    expect((await server.host.accounts()).map(({ email }) => email).sort()).toEqual([emails[0], emails[2]]);
  },
);

const bare = { RELAYMAIL_MASTER_KEY: env.RELAYMAIL_MASTER_KEY };

it('takes a registration from the app, which counts at once and after a restart', async () => {
  const server = startServer(bare);
  expect((await server.host.status()).signIns).toEqual([]);
  expect(await signIn(server, 'gmail').catch(() => 'nowhere to go')).toBe('nowhere to go');

  await server.host.setUpSignIn('gmail', { clientId: ` ${CLIENT.id}\n`, clientSecret: CLIENT.secret });
  await server.host.setUpSignIn('microsoft', { clientId: PUBLIC_CLIENT.id, clientSecret: null });
  expect((await server.host.status()).signIns).toEqual(['gmail', 'microsoft']);
  await addAccount(server, 'gmail');
  const { id } = await addAccount(server, 'microsoft');
  expect(await server.host.accounts()).toHaveLength(2);

  time += HOUR;
  await expect(startServer(bare).adapter(id).sync(null)).resolves.toMatchObject({ more: false });
});

it('prefers the registration from the app to the one in the settings', async () => {
  const server = startServer({ ...env, RELAYMAIL_GOOGLE_CLIENT_SECRET: 'outdated' });
  expect(await signIn(server, 'gmail')).toBe('/?sign-in-error=client-refused');
  await server.host.setUpSignIn('gmail', { clientId: CLIENT.id, clientSecret: CLIENT.secret });
  expect(await signIn(server, 'gmail')).toContain('signed-in=gmail-');
});

it('saves no registration with a mistake that can be seen', async () => {
  const { host } = startServer(bare);
  const google = (clientSecret: string | null) =>
    host.setUpSignIn('gmail', { clientId: CLIENT.id, clientSecret });
  const microsoft = (clientId: string, clientSecret: string | null) =>
    host.setUpSignIn('microsoft', { clientId, clientSecret });
  await expect(google('mistyped')).rejects.toThrow('Google doesn’t know');
  await expect(google(null)).rejects.toThrow('needs the client secret');
  await expect(microsoft('RelayMail', null)).rejects.toThrow('not an application ID');
  await expect(microsoft(CLIENT.id, PUBLIC_CLIENT.id)).rejects.toThrow('ID of the secret');
  expect((await host.status()).signIns).toEqual([]);

  // Without a connection there is nobody to ask, and that says nothing about the registration.
  isOffline = true;
  await google('mistyped');
  expect((await host.status()).signIns).toEqual(['gmail']);
});

it('lets no other website change the registration', async () => {
  const { visit, host } = startServer(bare);
  const body = JSON.stringify({ clientId: CLIENT.id, clientSecret: CLIENT.secret });
  const headers = { Origin: 'https://evil.example', 'Content-Type': 'application/json' };
  expect((await visit('/api/sign-ins/gmail', { method: 'PUT', headers, body })).status).toBe(403);
  expect((await host.status()).signIns).toEqual([]);
});
