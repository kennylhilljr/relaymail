import type { Note } from '@relaymail/mail-core';
import type { AppleNote } from '@relaymail/platform';
import {
  ArrowLeft,
  ExternalLink,
  Lock,
  Mail,
  NotebookPen,
  Plus,
  RefreshCw,
  Smartphone,
  Trash2,
  Unplug,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useAppleNote, useAppleNotes, useCollection } from '../app/queries';
import { useRuntime } from '../app/runtime-context';
import { EmptyState } from '../components/empty-state';
import { Button } from '../components/ui/button';
import { IconButton } from '../components/ui/icon-button';
import { Input } from '../components/ui/input';
import { cn } from '../lib/cn';
import { formatPast } from '../lib/format';
import { useNow } from '../lib/use-now';
import { useIsNarrow } from '../state/layout';
import { useSettings } from '../state/settings';
import { useUi, type OpenNote } from '../state/ui';
import { NoteEditor, type NoteTools } from './note-editor';

const READ_ONLY = {
  locked: 'This note has a password, so it can only be opened in Notes.',
  formatted:
    'This note has formatting, a list or a file that would get lost here, so it can only be changed in Notes.',
};

/** The first line and the one after it that says something. */
function linesOf(text: string): { title: string; more: string } {
  const [title = '', ...rest] = text.split('\n');
  return { title: title.trim() || 'New note', more: rest.find((line) => line.trim() !== '') ?? '' };
}

interface RowProps {
  note: OpenNote;
  title: string;
  more: string;
  changedAt: number;
  locked?: boolean;
}

function Row({ note, title, more, changedAt, locked = false }: RowProps) {
  const { actions } = useRuntime();
  const now = useNow();
  const isOpen = useUi(({ openNote }) => openNote?.place === note.place && openNote.id === note.id);
  return (
    <li>
      <button
        type="button"
        aria-current={isOpen ? 'true' : undefined}
        onClick={() => actions.openNote(note)}
        className={cn('w-full rounded-md px-2.5 py-1.5 text-left hover:bg-muted', isOpen && 'bg-selected')}
      >
        <span className="flex items-center gap-1.5">
          <span className="truncate font-medium">{title}</span>
          {locked && <Lock className="size-3 shrink-0 text-muted-foreground" aria-label="Has a password" />}
        </span>
        <span className="flex gap-2 text-xs text-muted-foreground">
          <span className="shrink-0 tabular-nums">{formatPast(changedAt, now)}</span>
          <span className="truncate">{more}</span>
        </span>
      </button>
    </li>
  );
}

function Heading({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mt-3 flex h-7 items-center gap-0.5 pl-2.5 first:mt-0">
      <h2 className="min-w-0 flex-1 truncate text-xs font-semibold text-muted-foreground">{children}</h2>
      {aside}
    </div>
  );
}

/** Asks once. From then on, the notes of the iPhone and the Mac are in the list. */
function ConnectNotes() {
  const { actions } = useRuntime();
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const connect = async () => {
    setIsBusy(true);
    setError(null);
    try {
      await actions.connectNotes();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'That did not work.');
    }
    setIsBusy(false);
  };
  return (
    <section aria-label="Apple Notes" className="m-2 mt-4 rounded-lg border p-3">
      <h2 className="flex items-center gap-1.5 font-medium">
        <Smartphone className="size-4 text-muted-foreground" aria-hidden /> Apple Notes
      </h2>
      <p className="mt-1 text-xs text-pretty text-muted-foreground">
        Read and change the notes of your iPhone here. RelayMail gets them from the Notes app on your Mac, and
        iCloud keeps both the same.
      </p>
      {isBusy && (
        <p role="status" className="mt-2 text-xs text-pretty">
          macOS may ask whether Notes may be controlled. Choose Allow to go on.
        </p>
      )}
      {error !== null && (
        <p role="alert" className="mt-2 text-xs text-pretty text-destructive">
          {error}
        </p>
      )}
      <Button size="sm" variant="outline" className="mt-2.5" disabled={isBusy} onClick={() => void connect()}>
        {isBusy ? 'Connecting…' : 'Connect'}
      </Button>
    </section>
  );
}

