import type { MailAdapter } from '../adapters/types';
import type { Account, Address, Message, StoredBlob } from '../schemas';
import type { Collection } from '../store/types';
import { demoFile } from './files';
import type { DemoMailbox } from './mailbox';
import { people } from './people';

/** The first page is small so that the inbox appears at once. Older mail follows in larger pages. */
const FIRST_PAGE = 250;
const NEXT_PAGES = 1500;
const DONE = 'done';

const ARRIVALS: readonly { from: Address; subject: string; text: string }[] = [
  {
    from: people.tom,
    subject: 'Jonas called',
    text: 'He is happy with the price. Now he wants to know who the named support person will be. Can you tell him today?',
  },
  {
    from: people.omar,
    subject: 'Wifi on the second floor',
    text: 'It is down until about 3. The guest network still works.',
  },
  {
    from: people.priya,
    subject: 'Moved our review',
    text: 'I moved the screens review back by half an hour because Mei has a clash. Is that okay for you?',
  },
  {
    from: people.sarah,
    subject: 'August review',
    text: 'Dana put it on the calendar for the 12th. I will send you the template next week.',
  },
];

/** A provider that lives in memory. It pages, sends and stores files the way a real one does. */
export function createDemoAdapter(
  account: Account,
  { mailbox, files }: { mailbox: () => DemoMailbox; files: Collection<StoredBlob> },
): MailAdapter {
  const own = (item: { accountId: string }) => item.accountId === account.id;
  return {
    sync(cursor) {
      if (cursor === DONE)
        return Promise.resolve({ messages: [], removedMessageIds: [], cursor, more: false });
      const start = Number(cursor ?? 0);
      const end = start === 0 ? FIRST_PAGE : start + NEXT_PAGES;
      const { folders, labels, threads } = mailbox();
      const ownThreads = threads.filter(([first]) => first && own(first));
      const more = end < ownThreads.length;
      return Promise.resolve({
        ...(start === 0 ? { folders: folders.filter(own), labels: labels.filter(own) } : {}),
        messages: ownThreads.slice(start, end).flat(),
        removedMessageIds: [],
        cursor: more ? String(end) : DONE,
        more,
      });
    },
    apply: () => Promise.resolve(),
    async send(mail) {
      const attachments = mail.attachments.map(({ name, mimeType, contentId, base64 }, index) => ({
        id: `${mail.id}-${index}`,
        name,
        mimeType,
        contentId,
        size: Math.floor((base64.length * 3) / 4),
      }));
      await files.put(mail.attachments.map(({ base64 }, index) => ({ id: `${mail.id}-${index}`, base64 })));
      return {
        id: `sent-${mail.id}`,
        accountId: account.id,
        threadId: mail.threadId ?? `sent-${mail.id}`,
        folderId: `${account.id}/sent`,
        labelIds: [],
        from: mail.from,
        replyTo: [],
        to: mail.to,
        cc: mail.cc,
        bcc: mail.bcc,
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
        sentAt: Date.now(),
        read: true,
        starred: false,
        attachments,
        messageId: `<${mail.id}@harborline.example>`,
        references: mail.references,
        bulk: false,
      };
    },
    fetchAttachment: async (_message, attachment) =>
      (await files.get(attachment.id))?.base64 ?? demoFile(attachment),
  };
}

/** A new message for the "Receive a demo message" command, so notifications can be tried without an account. */
export function createDemoArrival(account: Account, count: number, now: number): Message {
  const arrival = ARRIVALS[count % ARRIVALS.length] ?? ARRIVALS[0]!;
  const id = `demo-arrival-${now}`;
  return {
    id: `${id}-0`,
    accountId: account.id,
    threadId: id,
    folderId: `${account.id}/inbox`,
    labelIds: [],
    from: arrival.from,
    replyTo: [],
    to: [{ name: account.name, email: account.email }],
    cc: [],
    bcc: [],
    subject: arrival.subject,
    text: arrival.text,
    html: null,
    sentAt: now,
    read: false,
    starred: false,
    attachments: [],
    messageId: `<${id}@harborline.example>`,
    references: [],
    bulk: false,
  };
}
