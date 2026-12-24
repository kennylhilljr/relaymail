import type { Address } from '../schemas';

/** Hours before now, or days before now with a local time of day. */
export type When = number | readonly [daysAgo: number, time: string];

export interface MessageSeed {
  from: Address | 'me';
  /** Other people it went to. Incoming mail always goes to you as well. */
  to?: readonly Address[];
  cc?: readonly Address[];
  when: When;
  /** `{+3}` becomes the date three days from now. */
  text?: string;
  html?: string;
  files?: readonly { name: string; size: number }[];
  bulk?: boolean;
}

export interface ThreadSeed {
  account: 'work' | 'personal';
  subject: string;
  /** Folder name. Defaults to Inbox. */
  folder?: string;
  labels?: readonly string[];
  /** How many of the newest messages are unread. */
  unread?: number;
  starred?: boolean;
  /** Days from now until it comes back. */
  snoozedFor?: number;
  messages: readonly MessageSeed[];
}

export function atTime(now: number, daysFromNow: number, time: string): number {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  const date = new Date(now);
  date.setDate(date.getDate() + daysFromNow);
  return date.setHours(hours, minutes, 0, 0);
}

export function resolveWhen(when: When, now: number): number {
  return typeof when === 'number' ? now - Math.round(when * 3_600_000) : atTime(now, -when[0], when[1]);
}

export function formatDay(time: number): string {
  return new Date(time).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
}

export function fillDates(text: string, now: number): string {
  return text.replace(/\{([+-]\d+)\}/g, (_match, days: string) =>
    formatDay(atTime(now, Number(days), '12:00')),
  );
}
