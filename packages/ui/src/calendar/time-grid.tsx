import type { CalendarEvent, Task } from '@relaymail/mail-core';
import { useLayoutEffect, useRef, type PointerEvent } from 'react';
import { useRuntime } from '../app/runtime-context';
import { cn } from '../lib/cn';
import { addDays, formatDay, formatTime, startOfDay } from '../lib/format';
import { useNow } from '../lib/use-now';
import { isLong, minuteOf, placeBlocks, timeAt, withEnd, withStart, type Block } from './blocks';
import { dateKey, daysOf } from './days';
import { describeTime, EventChip, TaskChip } from './day-items';
import { dragEvent, useMovedEvents } from './drag';

/** Height of an hour in pixels. */
const HOUR = 48;
/** What is at the top at first. Whoever gets up earlier scrolls. */
const FIRST_HOUR = 7;
const HALF_HOUR = 30;
const HOURS = Array.from({ length: 23 }, (_, index) => index + 1);

const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const hour = new Intl.DateTimeFormat(undefined, { hour: 'numeric' });

type Point = Pick<PointerEvent, 'clientX' | 'clientY'>;

interface TimeGridProps {
  days: readonly number[];
  events: readonly CalendarEvent[];
  tasks: readonly Task[];
  onOpenDay: (day: number) => void;
}

