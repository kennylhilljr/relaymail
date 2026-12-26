import { displayName, newId, type Note } from '@relaymail/mail-core';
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

  /** Runs something with the Notes app that the user is waiting for. */
  async function attempt(work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
    } catch (error) {
      toast.error('That did not work', { description: reasonOf(error) });
    }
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
      const { place, id } = await create(text, threadId);
      openNote({ place, id });
      offerUndo(place === 'apple' ? 'Added to Apple Notes' : 'Added to your notes', async () => {
        if (useUi.getState().openNote?.id === id) openNote(null);
        await (place === 'apple' ? attempt(() => removeFromNotes(id)) : engine.remove('notes', [id]));
      });
    },

    /** Returns the text as it is stored. A note that was deleted in the meantime doesn't come back. */
    async saveNote(id: string, text: string): Promise<string> {
      const note = await engine.store.notes.get(id);
      if (note) await engine.save('notes', [{ ...note, text, updatedAt: Date.now() }]);
      return text;
    },

    async removeNote(note: Note) {
      openNote(null);
      await engine.remove('notes', [note.id]);
      if (note.text.trim() !== '') offerUndo('Note deleted', () => engine.save('notes', [note]));
    },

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

    /** `stopSaving` keeps the editor from saving the note once more when it closes. */
    removeFromNotes: (id: string, stopSaving?: () => void) =>
      attempt(async () => {
        await removeFromNotes(id);
        stopSaving?.();
        openNote(null);
        toast('Moved to Recently Deleted in Apple Notes');
      }),

    moveToNotes: (note: Note, stopSaving: () => void) =>
      attempt(async () => {
        const moved = await createInNotes(note.text);
        stopSaving();
        await engine.remove('notes', [note.id]);
        openNote(moved);
        toast('Moved to Apple Notes');
      }),
  };
}
