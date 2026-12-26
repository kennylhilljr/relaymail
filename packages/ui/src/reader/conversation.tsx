import { byDate, CategorySchema, type Category, type Message, type Thread } from '@relaymail/mail-core';
import { ChevronDown, Clock, EyeOff, Forward, Pencil, Reply, ReplyAll, Sparkles } from 'lucide-react';
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { ReplySuggestions } from '../ai/reply-suggestions';
import { SummaryBar, ThreadCards } from '../ai/thread-cards';
import { useCollection, useConversation, useFolders, useLabels, useMyEmails } from '../app/queries';
import { useRuntime } from '../app/runtime-context';
import { LabelChip } from '../components/tinted';
import { Button } from '../components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '../components/ui/dropdown-menu';
import { Composer } from '../composer/composer';
import { focusAround } from '../lib/focus';
import { CATEGORY_NAMES, formatUpcoming, plural } from '../lib/format';
import { useNow } from '../lib/use-now';
import { useReplies } from '../state/ai';
import { useFrameHeights } from '../state/frame-heights';
import { useUi } from '../state/ui';
import { MessageCard } from './message-card';
import { ThreadToolbar } from './thread-toolbar';

/** Skimming through the list with J and K should not mark everything as read. */
const READ_AFTER = 700;
/** Pictures can take a while to come from the mail server. The text doesn't wait for them longer than this. */
const SHOW_AFTER = 500;

