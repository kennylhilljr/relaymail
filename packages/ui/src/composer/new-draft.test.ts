import type { Account } from '@relaymail/mail-core';
import { expect, it } from 'vitest';
import { mailtoDraft } from './new-draft';

const account: Account = {
  id: 'work',
  provider: 'demo',
  name: 'Alex Rivera',
  email: 'alex@harborline.example',
  color: 'blue',
  signature: '<p>Alex</p>',
};
const open = (link: string) => mailtoDraft(new URL(link), account);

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

it('survives a percent sign that encodes nothing', () => {
  expect(open('mailto:dana%@harborline.example?subject=100%').subject).toBe('100%');
});
