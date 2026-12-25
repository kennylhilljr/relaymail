import MiniSearch, { type SearchOptions, type SearchResult } from 'minisearch';
import type { FolderRole, Message, Thread } from '../schemas';
import { withoutQuotedReply } from '../text';
import { byDate, conversationIdOf, isForward } from '../threads';

export interface SearchDoc {
  id: string;
  subject: string;
  people: string;
  body: string;
  files: string;
  lastMessageAt: number;
}

export interface SearchScope {
  /** Discarded mail is only found when this is the folder it is in. */
  role?: FolderRole | null;
  /** Finds mail with any of the words. Without this it should have all of them. */
  any?: boolean;
}

/** Search as the app sees it. The index runs in a worker there, and directly in tests. */
export interface SearchBackend {
  upsert(docs: readonly SearchDoc[]): void;
  remove(ids: readonly string[]): void;
  /** Thread ids, best match first. */
  search(text: string, scope?: SearchScope): Promise<string[]>;
}

/** Most characters of one conversation that are searched, about ten pages. The newest messages come first. */
const BODY_LIMIT = 30_000;
const MONTH = 30 * 86_400_000;
/** With this many exact results there is no need to guess at typos. */
const ENOUGH = 5;

/** Allows one wrong letter in short words and two in longer ones, enough for "budgte". */
const typos = (term: string) => (term.length >= 6 ? 2 : term.length >= 4 ? 1 : false);

/** Leaves out the history below each message, except where it is nowhere else: in the oldest one, and in a forward. */
function searchableText(messages: readonly Message[]): string {
  return byDate(messages)
    .map(({ subject, text }, index) => (index === 0 || isForward(subject) ? text : withoutQuotedReply(text)))
    .reverse()
    .join('\n')
    .slice(0, BODY_LIMIT);
}

export function toSearchDoc(thread: Thread, messages: readonly Message[]): SearchDoc {
  return {
    id: thread.id,
    subject: thread.subject,
    people: [...thread.participants, ...thread.recipients]
      .map(({ name, email }) => `${name} ${email}`)
      .join(' '),
    body: searchableText(messages),
    files: thread.attachmentNames.join(' '),
    lastMessageAt: thread.lastMessageAt,
  };
}

export class SearchIndex implements SearchBackend {
  readonly #index = new MiniSearch<SearchDoc>({
    fields: ['subject', 'people', 'body', 'files'],
    storeFields: ['lastMessageAt'],
  });

  upsert(docs: readonly SearchDoc[]): void {
    for (const doc of docs) {
      if (this.#index.has(doc.id)) this.#index.replace(doc);
      else this.#index.add(doc);
    }
  }

  remove(ids: readonly string[]): void {
    this.#index.discardAll(ids.filter((id) => this.#index.has(id)));
  }

  search(text: string, { role, any = false }: SearchScope = {}): Promise<string[]> {
    // Left out here already, because what is found decides how much further to look.
    const filter = ({ id }: SearchResult) =>
      role === 'trash' || role === 'spam'
        ? String(id).startsWith(`${role}:`)
        : conversationIdOf(String(id)) === id;
    const broad = () => this.#rank(text, { filter, combineWith: 'OR', fuzzy: typos });
    if (any) return Promise.resolve(broad());
    const exact = this.#rank(text, { filter, combineWith: 'AND' });
    if (exact.length >= ENOUGH) return Promise.resolve(exact);
    const close = this.#rank(text, { filter, combineWith: 'AND', fuzzy: typos });
    return Promise.resolve([...new Set([...exact, ...(close.length > 0 ? close : broad())])]);
  }

  #rank(text: string, options: SearchOptions): string[] {
    const now = Date.now();
    return this.#index
      .search(text, {
        prefix: true,
        boost: { people: 4, subject: 3, files: 2 },
        // Recent mail wins between similar matches.
        boostDocument: (_id, _term, stored) =>
          1 + 1 / (1 + Math.max(0, now - Number(stored?.lastMessageAt ?? 0)) / MONTH),
        ...options,
      })
      .map((result) => String(result.id));
  }
}
