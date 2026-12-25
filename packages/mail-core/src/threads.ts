import { classify } from './classify';
import type { Address, Message, Thread } from './schemas';
import { withoutQuotedReply } from './text';
import { splitConversation, type FolderMap } from './views';

const SNIPPET_LENGTH = 180;

export function toSnippet(text: string): string {
  return withoutQuotedReply(text).replace(/\s+/g, ' ').trim().slice(0, SNIPPET_LENGTH);
}

/** "Re: Fwd: Budget" and "Budget" are the same conversation. */
export function baseSubject(subject: string): string {
  return subject.replace(/^(?:\s*(?:re|fwd?|aw|sv)\s*(?:\[\d+\])?:)+/i, '').trim();
}

/** Says whether a message passes on another one. What stands below it then is new to those who get it. */
export function isForward(subject: string): boolean {
  return /^\s*(?:fwd?|wg|tr|rv)\s*:/i.test(subject);
}

/**
 * The thread a message belongs to when the provider has no thread ids of its own (IMAP).
 * References lists the whole ancestry with the first message in front, so that id is shared by every reply.
 */
export function threadKey(message: Pick<Message, 'messageId' | 'references' | 'id'>): string {
  return message.references[0] ?? message.messageId ?? message.id;
}

function unique(addresses: readonly Address[]): Address[] {
  const byEmail = new Map<string, Address>();
  for (const address of addresses) {
    const key = address.email.toLowerCase();
    if (!byEmail.has(key)) byEmail.set(key, address);
  }
  return [...byEmail.values()];
}

export function byDate(messages: readonly Message[]): Message[] {
  return [...messages].sort((a, b) => a.sentAt - b.sentAt);
}

/** Builds the list row. State that no provider knows about is carried over from `previous`. */
export function buildThread(
  messages: readonly Message[],
  myEmail: string,
  folders: FolderMap,
  previous?: Thread,
): Thread {
  const all = byDate(messages);
  const { messages: sorted } = splitConversation(all, folders);
  const first = sorted[0];
  const latest = sorted.at(-1);
  if (!first || !latest) throw new Error('A thread needs at least one message');
  const keepSorting = previous && previous.sortedBy !== 'rules';
  const { category, focused } = keepSorting ? previous : classify(sorted, myEmail);
  return {
    id: first.threadId,
    accountId: first.accountId,
    subject: baseSubject(first.subject) || '(no subject)',
    snippet: toSnippet(latest.text),
    participants: unique(sorted.map((message) => message.from)),
    recipients: unique([...latest.to, ...latest.cc]),
    folderIds: [...new Set(all.map((message) => message.folderId))],
    labelIds: [...new Set(sorted.flatMap((message) => message.labelIds))],
    lastMessageAt: latest.sentAt,
    messageCount: sorted.length,
    unreadCount: sorted.filter((message) => !message.read).length,
    starred: sorted.some((message) => message.starred),
    attachmentNames: sorted.flatMap((message) =>
      message.attachments.filter((file) => file.contentId === null).map((file) => file.name),
    ),
    category,
    focused,
    sortedBy: previous?.sortedBy ?? 'rules',
    snoozedUntil: previous?.snoozedUntil ?? null,
    resurfacedAt: previous?.resurfacedAt ?? null,
  };
}
