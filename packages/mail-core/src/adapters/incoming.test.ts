import { expect, it } from 'vitest';
import { composeContent, decodeText, pickParts, readHeaders, type MimePart } from './incoming';

const part = (type: string, fields: Partial<MimePart> = {}): MimePart => ({
  id: type,
  type,
  name: '',
  isAttachment: false,
  contentId: null,
  size: 1,
  parts: [],
  ...fields,
});
const box = (kind: string, ...parts: MimePart[]) => part(`multipart/${kind}`, { parts });
const show = (root: MimePart, texts: Record<string, string> = {}) =>
  composeContent(pickParts(root), ({ id }) => texts[id] ?? id);

it('prefers HTML, and keeps the plain version for search and previews', () => {
  const message = show(box('alternative', part('text/plain'), box('related', part('text/html'))));
  expect(message).toEqual({ text: 'text/plain', html: 'text/html', attachments: [] });
});

it('keeps text that comes before and after a file, as Apple Mail sends it', () => {
  const message = show(
    box(
      'mixed',
      part('text/plain', { id: 'before' }),
      part('image/jpeg', { name: 'harbor.jpg' }),
      part('text/plain', { id: 'after' }),
    ),
  );
  expect(message).toMatchObject({
    text: 'before\n\nafter',
    html: null,
    attachments: [{ name: 'harbor.jpg' }],
  });
});

it('adds the plain footer of a mailing list to an HTML message', () => {
  const list = box(
    'mixed',
    box('alternative', part('text/plain'), part('text/html')),
    part('text/plain', { id: 'footer' }),
  );
  expect(show(list).html).toBe('text/html\n<p>footer</p>');
});

it('has the same line ends everywhere', () => {
  expect(show(part('text/plain'), { 'text/plain': 'Hi,\r\n\r\nbye' }).text).toBe('Hi,\n\nbye');
});

it('makes its own plain version when the sender left it empty', () => {
  const message = show(box('alternative', part('text/plain'), part('text/html')), {
    'text/plain': ' ',
    'text/html': '<p>Hello</p>',
  });
  expect(message.text).toBe('Hello');
});

it('lists a picture as a file unless the text shows it', () => {
  const root = box(
    'related',
    part('text/html'),
    part('image/png', { id: 'shown', contentId: 'logo@x', name: 'logo.png' }),
    part('image/png', { id: 'encoded', contentId: 'map&key@x', name: 'map.png' }),
    part('image/png', { id: 'hidden', contentId: 'scan@x', name: 'scan.png' }),
    // The reader leaves out backgrounds that come with a message.
    part('image/png', { id: 'background', contentId: 'paper@x', name: 'paper.png' }),
    // Browsers can't show this one, and the others are no pictures at all.
    part('image/heic', { id: 'photo', contentId: 'photo@x', name: 'photo.heic' }),
    part('application/x-msdownload', { id: 'program', contentId: 'tool@x', name: 'tool.exe' }),
    part('image/png', { id: 'disguised', contentId: 'bill@x', name: 'bill.exe' }),
    // This one can hold a script, which runs once somebody opens the file.
    part('image/svg+xml', { id: 'drawing', contentId: 'plan@x', name: 'plan.svg' }),
    // The text can only show one file for each content id.
    part('image/png', { id: 'second', contentId: 'logo@x', name: 'logo.png' }),
  );
  const html =
    '<img src="cid:logo@x"><IMG alt="" SRC = \'cid:map&amp;key%40x\'><p style="background: url(cid:paper@x)">' +
    '<img src="cid:photo@x"><img src=cid:tool@x width=0><img src="cid:bill@x">' +
    '<img src="cid:plan@x">';
  const { attachments } = show(root, { 'text/html': html });
  expect(attachments.map(({ id, contentId }) => [id, contentId])).toEqual([
    ['shown', 'logo@x'],
    ['encoded', 'map&key@x'],
    ['hidden', null],
    ['background', null],
    ['photo', null],
    ['program', null],
    ['disguised', null],
    ['drawing', null],
    ['second', null],
  ]);
});

