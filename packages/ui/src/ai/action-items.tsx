import { dueTime, type ActionItem } from '@relaymail/ai-core';
import type { CalendarEvent, Task } from '@relaymail/mail-core';
import { Check, Plus } from 'lucide-react';
import { useAccounts, useCollection } from '../app/queries';
import { useRuntime } from '../app/runtime-context';
import { Button } from '../components/ui/button';
import { formatDue } from '../lib/format';
import { useNow } from '../lib/use-now';
import { showPlan } from '../state/layout';

interface AddButtonProps {
  place: 'Tasks' | 'Calendar';
  title: string;
  isAdded: boolean;
  isDisabled: boolean;
  onAdd: () => void;
}

/** Adds something with one click. After that it leads to where the thing is now. */
function AddButton({ place, title, isAdded, isDisabled, onAdd }: AddButtonProps) {
  const Icon = isAdded ? Check : Plus;
  return (
    <Button
      size="sm"
      variant={isAdded ? 'ghost' : 'outline'}
      disabled={isDisabled}
      aria-label={isAdded ? `Added to ${place}, show it: ${title}` : `Add to ${place}: ${title}`}
      onClick={isAdded ? showPlan : onAdd}
    >
      <Icon className="size-3.5" aria-hidden />
      {place}
    </Button>
  );
}

interface ActionItemsProps {
  threadId: string;
  items: readonly ActionItem[];
  /** The model is still writing, so the last one can change. */
  isRunning: boolean;
}

/** What has to be done according to a conversation. Nothing is added before the user clicks. */
export function ActionItems({ threadId, items, isRunning }: ActionItemsProps) {
  const { actions } = useRuntime();
  const accounts = useAccounts();
  const tasks = useCollection('tasks');
  const events = useCollection('events');
  const now = useNow();
  const own = new Set(['me']);
  for (const { name } of accounts.values()) {
    const full = name.trim().toLowerCase();
    if (full !== '') own.add(full).add(full.split(/\s/)[0] ?? full);
  }
  return (
    <ul className="space-y-1.5">
      {items.map(({ title, owner: written, due }, index) => {
        const owner = written?.trim() || null;
        const isOthers = owner !== null && !own.has(owner.toLowerCase());
        // A task belongs to the user, so it has to say when somebody else does the work.
        const name = isOthers ? `${owner}: ${title}` : title;
        const day = dueTime(due);
        const about = [
          owner !== null && (isOthers ? owner : 'You'),
          day === null ? due?.trim() : formatDue(day, now),
        ].filter(Boolean);
        const isIt = (item: Task | CalendarEvent) => item.threadId === threadId && item.title === name;
        return (
          <li key={index} className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <div className="min-w-40 flex-1 wrap-anywhere select-text">
              {title}
              {about.length > 0 && (
                <span className="block text-xs text-muted-foreground">{about.join(' · ')}</span>
              )}
            </div>
            <div className="flex gap-1.5">
              <AddButton
                place="Tasks"
                title={title}
                isAdded={tasks.some(isIt)}
                isDisabled={isRunning}
                onAdd={() => void actions.addThreadTask(threadId, name, day)}
              />
              {day !== null && (
                <AddButton
                  place="Calendar"
                  title={title}
                  isAdded={events.some(isIt)}
                  isDisabled={isRunning}
                  onAdd={() => void actions.addThreadEvent(threadId, name, day)}
                />
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
