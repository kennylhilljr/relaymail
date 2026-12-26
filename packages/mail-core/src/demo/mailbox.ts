import type {
  Account,
  Address,
  CalendarEvent,
  Color,
  Draft,
  Folder,
  FolderRole,
  Label,
  Message,
  Note,
  OutboxItem,
  Snippet,
  Task,
} from '../schemas';
import { htmlToText } from '../text';
import { mimeTypeOf } from './files';
import { fillerMail } from './filler';
import { people } from './people';
import { atTime, fillDates, resolveWhen, type ThreadSeed } from './seed-types';
import { writtenMail } from './written-mail';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export interface DemoOptions {
  now: number;
  seed?: number;
  /** How many threads to create, generated filler included. */
  threads?: number;
}

export interface DemoMailbox {
  accounts: Account[];
  folders: Folder[];
  labels: Label[];
  /** Messages grouped by thread, newest thread first. */
  threads: Message[][];
  snoozed: { threadId: string; until: number }[];
  tasks: Task[];
  events: CalendarEvent[];
  notes: Note[];
  snippets: Snippet[];
  drafts: Draft[];
  outbox: OutboxItem[];
}

const WORK: Account = {
  id: 'demo-work',
  provider: 'demo',
  name: 'Alex Rivera',
  email: 'alex@harborline.example',
  color: 'blue',
  signature: '<p>Alex Rivera<br>Operations, Harborline</p>',
};
const PERSONAL: Account = {
  id: 'demo-personal',
  provider: 'demo',
  name: 'Alex Rivera',
  email: 'alex.rivera@postbox.example',
  color: 'green',
  signature: '<p>Alex</p>',
};
const ACCOUNTS = { work: WORK, personal: PERSONAL };

const idOf = (accountId: string, name: string) => `${accountId}/${name.toLowerCase().replaceAll(' ', '-')}`;

function foldersFor(
  { id: accountId }: Account,
  custom: readonly (readonly [name: string, parent?: string])[],
): Folder[] {
  const system: [string, FolderRole][] = [
    ['Inbox', 'inbox'],
    ['Archive', 'archive'],
    ['Sent', 'sent'],
    ['Trash', 'trash'],
    ['Spam', 'spam'],
  ];
  return [
    ...system.map(([name, role]) => ({ id: idOf(accountId, name), accountId, name, parentId: null, role })),
    ...custom.map(([name, parent]) => ({
      id: idOf(accountId, name),
      accountId,
      name,
      parentId: parent ? idOf(accountId, parent) : null,
      role: 'custom' as const,
    })),
  ];
}

function labelsFor(
  { id: accountId }: Account,
  labels: readonly (readonly [name: string, color: Color])[],
): Label[] {
  return labels.map(([name, color]) => ({ id: idOf(accountId, `label ${name}`), accountId, name, color }));
}

const headerId = (threadId: string, index: number) => `<${threadId}.${index}@harborline.example>`;

function toMessages(seed: ThreadSeed, threadId: string, now: number): Message[] {
  const account = ACCOUNTS[seed.account];
  const me: Address = { name: account.name, email: account.email };
  const firstUnread = seed.messages.length - (seed.unread ?? 0);
  let lastSender: Address | null = null;

  return seed.messages.map((message, index) => {
    const from = message.from === 'me' ? me : message.from;
    const replyTo = lastSender;
    if (message.from !== 'me') lastSender = message.from;
    const html = message.html ? fillDates(message.html, now) : null;
    return {
      id: `${threadId}-${index}`,
      accountId: account.id,
      threadId,
      folderId: idOf(account.id, message.from === 'me' ? 'Sent' : (seed.folder ?? 'Inbox')),
      labelIds: (seed.labels ?? []).map((name) => idOf(account.id, `label ${name}`)),
      from,
      replyTo: [],
      to:
        message.from === 'me' ? [...(message.to ?? (replyTo ? [replyTo] : []))] : [me, ...(message.to ?? [])],
      cc: [...(message.cc ?? [])],
      bcc: [],
      subject: index === 0 ? seed.subject : `Re: ${seed.subject}`,
      text: html ? htmlToText(html) : fillDates(message.text ?? '', now),
      html,
      sentAt: resolveWhen(message.when, now),
      read: message.from === 'me' || index < firstUnread,
      starred: seed.starred === true && index === 0,
      attachments: (message.files ?? []).map(({ name, size }, file) => ({
        id: `${threadId}-${index}-${file}`,
        name,
        mimeType: mimeTypeOf(name),
        size,
        contentId: null,
      })),
      messageId: headerId(threadId, index),
      references: Array.from({ length: index }, (_, earlier) => headerId(threadId, earlier)),
      bulk: message.bulk ?? false,
    };
  });
}