it('treats text files, invitations and forwarded messages as files, and does not trust their names', () => {
  const { text, attachments } = show(
    box(
      'mixed',
      part('text/plain', { id: 'notes', name: 'notes.txt' }),
      part('text/calendar'),
      part('message/rfc822', { parts: [part('text/plain', { id: 'inner' })] }),
      part('application/x-msdownload', { name: 'photo\u{202e}gpj.exe' }),
    ),
  );
  expect(text).toBe('');
  expect(attachments.map(({ name }) => name)).toEqual([
    'notes.txt',
    'Invitation.ics',
    'Attached message.eml',
    'photogpj.exe',
  ]);
});

it('names a file by itself when nobody else did, whatever type it claims', () => {
  expect(show(box('mixed', part('constructor'))).attachments[0]?.name).toBe('Unnamed file');
});

it('shows only the beginning of a message that is too long', () => {
  const { text } = show(part('text/plain'), { 'text/plain': 'a'.repeat(5_000_000) });
  expect(text.slice(0, 80)).toMatch(/^\[This message is very long.*\]\n\na+$/);
  expect(text.length).toBeLessThan(2_100_000);
});

it('lists the pictures that belong to the missing end of a long message', () => {
  const root = box('related', part('text/html'), part('image/png', { contentId: 'end@x', name: 'end.png' }));
  const html = `<p>${'a'.repeat(5_000_000)}</p><img src="cid:end@x">`;
  expect(show(root, { 'text/html': html }).attachments).toMatchObject([{ name: 'end.png', contentId: null }]);
});

it('reads text that is UTF-8, whatever its header says, and text that is not', () => {
  const utf8 = new TextEncoder().encode('Grüße');
  expect(decodeText(utf8, 'iso-8859-1')).toBe('Grüße');
  const latin = Uint8Array.from([0x47, 0x72, 0xfc, 0xdf, 0x65]);
  expect(decodeText(latin, 'iso-8859-1')).toBe('Grüße');
  expect(decodeText(latin, 'no-such-charset')).toBe('Grüße');
  const japanese = Uint8Array.from([0x1b, 0x24, 0x42, 0x24, 0x22, 0x1b, 0x28, 0x42]);
  expect(decodeText(japanese, 'iso-2022-jp')).toBe('あ');
});

it('reads headers in all their forms', () => {
  const headers = (fields: Record<string, string>) =>
    readHeaders(Object.entries(fields).map(([name, value]) => ({ name, value })));
  expect(
    headers({
      FROM: '=?utf-8?q?Zo=C3=AB?= <zoe@example.com>',
      To: 'Team: a@example.com, "B, C" <b@example.com>;',
      Subject: '=?utf-8?b?R3LDvMOfZQ==?=',
      'Message-Id': ' <m3@x> ',
      References: '<m1@x>\r\n <m2@x>',
      'In-Reply-To': '<m2@x>',
    }),
  ).toEqual({
    from: { name: 'Zoë', email: 'zoe@example.com' },
    replyTo: [],
    to: [
      { name: '', email: 'a@example.com' },
      { name: 'B, C', email: 'b@example.com' },
    ],
    cc: [],
    bcc: [],
    subject: 'Grüße',
    messageId: '<m3@x>',
    references: ['<m1@x>', '<m2@x>'],
    bulk: false,
  });
  expect(headers({ 'In-Reply-To': '<m2@x>' }).references).toEqual(['<m2@x>']);
  expect(headers({}).from).toEqual({ name: 'Unknown sender', email: '' });
  // This character shows everything after it backwards, also the address beside the name.
  const turned = headers({ From: '"Dana\u{202e}" <dana@example.com>', Subject: 'Rates\u{202e}' });
  expect(turned).toMatchObject({ from: { name: 'Dana', email: 'dana@example.com' }, subject: 'Rates' });
  expect(headers({ 'List-Id': 'News <news.example.com>' }).bulk).toBe(true);
  expect(headers({ 'Auto-Submitted': 'no' }).bulk).toBe(false);
});
