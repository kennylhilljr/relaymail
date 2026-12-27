import { execFileSync } from 'node:child_process';
import { runInNewContext } from 'node:vm';
import { ChangeRejectedError, createServerNotes } from '@relaymail/mail-core';
import { expect, it } from 'vitest';
import { createApp } from './app';
import { createAppleNotes, type RunScript } from './apple-notes';
import { NOTES_SCRIPT } from './apple-notes-script';
import { loadConfig } from './config';
import { parseNote, TITLE, writeNote } from './note-text';

interface FakeNote {
  id: string;
  html: string;
  locked?: boolean;
  attachments?: number;
}

/** The part of the Notes app that the script talks to. A property is a function there, and setting it changes the note. */
function fakeNotes(folders: Record<string, FakeNote[]>) {
  const refuse = (errorNumber: number) => Object.assign(new Error('Secret text'), { errorNumber });
  const plain = (html: string) => html.replace(/<[^>]*>/g, '');
  const specifier = (note: FakeNote) => ({
    id: () => note.id,
    name: () => plain(note.html.split('\n')[0] ?? ''),
    modificationDate: () => new Date(1000),
    passwordProtected: () => note.locked ?? false,
    get body(): () => string {
      return () => note.html;
    },
    set body(html: unknown) {
      note.html = String(html);
    },
    plaintext: () => plain(note.html),
    attachments: { length: note.attachments ?? 0 },
    note,
  });
  type Specifier = ReturnType<typeof specifier>;
  const collection = (notes: FakeNote[]) => {
    const each = <T>(read: (one: Specifier) => T) => notes.map((note) => read(specifier(note)));
    return {
      id: () => each((one) => one.id()),
      name: () => each((one) => one.name()),
      modificationDate: () => each((one) => one.modificationDate()),
      passwordProtected: () => each((one) => one.passwordProtected()),
      push: ({ note }: Specifier) => notes.push(note),
    };
  };
  const folder = (name: string) => ({
    id: () => name,
    name: () => name,
    notes: collection(folders[name] ?? []),
    folders: () => [],
  });
  const all = Object.keys(folders).map(folder);
  let created = 0;
  return {
    accounts: () => [{ name: () => 'iCloud', folders: () => all }],
    defaultAccount: { defaultFolder: all[0] },
    Note: ({ body }: { body: string }) => specifier({ id: `new-${++created}`, html: body }),
    notes: {
      byId(id: string) {
        const note = Object.values(folders)
          .flat()
          .find((one) => one.id === id);
        if (!note) throw refuse(-1728);
        return specifier(note);
      },
    },
    delete({ note }: Specifier) {
      for (const list of Object.values(folders)) if (list.includes(note)) list.splice(list.indexOf(note), 1);
    },
  };
}

/** Runs the real script with a stand-in for the Notes app. */
function runWith(app: object): RunScript {
  return (request) => {
    const input = JSON.stringify(request);
    const context = {
      ObjC: { import: () => undefined },
      $: {
        NSFileHandle: { fileHandleWithStandardInput: { readDataToEndOfFile: input } },
        NSString: { alloc: { initWithDataEncoding: (js: string) => ({ js }) } },
      },
      Application: () => app,
    };
    return Promise.resolve(String(runInNewContext(`${NOTES_SCRIPT}\nrun()`, context)));
  };
}

const plainNote = {
  id: 'shopping',
  html: '<div><h1>Shopping</h1></div>\n<div>Milk &amp; eggs<br></div>\n<div><br></div>\n<div>Bread</div>\n',
};

it('lists notes with their folder, without the deleted ones', async () => {
  const folders = {
    Notes: [plainNote],
    Work: [{ id: 'plan', html: '<div>Plan</div>', locked: true }],
    'Recently Deleted': [{ id: 'old', html: '<div>Old</div>' }],
  };
  const notes = createAppleNotes(runWith(fakeNotes(folders)));
  expect(await notes.list()).toEqual([
    {
      id: 'shopping',
      title: 'Shopping',
      folder: 'Notes',
      account: 'iCloud',
      modifiedAt: 1000,
      locked: false,
    },
    { id: 'plan', title: 'Plan', folder: 'Work', account: 'iCloud', modifiedAt: 1000, locked: true },
  ]);
});