function AppleNotes({ matches }: { matches: (text: string) => boolean }) {
  const { actions } = useRuntime();
  const { data, error, isFetching, refetch } = useAppleNotes();
  const notes = [...(data ?? [])]
    .filter(({ title, folder }) => matches(`${title} ${folder}`))
    .sort((a, b) => b.modifiedAt - a.modifiedAt);
  const accounts = new Set(data?.map(({ account }) => account));
  const placeOf = ({ folder, account }: AppleNote) => (accounts.size > 1 ? `${folder}, ${account}` : folder);
  return (
    <section aria-label="Apple Notes">
      <Heading
        aside={
          <>
            <IconButton
              size="icon-sm"
              label="Look for changes"
              disabled={isFetching}
              onClick={() => void refetch()}
            >
              <RefreshCw className={cn('size-3.5', isFetching && 'animate-spin')} />
            </IconButton>
            <IconButton size="icon-sm" label="Disconnect Apple Notes" onClick={actions.disconnectNotes}>
              <Unplug className="size-3.5" />
            </IconButton>
          </>
        }
      >
        Apple Notes
      </Heading>
      {error && (
        <p role="alert" className="px-2.5 py-1.5 text-xs text-pretty text-destructive">
          {error.message}
        </p>
      )}
      {!error && data?.length === 0 && (
        <p className="px-2.5 py-1.5 text-muted-foreground">There are no notes yet.</p>
      )}
      <ul>
        {notes.map((note) => (
          <Row
            key={note.id}
            note={{ place: 'apple', id: note.id }}
            title={note.title.trim() || 'New note'}
            more={placeOf(note)}
            changedAt={note.modifiedAt}
            locked={note.locked}
          />
        ))}
      </ul>
    </section>
  );
}

function NoteList() {
  const { actions } = useRuntime();
  const isConnected = useSettings((settings) => settings.appleNotes);
  const notes = [...useCollection('notes')].sort((a, b) => b.updatedAt - a.updatedAt);
  const [search, setSearch] = useState('');
  const matches = (text: string) => text.toLowerCase().includes(search.trim().toLowerCase());
  const found = notes.filter(({ text }) => matches(text));
  return (
    <section aria-label="Notes" className="flex h-full min-w-0 flex-col">
      <header className="flex h-11 shrink-0 items-center gap-2 border-b pr-2 pl-4">
        <h1 className="min-w-0 flex-1 truncate text-sm font-semibold">Notes</h1>
        <IconButton size="icon-sm" label="New note" onClick={() => void actions.newNote()}>
          <Plus />
        </IconButton>
      </header>
      <div className="shrink-0 px-2 pt-2">
        <Input
          type="search"
          aria-label="Search notes"
          placeholder="Search notes"
          value={search}
          onChange={({ target }) => setSearch(target.value)}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pt-2 pb-4">
        <section aria-label="In RelayMail">
          {isConnected && <Heading>In RelayMail</Heading>}
          {found.length === 0 && (
            <p className="px-2.5 py-1.5 text-muted-foreground">
              {search.trim() === '' ? 'There are no notes yet.' : 'Nothing found.'}
            </p>
          )}
          <ul>
            {found.map(({ id, text, updatedAt }) => (
              <Row key={id} note={{ place: 'here', id }} changedAt={updatedAt} {...linesOf(text)} />
            ))}
          </ul>
        </section>
        {isConnected ? <AppleNotes matches={matches} /> : <ConnectNotes />}
      </div>
    </section>
  );
}

function BackButton() {
  const { actions } = useRuntime();
  if (!useIsNarrow()) return null;
  return (
    <IconButton
      size="icon-sm"
      label="Back to the list"
      className="order-first"
      onClick={() => actions.openNote(null)}
    >
      <ArrowLeft />
    </IconButton>
  );
}

