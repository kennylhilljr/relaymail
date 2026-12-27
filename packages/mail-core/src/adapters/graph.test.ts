import { Hono } from 'hono';
import PostalMime from 'postal-mime';
import { expect, it } from 'vitest';
import type { Account, Folder, FolderRole, MailChange, OutgoingMessage, SyncPage } from '../schemas';
import { createGraphAdapter } from './graph';
import type { SendRequest } from './request';
import { ChangeRejectedError, SyncExpiredError, type MailAdapter } from './types';

const account: Account = {
  id: 'ms-1',
  provider: 'microsoft',
  name: 'Alex Rivera',
  email: 'alex@harborline.example',
  color: 'blue',
  signature: '',
};

type Entry = { id: string } & Record<string, unknown>;

const person = (name: string) => ({
  emailAddress: { name, address: `${name.toLowerCase()}@harborline.example` },
});

const message = (id: string, fields: object = {}): Entry => ({
  id,
  '@odata.etag': 'W/"1"',
  conversationId: `talk-${id}`,
  subject: 'Rates',
  body: { contentType: 'text', content: `Text of ${id}` },
  receivedDateTime: '2026-12-20T10:00:00Z',
  isRead: false,
  isDraft: false,
  hasAttachments: false,
  flag: { flagStatus: 'notFlagged' },
  categories: [],
  from: person('Sarah'),
  toRecipients: [person('Alex')],
  ccRecipients: [],
  bccRecipients: [],
  replyTo: [],
  internetMessageId: `<${id}@mail.example>`,
  internetMessageHeaders: null,
  ...fields,
});

const refusal = (status: number, code: string) =>
  Response.json({ error: { code, message: `Outlook says ${code}` } }, { status });

const GRAPH = 'https://graph.microsoft.com/v1.0/me';
const WELL_KNOWN: Record<string, string> = {
  inbox: 'F-inbox',
  sentitems: 'F-sent',
  deleteditems: 'F-trash',
  junkemail: 'F-spam',
  drafts: 'F-drafts',
};
const ROOT_FOLDERS = [
  { id: 'F-inbox', displayName: 'Inbox', parentFolderId: 'root', childFolderCount: 0 },
  { id: 'F-drafts', displayName: 'Drafts', parentFolderId: 'root', childFolderCount: 0 },
  { id: 'F-sent', displayName: 'Sent Items', parentFolderId: 'root', childFolderCount: 0 },
  {
    '@odata.type': '#microsoft.graph.mailSearchFolder',
    id: 'F-search',
    displayName: 'Unread',
    childFolderCount: 0,
  },
  { id: 'F-projects', displayName: 'Projects', parentFolderId: 'root', childFolderCount: 1 },
  { id: 'F-trash', displayName: 'Deleted Items', parentFolderId: 'root', childFolderCount: 0 },
  { id: 'F-spam', displayName: 'Junk Email', parentFolderId: 'root', childFolderCount: 0 },
];
const PROJECT_FOLDERS = [
  { id: 'F-rates', displayName: 'Rates', parentFolderId: 'F-projects', childFolderCount: 0 },
];

