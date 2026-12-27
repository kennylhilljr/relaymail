import type { Length } from '@relaymail/ai-core';
import type { Draft } from '@relaymail/mail-core';
import { closeHistory } from '@tiptap/pm/history';
import type { Editor } from '@tiptap/react';
import { Square, X } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useRuntime } from '../app/runtime-context';
import { Button } from '../components/ui/button';
import { IconButton } from '../components/ui/icon-button';
import { Segmented } from '../components/ui/segmented';
import { Slider } from '../components/ui/slider';
import { textOfDraft, withNewText } from '../composer/draft-text';
import { focusAround } from '../lib/focus';
import { closeJob, useWriting } from '../state/ai';
import { updateSettings, useSettings } from '../state/settings';
import { MissingMail, Waiting } from './job-card';
import { ModelMenu } from './model-menu';
import { Problem } from './problem';
import { LENGTH_OPTIONS, TONE_OPTIONS } from './style';

function scrollerOf({ parentElement }: Element): Element | null {
  if (!parentElement) return null;
  return getComputedStyle(parentElement).overflowY === 'auto' ? parentElement : scrollerOf(parentElement);
}

/** Scrolls along while a text gets longer, until its beginning would leave the view or the user scrolls. */
function useFollow(text: string | null | undefined) {
  const section = useRef<HTMLElement>(null);
  const position = useRef<number | null>(null);
  useLayoutEffect(() => {
    const scroller = section.current && scrollerOf(section.current);
    if (!section.current || !scroller) {
      position.current = null;
      return;
    }
    if (position.current !== null && Math.abs(scroller.scrollTop - position.current) > 1) return;
    // Under a conversation, the buttons below the text scroll with it.
    const composer = section.current.closest('[data-composer]');
    const last = composer && scroller.contains(composer) ? composer : section.current;
    const view = scroller.getBoundingClientRect();
    const down = Math.min(
      last.getBoundingClientRect().bottom - view.bottom,
      section.current.getBoundingClientRect().top - view.top,
    );
    if (down > 0) scroller.scrollTop += down;
    position.current = scroller.scrollTop;
  }, [text]);
  return section;
}

/** What the model made of a draft. It stands under the user's own text until they decide. */
export function WrittenText({ draftId }: { draftId: string }) {
  const job = useWriting((jobs) => jobs[draftId]);
  const section = useFollow(job?.value);
  if (!job || (!job.isRunning && job.value === null)) return null;
  return (
    <section
      ref={section}
      aria-label="Suggested text"
      aria-busy={job.isRunning}
      className="mt-3 min-h-20 space-y-2 rounded-md border bg-muted px-3 py-2.5"
    >
      {job.value ? (
        <p className="text-sm/relaxed whitespace-pre-wrap wrap-anywhere select-text">{job.value}</p>
      ) : (
        <Waiting>Writing…</Waiting>
      )}
      <MissingMail job={job} />
    </section>
  );
}

type Kind = 'notes' | 'rewrite';

const KINDS: readonly { value: Kind; label: string }[] = [
  { value: 'notes', label: 'Draft from bullet points' },
  { value: 'rewrite', label: 'Rewrite' },
];
const SAME_LENGTH = { value: null, label: 'Same length' };
const HAS_LIST = /^- /m;

interface WritingBarProps {
  draft: Draft;
  signature: string;
  editor: Editor;
  onClose: () => void;
}

