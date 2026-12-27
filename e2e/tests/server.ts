import type { Route } from '@playwright/test';
import { STATUS_HEADER, type DEFAULT_HOST_POLICY, type PageRequest } from '@relaymail/ai-core/host';
import { CLOUD_STREAMS } from '@relaymail/ai-core/testing';

export const google = {
  id: 'gmail-1',
  provider: 'gmail',
  name: 'Kim Rivera',
  email: 'kim@example.com',
  signature: '',
  servers: null,
};

const kim = { name: 'Kim Rivera', email: 'kim@example.com' };

function message(accountId: string, id: string, folder: string, fields: object) {
  return {
    id: `${accountId}/${id}`,
    accountId,
    threadId: `${accountId}/${id}`,
    folderId: `${accountId}/${folder}`,
    labelIds: [],
    from: kim,
    replyTo: [],
    to: [kim],
    cc: [],
    bcc: [],
    subject: '',
    text: '',
    html: null,
    sentAt: Date.now(),
    read: true,
    starred: false,
    attachments: [],
    messageId: null,
    references: [],
    bulk: false,
    ...fields,
  };
}

/** One red dot, as base64. */
export const PIXEL =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

interface SentMessage {
  subject: string;
  html: string;
  attachments: { name: string; contentId: string | null; base64: string }[];
}

interface NoteRequest {
  id: string;
  text: string;
  base: string;
}

interface AppleNote {
  id: string;
  text: string;
  readOnly: 'locked' | 'formatted' | null;
}

interface Letter {
  folder: string;
  fields: object;
}

/** What a new account finds in its mailbox: one message, and whatever else a test has put there. */
function firstPage(accountId: string, letters: readonly Letter[]) {
  const folder = (id: string, name: string, parentId: string | null, role: string) => ({
    id: `${accountId}/${id}`,
    accountId,
    name,
    parentId: parentId && `${accountId}/${parentId}`,
    role,
  });
  return {
    folders: [
      folder('inbox', 'Inbox', null, 'inbox'),
      folder('trips', 'Trips', 'inbox', 'custom'),
      folder('archive', 'Archive', null, 'archive'),
      folder('sent', 'Sent', null, 'sent'),
      folder('spam', 'Spam', null, 'spam'),
      folder('trash', 'Trash', null, 'trash'),
    ],
    labels: [],
    messages: [
      message(accountId, '1', 'inbox', {
        from: { name: 'Noor Haddad', email: 'noor@example.com' },
        subject: 'Dinner on Friday?',
        text: 'Are you free at seven?',
        sentAt: Date.now() - 60_000,
        read: false,
      }),
      ...letters.map(({ folder, fields }, index) => message(accountId, `letter-${index}`, folder, fields)),
    ],
    removed: [],
    edits: [],
    cursor: '1',
    more: false,
  };
}

/**
 * Plays the RelayMail server, so that no test depends on what runs on this computer. Every answer has status 200,
 * because the browser reports any other as an error.
 */
export class FakeServer {
  isRunning = true;
  isSignedOut = false;
  accounts: { id: string }[] = [];
  /** Who signs in on the provider's page, one after the other. */
  readonly people = [google, { ...google, id: 'gmail-2', email: 'kim@studio.example' }];
  /** The providers that are set up, and what the page sent for the last one. */
  signIns = ['gmail'];
  registered: unknown = null;
  /** The accounts of the Outlook on its Mac. Null when there is no Outlook. */
  outlook: { email: string; provider: string }[] | null = null;
  /** The addresses that sign-in pages were opened for. */
  readonly asked: (string | null)[] = [];
  /** More mail for every account. The folder is one of those in `firstPage`. */
  letters: Letter[] = [];
  added: unknown = null;
  /** Why the mail server refuses every change and every message. */
  refusal: string | null = null;
  /** Sending a message takes until this is over. */
  delivery: Promise<void> | null = null;
  /** The messages it was asked to send. */
  sent: SentMessage[] = [];
  /** What the Notes app of its Mac has. Null when it runs on something else. */
  appleNotes: AppleNote[] | null = null;
  /** The AI settings it knows. */
  policy: typeof DEFAULT_HOST_POLICY | null = null;
  /** The keys it has, by provider. */
  readonly keys = new Map<string, string>();
  /** What it passed on to cloud providers. */
  readonly sentToCloud: PageRequest[] = [];
  /** What Claude asks through the server. The page takes the questions out one by one. */
  readonly claudeAsks: { id: string; tool: string; input: object }[] = [];
  /** How often the page looked for a question, and what it answered. */
  claudeVisits = 0;
  readonly claudeAnswers: { id: string; answer: { text: string; isError: boolean } }[] = [];
  /** What every cloud model writes. */
  cloudText = 'A text from the cloud.';

