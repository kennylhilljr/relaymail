import type { Message } from '@relaymail/mail-core';
import { useRuntime } from '../app/runtime-context';
import { Select } from '../components/ui/input';
import { closeJob, useReplies } from '../state/ai';
import { updateSettings, useSettings } from '../state/settings';
import { JobCard, MissingMail, Waiting } from './job-card';
import { TONE_OPTIONS } from './style';

/** How many the model is asked for. */
const USUAL = 3;

interface ReplySuggestionsProps {
  threadId: string;
  messages: readonly Message[];
}

/** Answers to choose from. A click opens one in the composer, and only the user sends it. */
export function ReplySuggestions({ threadId, messages }: ReplySuggestionsProps) {
  const { actions } = useRuntime();
  const tone = useSettings((settings) => settings.tone);
  const job = useReplies((jobs) => jobs[threadId]);
  if (!job) return null;
  const { value, prompt, isRunning, error } = job;
  const replies = value?.replies ?? [];
  // All places are there from the start, so that the card keeps its height while the model writes.
  const places = isRunning ? Math.max(USUAL, replies.length) : replies.length;
  const again = () => void actions.suggestAnswers(threadId);
  const choose = (text: string) => {
    if (isRunning) closeJob(useReplies, threadId);
    void actions.reply('reply', prompt?.messages.at(-1)?.id, text);
  };
  return (
    <JobCard
      kind="replies"
      title="Suggested replies"
      job={job}
      route="writing"
      onAgain={again}
      onClose={() => closeJob(useReplies, threadId)}
      className="mb-3"
      controls={
        <Select
          aria-label="Tone"
          className="shrink-0 @max-lg:hidden [&>select]:h-7 [&>select]:border-transparent [&>select]:bg-transparent [&>select]:text-xs"
          value={tone}
          onChange={({ target }) => {
            const next = TONE_OPTIONS[target.selectedIndex]?.value;
            if (!next) return;
            updateSettings({ tone: next });
            again();
          }}
        >
          {TONE_OPTIONS.map(({ value: name, label }) => (
            <option key={name} value={name}>
              {label}
            </option>
          ))}
        </Select>
      }
    >
      {places === 0 && !error && <p className="text-muted-foreground">The model had no suggestion.</p>}
      {places > 0 && (
        <ul className="grid gap-2 @lg:grid-cols-3">
          {Array.from({ length: places }, (_, index) => {
            const reply = replies[index];
            return (
              <li key={index} className="grid min-h-26 @lg:h-40">
                {reply ? (
                  <button
                    type="button"
                    // The last one may still be growing.
                    disabled={isRunning && index === replies.length - 1}
                    onClick={() => choose(reply.text)}
                    className="flex min-w-0 flex-col rounded-md border bg-background p-2.5 text-left transition-colors enabled:hover:border-ring enabled:hover:bg-accent"
                  >
                    <span className="w-full truncate font-semibold">{reply.label}</span>
                    <span className="mt-1 line-clamp-6 whitespace-pre-line wrap-anywhere">{reply.text}</span>
                  </button>
                ) : (
                  <div className="rounded-md bg-muted p-2.5">
                    {index === 0 && <Waiting>Reading the conversation…</Waiting>}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {replies.length > 0 && (
        <p className="text-xs text-muted-foreground">Pick one, and change it before you send it.</p>
      )}
      <MissingMail job={job} messages={messages} onAgain={again} />
    </JobCard>
  );
}
