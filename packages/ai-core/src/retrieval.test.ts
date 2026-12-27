import {
  buildThread,
  createDemoMailbox,
  inItsThread,
  isDiscarded,
  SearchIndex,
  toSearchDoc,
  type MailText,
  type Message,
} from '@relaymail/mail-core';
import { expect, it } from 'vitest';
import { readQuestion } from './question';
import { findSources, type Library } from './retrieval';

const now = new Date(2026, 11, 25, 15, 30).getTime();
const mailbox = createDemoMailbox({ now, threads: 2000 });
const folders = new Map(mailbox.folders.map((folder) => [folder.id, folder]));

function libraryOf(conversations: readonly (readonly Message[])[]): Library {
  const messages = new Map(conversations.map((conversation) => [conversation[0]!.threadId, conversation]));
  const threads = conversations.map((conversation) => buildThread(conversation, 'alex@harborline.example'));
  const search = new SearchIndex();
  search.upsert(threads.map((thread) => toSearchDoc(thread, messages.get(thread.id)!)));
  return {
    threads: threads.filter((thread) => !isDiscarded(thread, folders)),
    search,
    messages: (ids) => Promise.resolve(ids.flatMap((id) => messages.get(id)!)),
  };
}
const library = libraryOf(
  mailbox.threads.map((thread) => thread.map((message) => inItsThread(message, folders))),
);
const ask = (text: string, from = library) => findSources(readQuestion(text, now), from);

/** Conversations of messages with these texts, all between the same people. */
const small = (...conversations: string[][]) =>
  libraryOf(
    conversations.map((texts, thread) =>
      texts.map((text, at) => ({
        ...mailbox.threads[0]![0]!,
        id: `${thread}/${at}`,
        threadId: String(thread),
        subject: 'Plan',
        sentAt: now - 1000 + at,
        text,
      })),
    ),
  );
const texts = (sources: readonly MailText[]) => sources.map(({ text }) => text);

it('finds what somebody said at a certain time', async () => {
  const sources = await ask('What did Sarah say about the Q3 budget last week?');
  const about = ({ message: { from, subject, sentAt } }: MailText) => [
    from.name.split(' ')[0],
    subject,
    new Date(sentAt).getDate(),
  ];
  expect(sources.slice(0, 3).map(about)).toEqual([
    ['Sarah', 'Q3 budget: where we landed', 18],
    // The answer to it comes along.
    ['Alex', 'Re: Q3 budget: where we landed', 19],
    ['Sarah', 'Re: Q3 budget: where we landed', 19],
  ]);
  expect(sources.length).toBeLessThanOrEqual(12);
});

it('takes the newest mail when a question has nothing to look for', async () => {
  const sources = await ask('What is new today?');
  expect(sources.length).toBeGreaterThan(0);
  expect(new Date(sources[0]!.message.sentAt).getDate()).toBe(25);
});

it('leaves out what may not be read', async () => {
  const sources = await ask('What is the final notice about my parcel?');
  expect(sources.map(({ message }) => message.subject)).not.toContain('Final notice about your parcel');
});

it('looks further than a message that has every word of the question', async () => {
  const stuffed = 'When does the harbor crane arrive? See my shop.';
  const sources = await ask(
    'When does the harbor crane arrive?',
    small([stuffed], ['The crane comes on Friday.']),
  );
  expect(texts(sources)).toEqual([stuffed, 'The crane comes on Friday.']);
});

it('takes the answer along, and does not search the history below it', async () => {
  const question = 'When is the crane there?';
  const answer = `On Friday.\n\nOn Monday, Kate wrote:\n> ${question}`;
  expect(texts(await ask('When does the crane arrive?', small([question, answer, 'Thanks!'])))).toEqual([
    question,
    'On Friday.',
  ]);
});

it('finds an answer below a quote that is longer than what is looked at', async () => {
  const quote = `On Monday, Kate wrote:\n${'> We talked about many things.\n'.repeat(1200)}`;
  const [source] = await ask('Is the crane cancelled?', small([`${quote}\nYes, it is cancelled.`]));
  expect(source!.text).toMatch(/\n\nYes, it is cancelled\.$/);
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
  const broken = () => Promise.reject(new Error('That model is not installed.'));
  expect(await place({ ...library, embed: broken })).toBe(await place(library));
});