  async answer(route: Route): Promise<void> {
    const request = route.request();
    const { pathname } = new URL(request.url());
    const json = (body: object) => route.fulfill({ json: body });
    // Whatever runs at the address instead answers with a web page.
    const breakOff = () => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' });
    if (!this.isRunning) return breakOff();
    if (pathname === '/api/status')
      return json({ problem: null, signIns: this.signIns, hasOutlook: this.outlook !== null });
    if (pathname === '/api/outlook/accounts') return json({ accounts: this.outlook ?? [] });
    if (pathname.startsWith('/api/sign-ins/')) {
      this.registered = request.postDataJSON();
      const { clientSecret } = this.registered as { clientSecret: string | null };
      const message = 'Google doesn’t know this client ID and secret. Copy both again.';
      if (clientSecret === 'wrong') return json({ error: { code: 'failed', message } });
      this.signIns = [...this.signIns, pathname.split('/')[3] ?? ''];
      return json({ ok: true });
    }
    if (/^\/api\/oauth\/\w+\/start$/.test(pathname)) {
      this.asked.push(new URL(request.url()).searchParams.get('account'));
      const next = this.people[this.accounts.length];
      if (!next) return route.fulfill({ status: 302, headers: { location: '/?sign-in-error=denied' } });
      this.accounts = [...this.accounts, next];
      return route.fulfill({ status: 302, headers: { location: `/?signed-in=${next.id}` } });
    }
    if (pathname === '/api/accounts' && request.method() === 'GET') return json({ accounts: this.accounts });
    if (pathname === '/api/accounts') {
      this.added = request.postDataJSON();
      const { password, name, email, ...servers } = this.added as Record<string, unknown>;
      const message = 'imap.fastmail.com refused the user name or password.';
      if (password !== 'right') return json({ error: { code: 'sign-in-needed', message } });
      return json({ account: { id: 'imap-1', provider: 'imap', name, email, signature: '', servers } });
    }
    if (pathname.startsWith('/api/ai/')) return this.answerAi(route, pathname.split('/').slice(3));
    if (pathname.startsWith('/api/claude/')) return json(this.answerClaude(pathname, request.postDataJSON()));
    if (pathname.startsWith('/api/apple-notes/')) {
      return json(
        this.answerNotes(pathname.split('/')[3] ?? '', request.postDataJSON() as Partial<NoteRequest>),
      );
    }
    if (request.method() === 'DELETE') return json({ ok: true });
    if (this.isSignedOut) {
      return json({ error: { code: 'sign-in-needed', message: 'Google no longer accepts this sign-in.' } });
    }
    const [accountId = '', operation] = pathname.split('/').slice(3);
    if (operation === 'apply') {
      return json(
        this.refusal ? { error: { code: 'change-rejected', message: this.refusal } } : { newIds: {} },
      );
    }
    if (operation === 'send') {
      const { message: mail } = request.postDataJSON() as { message: SentMessage };
      if (this.refusal) return json({ error: { code: 'change-rejected', message: this.refusal } });
      this.sent.push(mail);
      await this.delivery;
      if (!this.isRunning) return breakOff();
      const { subject } = mail;
      return json({ message: message(accountId, `sent-${this.sent.length}`, 'sent', { subject }) });
    }
    // Every file is this picture.
    if (operation === 'attachment') return json({ base64: PIXEL });
    return json(firstPage(accountId, this.letters));
  }

