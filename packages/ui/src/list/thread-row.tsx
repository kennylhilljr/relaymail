import type { Label, Thread } from '@relaymail/mail-core';
import { Archive, Check, Clock, Paperclip, Star, Trash2, type LucideIcon } from 'lucide-react';
import { memo, type DragEvent, type MouseEvent } from 'react';
import { useRuntime } from '../app/runtime-context';
import { Avatar, LabelChip } from '../components/tinted';
import { cn } from '../lib/cn';
import { formatPast, formatUpcoming, threadPeople } from '../lib/format';
import { startThreadDrag } from '../lib/thread-drag';
import { useUi } from '../state/ui';

export const rowId = (threadId: string) => `thread-${threadId}`;

export interface ThreadRowProps {
  thread: Thread;
  index: number;
  top: number;
  height: number;
  /** One line across a wide list, instead of three lines in a narrow one. */
  wide: boolean;
  compact: boolean;
  isActive: boolean;
  isSelected: boolean;
  labels: ReadonlyMap<string, Label>;
  mine: ReadonlySet<string>;
  now: number;
}

/** Buttons inside a row act on that row and don't open it. They are reachable by shortcut, not by Tab. */
function RowButton({ label, icon: Icon, onPress }: { label: string; icon: LucideIcon; onPress: () => void }) {
  return (
    <button
      type="button"
      tabIndex={-1}
      title={label}
      aria-label={label}
      onClick={(event) => {
        event.stopPropagation();
        onPress();
      }}
      className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
    >
      <Icon className="size-4" aria-hidden />
    </button>
  );
}

function SelectBox({
  isSelected,
  onPress,
  children,
}: {
  isSelected: boolean;
  onPress: () => void;
  children?: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={isSelected}
      aria-label="Select"
      tabIndex={-1}
      onClick={(event) => {
        event.stopPropagation();
        onPress();
      }}
      className="group/select relative grid size-8 shrink-0 place-items-center"
    >
      {children && (
        <span className={cn('transition-opacity group-hover/select:opacity-0', isSelected && 'opacity-0')}>
          {children}
        </span>
      )}
      <span
        className={cn(
          'absolute inset-2 grid place-items-center rounded-[5px] border border-input bg-card',
          children && 'opacity-0 group-hover/select:opacity-100',
          isSelected && 'border-primary bg-primary text-primary-foreground opacity-100',
        )}
      >
        {isSelected && <Check className="size-3 stroke-3" aria-hidden />}
      </span>
    </button>
  );
}