/** Answers like Microsoft Graph. What a folder has to report is a list that tests add to. */
function fakeGraph() {
  const news = new Map<string, Entry[]>();
  const messages = new Map<string, Entry>();
  const files = new Map<string, object[]>();
  const requests: string[] = [];
  const bodies: string[] = [];
  const pieces: Uint8Array[] = [];
  const troubles: { path: RegExp; answer: () => Response }[] = [];
  let running = 0;
  let mostAtOnce = 0;

  /** Adds messages to a folder, as if they had just arrived there. */
  function deliver(folder: string, ...entries: Entry[]) {
    for (const entry of entries) messages.set(entry.id, entry);
    news.set(folder, [...(news.get(folder) ?? []), ...entries]);
  }
  /** Adds an entry to what a folder reports without changing the message. */
  function report(folder: string, ...entries: Entry[]) {
    news.set(folder, [...(news.get(folder) ?? []), ...entries]);
  }

  const app = new Hono();
  const me = app.basePath('/v1.0/me');
  me.get('/mailFolders', (c) => {
    const start = Number(c.req.query('$skip') ?? 0);
    const next = start + 4 < ROOT_FOLDERS.length ? `${GRAPH}/mailFolders?$skip=${start + 4}` : undefined;
    return c.json({ value: ROOT_FOLDERS.slice(start, start + 4), '@odata.nextLink': next });
  });
  me.get('/mailFolders/:id', (c) => {
    const id = WELL_KNOWN[c.req.param('id')];
    return id ? c.json({ id }) : refusal(404, 'ErrorFolderNotFound');
  });
  me.get('/mailFolders/F-projects/childFolders', (c) => c.json({ value: PROJECT_FOLDERS }));
  me.get('/mailFolders/:id/messages/delta', (c) => {
    // Two entries to a page, so that most tests read several.
    const id = c.req.param('id');
    const entries = news.get(id) ?? [];
    const end = Math.min(Number(c.req.query('token') ?? 0) + 2, entries.length);
    const link = `${GRAPH}/mailFolders/${id}/messages/delta?token=${end}`;
    const kind = end < entries.length ? '@odata.nextLink' : '@odata.deltaLink';
    return c.json({ value: entries.slice(Number(c.req.query('token') ?? 0), end), [kind]: link });
  });
  me.get('/outlook/masterCategories', (c) =>
    c.json({ value: [{ id: 'C1', displayName: 'Rates & fees', color: 'preset4' }] }),
  );
  me.get('/messages/:id', (c) => {
    const found = messages.get(c.req.param('id'));
    return found ? c.json(found) : refusal(404, 'ErrorItemNotFound');
  });
  me.patch('/messages/:id', async (c) => {
    const id = c.req.param('id');
    const found = messages.get(id);
    if (!found) return refusal(404, 'ErrorItemNotFound');
    messages.set(id, { ...found, ...(await c.req.json<object>()) });
    return c.json({});
  });
  me.delete('/messages/:id', (c) => {
    messages.delete(c.req.param('id'));
    return c.body(null, 204);
  });
  me.post('/messages/:id/move', async (c) => {
    const id = c.req.param('id');
    const { destinationId } = await c.req.json<{ destinationId: string }>();
    const found = messages.get(id);
    if (!found || destinationId === 'F-gone') return refusal(404, 'ErrorItemNotFound');
    messages.set(id, { ...found, folder: destinationId });
    return c.json({ id }, 201);
  });
  me.post('/messages', async (c) => {
    bodies.push(atob(await c.req.text()));
    const draft = { id: 'draft', conversationId: 'talk-new' };
    messages.set('draft', { ...draft, isDraft: true });
    return c.json(draft, 201);
  });
  me.post('/messages/:id/send', (c) => {
    messages.set('draft', { id: 'draft', isDraft: false });
    return c.body(null, 202);
  });
  me.get('/messages/:id/attachments', (c) => c.json({ value: files.get(c.req.param('id')) ?? [] }));
  me.get('/messages/:id/attachments/:file/$value', (c) => c.body('%PDF'));
  me.post('/messages/:id/attachments', async (c) => {
    bodies.push(await c.req.text());
    return c.json({ id: 'small-file' }, 201);
  });
  me.post('/messages/:id/attachments/createUploadSession', async (c) => {
    bodies.push(await c.req.text());
    return c.json({ uploadUrl: 'https://outlook.office.com/upload/1' }, 201);
  });
  app.put('/upload/1', async (c) => {
    const [, start, end, size] = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(c.req.header('Content-Range') ?? '')!;
    const piece = new Uint8Array(await c.req.arrayBuffer());
    if (piece.length !== Number(end) - Number(start) + 1) return refusal(400, 'InvalidContentRange');
    pieces.push(piece);
    return Number(end) + 1 === Number(size) ? c.body(null, 201) : c.json({ nextExpectedRanges: [end] });
  });

  const send: SendRequest = async (url, init) => {
    const path = decodeURIComponent(url.replace(GRAPH, ''));
    requests.push(`${init?.method ?? 'GET'} ${path}`);
    mostAtOnce = Math.max(mostAtOnce, ++running);
    // Real requests take a while, which is what lets them pile up.
    await new Promise((resolve) => setTimeout(resolve));
    running--;
    const index = troubles.findIndex((trouble) => trouble.path.test(path));
    const [trouble] = index < 0 ? [] : troubles.splice(index, 1);
    return trouble ? trouble.answer() : app.request(url, init);
  };
  return {
    adapter: createGraphAdapter(account, send, {
      now: () => Date.UTC(2026, 11, 24),
      sleep: async () => Promise.resolve(),
    }),
    deliver,
    report,
    messages,
    files,
    requests,
    bodies,
    pieces,
    mostAtOnce: () => mostAtOnce,
    /** The next request to this path gets this answer. */
    trouble: (path: RegExp, answer: () => Response) => troubles.push({ path, answer }),
  };
}

