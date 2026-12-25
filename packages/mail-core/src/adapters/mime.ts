import type { Address, OutgoingMessage } from '../schemas';
import { toBase64 } from './bytes';

const CRLF = '\r\n';
const encoder = new TextEncoder();

/** A line break in a name or a subject would let its text add headers of its own. */
const oneLine = (text: string) => text.replace(/\p{Cc}+/gu, ' ').trim();
const isPlain = (text: string) => /^[ -~]*$/.test(text);
const quote = (text: string) => `"${text.replace(/["\\]/g, '\\$&')}"`;

/** RFC 2047. Every word must make sense on its own, so no character is split between two of them. */
function encodeWords(text: string): string {
  const words: number[][] = [[]];
  for (const char of text) {
    const bytes = encoder.encode(char);
    // 39 bytes turn into 52 characters. Together with "Subject: " that stays under the limit of 76 for a line.
    if (words.at(-1)!.length + bytes.length > 39) words.push([]);
    words.at(-1)!.push(...bytes);
  }
  return words.map((word) => `=?UTF-8?B?${toBase64(Uint8Array.from(word))}?=`).join(`${CRLF} `);
}

function encodeText(text: string): string {
  const line = oneLine(text);
  return isPlain(line) && line.length < 200 && !line.includes('=?') ? line : encodeWords(line);
}

function formatMailbox({ name, email }: Address): string {
  const line = oneLine(name);
  if (!line) return email;
  return `${isPlain(line) ? quote(line) : encodeWords(line)} <${email}>`;
}

function addressHeader(header: string, addresses: readonly Address[]): string[] {
  return addresses.length > 0 ? [`${header}: ${addresses.map(formatMailbox).join(`,${CRLF} `)}`] : [];
}

/** Keeps text readable in the raw message. Spam filters dislike plain text that is wrapped in base64. */
function quotedPrintable(text: string): string {
  const encodeLine = (line: string) => {
    const bytes = encoder.encode(line);
    let output = '';
    let width = 0;
    bytes.forEach((byte, index) => {
      const isBlank = byte === 0x20 || byte === 0x09;
      const isLiteral = isBlank ? index < bytes.length - 1 : byte > 0x20 && byte < 0x7f && byte !== 0x3d;
      const token = isLiteral
        ? String.fromCharCode(byte)
        : `=${byte.toString(16).toUpperCase().padStart(2, '0')}`;
      if (width + token.length > 75) {
        output += `=${CRLF}`;
        width = 0;
      }
      output += token;
      width += token.length;
    });
    return output;
  };
  return text
    .split(/\r\n|\r|\n/)
    .map(encodeLine)
    .join(CRLF);
}

/** A part of the message: its headers and its encoded body. */
interface Part {
  headers: string[];
  body: string;
}

const render = ({ headers, body }: Part) => [...headers, '', body].join(CRLF);

const textPart = (type: 'plain' | 'html', text: string): Part => ({
  headers: [`Content-Type: text/${type}; charset=utf-8`, 'Content-Transfer-Encoding: quoted-printable'],
  body: quotedPrintable(text),
});

/** RFC 2231. A long name is cut into numbered pieces, because servers refuse lines over 998 characters. */
function encodeFileName(name: string): string {
  const percent = (char: string) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`;
  const encoded = `UTF-8''${encodeURIComponent(name).replace(/['()*]/g, percent)}`;
  const pieces = encoded.match(/(%..|.){1,20}/g) ?? [];
  if (pieces.length === 1) return `filename*=${encoded}`;
  return pieces.map((piece, index) => `filename*${index}*=${piece}`).join(`;${CRLF} `);
}

function filePart({ name, mimeType, contentId, base64 }: OutgoingMessage['attachments'][number]): Part {
  const file = oneLine(name) || 'file';
  const filename = isPlain(file) ? `filename=${quote(file)}` : encodeFileName(file);
  // Messages and multiparts may not be sent as base64 (RFC 2046), so they travel as plain bytes.
  const type = /^(?!message|multipart)[a-z]+\/[\w.+-]+$/i.test(mimeType)
    ? mimeType
    : 'application/octet-stream';
  return {
    headers: [
      `Content-Type: ${type}`,
      'Content-Transfer-Encoding: base64',
      `Content-Disposition: ${contentId === null ? 'attachment' : 'inline'};${CRLF} ${filename}`,
      ...(contentId === null ? [] : [`Content-ID: <${oneLine(contentId)}>`]),
    ],
    body: base64.replace(/.{76}/g, `$&${CRLF}`),
  };
}

function multipart(type: string, parts: readonly Part[]): Part {
  const [first] = parts;
  if (first && parts.length === 1) return first;
  // "=_" never occurs in quoted-printable or base64, so no part can contain its own end.
  const boundary = `=_${crypto.randomUUID()}`;
  const lines = parts.flatMap((part) => [`--${boundary}`, render(part)]);
  return {
    headers: [`Content-Type: multipart/${type};${CRLF} boundary="${boundary}"`],
    body: [...lines, `--${boundary}--`, ''].join(CRLF),
  };
}

export function messageIdOf({ id, from }: Pick<OutgoingMessage, 'id' | 'from'>): string {
  return `<${id}@${from.email.split('@')[1]}>`;
}

/** These come from other people's mail, so anything that isn't a proper id is left out. */
const isMessageId = (id: string) => /^<[!-~]+>$/.test(id);

/**
 * Writes the message as it travels, in ASCII only. Gmail and Outlook read the recipients from the headers and
 * remove Bcc themselves. An SMTP server passes headers on, so there `bcc` has to be false.
 */
export function buildMime(mail: OutgoingMessage, { bcc, date }: { bcc: boolean; date: number }): string {
  const images = mail.attachments.filter(({ contentId }) => contentId !== null).map(filePart);
  const files = mail.attachments.filter(({ contentId }) => contentId === null).map(filePart);
  const html = multipart('related; type="text/html"', [textPart('html', mail.html), ...images]);
  const body = multipart('mixed', [multipart('alternative', [textPart('plain', mail.text), html]), ...files]);
  const parents = mail.references.filter(isMessageId);
  // The first message and the latest ones are what threads are built from.
  const references = parents.length > 20 ? [parents[0]!, ...parents.slice(-19)] : parents;
  const hasVisibleRecipient = mail.to.length + mail.cc.length > 0;
  return render({
    headers: [
      ...addressHeader('From', [mail.from]),
      ...(hasVisibleRecipient ? addressHeader('To', mail.to) : ['To: undisclosed-recipients:;']),
      ...addressHeader('Cc', mail.cc),
      ...(bcc ? addressHeader('Bcc', mail.bcc) : []),
      `Subject: ${encodeText(mail.subject)}`,
      `Date: ${new Date(date).toUTCString().replace('GMT', '+0000')}`,
      `Message-ID: ${messageIdOf(mail)}`,
      ...(mail.inReplyTo && isMessageId(mail.inReplyTo) ? [`In-Reply-To: ${mail.inReplyTo}`] : []),
      ...(references.length > 0 ? [`References: ${references.join(`${CRLF} `)}`] : []),
      'MIME-Version: 1.0',
      ...body.headers,
    ],
    body: body.body,
  });
}
