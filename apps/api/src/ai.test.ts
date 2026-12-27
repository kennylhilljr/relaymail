import { createServerAiHost } from '@relaymail/ai-core';
import type { AiHost, AiProviderId } from '@relaymail/platform';
import { expect, it } from 'vitest';
import { createApp } from './app';
import { loadConfig } from './config';
import type { Fetch } from './outgoing';
import { openDatabase, openVault } from './vault';

const SERVER = 'http://localhost:7993';
const PAGE = 'http://localhost:5173';
const MASTER_KEY = Buffer.alloc(32, 7);
const SECRET = 'sk-test-0123456789';
const OLLAMA = 'http://localhost:11434';
const GPU_BOX = 'http://gpu-box:11434';

const CALLS = {
  google:
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-helium:streamGenerateContent?alt=sse',
  anthropic: 'https://api.anthropic.com/v1/messages',
  openai: 'https://api.openai.com/v1/responses',
};
const isAway: Fetch = () => Promise.reject(new TypeError('fetch failed'));

interface Setup {
  /** What everything outside the server answers. */
  answer?: Fetch;
  hasMasterKey?: boolean;
}

/** The page and the server as they are, with a fake network behind both. */
function setup({
  answer = () => Promise.resolve(Response.json({ ok: true })),
  hasMasterKey = true,
}: Setup = {}) {
  const outgoing: { url: string; headers: Record<string, string>; init: RequestInit }[] = [];
  const direct: string[] = [];
  const answers: string[] = [];
  const logged: unknown[] = [];
  const database = openDatabase(':memory:');
  const app = createApp({
    config: loadConfig(hasMasterKey ? { RELAYMAIL_MASTER_KEY: MASTER_KEY.toString('base64') } : {}),
    database: hasMasterKey ? database : null,
    fetch: (url, init = {}) => {
      outgoing.push({ url, headers: Object.fromEntries(new Headers(init.headers)), init });
      return answer(url, init);
    },
    log: (...line) => logged.push(line),
  });
  // A connection keeps its request until it closes. Without one, garbage collection could cut off the signal.
  const open: Request[] = [];
  const send = (path: string, init: RequestInit) => {
    const headers = { ...Object.fromEntries(new Headers(init.headers)), origin: PAGE };
    const request = new Request(SERVER + path, { ...init, headers });
    open.push(request);
    return Promise.resolve(app.request(request));
  };

  const server = { isOn: true };
  const stored = new Map<string, string>();
  const host = createServerAiHost({
    async request(path, init) {
      if (!server.isOn) throw new TypeError('Failed to fetch');
      const response = await send(path, init);
      if (!path.endsWith('/request')) answers.push(await response.clone().text());
      return response;
    },
    fetch(url) {
      direct.push(url);
      return Promise.resolve(Response.json({ direct: true }));
    },
    storage: {
      getItem: (name) => stored.get(name) ?? null,
      setItem: (name, value) => void stored.set(name, value),
    },
  });
  /** What a page could send if its own check were gone. */
  async function sendUnchecked(provider: AiProviderId, url: string, body = '{}') {
    const wanted = JSON.stringify({ provider, method: 'POST', url, headers: {}, body });
    const headers = { 'content-type': 'application/json' };
    const response = await send('/api/ai/request', { method: 'POST', headers, body: wanted });
    return { status: response.status, answer: await response.json() };
  }
  const vault = openVault(database, MASTER_KEY);
  return { host, sendUnchecked, outgoing, direct, answers, logged, server, stored, vault };
}

const post = (host: AiHost, provider: AiProviderId, url: string, init: RequestInit = {}) =>
  host.fetch(provider, url, { method: 'POST', body: '{"model":"writer"}', ...init });
const chat = async (host: AiHost, base: string, model = 'writer') =>
  (await post(host, 'ollama', `${base}/api/chat`, { body: JSON.stringify({ model }) })).json();

it('adds the saved key to a request and never gives it back', async () => {
  const { host, outgoing, answers, logged } = setup();
  expect(await host.keys()).toEqual({ problem: null, saved: [] });
  await expect(post(host, 'openai', CALLS.openai)).rejects.toMatchObject({ code: 'no-key' });
  expect(outgoing).toEqual([]);

  await host.saveKey('openai', ` ${SECRET}\n`);
  await host.saveKey('google', SECRET);
  expect(await host.keys()).toEqual({ problem: null, saved: ['google', 'openai'] });
  const headers = {
    'content-type': 'application/json',
    authorization: 'Bearer placeholder',
    'user-agent': 'sdk',
  };
  expect(await (await post(host, 'openai', CALLS.openai, { headers })).json()).toEqual({ ok: true });
  expect(outgoing).toHaveLength(1);
  expect(outgoing[0]).toMatchObject({ url: CALLS.openai, init: { redirect: 'manual' } });
  // Nothing else that the page or the browser said about itself goes to the provider.
  expect(outgoing[0]?.headers).toEqual({
    'content-type': 'application/json',
    authorization: `Bearer ${SECRET}`,
  });

  await host.removeKey('openai');
  expect(await host.keys()).toEqual({ problem: null, saved: ['google'] });
  await expect(host.saveKey('google', 'two words')).rejects.toThrow();
  expect(answers.join()).not.toContain(SECRET);
  expect(JSON.stringify(logged)).not.toContain(SECRET);
});

