import { expect, it } from 'vitest';
import type { MailChange, SyncPage } from '../schemas';
import { createRemoteAdapter, describeError, runOperation, type CallServer } from './remote';
import {
  SignInNeededError,
  SyncExpiredError,
  UncertainError,
  UnreachableError,
  type MailAdapter,
} from './types';

const page: SyncPage = { messages: [], removed: [], edits: [], cursor: 'next', more: false };
const change: MailChange = { type: 'read', messageIds: ['a/1'], read: true };

/** An account on the other side of a connection that only carries JSON. */
function overJson(adapter: Partial<MailAdapter>) {
  const copy = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
  const callServer: CallServer = async (operation, input) =>
    copy(await runOperation(adapter as MailAdapter, operation, copy(input)).catch(describeError));
  return createRemoteAdapter(callServer);
}

it('passes requests and answers through', async () => {
  const heard: unknown[] = [];
  const remote = overJson({
    sync: async (cursor) => Promise.resolve({ ...page, cursor: `${cursor} and on` }),
    apply: async (edit) => {
      heard.push(edit);
      return Promise.resolve({ 'a/1': 'a/2' });
    },
  });
  expect((await remote.sync('here')).cursor).toBe('here and on');
  expect(await remote.apply(change)).toEqual({ 'a/1': 'a/2' });
  expect(heard).toEqual([change]);
});

it('keeps the kind of an error, because the engine acts on it', async () => {
  const errors = [
    new SignInNeededError(),
    new SyncExpiredError(),
    new UnreachableError('Busy'),
    new UncertainError(),
  ];
  for (const error of errors) {
    const failed = overJson({ sync: async () => Promise.reject(error) }).sync(null);
    await expect(failed).rejects.toBeInstanceOf(error.constructor);
    await expect(failed).rejects.toThrow(error.message);
  }
  await expect(overJson({ sync: async () => Promise.reject(new Error('Odd')) }).sync(null)).rejects.toThrow(
    'Odd',
  );
});

it('reports a missing server and answers that make no sense', async () => {
  const offline = createRemoteAdapter(async () => Promise.reject(new TypeError('fetch failed')));
  await expect(offline.sync(null)).rejects.toBeInstanceOf(UnreachableError);
  const wrong = createRemoteAdapter(async () => Promise.resolve({ hello: 'world' }));
  await expect(wrong.sync(null)).rejects.toThrow('can’t read');
});
