import type { CalendarEvent, Task } from '@relaymail/mail-core';
import { useRuntime } from '../app/runtime-context';
import { Checkbox } from '../components/ui/checkbox';
import { cn } from '../lib/cn';
import { daysBetween, formatTime } from '../lib/format';
import { byDays, isLong } from './blocks';
import { dayAt, dragEvent, type ShowMoved } from './drag';

export const describeTime = ({ allDay, startsAt, endsAt }: CalendarEvent) =>
  allDay ? 'All day' : `${formatTime(startsAt)} to ${formatTime(endsAt)}`;

/** One line for an event, in a month or above the hours. It can be dragged to another day. */
export function EventChip({ event, day, show }: { event: CalendarEvent; day: number; show: ShowMoved }) {
  const { actions } = useRuntime();
  return (
    <button
      type="button"
      onClick={(click) => {
        click.stopPropagation();
        actions.openEvent(event);
      }}
      onPointerDown={(down) =>
        dragEvent(
          down,
          event,
          (point) => {
            const target = dayAt(point);
            return target === null ? null : byDays(event, daysBetween(day, target));
          },
          show,
          (moved) => void actions.moveEvent(event, moved),
        )
      }
      className={cn(
        'flex h-5 w-full min-w-0 items-center gap-1 rounded-[5px] px-1.5 text-left text-xs',
        isLong(event) ? 'bg-selected font-medium' : 'hover:bg-accent',
      )}
    >
      {/* The name comes first for a screen reader, and the time for everybody else. */}
      <span className="truncate">{event.title}</span>
      <span className="sr-only">{describeTime(event)}</span>
      {!isLong(event) && (
        <span aria-hidden className="order-first flex shrink-0 items-center gap-1">
          <span className="size-1.5 rounded-full bg-primary" />
          <span className="text-muted-foreground tabular-nums @max-[110px]:hidden">
            {formatTime(event.startsAt)}
          </span>
        </span>
      )}
    </button>
  );
}

export function TaskChip({ task }: { task: Task }) {
  const { actions } = useRuntime();
  return (
    <label
      className="flex h-5 min-w-0 items-center gap-1.5 rounded-[5px] px-1 text-xs hover:bg-accent"
      onClick={(click) => click.stopPropagation()}
    >
      <Checkbox
        className="size-3.5"
        aria-label={`Done: ${task.title}`}
        checked={task.done}
        onCheckedChange={(done) => void actions.saveTask({ ...task, done: done === true })}
      />
      <span className={cn('truncate', task.done && 'text-muted-foreground line-through')}>{task.title}</span>
    </label>
  );
}
