import type { OutboxItem } from '@relaymail/mail-core';
import { CalendarClock, Pencil, Send, TriangleAlert } from 'lucide-react';
import { useWaitingMail } from '../app/queries';
import { useRuntime } from '../app/runtime-context';
import { EmptyState } from '../components/empty-state';
import { Button } from '../components/ui/button';
import { cn } from '../lib/cn';
import { formatUpcoming } from '../lib/format';
import { useNow } from '../lib/use-now';
import { recipientNames } from './draft-list';

function statusOf({ state, error, isUncertain, sendAt }: OutboxItem, now: number): string {
  if (state === 'failed') return isUncertain ? 'May not have been sent' : 'Not sent';
  return error ? 'Waiting for a connection' : formatUpcoming(sendAt, now);
}

/** Messages that wait for their time, and messages that could not be sent. */
export function OutboxList() {
  const { actions } = useRuntime();
  const now = useNow();
  const items = useWaitingMail().toSorted((a, b) => a.sendAt - b.sendAt);
  if (items.length === 0) {
    return (
      <EmptyState icon={CalendarClock} title="Nothing scheduled">
        Pick a time from the arrow next to Send, and the message waits here.
      </EmptyState>
    );
  }
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <p className="border-b bg-muted px-4 py-2 text-xs text-muted-foreground">
        RelayMail has to be open when a message is due. If it isn’t, the message goes out the next time you
        open it.
      </p>
      <ul>
        {items.map((item) => (
          <li key={item.id} className="border-b px-4 py-2.5">
            <div className="flex items-baseline gap-2">
              <span className="truncate">{recipientNames(item.draft)}</span>
              <span className="ml-auto shrink-0 text-xs text-muted-foreground">{statusOf(item, now)}</span>
            </div>
            <div className="truncate font-medium">{item.draft.subject || 'No subject'}</div>
            {item.error && (
              <p
                className={cn(
                  'mt-1 flex gap-1.5',
                  item.state === 'failed' ? 'text-destructive' : 'text-muted-foreground',
                )}
              >
                <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                {item.state === 'failed' ? item.error : `${item.error} RelayMail keeps trying.`}
              </p>
            )}
            <div className="mt-2 flex gap-1.5">
              <Button size="sm" variant="outline" onClick={() => void actions.editOutgoing(item.id)}>
                <Pencil className="size-3.5" aria-hidden />
                Edit
              </Button>
              <Button size="sm" variant="outline" onClick={() => void actions.sendNow(item)}>
                <Send className="size-3.5" aria-hidden />
                {item.state === 'failed' ? 'Try again' : 'Send now'}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
