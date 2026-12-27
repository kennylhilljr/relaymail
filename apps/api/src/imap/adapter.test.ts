import {
  SignInNeededError,
  SyncExpiredError,
  SyncPageSchema,
  UnreachableError,
  type Folder,
  type MailAdapter,
  type MailChange,
  type Message,
  type OutgoingMessage,
} from '@relaymail/mail-core';
import { systemClock } from '@relaymail/mail-core/providers';
import type { MailServer } from '@relaymail/platform';
import { beforeEach, describe, expect, it } from 'vitest';
import { createMailServers, EMAIL, letter, MODERN, PASSWORD } from '../testing/mail-servers';
import { createImapAdapter } from './adapter';
import { connectImap } from './connection';

const ID = 'imap-1';
let time: number;

beforeEach(() => {
  time = Date.UTC(2026, 11, 24, 9);
});

/** Keeps a copy of the mailbox from what the adapter reports, the way the engine does. */
function createCopy(adapter: MailAdapter) {
  const messages = new Map<string, Message>();
  let folders: Folder[] = [];
  let cursor: string | null = null;
  const find = (subject: string) => {
    const found = [...messages.values()].find((message) => message.subject === subject);
    if (!found) throw new Error(`There is no message about ${subject}`);
    return found;
  };
  return {
    find,
    folder: (id: string) => folders.find((folder) => folder.id === `${ID}/${id}`)!,
    folders: () =>
      folders
        .map(({ name, role, parentId }) => `${role}: ${name}${parentId ? ` in ${parentId}` : ''}`)
        .sort(),
    /** Where each message is, what it is about, and its marks. */
    list: () =>
      [...messages.values()]
        .map(({ folderId, subject, read, starred }) => {
          const marks = `${read ? '' : ' (new)'}${starred ? ' (star)' : ''}`;
          return `${folderId.slice(ID.length + 1)}: ${subject}${marks}`;
        })
        .sort(),
    add: (message: Message) => messages.set(message.id, message),
    async sync() {
      let more = true;
      while (more) {
        const page = SyncPageSchema.parse(await adapter.sync(cursor));
        ({ cursor, more } = page);
        folders = page.folders ?? folders;
        for (const { id } of page.removed) messages.delete(id);
        for (const edit of page.edits) {
          for (const message of edit.messageIds.flatMap((id) => messages.get(id) ?? [])) {
            if (edit.type === 'read') message.read = edit.read;
            if (edit.type === 'star') message.starred = edit.starred;
          }
        }
        for (const message of page.messages) messages.set(message.id, message);
      }
    },
    /** Does the same to the copy as to the mailbox, and takes over the new ids. */
    async edit(subject: string, edit: { read: boolean } | { starred: boolean } | { to: string }) {
      const message = find(subject);
      const messageIds = [message.id];
      let change: MailChange;
      if ('read' in edit) change = { type: 'read', messageIds, read: edit.read };
      else if ('starred' in edit) change = { type: 'star', messageIds, starred: edit.starred };
      else {
        const [from, to] = [this.folder(message.folderId.slice(ID.length + 1)), this.folder(edit.to)];
        change = { type: 'move', messageIds, from, to };
        message.folderId = to.id;
      }
      const id = (await adapter.apply(change))[message.id] ?? message.id;
      messages.delete(message.id);
      messages.set(id, Object.assign(message, 'to' in edit ? { id } : edit));
    },
  };
}

interface Options {
  storage: object;
  plugins?: string[];
  password?: string;
  security?: MailServer['security'];
}

function open({ storage, plugins, password = PASSWORD, security = 'none' }: Options) {
  const mail = createMailServers({ plugins, storage });
  const servers = {
    ...mail.servers,
    imap: { ...mail.servers.imap, security },
    smtp: { ...mail.servers.smtp, security },
  };
  const clock = { now: () => time, sleep: systemClock.sleep };
  const adapter = createImapAdapter({ id: ID, servers, password, clock, network: mail.network });
  return { ...mail, adapter, copy: createCopy(adapter) };
}

