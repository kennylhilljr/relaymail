import { createHash } from 'node:crypto';
import { HostAccountSchema, SignInNeededError, type MailAdapter } from '@relaymail/mail-core';
import type { Clock } from '@relaymail/mail-core/providers';
import type { HostAccount, ImapSettings, SignInProvider } from '@relaymail/platform';
import { z } from 'zod';
import { createImapAdapter } from './imap/adapter';
import { connectImap, type Network } from './imap/connection';
import { checkSmtp } from './imap/smtp';
import { PROVIDERS, SignInError, type SignIn, type Tokens } from './oauth';
import { reportConnection, TokenSource, withToken, type Fetch } from './outgoing';
import type { SendOnce } from './sent-log';
import type { Vault } from './vault';

const SavedSchema = z.object({
  account: HostAccountSchema,
  /** The refresh token, or the password of an IMAP account. */
  secret: z.string().min(1),
});
type Saved = z.infer<typeof SavedSchema>;

const UNKNOWN_ACCOUNT =
  'This account is no longer on the RelayMail server. Sign in again, or remove it from this page.';

/** The same address always gets the same id, so signing in again brings back the account that is there. */
function idFor(provider: HostAccount['provider'], email: string): string {
  const hash = createHash('sha256').update(email.toLowerCase()).digest('hex');
  return `${provider}-${hash.slice(0, 16)}`;
}

interface Connection {
  adapter: MailAdapter;
  close: () => void;
}

export interface AccountServices {
  vault: Vault;
  sendOnce: SendOnce;
  signIn: SignIn;
  fetch: Fetch;
  clock: Clock;
  network: Network;
}

/** The accounts this server is signed in to. Their secrets go into the vault and never come back out of here. */
export function createAccounts({ vault, sendOnce, signIn, fetch, clock, network }: AccountServices) {
  const open = new Map<string, Connection>();
  const outgoing = reportConnection(fetch);
  const nameOf = (id: string) => `mail.${id}`;

  function find(id: string): Saved | undefined {
    const text = vault.get(nameOf(id));
    return text === undefined ? undefined : SavedSchema.parse(JSON.parse(text));
  }

  const write = (saved: Saved) => vault.set(nameOf(saved.account.id), JSON.stringify(saved));

  /** Connections that were made with the old secret end here. */
  function disconnect(id: string): void {
    open.get(id)?.close();
    open.delete(id);
  }

  function save(account: HostAccount, secret: string): HostAccount {
    write({ account, secret });
    disconnect(account.id);
    return account;
  }

  function connect({ account, secret }: Saved): Connection {
    const { id, provider, servers } = account;
    if (provider === 'imap') {
      if (!servers) throw new SignInNeededError(UNKNOWN_ACCOUNT);
      const adapter = createImapAdapter({ id, servers, password: secret, clock, network });
      return { adapter, close: () => adapter.close() };
    }
    const tokens = new TokenSource(async () => {
      const used = find(id)?.secret;
      if (used === undefined) throw new SignInNeededError(UNKNOWN_ACCOUNT);
      const renewed = await signIn.renew(provider, used);
      // In the meantime somebody may have signed in again or removed the account. That wins.
      if (renewed.refreshToken && find(id)?.secret === used) write({ account, secret: renewed.refreshToken });
      return renewed;
    }, clock.now);
    const { origins, createAdapter } = PROVIDERS[provider];
    return {
      adapter: createAdapter(account, withToken(outgoing, tokens, origins), clock),
      close: () => undefined,
    };
  }

  return {
    list(): HostAccount[] {
      return vault.names().flatMap((name) => find(name.replace(/^mail\./, ''))?.account ?? []);
    },

    /** Saves a finished sign-in under the address it belongs to. */
    async signedIn(provider: SignInProvider, tokens: Tokens): Promise<HostAccount> {
      const { origins, readIdentity } = PROVIDERS[provider];
      const source = new TokenSource(() => Promise.resolve(tokens), clock.now);
      const identity = await readIdentity(withToken(outgoing, source, origins), clock);
      const id = idFor(provider, identity.email);
      const secret = tokens.refreshToken ?? find(id)?.secret;
      if (!secret) throw new SignInError('failed');
      return save(HostAccountSchema.parse({ ...identity, id, provider, servers: null }), secret);
    },

    /** Signs in to both servers before anything is saved, so a typing mistake shows up right away. */
    async addImap({ name, email, password, ...servers }: ImapSettings): Promise<HostAccount> {
      const client = await connectImap(servers.imap, servers.username, password, network);
      await client.logout();
      await checkSmtp(servers, password, network);
      return save(
        { id: idFor('imap', email), provider: 'imap', name, email, signature: '', servers },
        password,
      );
    },

    async remove(id: string): Promise<void> {
      const saved = find(id);
      disconnect(id);
      vault.remove(nameOf(id));
      if (saved && saved.account.provider !== 'imap')
        await signIn.revoke(saved.account.provider, saved.secret);
    },

    adapter(id: string): MailAdapter {
      let connection = open.get(id);
      if (!connection) {
        const saved = find(id);
        if (!saved) throw new SignInNeededError(UNKNOWN_ACCOUNT);
        connection = connect(saved);
        open.set(id, connection);
      }
      const { adapter } = connection;
      return { ...adapter, send: (mail) => sendOnce(mail, () => adapter.send(mail)) };
    },
  };
}
