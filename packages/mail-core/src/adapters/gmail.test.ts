import { Hono, type Context } from 'hono';
import PostalMime from 'postal-mime';
import { expect, it } from 'vitest';
import type { Account, Folder, FolderRole, MailChange, OutgoingMessage, SyncPage } from '../schemas';
import { toBase64 } from './bytes';
import { createGmailAdapter } from './gmail';
import type { SendRequest } from './request';
import { ChangeRejectedError, SyncExpiredError, UncertainError, type MailAdapter } from './types';

const account: Account = {
  id: 'gmail-1',
  provider: 'gmail',
  name: 'Alex Rivera',
  email: 'alex@harborline.example',
  color: 'blue',
  signature: '',
};

interface Stored {
  id: string;
  threadId: string;
  labelIds: string[];
  internalDate: string;
  payload: unknown;
}

const encode = (text: string) =>
  toBase64(new TextEncoder().encode(text)).replaceAll('+', '-').replaceAll('/', '_');

const plainMail = (text: string) => ({
  mimeType: 'text/plain',
  headers: [
    { name: 'From', value: 'Sarah Chen <sarah@harborline.example>' },
    { name: 'Subject', value: 'Rates' },
  ],
  body: { size: text.length, data: encode(text) },
});

const refusal = (status: number, reason: string) =>
  Response.json({ error: { code: status, message: reason, errors: [{ reason }] } }, { status });

