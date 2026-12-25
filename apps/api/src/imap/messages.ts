import type { Message } from '@relaymail/mail-core';
import {
  composeContent,
  decodeText,
  pickParts,
  readHeaders,
  textParts,
  type MimePart,
  type PickedParts,
} from '@relaymail/mail-core/providers';
import type { FetchMessageObject, ImapFlow, MessageStructureObject } from 'imapflow';
import { packUids } from './uids';

/** A message as the server has it, before it gets the ids RelayMail uses. */
export type FoundMessage = { uid: number } & Omit<
  Message,
  'id' | 'accountId' | 'threadId' | 'folderId' | 'labelIds'
>;

const HEADERS = [
  'from',
  'sender',
  'reply-to',
  'to',
  'cc',
  'bcc',
  'subject',
  'message-id',
  'in-reply-to',
  'references',
  'list-unsubscribe',
  'list-id',
  'precedence',
  'auto-submitted',
];

/** Text beyond this is not loaded. Even long newsletters have a tenth of it. */
const LONGEST_TEXT = 2_000_000;
const CUT_NOTICE = 'This message is very long, so only the beginning is shown.';

function splitHeaders(raw: Buffer): { name: string; value: string }[] {
  // A long header goes on in the next line, which then starts with a blank.
  const lines = decodeText(raw, 'utf-8')
    .replace(/\r?\n(?=[ \t])/g, '')
    .split(/\r?\n/);
  return lines.flatMap((line) => {
    const colon = line.indexOf(':');
    return colon > 0 ? [{ name: line.slice(0, colon).trim(), value: line.slice(colon + 1).trim() }] : [];
  });
}

function decodeQuotedPrintable(raw: Buffer): Buffer {
  const lines = raw
    .toString('latin1')
    .split(/\r?\n/)
    .map((line) => {
      // Blanks at the end were added on the way. A pattern for this would be slow on a line full of them.
      let end = line.length;
      while (end > 0 && ' \t'.includes(line.charAt(end - 1))) end--;
      return line.slice(0, end);
    });
  const text = lines.join('\n').replace(/=\n/g, '');
  const toChar = (_: string, hex: string) => String.fromCharCode(parseInt(hex, 16));
  return Buffer.from(text.replace(/=([\da-f]{2})/gi, toChar), 'latin1');
}

/** Undoes the encoding that let the bytes travel as plain text. */
function decodeTransfer(raw: Buffer, encoding = ''): Buffer {
  switch (encoding.toLowerCase()) {
    case 'base64':
      return Buffer.from(raw.toString('latin1'), 'base64');
    case 'quoted-printable':
      return decodeQuotedPrintable(raw);
    default:
      return raw;
  }
}

/** A text that was cut may end in the middle of a character, and that would make all of it look wrong. */
function withoutHalfCharacter(bytes: Buffer): Buffer {
  const start = bytes.subarray(-4).findLastIndex((byte) => byte >= 0xc0);
  return start === -1 ? bytes : bytes.subarray(0, Math.max(0, bytes.length - 4) + start);
}

/** The only part of a simple message has no number. IMAP calls its content TEXT. */
const ONLY_PART = 'text';

type Structure = Map<string, MessageStructureObject>;

/** Describes a part for the code that all providers share, and remembers where it came from. */
function toPart(node: MessageStructureObject, structure: Structure): MimePart {
  const id = node.part ?? ONLY_PART;
  structure.set(id, node);
  const size = node.size ?? 0;
  return {
    id,
    type: node.type.toLowerCase(),
    name: node.dispositionParameters?.filename ?? node.parameters?.name ?? '',
    isAttachment: node.disposition?.toLowerCase() === 'attachment',
    contentId: node.id?.replace(/^<|>$/g, '') || null,
    // Base64 has 57 bytes in a line of 78.
    size: node.encoding?.toLowerCase() === 'base64' ? Math.floor((size * 57) / 78) : size,
    parts: (node.childNodes ?? []).map((child) => toPart(child, structure)),
  };
}

