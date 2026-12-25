import { describe, expect, it } from 'vitest';
import { htmlToText } from './text';

describe('the text of an HTML message', () => {
  it.each(['<', '<!--', '<!doctype ', '<style>', '<style></style ', '<title ', '<li ', '<br ', '</p '])(
    'is found quickly when a stranger repeats %s',
    (part) => {
      const startedAt = performance.now();
      htmlToText(part.repeat(100_000 / part.length));
      expect(performance.now() - startedAt).toBeLessThan(300);
    },
  );

  it.each([
    ['a heart', '<p>I <3 you <b>much</b></p>', 'I <3 you much'],
    ['a style with a comment that never ends', '<style><!-- p {} </style>Hi<!-- x -->', 'Hi'],
    ['letters that are written as names', 'Gr&uuml;&szlig;e aus &Ouml;sterreich', 'Grüße aus Österreich'],
    ['a name that is none', 'R&D &constructor;', 'R&D &constructor;'],
  ])('reads %s as a browser does', (_what, html, text) => {
    expect(htmlToText(html)).toBe(text);
  });
});
