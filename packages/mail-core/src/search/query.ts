import type { FolderRole, Label, Thread } from '../schemas';
import { hasRole, isDiscarded, sortTime, type FolderMap } from '../views';

/** A search box entry, split into Gmail-style operators and free text. */
export interface MailQuery {
  /** Words without an operator. The index ranks threads by these. */
  text: string;
  from: string[];
  to: string[];
  subject: string[];
  label: string[];
  filename: string[];
  hasAttachment: boolean;
  unread: boolean | null;
  starred: boolean;
  role: FolderRole | null;
  after: number | null;
  before: number | null;
}

const TOKENS = /(\w+):("[^"]*"|\S+)|"[^"]*"|\S+/g;
const LIST_OPERATORS = ['from', 'to', 'subject', 'label', 'filename'] as const;
const ROLES: Record<string, FolderRole> = {
  inbox: 'inbox',
  archive: 'archive',
  sent: 'sent',
  trash: 'trash',
  spam: 'spam',
};
const DAY = 86_400_000;
const UNIT_DAYS: Record<string, number> = { d: 1, w: 7, m: 30, y: 365 };

function parseDay(value: string): number | null {
  const parts = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(value);
  return parts ? new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3])).getTime() : null;
}

function parseAge(value: string): number | null {
  const parts = /^(\d+)([dwmy])$/i.exec(value);
  const unit = UNIT_DAYS[parts?.[2]?.toLowerCase() ?? ''];
  return parts && unit ? Number(parts[1]) * unit * DAY : null;
}

/** Applies one operator. Returns false when it isn't one, so that the word is searched for as typed. */
function applyOperator(query: MailQuery, name: string, value: string, now: number): boolean {
  const list = LIST_OPERATORS.find((operator) => operator === name);
  if (list) {
    query[list].push(value.toLowerCase());
    return true;
  }
  if (name === 'has' && value === 'attachment') query.hasAttachment = true;
  else if (name === 'is' && value === 'unread') query.unread = true;
  else if (name === 'is' && value === 'read') query.unread = false;
  else if (name === 'is' && value === 'starred') query.starred = true;
  else if (name === 'in' && ROLES[value]) query.role = ROLES[value];
  else {
    const day = parseDay(value);
    const age = parseAge(value);
    if (name === 'after' && day !== null) query.after = day;
    else if (name === 'before' && day !== null) query.before = day;
    else if (name === 'newer_than' && age !== null) query.after = now - age;
    else if (name === 'older_than' && age !== null) query.before = now - age;
    else return false;
  }
  return true;
}

export function parseQuery(input: string, now = Date.now()): MailQuery {
  const query: MailQuery = {
    text: '',
    from: [],
    to: [],
    subject: [],
    label: [],
    filename: [],
    hasAttachment: false,
    unread: null,
    starred: false,
    role: null,
    after: null,
    before: null,
  };
  const words: string[] = [];
  for (const [token, name, rawValue] of input.matchAll(TOKENS)) {
    const value = (rawValue ?? '').replaceAll('"', '');
    if (name && value && applyOperator(query, name.toLowerCase(), value, now)) continue;
    words.push(token.replaceAll('"', ''));
  }
  query.text = words.join(' ').trim();
  return query;
}

export function isEmptyQuery(input: string): boolean {
  return input.trim() === '';
}

function matchesQuery(
  thread: Thread,
  query: MailQuery,
  folders: FolderMap,
  labels: ReadonlyMap<string, Label>,
): boolean {
  const people = (addresses: Thread['participants']) =>
    addresses.map(({ name, email }) => `${name} ${email}`.toLowerCase()).join('\n');
  const names = thread.labelIds.map((id) => labels.get(id)?.name.toLowerCase() ?? '');
  const files = thread.attachmentNames.join('\n').toLowerCase();
  return (
    query.from.every((text) => people(thread.participants).includes(text)) &&
    query.to.every((text) => people(thread.recipients).includes(text)) &&
    query.subject.every((text) => thread.subject.toLowerCase().includes(text)) &&
    query.label.every((text) => names.some((name) => name.includes(text))) &&
    query.filename.every((text) => files.includes(text)) &&
    (!query.hasAttachment || thread.attachmentNames.length > 0) &&
    (query.unread === null || thread.unreadCount > 0 === query.unread) &&
    (!query.starred || thread.starred) &&
    (query.role ? hasRole(thread, query.role, folders) : !isDiscarded(thread, folders)) &&
    (query.after === null || thread.lastMessageAt >= query.after) &&
    (query.before === null || thread.lastMessageAt < query.before)
  );
}

/**
 * Filters by the operators. With free text the index's ranking decides the order, and `ranked` holds its
 * thread ids. Without it the newest thread comes first. Those in `shown` stay, whatever has changed since they
 * were found, so that reading a message doesn't take it out of "is:unread".
 */
export function findThreads(
  query: MailQuery,
  threads: ReadonlyMap<string, Thread>,
  ranked: readonly string[],
  folders: FolderMap,
  labels: ReadonlyMap<string, Label>,
  shown: ReadonlySet<string> = new Set(),
): Thread[] {
  const candidates = query.text
    ? ranked.flatMap((id) => threads.get(id) ?? [])
    : [...threads.values()].sort((a, b) => sortTime(b) - sortTime(a));
  return candidates.filter((thread) => shown.has(thread.id) || matchesQuery(thread, query, folders, labels));
}
