import { recipientOf, type ModelRef, type OllamaModel } from '@relaymail/ai-core';
import { RotateCw } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { PlaceBadge } from '../ai/badge';
import { modelName } from '../ai/models';
import { useRuntime } from '../app/runtime-context';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { cn } from '../lib/cn';
import { formatSize } from '../lib/format';
import { describeError, useAi, useAiState, type AiStatus } from '../state/ai';
import { Consents } from './consents';
import { DownloadProgress } from './download-progress';
import { KeySetting } from './key-setting';
import { LimitsButton } from './limits-button';
import { SettingsSection } from './settings-parts';

const THIS_COMPUTER = new Set(['localhost', '127.0.0.1']);

function healthOf({ ollama, download }: AiStatus): { word: string; detail: string; dot: string } {
  if (download) return { word: 'Pulling', detail: modelName(download.model), dot: 'bg-cloud' };
  switch (ollama.status) {
    case 'connected':
      return { word: 'Connected', detail: `Version ${ollama.version}`, dot: 'bg-local' };
    case 'unreachable':
      return { word: 'Unreachable', detail: describeError(ollama.problem), dot: 'bg-destructive' };
    case 'unknown':
      return { word: 'Looking…', detail: '', dot: 'bg-muted-foreground' };
  }
}

function Health() {
  const { actions } = useRuntime();
  const { word, detail, dot } = healthOf(useAi());
  const [isLooking, setIsLooking] = useState(false);
  const look = async () => {
    setIsLooking(true);
    await actions.refreshAi();
    setIsLooking(false);
  };
  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
      <p role="status" className="min-w-40 flex-1 text-pretty">
        <span aria-hidden className={cn('mr-2 inline-block size-2 rounded-full', dot)} />
        <span className="font-medium">{word}</span>
        <span className="ml-2 text-muted-foreground">{detail}</span>
      </p>
      <Button size="sm" variant="outline" disabled={isLooking} onClick={() => void look()}>
        <RotateCw className="size-3.5" aria-hidden /> Check again
      </Button>
    </div>
  );
}

function Address() {
  const { actions } = useRuntime();
  const saved = useAi((ai) => ai.policy.ollamaBaseUrl);
  const id = useId();
  const [text, setText] = useState(saved);
  const [problem, setProblem] = useState<string | null>(null);
  // Another tab can change it too, and a new address is saved in its shortest form.
  const [shown, setShown] = useState(saved);
  if (shown !== saved) {
    setShown(saved);
    setText(saved);
  }
  const save = async (event: FormEvent) => {
    event.preventDefault();
    setProblem(await actions.setOllamaUrl(text));
  };
  return (
    <form className="mb-3" onSubmit={(event) => void save(event)}>
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-muted-foreground">
        Address
      </label>
      <div className="flex gap-2">
        <Input
          id={id}
          spellCheck={false}
          value={text}
          aria-invalid={problem !== null}
          aria-describedby={`${id}-note`}
          onChange={({ target }) => setText(target.value)}
        />
        <Button type="submit" variant="outline" disabled={text.trim() === saved}>
          Save
        </Button>
      </div>
      {problem === null ? (
        <p id={`${id}-note`} className="mt-1 text-xs text-pretty text-muted-foreground">
          Another computer in your network works too, for example http://192.168.1.20:11434.
        </p>
      ) : (
        <p id={`${id}-note`} role="alert" className="mt-1 text-xs text-pretty text-destructive">
          {problem}
        </p>
      )}
    </form>
  );
}

