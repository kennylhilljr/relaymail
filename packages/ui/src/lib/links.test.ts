import { expect, it } from 'vitest';
import { splitLinks } from './links';

const links = (text: string) => splitLinks(text).filter((_piece, index) => index % 2 === 1);

it('finds web and mail addresses without the punctuation around them', () => {
  const text = 'See https://example.com/a?b=1, or (write to ana.lee+x@mail.example.com).';
  expect(links(text)).toEqual(['https://example.com/a?b=1', 'ana.lee+x@mail.example.com']);
});

it('is quick on a very long word, and links no part of it', () => {
  const startedAt = performance.now();
  expect(links(`${'a'.repeat(200_000)}@example.com`)).toEqual([]);
  expect(performance.now() - startedAt).toBeLessThan(300);
});
