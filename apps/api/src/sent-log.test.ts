import { describeError, UncertainError, type Message, type OutgoingMessage } from '@relaymail/mail-core';
import { sentCopy, systemClock } from '@relaymail/mail-core/providers';
import { beforeEach, expect, it, vi } from 'vitest';
import { createSentLog, DeliveredError } from './sent-log';
import { openDatabase } from './vault';

const mail: OutgoingMessage = {
  id: 'out-1',
  from: { name: 'Alex Rivera', email: 'alex@mail.example' },
  to: [{ name: '', email: 'sarah@harborline.example' }],
  cc: [],
  bcc: [],
  subject: 'Numbers',
  text: 'Two numbers: 25 and 15.',
  html: '<p>Two numbers: 25 and 15.</p>',
  attachments: [],
  threadId: null,
  inReplyTo: null,
  references: [],
};
const place = { id: 'a/1', accountId: 'a', threadId: 'a/t', folderId: 'a/sent', sentAt: 1_798_000_000_000 };
const send = vi.fn<() => Promise<Message>>();
let database: ReturnType<typeof openDatabase>;

beforeEach(() => {
  send.mockReset().mockResolvedValue(sentCopy(mail, place));
  database = openDatabase(':memory:');
});

it('sends a message once, however often a page asks for it', async () => {
  const sendOnce = createSentLog(database, systemClock);
  const [first, second] = await Promise.all([sendOnce(mail, send), sendOnce(mail, send)]);
  const afterRestart = await createSentLog(database, systemClock)(mail, send);
  expect(send).toHaveBeenCalledTimes(1);
  expect([second, afterRestart]).toEqual([first, first]);
});

it('tries again after a failure', async () => {
  const sendOnce = createSentLog(database, systemClock);
  send.mockRejectedValueOnce(new Error('Refused'));
  await expect(sendOnce(mail, send)).rejects.toThrow('Refused');
  await expect(sendOnce(mail, send)).resolves.toMatchObject({ id: 'a/1' });
});

it('does not send again what went out with a problem', async () => {
  const sendOnce = createSentLog(database, systemClock);
  const problem = new DeliveredError('One address was refused', sentCopy(mail, place));
  // The page must not say that the message was not sent.
  expect(describeError(problem).error.code).toBe('uncertain');
  send.mockRejectedValueOnce(problem);
  await expect(sendOnce(mail, send)).rejects.toThrow('One address was refused');
  await expect(sendOnce(mail, send)).resolves.toMatchObject({ id: 'a/1' });
  expect(send).toHaveBeenCalledTimes(1);
});

it('asks to check the Sent folder when the server stopped halfway', async () => {
  void createSentLog(database, systemClock)(mail, () => new Promise(() => undefined));
  const sendOnce = createSentLog(database, systemClock);
  await expect(sendOnce(mail, send)).rejects.toBeInstanceOf(UncertainError);
  expect(send).not.toHaveBeenCalled();
  await sendOnce(mail, send);
  expect(send).toHaveBeenCalledTimes(1);
});

it('keeps nothing of what the message said', async () => {
  await createSentLog(database, systemClock)(mail, send);
  expect(JSON.stringify(database.prepare('SELECT * FROM sent').all())).not.toMatch(/Numbers|numbers|sarah/);
});
