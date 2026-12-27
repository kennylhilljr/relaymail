import type { CalendarEvent } from '@relaymail/mail-core';
import { expect, it, vi } from 'vitest';
import { byDays, placeBlocks, withEnd, withStart } from './blocks';
import { daysInView, stepDay } from './days';

const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();
const event = (id: string, startsAt: number, endsAt: number, allDay = false): CalendarEvent => ({
  id,
  title: id,
  startsAt,
  endsAt,
  allDay,
  location: '',
  notes: '',
  threadId: null,
});
const place = (events: CalendarEvent[], day = 14) =>
  placeBlocks(events, at(day, 0)).map(({ event: { id }, column, columns }) => [id, column, columns]);

it('puts events at the same time next to each other, and only those', () => {
  const events = [
    event('long', at(14, 9), at(14, 12)),
    event('first', at(14, 9), at(14, 10)),
    event('second', at(14, 10), at(14, 11)),
    event('alone', at(14, 12), at(14, 13)),
  ];
  expect(place(events)).toEqual([
    ['long', 0, 2],
    ['first', 1, 2],
    ['second', 1, 2],
    ['alone', 0, 1],
  ]);
});

it('shows an event over midnight on both days, and one that ends at midnight on the first only', () => {
  const party = event('party', at(14, 22), at(15, 2));
  expect(placeBlocks([party], at(14, 0))[0]).toMatchObject({ start: 22 * 60, end: 24 * 60 });
  expect(placeBlocks([party], at(15, 0))[0]).toMatchObject({ start: 0, end: 2 * 60 });
  expect(place([event('film', at(14, 22), at(15, 0))], 15)).toEqual([]);
});

it('leaves what takes whole days to the row above the hours', () => {
  expect(place([event('fair', at(14, 0), at(15, 0), true), event('trip', at(13, 9), at(15, 9))])).toEqual([]);
});

it('moves in quarters of an hour, and never ends an event before it has begun', () => {
  const call = event('call', at(14, 9), at(14, 9, 45));
  expect(withStart(call, at(14, 11, 8))).toMatchObject({ startsAt: at(14, 11, 15), endsAt: at(14, 12) });
  expect(withEnd(call, at(14, 8)).endsAt).toBe(at(14, 9, 15));
  expect(byDays(call, 3)).toMatchObject({ startsAt: at(17, 9), endsAt: at(17, 9, 45) });
});

it('keeps the length of an event that moves to the night the clocks go forward', () => {
  vi.stubEnv('TZ', 'America/New_York');
  const march = (day: number, hour: number, minute = 0) => new Date(2027, 2, day, hour, minute).getTime();
  const moved = byDays(event('backup', march(13, 2, 30), march(13, 3)), 1);
  expect(moved.endsAt - moved.startsAt).toBe(30 * 60_000);
  vi.unstubAllEnvs();
});

it('goes from the last of January to the last of February', () => {
  const january = new Date(2026, 0, 31).getTime();
  expect(stepDay('month', january, 1)).toBe(new Date(2026, 1, 28).getTime());
  expect(stepDay('month', january, -1)).toBe(new Date(2025, 11, 31).getTime());
});

it('counts days by the calendar when the clocks change', () => {
  const days = daysInView('month', new Date(2026, 2, 10).getTime());
  expect(new Set(days.map((day) => new Date(day).toDateString())).size).toBe(42);
  expect(days.every((day) => new Date(day).getHours() === 0)).toBe(true);
});
