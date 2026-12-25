import {
  buildThread,
  createDemoMailbox,
  isDiscarded,
  SearchIndex,
  toSearchDoc,
  type Message,
} from '@relaymail/mail-core';
import { expect, it } from 'vitest';
import { readQuestion } from './question';
import { findSources, type Library } from './retrieval';

const now = new Date(2026, 11, 25, 15, 30).getTime();
const mailbox = createDemoMailbox({ now, threads: 2000 });
const folders = new Map(mailbox.folders.map((folder) => [folder.id, folder]));
const messages = new Map(mailbox.threads.map((thread) => [thread[0]!.threadId, thread]));
const threads = mailbox.threads.map((thread) => buildThread(thread, 'alex@harborline.example', folders));
const search = new SearchIndex();
search.upsert(threads.map((thread) => toSearchDoc(thread, messages.get(thread.id)!)));
const library: Library = {
  threads: threads.filter((thread) => !isDiscarded(thread, folders)),
  search,
  messages: (ids) => Promise.resolve(ids.flatMap((id) => messages.get(id)!)),
};
const ask = (text: string, from = library) => findSources(readQuestion(text, now), from);

it('finds what somebody said at a certain time', async () => {
  const sources = await ask('What did Sarah say about the Q3 budget last week?');
  const about = ({ from, subject, sentAt }: Message) => [
    from.name.split(' ')[0],
    subject,
    new Date(sentAt).getDate(),
  ];
  expect(sources.slice(0, 2).map(about)).toEqual([
    ['Sarah', 'Q3 budget: where we landed', 18],
    ['Sarah', 'Re: Q3 budget: where we landed', 19],
  ]);
  expect(sources.length).toBeLessThanOrEqual(12);
});

it('takes the newest mail when a question has nothing to look for', async () => {
  const sources = await ask('What is new today?');
  expect(sources.length).toBeGreaterThan(0);
  expect(new Date(sources[0]!.sentAt).getDate()).toBe(25);
});

it('leaves out what may not be read', async () => {
  const subjects = (await ask('What is the final notice about my parcel?')).map(({ subject }) => subject);
  expect(subjects).not.toContain('Final notice about your parcel');
});

it('ranks by meaning too when there is a model for it', async () => {
  const topic = (text: string) => (/overtime|working late/i.test(text) ? [1, 0] : [0, 1]);
  const embed = (texts: readonly string[]) => Promise.resolve(texts.map(topic));
  const place = async (from: Library) => {
    const sources = await ask('Does the Q3 budget pay for working late?', from);
    return sources.findIndex(({ text }) => text.includes('still missing the travel split'));
  };
  // This one has the words. Those about overtime have the answer.
  expect(await place({ ...library, embed })).toBeGreaterThan(await place(library));
});