function LocalNote({ note }: { note: Note }) {
  const { actions } = useRuntime();
  const isConnected = useSettings((settings) => settings.appleNotes);
  const { id, threadId } = note;
  return (
    <NoteEditor
      stored={note.text}
      save={(text, base) => actions.saveNote(id, text, base)}
      readOther={() => actions.readNote(id)}
      toolbar={({ leave, isEmpty, isLeaving }) => (
        <>
          {threadId !== null && (
            <Button size="sm" variant="ghost" onClick={() => actions.reveal(threadId)}>
              <Mail aria-hidden /> Open mail
            </Button>
          )}
          {isConnected && (
            <Button
              size="sm"
              variant="ghost"
              disabled={isEmpty || isLeaving}
              onClick={() => leave((text) => actions.moveToNotes({ ...note, text }))}
            >
              <Smartphone aria-hidden /> Move to Apple Notes
            </Button>
          )}
          <IconButton
            size="icon-sm"
            label="Delete note"
            disabled={isLeaving}
            onClick={() => leave((text) => actions.removeNote({ ...note, text }))}
          >
            <Trash2 />
          </IconButton>
          <BackButton />
        </>
      )}
    />
  );
}

function NoteFromApple({ id }: { id: string }) {
  const { actions } = useRuntime();
  const { data: note, error } = useAppleNote(id);
  const remove = () => actions.removeFromNotes(id);
  const buttons = (tools?: NoteTools) => (
    <>
      <Button size="sm" variant="ghost" onClick={() => void actions.showInNotes(id)}>
        <ExternalLink aria-hidden /> Open in Notes
      </Button>
      <IconButton
        size="icon-sm"
        label="Delete note"
        disabled={tools?.isLeaving}
        onClick={() => (tools ? tools.leave(remove) : void remove())}
      >
        <Trash2 />
      </IconButton>
      <BackButton />
    </>
  );
  if (note?.readOnly === null) {
    return (
      <NoteEditor
        stored={note.text}
        save={(text, base) => actions.saveInNotes(id, text, base)}
        readOther={async () => (await actions.readFromNotes(id)).text}
        toolbar={buttons}
      />
    );
  }
  const { title, more } = linesOf(note?.text ?? '');
  return (
    <>
      <div className="flex min-h-11 shrink-0 items-center justify-end gap-1 border-b px-2.5">{buttons()}</div>
      {!note && (
        <p role={error ? 'alert' : 'status'} className="p-6 text-pretty text-muted-foreground">
          {error ? error.message : 'Reading the note…'}
        </p>
      )}
      {note && (
        <>
          <p className="border-b bg-muted px-4 py-2 text-pretty">{READ_ONLY[note.readOnly]}</p>
          {(title !== 'New note' || more !== '') && (
            <article className="mx-auto min-h-0 w-full max-w-3xl flex-1 overflow-y-auto px-6 pt-5 pb-6">
              <h2 className="text-xl font-semibold">{title}</h2>
              <p className="mt-2 text-sm leading-6 whitespace-pre-wrap">
                {note.text.split('\n').slice(1).join('\n')}
              </p>
            </article>
          )}
        </>
      )}
    </>
  );
}

/** The notes of RelayMail, and those of the iPhone and the Mac once the user has connected them. */
export function NotesPage() {
  const isNarrow = useIsNarrow();
  const open = useUi((ui) => ui.openNote);
  const note = useCollection('notes').find(({ id }) => open?.place === 'here' && id === open.id);
  let content = null;
  if (note) content = <LocalNote key={note.id} note={note} />;
  else if (open?.place === 'apple') content = <NoteFromApple key={open.id} id={open.id} />;
  return (
    <div className="flex h-full min-w-0">
      {!(isNarrow && content) && (
        <div className={cn('shrink-0', isNarrow ? 'w-full' : 'w-72 border-r')}>
          <NoteList />
        </div>
      )}
      {!(isNarrow && !content) && (
        <section aria-label="Open note" className="flex min-w-0 flex-1 flex-col">
          {content ?? (
            <EmptyState icon={NotebookPen} title="No note open">
              Choose one from the list, or write a new one.
            </EmptyState>
          )}
        </section>
      )}
    </div>
  );
}