export const ThreadRow = memo(function ThreadRow({
  thread,
  index,
  top,
  height,
  wide,
  compact,
  isActive,
  isSelected,
  labels,
  mine,
  now,
}: ThreadRowProps) {
  const { actions } = useRuntime();
  const { id } = thread;
  const isUnread = thread.unreadCount > 0;
  const people = threadPeople(thread, mine);
  const chips = thread.labelIds.flatMap((labelId) => labels.get(labelId) ?? []);
  const person =
    thread.participants.find(({ email }) => !mine.has(email.toLowerCase())) ?? thread.recipients[0];
  const time =
    thread.snoozedUntil === null
      ? formatPast(thread.lastMessageAt, now)
      : formatUpcoming(thread.snoozedUntil, now);

  const onClick = (event: MouseEvent) => {
    if (event.shiftKey) actions.selectTo(id);
    else if (event.metaKey || event.ctrlKey) actions.toggleSelected(id);
    else actions.open(id);
  };
  const onDragStart = (event: DragEvent) => {
    const { selectedIds } = useUi.getState();
    const ids = selectedIds.has(id) ? [...selectedIds] : [id];
    startThreadDrag(event, ids, ids.length === 1 ? thread.subject : `${ids.length} conversations`);
  };

  const star = (wide || thread.starred) && (
    <button
      type="button"
      tabIndex={-1}
      aria-pressed={thread.starred}
      aria-label="Star"
      onClick={(event) => {
        event.stopPropagation();
        void actions.toggleStar([id]);
      }}
      className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground hover:text-star"
    >
      <Star className={cn('size-4', thread.starred && 'fill-star text-star')} aria-hidden />
    </button>
  );
  const dot = isUnread && (
    <span className={cn('absolute size-2 rounded-full bg-primary', wide ? 'left-1' : 'top-4.5 left-1.5')}>
      <span className="sr-only">Unread</span>
    </span>
  );
  const clip = thread.attachmentNames.length > 0 && (
    <Paperclip className="size-3.5 shrink-0 text-muted-foreground" aria-label="Has attachments" />
  );
  const timeText = (
    <span
      className={cn(
        'shrink-0 text-xs tabular-nums',
        isUnread ? 'font-medium text-link' : 'text-muted-foreground',
      )}
    >
      {time}
    </span>
  );
  const count = thread.messageCount > 1 && (
    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{thread.messageCount}</span>
  );
  const quickActions = (
    <div
      role="gridcell"
      className={cn(
        'absolute right-2 hidden rounded-md border bg-popover shadow-xs group-hover/row:flex',
        wide ? 'inset-y-0 my-auto h-7.5' : 'top-1.5',
      )}
    >
      {!wide && !thread.starred && (
        <RowButton label="Add star" icon={Star} onPress={() => void actions.toggleStar([id])} />
      )}
      <RowButton label="Archive" icon={Archive} onPress={() => void actions.archive([id])} />
      <RowButton label="Delete" icon={Trash2} onPress={() => void actions.trash([id])} />
      <RowButton
        label="Snooze"
        icon={Clock}
        onPress={() => useUi.setState({ activeId: id, selectedIds: new Set(), picker: 'snooze' })}
      />
    </div>
  );

  return (
    <div
      id={rowId(id)}
      role="row"
      aria-rowindex={index + 1}
      aria-selected={isSelected || isActive}
      draggable
      onClick={onClick}
      onDragStart={onDragStart}
      style={{ height, transform: `translateY(${top}px)` }}
      className={cn(
        'group/row absolute inset-x-0 top-0 flex border-b select-none',
        wide ? 'items-center gap-1 pr-4 pl-3' : 'gap-2.5 pr-3 pl-4.5',
        isActive || isSelected ? 'bg-selected' : 'hover:bg-muted',
      )}
    >
      {wide ? (
        <>
          <div role="gridcell" className="flex items-center">
            {dot}
            <SelectBox isSelected={isSelected} onPress={() => actions.toggleSelected(id)} />
            {star}
          </div>
          <div role="gridcell" className="flex min-w-0 flex-1 items-center gap-3">
            <span className="flex w-44 shrink-0 items-center gap-1.5">
              <span className={cn('truncate', isUnread && 'font-semibold')}>{people}</span>
              {count}
            </span>
            {chips.map((label) => (
              <LabelChip key={label.id} label={label} />
            ))}
            <span className="min-w-0 flex-1 truncate">
              <span className={cn(isUnread && 'font-semibold')}>{thread.subject}</span>
              <span className="ml-2 text-muted-foreground">{thread.snippet}</span>
            </span>
            {clip}
            {timeText}
          </div>
        </>
      ) : (
        <>
          <div role="gridcell" className={cn('flex', compact ? 'pt-2' : 'pt-3')}>
            {dot}
            <SelectBox isSelected={isSelected} onPress={() => actions.toggleSelected(id)}>
              {person && <Avatar person={person} />}
            </SelectBox>
          </div>
          <div role="gridcell" className={cn('min-w-0 flex-1', compact ? 'pt-1.5' : 'pt-2.5')}>
            <div className="flex items-baseline gap-1.5">
              <span className={cn('truncate', isUnread && 'font-semibold')}>{people}</span>
              {count}
              <span className="ml-auto">{timeText}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className={cn('min-w-0 flex-1 truncate', isUnread && 'font-semibold')}>
                {thread.subject}
              </span>
              {compact && chips.slice(0, 1).map((label) => <LabelChip key={label.id} label={label} />)}
              {star}
              {clip}
            </div>
            {!compact && (
              <div className="-mt-0.5 flex items-center gap-1.5">
                <span className="min-w-0 flex-1 truncate text-muted-foreground">{thread.snippet}</span>
                {chips.slice(0, 2).map((label) => (
                  <LabelChip key={label.id} label={label} />
                ))}
              </div>
            )}
          </div>
        </>
      )}
      {quickActions}
    </div>
  );
});