function CategoryMenu({ thread }: { thread: Thread }) {
  const { actions } = useRuntime();
  const sort = (category: Category) =>
    actions.perform(
      [thread.id],
      { type: 'sort', category, focused: thread.focused, by: 'user' },
      `moved to ${CATEGORY_NAMES[category]}`,
    );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="inline-flex h-4.5 items-center gap-1 rounded-[5px] border border-input px-1.5 text-[11px] font-medium text-muted-foreground hover:text-foreground">
        {CATEGORY_NAMES[thread.category]}
        <ChevronDown className="size-3" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuLabel>
          {thread.sortedBy === 'ai' ? 'Smart category, picked by AI' : 'Smart category'}
        </DropdownMenuLabel>
        {CategorySchema.options.map((category) => (
          <DropdownMenuCheckboxItem
            key={category}
            checked={category === thread.category}
            onSelect={() => void sort(category)}
          >
            {CATEGORY_NAMES[category]}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

interface AnswerProps {
  threadId: string;
  messages: readonly Message[];
}

/** What comes after the last message: the open reply, a saved one, or suggestions and the buttons to start one. */
function Answer({ threadId, messages }: AnswerProps) {
  const { actions } = useRuntime();
  const mine = useMyEmails();
  const hasSuggestions = useReplies((jobs) => threadId in jobs);
  const composer = useUi((ui) =>
    ui.composers.find(({ place, draft }) => place === 'thread' && draft.threadId === threadId),
  );
  const inWindow = useUi((ui) =>
    ui.composers.some(({ place, draft }) => place === 'window' && draft.threadId === threadId),
  );
  const saved = useCollection('drafts').find((draft) => draft.threadId === threadId);

  if (composer) return <Composer key={composer.draft.id} composer={composer} />;
  if (inWindow) return null;
  if (saved) {
    return (
      <div className="flex items-center gap-2 rounded-lg border px-3 py-2">
        <Pencil className="size-4 text-muted-foreground" aria-hidden />
        <span className="min-w-0 flex-1 truncate">You started an answer.</span>
        <Button size="sm" onClick={() => actions.openDraft(saved, 'thread')}>
          Continue
        </Button>
        <Button size="sm" variant="ghost" onClick={() => void actions.discardDraft(saved, 'thread')}>
          Delete
        </Button>
      </div>
    );
  }
  const latest = messages.at(-1);
  const isWaiting = latest !== undefined && !mine.has(latest.from.email.toLowerCase());
  return (
    <>
      <ReplySuggestions threadId={threadId} messages={messages} />
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => void actions.reply('reply')}>
          <Reply aria-hidden /> Reply
        </Button>
        <Button variant="outline" onClick={() => void actions.reply('reply-all')}>
          <ReplyAll aria-hidden /> Reply to all
        </Button>
        <Button variant="outline" onClick={() => void actions.forward()}>
          <Forward aria-hidden /> Forward
        </Button>
        {isWaiting && !hasSuggestions && (
          <Button
            variant="ghost"
            onClick={({ currentTarget }) => {
              focusAround(currentTarget);
              void actions.suggestAnswers(threadId);
            }}
          >
            <Sparkles aria-hidden /> Suggest replies
          </Button>
        )}
      </div>
    </>
  );
}

interface ConversationProps {
  thread: Thread;
  showBack: boolean;
}

/** Give it the thread's id as its React key, so every conversation starts with a clean state. */
export function Conversation({ thread, showBack }: ConversationProps) {
  const { actions } = useRuntime();
  const loaded = useConversation(thread.id);
  const messages = loaded?.messages;
  const folders = useFolders();
  const labels = useLabels();
  const now = useNow();
  const scroller = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [showsHidden, setShowsHidden] = useState(false);
  const [isShown, setIsShown] = useState(false);

  // Decided when a message first shows up, so marking it as read doesn't fold it.
  const added = messages?.filter(({ id }) => !open.has(id)) ?? [];
  if (added.length > 0) {
    const last = messages?.at(-1);
    setOpen(
      new Map([...open, ...added.map((message) => [message.id, !message.read || message === last] as const)]),
    );
  }

  const hidden = loaded?.hidden ?? [];
  const folderOf = ({ folderId }: Message) => folders.get(folderId)?.name ?? 'Trash';
  const listed = showsHidden && messages ? byDate([...messages, ...hidden]) : messages;

  const isLoaded = messages !== undefined && added.length === 0;
  // Mail with a design of its own gets its height a moment after it was added, and that moves everything below it.
  // So the messages show up when all heights are known.
  const isMeasured = useFrameHeights(
    (heights) =>
      messages?.every(({ id, html }) => html === null || !open.get(id) || heights[id] !== undefined) ?? false,
  );
  if (isLoaded && isMeasured && !isShown) setIsShown(true);
  useEffect(() => {
    if (!isLoaded) return;
    const timer = setTimeout(() => setIsShown(true), SHOW_AFTER);
    return () => clearTimeout(timer);
  }, [isLoaded]);

  useLayoutEffect(() => {
    const body = scroller.current;
    if (!body || !isShown) return;
    // An answer or a summary can be started from the list, and then it has to be on screen.
    const started = body.querySelector('[data-composer]') ?? body.querySelector('[data-ai-card]');
    if (started) {
      // Newer browsers return a promise from this. React would take it for the cleanup of the effect and call it.
      started.scrollIntoView({ block: 'nearest' });
      return;
    }
    // Skips the messages that are folded. Without any, the subject is the place to start.
    const first = body.querySelector<HTMLElement>('article[data-open]');
    if (first?.previousElementSibling?.matches('article')) body.scrollTop = first.offsetTop;
  }, [isShown]);

  const markRead = useEffectEvent(() => {
    if (thread.unreadCount > 0) void actions.perform([thread.id], { type: 'read', read: true });
  });
  // Runs again for a new message, but not when the user marks the conversation as unread.
  useEffect(() => {
    const timer = setTimeout(() => markRead(), READ_AFTER);
    return () => clearTimeout(timer);
  }, [thread.id, thread.messageCount]);

  return (
    <div className="flex h-full flex-col">
      <ThreadToolbar thread={thread} showBack={showBack} />
      <SummaryBar thread={thread} />
      <div
        id="conversation"
        ref={scroller}
        role="region"
        aria-label="Conversation"
        tabIndex={0}
        className="relative min-h-0 flex-1 overflow-y-auto focus-visible:outline-offset-[-2px]"
      >
        <header className="px-5 pt-4 pb-3.5">
          <h2 className="text-lg/6 font-semibold text-balance select-text">
            {thread.subject || 'No subject'}
          </h2>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <CategoryMenu thread={thread} />
            {thread.labelIds.map((id) => {
              const label = labels.get(id);
              return (
                label && (
                  <LabelChip
                    key={id}
                    label={label}
                    onRemove={() => void actions.setLabel(label, false, [thread.id])}
                  />
                )
              );
            })}
          </div>
        </header>
        {thread.snoozedUntil !== null && (
          <div className="flex items-center gap-2 border-t bg-muted px-5 py-2">
            <Clock className="size-4 text-muted-foreground" aria-hidden />
            <span className="flex-1">Snoozed until {formatUpcoming(thread.snoozedUntil, now)}</span>
            <Button size="sm" variant="outline" onClick={() => void actions.unsnooze([thread.id])}>
              Back to inbox
            </Button>
          </div>
        )}
        {hidden.length > 0 && (
          <div className="flex items-center gap-2 border-t bg-muted px-5 py-2">
            <EyeOff className="size-4 text-muted-foreground" aria-hidden />
            <span className="flex-1">
              {plural(hidden.length, 'message is', 'messages are')} in{' '}
              {[...new Set(hidden.map(folderOf))].join(' and ')}, not in this conversation
            </span>
            <Button size="sm" variant="outline" onClick={() => setShowsHidden(!showsHidden)}>
              {showsHidden ? 'Hide' : 'Show'}
            </Button>
          </div>
        )}
        <ThreadCards threadId={thread.id} messages={messages ?? []} />
        {/* Not "invisible", because an answer that is opened with the conversation takes the focus. */}
        <div className={isShown ? undefined : 'opacity-0'}>
          {listed?.map((message) => {
            const isHidden = hidden.includes(message);
            const isOpen = open.get(message.id) ?? isHidden;
            return (
              <MessageCard
                key={message.id}
                message={message}
                hiddenIn={isHidden ? folderOf(message) : null}
                isOpen={isOpen}
                onToggle={() => setOpen(new Map(open).set(message.id, !isOpen))}
              />
            );
          })}
          {isLoaded && (
            <div className="border-t px-5 py-4">
              <Answer threadId={thread.id} messages={messages} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
