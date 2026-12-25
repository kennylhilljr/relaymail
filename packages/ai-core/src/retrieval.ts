import { byDate, SearchIndex, type Message, type SearchBackend, type Thread } from '@relaymail/mail-core';
import { cleanText } from './budget';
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
/** How much of a message is compared by meaning. */
const EMBEDDED_LENGTH = 2000;

/** Those that pass come first, and otherwise the order stays. */
const preferring = <T>(items: readonly T[], isGood: (item: T) => boolean): T[] => [
  ...items.filter(isGood),
  ...items.filter((item) => !isGood(item)),
];

async function byWords(messages: readonly Message[], words: readonly string[]): Promise<Message[]> {
  const byId = new Map(messages.map((message) => [message.id, message]));
  const index = new SearchIndex();
  index.upsert(
    messages.map((message) => ({
      id: message.id,
      subject: message.subject,
      people: [message.from, ...message.to, ...message.cc]
        .map(({ name, email }) => `${name} ${email}`)
        .join(' '),
      body: message.text,
      files: message.attachments.map((file) => file.name).join(' '),
      lastMessageAt: message.sentAt,
    })),
  );
  return (await index.search(words.join(' '))).flatMap((id) => byId.get(id) ?? []);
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
  messages: readonly Message[],
  words: readonly string[],
  embed: NonNullable<Library['embed']>,
): Promise<Message[]> {
  // These prefixes are part of nomic-embed-text. Other models read them as two more words.
  const texts = messages.map(
    ({ subject, text }) => `search_document: ${subject}\n${cleanText(text).slice(0, EMBEDDED_LENGTH)}`,
  );
  const [wanted = [], ...vectors] = await embed([`search_query: ${words.join(' ')}`, ...texts]);
  return messages
    .map((message, index) => ({ message, score: similarity(wanted, vectors[index] ?? []) }))
    .sort((a, b) => b.score - a.score)
    .map(({ message }) => message);
}

/** Joins two orders. What stands near the top of either one ends up near the top. */
function merge<T>(...orders: readonly (readonly T[])[]): T[] {
  const scores = new Map<T, number>();
  for (const order of orders) {
    for (const [place, item] of order.entries()) scores.set(item, (scores.get(item) ?? 0) + 1 / (60 + place));
  }
  return [...scores].sort(([, a], [, b]) => b - a).map(([item]) => item);
}

/**
 * The messages that are most likely to answer a question, best first. Those from the time it asks about come
 * before all others. A question without any words to look for gets the newest mail, newsletters last.
 */
export async function findSources({ words, span }: Question, library: Library): Promise<Message[]> {
  const threads = new Map(library.threads.map((thread) => [thread.id, thread]));
  const ranked =
    words.length > 0
      ? (await library.search.search(words.join(' '))).flatMap((id) => threads.get(id) ?? [])
      : [...library.threads].sort((a, b) => b.lastMessageAt - a.lastMessageAt);
  const candidates = preferring(ranked, (thread) => !span || thread.lastMessageAt >= span.from);
  const messages = await library.messages(candidates.slice(0, MOST_THREADS).map(({ id }) => id));

  let sources: Message[];
  if (words.length === 0) {
    sources = preferring(byDate(messages).reverse(), (message) => !message.bulk);
  } else {
    sources = await byWords(messages, words);
    if (library.embed) sources = merge(sources, await byMeaning(messages, words, library.embed));
  }
  const inSpan = ({ sentAt }: Message) => !span || (sentAt >= span.from && sentAt < span.to);
  return preferring(sources, inSpan).slice(0, MOST_MESSAGES);
}
