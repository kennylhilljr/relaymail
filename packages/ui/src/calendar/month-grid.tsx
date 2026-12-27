import type { CalendarEvent, Task } from '@relaymail/mail-core';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useRuntime } from '../app/runtime-context';
import { cn } from '../lib/cn';
import { formatDay, startOfDay } from '../lib/format';
import { useNow } from '../lib/use-now';
import { isLong } from './blocks';
import { dateKey, daysOf } from './days';
import { EventChip, TaskChip } from './day-items';
import { useMovedEvents } from './drag';

const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
/** Heights in pixels, of the line with the date and of each line under it. */
const DATE_LINE = 28;
const LINE = 21;

interface MonthGridProps {
  days: readonly number[];
  /** Any day of the month that is shown. */
  day: number;
  events: readonly CalendarEvent[];
  tasks: readonly Task[];
  onOpenDay: (day: number) => void;
}

export function MonthGrid({ days, day, events, tasks, onOpenDay }: MonthGridProps) {
  const { actions } = useRuntime();
  const today = startOfDay(useNow());
  const [shown, show] = useMovedEvents(events);
  const grid = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(3);
  useLayoutEffect(() => {
    const element = grid.current;
    if (!element) return;
    const measure = () => setRoom(Math.max(1, Math.floor((element.clientHeight / 6 - DATE_LINE) / LINE)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const byDay = useMemo(() => {
    const found = new Map<number, CalendarEvent[]>();
    const sorted = [...shown].sort(
      (a, b) => Number(isLong(b)) - Number(isLong(a)) || a.startsAt - b.startsAt,
    );
    for (const event of sorted) {
      for (const each of daysOf(event)) found.set(each, [...(found.get(each) ?? []), event]);
    }
    return found;
  }, [shown]);
  const month = new Date(day).getMonth();

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div aria-hidden className="grid shrink-0 grid-cols-7 border-b">
        {days.slice(0, 7).map((each) => (
          <span key={each} className="px-2 py-1 text-right text-xs font-medium text-muted-foreground">
            {weekday.format(each)}
          </span>
        ))}
      </div>
      <div ref={grid} className="grid min-h-0 flex-1 grid-cols-7 grid-rows-6">
        {days.map((each) => {
          const items = [
            ...(byDay.get(each) ?? []).map((event) => (
              <EventChip key={event.id} event={event} day={each} show={show} />
            )),
            ...tasks
              .filter(({ dueAt }) => dueAt !== null && startOfDay(dueAt) === each)
              .map((task) => <TaskChip key={task.id} task={task} />),
          ];
          const visible = items.length <= room ? items : items.slice(0, room - 1);
          return (
            <div
              key={each}
              role="group"
              aria-label={formatDay(each)}
              data-date={dateKey(each)}
              onClick={() => actions.planEventOn(each)}
              className={cn(
                '@container min-w-0 overflow-hidden border-r border-b px-1 [&:nth-child(7n)]:border-r-0',
                new Date(each).getMonth() !== month && 'bg-muted',
              )}
            >
              <div className="flex h-7 items-center justify-end">
                <button
                  type="button"
                  aria-label={`Open ${formatDay(each)}`}
                  aria-current={each === today ? 'date' : undefined}
                  onClick={(click) => {
                    click.stopPropagation();
                    onOpenDay(each);
                  }}
                  className={cn(
                    'grid h-5.5 min-w-5.5 place-items-center rounded-full px-1 text-xs tabular-nums hover:bg-accent',
                    each === today &&
                      'bg-primary font-semibold text-primary-foreground hover:bg-primary-hover',
                    new Date(each).getMonth() !== month && each !== today && 'text-muted-foreground',
                  )}
                >
                  {new Date(each).getDate()}
                </button>
              </div>
              <div className="flex flex-col gap-px">
                {visible}
                {items.length > visible.length && (
                  <button
                    type="button"
                    onClick={(click) => {
                      click.stopPropagation();
                      onOpenDay(each);
                    }}
                    className="h-5 truncate rounded-[5px] px-1.5 text-left text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
                  >
                    {items.length - visible.length} more
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
