import { expect, it } from 'vitest';
import { readQuestion } from './question';

/** A Friday. */
const now = new Date(2026, 11, 25, 15, 30).getTime();
const at = (month: number, date: number, year = 2026) => new Date(year, month - 1, date).getTime();

it.each([
  ['What did Sarah say about the Q3 budget last week?', ['sarah', 'q3', 'budget'], at(12, 13), at(12, 21)],
  ['Anything from Kate’s team this week?', ['kate', 'team'], at(12, 20), at(12, 26)],
  ['What came in yesterday?', [], at(12, 24), at(12, 25)],
  ['Who wrote about the lease in the past 3 weeks?', ['lease'], at(12, 4), at(12, 26)],
  ['Invoices from last month', ['invoices'], at(11, 1), at(12, 1)],
  ['What has Tom sent since Friday?', ['tom'], at(12, 18), at(12, 26)],
  ['Did Tom write last Monday?', ['tom'], at(12, 21), at(12, 22)],
  ['What has Tom sent since last Monday?', ['tom'], at(12, 21), at(12, 26)],
  ['What has Tom sent since yesterday?', ['tom'], at(12, 24), at(12, 26)],
  ['Invoices since the last month', ['invoices'], at(11, 1), at(12, 26)],
  ["What didn’t Tom send me today, and why can't he now?", ['tom'], at(12, 25), at(12, 26)],
])('reads "%s"', (text, words, from, to) => {
  expect(readQuestion(text, now)).toEqual({ text, words, span: { from, to } });
});

it('keeps a date that the mail itself may mention', () => {
  expect(readQuestion('What is planned for Monday?', now)).toMatchObject({
    words: ['planned', 'monday'],
    span: null,
  });
});
