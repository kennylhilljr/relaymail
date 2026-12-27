import type { CalendarEvent } from '@relaymail/mail-core';
import { addDays, DAY, daysBetween, formatDay, startOfDay } from '../lib/format';

export const CALENDAR_VIEWS = ['month', 'week', 'day'] as const;
export type CalendarView = (typeof CALENDAR_VIEWS)[number];

/** Every day an event touches. One that ends at midnight doesn't touch the next day. */
export function daysOf({ startsAt, endsAt }: CalendarEvent): number[] {
  const count = daysBetween(startsAt, Math.max(startsAt, endsAt - 1));
  // Noon keeps clear of the hour that daylight saving adds or removes.
  return Array.from({ length: count + 1 }, (_, index) =>
    startOfDay(startOfDay(startsAt) + index * DAY + DAY / 2),
  );
}

/** Weeks start on Sunday, as they do in the small calendar. */
const startOfWeek = (day: number) => addDays(day, -new Date(day).getDay());

/** The days on screen. A month always has six weeks, so the rows keep their height. */
export function daysInView(view: CalendarView, day: number): number[] {
  if (view === 'day') return [startOfDay(day)];
  const first = startOfWeek(startOfDay(view === 'week' ? day : new Date(day).setDate(1)));
  return Array.from({ length: view === 'week' ? 7 : 42 }, (_, index) => startOfDay(addDays(first, index)));
}

/** The same place one month, week or day on. January 31 leads to the last day of February. */
export function stepDay(view: CalendarView, day: number, by: 1 | -1): number {
  if (view !== 'month') return addDays(day, by * (view === 'week' ? 7 : 1));
  const date = new Date(day);
  const lastDay = new Date(date.getFullYear(), date.getMonth() + by + 1, 0).getDate();
  return new Date(date.getFullYear(), date.getMonth() + by, Math.min(date.getDate(), lastDay)).getTime();
}

const month = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });
const range = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

export function titleOf(view: CalendarView, day: number): string {
  if (view === 'month') return month.format(day);
  if (view === 'day') return formatDay(day);
  const days = daysInView('week', day);
  return range.formatRange(days[0]!, days.at(-1)!);
}

/** The value of `data-date`, by which a drag finds the day under the pointer. */
export function dateKey(day: number): string {
  const date = new Date(day);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