/** Does what Gmail does for the requests this adapter makes, and adds up what they cost. */
function fakeGmail() {
  const mailbox = new Map<string, Stored>();
  const files = new Map<string, string>();
  const history: object[] = [];
  const bills: { at: number; units: number }[] = [];
  const requests: string[] = [];
  const sent: { threadId?: string; raw: string }[] = [];
  const troubles: { path: RegExp; answer: () => Response }[] = [];
  let time = Date.UTC(2026, 11, 24);
  const pay = (units: number) => bills.push({ at: time, units });

  function deliver(id: string, fields: Partial<Stored> = {}) {
    const labelIds = ['INBOX', 'UNREAD'];
    const message = {
      id,
      threadId: id,
      labelIds,
      internalDate: String(time),
      payload: plainMail(`Text of ${id}`),
    };
    mailbox.set(id, { ...message, ...fields });
    history.push({ messagesAdded: [{ message: { ...message, ...fields } }] });
  }
  function relabel(id: string, add: string[], remove: string[] = []): boolean {
    const message = mailbox.get(id);
    if (!message) return false;
    message.labelIds = [...new Set([...message.labelIds, ...add])].filter((label) => !remove.includes(label));
    if (add.length > 0) history.push({ labelsAdded: [{ message, labelIds: add }] });
    if (remove.length > 0) history.push({ labelsRemoved: [{ message, labelIds: remove }] });
    return true;
  }
  function destroy(id: string) {
    history.push({ messagesDeleted: [{ message: mailbox.get(id) }] });
    mailbox.delete(id);
  }

  const app = new Hono();
  const me = app.basePath('/gmail/v1/users/me');
  me.get('/profile', (c) => {
    pay(1);
    return c.json({ historyId: String(history.length) });
  });
  me.get('/labels', (c) => {
    pay(1);
    const color = { backgroundColor: '#16a766' };
    return c.json({
      labels: [
        { id: 'INBOX', name: 'INBOX', type: 'system' },
        { id: 'Label_7', name: 'Rates', type: 'user', color },
      ],
    });
  });
  me.get('/history', (c) => {
    pay(2);
    // Two records to a page, so that every test with some history reads several pages.
    const start = Number(c.req.query('pageToken') ?? c.req.query('startHistoryId'));
    const nextPageToken = start + 2 < history.length ? String(start + 2) : undefined;
    return c.json({
      historyId: String(history.length),
      history: history.slice(start, start + 2),
      nextPageToken,
    });
  });
  me.get('/messages', (c) => {
    pay(5);
    const start = Number(c.req.query('pageToken') ?? 0);
    const end = start + Number(c.req.query('maxResults'));
    const newestFirst = [...mailbox.values()].reverse().map(({ id, threadId }) => ({ id, threadId }));
    const nextPageToken = end < newestFirst.length ? String(end) : undefined;
    return c.json({ messages: newestFirst.slice(start, end), nextPageToken });
  });
  me.get('/messages/:id', (c) => {
    pay(60);
    const message = mailbox.get(c.req.param('id'));
    return message ? c.json(message) : refusal(404, 'notFound');
  });
  me.get('/messages/:id/attachments/:file', (c) => {
    pay(20);
    return c.json({ data: files.get(c.req.param('file')) });
  });
  me.get('/threads/:id', (c) => {
    pay(120);
    const messages = [...mailbox.values()].filter(({ threadId }) => threadId === c.req.param('id'));
    return messages.length > 0 ? c.json({ messages }) : refusal(404, 'notFound');
  });
  const modify = async (c: Context, ids?: string[]) => {
    const body = await c.req.json<{ ids?: string[]; addLabelIds: string[]; removeLabelIds: string[] }>();
    const known = (ids ?? body.ids ?? []).map((id) => relabel(id, body.addLabelIds, body.removeLabelIds));
    return ids && !known[0] ? refusal(404, 'notFound') : c.json({});
  };
  me.post('/messages/batchModify', (c) => {
    pay(50);
    return modify(c);
  });
  me.post('/messages/:id/modify', (c) => {
    pay(5);
    return modify(c, [c.req.param('id')]);
  });
  app.post('/upload/gmail/v1/users/me/messages/send', async (c) => {
    pay(100);
    const [, boundary] = /boundary="(.+)"/.exec(c.req.header('Content-Type') ?? '')!;
    const [, settings = '', message = ''] = (await c.req.text()).split(`--${boundary}`);
    const { threadId } = JSON.parse(settings.split('\r\n\r\n')[1]!) as { threadId?: string };
    if (threadId && ![...mailbox.values()].some((known) => known.threadId === threadId))
      return refusal(404, 'notFound');
    sent.push({ threadId, raw: message.slice(message.indexOf('\r\n\r\n') + 4) });
    const id = `sent${sent.length}`;
    deliver(id, { threadId: threadId ?? id, labelIds: ['SENT'] });
    return c.json({ id, threadId: threadId ?? id, labelIds: ['SENT'] });
  });

  const send: SendRequest = async (url, init) => {
    const path = url.replace(/^.*\/users\/me/, '');
    requests.push(path);
    const index = troubles.findIndex((trouble) => trouble.path.test(path));
    const [trouble] = index < 0 ? [] : troubles.splice(index, 1);
    return trouble ? trouble.answer() : app.request(url, init);
  };
  const clock = {
    now: () => time,
    sleep: async (ms: number) => Promise.resolve(void (time += ms)),
  };
  const sum = (entries: typeof bills) => entries.reduce((total, { units }) => total + units, 0);
  return {
    adapter: createGmailAdapter(account, send, clock),
    deliver,
    relabel,
    destroy,
    files,
    requests,
    sent,
    labels: (id: string) => mailbox.get(id)?.labelIds,
    /** The next request to this path gets this answer. */
    trouble: (path: RegExp, answer: () => Response) => troubles.push({ path, answer }),
    mostInAMinute: () =>
      Math.max(...bills.map(({ at }) => sum(bills.filter((bill) => bill.at >= at && bill.at < at + 60_000)))),
  };
}

async function syncAll(adapter: MailAdapter): Promise<{ pages: SyncPage[]; cursor: string }> {
  const pages: SyncPage[] = [];
  let cursor: string | null = null;
  do {
    const page: SyncPage = await adapter.sync(cursor);
    pages.push(page);
    ({ cursor } = page);
  } while (pages.at(-1)?.more && pages.length < 500);
  return { pages, cursor };
}

const idsOf = (messages: readonly { id: string }[]) => messages.map(({ id }) => id.replace('gmail-1/', ''));

