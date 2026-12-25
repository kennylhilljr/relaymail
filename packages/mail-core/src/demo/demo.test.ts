import { expect, it } from 'vitest';
import { DraftSchema, MessageSchema } from '../schemas';
import { buildThread } from '../threads';
import { createDemoMailbox } from './mailbox';

const now = new Date(2026, 11, 24, 15, 30).getTime();

it('gives the same mail for the same seed, and different mail for another', () => {
  const options = { now, seed: 11, threads: 400 };
  expect(createDemoMailbox(options)).toEqual(createDemoMailbox(options));
  expect(createDemoMailbox({ ...options, seed: 12 }).threads).not.toEqual(createDemoMailbox(options).threads);
});

it('has 10,000 threads whose folders and labels all exist', { timeout: 30_000 }, () => {
  const { threads, folders, labels, drafts } = createDemoMailbox({ now });
  const folderIds = new Set(folders.map((folder) => folder.id));
  const labelIds = new Set(labels.map((label) => label.id));
  expect(threads).toHaveLength(10_000);
  for (const message of threads.flat()) {
    expect(folderIds.has(message.folderId)).toBe(true);
    expect(message.labelIds.every((id) => labelIds.has(id))).toBe(true);
  }
  MessageSchema.array().parse(threads.flat());
  DraftSchema.array().parse(drafts);
});

it.each([
  ['Carrier API cutover plan', 'needs-reply'],
  ['Weekly numbers', 'fyi'],
  ['New sign-in to your Harborline account', 'fyi'],
  ['Why the Gulf is slow again', 'newsletter'],
  ['Invoice CF-20418 from CloudForge', 'receipt'],
])('sorts "%s" as %s without AI', (subject, category) => {
  const { threads, accounts, folders } = createDemoMailbox({ now, threads: 60 });
  const messages = threads.find(([first]) => first?.subject === subject)!;
  const account = accounts.find(({ id }) => id === messages[0]!.accountId)!;
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  expect(buildThread(messages, account.email, byId).category).toBe(category);
});

it('leaves no unfilled placeholders and nothing from the future', () => {
  for (const message of createDemoMailbox({ now, threads: 2000 }).threads.flat()) {
    expect(`${message.subject} ${message.text}`).not.toMatch(/\{[+\-\w]+\}/);
    expect(message.sentAt).toBeLessThanOrEqual(now);
  }
});