const outgoing = (fields: Partial<OutgoingMessage> = {}): OutgoingMessage => ({
  id: 'out-1',
  from: { name: 'Alex Rivera', email: EMAIL },
  to: [{ name: 'Sarah Chen', email: 'sarah@harborline.example' }],
  cc: [],
  bcc: [],
  subject: 'Numbers',
  text: 'Two numbers: 25 and 15.',
  html: '<p>Two numbers: 25 and 15.</p>',
  attachments: [],
  threadId: null,
  inReplyTo: null,
  references: [],
  ...fields,
});

const storage = {
  INBOX: { messages: [{ raw: letter('Rates'), flags: ['\\Seen', '\\Flagged'] }, { raw: letter('Lunch') }] },
  '': {
    separator: '/',
    folders: {
      'Sent Items': { 'special-use': '\\Sent', messages: [{ raw: letter('Re: Rates'), flags: ['\\Seen'] }] },
      Projects: { folders: { Alpha: { messages: [{ raw: letter('Kickoff'), flags: ['\\Seen'] }] } } },
    },
  },
};

describe.each([
  { name: 'a modern server', plugins: MODERN },
  { name: 'a server without extensions', plugins: [] },
])('$name', ({ plugins }) => {
  it('hands over folders, messages and marks', async () => {
    const { copy } = open({ plugins, storage });
    await copy.sync();
    expect(copy.list()).toEqual([
      'INBOX: Lunch (new)',
      'INBOX: Rates (star)',
      'Projects/Alpha: Kickoff',
      'Sent Items: Re: Rates',
    ]);
    // The archive, spam and trash don't exist yet. They are listed all the same, so that keys such as "e" work.
    expect(copy.folders()).toEqual([
      'archive: Archive',
      'custom: Alpha in imap-1/Projects',
      'custom: Projects',
      'inbox: Inbox',
      'sent: Sent',
      'spam: Spam',
      'trash: Trash',
    ]);
  });

  it('notices what another mail program does', async () => {
    const { copy, servers, network } = open({ plugins, storage });
    await copy.sync();
    const other = await connectImap(servers.imap, EMAIL, PASSWORD, network);
    await other.mailboxOpen('INBOX');
    await other.messageFlagsAdd('2', ['\\Seen', '\\Flagged']);
    await other.messageDelete('1');
    await other.append('INBOX', letter('News'), []);
    await other.mailboxCreate('Travel');
    await other.append('Travel', letter('Tickets'), ['\\Seen']);
    await other.logout();

    await copy.sync();
    expect(copy.list()).toEqual([
      'INBOX: Lunch (star)',
      'INBOX: News (new)',
      'Projects/Alpha: Kickoff',
      'Sent Items: Re: Rates',
      'Travel: Tickets',
    ]);
    expect(copy.folders()).toContain('custom: Travel');
  });

  it('marks and moves messages, and knows them again afterwards', async () => {
    const { copy } = open({ plugins, storage });
    await copy.sync();
    await copy.edit('Lunch', { read: true });
    await copy.edit('Rates', { starred: false });
    await copy.edit('Rates', { to: 'Projects/Alpha' });
    await copy.edit('Lunch', { to: 'Archive' });
    const expected = [
      'Archive: Lunch',
      'Projects/Alpha: Kickoff',
      'Projects/Alpha: Rates',
      'Sent Items: Re: Rates',
    ];
    expect(copy.list()).toEqual(expected);
    await copy.sync();
    expect(copy.list()).toEqual(expected);
    await copy.edit('Lunch', { to: 'INBOX' });
    await copy.sync();
    expect(copy.list()).toContain('INBOX: Lunch');
  });

  it('starts a folder over when its messages have new numbers', async () => {
    const { copy, imap } = open({ plugins, storage });
    await copy.sync();
    const before = copy.find('Kickoff').id;
    imap.deleteMailbox('Projects/Alpha');
    imap.createMailbox('Projects/Alpha');
    imap.appendMessage('Projects/Alpha', ['\\Seen'], new Date(time), letter('Kickoff'));
    await copy.sync();
    expect(copy.list()).toContain('Projects/Alpha: Kickoff');
    expect(copy.list()).toHaveLength(4);
    expect(copy.find('Kickoff').id).not.toBe(before);
  });

  it('sends a message and keeps one copy of it, in a folder it makes for that', async () => {
    const { copy, adapter, deliveries } = open({ plugins, storage: { INBOX: {}, '': { separator: '/' } } });
    await copy.sync();
    const jordan = { name: '', email: 'jordan@harborline.example' };
    const sent = await adapter.send(outgoing({ bcc: [jordan] }));
    expect(deliveries).toHaveLength(1);
    expect(deliveries[0]).toMatchObject({ from: EMAIL, to: ['sarah@harborline.example', jordan.email] });
    expect(deliveries[0]?.raw).toContain('Subject: Numbers');
    expect(deliveries[0]?.raw).not.toContain('jordan');
    expect(sent).toMatchObject({ bcc: [jordan], read: true, sentAt: time });

    copy.add(sent);
    await copy.sync();
    expect(copy.list()).toEqual(['Sent: Numbers']);
  });
});

