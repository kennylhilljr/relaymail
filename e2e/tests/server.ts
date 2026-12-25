import type { Route } from '@playwright/test';

export const google = {
  id: 'gmail-1',
  provider: 'gmail',
  name: 'Kim Rivera',
  email: 'kim@example.com',
  signature: '',
  servers: null,
};

/** What a new account finds in its mailbox: one message, in a folder that sits in the inbox. */
function firstPage(accountId: string) {
  const folder = (id: string, name: string, parentId: string | null, role: string) => ({
    id: `${accountId}/${id}`,
    accountId,
    name,
    parentId: parentId && `${accountId}/${parentId}`,
    role,
  });
  const kim = { name: 'Kim Rivera', email: 'kim@example.com' };
  return {
    folders: [folder('inbox', 'Inbox', null, 'inbox'), folder('trips', 'Trips', 'inbox', 'custom')],
    labels: [],
    messages: [
      {
        id: `${accountId}/1`,
        accountId,
        threadId: `${accountId}/1`,
        folderId: `${accountId}/inbox`,
        labelIds: [],
        from: { name: 'Noor Haddad', email: 'noor@example.com' },
        replyTo: [],
        to: [kim],
        cc: [],
        bcc: [],
        subject: 'Dinner on Friday?',
        text: 'Are you free at seven?',
        html: null,
        sentAt: Date.now() - 60_000,
        read: false,
        starred: false,
        attachments: [],
        messageId: null,
        references: [],
        bulk: false,
      },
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
  accounts: object[] = [];
  added: unknown = null;

  async answer(route: Route): Promise<void> {
    const request = route.request();
    const { pathname } = new URL(request.url());
    const json = (body: object) => route.fulfill({ json: body });
    // Whatever runs at the address instead answers with a web page.
    if (!this.isRunning) return route.fulfill({ contentType: 'text/html', body: '<!doctype html>' });
    if (pathname === '/api/status') return json({ problem: null, signIns: ['gmail'] });
    if (pathname === '/api/oauth/gmail/start') {
      this.accounts = [google];
      return route.fulfill({ status: 302, headers: { location: '/?signed-in=gmail-1' } });
    }
    if (pathname === '/api/accounts' && request.method() === 'GET') return json({ accounts: this.accounts });
    if (pathname === '/api/accounts') {
      this.added = request.postDataJSON();
      const { password, name, email, ...servers } = this.added as Record<string, unknown>;
      const message = 'imap.fastmail.com refused the user name or password.';
      if (password !== 'right') return json({ error: { code: 'sign-in-needed', message } });
      return json({ account: { id: 'imap-1', provider: 'imap', name, email, signature: '', servers } });
    }
    if (request.method() === 'DELETE') return json({ ok: true });
    if (this.isSignedOut) {
      return json({ error: { code: 'sign-in-needed', message: 'Google no longer accepts this sign-in.' } });
    }
    return json(firstPage(pathname.split('/')[3] ?? ''));
  }
}
