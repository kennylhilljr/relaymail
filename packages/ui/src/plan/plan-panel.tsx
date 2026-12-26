import type { CalendarEvent } from '@relaymail/mail-core';
import { Maximize2, Plus } from 'lucide-react';
import { useMemo, useState, type DragEvent } from 'react';
import { useCollection } from '../app/queries';
import { useRuntime } from '../app/runtime-context';
import { daysOf } from '../calendar/days';
import { keysOf } from '../commands/commands';
import { Button } from '../components/ui/button';
import { Calendar } from '../components/ui/calendar';
import { IconButton } from '../components/ui/icon-button';
import { cn } from '../lib/cn';
import { formatDay, formatTime, startOfDay } from '../lib/format';
import { useThreadDrop } from '../lib/thread-drag';
import { useNow } from '../lib/use-now';
import { useUi } from '../state/ui';
import { EventForm } from './event-form';
import { TaskList } from './task-list';

/** The day in the calendar that a drag is over. */
function dayUnder(event: DragEvent): number | null {
  const day = (event.target as Element).closest<HTMLElement>('[data-day]')?.dataset.day;
  return day ? new Date(`${day}T00:00`).getTime() : null;
}

function MonthView({ day, events }: { day: number; events: readonly CalendarEvent[] }) {
  const { actions } = useRuntime();
  const [month, setMonth] = useState(() => new Date(day));
  const [shownDay, setShownDay] = useState(day);
  const [dropDay, setDropDay] = useState<number | null>(null);
  // Follows a day that was picked elsewhere, for example by saving an event in another month.
  if (shownDay !== day) {
    setShownDay(day);
    setMonth(new Date(day));
  }
  const busy = useMemo(() => new Set(events.flatMap(daysOf)), [events]);
  const { isOver, dropProps } = useThreadDrop((ids, event) => {
    const target = dayUnder(event);
    if (target !== null) void actions.eventsFromThreads(ids, target);
  });
  return (
    <div
      {...dropProps}
      onDragOver={(event) => {
        dropProps.onDragOver(event);
        setDropDay(dayUnder(event));
      }}
    >
      <Calendar
        mode="single"
        required
        selected={new Date(day)}
        onSelect={(date) => useUi.setState({ planDay: date.getTime() })}
        month={month}
        onMonthChange={setMonth}
        modifiers={{
          busy: (date) => busy.has(date.getTime()),
          drop: (date) => isOver && date.getTime() === dropDay,
        }}
        modifiersClassNames={{
          busy: 'after:absolute after:bottom-0.5 after:left-1/2 after:size-1 after:-translate-x-1/2 after:rounded-full after:bg-primary data-[selected]:after:bg-primary-foreground',
          drop: 'rounded-md bg-selected outline-2 outline-ring',
        }}
        labels={{
          labelDayButton: (date, { today, selected, busy: isBusy }) =>
            [today && 'Today', formatDay(date.getTime()), isBusy && 'has events', selected && 'selected']
              .filter(Boolean)
              .join(', '),
        }}
      />
    </div>
  );
}

function Agenda({ day, events }: { day: number; events: readonly CalendarEvent[] }) {
  const { actions } = useRuntime();
  const list = events
    .filter((event) => daysOf(event).includes(day))
    .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.startsAt - b.startsAt);
  if (list.length === 0) return <p className="px-2 py-1.5 text-muted-foreground">Nothing planned.</p>;
  return (
    <ul>
      {list.map((event) => (
        <li key={event.id}>
          <button
            type="button"
            onClick={() => actions.editEvent(event)}
            className="flex w-full gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-muted"
          >
            <span aria-hidden className="w-0.5 shrink-0 self-stretch rounded-full bg-primary" />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{event.title}</span>
              <span className="block truncate text-xs text-muted-foreground">
                {event.allDay ? 'All day' : `${formatTime(event.startsAt)} to ${formatTime(event.endsAt)}`}
                {event.location && `, ${event.location}`}
              </span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** The month, the chosen day and the tasks. Mail can be dropped on a day or on the tasks. */
export function PlanPanel({ className }: { className?: string }) {
  const { actions } = useRuntime();
  const events = useCollection('events');
  const editedEvent = useUi((ui) => ui.editedEvent);
  const planDay = useUi((ui) => ui.planDay);
  const isInCalendar = useUi((ui) => ui.view.kind === 'calendar');
  const today = startOfDay(useNow());
  const day = planDay ?? today;
  return (
    <aside
      aria-label="Calendar and tasks"
      className={cn('flex h-full w-72 shrink-0 flex-col overflow-y-auto border-l bg-background', className)}
    >
      {editedEvent ? (
        <EventForm key={editedEvent.id} initial={editedEvent} />
      ) : (
        <>
          <div className="border-b px-3 pt-3 pb-2">
            <MonthView day={day} events={events} />
          </div>
          <section aria-label="Agenda" className="border-b px-2 pt-3 pb-3">
            <div className="mb-1 flex h-7 items-center gap-1 pl-2">
              <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">
                {day === today ? 'Today' : formatDay(day)}
              </h2>
              {day !== today && (
                <Button size="sm" variant="ghost" onClick={() => useUi.setState({ planDay: null })}>
                  Today
                </Button>
              )}
              {!isInCalendar && (
                <IconButton
                  label="Open the calendar"
                  keys={keysOf('go-calendar')}
                  size="icon-sm"
                  onClick={() => actions.go({ kind: 'calendar' })}
                >
                  <Maximize2 />
                </IconButton>
              )}
              <IconButton label="New event" size="icon-sm" onClick={() => actions.planEvent()}>
                <Plus />
              </IconButton>
            </div>
            <Agenda day={day} events={events} />
          </section>
          <TaskList />
        </>
      )}
    </aside>
  );
}
