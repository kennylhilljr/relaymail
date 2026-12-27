import { displayName, formatAddress, type Address, type Message } from '@relaymail/mail-core';
import { ChevronDown, Ellipsis, Forward, Inbox, Reply, ReplyAll } from 'lucide-react';
import { useMyEmails } from '../app/queries';
import { useRuntime } from '../app/runtime-context';
import { Avatar } from '../components/tinted';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../components/ui/dropdown-menu';
import { IconButton } from '../components/ui/icon-button';
import { Popover, PopoverContent, PopoverTrigger } from '../components/ui/popover';
import { formatFull, formatPast, formatTime } from '../lib/format';
import { useNow } from '../lib/use-now';
import { Attachments } from './attachments';
import { HtmlBody } from './html-body';
import { TextBody } from './text-body';

function MessageTime({ sentAt }: { sentAt: number }) {
  const day = formatPast(sentAt, useNow());
  const time = formatTime(sentAt);
  return (
    <time
      dateTime={new Date(sentAt).toISOString()}
      title={formatFull(sentAt)}
      className="shrink-0 text-xs text-muted-foreground tabular-nums"
    >
      {day === time ? time : `${day}, ${time}`}
    </time>
  );
}

/** "to me, Tom", and everything else about the delivery on click. */
function Delivery({ message, mine }: { message: Message; mine: ReadonlySet<string> }) {
  const nameOf = (person: Address) =>
    mine.has(person.email.toLowerCase()) ? 'me' : (displayName(person).split(' ')[0] ?? '');
  const people = [...message.to, ...message.cc, ...message.bcc].map(nameOf);
  const rows: [string, readonly Address[]][] = [
    ['From', [message.from]],
    ['Reply to', message.replyTo],
    ['To', message.to],
    ['Cc', message.cc],
    ['Bcc', message.bcc],
  ];
  return (
    <Popover>
      <PopoverTrigger className="flex max-w-full items-center gap-1 rounded-sm text-xs text-muted-foreground hover:text-foreground">
        <span className="truncate">to {people.join(', ') || 'nobody'}</span>
        <ChevronDown className="size-3 shrink-0" aria-label="Show details" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-96">
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-xs">
          {rows
            .filter(([, list]) => list.length > 0)
            .map(([label, list]) => (
              <div key={label} className="contents">
                <dt className="text-right text-muted-foreground">{label}</dt>
                <dd className="min-w-0 wrap-anywhere select-text">{list.map(formatAddress).join(', ')}</dd>
              </div>
            ))}
          <dt className="text-right text-muted-foreground">Date</dt>
          <dd>{formatFull(message.sentAt)}</dd>
        </dl>
      </PopoverContent>
    </Popover>
  );
}

interface MessageCardProps {
  message: Message;
  /** Where a message is that isn't part of the conversation, such as Spam. */
  hiddenIn: string | null;
  isOpen: boolean;
  onToggle: () => void;
}

export function MessageCard({ message, hiddenIn, isOpen, onToggle }: MessageCardProps) {
  const { actions } = useRuntime();
  const mine = useMyEmails();
  const { from, html, text, sentAt } = message;
  const name = displayName(from);
  const place = hiddenIn !== null && (
    <span className="shrink-0 rounded-[5px] border border-input px-1.5 text-[11px] font-medium text-muted-foreground">
      {hiddenIn}
    </span>
  );

  if (!isOpen) {
    return (
      <article className="border-t">
        <button
          type="button"
          aria-expanded={false}
          onClick={onToggle}
          className="flex h-12 w-full items-center gap-3 px-5 text-left hover:bg-muted"
        >
          <Avatar person={from} className="size-7 text-[11px]" />
          <span className="w-32 truncate font-medium">{name}</span>
          <span className="min-w-0 flex-1 truncate text-muted-foreground">{text.slice(0, 200)}</span>
          {place}
          <MessageTime sentAt={sentAt} />
        </button>
      </article>
    );
  }
  return (
    <article data-open className="border-t px-5 pt-3.5 pb-5">
      {/* Without room for both, the date and the buttons go below the names. */}
      <header className="flex flex-wrap items-start gap-x-3">
        <Avatar person={from} />
        <div className="min-w-40 flex-1">
          <h3>
            <button
              type="button"
              aria-expanded
              onClick={onToggle}
              className="flex max-w-full flex-wrap items-baseline gap-x-1.5 rounded-sm text-left"
            >
              <span className="max-w-full truncate font-semibold">{name}</span>
              {/* Never cut off, because only the address says who this really is. */}
              {name !== from.email && (
                <span className="min-w-0 text-xs wrap-anywhere text-muted-foreground">{from.email}</span>
              )}
            </button>
          </h3>
          <Delivery message={message} mine={mine} />
        </div>
        <div className="ml-auto flex h-7 shrink-0 items-center">
          <span className="mr-1.5 flex items-center gap-2">
            {place}
            <MessageTime sentAt={sentAt} />
          </span>
          <IconButton label="Reply" size="icon-sm" onClick={() => void actions.reply('reply', message.id)}>
            <Reply />
          </IconButton>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton label="More for this message" size="icon-sm">
                <Ellipsis />
              </IconButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => void actions.reply('reply', message.id)}>
                <Reply /> Reply
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void actions.reply('reply-all', message.id)}>
                <ReplyAll /> Reply to all
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void actions.forward(message.id)}>
                <Forward /> Forward
              </DropdownMenuItem>
              {hiddenIn !== null && (
                <DropdownMenuItem onSelect={() => void actions.restore(message)}>
                  <Inbox /> Move to Inbox
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>
      <div className="mt-4 select-text">
        {html === null ? <TextBody message={message} /> : <HtmlBody message={message} html={html} />}
      </div>
      <Attachments message={message} />
    </article>
  );
}