/** The hours of one day or of a week, with everything that takes whole days above them. */
export function TimeGrid({ days, events, tasks, onOpenDay }: TimeGridProps) {
  const { actions } = useRuntime();
  const now = useNow();
  const today = startOfDay(now);
  const [shown, show] = useMovedEvents(events);
  const scroller = useRef<HTMLDivElement>(null);
  const columns = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = FIRST_HOUR * HOUR - 12;
  }, []);

  /** The time at a point, also when that is a little outside. */
  const timeUnder = ({ clientX, clientY }: Point): number | null => {
    const box = columns.current?.getBoundingClientRect();
    if (!box) return null;
    const within = (value: number, most: number) => Math.min(Math.max(value, 0), most);
    const column = within(Math.floor(((clientX - box.left) / box.width) * days.length), days.length - 1);
    return timeAt(days[column]!, within(((clientY - box.top) / HOUR) * 60, 24 * 60));
  };
  const move = (down: PointerEvent, event: CalendarEvent) => {
    const grabbedAt = timeUnder(down);
    if (grabbedAt === null) return;
    const change = (point: Point) => {
      const time = timeUnder(point);
      return time === null ? null : withStart(event, event.startsAt + time - grabbedAt);
    };
    dragEvent(down, event, change, show, (moved) => void actions.moveEvent(event, moved));
  };
  const resize = (down: PointerEvent, event: CalendarEvent) => {
    // Otherwise the event would move as well.
    down.stopPropagation();
    const change = (point: Point) => {
      const time = timeUnder(point);
      return time === null ? null : withEnd(event, time);
    };
    dragEvent(down, event, change, show, (moved) => void actions.moveEvent(event, moved));
  };

  const template = { gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` };
  const block = ({ event, start, end, column, columns: count }: Block, day: number) => {
    const height = ((end - start) / 60) * HOUR;
    const isTight = height < 36;
    return (
      <button
        key={event.id}
        type="button"
        onClick={(click) => {
          click.stopPropagation();
          actions.openEvent(event);
        }}
        onPointerDown={(down) => move(down, event)}
        style={{
          top: (start / 60) * HOUR,
          height: height - 1,
          left: `${(column / count) * 100}%`,
          width: `calc(${100 / count}% - 3px)`,
        }}
        className={cn(
          'absolute flex touch-none overflow-hidden rounded-[5px] border-l-3 border-primary bg-selected px-1.5 text-left text-xs leading-4 shadow-xs ring-1 ring-background hover:z-10',
          isTight ? 'items-center gap-1.5' : 'flex-col py-0.5',
        )}
      >
        <span className="max-w-full truncate font-medium">{event.title}</span>
        <span aria-hidden className="max-w-full truncate text-muted-foreground">
          {isTight ? formatTime(event.startsAt) : describeTime(event)}
        </span>
        <span className="sr-only">
          {formatDay(day)}, {describeTime(event)}
        </span>
        {!isTight && event.location && (
          <span className="max-w-full truncate text-muted-foreground">{event.location}</span>
        )}
        {event.endsAt <= addDays(day, 1) && (
          <span
            data-resize
            aria-hidden
            onPointerDown={(down) => resize(down, event)}
            className="absolute inset-x-0 bottom-0 h-1.5 cursor-ns-resize"
          />
        )}
      </button>
    );
  };

  return (
    <div
      ref={scroller}
      tabIndex={0}
      role="region"
      aria-label="Hours"
      className="min-h-0 flex-1 overflow-auto"
    >
      <div className={cn(days.length > 1 && 'min-w-140')}>
        <div className="sticky top-0 z-20 flex border-b bg-background">
          <span className="flex w-16 shrink-0 items-end justify-end pr-2 pb-1.5 text-xs text-muted-foreground">
            All day
          </span>
          <div className="grid min-w-0 flex-1" style={template}>
            {days.map((day) => (
              <div
                key={day}
                role="group"
                aria-label={`${formatDay(day)}, all day`}
                data-date={dateKey(day)}
                onClick={() => actions.planAllDay(day)}
                className="@container min-w-0 border-l px-1 pb-1"
              >
                <button
                  type="button"
                  aria-current={day === today ? 'date' : undefined}
                  onClick={(click) => {
                    click.stopPropagation();
                    onOpenDay(day);
                  }}
                  className={cn(
                    'my-1 flex h-6 items-center gap-1 rounded-md px-1.5 text-xs hover:bg-accent',
                    day === today ? 'font-semibold text-link' : 'text-muted-foreground',
                  )}
                >
                  <span className="sr-only">Open {formatDay(day)}</span>
                  <span aria-hidden>{weekday.format(day)}</span>
                  <span aria-hidden className="text-sm font-semibold tabular-nums">
                    {new Date(day).getDate()}
                  </span>
                </button>
                <div className="flex min-h-5 flex-col gap-px">
                  {shown
                    .filter((event) => isLong(event) && daysOf(event).includes(day))
                    .map((event) => (
                      <EventChip key={event.id} event={event} day={day} show={show} />
                    ))}
                  {tasks
                    .filter(({ dueAt }) => dueAt !== null && startOfDay(dueAt) === day)
                    .map((task) => (
                      <TaskChip key={task.id} task={task} />
                    ))}
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="relative flex" style={{ height: 24 * HOUR }}>
          <div aria-hidden className="relative w-16 shrink-0">
            {HOURS.map((each) => (
              <span
                key={each}
                style={{ top: each * HOUR }}
                className="absolute right-2 -translate-y-1/2 text-[11px] text-muted-foreground tabular-nums"
              >
                {hour.format(new Date(2026, 0, 1, each))}
              </span>
            ))}
          </div>
          <div ref={columns} className="relative grid min-w-0 flex-1" style={template}>
            {HOURS.map((each) => (
              <span
                key={each}
                aria-hidden
                style={{ top: each * HOUR }}
                className="pointer-events-none absolute inset-x-0 border-t"
              />
            ))}
            {days.map((day) => (
              <div
                key={day}
                data-column={dateKey(day)}
                className="relative border-l"
                onClick={(click) => {
                  const time = timeUnder(click);
                  if (time === null) return;
                  const minute = Math.floor(minuteOf(time) / HALF_HOUR) * HALF_HOUR;
                  actions.planEvent(null, timeAt(day, minute));
                }}
              >
                {placeBlocks(shown, day).map((each) => block(each, day))}
                {day === today && (
                  <span
                    aria-hidden
                    style={{ top: (minuteOf(now) / 60) * HOUR }}
                    className="pointer-events-none absolute inset-x-0 z-10 border-t-2 border-destructive before:absolute before:-top-[5px] before:-left-1 before:size-2 before:rounded-full before:bg-destructive"
                  />
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
