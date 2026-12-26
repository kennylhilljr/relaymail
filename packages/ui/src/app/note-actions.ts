import { ChangeRejectedError, displayName, newId, type Note } from '@relaymail/mail-core';
import type { AppleNoteText } from '@relaymail/platform';
import { toast } from 'sonner';
import { formatFull } from '../lib/format';
import { updateSettings, useSettings } from '../state/settings';
import { useUi, type OpenNote } from '../state/ui';
import type { MailActions } from './mail-actions';
import { appleNoteQuery, appleNotesQuery } from './queries';
import type { Services } from './runtime';
import { offerUndo } from './undo';

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : 'Something went wrong.');

export type NoteActions = ReturnType<typeof createNoteActions>;

/** Notes in RelayMail, and those in the Notes app once the user has connected it. */
export function createNoteActions({ engine, platform, queries }: Services, { go }: MailActions) {
  const isConnected = () => useSettings.getState().appleNotes;
  const openNote = (note: OpenNote | null) => useUi.setState({ openNote: note });

  async function createHere(text: string, threadId: string | null = null): Promise<OpenNote> {
    const now = Date.now();
    const note: Note = { id: newId(), text, createdAt: now, updatedAt: now, threadId };
    await engine.save('notes', [note]);
    return { place: 'here', id: note.id };
  }

  /** Keeps what Notes has just said about a note, and has the list read again. */
  function remember(note: AppleNoteText): AppleNoteText {
    queries.setQueryData(appleNoteQuery(platform, note.id).queryKey, note);
    void queries.invalidateQueries({ queryKey: appleNotesQuery(platform).queryKey });
    return note;
  }

  async function createInNotes(text: string): Promise<OpenNote> {
    const { id } = remember(await platform.notes.create(text));
    return { place: 'apple', id };
  }

  /** Puts a note where the user has their notes. If that doesn't work, it stays here. */
  async function create(text: string, threadId: string | null): Promise<OpenNote> {
    if (!isConnected()) return createHere(text, threadId);
    try {
      return await createInNotes(text);
    } catch (error) {
      toast.error('The note is in RelayMail only', { description: reasonOf(error) });
      return createHere(text, threadId);
    }
  }

  async function removeFromNotes(id: string): Promise<void> {
    await platform.notes.remove(id);
    queries.removeQueries({ queryKey: appleNoteQuery(platform, id).queryKey });
    void queries.invalidateQueries({ queryKey: appleNotesQuery(platform).queryKey });
  }

  /** Runs something that the user is waiting for, and says whether it worked. */
  async function attempt(work: () => Promise<unknown>): Promise<boolean> {
    try {
      await work();
      return true;
    } catch (error) {
      toast.error('That did not work', { description: reasonOf(error) });
      return false;
    }
  }

  /** By now the user may have opened another note, and that stays open. */
  function closeNote(id: string): void {
    if (useUi.getState().openNote?.id === id) openNote(null);
  }

  /** Takes back a note that was started from a conversation, unless the user has written in it. */
  async function takeBack({ place, id }: OpenNote, text: string): Promise<void> {
    closeNote(id);
    let isUntouched = true;
    if (place === 'here') {
      await engine.change('notes', id, (now) => {
        isUntouched = now.text === text;
        return isUntouched ? null : now;
      });
    } else {
      isUntouched = (await platform.notes.read(id)).text === text;
      if (isUntouched) await removeFromNotes(id);
    }
    if (!isUntouched) toast('The note stays, because you have written in it.');
  }

  let creating: Promise<void> | null = null;

  return {
    openNote,

    newNote(): Promise<void> {
      go({ kind: 'notes' });
      const start = async () => {
        const empty = isConnected()
          ? undefined
          : (await engine.store.notes.all()).find(({ text }) => text.trim() === '');
        openNote(
          empty ? { place: 'here', id: empty.id } : await create(isConnected() ? 'New note' : '', null),
        );
      };
      creating ??= start().finally(() => {
        creating = null;
      });
      return creating;
    },

    /** Starts a note with what a conversation is about. The user stays where they are. */
    async noteFromThread(threadId: string) {
      const last = (await engine.messages(threadId)).at(-1);
      const subject = engine.thread(threadId)?.subject;
      if (!last || subject === undefined) return;
      const text = `${subject || 'No subject'}\nFrom ${displayName(last.from)}, ${formatFull(last.sentAt)}\n`;
      const note = await create(text, threadId);
      // Notes may have tidied the text up.
      const stored =
        note.place === 'here' ? text : queries.getQueryData(appleNoteQuery(platform, note.id).queryKey)?.text;
      openNote(note);
      offerUndo(note.place === 'apple' ? 'Added to Apple Notes' : 'Added to your notes', () =>
        attempt(() => takeBack(note, stored ?? text)),
      );
    },

    /** Saves a text that was made from `base`, unless the note says something else by now. */
    async saveNote(id: string, text: string, base: string): Promise<string> {
      const before = await engine.change('notes', id, (now) =>
        now.text === base ? { ...now, text, updatedAt: Date.now() } : now,
      );
      if (!before) throw new Error('The note was deleted in another window.');
      if (before.text !== base && before.text !== text)
        throw new ChangeRejectedError('This note was changed in another window.');
      return text;
    },

    async readNote(id: string): Promise<string> {
      const note = await engine.store.notes.get(id);
      if (!note) throw new Error('The note was deleted in another window.');
      return note.text;
    },

    removeNote: (note: Note) =>
      attempt(async () => {
        await engine.remove('notes', [note.id]);
        closeNote(note.id);
        if (note.text.trim() !== '') offerUndo('Note deleted', () => engine.save('notes', [note]));
      }),

    /** Something that was typed into a note and could not be saved there. */
    async rescueNote(text: string) {
      await createHere(text);
      toast.error('Your last change is a new note in RelayMail', {
        description: 'It could not be saved in the note you had open.',
        duration: 20_000,
      });
    },

    /** Reads the notes for the first time, which makes macOS ask for permission. Throws when that fails. */
    async connectNotes() {
      await queries.fetchQuery({ ...appleNotesQuery(platform), staleTime: 0 });
      updateSettings({ appleNotes: true });
    },

    disconnectNotes: () => {
      updateSettings({ appleNotes: false });
      if (useUi.getState().openNote?.place === 'apple') openNote(null);
      queries.removeQueries({ queryKey: ['apple-note'] });
      queries.removeQueries({ queryKey: appleNotesQuery(platform).queryKey });
    },

    /** Returns the text as Notes has it now. */
    saveInNotes: async (id: string, text: string, base: string) =>
      remember(await platform.notes.update(id, text, base)).text,

    /** The newest version of a note, for the user to choose between that and their own. */
    readFromNotes: (id: string) => queries.fetchQuery({ ...appleNoteQuery(platform, id), staleTime: 0 }),

    showInNotes: (id: string) => attempt(() => platform.notes.show(id)),

    removeFromNotes: (id: string) =>
      attempt(async () => {
        await removeFromNotes(id);
        closeNote(id);
        toast('Moved to Recently Deleted in Apple Notes');
      }),

    moveToNotes: (note: Note) =>
      attempt(async () => {
        const moved = await createInNotes(note.text);
        await engine.remove('notes', [note.id]);
        if (useUi.getState().openNote?.id === note.id) openNote(moved);
        toast('Moved to Apple Notes');
      }),
  };
}
