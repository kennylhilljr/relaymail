import type { CalendarEvent } from '@relaymail/mail-core';
import { addDays, DAY } from '../lib/format';

const MINUTES = 24 * 60;
/** A shorter event is drawn this long, or nobody could read or click it. In minutes. */
const SHORTEST = 20;
const QUARTER = 15 * 60_000;

/** An event in the column of one day. Events at the same time share the width. */
export interface Block {
  event: CalendarEvent;
  /** Minutes since midnight. */
  start: number;
  end: number;
  column: number;
  columns: number;
}

export function minuteOf(ms: number): number {
  const date = new Date(ms);
  return date.getHours() * 60 + date.getMinutes();
}

/** Counted by the clock, so three in the afternoon is in the same place when the clocks change that day. */
export const timeAt = (day: number, minute: number) => new Date(day).setHours(0, minute, 0, 0);

export const toQuarter = (ms: number) => Math.round(ms / QUARTER) * QUARTER;

/** Whether an event goes above the hours, because it takes whole days. */
export const isLong = ({ allDay, startsAt, endsAt }: CalendarEvent) => allDay || endsAt - startsAt >= DAY;

/** Lays out the events of one day. */
export function placeBlocks(events: readonly CalendarEvent[], day: number): Block[] {
  const nextDay = addDays(day, 1);
  const blocks = events
    .filter((event) => !isLong(event) && event.startsAt < nextDay && event.endsAt > day)
    .map((event): Block => {
      const start = Math.min(event.startsAt < day ? 0 : minuteOf(event.startsAt), MINUTES - SHORTEST);
      const end = event.endsAt >= nextDay ? MINUTES : minuteOf(event.endsAt);
      return { event, start, end: Math.max(end, start + SHORTEST), column: 0, columns: 1 };
    })
    .sort((a, b) => a.start - b.start || b.end - a.end);

  /** Blocks that touch each other, directly or through others. */
  let group: Block[] = [];
  const finish = () => {
    const columns = Math.max(...group.map(({ column }) => column)) + 1;
    for (const block of group) block.columns = columns;
    group = [];
  };
  for (const block of blocks) {
    if (group.length > 0 && group.every(({ end }) => end <= block.start)) finish();
    const taken = new Set(group.filter(({ end }) => end > block.start).map(({ column }) => column));
    while (taken.has(block.column)) block.column += 1;
    group.push(block);
  }
  finish();
  return blocks;
}

const MIN_LENGTH = QUARTER;

/** The event with its end at another time, but never before it has begun. */
export function withEnd(event: CalendarEvent, endsAt: number): CalendarEvent {
  return { ...event, endsAt: Math.max(toQuarter(endsAt), event.startsAt + MIN_LENGTH) };
}

export function withStart(event: CalendarEvent, startsAt: number): CalendarEvent {
  const start = toQuarter(startsAt);
  return { ...event, startsAt: start, endsAt: start + (event.endsAt - event.startsAt) };
}

/** The same event some days later or earlier, at the same time of day. */
export function byDays(event: CalendarEvent, days: number): CalendarEvent {
  const startsAt = addDays(event.startsAt, days);
  // When the clocks go forward, two times of day can become the same one. A short event keeps its length instead.
  const endsAt = isLong(event) ? addDays(event.endsAt, days) : startsAt + (event.endsAt - event.startsAt);
  return { ...event, startsAt, endsAt };
}
