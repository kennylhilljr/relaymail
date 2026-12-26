/**
 * Apple has no interface for notes other than scripting its Notes app. This part runs inside `osascript`, which knows
 * neither modules nor TypeScript. It reads one request as JSON from its input, so that no note ever shows up in the
 * list of running programs, and prints the answer as JSON.
 */
export const NOTES_SCRIPT = String.raw`
ObjC.import('Foundation');

function run() {
  try {
    const data = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile;
    const text = $.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding).js;
    const request = JSON.parse(text);
    const operation = OPERATIONS[request.operation];
    if (!operation) throw { reason: 'unknown' };
    const app = Application('Notes');
    return JSON.stringify({ answer: operation(app, request) });
  } catch (error) {
    // Only the number, because the text of an error can quote a note.
    return JSON.stringify({ failure: String(error.reason || error.errorNumber || 'script') });
  }
}

const OPERATIONS = {
  list(app) {
    const notes = {};
    const visited = {};
    const visit = (folder, account) => {
      const folderId = folder.id();
      if (visited[folderId]) return;
      visited[folderId] = true;
      const name = folder.name();
      if (name !== 'Recently Deleted') {
        // One question for all notes of a folder is much faster than one for each.
        const ids = folder.notes.id();
        const titles = folder.notes.name();
        const dates = folder.notes.modificationDate();
        const locked = folder.notes.passwordProtected();
        // A note came or went in between, and now they no longer belong together.
        if ([titles, dates, locked].some((list) => list.length !== ids.length)) throw { reason: 'busy' };
        ids.forEach((id, index) => {
          notes[id] = {
            id,
            title: titles[index],
            folder: name,
            account,
            modifiedAt: dates[index].getTime(),
            locked: locked[index],
          };
        });
      }
      for (const inner of folder.folders()) visit(inner, account);
    };
    for (const account of app.accounts()) {
      const name = account.name();
      for (const folder of account.folders()) visit(folder, name);
    }
    return Object.values(notes);
  },

  read: (app, { id }) => describe(app.notes.byId(id)),

  create(app, { html }) {
    const note = app.Note({ body: html });
    app.defaultAccount.defaultFolder.notes.push(note);
    return describe(note);
  },

  write(app, { id, html, before }) {
    const note = app.notes.byId(id);
    if (note.body() !== before) throw { reason: 'changed' };
    note.body = html;
    return describe(note);
  },

  remove(app, { id }) {
    app.delete(app.notes.byId(id));
    return null;
  },

  show(app, { id }) {
    app.show(app.notes.byId(id));
    app.activate();
    return null;
  },
};

function describe(note) {
  const about = { id: note.id(), modifiedAt: note.modificationDate().getTime() };
  if (note.passwordProtected()) return { ...about, locked: true, html: '', text: '', attachments: 0 };
  return {
    ...about,
    locked: false,
    // Pictures are in there as text, megabytes of it.
    html: note.body().replace(/src="data:[^"]*"/g, 'src=""'),
    text: note.plaintext(),
    attachments: note.attachments.length,
  };
}
`;
