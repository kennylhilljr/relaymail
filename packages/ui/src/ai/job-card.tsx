import type { RouteId } from '@relaymail/ai-core';
import type { Message } from '@relaymail/mail-core';
import { LoaderCircle, RotateCw, Sparkles, Square, X } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { IconButton } from '../components/ui/icon-button';
import { cn } from '../lib/cn';
import { focusAround } from '../lib/focus';
import { plural } from '../lib/format';
import type { CardKind, Job } from '../state/ai';
import { ModelMenu } from './model-menu';
import { openSettings } from './models';
import { Problem } from './problem';

/** Stands where the text will be. A model on the user's own computer can take a while to read long mail. */
export function Waiting({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-center gap-2 text-muted-foreground">
      <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
      {children}
    </p>
  );
}

interface StopOrAgainProps {
  job: Job<unknown> | undefined;
  /** What the button is called when nothing is being written. */
  again: string;
  onAgain: () => void;
}

/** Stops a model that is writing. Afterwards it has the same thing written once more. */
export function StopOrAgain({ job, again, onAgain }: StopOrAgainProps) {
  return job?.isRunning ? (
    <IconButton label="Stop" size="icon-sm" onClick={job.stop}>
      <Square className="size-3.5" />
    </IconButton>
  ) : (
    <IconButton label={again} size="icon-sm" onClick={onAgain}>
      <RotateCw className="size-3.5" />
    </IconButton>
  );
}

interface MissingMailProps {
  job: Job<unknown>;
  /** The conversation as it is now, if newer messages matter. */
  messages?: readonly Message[];
  onAgain?: () => void;
}

/** Says what the model has not read, so that nobody takes a part for the whole. */
export function MissingMail({ job: { prompt, isRunning }, messages = [], onAgain }: MissingMailProps) {
  if (!prompt) return null;
  const { dropped, cut } = prompt.trimmed;
  const latest = messages.at(-1);
  const isOld = !isRunning && latest !== undefined && !prompt.messages.some(({ id }) => id === latest.id);
  const isTrimmed = dropped > 0 || cut;
  if (!isTrimmed && !isOld) return null;
  return (
    <div className="space-y-1 text-xs text-pretty text-muted-foreground">
      {isTrimmed && (
        <p>
          {dropped > 0 && `${plural(dropped, 'message')} did not fit into the model. `}
          {cut && 'Long messages were shortened. '}
          <button type="button" className="text-link hover:underline" onClick={() => openSettings('models')}>
            Change the limits
          </button>
        </p>
      )}
      {isOld && (
        <p>
          A newer message has arrived since.{' '}
          <button
            type="button"
            className="text-link hover:underline"
            onClick={({ currentTarget }) => {
              focusAround(currentTarget);
              onAgain?.();
            }}
          >
            Include it
          </button>
        </p>
      )}
    </div>
  );
}

interface JobCardProps {
  /** Tells the cards of a conversation apart. */
  kind: CardKind;
  title: string;
  job: Job<unknown>;
  route: RouteId;
  /** Has it written once more, for example by another model. */
  onAgain: () => void;
  onClose: () => void;
  /** More controls for the header. */
  controls?: ReactNode;
  className?: string;
  children: ReactNode;
}

/** The frame around something that a model writes about a conversation. */
export function JobCard({
  kind,
  title,
  job,
  route,
  onAgain,
  onClose,
  controls,
  className,
  children,
}: JobCardProps) {
  const { model, isRunning, error } = job;
  const card = useRef<HTMLElement>(null);
  // One that was asked for a moment ago has no model yet, and it has to be on screen. One that was there before must
  // not move the mail when the conversation is opened again.
  const [isNew] = useState(model === null);
  useLayoutEffect(() => {
    if (isNew) card.current?.scrollIntoView({ block: 'nearest' });
  }, [isNew]);
  return (
    <section
      ref={card}
      aria-label={title}
      aria-busy={isRunning}
      data-ai-card={kind}
      className={cn('@container rounded-lg border bg-card', className)}
    >
      <header className="flex h-10 items-center gap-2 border-b pr-1.5 pl-3">
        <Sparkles className="size-4 shrink-0 text-muted-foreground @max-xs:hidden" aria-hidden />
        <h3 className="truncate font-semibold @sm:shrink-0">{title}</h3>
        <div className="ml-auto flex min-w-0 items-center @max-sm:shrink-0">
          {controls}
          <ModelMenu route={route} model={model} onChoose={onAgain} />
          <StopOrAgain job={job} again="Write again" onAgain={onAgain} />
          <IconButton
            label="Close"
            size="icon-sm"
            onClick={({ currentTarget }) => {
              focusAround(currentTarget);
              onClose();
            }}
          >
            <X />
          </IconButton>
        </div>
      </header>
      <span role="status" className="sr-only">
        {isRunning ? `${title}: the model is working` : `${title}: done`}
      </span>
      {/* Starts with some room, so that the first lines don't push the mail down. */}
      <div className="min-h-28 space-y-3 p-3">
        {children}
        {error && <Problem error={error} route={route} onRetry={onAgain} />}
      </div>
    </section>
  );
}
