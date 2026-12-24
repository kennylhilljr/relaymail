import type { CalendarEvent } from '@relaymail/mail-core';
import { Mail } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { useCollection } from '../app/queries';
import { useRuntime } from '../app/runtime-context';
import { Button } from '../components/ui/button';
import { Input, Textarea } from '../components/ui/input';
import { Switch } from '../components/ui/switch';
import { daysBetween, startOfDay, toInputTime } from '../lib/format';

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

function addDays(ms: number, days: number): number {
  const date = new Date(ms);
  return date.setDate(date.getDate() + days);
}

/** Give it the event's id as its React key. */
export function EventForm({ initial }: { initial: CalendarEvent }) {
  const { actions } = useRuntime();
  const isSaved = useCollection('events').some(({ id }) => id === initial.id);
  const [event, setEvent] = useState(initial);
  const { title, startsAt, endsAt, allDay, location, notes, threadId } = event;
  const change = (patch: Partial<CalendarEvent>) => setEvent({ ...event, ...patch });

  // An all-day event ends at midnight after its last day. People expect to see the last day itself.
  const lastMoment = Math.max(startsAt, endsAt - 1);
  const type = allDay ? 'date' : 'datetime-local';
  const show = (ms: number) => toInputTime(ms).slice(0, allDay ? 10 : undefined);
  const read = (value: string) => new Date(allDay ? `${value}T00:00` : value).getTime();
  const changeStart = (value: string) => {
    const next = read(value);
    if (Number.isNaN(next)) return;
    // The event keeps its length. Days are counted, because not every day has 24 hours.
    const days = daysBetween(startsAt, lastMoment) + 1;
    change({ startsAt: next, endsAt: allDay ? addDays(next, days) : next + (endsAt - startsAt) });
  };
  const changeEnd = (value: string) => {
    const next = read(value);
    if (!Number.isNaN(next)) change({ endsAt: allDay ? addDays(next, 1) : next });
  };
  const changeAllDay = (on: boolean) => {
    const day = startOfDay(startsAt);
    const nine = new Date(day).setHours(9);
    change(
      on
        ? { allDay: true, startsAt: day, endsAt: addDays(day, 1) }
        : { allDay: false, startsAt: nine, endsAt: nine + 3_600_000 },
    );
  };

  const endsTooEarly = endsAt <= startsAt;
  const save = (submit: FormEvent) => {
    submit.preventDefault();
    if (title.trim() && !endsTooEarly) void actions.saveEvent({ ...event, title: title.trim() });
  };
  return (
    <form className="space-y-3 p-4" onSubmit={save} aria-label={isSaved ? 'Edit event' : 'New event'}>
      <Field label="Title">
        <Input autoFocus required value={title} onChange={({ target }) => change({ title: target.value })} />
      </Field>
      <label className="flex items-center justify-between">
        All day
        <Switch checked={allDay} onCheckedChange={changeAllDay} />
      </label>
      <Field label="Starts">
        <Input
          required
          type={type}
          value={show(startsAt)}
          onChange={({ target }) => changeStart(target.value)}
        />
      </Field>
      <Field label="Ends">
        <Input
          required
          type={type}
          aria-invalid={endsTooEarly}
          value={show(allDay ? lastMoment : endsAt)}
          onChange={({ target }) => changeEnd(target.value)}
        />
      </Field>
      {endsTooEarly && <p className="text-xs text-destructive">It has to end after it starts.</p>}
      <Field label="Where">
        <Input value={location} onChange={({ target }) => change({ location: target.value })} />
      </Field>
      <Field label="Notes">
        <Textarea value={notes} onChange={({ target }) => change({ notes: target.value })} />
      </Field>
      {threadId !== null && (
        <Button variant="ghost" size="sm" className="-ml-2" onClick={() => actions.reveal(threadId)}>
          <Mail aria-hidden /> Open the conversation
        </Button>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={title.trim() === '' || endsTooEarly}>
          Save
        </Button>
        <Button variant="outline" onClick={() => actions.editEvent(null)}>
          Cancel
        </Button>
        {isSaved && (
          <Button variant="destructive" className="ml-auto" onClick={() => void actions.removeEvent(initial)}>
            Delete
          </Button>
        )}
      </div>
    </form>
  );
}
