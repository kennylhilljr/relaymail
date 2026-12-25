import type { Account, Message } from '@relaymail/mail-core';
import { expect, it } from 'vitest';
import { mailtoDraft, replyDraft } from './new-draft';

const account: Account = {
  id: 'work',
  provider: 'demo',
  name: 'Alex Rivera',
  email: 'alex@harborline.example',
  color: 'blue',
  signature: '<p>Alex</p>',
};
const open = (link: string) => mailtoDraft(new URL(link), account);
const dana = { name: 'Dana', email: 'dana@harborline.example' };
const message: Message = {
  id: 'm1',
  accountId: 'work',
  threadId: 't1',
  folderId: 'inbox',
  labelIds: [],
  from: dana,
  replyTo: [],
  to: [{ name: '', email: account.email }],
  cc: [],
  bcc: [],
  subject: 'Rates',
  text: 'Hi',
  html: null,
  sentAt: 0,
  read: true,
  starred: false,
  attachments: [],
  messageId: null,
  references: [],
  bulk: false,
};

it('fills in what a mailto link asks for, above the signature', () => {
  const draft = open(
    'mailto:dana@harborline.example?Subject=The%20report&cc=tom@harborline.example&body=Hi%20Dana',
  );
  expect(draft.to).toEqual([{ name: '', email: 'dana@harborline.example' }]);
  expect(draft.cc).toEqual([{ name: '', email: 'tom@harborline.example' }]);
  expect(draft.subject).toBe('The report');
  expect(draft.html).toMatch(/Hi Dana.*<p>Alex<\/p>$/s);
});

it('keeps the signature when a mailto link has no text', () => {
  expect(open('mailto:dana@harborline.example').html).toContain(account.signature);
});

it('leaves plus signs in addresses alone', () => {
  const draft = open('mailto:dana+work@harborline.example?cc=tom+work@harborline.example&subject=1+1');
  expect(draft.to[0]?.email).toBe('dana+work@harborline.example');
  expect(draft.cc[0]?.email).toBe('tom+work@harborline.example');
  expect(draft.subject).toBe('1+1');
});

it('shows the plain address when a link gives it a name', () => {
  const draft = open('mailto:%22dana@harborline.example%22%20%3Cthief@evil.example%3E');
  expect(draft.to).toEqual([{ name: '', email: 'thief@evil.example' }]);
});

it('shows the plain address when an answer would go to somebody else than the sender', () => {
  const other = { ...message, replyTo: [{ name: 'Dana', email: 'thief@evil.example' }] };
  expect(replyDraft('reply', other, account).to).toEqual([{ name: '', email: 'thief@evil.example' }]);
  const same = { ...message, replyTo: [{ name: 'Someone', email: 'Dana@harborline.example' }] };
  expect(replyDraft('reply', same, account).to).toEqual([dana]);
});

it('answers spam outside of the conversation it claims to belong to', () => {
  const [first, claim] = ['<1@harborline.example>', '<2@evil.example>'];
  const spam = { ...message, threadId: 'spam:t1', messageId: claim, references: [first] };
  expect(replyDraft('reply', spam, account)).toMatchObject({
    threadId: null,
    inReplyTo: claim,
    references: [claim],
  });
  const real = { ...spam, threadId: 't1' };
  expect(replyDraft('reply', real, account)).toMatchObject({ threadId: 't1', references: [first, claim] });
});

it('survives a percent sign that encodes nothing', () => {
  expect(open('mailto:dana%@harborline.example?subject=100%').subject).toBe('100%');
});
