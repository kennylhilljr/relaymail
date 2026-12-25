import { expect, it } from 'vitest';
import { createRequester, limitRequests } from './request';
import { SignInNeededError, UncertainError, UnreachableError } from './types';

/** Answers with these one after another. A status of 0 means the connection broke. */
function server(...answers: { status: number; reason?: string; wait?: string }[]) {
  const waits: number[] = [];
  let calls = 0;
  const send = async () => {
    const { status, reason = '', wait } = answers[calls++] ?? { status: 200 };
    if (status === 0) throw new TypeError('fetch failed');
    const body = status < 400 ? {} : { error: { message: 'No', errors: [{ reason }] } };
    return Promise.resolve(Response.json(body, { status, headers: wait ? { 'Retry-After': wait } : {} }));
  };
  const sleep = async (ms: number) => Promise.resolve(void waits.push(ms));
  return { waits, calls: () => calls, request: createRequester(send, { now: () => 0, sleep }) };
}

it('waits as long as a busy server asks, or a little longer each time', async () => {
  const busy = server(
    { status: 429, wait: '7' },
    { status: 503 },
    { status: 403, reason: 'rateLimitExceeded' },
  );
  expect((await busy.request('https://mail.example')).status).toBe(200);
  expect(busy.waits).toEqual([7000, 2000, 4000]);
});

it('gives up when the server stays busy or asks for a long pause', async () => {
  const down = server(...Array.from({ length: 9 }, () => ({ status: 503 })));
  await expect(down.request('https://mail.example')).rejects.toBeInstanceOf(UnreachableError);
  expect(down.calls()).toBe(5);
  const slow = server({ status: 429, wait: '600' });
  await expect(slow.request('https://mail.example')).rejects.toBeInstanceOf(UnreachableError);
  expect(slow.waits).toEqual([]);
});

it('never sends mail twice when it can’t tell whether the first try arrived', async () => {
  const once = { repeatable: false };
  for (const status of [0, 502]) {
    const { request, calls } = server({ status });
    await expect(request('https://mail.example', {}, once)).rejects.toBeInstanceOf(UncertainError);
    expect(calls()).toBe(1);
  }
  // A server that is too busy hasn't sent anything.
  const busy = server({ status: 429 });
  expect((await busy.request('https://mail.example', {}, once)).status).toBe(200);
});

it('knows when only signing in again helps', async () => {
  for (const answer of [{ status: 401 }, { status: 403, reason: 'insufficientPermissions' }]) {
    await expect(server(answer).request('https://mail.example')).rejects.toBeInstanceOf(SignInNeededError);
  }
  await expect(
    server({ status: 403, reason: 'domainPolicy' }).request('https://mail.example'),
  ).rejects.toMatchObject({ name: 'ProviderError', status: 403, reason: 'domainPolicy', message: 'No' });
});

it('lets the next request go even when one fails', async () => {
  let running = 0;
  let most = 0;
  const send = limitRequests(async (url) => {
    most = Math.max(most, ++running);
    await new Promise((resolve) => setTimeout(resolve));
    running--;
    if (url === 'bad') throw new Error('No');
    return new Response(url);
  }, 2);
  const urls = ['bad', 'a', 'bad', 'b', 'c'];
  const results = await Promise.allSettled(urls.map((url) => send(url)));
  expect(results.map(({ status }) => status)).toEqual([
    'rejected',
    'fulfilled',
    'rejected',
    'fulfilled',
    'fulfilled',
  ]);
  expect(most).toBe(2);
});
