import { addressParser, decodeWords } from 'postal-mime';
import { isPicture, picturesIn } from '../pictures';
import type { Address, Attachment, Message, OutgoingMessage, RemoteEdit } from '../schemas';
import { htmlToText, textToHtml } from '../text';
import { messageIdOf } from './mime';

/** One node of a message's MIME tree, whichever way the provider describes it. */
export interface MimePart {
  /** What the provider calls this part. */
  id: string;
  /** In lower case, such as text/html. */
  type: string;
  /** Empty when it has none. */
  name: string;
  isAttachment: boolean;
  /** Without the angle brackets. */
  contentId: string | null;
  size: number;
  parts: readonly MimePart[];
}

/** One stretch of the message, as text, as HTML or as both. */
interface Block {
  text: MimePart[];
  html: MimePart[];
}

export interface PickedParts {
  blocks: Block[];
  files: MimePart[];
}

/** Decides what is the message and what is a file that came with it. */
export function pickParts(part: MimePart): PickedParts {
  const isFile = part.isAttachment || part.name !== '';
  if (part.type === 'text/plain' && !isFile) return { blocks: [{ text: [part], html: [] }], files: [] };
  if (part.type === 'text/html' && !isFile) return { blocks: [{ text: [], html: [part] }], files: [] };
  if (!part.type.startsWith('multipart/')) return { blocks: [], files: [part] };

  const children = part.parts.map(pickParts);
  const files = children.flatMap((child) => child.files);
  if (part.type !== 'multipart/alternative')
    return { blocks: children.flatMap(({ blocks }) => blocks), files };
  // These are versions of the same text, with the richest one last.
  const versions = children.map(({ blocks }) => ({
    text: blocks.flatMap(({ text }) => text),
    html: blocks.flatMap(({ html }) => html),
  }));
  const text = versions.find((version) => version.text.length > 0 && version.html.length === 0)?.text ?? [];
  const html = versions.findLast((version) => version.html.length > 0)?.html ?? [];
  return { blocks: text.length + html.length > 0 ? [{ text, html }] : [], files };
}

/** The parts whose text is needed to show the message. */
export function textParts({ blocks }: PickedParts): MimePart[] {
  return blocks.flatMap(({ text, html }) => [...text, ...html]);
}

const UNNAMED: ReadonlyMap<string, string> = new Map([
  ['message/rfc822', 'Attached message.eml'],
  ['text/calendar', 'Invitation.ics'],
]);

/**
 * Removes the characters that turn text around. With them a program can look like a picture, and a name can
 * change how the address beside it reads.
 */
export const cleanName = (name: string): string =>
  name.replace(/[\p{Cc}\u{202a}-\u{202e}\u{2066}-\u{2069}]/gu, '').trim();

/** Mail travels with two characters at the end of each line. */
export const plainLineEnds = (text: string): string => text.replace(/\r\n?/g, '\n');

/** Everything in the app gets slow with longer messages. Even long newsletters have a tenth of this. */
export const LONGEST_TEXT = 2_000_000;
const CUT_NOTICE = 'This message is very long, so only the beginning is shown.';

/** Cuts a text that is too long and says so at the top. `isCut` means that its end is missing already. */
export function limitText(text: string, isHtml: boolean, isCut = false): string {
  if (!isCut && text.length <= LONGEST_TEXT) return text;
  const start = text.slice(0, LONGEST_TEXT);
  return isHtml ? `<p><em>${CUT_NOTICE}</em></p>${start}` : `[${CUT_NOTICE}]\n\n${start}`;
}

/** Describes the files that came with a message. `html` is its text the way the app keeps it. */
export function toAttachments(
  files: readonly Pick<MimePart, 'id' | 'name' | 'type' | 'size' | 'contentId'>[],
  html: string,
): Attachment[] {
  const shown = picturesIn(html);
  return files.map(({ id, name, type, size, contentId }) => {
    const clean = cleanName(name);
    // The text shows one file for each content id, so the next one with the same id is listed.
    const isShown = contentId !== null && isPicture(type, clean) && shown.delete(contentId);
    return {
      id,
      name: clean || (UNNAMED.get(type) ?? 'Unnamed file'),
      mimeType: type || 'application/octet-stream',
      size,
      // What the text doesn't show is listed as a file, or nobody would find it.
      contentId: isShown ? contentId : null,
    };
  });
}