interface Loading {
  row: FetchMessageObject;
  headers: Buffer;
  structure: Structure;
  picked: PickedParts;
  /** What the server sent for each part. */
  texts: Map<string, Buffer>;
}

/** Fetches the text of the messages. Those that have it in the same places are asked for together. */
async function loadTexts(client: ImapFlow, messages: ReadonlyMap<number, Loading>): Promise<void> {
  const groups = new Map<string, number[]>();
  for (const [uid, { picked }] of messages) {
    const places = textParts(picked)
      .map(({ id }) => id)
      .join(' ');
    if (places) groups.set(places, [...(groups.get(places) ?? []), uid]);
  }
  for (const [places, uids] of groups) {
    const bodyParts = places.split(' ').map((key) => ({ key, maxLength: LONGEST_TEXT }));
    for (const row of await client.fetchAll(packUids(uids), { uid: true, bodyParts }, { uid: true })) {
      for (const [key, bytes] of row.bodyParts ?? []) messages.get(row.uid)?.texts.set(key, bytes);
    }
  }
}

function toMessage({ row, headers, structure, picked, texts }: Loading): FoundMessage {
  const read = ({ id, type }: MimePart): string => {
    const node = structure.get(id);
    const raw = texts.get(id);
    if (!node || !raw) return '';
    const bytes = decodeTransfer(raw, node.encoding);
    const charset = node.parameters?.charset ?? 'utf-8';
    if (raw.length < LONGEST_TEXT) return decodeText(bytes, charset);
    const text = decodeText(withoutHalfCharacter(bytes), charset);
    return type === 'text/html' ? `<p><em>${CUT_NOTICE}</em></p>${text}` : `[${CUT_NOTICE}]\n\n${text}`;
  };
  const arrivedAt = new Date(row.internalDate ?? NaN).getTime();
  return {
    uid: row.uid,
    ...readHeaders(splitHeaders(headers)),
    ...composeContent(picked, read),
    sentAt: Number.isNaN(arrivedAt) ? 0 : arrivedAt,
    read: row.flags?.has('\\Seen') ?? false,
    starred: row.flags?.has('\\Flagged') ?? false,
  };
}

/** Reads messages of the open folder. Files that came with them stay on the server. */
export async function readMessages(client: ImapFlow, uids: readonly number[]): Promise<FoundMessage[]> {
  if (uids.length === 0) return [];
  const query = { uid: true, flags: true, internalDate: true, bodyStructure: true, headers: HEADERS };
  const messages = new Map<number, Loading>();
  for (const row of await client.fetchAll(packUids(uids), query, { uid: true })) {
    // A server may slip in a row about a flag that just changed. That one has no headers.
    if (!row.headers || messages.has(row.uid)) continue;
    const structure: Structure = new Map();
    const picked = pickParts(toPart(row.bodyStructure ?? { type: 'text/plain' }, structure));
    messages.set(row.uid, { row, headers: row.headers, structure, picked, texts: new Map() });
  }
  await loadTexts(client, messages);
  return [...messages.values()].map(toMessage);
}

/** Reads a file that came with a message of the open folder. Null when either is gone. */
export async function readFile(client: ImapFlow, uid: number, part: string): Promise<Buffer | null> {
  const message = await client.fetchOne(String(uid), { uid: true, bodyStructure: true }, { uid: true });
  const structure: Structure = new Map();
  if (message && message.bodyStructure) toPart(message.bodyStructure, structure);
  // The part comes from a page, so it has to be one that the message really has.
  const node = structure.get(part);
  if (!node) return null;
  const row = await client.fetchOne(String(uid), { uid: true, bodyParts: [part] }, { uid: true });
  const raw = row ? row.bodyParts?.get(part) : undefined;
  return raw ? decodeTransfer(raw, node.encoding) : null;
}
