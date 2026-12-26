import type { Task } from '@relaymail/mail-core';
import { ChevronRight, Mail, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useCollection } from '../app/queries';
import { useRuntime } from '../app/runtime-context';
import { Calendar } from '../components/ui/calendar';
import { Checkbox } from '../components/ui/checkbox';
import { IconButton } from '../components/ui/icon-button';
import { Popover, PopoverContent, PopoverTrigger } from '../components/ui/popover';
import { cn } from '../lib/cn';
import { daysBetween, formatDue } from '../lib/format';
import { useThreadDrop } from '../lib/thread-drag';
import { useNow } from '../lib/use-now';

function DueDate({ task, onChange }: { task: Task; onChange: (dueAt: number | null) => void }) {
  const now = useNow();
  const [isOpen, setIsOpen] = useState(false);
  const { dueAt, done } = task;
  const isLate = dueAt !== null && !done && daysBetween(now, dueAt) < 0;
  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger
        className={cn('rounded-sm hover:text-foreground', isLate && 'font-medium text-destructive')}
      >
        {dueAt === null ? 'Add a date' : formatDue(dueAt, now)}
      </PopoverTrigger>
      <PopoverContent align="start">
        <Calendar
          mode="single"
          selected={dueAt === null ? undefined : new Date(dueAt)}
          defaultMonth={new Date(dueAt ?? now)}
          onSelect={(date) => {
            // Picking the same day again takes the date away.
            onChange(date?.getTime() ?? null);
            setIsOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

function TaskRow({ task }: { task: Task }) {
  const { actions } = useRuntime();
  const [title, setTitle] = useState(task.title);
  const [savedTitle, setSavedTitle] = useState(task.title);
  // It was renamed in another tab. What is being typed here stays.
  if (savedTitle !== task.title) {
    setSavedTitle(task.title);
    if (title === savedTitle) setTitle(task.title);
  }
  const { threadId } = task;
  const save = (patch: Partial<Task>) => void actions.saveTask({ ...task, ...patch });
  const saveTitle = () => {
    const next = title.trim();
    if (next === '') setTitle(task.title);
    else if (next !== task.title) save({ title: next });
  };
  return (
    <li className="group flex items-start gap-2.5 rounded-md py-1.5 pr-1 pl-2 hover:bg-muted">
      <Checkbox
        className="mt-0.5"
        aria-label={`Done: ${task.title}`}
        checked={task.done}
        onCheckedChange={(done) => save({ done: done === true })}
      />
      <div className="min-w-0 flex-1">
        <input
          aria-label="Task"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          onBlur={saveTitle}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
          }}
          className={cn(
            'w-full truncate rounded-sm bg-transparent',
            task.done && 'text-muted-foreground line-through',
          )}
        />
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <DueDate task={task} onChange={(dueAt) => save({ dueAt })} />
          {threadId !== null && (
            <button
              type="button"
              className="flex items-center gap-1 rounded-sm hover:text-foreground"
              onClick={() => actions.reveal(threadId)}
            >
              <Mail className="size-3" aria-hidden /> Open mail
            </button>
          )}
        </div>
      </div>
      <IconButton
        label="Delete task"
        size="icon-sm"
        className="size-6 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
        onClick={() => void actions.removeTask(task)}
      >
        <Trash2 className="size-3.5" />
      </IconButton>
    </li>
  );
}

const NO_DATE = Number.MAX_SAFE_INTEGER;

export function TaskList() {
  const { actions } = useRuntime();
  const tasks = useCollection('tasks');
  const [title, setTitle] = useState('');
  const [showDone, setShowDone] = useState(false);
  const { isOver, dropProps } = useThreadDrop((ids) => void actions.tasksFromThreads(ids));
  const open = tasks
    .filter((task) => !task.done)
    .sort((a, b) => (a.dueAt ?? NO_DATE) - (b.dueAt ?? NO_DATE) || a.createdAt - b.createdAt);
  const done = tasks.filter((task) => task.done).sort((a, b) => b.createdAt - a.createdAt);

  return (
    <section
      aria-label="Tasks"
      className={cn(
        'flex-1 rounded-lg px-2 pt-3 pb-4',
        isOver && 'bg-selected outline-2 -outline-offset-4 outline-ring',
      )}
      {...dropProps}
    >
      <h2 className="px-2 text-sm font-semibold">Tasks</h2>
      <form
        className="mt-1.5 flex items-center gap-2 px-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (title.trim()) void actions.addTasks([{ title: title.trim() }]);
          setTitle('');
        }}
      >
        <Plus className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <input
          aria-label="New task"
          placeholder="Add a task, or drop mail here"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          className="h-8 w-full bg-transparent outline-none placeholder:text-muted-foreground"
        />
      </form>
      <ul>
        {open.map((task) => (
          <TaskRow key={task.id} task={task} />
        ))}
      </ul>
      {done.length > 0 && (
        <>
          <button
            type="button"
            aria-expanded={showDone}
            onClick={() => setShowDone(!showDone)}
            className="mt-2 flex h-6 items-center gap-1 rounded-md px-2 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            <ChevronRight
              className={cn('size-3 transition-transform', showDone && 'rotate-90')}
              aria-hidden
            />
            Done ({done.length})
          </button>
          {showDone && (
            <ul>
              {done.map((task) => (
                <TaskRow key={task.id} task={task} />
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