/** Has a model write or rewrite the message. The text gets into the message with a click, and undo takes it back. */
export function WritingBar({ draft, signature, editor, onClose }: WritingBarProps) {
  const { actions } = useRuntime();
  const tone = useSettings((settings) => settings.tone);
  const length = useSettings((settings) => settings.length);
  const job = useWriting((jobs) => jobs[draft.id]);
  const text = useMemo(() => textOfDraft(draft.html, signature), [draft.html, signature]);
  const [kind, setKind] = useState<Kind>(() => (text === '' || HAS_LIST.test(text) ? 'notes' : 'rewrite'));
  /** For a text that exists already. Null keeps it about as long as it is. */
  const [newLength, setNewLength] = useState<Length | null>(null);

  const isRewriting = kind === 'rewrite';
  const stops = isRewriting ? [SAME_LENGTH, ...LENGTH_OPTIONS] : LENGTH_OPTIONS;
  const chosen = isRewriting ? newLength : length;
  const stop = Math.max(
    0,
    stops.findIndex(({ value }) => value === chosen),
  );
  const lengthName = stops[stop]?.label ?? '';
  const chooseLength = (index: number) => {
    const next = stops[index]?.value ?? null;
    if (isRewriting) setNewLength(next);
    else if (next) updateSettings({ length: next });
  };

  const write = () => {
    if (text === '') return;
    if (isRewriting) void actions.rewriteDraft(draft.id, { tone, length: newLength });
    else void actions.writeFromNotes(draft.id, { tone, length });
  };
  const discard = () => closeJob(useWriting, draft.id);
  const close = () => {
    discard();
    onClose();
  };
  const take = async (written: string) => {
    if (!(await actions.mayUseText(draft.id)) || editor.isDestroyed) return;
    close();
    editor
      .chain()
      // Undo would also take back what the user has typed within the last half second.
      .command(({ tr }) => Boolean(closeHistory(tr)))
      .setContent(withNewText(draft.html, written, signature))
      .focus('start')
      .run();
  };
  const written = job?.value ?? null;

  return (
    <section
      aria-label="Write with AI"
      tabIndex={-1}
      className="@container shrink-0 space-y-2 border-t px-3 py-2.5 focus-visible:outline-offset-[-2px]"
    >
      <div className="flex items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap gap-2">
          <Segmented label="Task" value={kind} options={KINDS} onValueChange={setKind} />
          <Segmented
            label="Tone"
            value={tone}
            options={TONE_OPTIONS}
            onValueChange={(next) => updateSettings({ tone: next })}
          />
        </div>
        <IconButton
          label="Close"
          side="top"
          size="icon-sm"
          onClick={() => {
            close();
            editor.commands.focus();
          }}
        >
          <X />
        </IconButton>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span aria-hidden className="text-xs text-muted-foreground">
          Length
        </span>
        <Slider
          label="Length"
          className="w-28 @max-xs:w-20"
          min={0}
          max={stops.length - 1}
          value={stop}
          valueText={lengthName}
          onValueChange={chooseLength}
        />
        <span aria-hidden className="w-20 text-xs">
          {lengthName}
        </span>
        <div className="ml-auto flex min-w-0 items-center gap-1.5">
          <ModelMenu route="writing" model={job?.model ?? null} onChoose={() => job && write()} />
          {job?.isRunning ? (
            <Button size="sm" variant="outline" onClick={job.stop}>
              <Square className="size-3" aria-hidden /> Stop
            </Button>
          ) : (
            <Button
              size="sm"
              variant={written === null ? 'default' : 'outline'}
              disabled={text === ''}
              onClick={write}
            >
              {isRewriting ? 'Rewrite' : job ? 'Write again' : 'Write'}
            </Button>
          )}
        </div>
      </div>
      {text === '' && (
        <p className="text-xs text-pretty text-muted-foreground">
          {isRewriting
            ? 'There is no text to rewrite yet.'
            : 'Write a few points in the message first. The model turns them into a whole email.'}
        </p>
      )}
      {job?.error && <Problem error={job.error} route="writing" onRetry={write} />}
      {job && (job.isRunning || written !== null) && (
        <div className="flex gap-1.5">
          <Button
            size="sm"
            disabled={job.isRunning || written === null}
            onClick={() => written !== null && void take(written)}
          >
            Use this text
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={({ currentTarget }) => {
              focusAround(currentTarget);
              discard();
            }}
          >
            Discard
          </Button>
        </div>
      )}
    </section>
  );
}
