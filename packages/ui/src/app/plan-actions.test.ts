import type { CalendarEvent } from '@relaymail/mail-core';
import { afterEach, expect, it, vi } from 'vitest';
import { startOfDay } from '../lib/format';
import { createPlanActions } from './plan-actions';
import type { Services } from './runtime';

afterEach(() => {
  vi.useRealTimers();
});

it('keeps mail that is dropped on today on that day, also late at night', async () => {
  vi.useFakeTimers({ now: new Date(2026, 11, 25, 23, 20), toFake: ['Date'] });
  const save = vi.fn((_kind: string, _events: CalendarEvent[]) => Promise.resolve());
  const engine = { save, thread: (id: string) => ({ id, subject: 'Rates' }) };
  const actions = createPlanActions({ engine } as unknown as Services);
  const today = startOfDay(Date.now());
  await actions.eventsFromThreads(['some-thread'], today);
  const event = save.mock.calls[0]?.[1][0];
  expect(startOfDay(event?.startsAt ?? 0)).toBe(today);
  expect(event?.title).toBe('Rates');
});
