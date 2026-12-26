import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { toast } from 'sonner';
import { useRuntime } from '../app/runtime-context';
import { Button } from '../components/ui/button';
import { Autosave, type SaveStatus } from './autosave';

const STATUS: Record<SaveStatus, string> = {
  saved: 'Saved',
  unsaved: 'Saving…',
  failed: 'Not saved',
  conflict: 'Not saved',
};

export interface NoteTools {
  /** Deletes or moves the note. `work` gets the text on screen, and returns whether it worked. */
  leave: (work: (text: string) => Promise<boolean>) => void;
  isEmpty: boolean;
  isLeaving: boolean;
}

interface NoteEditorProps {
  /** The text as it is stored. */
  stored: string;
  save: (text: string, base: string) => Promise<string>;
  /** Reads the note again after somebody else changed it. */
  readOther: () => Promise<string>;
  /** The buttons above the text. */
  toolbar: (tools: NoteTools) => ReactNode;
}

/** A title and lines of text that save themselves. Give it the note's id as its React key. */
export function NoteEditor({ stored, save, readOther, toolbar }: NoteEditorProps) {
  const { actions } = useRuntime();
  const [autosave] = useState(
    () => new Autosave(stored, { save, onLost: (text) => void actions.rescueNote(text) }),
  );
  const { text, status, error, isLeaving } = useSyncExternalStore(autosave.subscribe, autosave.getState);
  const body = useRef<HTMLTextAreaElement>(null);
  useEffect(() => autosave.receive(stored), [autosave, stored]);
  useEffect(() => {
    autosave.open();
    // The page may never come back from here.
    const onHide = () => {
      if (document.visibilityState === 'hidden') void autosave.flush();
    };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      autosave.close();
    };
  }, [autosave]);

  const [title = '', ...lines] = text.split('\n');
  const rest = lines.join('\n');
  const change = (nextTitle: string, nextRest: string) =>
    autosave.change(nextRest === '' && lines.length === 0 ? nextTitle : `${nextTitle}\n${nextRest}`);
  const choose = (use: (other: string) => unknown) => () =>
    void readOther().then(use, (reason: unknown) =>
      toast.error('The other version can’t be read', {
        description: reason instanceof Error ? reason.message : undefined,
      }),
    );

  return (
    <>
      <div className="flex min-h-11 shrink-0 items-center gap-1 border-b px-2.5">
        <span role="status" className="mr-auto pl-1.5 text-xs text-muted-foreground">
          {STATUS[status]}
        </span>
        {toolbar({ leave: (work) => void autosave.leave(work), isEmpty: text.trim() === '', isLeaving })}
      </div>
      {error !== null && (
        <div role="alert" className="flex flex-wrap items-center gap-2 border-b bg-muted px-4 py-2">
          <p className="min-w-48 flex-1 text-pretty">{error}</p>
          {status === 'conflict' ? (
            <>
              <Button size="sm" variant="outline" onClick={choose((other) => autosave.useOther(other))}>
                Use the other version
              </Button>
              <Button size="sm" variant="outline" onClick={choose((other) => autosave.keepMine(other))}>
                Keep mine
              </Button>
            </>
          ) : (
            <Button size="sm" variant="outline" onClick={() => void autosave.flush()}>
              Try again
            </Button>
          )}
        </div>
      )}
      <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col px-6 pt-5">
        <input
          aria-label="Title"
          placeholder="Title"
          readOnly={isLeaving}
          autoFocus={stored === '' || stored === 'New note'}
          onFocus={({ target }) => {
            if (target.value === 'New note') target.select();
          }}
          value={title}
          onChange={({ target }) => change(target.value, rest)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
            event.preventDefault();
            body.current?.focus();
          }}
          className="w-full bg-transparent text-xl font-semibold outline-none placeholder:text-muted-foreground"
        />
        <textarea
          ref={body}
          aria-label="Note"
          placeholder="Write something"
          readOnly={isLeaving}
          value={rest}
          onChange={({ target }) => change(title, target.value)}
          className="mt-2 min-h-0 flex-1 resize-none bg-transparent pb-6 text-sm leading-6 outline-none placeholder:text-muted-foreground"
        />
      </div>
    </>
  );
}
