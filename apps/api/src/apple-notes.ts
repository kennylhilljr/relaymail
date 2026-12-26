import { execFile } from 'node:child_process';
import { ChangeRejectedError, UnreachableError } from '@relaymail/mail-core';
import type { AppleNoteText, NotesHost } from '@relaymail/platform';
import { z } from 'zod';
import { NOTES_SCRIPT } from './apple-notes-script';
import { parseNote, TITLE, writeNote } from './note-text';

/** Hands one request to the script and returns what it printed. */
export type RunScript = (request: object) => Promise<string>;

/** Long, because the first time macOS asks the user, and Notes may have to start. */
const TIMEOUT = 120_000;
const LARGEST_ANSWER = 64 * 1024 * 1024;

const runInNotes: RunScript = (request) =>
  new Promise((resolve, reject) => {
    if (process.platform !== 'darwin') {
      reject(new Error('Apple Notes needs a Mac, and the RelayMail server runs on something else.'));
      return;
    }
    const script = execFile(
      '/usr/bin/osascript',
      ['-l', 'JavaScript', '-e', NOTES_SCRIPT],
      { timeout: TIMEOUT, maxBuffer: LARGEST_ANSWER },
      // Its own message would repeat the whole script.
      (error, output) => (error ? reject(failure('timeout')) : resolve(output)),
    );
    // It may be gone before it has read anything. The callback above tells.
    script.stdin?.on('error', () => undefined);
    script.stdin?.end(JSON.stringify(request));
  });

/** What the numbers of macOS and the words of the script mean. */
function failure(code: string): Error {
  switch (code) {
    case '-1743':
      return new Error(
        'macOS does not let RelayMail use Notes yet. Allow it in System Settings > Privacy & Security > Automation, under the app that started the RelayMail server, such as Terminal.',
      );
    case '-1728':
    case '-1719':
      return new Error('This note is no longer in Apple Notes.');
    case 'changed':
      return new ChangeRejectedError('This note was changed in Apple Notes in the meantime.');
    default:
      return new UnreachableError(
        'Apple Notes did not answer. If macOS is asking whether it may be controlled, choose Allow and try again.',
      );
  }
}

const PrintedSchema = z.union([z.object({ answer: z.unknown() }), z.object({ failure: z.string() })]);
const ListSchema = z.array(
  z.object({
    id: z.string(),
    title: z.string(),
    folder: z.string(),
    account: z.string(),
    modifiedAt: z.number(),
    locked: z.boolean(),
  }),
);
const NoteSchema = z.object({
  id: z.string(),
  modifiedAt: z.number(),
  locked: z.boolean(),
  html: z.string(),
  text: z.string(),
  attachments: z.number(),
});
type ScriptNote = z.infer<typeof NoteSchema>;

/** What can be changed here without losing anything. */
const editable = ({ locked, attachments, html }: ScriptNote) =>
  locked || attachments > 0 ? null : parseNote(html);

function toText(note: ScriptNote): AppleNoteText {
  const { id, modifiedAt, locked, text } = note;
  const parsed = editable(note);
  if (parsed) return { id, modifiedAt, text: parsed.text, readOnly: null };
  return { id, modifiedAt, text, readOnly: locked ? 'locked' : 'formatted' };
}

/** The notes of the Mac this server runs on. iCloud brings them to the user's iPhone and back. */
export function createAppleNotes(run: RunScript = runInNotes): NotesHost {
  let last: Promise<unknown> = Promise.resolve();

  /** One at a time, because Notes answers slower when several ask, and changes have to stay in order. */
  function inTurn<T>(work: () => Promise<T>): Promise<T> {
    const result = last.then(work);
    last = result.catch(() => undefined);
    return result;
  }

  async function ask<T>(schema: z.ZodType<T>, request: Readonly<Record<string, string>>): Promise<T> {
    const printed = PrintedSchema.safeParse(parseJson(await run(request))).data;
    if (!printed) throw failure('script');
    if ('failure' in printed) throw failure(printed.failure);
    return schema.parse(printed.answer);
  }
  const read = (id: string) => ask(NoteSchema, { operation: 'read', id });

  return {
    list: () => inTurn(() => ask(ListSchema, { operation: 'list' })),
    read: (id) => inTurn(async () => toText(await read(id))),
    create: (text) =>
      inTurn(async () =>
        toText(await ask(NoteSchema, { operation: 'create', html: writeNote(text, TITLE) })),
      ),
    update: (id, text, base) =>
      inTurn(async () => {
        const note = await read(id);
        const parsed = editable(note);
        if (parsed?.text !== base) throw failure('changed');
        const html = writeNote(text, parsed.heading);
        return toText(await ask(NoteSchema, { operation: 'write', id, html, before: note.html }));
      }),
    remove: (id) => inTurn(async () => void (await ask(z.null(), { operation: 'remove', id }))),
    show: (id) => inTurn(async () => void (await ask(z.null(), { operation: 'show', id }))),
  };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}
