import { createServerClaude } from '@relaymail/ai-core/claude';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createApp } from './app';
import { createClaudeRelay, LOST_AFTER, PATIENCE } from './claude';
import { askThrough, bridgePort, setupFor } from './claude-bridge';
import { loadConfig } from './config';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const never = new AbortController().signal;
const answer = { text: '{}', isError: false };

it('brings a question to the page and the answer back', async () => {
  const relay = createClaudeRelay(() => false);
  const next = relay.next(never);
  const asked = relay.ask('search_mail', { query: 'budget' });
  const request = await next;
  expect(request).toMatchObject({ tool: 'search_mail', input: { query: 'budget' } });
  // The page is still busy with the first one, so the second one waits for it.
  const second = relay.ask('list_calendar', {});
  relay.answer(request!.id, answer);
  expect(await asked).toEqual(answer);
  const later = await relay.next(never);
  expect(later).toMatchObject({ tool: 'list_calendar' });
  relay.answer(later!.id, answer);
  expect(await second).toEqual(answer);
});

it('says at once that no page is there, and later that it never answered', async () => {
  const relay = createClaudeRelay(() => false);
  const away = { isError: true, text: expect.stringContaining('doesn’t answer') as string };
  expect(await relay.ask('search_mail', {})).toEqual(away);

  const idle = relay.next(never);
  await vi.advanceTimersByTimeAsync(PATIENCE);
  expect(await idle).toBeNull();
  const lost = relay.ask('search_mail', {});
  await vi.advanceTimersByTimeAsync(60_000);
  expect(await lost).toEqual(away);
  // It is not answered any more, so the page doesn't get to see it either.
  const next = relay.next(never);
  await vi.advanceTimersByTimeAsync(PATIENCE);
  expect(await next).toBeNull();
});

it('forgets a page that was closed or loaded again', async () => {
  const relay = createClaudeRelay(() => false);
  const old = relay.next(never);
  const page = new AbortController();
  const current = relay.next(page.signal);
  expect(await old).toBeNull();
  page.abort();
  expect(await current).toBeNull();
  expect(await relay.ask('search_mail', {})).toMatchObject({ isError: true });
});

it('asks again when the page was loaded again before the question had reached it', async () => {
  const relay = createClaudeRelay(() => false);
  const lost = relay.next(never);
  const asked = relay.ask('search_mail', {});
  const request = await lost;
  const next = relay.next(never);
  await vi.advanceTimersByTimeAsync(LOST_AFTER);
  expect(await next).toEqual(request);
  relay.answer(request!.id, answer);
  expect(await asked).toEqual(answer);
  // Once it is answered, it doesn't come back.
  const idle = relay.next(never);
  await vi.advanceTimersByTimeAsync(PATIENCE);
  expect(await idle).toBeNull();
});

it('gives nothing away in Local-Only Mode, even when it is switched on halfway', async () => {
  let isOn = false;
  const relay = createClaudeRelay(() => isOn);
  const next = relay.next(never);
  const asked = relay.ask('search_mail', {});
  const request = await next;
  isOn = true;
  relay.answer(request!.id, { text: 'secret', isError: false });
  const refused = { isError: true, text: expect.stringContaining('Local-Only Mode is on') as string };
  expect(await asked).toEqual(refused);
  expect(await relay.ask('search_mail', {})).toEqual(refused);
  expect(await relay.next(never)).toBeNull();
});

it('works from the program that Claude starts to the page, past the guard and the password', async () => {
  const password = 'a long access password';
  const app = createApp({ config: loadConfig({ RELAYMAIL_ACCESS_PASSWORD: password }), database: null });
  const page = createServerClaude(async (path, init) => {
    const headers = new Headers(init.headers);
    headers.set('Origin', 'http://localhost:7993');
    headers.set('Authorization', `Basic ${btoa(`kim:${password}`)}`);
    return app.request(`http://localhost:7993${path}`, { ...init, headers });
  });
  const fetch = async (url: string | URL | Request, init?: RequestInit) => app.request(url, init);
  const next = page.next();
  await vi.advanceTimersByTimeAsync(1);
  const asked = askThrough(7993, password, fetch)('search_mail', { query: 'x' });
  const request = await next;
  await page.answer(request!.id, answer);
  expect(await asked).toEqual(answer);

  expect(await askThrough(7993, 'wrong', fetch)('search_mail', {})).toMatchObject({ isError: true });
  const down = askThrough(7993, null, () => Promise.reject(new Error('refused')));
  expect(await down('search_mail', {})).toMatchObject({
    text: expect.stringContaining('isn’t running') as string,
  });

  const setup = await page.setup();
  expect(setup?.args.at(-1)).toBe('--claude=7993');
  expect(JSON.stringify(setup)).not.toContain(password);
});

it('is only offered when the server runs on the same computer', async () => {
  const server = 'https://mail.example.com';
  const password = 'a long access password';
  const env = { RELAYMAIL_PUBLIC_URL: server, RELAYMAIL_ACCESS_PASSWORD: password };
  const app = createApp({ config: loadConfig(env), database: null });
  const page = createServerClaude(async (path, init) => {
    const headers = new Headers(init.headers);
    headers.set('Origin', server);
    headers.set('Authorization', `Basic ${btoa(`kim:${password}`)}`);
    return app.request(`${server}${path}`, { ...init, headers });
  });
  expect(await page.setup()).toBeNull();
});

it('starts as the server unless Claude asks for the bridge', () => {
  expect(bridgePort(['node', 'index.mjs', '--with-app'])).toBeNull();
  expect(bridgePort(setupFor(7001, '/app/index.mjs').args)).toBe(7001);
});
