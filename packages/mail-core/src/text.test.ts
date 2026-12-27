import { describe, expect, it } from 'vitest';
import { htmlToText, ownWords, shorten, withoutQuotedReply } from './text';

describe('the text of an HTML message', () => {
  // A busy computer can interrupt a run, so each gets three tries.
  it.each([
    '<',
    '<!--',
    '<!doctype ',
    '<style>',
    '<style></style ',
    '<title ',
    '<li ',
    '<br ',
    '</p ',
    '<div>',
    '<blockquote ',
    '<blockquote type=cite>a',
  ])('is found quickly when a stranger repeats %s', { retry: 2 }, (part) => {
    const startedAt = performance.now();
    htmlToText(part.repeat(100_000 / part.length));
    expect(performance.now() - startedAt).toBeLessThan(300);
  });

  it.each([
    ['a heart', '<p>I <3 you <b>much</b></p>', 'I <3 you much'],
    ['a style with a comment that never ends', '<style><!-- p {} </style>Hi<!-- x -->', 'Hi'],
    ['letters that are written as names', 'Gr&uuml;&szlig;e aus &Ouml;sterreich', 'Grüße aus Österreich'],
    ['a name that is none', 'R&D &constructor;', 'R&D &constructor;'],
    ['half a character', 'Hi &#xD83D;', 'Hi \u{fffd}'],
    ['numbers that only Windows gives to characters', 'It&#146;s &#8364;5', 'It’s €5'],
    ['text before a block', 'Thanks<div>See <b>you</b><div>Ana</div></div>', 'Thanks\nSee you\nAna'],
    ['a block that ends with a break', '<div>Thanks<br></div><div><br></div><div>Ana</div>', 'Thanks\n\nAna'],
    ['paragraphs in a list', '<ul><li><p>One</p></li><li>Two</li></ul>', '- One\n\n- Two'],
    ['an indented part', '<p>Hi,</p><blockquote>Friday?</blockquote><p>Ana</p>', 'Hi,\n\nFriday?\n\nAna'],
    [
      'mail that is quoted, and quoted again',
      'Yes.<blockquote type="cite">Friday?<br>Ana<blockquote class="gmail_quote">When?</blockquote></blockquote>',
      'Yes.\n\n> Friday?\n> Ana\n\n>> When?',
    ],
  ])('reads %s as a browser does', (_what, html, text) => {
    expect(htmlToText(html)).toBe(text);
  });
});

describe('the history under a reply', () => {
  const quote = 'On Monday, Ana wrote:\n> Can you do Friday?\n>\n> Who brings the projector?';

  it.each([
    ['nothing else', ''],
    ['a signature', '\n\n-- \nSam'],
    ['the footer of a mailing list', '\n\n_______________\nThe rowing club\nhttps://club.example'],
  ])('goes when below it is %s', (_what, footer) => {
    expect(withoutQuotedReply(`Yes!\n\n${quote}${footer}`)).toBe('Yes!');
  });

  it.each([
    [
      'there are answers between its lines',
      'See below.\n\n> Can you do Friday?\nYes.\n\n> Who brings the projector?',
    ],
    ['there is an answer below it', `Hi,\n\n${quote}\n\nYes, and I do.`],
    ['there is nothing else', `\n${quote}`],
  ])('stays when %s', (_what, text) => {
    expect(withoutQuotedReply(text)).toBe(text);
  });

  it.each(['\n\n', '\n'])('does not begin with a sentence that starts like its first line', (gap) => {
    const text = 'Hi,\n\nOn Friday I am away.';
    expect(withoutQuotedReply(`${text}${gap}${quote}`)).toBe(text);
  });

  it.each([
    ['many lines', `${'> Old words.\n'.repeat(1000)}> Friday?`],
    ['one long line', `> ${'Old words. '.repeat(1000)}Friday?`],
  ])('gives way to the answer below it when it has %s', (_what, long) => {
    const text = shorten(`Hi,\n\n${long}\n\nYes.`, 5000);
    expect(text).toMatch(/^Hi,\n\n> \[…\]\s[^]{500,600}Friday\?\n\nYes\.$/);
  });

  it('is cut from its end when there is nothing below it', () => {
    const text = `Yes.\n\n> Friday?\n${'> Old words.\n'.repeat(1000)}`;
    expect(shorten(text, 5000)).toBe(text.slice(0, 5000));
  });

  it('is not what the sender wrote', () => {
    expect(ownWords(`${quote}\n\nYes, and I do.`)).toBe('On Monday, Ana wrote:\n\n\n\n\nYes, and I do.');
    expect(ownWords('> Friday?')).toBe('> Friday?');
  });
});