  private answerClaude(pathname: string, body: unknown): object {
    if (pathname.endsWith('/setup')) {
      return { setup: { command: '/opt/My Apps/node', args: ['/srv/index.mjs', '--claude=7993'] } };
    }
    if (pathname.endsWith('/answer')) {
      this.claudeAnswers.push(body as FakeServer['claudeAnswers'][number]);
      return { ok: true };
    }
    this.claudeVisits += 1;
    return { request: this.claudeAsks.shift() ?? null };
  }

  private answerNotes(operation: string, { id, text = '', base }: Partial<NoteRequest>): object {
    const refuse = (message: string, code = 'failed') => ({ error: { code, message } });
    const notes = this.appleNotes;
    if (!notes) return refuse('Apple Notes needs a Mac.');
    const modifiedAt = Date.now();
    if (operation === 'list') {
      const inList = ({ id, text }: AppleNote) => {
        const title = text.split('\n')[0] ?? '';
        return { id, title, folder: 'Notes', account: 'iCloud', modifiedAt, locked: false };
      };
      return { notes: notes.map(inList) };
    }
    if (operation === 'create') {
      const note: AppleNote = { id: `new-${notes.length}`, text, readOnly: null };
      notes.push(note);
      return { note: { ...note, modifiedAt } };
    }
    const note = notes.find((one) => one.id === id);
    if (!note) return refuse('This note is no longer in Apple Notes.');
    if (operation === 'remove') this.appleNotes = notes.filter((one) => one !== note);
    if (operation === 'update') {
      if (note.text !== base) {
        return refuse('This note was changed in Apple Notes in the meantime.', 'change-rejected');
      }
      note.text = text;
    }
    return operation === 'read' || operation === 'update' ? { note: { ...note, modifiedAt } } : { ok: true };
  }

  /** Never has an Ollama within its reach, so the page looks for one on its own computer. */
  private async answerAi(route: Route, [part, name = '']: string[]): Promise<void> {
    const request = route.request();
    const isReading = request.method() === 'GET';
    if (part === 'policy') {
      if (isReading) return route.fulfill({ json: { policy: this.policy } });
      this.policy = request.postDataJSON() as typeof DEFAULT_HOST_POLICY;
      return route.fulfill({ json: { ok: true } });
    }
    if (part === 'keys') {
      if (isReading) return route.fulfill({ json: { problem: null, saved: [...this.keys.keys()] } });
      if (request.method() === 'DELETE') this.keys.delete(name);
      else this.keys.set(name, (request.postDataJSON() as { key: string }).key);
      return route.fulfill({ json: { ok: true } });
    }
    const wanted = request.postDataJSON() as PageRequest;
    const { provider } = wanted;
    const refuse = (code: string) => route.fulfill({ json: { error: { code, message: code } } });
    if (provider === 'ollama') return refuse('unreachable');
    if (this.policy?.localOnly) return refuse('local-only');
    if (!this.keys.has(provider)) return refuse('no-key');
    this.sentToCloud.push(wanted);
    const pass = async (status: number, answer: Response) =>
      route.fulfill({
        headers: { [STATUS_HEADER]: String(status), 'content-type': 'application/octet-stream' },
        body: await answer.text(),
      });
    if (this.keys.get(provider) === 'wrong') {
      return pass(401, Response.json({ error: { message: 'This key is not valid.' } }));
    }
    if (wanted.method === 'GET') return pass(200, Response.json({ data: [{ id: 'claude-haiku-5-5' }] }));
    const half = Math.ceil(this.cloudText.length / 2);
    return pass(200, CLOUD_STREAMS[provider](this.cloudText.slice(0, half), this.cloudText.slice(half)));
  }
}