it('loads the newest mail first and stays within Gmail’s limits', async () => {
  const gmail = fakeGmail();
  // Every third message belongs to the conversation two before it.
  for (let n = 1; n <= 150; n++) gmail.deliver(`m${n}`, n % 3 === 0 ? { threadId: `m${n - 2}` } : {});
  const { pages } = await syncAll(gmail.adapter);
  const [first] = pages;
  expect(idsOf(first!.messages)).toEqual(expect.arrayContaining(['m150', 'm149', 'm148', 'm131']));
  expect(first!.folders?.map(({ role }) => role)).toEqual(['inbox', 'archive', 'sent', 'spam', 'trash']);
  expect(first!.labels).toEqual([
    { id: 'gmail-1/Label_7', accountId: 'gmail-1', name: 'Rates', color: 'green' },
  ]);

  const loaded = pages.flatMap(({ messages }) => idsOf(messages));
  expect(loaded).toHaveLength(150);
  expect(new Set(loaded).size).toBe(150);
  expect(gmail.requests).toContain('/messages/m149?format=full');
  expect(gmail.requests).toContain('/threads/m148?format=full');
  expect(gmail.mostInAMinute()).toBeLessThanOrEqual(6000);
});

it('loads everything again when it starts over', async () => {
  const gmail = fakeGmail();
  for (let n = 1; n <= 50; n++) gmail.deliver(`m${n}`, n % 2 === 0 ? { threadId: `m${n - 1}` } : {});
  await syncAll(gmail.adapter);
  const { pages } = await syncAll(gmail.adapter);
  expect(new Set(pages.flatMap(({ messages }) => idsOf(messages))).size).toBe(50);
});

it('reads text, pictures, files and labels', async () => {
  const gmail = fakeGmail();
  gmail.files.set('long', encode('<p>Grüße <img src="cid:logo@x"></p>'));
  const name = (value: string) => ({ name: 'Content-Type', value });
  gmail.deliver('m1', {
    labelIds: ['INBOX', 'IMPORTANT', 'STARRED', 'Label_7'],
    internalDate: '1766570000000',
    payload: {
      mimeType: 'multipart/mixed',
      headers: [
        { name: 'from', value: '"Chen, Sarah" <sarah@harborline.example>' },
        { name: 'TO', value: 'Alex <alex@harborline.example>' },
        { name: 'Subject', value: 'Rates' },
        { name: 'Message-ID', value: '<m1@mail.example>' },
      ],
      parts: [
        {
          partId: '0',
          mimeType: 'multipart/related',
          parts: [
            {
              partId: '0.0',
              mimeType: 'text/html',
              headers: [name('text/html; charset="iso-8859-1"')],
              body: { size: 40, attachmentId: 'long' },
            },
            {
              partId: '0.1',
              mimeType: 'image/png',
              filename: 'logo.png',
              headers: [{ name: 'Content-ID', value: '<logo@x>' }],
              body: { size: 9, attachmentId: 'logo' },
            },
          ],
        },
        {
          partId: '1',
          mimeType: 'application/pdf',
          filename: 'rates.pdf',
          body: { size: 1200, attachmentId: 'pdf' },
        },
      ],
    },
  });
  const { messages } = await gmail.adapter.sync(null);
  expect(messages).toEqual([
    {
      id: 'gmail-1/m1',
      accountId: 'gmail-1',
      threadId: 'gmail-1/m1',
      folderId: 'gmail-1/inbox',
      labelIds: ['gmail-1/Label_7'],
      from: { name: 'Chen, Sarah', email: 'sarah@harborline.example' },
      replyTo: [],
      to: [{ name: 'Alex', email: 'alex@harborline.example' }],
      cc: [],
      bcc: [],
      subject: 'Rates',
      text: 'Grüße',
      html: '<p>Grüße <img src="cid:logo@x"></p>',
      sentAt: 1766570000000,
      read: true,
      starred: true,
      attachments: [
        { id: '0.1', name: 'logo.png', mimeType: 'image/png', size: 9, contentId: 'logo@x' },
        { id: '1', name: 'rates.pdf', mimeType: 'application/pdf', size: 1200, contentId: null },
      ],
      messageId: '<m1@mail.example>',
      references: [],
      bulk: false,
    },
  ]);
  gmail.files.set('pdf', encode('%PDF ÿÿÿ'));
  const [, pdf] = messages[0]!.attachments;
  const base64 = await gmail.adapter.fetchAttachment('gmail-1/m1', pdf!);
  expect(new TextDecoder().decode(Uint8Array.from(atob(base64), (char) => char.charCodeAt(0)))).toBe(
    '%PDF ÿÿÿ',
  );
});