it('changes a plain note, and nothing that was changed in the meantime', async () => {
  const note = { ...plainNote };
  const notes = createAppleNotes(runWith(fakeNotes({ Notes: [note] })));
  const { text, readOnly } = await notes.read('shopping');
  expect([text, readOnly]).toEqual(['Shopping\nMilk & eggs\n\nBread', null]);

  const changed = await notes.update('shopping', `${text}\n<b>  Tea`, text);
  expect(changed.text).toBe(`${text}\n<b>  Tea`);
  expect(note.html).toContain('<div><h1>Shopping</h1></div>');

  note.html = '<div>From the phone</div>';
  await expect(notes.update('shopping', 'Mine', changed.text)).rejects.toBeInstanceOf(ChangeRejectedError);
  expect(note.html).toBe('<div>From the phone</div>');
});

it.each([
  ['a checklist', { html: '<div>To do</div><ul><li>Milk</li></ul>' }],
  ['bold words', { html: '<div>To do</div>\n<div>Buy <b>milk</b></div>' }],
  ['a link', { html: '<div><a href="https://example.com">Shop</a></div>' }],
  ['a character it does not know', { html: '<div>&copy; Alex</div>' }],
  ['an attachment', { html: '<div>Receipt</div>', attachments: 1 }],
  ['a password', { html: '<div>Secret</div>', locked: true }],
])('never touches a note with %s, because it would be lost', async (_what, fields) => {
  const note = { id: 'note', ...fields };
  const notes = createAppleNotes(runWith(fakeNotes({ Notes: [note] })));
  const { text, readOnly } = await notes.read('note');
  expect(readOnly).toBe('locked' in fields ? 'locked' : 'formatted');
  await expect(notes.update('note', 'New', text)).rejects.toBeInstanceOf(ChangeRejectedError);
  expect(note.html).toBe(fields.html);
});

it('adds and deletes notes', async () => {
  const list: FakeNote[] = [];
  const notes = createAppleNotes(runWith(fakeNotes({ Notes: list })));
  const { id, text } = await notes.create('Call Sam\nabout the offer');
  expect(text).toBe('Call Sam\nabout the offer');
  await notes.remove(id);
  expect(list).toEqual([]);
  await expect(notes.read(id)).rejects.toThrow('no longer in Apple Notes');
});

it.each([
  'Title\n\n  two  spaces ',
  '',
  '\nNo title',
  'a < b && c > d "quoted" \'too\'',
  '&lt; &nbsp; stays',
])('reads back what it wrote: %j', (text) => {
  expect(parseNote(writeNote(text, TITLE))?.text).toBe(text);
});

it('keeps the look of a title that Notes made', () => {
  const html = '<div><b><span style="font-size: 24px">Plan</span></b></div>\n<div>One</div>';
  const { text, heading } = parseNote(html)!;
  expect(writeNote(text, heading)).toBe(html);
});

it('says how to give permission, and never repeats what an error says about a note', async () => {
  const refusal = Object.assign(new Error('Secret text'), { errorNumber: -1743 });
  const app = {
    accounts() {
      throw refusal;
    },
  };
  await expect(createAppleNotes(runWith(app)).list()).rejects.toThrow('Privacy & Security > Automation');
  const broken = {
    accounts() {
      throw new Error('Secret text');
    },
  };
  await expect(createAppleNotes(runWith(broken)).list()).rejects.toThrow(/^Apple Notes did not answer/);
});

it('works through the server, which passes a conflict on as one', async () => {
  const note = { ...plainNote };
  const logged: unknown[] = [];
  const app = createApp({
    config: loadConfig({}),
    database: null,
    notes: createAppleNotes(runWith(fakeNotes({ Notes: [note] }))),
    log: (...line) => logged.push(line),
  });
  const from = (origin: string) =>
    createServerNotes(async (path, init) =>
      app.request(`http://localhost:7993${path}`, { ...init, headers: { ...init.headers, Origin: origin } }),
    );
  const notes = from('http://localhost:5173');
  expect((await notes.list()).map(({ title }) => title)).toEqual(['Shopping']);
  await expect(notes.update('shopping', 'Mine', 'Something else')).rejects.toBeInstanceOf(
    ChangeRejectedError,
  );
  await expect(from('https://evil.example').list()).rejects.toThrow('not RelayMail');
  expect(JSON.stringify(logged)).not.toMatch(/Shopping|Milk|Mine/);
});

it.runIf(process.platform === 'darwin')('is a script that macOS understands', () => {
  // An operation that doesn't exist ends before the Notes app is involved.
  const printed = execFileSync('/usr/bin/osascript', ['-l', 'JavaScript', '-e', NOTES_SCRIPT], {
    input: JSON.stringify({ operation: 'nothing', text: 'é' }),
    encoding: 'utf8',
  });
  expect(JSON.parse(printed)).toEqual({ failure: 'unknown' });
});