/** What to do when nothing answers at the address. */
function GettingStarted() {
  const { platform } = useRuntime();
  const { hostname } = new URL(useAi((ai) => ai.policy.ollamaBaseUrl));
  const isHere = THIS_COMPUTER.has(hostname);
  // Ollama trusts pages from the same computer. Any other has to be allowed, unless the server sends the request.
  const isStranger = platform.kind === 'web' && isHere && !THIS_COMPUTER.has(location.hostname);
  return (
    <div className="mb-3 space-y-2 rounded-md bg-muted px-3 py-2.5 text-pretty">
      <p>
        Open the Ollama app, or run <code>ollama serve</code> in a terminal. If you don’t have it yet,{' '}
        <button
          type="button"
          className="text-link hover:underline"
          onClick={() => void platform.openExternal('https://ollama.com/download')}
        >
          download Ollama
        </button>{' '}
        first.
      </p>
      {!isHere && (
        <p>
          On another computer, Ollama only answers your network when it was started with{' '}
          <code>OLLAMA_HOST=0.0.0.0</code>.
        </p>
      )}
      {isStranger && (
        <>
          <p>
            If it runs on the computer in front of you, it also has to allow this page. On a Mac, run this in
            a terminal, then quit Ollama and open it again:
          </p>
          <pre
            role="region"
            aria-label="Command that allows this page"
            tabIndex={0}
            className="overflow-x-auto rounded-md border bg-background px-2.5 py-1.5 text-xs select-text"
          >
            launchctl setenv OLLAMA_ORIGINS "{location.origin}"
          </pre>
          <p>docs/ai.md has the steps for Windows and Linux.</p>
        </>
      )}
    </div>
  );
}

function InstalledModel({ model }: { model: OllamaModel }) {
  const { name, parameters, size, remoteHost, embeds } = model;
  const ref: ModelRef = { provider: 'ollama', model: name };
  const recipient = recipientOf(ref, useAiState());
  const about = [
    parameters,
    remoteHost === null ? formatSize(size) : `runs on ${remoteHost}`,
    embeds && 'finds mail by its meaning',
  ].filter(Boolean);
  return (
    <li className="flex min-h-12 items-center gap-2 border-b py-1.5 last:border-0">
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium">{modelName(name)}</div>
        <div className="truncate text-xs text-muted-foreground tabular-nums">{about.join(', ')}</div>
      </div>
      <PlaceBadge recipient={recipient} />
      {!embeds && <LimitsButton model={ref} />}
    </li>
  );
}

function Download() {
  const { actions, platform } = useRuntime();
  const isBusy = useAi((ai) => ai.download !== null);
  const id = useId();
  const [text, setText] = useState('');
  const download = async (event: FormEvent) => {
    event.preventDefault();
    if (await actions.downloadModel(text)) setText('');
  };
  return (
    <form className="mt-3" onSubmit={(event) => void download(event)}>
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-muted-foreground">
        Download a model
      </label>
      <div className="flex gap-2">
        <Input
          id={id}
          spellCheck={false}
          placeholder="llama3.2"
          value={text}
          aria-describedby={`${id}-note`}
          onChange={({ target }) => setText(target.value)}
        />
        <Button type="submit" variant="outline" disabled={isBusy || text.trim() === ''}>
          Download
        </Button>
      </div>
      <p id={`${id}-note`} className="mt-1 text-xs text-pretty text-muted-foreground">
        llama3.2 takes 2 GB and runs on most computers.{' '}
        <button
          type="button"
          className="text-link hover:underline"
          onClick={() => void platform.openExternal('https://ollama.com/library')}
        >
          See all models
        </button>
      </p>
    </form>
  );
}

/** The Ollama server: whether it answers, what it has, and how to get another model. */
export function OllamaSection() {
  const ollama = useAi((ai) => ai.ollama);
  return (
    <SettingsSection title="Ollama">
      <Health />
      <DownloadProgress />
      {ollama.status === 'unreachable' && <GettingStarted />}
      <Address />
      <KeySetting
        provider="ollama"
        name="Access token"
        hint="Only for a server behind a proxy that asks for one."
      />
      {ollama.status === 'connected' && (
        <>
          <h4 className="mt-4 text-xs font-medium text-muted-foreground">Installed models</h4>
          {ollama.models.length === 0 && <p className="mt-1">None yet. The assistant needs one of them.</p>}
          <ul aria-label="Installed models">
            {ollama.models.map((model) => (
              <InstalledModel key={model.name} model={model} />
            ))}
          </ul>
          <Download />
        </>
      )}
      <Consents provider="ollama" />
    </SettingsSection>
  );
}