async function syncAll(adapter: MailAdapter, start: string | null = null) {
  const pages: SyncPage[] = [];
  let cursor = start;
  do {
    const page: SyncPage = await adapter.sync(cursor);
    pages.push(page);
    ({ cursor } = page);
  } while (pages.at(-1)?.more && pages.length < 100);
  return {
    pages,
    cursor,
    messages: pages.flatMap((page) => page.messages),
    edits: pages.flatMap((page) => page.edits),
    removed: pages.flatMap((page) => page.removed),
  };
}

it('fills the inbox first and then every folder that holds mail', async () => {
  const graph = fakeGraph();
  for (const id of ['i1', 'i2', 'i3', 'i4', 'i5']) graph.deliver('F-inbox', message(id));
  graph.deliver('F-rates', message('r1'));
  graph.deliver('F-sent', message('s1'), message('s2', { isDraft: true }));
  graph.deliver('F-drafts', message('d1'));
  const { pages, messages } = await syncAll(graph.adapter);
  const [first] = pages;
  expect(first!.folders?.map(({ id, role, parentId }) => [id, role, parentId])).toEqual([
    ['ms-1/F-inbox', 'inbox', null],
    ['ms-1/F-sent', 'sent', null],
    ['ms-1/F-projects', 'custom', null],
    ['ms-1/F-trash', 'trash', null],
    ['ms-1/F-spam', 'spam', null],
    ['ms-1/F-rates', 'custom', 'ms-1/F-projects'],
    ['ms-1/archive', 'archive', null],
  ]);
  expect(first!.labels).toEqual([
    { id: 'ms-1/category/Rates & fees', accountId: 'ms-1', name: 'Rates & fees', color: 'green' },
  ]);
  expect(first!.messages.map(({ id }) => id)).toEqual(['ms-1/i1', 'ms-1/i2']);
  expect(first!.more).toBe(true);
  expect(messages.map(({ id, folderId }) => `${folderId} ${id}`).sort()).toEqual([
    ...['i1', 'i2', 'i3', 'i4', 'i5'].map((id) => `ms-1/F-inbox ms-1/${id}`),
    'ms-1/F-rates ms-1/r1',
    'ms-1/F-sent ms-1/s1',
  ]);
  expect(graph.mostAtOnce()).toBe(4);
  const [start] = graph.requests.filter((request) => request.includes('/delta'));
  expect(start).toContain('$filter=receivedDateTime+ge+2025-12-24T00:00:00Z');
});

it('reads a message', async () => {
  const graph = fakeGraph();
  const headers = [
    { name: 'References', value: '<m0@mail.example>' },
    { name: 'List-Id', value: 'Rates <rates.harborline.example>' },
  ];
  graph.deliver(
    'F-inbox',
    message('i1', {
      body: { contentType: 'html', content: '<p>Hello <img src="cid:logo@x"></p>' },
      flag: { flagStatus: 'flagged' },
      categories: ['Rates & fees'],
      ccRecipients: [{ emailAddress: { name: 'tom@harborline.example', address: 'tom@harborline.example' } }],
      replyTo: [person('Dana')],
      internetMessageHeaders: headers,
    }),
  );
  graph.files.set('i1', [
    { id: 'P1', name: 'logo.png', contentType: 'image/png', size: 9, contentId: 'logo@x' },
    { id: 'P2', name: 'rates.pdf', contentType: 'application/pdf', size: 1200, contentId: null },
    { '@odata.type': '#microsoft.graph.itemAttachment', id: 'P3', name: 'Old rates', size: 300 },
  ]);
  const { messages } = await graph.adapter.sync(null);
  expect(messages).toEqual([
    {
      id: 'ms-1/i1',
      accountId: 'ms-1',
      threadId: 'ms-1/talk-i1',
      folderId: 'ms-1/F-inbox',
      labelIds: ['ms-1/category/Rates & fees'],
      from: { name: 'Sarah', email: 'sarah@harborline.example' },
      replyTo: [{ name: 'Dana', email: 'dana@harborline.example' }],
      to: [{ name: 'Alex', email: 'alex@harborline.example' }],
      cc: [{ name: '', email: 'tom@harborline.example' }],
      bcc: [],
      subject: 'Rates',
      text: 'Hello',
      html: '<p>Hello <img src="cid:logo@x"></p>',
      sentAt: Date.UTC(2026, 11, 20, 10),
      read: false,
      starred: true,
      attachments: [
        { id: 'P1', name: 'logo.png', mimeType: 'image/png', size: 9, contentId: 'logo@x' },
        { id: 'P2', name: 'rates.pdf', mimeType: 'application/pdf', size: 1200, contentId: null },
        { id: 'P3', name: 'Old rates.eml', mimeType: 'message/rfc822', size: 300, contentId: null },
      ],
      messageId: '<i1@mail.example>',
      references: ['<m0@mail.example>'],
      bulk: true,
    },
  ]);
  const [, pdf] = messages[0]!.attachments;
  expect(atob(await graph.adapter.fetchAttachment('ms-1/i1', pdf!))).toBe('%PDF');
});

