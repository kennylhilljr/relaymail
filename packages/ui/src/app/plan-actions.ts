import { newId, type CalendarEvent, type Task } from '@relaymail/mail-core';
import { formatDay, startOfDay } from '../lib/format';
import { updateSettings } from '../state/settings';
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
      updateSettings({ planOpen: true });
      offerUndo(tasks.length === 1 ? 'Added to your tasks' : `${tasks.length} tasks added`, () =>
        engine.remove(
          'tasks',
          tasks.map((task) => task.id),
        ),
      );
    },
    editEvent(event: CalendarEvent | null) {
      useUi.setState({ editedEvent: event });
    },
    /** Opens the form with a new event, for the conversation if there is one. */
    planEvent(threadId: string | null = null) {
      const title = threadId === null ? '' : (engine.thread(threadId)?.subject ?? '');
      updateSettings({ planOpen: true });
      useUi.setState({ editedEvent: newEvent(usefulStart(useUi.getState().planDay), { title, threadId }) });
    },
    /** For mail dropped on a day in the calendar. */
    async eventsFromThreads(ids: readonly string[], day: number) {
      const threads = ids.flatMap((id) => engine.thread(id) ?? []);
      const events = threads.map(({ id, subject }) =>
        newEvent(usefulStart(day), { title: subject, threadId: id }),
      );
      await engine.save('events', events);
      useUi.setState({ planDay: day });
      offerUndo(`Added to ${formatDay(day)}`, () =>
        engine.remove(
          'events',
          events.map((event) => event.id),
        ),
      );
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