it('reports what was done in another program', async () => {
  const gmail = fakeGmail();
  for (const id of ['a', 'b', 'c', 'd', 'e', 'f']) gmail.deliver(id);
  gmail.deliver('old', { labelIds: ['Label_7'] });
  const { cursor } = await syncAll(gmail.adapter);

  gmail.relabel('a', ['STARRED'], ['UNREAD']);
  gmail.relabel('a', [], ['STARRED']);
  gmail.relabel('b', ['Label_7', 'IMPORTANT']);
  gmail.relabel('c', ['TRASH'], ['INBOX']);
  gmail.relabel('d', [], ['INBOX']);
  gmail.destroy('e');
  gmail.relabel('old', ['INBOX']);
  gmail.deliver('draft', { labelIds: ['DRAFT'] });
  gmail.deliver('f2', { threadId: 'f' });
  gmail.deliver('g');
  const page = await gmail.adapter.sync(cursor);
  expect(page.edits).toEqual([
    { type: 'star', starred: false, messageIds: ['gmail-1/a'] },
    { type: 'read', read: true, messageIds: ['gmail-1/a'] },
    { type: 'label', labelId: 'gmail-1/Label_7', on: true, messageIds: ['gmail-1/b'] },
    { type: 'move', folderId: 'gmail-1/trash', messageIds: ['gmail-1/c'] },
    { type: 'move', folderId: 'gmail-1/archive', messageIds: ['gmail-1/d'] },
    { type: 'move', folderId: 'gmail-1/inbox', messageIds: ['gmail-1/old'] },
  ]);
  expect(page.removed).toEqual([{ id: 'gmail-1/e', folderId: null }]);
  expect(idsOf(page.messages)).toEqual(['old', 'f', 'f2', 'g']);
  expect(page.more).toBe(false);
  expect(await gmail.adapter.sync(page.cursor)).toMatchObject({
    messages: [],
    removed: [],
    edits: [],
    more: false,
  });
});

it('puts a message that comes back from the Trash where it was', async () => {
  const gmail = fakeGmail();
  gmail.deliver('mine', { labelIds: ['SENT'] });
  gmail.deliver('theirs', { labelIds: ['CATEGORY_UPDATES'] });
  const { cursor } = await syncAll(gmail.adapter);
  for (const id of ['mine', 'theirs']) {
    gmail.relabel(id, ['TRASH']);
    gmail.relabel(id, [], ['TRASH']);
  }
  const { edits } = await gmail.adapter.sync(cursor);
  expect(edits).toEqual([
    { type: 'move', folderId: 'gmail-1/sent', messageIds: ['gmail-1/mine'] },
    { type: 'move', folderId: 'gmail-1/archive', messageIds: ['gmail-1/theirs'] },
  ]);
});

it('splits a flood of news into pages', async () => {
  const gmail = fakeGmail();
  const { cursor } = await syncAll(gmail.adapter);
  for (let n = 1; n <= 25; n++) gmail.deliver(`m${n}`);
  gmail.destroy('m3');
  const first = await gmail.adapter.sync(cursor);
  const second = await gmail.adapter.sync(first.cursor);
  const third = await gmail.adapter.sync(second.cursor);
  expect([first, second, third].map(({ messages, more }) => [messages.length, more])).toEqual([
    [9, true],
    [10, true],
    [5, false],
  ]);
});

it('starts over when Gmail has forgotten the bookmark', async () => {
  const gmail = fakeGmail();
  const { cursor } = await syncAll(gmail.adapter);
  gmail.trouble(/history/, () => refusal(404, 'notFound'));
  await expect(gmail.adapter.sync(cursor)).rejects.toBeInstanceOf(SyncExpiredError);
  await expect(gmail.adapter.sync('from another version')).rejects.toBeInstanceOf(SyncExpiredError);
});

const folder = (role: FolderRole): Folder => ({
  id: `gmail-1/${role}`,
  accountId: 'gmail-1',
  name: role,
  parentId: null,
  role,
});

