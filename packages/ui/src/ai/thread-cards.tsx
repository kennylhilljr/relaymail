import type { Actions, Summary } from '@relaymail/ai-core';
import type { Message, Thread } from '@relaymail/mail-core';
import { ListChecks, ScrollText } from 'lucide-react';
import type { ReactNode } from 'react';
import { useRuntime } from '../app/runtime-context';
import { Button } from '../components/ui/button';
import { focusConversation } from '../lib/focus';
import { closeJob, useActionLists, useSummaries, type Job } from '../state/ai';
import { ActionItems } from './action-items';
import { JobCard, MissingMail, Waiting } from './job-card';
import { ModelMenu } from './model-menu';

/** From this many messages on, reading them all takes longer than a summary. */
const LONG = 3;

/** Offers to sum up a long conversation. It stands above the messages, so that it doesn't move them when it goes. */
export function SummaryBar({ thread: { id, messageCount } }: { thread: Thread }) {
  const { actions } = useRuntime();
  const hasSummary = useSummaries((jobs) => id in jobs);
  const hasActions = useActionLists((jobs) => id in jobs);
  if (messageCount < LONG || hasSummary) return null;
  return (
    <div className="@container flex h-9 shrink-0 items-center gap-1 border-b px-2.5">
      <Button
        size="sm"
        variant="ghost"
        onClick={() => {
          focusConversation();
          void actions.summarizeThread(id);
        }}
      >
        <ScrollText aria-hidden className="@max-3xs:hidden" /> Summarize {messageCount} messages
      </Button>
      {!hasActions && (
        <Button
          size="sm"
          variant="ghost"
          className="@max-lg:hidden"
          onClick={() => {
            focusConversation();
            void actions.findActionItems(id);
          }}
        >
          <ListChecks aria-hidden /> Find action items
        </Button>
      )}
      <div className="ml-auto flex min-w-0">
        <ModelMenu route="summary" />
      </div>
    </div>
  );
}

function Points({ lines }: { lines: readonly string[] }) {
  return (
    <ul className="list-disc space-y-1 pl-4.5 wrap-anywhere select-text marker:text-muted-foreground">
      {lines.map((line, index) => (
        <li key={index}>{line}</li>
      ))}
    </ul>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h4 className="mb-1 text-xs font-semibold text-muted-foreground">{title}</h4>
      {children}
    </div>
  );
}

interface CardProps<T> {
  threadId: string;
  messages: readonly Message[];
  job: Job<T>;
}

function SummaryCard({ threadId, messages, job }: CardProps<Summary>) {
  const { actions } = useRuntime();
  const { value, isRunning, error } = job;
  const again = () => void actions.summarizeThread(threadId);
  const { points = [], decisions = [], actions: items = [] } = value ?? {};
  const isEmpty = points.length + decisions.length + items.length === 0;
  return (
    <JobCard
      kind="summary"
      title="Summary"
      job={job}
      route="summary"
      onAgain={again}
      onClose={() => closeJob(useSummaries, threadId)}
      className="mx-5 mb-4"
    >
      {isEmpty && isRunning && <Waiting>Reading the conversation…</Waiting>}
      {isEmpty && !isRunning && !error && (
        <p className="text-muted-foreground">The model found nothing to sum up here.</p>
      )}
      {points.length > 0 && <Points lines={points} />}
      {decisions.length > 0 && (
        <Part title="Decisions">
          <Points lines={decisions} />
        </Part>
      )}
      {items.length > 0 && (
        <Part title="Action items">
          <ActionItems threadId={threadId} items={items} isRunning={isRunning} />
        </Part>
      )}
      <MissingMail job={job} messages={messages} onAgain={again} />
    </JobCard>
  );
}

function ActionListCard({ threadId, messages, job }: CardProps<Actions>) {
  const { actions } = useRuntime();
  const { value, isRunning, error } = job;
  const again = () => void actions.findActionItems(threadId);
  const items = value?.actions ?? [];
  return (
    <JobCard
      kind="actions"
      title="Action items"
      job={job}
      route="summary"
      onAgain={again}
      onClose={() => closeJob(useActionLists, threadId)}
      className="mx-5 mb-4"
    >
      {items.length === 0 && isRunning && <Waiting>Reading the conversation…</Waiting>}
      {items.length === 0 && !isRunning && !error && (
        <p className="text-muted-foreground">The model found nothing that is still to do.</p>
      )}
      {items.length > 0 && <ActionItems threadId={threadId} items={items} isRunning={isRunning} />}
      <MissingMail job={job} messages={messages} onAgain={again} />
    </JobCard>
  );
}

/** What a model wrote about the conversation, above its messages. */
export function ThreadCards({ threadId, messages }: Omit<CardProps<never>, 'job'>) {
  const summary = useSummaries((jobs) => jobs[threadId]);
  const list = useActionLists((jobs) => jobs[threadId]);
  return (
    <>
      {summary && <SummaryCard threadId={threadId} messages={messages} job={summary} />}
      {list && <ActionListCard threadId={threadId} messages={messages} job={list} />}
    </>
  );
}
