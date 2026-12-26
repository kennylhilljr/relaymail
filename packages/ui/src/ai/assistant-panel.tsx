import { AiError, splitAnswer } from '@relaymail/ai-core';
import { displayName, type Message } from '@relaymail/mail-core';
import { ArrowUp, X } from 'lucide-react';
import { useState, type FormEvent, type KeyboardEvent } from 'react';
import { useAccounts } from '../app/queries';
import { useRuntime } from '../app/runtime-context';
import { Button } from '../components/ui/button';
import { IconButton } from '../components/ui/icon-button';
import { Textarea } from '../components/ui/input';
import { cn } from '../lib/cn';
import { focusAround, focusConversation } from '../lib/focus';
import { formatPast } from '../lib/format';
import { isComposing } from '../lib/keys';
import { useNow } from '../lib/use-now';
import { choiceFor, useAi, useAiState, useAnswers, type AskedQuestion } from '../state/ai';
import { usePanelCovers } from '../state/layout';
import { useUi } from '../state/ui';
import { MissingMail, StopOrAgain, Waiting } from './job-card';
import { LocalOnlySwitch } from './local-only-switch';
import { ModelMenu } from './model-menu';
import { Problem } from './problem';

/** Each of them has its answer in the demo mail. */
const DEMO_QUESTIONS = [
  'What did Sarah say about the Q3 budget last week?',
  'When does my flight to Chicago leave?',
  'How much is the CloudForge invoice?',
];

const close = () => useUi.setState({ assistantOpen: false });

function QuestionForm() {
  const { actions } = useRuntime();
  const [text, setText] = useState('');
  const isIndexing = useUi((ui) => ui.indexing);
  const isEmpty = text.trim() === '';
  const ask = () => {
    if (isEmpty) return;
    void actions.askMail(text);
    setText('');
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Escape') event.currentTarget.blur();
    if (event.key !== 'Enter' || event.shiftKey || isComposing(event.nativeEvent)) return;
    event.preventDefault();
    ask();
  };
  return (
    <form
      className="shrink-0 border-b p-3"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        ask();
      }}
    >
      <Textarea
        id="assistant-question"
        autoFocus
        rows={2}
        aria-label="Question about your mail"
        placeholder="Ask about your mail"
        value={text}
        onChange={({ target }) => setText(target.value)}
        onKeyDown={onKeyDown}
        className="block min-h-14 resize-none"
      />
      <div className="mt-2 flex items-center justify-between gap-2">
        <div className="-ml-1.5 flex min-w-0">
          <ModelMenu route="writing" />
        </div>
        <Button type="submit" size="sm" disabled={isEmpty}>
          <ArrowUp aria-hidden /> Ask
        </Button>
      </div>
      {isIndexing && (
        <p className="mt-2 text-xs text-pretty text-muted-foreground">
          Your mail is still being indexed, so an answer can miss some of it.
        </p>
      )}
    </form>
  );
}

/** Shows a message that an answer is based on. */
function useReveal() {
  const { actions } = useRuntime();
  const panelCovers = usePanelCovers();
  return ({ threadId }: Message) => {
    if (panelCovers) close();
    actions.reveal(threadId);
  };
}

function SourceList({ messages, cited }: { messages: readonly Message[]; cited: readonly number[] }) {
  const reveal = useReveal();
  const now = useNow();
  return (
    <ol aria-label="Sources" className="space-y-0.5">
      {cited.map((number) => {
        const message = messages[number - 1];
        return (
          message && (
            <li key={number}>
              <button
                type="button"
                onClick={() => reveal(message)}
                className="-mx-1.5 flex w-[calc(100%+0.75rem)] gap-2 rounded-md px-1.5 py-1 text-left hover:bg-accent"
              >
                <span className="w-4 shrink-0 text-right text-xs/5 text-muted-foreground tabular-nums">
                  {number}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{message.subject || 'No subject'}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {displayName(message.from)}, {formatPast(message.sentAt, now)}
                  </span>
                </span>
              </button>
            </li>
          )
        );
      })}
    </ol>
  );
}

/** What follows a number directly, such as the full stop of its sentence. */
const CLOSING = /^[^\s\p{L}\p{N}]+/u;

