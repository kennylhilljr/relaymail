import { expect, it } from 'vitest';
import { dueTime, sortedMessages, splitAnswer } from './results';

it('reads due dates, and nothing that only looks like one', () => {
  expect(dueTime('2026-12-24')).toBe(new Date(2026, 11, 24).getTime());
  for (const text of [null, '', 'Friday', '2026-02-31', '2026-13-01']) expect(dueTime(text)).toBeNull();
});

it('links an answer to its sources, and only to those', () => {
  expect(splitAnswer('Signed [2]. Travel drops [1, 3], see [2026].', 3)).toEqual([
    'Signed ',
    2,
    '. Travel drops ',
    1,
    3,
    ', see ',
    '[2026]',
    '.',
  ]);
});

it('ignores numbers that were not in the list', () => {
  const item = { category: 'fyi', focused: true } as const;
  const items = [2, 7, 0].map((number) => ({ number, ...item }));
  expect(sortedMessages({ items }, ['a', 'b'])).toEqual([{ message: 'b', ...item }]);
});
