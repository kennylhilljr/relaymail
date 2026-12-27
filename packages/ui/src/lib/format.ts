import { displayName, type Address, type Category, type Color, type Thread } from '@relaymail/mail-core';

export const CATEGORY_NAMES: Record<Category, string> = {
  'needs-reply': 'Needs reply',
  fyi: 'FYI',
  newsletter: 'Newsletters',
  receipt: 'Receipts',
};

export const DAY = 86_400_000;

const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const monthDay = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const fullDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const fullTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'full', timeStyle: 'short' });
const longDay = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

export const formatTime = (ms: number) => time.format(ms);
export const formatFull = (ms: number) => fullTime.format(ms);
export const formatDay = (ms: number) => longDay.format(ms);

export function startOfDay(ms: number): number {
  return new Date(ms).setHours(0, 0, 0, 0);
}

/** The same time on another day. Counting days works also when the clocks change in between. */
export function addDays(ms: number, days: number): number {
  const date = new Date(ms);
  return date.setDate(date.getDate() + days);
}

/** Whole days from `from` to `to`. Rounding absorbs the hour that daylight saving adds or removes. */
export function daysBetween(from: number, to: number): number {
  return Math.round((startOfDay(to) - startOfDay(from)) / DAY);
}

function formatDate(ms: number, now: number): string {
  const sameYear = new Date(ms).getFullYear() === new Date(now).getFullYear();
  return (sameYear ? monthDay : fullDate).format(ms);
}

/** For a list row: a time today, a weekday this week, a date before that. */
export function formatPast(ms: number, now: number): string {
  const days = daysBetween(ms, now);
  if (days === 0) return time.format(ms);
  if (days === 1) return 'Yesterday';
  return days > 1 && days < 7 ? weekday.format(ms) : formatDate(ms, now);
}

function dayName(ms: number, now: number): string {
  const days = daysBetween(now, ms);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days === -1) return 'Yesterday';
  return days > 1 && days < 7 ? weekday.format(ms) : formatDate(ms, now);
}

export const formatDue = dayName;

/** For something that is still to come, such as "Tomorrow, 8:00 AM". */
export function formatUpcoming(ms: number, now: number): string {
  return `${dayName(ms, now)}, ${time.format(ms)}`;
}

/** The value of a date and time field, which holds local time without a zone. */
export function toInputTime(ms: number): string {
  return new Date(ms - new Date(ms).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kilobytes = bytes / 1024;
  if (kilobytes < 1024) return `${Math.round(kilobytes)} KB`;
  const megabytes = kilobytes / 1024;
  return megabytes < 1024 ? `${megabytes.toFixed(1)} MB` : `${(megabytes / 1024).toFixed(1)} GB`;
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

export function initials(address: Address): string {
  const words = displayName(address)
    .split(/[\s._-]+/)
    .filter((word) => /^[\p{L}\p{N}]/u.test(word));
  const letters = [words[0], words.length > 1 ? words.at(-1) : undefined];
  return (
    letters
      .map((word) => word?.charAt(0) ?? '')
      .join('')
      .toUpperCase() || '?'
  );
}

const PERSON_COLORS: readonly Color[] = ['red', 'orange', 'amber', 'green', 'teal', 'blue', 'violet', 'pink'];

/** The same person always gets the same color. */
export function personColor(email: string): Color {
  let hash = 0;
  for (const char of email.toLowerCase()) hash = (hash * 31 + char.charCodeAt(0)) % 9973;
  return PERSON_COLORS[hash % PERSON_COLORS.length] ?? 'gray';
}

/** Who a row is about: the people who wrote, or who you wrote to when nobody has answered yet. */
export function threadPeople(thread: Thread, mine: ReadonlySet<string>): string {
  const isMe = ({ email }: Address) => mine.has(email.toLowerCase());
  if (thread.participants.every(isMe)) return `To: ${thread.recipients.map(displayName).join(', ')}`;
  if (thread.participants.length === 1) return displayName(thread.participants[0]!);
  return thread.participants
    .map((person) => (isMe(person) ? 'me' : (displayName(person).split(' ')[0] ?? '')))
    .join(', ');
}