/** Builds the whole demo mailbox. The same options always give the same mail. */
export function createDemoMailbox({ now, seed = 7, threads: count = 10_000 }: DemoOptions): DemoMailbox {
  const seeds = [...writtenMail, ...fillerMail(Math.max(0, count - writtenMail.length), now, seed)];
  const threadIdAt = (index: number) => `demo-${String(index).padStart(5, '0')}`;
  const idBySubject = (subject: string) =>
    threadIdAt(writtenMail.findIndex((thread) => thread.subject === subject));
  const newest = (messages: Message[]) => Math.max(...messages.map((message) => message.sentAt));
  const nextSunday = 7 - new Date(now).getDay();

  const task = (title: string, days: number, subject: string | null, done = false): Task => ({
    id: `demo-task-${title}`,
    title,
    notes: '',
    dueAt: atTime(now, days, '17:00'),
    done,
    createdAt: atTime(now, -1, '09:00'),
    threadId: subject === null ? null : idBySubject(subject),
  });
  const event = (
    title: string,
    days: number,
    [from, to]: [string, string],
    more: Partial<CalendarEvent> = {},
  ): CalendarEvent => ({
    id: `demo-event-${title}-${days}`,
    title,
    startsAt: atTime(now, days, from),
    endsAt: atTime(now, days, to),
    allDay: false,
    location: '',
    notes: '',
    threadId: null,
    ...more,
  });
  const draft = (id: string, fields: Pick<Draft, 'to' | 'subject' | 'html'> & Partial<Draft>): Draft => ({
    id,
    accountId: WORK.id,
    threadId: null,
    inReplyTo: null,
    references: [],
    cc: [],
    bcc: [],
    quote: null,
    attachments: [],
    updatedAt: now - 3_600_000,
    ...fields,
  });

  /** Fields of a draft that answers the first message of a thread. */
  const answering = (subject: string) => {
    const threadId = idBySubject(subject);
    const first = headerId(threadId, 0);
    return { threadId, inReplyTo: first, references: [first] };
  };

  return {
    accounts: [WORK, PERSONAL],
    folders: [
      ...foldersFor(WORK, [
        ['Projects'],
        ['Carrier API', 'Projects'],
        ['Office move', 'Projects'],
        ['Customers'],
        ['Fjord Freight', 'Customers'],
        ['Dunmore', 'Customers'],
      ]),
      ...foldersFor(PERSONAL, [['Receipts']]),
    ],
    labels: [
      ...labelsFor(WORK, [
        ['Urgent', 'red'],
        ['Finance', 'green'],
        ['Hiring', 'violet'],
        ['Customers', 'blue'],
      ]),
      ...labelsFor(PERSONAL, [
        ['Family', 'pink'],
        ['Travel', 'teal'],
        ['Home', 'amber'],
        ['Bills', 'gray'],
      ]),
    ],
    threads: seeds
      .map((thread, index) => toMessages(thread, threadIdAt(index), now))
      .sort((a, b) => newest(b) - newest(a)),
    snoozed: writtenMail.flatMap((thread, index) =>
      thread.snoozedFor
        ? { threadId: threadIdAt(index), until: atTime(now, thread.snoozedFor, '09:00') }
        : [],
    ),
    tasks: [
      task('Send Sarah the travel split', 2, 'Q3 budget: where we landed'),
      task('Write the customer notice for the API cutover', 2, 'Carrier API cutover plan'),
      task('Pick a time for the boiler check', 4, 'Boiler check'),
      task('Return the big pan', nextSunday, 'Sunday'),
      task('Vote in the book club', 0, 'Book club: pick the next one', true),
    ],
    events: [
      event('Stand-up', 0, ['09:30', '09:45']),
      event('Stand-up', 1, ['09:30', '09:45']),
      event('Incident review', 1, ['10:00', '10:45'], {
        location: 'Room 2',
        threadId: idBySubject('What happened on Sunday'),
      }),
      event('Noodles', 1, ['12:30', '13:30'], { threadId: idBySubject('Noodles tomorrow?') }),
      event('First-run screens review', 1, ['14:00', '14:45'], {
        threadId: idBySubject('First-run screens, second pass'),
      }),
      event('1:1 with Dana', 2, ['16:00', '16:30']),
      event('API cutover', 5, ['00:00', '23:59'], {
        allDay: true,
        threadId: idBySubject('Carrier API cutover plan'),
      }),
      event('Dinner at Mamá’s', nextSunday, ['18:00', '21:00'], { threadId: idBySubject('Sunday') }),
      event('Dentist', 11, ['08:40', '09:20'], { location: 'Maple Street Dental' }),
    ],
    notes: [
      {
        id: 'demo-note-cutover',
        text: 'Cutover checklist\nAsk Dana who is on call\nSend the customer notice two days before\nKeep the old keys for a week',
        createdAt: now - 3 * DAY,
        updatedAt: now - 2 * HOUR,
        threadId: idBySubject('Carrier API cutover plan'),
      },
      {
        id: 'demo-note-books',
        text: 'Books to read\nThe one Ravi keeps talking about\nSomething short for the train',
        createdAt: now - 9 * DAY,
        updatedAt: now - 4 * DAY,
        threadId: null,
      },
    ],
    snippets: [
      {
        id: 'demo-snippet-times',
        name: 'Suggest times',
        html: '<p>Any of these would work for me:</p><ul><li>Tuesday at 10</li><li>Wednesday at 2</li><li>Thursday before noon</li></ul>',
      },
      {
        id: 'demo-snippet-received',
        name: 'Got it',
        html: '<p>Got it, thanks. I will get back to you by the end of the day.</p>',
      },
      {
        id: 'demo-snippet-decline',
        name: 'Decline politely',
        html: '<p>Thanks for thinking of me. I can’t take this on right now, but please ask again in a few months.</p>',
      },
    ],
    drafts: [
      draft('demo-draft-renewal', {
        to: [people.jonas],
        subject: 'Re: Renewal before our quarter closes',
        html: '<p>Hi Jonas,</p><p>Thanks for laying this out. The price is fine up to 40,000 shipments a month. On the credit, I</p>',
        ...answering('Renewal before our quarter closes'),
      }),
    ],
    outbox: [
      {
        id: 'demo-scheduled-lunch',
        sendAt: atTime(now, 1, '09:00'),
        scheduled: true,
        state: 'queued',
        error: null,
        draft: draft('demo-draft-lunch', {
          to: [people.ravi],
          subject: 'Re: Lunch for the all-hands',
          html: '<p>Hello Ravi,</p><p>71 people, nine vegetarians and three without gluten this time. The bowls, please.</p><p>Alex</p>',
          ...answering('Lunch for the all-hands'),
        }),
      },
    ],
  };
}