/** Puts the message together. `read` returns the decoded text of a part, and `isCut` says that some is missing. */
export function composeContent(
  { blocks, files }: PickedParts,
  read: (part: MimePart) => string,
  isCut = false,
): Pick<Message, 'text' | 'html' | 'attachments'> {
  const join = (parts: readonly MimePart[]) => plainLineEnds(parts.map(read).join('\n'));
  const isRich = blocks.some(({ html }) => html.length > 0);
  const toHtml = ({ text, html }: Block) => (html.length > 0 ? join(html) : textToHtml(join(text)));
  const html = isRich ? limitText(blocks.map(toHtml).join('\n'), true, isCut) : null;
  const text = blocks.map((block) => join(block.text).trim() || htmlToText(join(block.html))).join('\n\n');
  return {
    text: limitText(text.trim(), false, isCut),
    html,
    attachments: toAttachments(files, html ?? ''),
  };
}

/** Gmail turns most text into UTF-8 but keeps the old charset in the header, so the bytes decide. */
export function decodeText(bytes: Uint8Array, charset: string): string {
  // UTF-16 has zeros and the older Japanese encodings have escapes. Both would pass as valid UTF-8.
  const isOther = bytes.includes(0) || bytes.includes(0x1b);
  for (const label of isOther ? [charset, 'utf-8'] : ['utf-8', charset]) {
    try {
      return new TextDecoder(label, { fatal: true }).decode(bytes);
    } catch {
      // Not in this charset, or not one the runtime knows.
    }
  }
  return new TextDecoder('windows-1252').decode(bytes);
}

type Headers = Pick<
  Message,
  'from' | 'replyTo' | 'to' | 'cc' | 'bcc' | 'subject' | 'messageId' | 'references' | 'bulk'
>;

/** Reads what the app needs from a message's headers. The values may still hold encoded words. */
export function readHeaders(headers: readonly { name: string; value: string }[]): Headers {
  const value = (name: string) => headers.find((header) => header.name.toLowerCase() === name)?.value ?? '';
  const ids = (name: string): string[] => value(name).match(/<[^<>\s]+>/g) ?? [];
  const parse = (name: string): Address[] =>
    addressParser(value(name), { flatten: true })
      .map(({ name, address = '' }) => ({ name: cleanName(name), email: cleanName(address) }))
      .filter(({ name, email }) => name || email);
  const addresses = (name: string) => parse(name).filter(({ email }) => email);

  const references = ids('references');
  const [parent] = ids('in-reply-to');
  const autoSubmitted = value('auto-submitted').trim().toLowerCase();
  return {
    from: parse('from')[0] ?? parse('sender')[0] ?? { name: 'Unknown sender', email: '' },
    replyTo: addresses('reply-to'),
    to: addresses('to'),
    cc: addresses('cc'),
    bcc: addresses('bcc'),
    subject: cleanName(decodeWords(value('subject'))),
    messageId: ids('message-id')[0] ?? null,
    references: parent && !references.includes(parent) ? [...references, parent] : references,
    bulk:
      value('list-unsubscribe') !== '' ||
      value('list-id') !== '' ||
      /^\s*(bulk|list|junk)\b/i.test(value('precedence')) ||
      (autoSubmitted !== '' && autoSubmitted !== 'no'),
  };
}

/** Stands in for the provider's copy of a sent message until a sync brings the real one. */
export function sentCopy(
  mail: OutgoingMessage,
  own: Pick<Message, 'id' | 'accountId' | 'threadId' | 'folderId' | 'sentAt'>,
  attachmentIds: readonly string[] = [],
): Message {
  return {
    ...own,
    labelIds: [],
    from: mail.from,
    replyTo: [],
    to: mail.to,
    cc: mail.cc,
    bcc: mail.bcc,
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
    read: true,
    starred: false,
    attachments: mail.attachments.map(({ name, mimeType, contentId, base64 }, index) => ({
      id: attachmentIds[index] ?? String(index),
      name,
      mimeType,
      contentId,
      size: Math.floor((base64.replace(/=+$/, '').length * 3) / 4),
    })),
    messageId: messageIdOf(mail),
    references: mail.references,
    bulk: false,
  };
}

type WithoutMessages<Edit> = Edit extends RemoteEdit ? Omit<Edit, 'messageIds'> : never;

/** Collects edits that were made elsewhere and puts messages with the same edit together. */
export class EditCollector {
  readonly #edits = new Map<string, RemoteEdit>();

  add(edit: WithoutMessages<RemoteEdit>, messageId: string): void {
    const key = JSON.stringify(edit);
    const known = this.#edits.get(key);
    if (known) known.messageIds.push(messageId);
    else this.#edits.set(key, { ...edit, messageIds: [messageId] });
  }

  get edits(): RemoteEdit[] {
    return [...this.#edits.values()];
  }
}