/** The answer, with a button at every number that stands for a message. */
function AnswerText({ text, messages }: { text: string; messages: readonly Message[] }) {
  const reveal = useReveal();
  const parts = splitAnswer(text, messages.length);
  const cited = [...new Set(parts.filter((part) => typeof part === 'number'))].sort((a, b) => a - b);
  return (
    <>
      <p className="whitespace-pre-wrap wrap-anywhere select-text">
        {parts.map((part, index) => {
          if (typeof part === 'string') {
            return typeof parts[index - 1] === 'number' ? part.replace(CLOSING, '') : part;
          }
          const message = messages[part - 1];
          const next = parts[index + 1];
          const closing = typeof next === 'string' ? CLOSING.exec(next)?.[0] : undefined;
          return (
            <span key={index} className="whitespace-nowrap">
              {message && (
                <button
                  type="button"
                  aria-label={`Source ${part}: ${message.subject || 'No subject'}`}
                  onClick={() => reveal(message)}
                  className={cn(
                    'ml-0.5 inline-grid h-4 min-w-4 place-items-center rounded-[4px] bg-accent px-1 text-[11px] font-medium text-link tabular-nums hover:bg-selected',
                    !closing && 'mr-0.5',
                  )}
                >
                  {part}
                </button>
              )}
              {closing}
            </span>
          );
        })}
      </p>
      {cited.length > 0 && <SourceList messages={messages} cited={cited} />}
    </>
  );
}

function Question({ question }: { question: AskedQuestion }) {
  const { actions } = useRuntime();
  const job = useAnswers((jobs) => jobs[question.id]);
  const again = () => void actions.askAgain(question);
  const { value = null, prompt = null, error = null, isRunning = false } = job ?? {};
  return (
    <li className="space-y-2 border-b px-4 py-3">
      <div className="flex items-start gap-0.5">
        <h3 className="min-w-0 flex-1 pt-1 font-semibold text-pretty wrap-anywhere">{question.text}</h3>
        <StopOrAgain job={job} again="Ask again" onAgain={again} />
        <IconButton
          label="Remove"
          size="icon-sm"
          onClick={({ currentTarget }) => {
            focusAround(currentTarget);
            actions.forgetQuestion(question.id);
          }}
        >
          <X />
        </IconButton>
      </div>
      <div aria-live="polite" aria-busy={isRunning} className="space-y-2">
        {value !== null && prompt ? (
          <AnswerText text={value} messages={prompt.messages} />
        ) : isRunning ? (
          <Waiting>Looking through your mail…</Waiting>
        ) : (
          !error && (
            <p className="text-muted-foreground">
              {job ? 'No message fits this question.' : 'This has not been answered.'}
            </p>
          )
        )}
        {error && <Problem error={error} route="writing" onRetry={again} />}
      </div>
      {job && <MissingMail job={job} />}
      {job?.model && (
        <div className="-ml-1.5 flex">
          <ModelMenu route="writing" model={job.model} onChoose={again} />
        </div>
      )}
    </li>
  );
}

function Introduction() {
  const { actions } = useRuntime();
  const accounts = useAccounts();
  const hasDemo = [...accounts.values()].some(({ provider }) => provider === 'demo');
  const setup = choiceFor('writing', useAiState());
  const isKnown = useAi((ai) => ai.ollama.status !== 'unknown');
  return (
    <div className="space-y-3 p-4">
      {isKnown && setup instanceof AiError && (
        <Problem error={setup} route="writing" onRetry={() => void actions.refreshAi()} />
      )}
      <p className="text-pretty text-muted-foreground">
        RelayMail searches your mail on this device, and the model reads only the messages that fit your
        question. It helps to name a person, a topic or a time such as “last week”.
      </p>
      {hasDemo && (
        <ul className="space-y-1.5">
          {DEMO_QUESTIONS.map((question) => (
            <li key={question}>
              <button
                type="button"
                onClick={({ currentTarget }) => {
                  focusAround(currentTarget);
                  void actions.askMail(question);
                }}
                className="w-full rounded-md border px-2.5 py-1.5 text-left text-pretty hover:bg-accent"
              >
                {question}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Questions about all mail, with answers that name their sources. */
export function AssistantPanel({ className }: { className?: string }) {
  const questions = useAi((ai) => ai.questions);
  return (
    <aside
      aria-label="Assistant"
      className={cn('flex h-full w-80 shrink-0 flex-col border-l bg-background', className)}
    >
      <header className="flex h-11 shrink-0 items-center border-b pr-2 pl-4">
        <h2 className="flex-1 text-sm font-semibold">Assistant</h2>
        <IconButton
          label="Close"
          size="icon-sm"
          onClick={() => {
            focusConversation();
            close();
          }}
        >
          <X />
        </IconButton>
      </header>
      <QuestionForm />
      <div
        role="region"
        aria-label="Answers"
        tabIndex={0}
        className="min-h-0 flex-1 overflow-y-auto focus-visible:outline-offset-[-2px]"
      >
        {questions.length === 0 ? (
          <Introduction />
        ) : (
          <ol>
            {questions.map((question) => (
              <Question key={question.id} question={question} />
            ))}
          </ol>
        )}
      </div>
      <footer className="flex shrink-0 items-center gap-3 border-t px-4 py-2.5">
        <div className="min-w-0 flex-1">
          <div className="font-medium">Local-Only Mode</div>
          <div className="text-xs text-muted-foreground">Blocks every cloud model.</div>
        </div>
        <LocalOnlySwitch />
      </footer>
    </aside>
  );
}