it('loads the newest messages first', async () => {
  const messages = Array.from({ length: 120 }, (_, index) => ({ raw: letter(`Letter ${index + 1}`) }));
  const { adapter } = open({ storage: { INBOX: { messages }, '': { separator: '/' } } });
  const numbers = (list: readonly Message[]) =>
    list.map(({ subject }) => Number(subject.replace('Letter ', ''))).sort((a, b) => b - a);
  const first = await adapter.sync(null);
  expect(numbers(first.messages)).toEqual(Array.from({ length: 50 }, (_, index) => 120 - index));
  expect(first.more).toBe(true);
  const second = await adapter.sync(first.cursor);
  expect(numbers(second.messages)).toEqual(Array.from({ length: 50 }, (_, index) => 70 - index));
});

it('decodes text and files', async () => {
  const pdf = Buffer.from('%PDF-1.7 Größe\n'.repeat(20));
  const raw = [
    'From: =?iso-8859-1?Q?J=F6rg_Meyer?= <joerg@harborline.example>',
    `To: ${EMAIL}`,
    'Subject: =?utf-8?Q?Angebot_f=C3=BCr?=',
    ' =?utf-8?Q?_M=C3=A4rz?=',
    'Message-ID: <offer@harborline.example>',
    'Content-Type: multipart/mixed; boundary=outer',
    '',
    '--outer',
    'Content-Type: multipart/alternative; boundary=inner',
    '',
    '--inner',
    'Content-Type: text/plain; charset=iso-8859-1',
    'Content-Transfer-Encoding: quoted-printable',
    '',
    'Gr=FC=DFe aus K=F6ln, und zwar in einer Zeile, die unterwegs umbrochen wur=',
    'de.',
    '--inner',
    'Content-Type: text/html; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from('<p>Grüße aus Köln</p>').toString('base64'),
    '--inner--',
    '--outer',
    'Content-Type: application/pdf',
    'Content-Transfer-Encoding: base64',
    'Content-Disposition: attachment; filename="offer.pdf"',
    '',
    pdf.toString('base64').replace(/.{76}/g, '$&\r\n'),
    '--outer--',
  ].join('\r\n');
  const { copy, adapter } = open({ storage: { INBOX: { messages: [{ raw }] }, '': {} } });
  await copy.sync();
  const message = copy.find('Angebot für März');
  expect(message).toMatchObject({
    from: { name: 'Jörg Meyer', email: 'joerg@harborline.example' },
    text: 'Grüße aus Köln, und zwar in einer Zeile, die unterwegs umbrochen wurde.',
    html: '<p>Grüße aus Köln</p>',
    attachments: [{ name: 'offer.pdf', mimeType: 'application/pdf', contentId: null }],
  });
  const [file] = message.attachments;
  expect(Math.abs(file!.size - pdf.length)).toBeLessThan(5);
  expect(Buffer.from(await adapter.fetchAttachment(message.id, file!), 'base64')).toEqual(pdf);
});

it('says in the inbox who did not get a message', async () => {
  const { copy, adapter, deliveries } = open({ storage });
  const nobody = { name: '', email: 'nobody@harborline.example' };
  await adapter.send(outgoing({ cc: [nobody] }));
  expect(deliveries[0]?.to).toEqual(['sarah@harborline.example']);
  await copy.sync();
  expect(copy.list()).toContain('INBOX: Not delivered: Numbers (new)');
  expect(copy.find('Not delivered: Numbers').text).toMatch(/nobody@harborline\.example: 550 .*No such user/);

  const failed = adapter.send(outgoing({ to: [nobody] }));
  await expect(failed).rejects.toThrow('No such user');
  // The outbox would try again after this one.
  await expect(failed).rejects.not.toBeInstanceOf(UnreachableError);
});