it('cleans names and subjects, and shows only the beginning of a message that is too long', async () => {
  const graph = fakeGraph();
  // This character shows everything after it backwards, also the address beside the name.
  const from = { emailAddress: { name: 'Dana\u{202e}', address: 'dana@example.com' } };
  const body = { contentType: 'html', content: '<b>Rates</b>'.repeat(300_000) };
  graph.deliver('F-inbox', message('i1', { from, subject: 'Rates\u{202e}', body }));
  const { messages } = await graph.adapter.sync(null);
  expect(messages[0]).toMatchObject({ from: { name: 'Dana', email: 'dana@example.com' }, subject: 'Rates' });
  expect(messages[0]!.html!.length).toBeLessThan(2_100_000);
});

it('finds pictures even when Outlook refuses the short way to ask for them', async () => {
  const graph = fakeGraph();
  graph.deliver(
    'F-inbox',
    message('i1', { body: { contentType: 'html', content: '<img src="cid:logo@x">' } }),
  );
  graph.files.set('i1', [
    { id: 'P1', name: 'logo.png', contentType: 'image/png', size: 9, contentId: 'logo@x' },
  ]);
  graph.trouble(/contentId/, () => refusal(400, 'RequestBroker--ParseUri'));
  const { messages } = await graph.adapter.sync(null);
  expect(messages[0]?.attachments).toMatchObject([{ id: 'P1', contentId: 'logo@x' }]);
  expect(graph.requests).toContain('GET /messages/i1/attachments');
});

it('understands reports that only say what changed', async () => {
  const graph = fakeGraph();
  graph.deliver('F-inbox', message('i1'), message('i2'), message('i3'));
  const { cursor } = await syncAll(graph.adapter);
  graph.report('F-inbox', { id: 'i1', isRead: true }, { id: 'i2', flag: { flagStatus: 'flagged' } });
  graph.messages.set('i3', message('i3', { subject: 'New rates', categories: ['Rates & fees'] }));
  graph.report(
    'F-inbox',
    { id: 'i3', categories: ['Rates & fees'] },
    { id: 'gone', subject: 'Deleted by now' },
  );
  const { edits, messages, removed } = await syncAll(graph.adapter, cursor);
  expect(edits).toEqual([
    { type: 'read', read: true, messageIds: ['ms-1/i1'] },
    { type: 'star', starred: true, messageIds: ['ms-1/i2'] },
  ]);
  expect(messages).toMatchObject([
    { id: 'ms-1/i3', subject: 'New rates', labelIds: ['ms-1/category/Rates & fees'] },
  ]);
  expect(removed).toEqual([]);
});

it('says which folder a message left, because it may have moved to another one', async () => {
  const graph = fakeGraph();
  graph.deliver('F-inbox', message('i1'));
  const { cursor } = await syncAll(graph.adapter);
  // The same message is reported several times on one page, and the last report counts.
  graph.report('F-inbox', { id: 'i1', isRead: true }, { id: 'i1', '@removed': { reason: 'deleted' } });
  graph.deliver('F-projects', message('i1'));
  const { edits, messages, removed } = await syncAll(graph.adapter, cursor);
  expect(edits).toEqual([]);
  expect(removed).toEqual([{ id: 'ms-1/i1', folderId: 'ms-1/F-inbox' }]);
  expect(messages).toMatchObject([{ id: 'ms-1/i1', folderId: 'ms-1/F-projects' }]);
});

it('starts over when Outlook has forgotten the bookmark', async () => {
  const graph = fakeGraph();
  const { cursor } = await syncAll(graph.adapter);
  graph.trouble(/delta/, () => refusal(410, 'SyncStateNotFound'));
  await expect(graph.adapter.sync(cursor)).rejects.toBeInstanceOf(SyncExpiredError);
});

