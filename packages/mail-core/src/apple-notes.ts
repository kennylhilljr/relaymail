import type { AppleNote, AppleNoteText, NotesHost } from '@relaymail/platform';
import { z } from 'zod';
import { readAnswer } from './adapters/remote';
import { askServer, type ServerConnection } from './adapters/server-host';

const Id = z.string().min(1);
/** Far more than anybody types, and little enough for one Apple event. */
const Text = z.string().max(500_000);

const AppleNoteSchema = z.object({
  id: Id,
  title: z.string(),
  folder: z.string(),
  account: z.string(),
  modifiedAt: z.number(),
  locked: z.boolean(),
}) satisfies z.ZodType<AppleNote>;

const AppleNoteTextSchema = z.object({
  id: Id,
  text: z.string(),
  modifiedAt: z.number(),
  readOnly: z.enum(['locked', 'formatted']).nullable(),
}) satisfies z.ZodType<AppleNoteText>;

/** Everything a page can ask the server to do with Apple Notes. */
export const NoteOperationSchema = z.enum(['list', 'read', 'create', 'update', 'remove', 'show']);
type NoteOperation = z.infer<typeof NoteOperationSchema>;

const One = z.object({ id: Id });
const CreateInput = z.object({ text: Text });
const UpdateInput = z.object({ id: Id, text: Text, base: Text });
const ListOutput = z.object({ notes: z.array(AppleNoteSchema) });
const NoteOutput = z.object({ note: AppleNoteTextSchema });
const DoneOutput = z.object({ ok: z.literal(true) });

/** The server's side: runs one operation. Throws a ZodError when the input makes no sense. */
export async function runNoteOperation(notes: NotesHost, operation: NoteOperation, input: unknown) {
  switch (operation) {
    case 'list':
      return { notes: await notes.list() };
    case 'read':
      return { note: await notes.read(One.parse(input).id) };
    case 'create':
      return { note: await notes.create(CreateInput.parse(input).text) };
    case 'update': {
      const { id, text, base } = UpdateInput.parse(input);
      return { note: await notes.update(id, text, base) };
    }
    case 'remove':
      await notes.remove(One.parse(input).id);
      return { ok: true };
    case 'show':
      await notes.show(One.parse(input).id);
      return { ok: true };
  }
}

/** The page's side: the notes of the Mac that the RelayMail server runs on. */
export function createServerNotes(request: ServerConnection['request']): NotesHost {
  // Even a list is asked for with POST, because other websites can make a browser send a GET.
  const call = async <T>(operation: NoteOperation, input: object, schema: z.ZodType<T>) =>
    readAnswer(await askServer(request, `apple-notes/${operation}`, 'POST', input), schema);
  return {
    list: async () => (await call('list', {}, ListOutput)).notes,
    read: async (id) => (await call('read', { id }, NoteOutput)).note,
    create: async (text) => (await call('create', { text }, NoteOutput)).note,
    update: async (id, text, base) => (await call('update', { id, text, base }, NoteOutput)).note,
    remove: async (id) => void (await call('remove', { id }, DoneOutput)),
    show: async (id) => void (await call('show', { id }, DoneOutput)),
  };
}