it('passes on what the provider says, also when that is no', async () => {
  const refused = Response.json({ error: 'no such key' }, { status: 401 });
  const busy = new Response('Slow down.', {
    status: 429,
    headers: { 'retry-after': '7', 'set-cookie': 'a=b' },
  });
  const inTurn = [refused, busy];
  const { host } = setup({ answer: () => Promise.resolve(inTurn.shift()!) });
  await host.saveKey('anthropic', SECRET);
  const first = await post(host, 'anthropic', CALLS.anthropic);
  expect([first.status, await first.json()]).toEqual([401, { error: 'no such key' }]);
  const { status, headers } = await post(host, 'anthropic', CALLS.anthropic);
  expect([status, headers.get('retry-after'), headers.get('set-cookie')]).toEqual([429, '7', null]);
});

it.each(['google', 'anthropic', 'openai'] as const)(
  'refuses %s in Local-Only Mode, in the page and in the server',
  async (provider) => {
    const { host, sendUnchecked, outgoing } = setup();
    const url = CALLS[provider];
    await host.saveKey(provider, SECRET);
    await host.setPolicy({ localOnly: true });
    await expect(post(host, provider, url)).rejects.toMatchObject({ code: 'local-only' });
    const refused = { status: 403, answer: { error: { code: 'local-only' } } };
    expect(await sendUnchecked(provider, url)).toMatchObject(refused);
    expect(outgoing).toEqual([]);

    await host.setPolicy({ localOnly: false });
    expect((await post(host, provider, url)).status).toBe(200);
    // The key can do much more than write, so the server sends nothing but that.
    const files = await sendUnchecked(provider, new URL('/v1/files', url).href);
    expect(files).toMatchObject({ status: 403, answer: { error: { code: 'not-allowed' } } });
    expect(outgoing).toHaveLength(1);
  },
);

it('refuses an Ollama model that runs somewhere else in Local-Only Mode', async () => {
  const remote = { remote_host: 'https://ollama.com:443' };
  const { host, sendUnchecked, outgoing } = setup({ answer: () => Promise.resolve(Response.json(remote)) });
  await host.setPolicy({ localOnly: true });
  const refused = { status: 403, answer: { error: { code: 'local-only' } } };
  expect(await sendUnchecked('ollama', `${OLLAMA}/api/chat`, '{"model":"glm-5:cloud"}')).toMatchObject(
    refused,
  );
  expect(await sendUnchecked('ollama', `${OLLAMA}/api/chat`, '{"model":"writer"}')).toMatchObject(refused);
  await expect(chat(host, OLLAMA)).rejects.toMatchObject({ code: 'local-only' });
  expect(outgoing.map(({ url }) => url)).toEqual([`${OLLAMA}/api/show`, `${OLLAMA}/api/show`]);
});

it('finds Ollama next to the server, or else next to the page', async () => {
  const near = setup();
  expect(await chat(near.host, OLLAMA)).toEqual({ ok: true });
  expect(near.direct).toEqual([]);

  const { host, server, direct } = setup({ answer: isAway });
  expect(await chat(host, OLLAMA)).toEqual({ direct: true });
  server.isOn = false;
  expect(await chat(host, OLLAMA)).toEqual({ direct: true });
  // Local-Only Mode counts on that way too, and first the page asks where the model runs.
  await host.setPolicy({ localOnly: true });
  await expect(chat(host, OLLAMA, 'glm-5:cloud')).rejects.toMatchObject({ code: 'local-only' });
  direct.length = 0;
  await chat(host, OLLAMA);
  expect(direct).toEqual([`${OLLAMA}/api/show`, `${OLLAMA}/api/chat`]);
});

