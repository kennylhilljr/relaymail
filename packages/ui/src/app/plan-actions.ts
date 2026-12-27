import { newId, type CalendarEvent, type Task } from '@relaymail/mail-core';
import { toast } from 'sonner';
import { addDays, formatDay, startOfDay } from '../lib/format';
import { showPlan } from '../state/layout';
import { useUi } from '../state/ui';
import { targetIds } from './mail-actions';
import type { Services } from './runtime';
import { offerUndo } from './undo';

const HOUR = 3_600_000;

function newEvent(startsAt: number, fields: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    id: newId(),
    title: '',
    startsAt,
    endsAt: startsAt + HOUR,
    allDay: false,
    location: '',
    notes: '',
    threadId: null,
    ...fields,
  };
}

/** The next full hour today, or nine in the morning on another day. */
function usefulStart(day: number | null): number {
  const now = new Date();
  if (day !== null && day !== startOfDay(now.getTime())) return new Date(day).setHours(9, 0, 0, 0);
  // After eleven at night, the next full hour would be tomorrow.
  return now.setHours(Math.min(now.getHours() + 1, 23), 0, 0, 0);
}

type Times = Pick<CalendarEvent, 'startsAt' | 'endsAt' | 'allDay'>;

const timesOf = ({ startsAt, endsAt, allDay }: Times): Times => ({ startsAt, endsAt, allDay });
const isSame = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Puts what the user changed in the form into the event as it is stored now, and leaves the rest of it alone. */
function withChanges(now: CalendarEvent, before: CalendarEvent, after: CalendarEvent): CalendarEvent {
  return {
    ...now,
    ...(isSame(timesOf(before), timesOf(after)) ? {} : timesOf(after)),
    title: after.title === before.title ? now.title : after.title,
    location: after.location === before.location ? now.location : after.location,
    notes: after.notes === before.notes ? now.notes : after.notes,
  };
}

export type PlanActions = ReturnType<typeof createPlanActions>;

