import { newId, type CalendarEvent, type Task } from '@relaymail/mail-core';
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

  /** Says what was added, and lets the user take it back. */
  function offerRemoval(kind: 'tasks' | 'events', items: readonly { id: string }[], text: string): void {
    offerUndo(text, () =>
      engine.remove(
        kind,
        items.map(({ id }) => id),
      ),
    );
  }

  /** Puts an event at the times it has here. The form follows if it shows the same event. */
  async function place(event: CalendarEvent): Promise<void> {
    await engine.save('events', [event]);
    if (useUi.getState().editedEvent?.id === event.id) useUi.setState({ editedEvent: event });
  }

  /** The form is in the plan panel, so that has to be open. */
  function openEvent(event: CalendarEvent): void {
    showPlan();
    useUi.setState({ editedEvent: event });
  }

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
    editEvent(event: CalendarEvent | null) {
      useUi.setState({ editedEvent: event });
    },
    openEvent,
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
      const moved = place(to);
      // Offered right away, or a quick undo would take back the step before this one.
      offerUndo('Event moved', async () => {
        await moved;
        await place(from);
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
    async saveEvent(event: CalendarEvent) {
      await engine.save('events', [event]);
      useUi.setState({ editedEvent: null, planDay: startOfDay(event.startsAt) });
    },
    async removeEvent(event: CalendarEvent) {
      await engine.remove('events', [event.id]);
      useUi.setState({ editedEvent: null });
      offerUndo('Event deleted', () => engine.save('events', [event]));
    },
  };
}