it('sends the token of an Ollama server to no other server', async () => {
  const { host, outgoing } = setup();
  await host.setPolicy({ ollamaBaseUrl: GPU_BOX });
  await host.saveKey('ollama', SECRET);
  await chat(host, GPU_BOX);
  expect(outgoing[0]?.headers).toMatchObject({ authorization: `Bearer ${SECRET}` });
  await host.setPolicy({ localOnly: true });
  expect((await host.keys()).saved).toEqual(['ollama']);
  await host.setPolicy({ ollamaBaseUrl: 'http://other-box:11434' });
  expect((await host.keys()).saved).toEqual([]);
});

it('tells a server that is off from an Ollama that is', async () => {
  const { host, server } = setup({ answer: isAway });
  await host.setPolicy({ ollamaBaseUrl: GPU_BOX });
  await expect(chat(host, GPU_BOX)).rejects.toMatchObject({ code: 'unreachable' });
  server.isOn = false;
  await expect(chat(host, GPU_BOX)).rejects.toMatchObject({ code: 'no-host' });
  await expect(post(host, 'openai', CALLS.openai)).rejects.toMatchObject({ code: 'no-host' });
  expect(await host.keys()).toEqual({ problem: 'offline', saved: [] });
});

it('keeps the policy in both places, and Local-Only Mode on when they differ', async () => {
  const { host, server, stored, vault } = setup();
  expect(await host.getPolicy()).toEqual({ localOnly: false, ollamaBaseUrl: OLLAMA });
  await host.setPolicy({ localOnly: true });
  server.isOn = false;
  // Changes count right away, and the server hears about them later.
  await host.setPolicy({ localOnly: false });
  expect(await host.setPolicy({ ollamaBaseUrl: 'gpu-box:11434' })).toEqual({
    localOnly: false,
    ollamaBaseUrl: GPU_BOX,
  });
  server.isOn = true;
  const merged = { localOnly: true, ollamaBaseUrl: GPU_BOX };
  expect(await host.getPolicy()).toEqual(merged);
  expect(vault.get('ai.policy')).toBe(JSON.stringify(merged));
  // Another browser starts with what the server knows.
  stored.clear();
  expect(await host.getPolicy()).toEqual(merged);

  // Whoever can't read the setting takes the strict one.
  await host.setPolicy({ localOnly: false });
  vault.set('ai.policy', '{"localOnly":');
  expect(await host.getPolicy()).toMatchObject({ localOnly: true });
  await host.setPolicy({ localOnly: false });
  server.isOn = false;
  stored.set('relaymail-ai-policy', '{"policy":');
  expect(await host.getPolicy()).toMatchObject({ localOnly: true });
});

it('leaves Local-Only Mode on when another browser changes something else', async () => {
  const { host, stored, vault } = setup();
  await host.setPolicy({ localOnly: false });
  const before = new Map(stored);
  await host.setPolicy({ localOnly: true });
  // The other browser has not heard of that yet.
  for (const [key, value] of before) stored.set(key, value);
  const merged = { localOnly: true, ollamaBaseUrl: GPU_BOX };
  expect(await host.setPolicy({ ollamaBaseUrl: GPU_BOX })).toEqual(merged);
  expect(vault.get('ai.policy')).toBe(JSON.stringify(merged));
});

it('keeps a choice that is made while the server is still being asked for the old one', async () => {
  const { host } = setup();
  await host.setPolicy({ localOnly: true });
  const asked = host.getPolicy();
  await host.setPolicy({ localOnly: false });
  expect(await asked).toMatchObject({ localOnly: false });
  expect(await host.getPolicy()).toMatchObject({ localOnly: false });
});

it('keeps no keys without a master key, but the policy counts', async () => {
  const { host, sendUnchecked } = setup({ hasMasterKey: false });
  expect(await host.keys()).toEqual({ problem: 'no-storage', saved: [] });
  await expect(host.saveKey('openai', SECRET)).rejects.toThrow('no master key');
  await host.setPolicy({ localOnly: true });
  expect(await sendUnchecked('openai', CALLS.openai)).toMatchObject({
    answer: { error: { code: 'local-only' } },
  });
});

it('streams an answer and stops the model when the page is gone', async () => {
  let source!: ReadableStreamDefaultController<Uint8Array>;
  let signal: AbortSignal | null | undefined;
  const { host } = setup({
    answer(_, init) {
      signal = init?.signal;
      const body = new ReadableStream<Uint8Array>({ start: (controller) => void (source = controller) });
      return Promise.resolve(new Response(body));
    },
  });
  const page = new AbortController();
  const response = await post(host, 'ollama', `${OLLAMA}/api/chat`, { signal: page.signal });
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  for (const word of ['one', 'two']) {
    source.enqueue(new TextEncoder().encode(word));
    expect((await reader.read()).value).toBe(word);
  }
  expect(signal?.aborted).toBe(false);
  page.abort();
  expect(signal?.aborted).toBe(true);
});
