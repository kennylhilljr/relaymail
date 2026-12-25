import PostalMime from 'postal-mime';
import { expect, it } from 'vitest';
import type { OutgoingMessage } from '../schemas';
import { buildMime } from './mime';

const mail: OutgoingMessage = {
  id: 'out-1',
  from: { name: 'Alex Rivera', email: 'alex@harborline.example' },
  to: [
    { name: 'Müller, Hans "Hansi"', email: 'hans@fjordfreight.example' },
    { name: 'Whitfield, Dana', email: 'dana@harborline.example' },
  ],
  cc: [{ name: '', email: 'tom@harborline.example' }],
  bcc: [{ name: 'Mei', email: 'mei@harborline.example' }],
  subject: 'Rates for Q3',
  text: 'Hi',
  html: '<p>Hi</p>',
  attachments: [],
  threadId: null,
  inReplyTo: null,
  references: [],
};
const date = Date.UTC(2026, 11, 24, 15, 30);
const build = (fields: Partial<OutgoingMessage>, bcc = true) =>
  buildMime({ ...mail, ...fields }, { bcc, date });
const parse = (fields: Partial<OutgoingMessage>) => PostalMime.parse(build(fields));

it('writes names, recipients and the date so that they read back the same', async () => {
  const email = await parse({});
  expect(email).toMatchObject({
    from: { name: 'Alex Rivera', address: 'alex@harborline.example' },
    to: [
      { name: 'Müller, Hans "Hansi"', address: 'hans@fjordfreight.example' },
      { name: 'Whitfield, Dana', address: 'dana@harborline.example' },
    ],
    cc: [{ name: '', address: 'tom@harborline.example' }],
    bcc: [{ name: 'Mei', address: 'mei@harborline.example' }],
    messageId: '<out-1@harborline.example>',
    date: '2026-12-24T15:30:00.000Z',
  });
});

it('keeps text as it was written, in lines no server will break', async () => {
  const text = `${'Größe = 2 × 3 🚚 '.repeat(40)}\nends with a space \n.\n\tDone`;
  const html = `<p title="${'x'.repeat(1200)}">1 = 1 &amp; ü</p>`;
  const subject = `Größe 🚚 ${'und noch etwas '.repeat(20)}`.trim();
  const raw = build({ text, html, subject });
  expect(raw).toMatch(/^[\t\r\n -~]*$/);
  expect(Math.max(...raw.split('\r\n').map((line) => line.length))).toBeLessThanOrEqual(78);
  const email = await PostalMime.parse(raw);
  expect(email.text?.trimEnd()).toBe(text);
  expect(email.html?.trimEnd()).toBe(html);
  expect(email.subject).toBe(subject);
});

it('does not let a name, a subject or a header from another message add headers', async () => {
  const email = await parse({
    subject: 'Hello\r\nBcc: thief@example.com',
    to: [{ name: 'Dana\r\nX-Evil: 1', email: 'dana@harborline.example' }],
    inReplyTo: '<a@b>\r\nX-Evil: 1',
    references: ['<fine@b>', 'broken id', '<x>\r\nX-Evil: 1'],
    attachments: [
      { name: 'a.txt"\r\nX-Evil: 1', mimeType: 'text/x\r\nX-Evil: 1', contentId: null, base64: 'aGk=' },
    ],
  });
  expect(email.headers.map(({ key }) => key)).not.toContain('x-evil');
  expect(email.subject).toBe('Hello Bcc: thief@example.com');
  expect(email.bcc).toHaveLength(1);
  expect(email.inReplyTo).toBeUndefined();
  expect(email.references).toBe('<fine@b>');
  expect(email.attachments).toMatchObject([{ mimeType: 'application/octet-stream' }]);
});

it('sends pictures with the text and files beside it', async () => {
  const longName = `${'运费报价🚚'.repeat(40)}.pdf`;
  const email = await parse({
    html: '<p><img src="cid:picture"></p>',
    attachments: [
      {
        name: 'Übersicht (neu).pdf',
        mimeType: 'application/pdf',
        contentId: null,
        base64: btoa('a'.repeat(200)),
      },
      { name: 'map.png', mimeType: 'image/png', contentId: 'picture', base64: btoa('png') },
      { name: longName, mimeType: 'application/pdf', contentId: null, base64: btoa('pdf') },
    ],
  });
  expect(email.attachments).toMatchObject([
    { filename: 'map.png', contentId: '<picture>', disposition: 'inline', related: true },
    { filename: 'Übersicht (neu).pdf', mimeType: 'application/pdf', disposition: 'attachment' },
    { filename: longName },
  ]);
  expect(new TextDecoder().decode(email.attachments[1]?.content as ArrayBuffer)).toBe('a'.repeat(200));
  expect(email.text?.trim()).toBe('Hi');
});

it('tells nobody about hidden recipients when it goes out over SMTP', () => {
  expect(build({}, false)).not.toContain('mei@');
  const onlyHidden = build({ to: [], cc: [] }, false);
  expect(onlyHidden).toContain('To: undisclosed-recipients:;');
  expect(onlyHidden).not.toContain('mei@');
});
