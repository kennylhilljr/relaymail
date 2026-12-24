import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import { useRuntime } from '../app/runtime-context';
import { keysOf } from '../commands/commands';
import { TimeForm } from '../components/time-form';
import { Button } from '../components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '../components/ui/popover';
import { Tooltip } from '../components/ui/tooltip';
import { formatUpcoming } from '../lib/format';
import { laterTimes } from '../lib/snooze-times';
import { useNow } from '../lib/use-now';

export function SendControls({ draftId }: { draftId: string }) {
  const { actions } = useRuntime();
  const now = useNow();
  const [isOpen, setIsOpen] = useState(false);
  const schedule = (time: number) => {
    setIsOpen(false);
    void actions.send(draftId, time);
  };
  return (
    <div className="flex">
      <Tooltip label="Send" keys={keysOf('send')} side="top">
        <Button className="rounded-r-none" onClick={() => void actions.send(draftId)}>
          Send
        </Button>
      </Tooltip>
      <Popover open={isOpen} onOpenChange={setIsOpen}>
        <PopoverTrigger asChild>
          <Button aria-label="Send later" className="ml-px rounded-l-none px-1.5">
            <ChevronDown className="size-3.5" />
          </Button>
        </PopoverTrigger>
        <PopoverContent side="top" align="start" className="p-1.5">
          {laterTimes(now).map(({ label, time }) => (
            <button
              key={label}
              type="button"
              onClick={() => schedule(time)}
              className="flex h-8 w-full items-center justify-between rounded-[5px] px-2 hover:bg-accent"
            >
              {label}
              <span className="text-xs text-muted-foreground">{formatUpcoming(time, now)}</span>
            </button>
          ))}
          <div className="mt-1.5 border-t p-2 pt-3">
            <TimeForm label="Send at" action="Schedule" onPick={schedule} />
            <p className="mt-2 text-xs text-pretty text-muted-foreground">
              RelayMail has to be open at that time. If it isn’t, the message goes out the next time you open
              it.
            </p>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
