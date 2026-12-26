import type { AiProviderId } from '@relaymail/platform';
import { KeyRound } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { useRuntime } from '../app/runtime-context';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { cn } from '../lib/cn';
import { focusAround } from '../lib/focus';
import { useAi } from '../state/ai';

interface KeySettingProps {
  provider: AiProviderId;
  /** What it is called, for example "API key". */
  name: string;
  hint?: string;
  /** The provider can't be used now. A key that is there can still be deleted. */
  isOff?: boolean;
}

/** The end of the page can cut off what stands below the field. */
const show = (problem: HTMLElement | null) => problem?.scrollIntoView({ block: 'nearest' });

/** Takes a key. After it is saved, it never comes back to this page. */
export function KeySetting({ provider, name, hint, isOff = false }: KeySettingProps) {
  const { actions } = useRuntime();
  const keys = useAi((ai) => ai.keys);
  const id = useId();
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (isSaving) return;
    setIsSaving(true);
    setProblem(null);
    const reason = await actions.saveKey(provider, text);
    setProblem(reason);
    if (reason === null) {
      setText('');
      focusAround(form);
    }
    setIsSaving(false);
  };

  // While a new key is checked, the host has it already. It may have to go again.
  const isSaved = keys?.saved.includes(provider) && !isSaving;
  const cannotSave = isOff || keys?.problem !== null;
  const note = problem ?? hint;
  return (
    // Gets the focus when the field gives way to the button, or the button to the field.
    <div tabIndex={-1} className="rounded-md focus-visible:outline-offset-4">
      {isSaved ? (
        <div className="flex items-center gap-2">
          <KeyRound className="size-4 text-muted-foreground" aria-hidden />
          <span className="flex-1">{name} saved</span>
          <Button
            size="sm"
            variant="destructive"
            onClick={({ currentTarget }) => {
              focusAround(currentTarget);
              void actions.removeKey(provider);
            }}
          >
            Delete
          </Button>
        </div>
      ) : (
        <form onSubmit={(event) => void save(event)}>
          <label htmlFor={id} className="mb-1 block text-xs font-medium text-muted-foreground">
            {name}
          </label>
          <div className="flex gap-2">
            <Input
              id={id}
              type="password"
              autoComplete="off"
              spellCheck={false}
              disabled={cannotSave}
              value={text}
              aria-invalid={problem !== null}
              aria-describedby={note ? `${id}-note` : undefined}
              onChange={({ target }) => setText(target.value)}
            />
            <Button type="submit" variant="outline" disabled={cannotSave || isSaving || text.trim() === ''}>
              {isSaving ? 'Checking…' : 'Save'}
            </Button>
          </div>
          {note && (
            <p
              ref={problem ? show : undefined}
              id={`${id}-note`}
              role={problem ? 'alert' : undefined}
              className={cn(
                'mt-1 text-xs text-pretty',
                problem ? 'text-destructive' : 'text-muted-foreground',
              )}
            >
              {note}
            </p>
          )}
        </form>
      )}
    </div>
  );
}
