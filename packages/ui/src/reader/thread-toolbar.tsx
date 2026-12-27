import { isInInbox, type Thread } from '@relaymail/mail-core';
import {
  Archive,
  ArrowLeft,
  CalendarPlus,
  ChevronDown,
  ChevronUp,
  Clock,
  Ellipsis,
  FolderInput,
  Inbox,
  ListTodo,
  Mail,
  NotebookPen,
  OctagonAlert,
  Star,
  Tag,
  Trash2,
} from 'lucide-react';
import { AssistantMenu } from '../ai/assistant-menu';
import { useFolders } from '../app/queries';
import { useRuntime } from '../app/runtime-context';
import { useVisibleThreads } from '../app/visible-threads';
import { keysOf } from '../commands/commands';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../components/ui/dropdown-menu';
import { IconButton } from '../components/ui/icon-button';
import { cn } from '../lib/cn';
import { useUi, type PickerPage } from '../state/ui';

/** Every button acts on the open conversation, whatever is selected in the list. */
export function ThreadToolbar({ thread, showBack }: { thread: Thread; showBack: boolean }) {
  const { actions } = useRuntime();
  const list = useVisibleThreads();
  const inInbox = isInInbox(thread, useFolders());
  const position = list.findIndex(({ id }) => id === thread.id);
  const ids = [thread.id];
  // The pickers act on the selection first, so it has to go.
  const pick = (picker: PickerPage) => () => useUi.setState({ selectedIds: new Set(), picker });

  return (
    <div
      role="toolbar"
      aria-label="Conversation"
      className="@container flex min-h-11 shrink-0 flex-wrap items-center gap-0.5 border-b px-2.5 max-sm:gap-0"
    >
      {showBack && (
        <IconButton
          size="icon-sm"
          label="Back to the list"
          keys={keysOf('back')}
          onClick={() => useUi.setState({ reading: false })}
        >
          <ArrowLeft />
        </IconButton>
      )}
      {inInbox ? (
        <IconButton
          size="icon-sm"
          label="Archive"
          keys={keysOf('archive')}
          onClick={() => void actions.archive(ids)}
        >
          <Archive />
        </IconButton>
      ) : (
        <IconButton size="icon-sm" label="Move to Inbox" onClick={() => void actions.toInbox(ids)}>
          <Inbox />
        </IconButton>
      )}
      <IconButton
        size="icon-sm"
        label="Delete"
        keys={keysOf('trash')}
        onClick={() => void actions.trash(ids)}
      >
        <Trash2 />
      </IconButton>
      <IconButton size="icon-sm" label="Snooze" keys={keysOf('snooze')} onClick={pick('snooze')}>
        <Clock />
      </IconButton>
      <span aria-hidden className="mx-1 h-4 w-px bg-border @max-xs:hidden" />
      <IconButton size="icon-sm" label="Label" keys={keysOf('label')} onClick={pick('label')}>
        <Tag />
      </IconButton>
      <IconButton size="icon-sm" label="Move to folder" keys={keysOf('move')} onClick={pick('move')}>
        <FolderInput />
      </IconButton>
      <IconButton
        size="icon-sm"
        label="Star"
        keys={keysOf('star')}
        aria-pressed={thread.starred}
        onClick={() => void actions.toggleStar(ids)}
      >
        <Star className={cn(thread.starred && 'fill-star text-star')} />
      </IconButton>
      <IconButton
        size="icon-sm"
        label="Add to tasks"
        keys={keysOf('task')}
        onClick={() => void actions.tasksFromThreads(ids)}
      >
        <ListTodo />
      </IconButton>
      <AssistantMenu threadId={thread.id} />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <IconButton size="icon-sm" label="More">
            <Ellipsis />
          </IconButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem keys={keysOf('unread')} onSelect={() => void actions.markRead(false, ids)}>
            <Mail /> Mark as unread
          </DropdownMenuItem>
          <DropdownMenuItem keys={keysOf('event')} onSelect={() => actions.planEvent(thread.id)}>
            <CalendarPlus /> Plan an event
          </DropdownMenuItem>
          <DropdownMenuItem keys={keysOf('note')} onSelect={() => void actions.noteFromThread(thread.id)}>
            <NotebookPen /> Add to notes
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void actions.setFocused(!thread.focused, ids)}>
            <Inbox /> {thread.focused ? 'Move to Other' : 'Move to Focused'}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem keys={keysOf('spam')} onSelect={() => void actions.spam(ids)}>
            <OctagonAlert /> Mark as spam
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {position !== -1 && (
        <div className="ml-auto hidden shrink-0 items-center @md:flex">
          <span className="mr-1 text-xs text-muted-foreground tabular-nums">
            {position + 1} of {list.length}
          </span>
          <IconButton
            size="icon-sm"
            label="Previous"
            keys={keysOf('previous')}
            disabled={position === 0}
            onClick={() => actions.step(-1)}
          >
            <ChevronUp />
          </IconButton>
          <IconButton
            size="icon-sm"
            label="Next"
            keys={keysOf('next')}
            disabled={position === list.length - 1}
            onClick={() => actions.step(1)}
          >
            <ChevronDown />
          </IconButton>
        </div>
      )}
    </div>
  );
}