export function createPlanActions({ engine }: Services) {
  async function addTasks(items: readonly (Pick<Task, 'title'> & Partial<Task>)[]): Promise<Task[]> {
    const tasks = items.map((fields) => ({
      id: newId(),
      notes: '',
      dueAt: null,
      done: false,
      createdAt: Date.now(),
      threadId: null,
      ...fields,
    }));
    await engine.save('tasks', tasks);
    return tasks;
  }

  /** Says what was added, and lets the user take it back. What they have worked on since then stays. */
  function offerRemoval(kind: 'tasks' | 'events', items: readonly { id: string }[], text: string): void {
    offerUndo(text, async () => {
      let hasStayed = false;
      for (const item of items) {
        await engine.change(kind, item.id, (now) => {
          const isUntouched = isSame(now, item);
          hasStayed ||= !isUntouched;
          return isUntouched ? null : now;
        });
      }
      if (hasStayed) toast('What was changed since then stays.');
    });
  }

  /**
   * Puts an event at other times, if it is still there and has the times in `from`. The form follows if it shows the
   * same event, and keeps what was typed.
   */
  async function setTimes(id: string, to: Times, from?: Times): Promise<boolean> {
    let isDone = false;
    await engine.change('events', id, (now) => {
      isDone = !from || isSame(timesOf(now), from);
      return isDone ? { ...now, ...to } : now;
    });
    const { editedEvent, eventBefore } = useUi.getState();
    if (isDone && editedEvent?.id === id && eventBefore) {
      useUi.setState({ editedEvent: { ...editedEvent, ...to }, eventBefore: { ...eventBefore, ...to } });
    }
    return isDone;
  }

  /** Shows the form, which is in the plan panel. Text in it that nobody has saved can be brought back. */
  function showForm(event: CalendarEvent, before = event): void {
    showPlan();
    const { editedEvent: left, eventBefore: leftBefore } = useUi.getState();
    if (left?.id === event.id) return;
    useUi.setState({ editedEvent: event, eventBefore: before });
    if (left && leftBefore && !isSame(left, leftBefore)) {
      offerUndo(
        left.title.trim() ? `“${left.title.trim()}” was not saved` : 'The event was not saved',
        () => {
          showForm(left, leftBefore);
          return Promise.resolve();
        },
      );
    }
  }

  const openEvent = (event: CalendarEvent) => showForm(event);
  const closeEvent = () => useUi.setState({ editedEvent: null, eventBefore: null });

  return {
    addTasks,
    saveTask: (task: Task) => engine.save('tasks', [task]),
    async removeTask(task: Task) {
      await engine.remove('tasks', [task.id]);
      offerUndo('Task deleted', () => engine.save('tasks', [task]));
    },
    async tasksFromThreads(ids = targetIds()) {
      const threads = ids.flatMap((id) => engine.thread(id) ?? []);
      if (threads.length === 0) return;
      const tasks = await addTasks(threads.map(({ id, subject }) => ({ title: subject, threadId: id })));
      showPlan();
      offerRemoval(
        'tasks',
        tasks,
        tasks.length === 1 ? 'Added to your tasks' : `${tasks.length} tasks added`,
      );
    },
    /** Adds something that a conversation asks for. The plan stays closed, because the user is still reading. */
    async addThreadTask(threadId: string, title: string, dueAt: number | null) {
      offerRemoval('tasks', await addTasks([{ title, threadId, dueAt }]), 'Added to your tasks');
    },
    async addThreadEvent(threadId: string, title: string, day: number) {
      const event = newEvent(day, { title, threadId, allDay: true, endsAt: addDays(day, 1) });
      await engine.save('events', [event]);
      useUi.setState({ planDay: day });
      offerRemoval('events', [event], `Added to ${formatDay(day)}`);
    },
    openEvent,
    closeEvent,
    /** For every key pressed in the form. Nothing is stored before `saveEvent`. */
    changeEditedEvent(patch: Partial<CalendarEvent>) {
      useUi.setState(({ editedEvent }) => ({ editedEvent: editedEvent && { ...editedEvent, ...patch } }));
    },
    /** Opens the form with a new event, for the conversation if there is one. */
    planEvent(threadId: string | null = null, startsAt = usefulStart(useUi.getState().planDay)) {
      const title = threadId === null ? '' : (engine.thread(threadId)?.subject ?? '');
      openEvent(newEvent(startsAt, { title, threadId }));
    },
    planEventOn(day: number) {
      openEvent(newEvent(usefulStart(day)));
    },
    planAllDay(day: number) {
      openEvent(newEvent(day, { allDay: true, endsAt: addDays(day, 1) }));
    },
    /** For an event that was dragged to other times. */
    async moveEvent(from: CalendarEvent, to: CalendarEvent) {
      const moved = setTimes(from.id, timesOf(to));
      // Offered right away, or a quick undo would take back the step before this one.
      offerUndo('Event moved', async () => {
        await moved;
        const isBack = await setTimes(from.id, timesOf(from), timesOf(to));
        if (!isBack) toast('The event was changed or deleted since then.');
      });
      await moved;
    },
    /** For mail dropped on a day in the calendar. */
    async eventsFromThreads(ids: readonly string[], day: number) {
      const threads = ids.flatMap((id) => engine.thread(id) ?? []);
      const events = threads.map(({ id, subject }) =>
        newEvent(usefulStart(day), { title: subject, threadId: id }),
      );
      await engine.save('events', events);
      useUi.setState({ planDay: day });
      offerRemoval('events', events, `Added to ${formatDay(day)}`);
    },
    /** Saves what is in the form. Something else that was changed in another tab stays as it is there. */
    async saveEvent() {
      const { editedEvent, eventBefore } = useUi.getState();
      if (!editedEvent || !eventBefore) return;
      const event = { ...editedEvent, title: editedEvent.title.trim() };
      const stored = await engine.change('events', event.id, (now) => withChanges(now, eventBefore, event));
      if (!stored) await engine.save('events', [event]);
      if (useUi.getState().editedEvent?.id === event.id) closeEvent();
      useUi.setState({ planDay: startOfDay(event.startsAt) });
    },
    async removeEvent({ id }: CalendarEvent) {
      const stored = await engine.change('events', id, () => null);
      closeEvent();
      if (stored) offerUndo('Event deleted', () => engine.save('events', [stored]));
    },
  };
}
