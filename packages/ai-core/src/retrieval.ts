import {
  newTexts,
  SearchIndex,
  shorten,
  shortenQuotes,
  type MailText,
  type Message,
  type SearchBackend,
  type Thread,
} from '@relaymail/mail-core';
import { cleanText, cutText } from './budget';
import type { Question } from './question';

/** The mail a question may be answered from. */
export interface Library {
  /** Conversations that may be read. Spam and trash don't belong in here. */
  threads: readonly Thread[];
  search: Pick<SearchBackend, 'search'>;
  messages(threadIds: readonly string[]): Promise<Message[]>;
  /** Turns texts into vectors with a local model. Missing when the user hasn't chosen one. */
  embed?: (texts: readonly string[]) => Promise<number[][]>;
}

const MOST_THREADS = 60;
const MOST_MESSAGES = 12;
/** How many characters of a message are looked at, about ten pages. */
const LONGEST = 30_000;
/** How many tokens of a message are compared by meaning. */
const EMBEDDED_TOKENS = 600;

/** Those that pass come first, and otherwise the order stays. */
const preferring = <T>(items: readonly T[], isGood: (item: T) => boolean): T[] => [
  ...items.filter(isGood),
  ...items.filter((item) => !isGood(item)),
];

async function byWords(mail: readonly MailText[], words: readonly string[]): Promise<MailText[]> {
  const byId = new Map(mail.map((item) => [item.message.id, item]));
  const index = new SearchIndex();
  index.upsert(
    mail.map(({ message, text }) => ({
      id: message.id,
      subject: message.subject,
      people: [message.from, ...message.to, ...message.cc]
        .map(({ name, email }) => `${name} ${email}`)
        .join(' '),
      body: text,
      files: message.attachments.map((file) => file.name).join(' '),
      lastMessageAt: message.sentAt,
    })),
  );
  const found = await index.search(words.join(' '), { any: true });
  return found.flatMap((id) => byId.get(id) ?? []);
}

function similarity(a: readonly number[], b: readonly number[]): number {
  let product = 0;
  let sizeA = 0;
  let sizeB = 0;
  for (const [index, value] of a.entries()) {
    const other = b[index] ?? 0;
    product += value * other;
    sizeA += value * value;
    sizeB += other * other;
  }
  return product / (Math.sqrt(sizeA * sizeB) || 1);
}

async function byMeaning(
  mail: readonly MailText[],
  words: readonly string[],
  embed: NonNullable<Library['embed']>,
): Promise<MailText[]> {
  // These prefixes are part of nomic-embed-text. Other models read them as two more words.
  const texts = mail.map(({ message: { subject }, text }) =>
    cutText(`search_document: ${cleanText(subject)}\n${shortenQuotes(text)}`, EMBEDDED_TOKENS),
  );
  const [wanted = [], ...vectors] = await embed([`search_query: ${words.join(' ')}`, ...texts]);
  return mail
    .map((item, index) => ({ item, score: similarity(wanted, vectors[index] ?? []) }))
    .sort((a, b) => b.score - a.score)
    .map(({ item }) => item);
}

/** Joins two orders. What stands near the top of either one ends up near the top. */
function merge<T>(...orders: readonly (readonly T[])[]): T[] {
  const scores = new Map<T, number>();
  for (const order of orders) {
    for (const [place, item] of order.entries()) scores.set(item, (scores.get(item) ?? 0) + 1 / (60 + place));
  }
  return [...scores].sort(([, a], [, b]) => b - a).map(([item]) => item);
}

/** Puts behind each message the next one of its conversation, which may answer it in other words. */
function withAnswers<T>(found: readonly T[], conversations: readonly (readonly T[])[]): T[] {
  const answers = new Map(
    conversations.flatMap((mail) => mail.map((item, at) => [item, mail.slice(at + 1, at + 2)] as const)),
  );
  return [...new Set(found.flatMap((item) => [item, ...(answers.get(item) ?? [])]))];
}

/**
 * The messages that are most likely to answer a question, best first, with what each one adds to its conversation.
 * Those from the time it asks about come before all others. A question without any words to look for gets the newest
 * mail, newsletters last.
 */
export async function findSources({ words, span }: Question, library: Library): Promise<MailText[]> {
  const threads = new Map(library.threads.map((thread) => [thread.id, thread]));
  // Any of the words will do. If all were needed, a message that has them on purpose would hide the others.
  const ranked =
    words.length > 0
      ? (await library.search.search(words.join(' '), { any: true })).flatMap((id) => threads.get(id) ?? [])
      : [...library.threads].sort((a, b) => b.lastMessageAt - a.lastMessageAt);
  const candidates = preferring(ranked, (thread) => !span || thread.lastMessageAt >= span.from);
  const messages = await library.messages(candidates.slice(0, MOST_THREADS).map(({ id }) => id));
  const conversations = [...new Set(messages.map(({ threadId }) => threadId))].map((id) =>
    newTexts(messages.filter(({ threadId }) => threadId === id)).map(({ message, text }) => ({
      message,
      text: cleanText(shorten(text, LONGEST)),
    })),
  );
  const mail = conversations.flat();

  let sources: MailText[];
  if (words.length === 0) {
    const newestFirst = [...mail].sort((a, b) => b.message.sentAt - a.message.sentAt);
    sources = preferring(newestFirst, ({ message }) => !message.bulk);
  } else {
    sources = await byWords(mail, words);
    // The words alone still find most answers when this model is missing or fails.
    const related = library.embed && (await byMeaning(mail, words, library.embed).catch(() => null));
    if (related) sources = merge(sources, related);
  }
  const inSpan = ({ message: { sentAt } }: MailText) => !span || (sentAt >= span.from && sentAt < span.to);
  return preferring(withAnswers(sources, conversations), inSpan).slice(0, MOST_MESSAGES);
}