it('goes on when a folder disappears before it was read', async () => {
  const graph = fakeGraph();
  graph.deliver('F-spam', message('late'));
  graph.trouble(/F-rates\/messages\/delta/, () => refusal(404, 'ErrorItemNotFound'));
  const { messages, cursor } = await syncAll(graph.adapter);
  expect(messages.map(({ id }) => id)).toEqual(['ms-1/late']);
  expect(cursor).not.toContain('F-rates');
});

const folder = (id: string, role: FolderRole): Folder => ({
  id: `ms-1/${id}`,
  accountId: 'ms-1',
  name: id,
  parentId: null,
  role,
});
const inbox = folder('F-inbox', 'inbox');

it('sends edits to Outlook', async () => {
  const graph = fakeGraph();
  graph.deliver('F-inbox', message('i1', { categories: ['Urgent'] }));
  const messageIds = ['ms-1/i1'];
  const labelId = 'ms-1/category/Rates & fees';
  const steps: [MailChange, object][] = [
    [{ type: 'read', messageIds, read: true }, { isRead: true }],
    [{ type: 'star', messageIds, starred: true }, { flag: { flagStatus: 'flagged' } }],
    [{ type: 'label', messageIds, labelId, on: true }, { categories: ['Urgent', 'Rates & fees'] }],
    [{ type: 'label', messageIds, labelId, on: false }, { categories: ['Urgent'] }],
    [{ type: 'move', messageIds, from: inbox, to: folder('archive', 'archive') }, { folder: 'archive' }],
  ];
  for (const [change, result] of steps) {
    await graph.adapter.apply(change);
    expect(graph.messages.get('i1')).toMatchObject(result);
  }
  // A message that is gone needs no edit. One that is still there does, so a missing folder is a refusal.
  await graph.adapter.apply({ type: 'read', messageIds: ['ms-1/gone'], read: true });
  const move = graph.adapter.apply({ type: 'move', messageIds, from: inbox, to: folder('F-gone', 'custom') });
  await expect(move).rejects.toBeInstanceOf(ChangeRejectedError);
});

const mail: OutgoingMessage = {
  id: 'out-1',
  from: { name: 'Alex Rivera', email: 'alex@harborline.example' },
  to: [{ name: 'Sarah', email: 'sarah@harborline.example' }],
  cc: [],
  bcc: [{ name: '', email: 'mei@harborline.example' }],
  subject: 'Re: Größe',
  text: 'Fine',
  html: '<p>Fine</p>',
  attachments: [
    { name: 'note.txt', mimeType: 'text/plain', contentId: null, base64: btoa('small') },
    { name: 'plan.pdf', mimeType: 'application/pdf', contentId: null, base64: btoa('x'.repeat(5_000_000)) },
  ],
  threadId: 'ms-1/talk-i1',
  inReplyTo: '<i1@mail.example>',
  references: ['<i1@mail.example>'],
};

it('sends a message with small and large files', async () => {
  const graph = fakeGraph();
  const copy = await graph.adapter.send(mail);
  expect(copy).toMatchObject({
    id: 'ms-1/draft',
    threadId: 'ms-1/talk-i1',
    folderId: 'ms-1/F-sent',
    subject: 'Re: Größe',
    attachments: [
      { name: 'note.txt', size: 5 },
      { name: 'plan.pdf', size: 5_000_000 },
    ],
  });
  expect(await PostalMime.parse(graph.bodies[0]!)).toMatchObject({
    subject: 'Re: Größe',
    bcc: [{ address: 'mei@harborline.example' }],
    inReplyTo: '<i1@mail.example>',
    attachments: [],
  });
  expect(graph.pieces.map(({ length }) => length)).toEqual([3_276_800, 1_723_200]);
  expect(graph.messages.get('draft')).toEqual({ id: 'draft', isDraft: false });
});

it('cleans up a draft that was refused, but not one that may be on its way', async () => {
  const graph = fakeGraph();
  graph.trouble(/send$/, () => refusal(403, 'ErrorSendAsDenied'));
  await expect(graph.adapter.send(mail)).rejects.toThrow('ErrorSendAsDenied');
  expect(graph.messages.has('draft')).toBe(false);
  graph.trouble(/send$/, () => {
    throw new TypeError('fetch failed');
  });
  await expect(graph.adapter.send(mail)).rejects.toThrow('Check your Sent folder');
  expect(graph.messages.has('draft')).toBe(true);
});
