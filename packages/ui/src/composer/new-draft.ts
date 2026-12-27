import {
  baseSubject,
  conversationIdOf,
  escapeHtml,
  formatAddress,
  newId,
  parseAddressList,
  percentDecode,
  textToHtml,
  type Account,
  type Address,
  type Attachment,
  type Draft,
  type Message,
} from '@relaymail/mail-core';
import { formatFull } from '../lib/format';
import { quotableHtml } from '../lib/mail-html';

export function blankDraft(account: Account, fields: Partial<Draft> = {}): Draft {
  return {
    id: newId(),
    accountId: account.id,
    threadId: null,
    inReplyTo: null,
    references: [],
    to: [],
    cc: [],
    bcc: [],
    subject: '',
    html: account.signature ? `<p></p>${account.signature}` : '',
    quote: null,
    attachments: [],
    updatedAt: Date.now(),
    ...fields,
  };
}

/** For addresses that a stranger chose. The composer shows a name in place of the address, and it could be any name. */
const withoutName = ({ email }: Address): Address => ({ name: '', email });

/** What a mailto link asks for. A plus sign in it is a plus sign, although URLSearchParams reads a space. */
export function mailtoDraft(link: URL, account: Account): Draft {
  const params = new URLSearchParams(link.search.replaceAll('+', '%2B'));
  const fields = new Map([...params].map(([name, value]) => [name.toLowerCase(), value]));
  const draft = blankDraft(account, {
    to: parseAddressList(percentDecode(link.pathname)).valid.map(withoutName),
    cc: parseAddressList(fields.get('cc') ?? '').valid.map(withoutName),
    subject: fields.get('subject') ?? '',
  });
  const body = fields.get('body');
  return body ? { ...draft, html: textToHtml(body) + account.signature } : draft;
}

/** What the user wrote, without the signature under it. */
export function withoutSignature(html: string, signature: string): string {
  return signature && html.endsWith(signature) ? html.slice(0, -signature.length) : html;
}

const keyOf = ({ email }: Address) => email.toLowerCase();

/** Removes repeats, and everyone in `excluded`. */
function pick(addresses: readonly Address[], excluded: readonly Address[]): Address[] {
  const seen = new Set(excluded.map(keyOf));
  return addresses.filter((address) => {
    if (seen.has(keyOf(address))) return false;
    seen.add(keyOf(address));
    return true;
  });
}

/** Who gets the answer. The sender can have it go to somebody else, which the plain address makes easy to see. */
function answerTo({ from, replyTo }: Message): Address[] {
  if (replyTo.length === 0) return [from];
  return replyTo.map((address) => (keyOf(address) === keyOf(from) ? from : withoutName(address)));
}

const contentOf = ({ html, text }: Message, copies?: ReadonlyMap<string, string>) =>
  html === null ? textToHtml(text) : quotableHtml(html, copies);
const asLines = (lines: readonly string[]) => `<p>${lines.map(escapeHtml).join('<br>')}</p>`;

export function replyDraft(kind: 'reply' | 'reply-all', message: Message, account: Account): Draft {
  const me: Address = { name: account.name, email: account.email };
  // Answering your own message means writing to the same people again.
  const fromMe = keyOf(message.from) === keyOf(me);
  const sender = fromMe ? message.to : answerTo(message);
  const all = kind === 'reply-all';
  const to = pick(all ? [...sender, ...message.to] : sender, all ? [me] : []);
  const intro = `On ${formatFull(message.sentAt)}, ${formatAddress(message.from)} wrote:`;
  // A message in Trash or Spam only claims to belong to a conversation. The answer to it starts one of its own, or
  // it would show up between the messages of people the user trusts.
  const isApart = message.threadId !== conversationIdOf(message.threadId);
  const ancestors = isApart ? [] : message.references;
  return blankDraft(account, {
    threadId: isApart ? null : message.threadId,
    inReplyTo: message.messageId,
    references: message.messageId ? [...ancestors, message.messageId] : ancestors,
    to,
    cc: all ? pick(message.cc, [me, ...to]) : [],
    subject: `Re: ${baseSubject(message.subject)}`,
    quote: `<div class="relaymail_quote">${asLines([intro])}<blockquote type="cite">${contentOf(message)}</blockquote></div>`,
  });
}

/** A forward starts a new conversation. `copies` are the message's files, stored once more for the draft. */
export function forwardDraft(message: Message, account: Account, copies: readonly Attachment[]): Draft {
  const header = asLines([
    '---------- Forwarded message ----------',
    `From: ${formatAddress(message.from)}`,
    `Date: ${formatFull(message.sentAt)}`,
    `Subject: ${message.subject}`,
    `To: ${message.to.map(formatAddress).join(', ')}`,
  ]);
  // In a draft, a picture's content id is the id of its file.
  const ids = new Map(copies.flatMap(({ id, contentId }) => (contentId === null ? [] : [[contentId, id]])));
  const content = contentOf(message, ids);
  // One that the text doesn't show goes along as a file, or it would get lost.
  const attachments = copies.map((file) => ({
    ...file,
    contentId: content.includes(`cid:${file.id}`) ? file.id : null,
  }));
  return blankDraft(account, {
    subject: `Fwd: ${baseSubject(message.subject)}`,
    quote: `<div class="relaymail_quote">${header}${content}</div>`,
    attachments,
  });
}
