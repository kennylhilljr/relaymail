import { beforeAll, describe, expect, it } from 'vitest';
import { createDemoMailbox } from '../demo/mailbox';
import type { Thread } from '../schemas';
import { buildThread } from '../threads';
import { findThreads, parseQuery } from './query';
import { SearchIndex, toSearchDoc } from './search-index';

const now = Date.now();
const mailbox = createDemoMailbox({ now, threads: 3000 });
const threads = new Map<string, Thread>();
const folders = new Map(mailbox.folders.map((folder) => [folder.id, folder]));
const labels = new Map(mailbox.labels.map((label) => [label.id, label]));
const index = new SearchIndex();

beforeAll(() => {
  for (const messages of mailbox.threads) {
    const account = mailbox.accounts.find(({ id }) => id === messages[0]!.accountId)!;
    const thread = buildThread(messages, account.email);
    threads.set(thread.id, thread);
    index.upsert([toSearchDoc(thread, messages)]);
  }
});

async function find(input: string): Promise<Thread[]> {
  const query = parseQuery(input, now);
  return findThreads(query, threads, query.text ? await index.search(query.text) : [], folders, labels);
}

const forwarded =
  'For you.\n\n---------- Forwarded message ---------\nFrom: Kate\nDate: Monday\n\nTo Reykjavik.';

describe('search', () => {
  it.each([
    ['sender and subject', 'sarah budget', 'Q3 budget: where we landed'],
    ['misspelled words', 'sara budgte', 'Q3 budget: where we landed'],
    ['the start of a word', 'cutov', 'Carrier API cutover plan'],
    ['the message body', 'certificate queue retired', 'What happened on Sunday'],
    ['an attachment name', 'floor plan level', 'Office move: desks and the third-floor room'],
  ])('finds a thread by %s', async (_what, input, subject) => {
    expect((await find(input))[0]?.subject).toBe(subject);
  });

  it.each([
    [
      'the last message of a long conversation',
      [...Array<string>(30).fill('Plain talk. '.repeat(40)), 'To Reykjavik.'],
    ],
    ['a conversation that began with a forward', [forwarded]],
    ['a forward in the middle of a conversation', ['Any news?', forwarded, 'Thanks!']],
  ])('finds what is in %s', async (_what, texts) => {
    const sample = mailbox.threads[0]![0]!;
    const messages = texts.map((text, at) => ({
      ...sample,
      id: String(at),
      sentAt: at,
      subject: text === forwarded ? 'Fwd: Trip' : 'Re: Trip',
      text,
    }));
    const small = new SearchIndex();
    small.upsert([toSearchDoc(buildThread(messages, ''), messages)]);
    expect(await small.search('reykjavik')).toHaveLength(1);
  });

  it('combines operators with free text', async () => {
    const subjects = (await find('from:marcus has:attachment cutover')).map((thread) => thread.subject);
    expect(subjects).toEqual(['Carrier API cutover plan']);
  });

  it('works with operators alone, newest first', async () => {
    const found = await find('label:hiring is:read');
    expect(found.length).toBeGreaterThan(1);
    expect(
      found.every((thread) => thread.labelIds.includes('demo-work/label-hiring') && !thread.unreadCount),
    ).toBe(true);
    const times = found.map((thread) => thread.lastMessageAt);
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });

  it('shows spam only when asked', async () => {
    const subject = 'Final notice about your parcel';
    expect((await find('final notice parcel')).map((thread) => thread.subject)).not.toContain(subject);
    expect((await find('in:spam final notice parcel')).map((thread) => thread.subject)).toContain(subject);
  });

  it('treats an unknown operator as plain words', () => {
    expect(parseQuery('see https://example.com now').text).toBe('see https://example.com now');
  });
});