it('turns edits into labels', async () => {
  const gmail = fakeGmail();
  gmail.deliver('a');
  const messageIds = ['gmail-1/a'];
  const steps: [MailChange, string[]][] = [
    [{ type: 'read', messageIds, read: true }, ['INBOX']],
    [{ type: 'star', messageIds, starred: true }, ['INBOX', 'STARRED']],
    [{ type: 'label', messageIds, labelId: 'gmail-1/Label_7', on: true }, ['INBOX', 'STARRED', 'Label_7']],
    [{ type: 'star', messageIds, starred: false }, ['INBOX', 'Label_7']],
    [{ type: 'move', messageIds, from: folder('inbox'), to: folder('trash') }, ['Label_7', 'TRASH']],
    [{ type: 'move', messageIds, from: folder('trash'), to: folder('archive') }, ['Label_7']],
    [{ type: 'move', messageIds, from: folder('archive'), to: folder('inbox') }, ['Label_7', 'INBOX']],
  ];
  for (const [change, labels] of steps) {
    await gmail.adapter.apply(change);
    expect(gmail.labels('a')).toEqual(labels);
  }
  // Deleted elsewhere is not a problem, an answer that will never change is.
  await gmail.adapter.apply({ type: 'read', messageIds: ['gmail-1/gone'], read: true });
  gmail.trouble(/modify/, () => refusal(400, 'invalidArgument'));
  const refused = gmail.adapter.apply({ type: 'read', messageIds, read: true });
  await expect(refused).rejects.toBeInstanceOf(ChangeRejectedError);
});

it('edits many messages with one request', async () => {
  const gmail = fakeGmail();
  const ids = Array.from({ length: 40 }, (_, n) => `m${n}`);
  for (const id of ids) gmail.deliver(id);
  await gmail.adapter.apply({ type: 'read', messageIds: ids.map((id) => `gmail-1/${id}`), read: true });
  expect(gmail.requests).toEqual(['/messages/batchModify']);
  expect(ids.every((id) => gmail.labels(id)?.join() === 'INBOX')).toBe(true);
});

const mail: OutgoingMessage = {
  id: 'out-1',
  from: { name: 'Alex Rivera', email: 'alex@harborline.example' },
  to: [{ name: 'Sarah', email: 'sarah@harborline.example' }],
  cc: [],
  bcc: [{ name: '', email: 'mei@harborline.example' }],
  subject: 'Re: Rates',
  text: 'Fine with me',
  html: '<p>Fine with me</p>',
  attachments: [],
  threadId: 'gmail-1/a',
  inReplyTo: '<a@mail.example>',
  references: ['<a@mail.example>'],
};

it('sends a reply into its conversation and returns Gmail’s copy', async () => {
  const gmail = fakeGmail();
  gmail.deliver('a');
  const copy = await gmail.adapter.send(mail);
  expect(copy).toMatchObject({
    id: 'gmail-1/sent1',
    threadId: 'gmail-1/a',
    folderId: 'gmail-1/sent',
    read: true,
  });
  expect(copy.text).toBe('Text of sent1');
  expect(gmail.sent[0]?.threadId).toBe('a');
  expect(await PostalMime.parse(gmail.sent[0]!.raw)).toMatchObject({
    subject: 'Re: Rates',
    bcc: [{ address: 'mei@harborline.example' }],
    inReplyTo: '<a@mail.example>',
  });
});

it('sends a reply as a new message when its conversation is gone', async () => {
  const gmail = fakeGmail();
  expect(await gmail.adapter.send(mail)).toMatchObject({ threadId: 'gmail-1/sent1' });
  expect(gmail.sent).toHaveLength(1);
});

it('counts a message as sent even when it can’t be read back', async () => {
  const gmail = fakeGmail();
  gmail.deliver('a');
  gmail.trouble(/messages\/sent1/, () => {
    throw new TypeError('fetch failed');
  });
  expect(await gmail.adapter.send(mail)).toMatchObject({
    id: 'gmail-1/sent1',
    threadId: 'gmail-1/a',
    folderId: 'gmail-1/sent',
    text: 'Fine with me',
  });
});

it('does not call a message unsent when the connection breaks in the middle of the answer', async () => {
  const gmail = fakeGmail();
  gmail.deliver('a');
  gmail.trouble(/messages\/send/, () => new Response('{"id": "sen'));
  await expect(gmail.adapter.send(mail)).rejects.toBeInstanceOf(UncertainError);
});