it('says that a message went out even if the news about a refused address does not arrive', async () => {
  const { adapter, refuse } = open({ storage });
  refuse('APPEND', 'INBOX');
  const sending = adapter.send(outgoing({ cc: [{ name: '', email: 'nobody@harborline.example' }] }));
  await expect(sending).rejects.toThrow('Everyone except nobody@harborline.example got this message.');
  await expect(sending).rejects.toMatchObject({ copy: { subject: 'Numbers' } });
});

it('reads the other folders when one can’t be opened', async () => {
  const { copy, adapter, refuse } = open({ storage });
  refuse('EXAMINE', 'Sent Items');
  await copy.sync();
  expect(copy.list()).toEqual(['INBOX: Lunch (new)', 'INBOX: Rates (star)', 'Projects/Alpha: Kickoff']);
  refuse('EXAMINE', 'INBOX');
  await expect(adapter.sync(null)).rejects.toThrow('Permission denied');
});

it('leaves out the labels that Gmail lists as folders', async () => {
  const folders = {
    '[Gmail]': {
      flags: ['\\Noselect'],
      folders: {
        'All Mail': { 'special-use': '\\All', messages: [{ raw: letter('Rates') }] },
        'Sent Mail': { 'special-use': '\\Sent' },
        Spam: { 'special-use': '\\Junk' },
        Trash: { 'special-use': '\\Trash' },
      },
    },
    Receipts: {},
  };
  const plugins = [...MODERN, 'X-GM-EXT-1'];
  const { copy } = open({
    plugins,
    storage: { INBOX: { messages: [{ raw: letter('Rates') }] }, '': { folders } },
  });
  await copy.sync();
  expect(copy.list()).toEqual(['INBOX: Rates (new)']);
  expect(copy.folders()).toEqual([
    'archive: Archive',
    'inbox: Inbox',
    'sent: Sent',
    'spam: Spam',
    'trash: Trash',
  ]);
  await copy.edit('Rates', { to: '[Gmail]/All Mail' });
  await copy.sync();
  expect(copy.list()).toEqual(['[Gmail]/All Mail: Rates (new)']);
});

it('does not knock again and again with a password that was refused', async () => {
  const { adapter, imapConnections } = open({ storage, password: 'from last year' });
  await expect(adapter.sync(null)).rejects.toBeInstanceOf(SignInNeededError);
  await expect(adapter.sync(null)).rejects.toBeInstanceOf(SignInNeededError);
  expect(imapConnections).toHaveLength(1);
  time += 16 * 60_000;
  await expect(adapter.sync(null)).rejects.toBeInstanceOf(SignInNeededError);
  expect(imapConnections).toHaveLength(2);
});

it('keeps the password back when the server does not offer the encryption that was asked for', async () => {
  const { adapter, imapConnections, smtpConnections } = open({ storage, security: 'starttls' });
  await expect(adapter.sync(null)).rejects.toThrow('encryption');
  await expect(adapter.send(outgoing())).rejects.toBeInstanceOf(UnreachableError);
  const heard = [...imapConnections, ...smtpConnections].map((connection) => connection.heard()).join('');
  expect(heard).toMatch(/CAPABILITY[^]*EHLO/);
  expect(heard).not.toMatch(/LOGIN|AUTH/i);
});

it('connects again after the connection was lost', async () => {
  const { copy, imapConnections, imap } = open({ storage });
  await copy.sync();
  imapConnections[0]?.server.destroy();
  time += 60_000;
  imap.appendMessage('INBOX', [], new Date(time), letter('News'));
  await copy.sync();
  expect(copy.list()).toContain('INBOX: News (new)');
  expect(imapConnections).toHaveLength(2);
});

it('refuses a cursor that would fill the memory', async () => {
  const { adapter } = open({ storage });
  const page = await adapter.sync(null);
  const cursor = page.cursor
    .replace(/"uids":"[^"]*"/g, '"uids":"1:4000000000"')
    .replaceAll('"status":"', '"status":"old ');
  await expect(adapter.sync(cursor)).rejects.toBeInstanceOf(SyncExpiredError);
});
