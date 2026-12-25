import { classify } from './classify';
import type { Address, Message, Thread } from './schemas';
import { ownWords, withoutQuotedReply } from './text';
import type { FolderMap } from './views';

const SNIPPET_LENGTH = 180;

export function toSnippet(text: string): string {
  return ownWords(text).replace(/\s+/g, ' ').trim().slice(0, SNIPPET_LENGTH);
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

/** The provider's id of a conversation. Its ordinary thread has the same one. */
export function conversationIdOf(threadId: string): string {
  return threadId.replace(/^(?:trash|spam):/, '');
}

/** All threads that messages of the same conversation can be in, the ordinary one first. */
export function siblingIds(threadId: string): string[] {
  const id = conversationIdOf(threadId);
  return [id, `trash:${id}`, `spam:${id}`];
}

/**
 * Gives a message the thread that goes with its folder. Deleted mail and spam form threads of their own, apart from
 * the conversation they were part of. Anybody can copy the header that makes a message join a conversation, so spam
 * would otherwise show up between the messages of people the user trusts, and a reply or a delete could hit the wrong
 * mail.
 */
export function inItsThread(message: Message, folders: FolderMap): Message {
  const id = conversationIdOf(message.threadId);
  const role = folders.get(message.folderId)?.role;
  const threadId = role === 'trash' || role === 'spam' ? `${role}:${id}` : id;
  return threadId === message.threadId ? message : { ...message, threadId };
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

/** A message and the part of its text that counts, such as in a search or for a model. */
export interface MailText {
  message: Message;
  text: string;
}

/** What a message adds to its conversation: its text without the history below it, or all of a forward. */
export function newText({ subject, text }: Pick<Message, 'subject' | 'text'>): string {
  return isForward(subject) ? text : withoutQuotedReply(text);
}

/** A whole conversation, oldest first. What stands below its oldest message is nowhere else, so it is kept. */
export function newTexts(messages: readonly Message[]): MailText[] {
  return byDate(messages).map((message, index) => ({
    message,
    text: index === 0 ? message.text : newText(message),
  }));
}

/** Builds the list row. State that no provider knows about is carried over from `previous`. */
export function buildThread(messages: readonly Message[], myEmail: string, previous?: Thread): Thread {
  const sorted = byDate(messages);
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
    folderIds: [...new Set(sorted.map((message) => message.folderId))],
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
