import {
  ColorSchema,
  describeSignInProblem,
  OutlookAccountSchema,
  type Account,
  type Color,
} from '@relaymail/mail-core';
import type {
  ClientSettings,
  HostAccount,
  ImapSettings,
  OutlookAccount,
  SignInProvider,
} from '@relaymail/platform';
import { toast } from 'sonner';
import { z } from 'zod';
import { INBOX, useUi, type AppView } from '../state/ui';
import { restartEverywhere } from './background';
import type { MailActions } from './mail-actions';
import type { Services } from './runtime';

/** The accounts that sign in after the one at hand. In a browser, each sign-in leaves the page and comes back. */
const QUEUE = 'relaymail-sign-ins';
const QueueSchema = z.array(OutlookAccountSchema);

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : 'Something went wrong.');

export type AccountActions = ReturnType<typeof createAccountActions>;

/** Adds and removes mail accounts. The host keeps their passwords and tokens, this page keeps their mail. */
export function createAccountActions({ engine, platform, queries }: Services, { go }: MailActions) {
  const all = () => [...engine.accounts.values()];
  let adopting: Promise<void> | null = null;

  function freeColor(): Color {
    const used = new Set(all().map(({ color }) => color));
    return ColorSchema.options.find((color) => color !== 'gray' && !used.has(color)) ?? 'gray';
  }

  async function adopt(accounts: readonly HostAccount[]): Promise<void> {
    for (const { id, provider, name, email, signature } of accounts) {
      if (engine.accounts.has(id)) continue;
      await engine.save('accounts', [{ id, provider, name, email, signature, color: freeColor() }]);
      void engine.sync(id);
    }
  }

  /** Adds the accounts the host is signed in to that aren't here yet. If it can't be reached, nothing changes. */
  function adoptAccounts(): Promise<void> {
    adopting ??= platform.mail
      .accounts()
      .catch(() => [])
      .then(adopt)
      .finally(() => {
        adopting = null;
      });
    return adopting;
  }

  /** The account a list belongs to. Most lists show all accounts. */
  async function ownerOf(view: AppView): Promise<string | null | undefined> {
    switch (view.kind) {
      case 'inbox':
        return view.accountId;
      case 'folder':
        return engine.folders.get(view.folderId)?.accountId;
      case 'label':
        return (await engine.store.labels.all()).find(({ id }) => id === view.labelId)?.accountId;
      default:
        return null;
    }
  }

  /** Takes accounts off this page, with everything that is open from them. */
  async function forget(accounts: readonly Account[]): Promise<void> {
    const ids = new Set(accounts.map(({ id }) => id));
    const owner = await ownerOf(useUi.getState().view);
    if (owner && ids.has(owner)) go(INBOX);
    useUi.setState(({ composers }) => ({
      composers: composers.filter(({ draft }) => !ids.has(draft.accountId)),
    }));

    const hasDemo = (list: readonly Account[]) => list.some(({ provider }) => provider === 'demo');
    if (hasDemo(accounts) && !hasDemo(all().filter(({ id }) => !ids.has(id)))) {
      // The demo's own tasks, events and notes are about people who are gone now.
      const demoIds = (items: readonly { id: string }[]) =>
        items.map(({ id }) => id).filter((id) => id.startsWith('demo-'));
      await engine.remove('tasks', demoIds(await engine.store.tasks.all()));
      await engine.remove('events', demoIds(await engine.store.events.all()));
      await engine.remove('notes', demoIds(await engine.store.notes.all()));
    }
    await engine.removeAccounts([...ids]);
  }

  const removeDemo = () => forget(all().filter(({ provider }) => provider === 'demo'));

  /** Goes to an account that was just signed in to. */
  function welcome(id: string): void {
    const account = engine.accounts.get(id);
    if (!account) return;
    void engine.sync(id);
    useUi.setState({ dialog: null, signInProblem: null });
    go({ kind: 'inbox', accountId: id, tab: 'focused' });
    const hasDemo = all().some(({ provider }) => provider === 'demo');
    toast.success(
      `Signed in to ${account.email}`,
      hasDemo
        ? { duration: 20_000, action: { label: 'Remove demo mail', onClick: () => void removeDemo() } }
        : undefined,
    );
  }

  /** The Mac app shows sign-in pages in the browser. Coming back from there, the user may be done. */
  async function lookForSignIn(): Promise<void> {
    const waiting = all().filter(({ id }) => engine.syncState(id).needsSignIn);
    const before = engine.accounts;
    await adoptAccounts();
    await Promise.all(waiting.map(({ id }) => engine.sync(id)));
    const done =
      all().find(({ id }) => !before.has(id)) ?? waiting.find(({ id }) => !engine.syncState(id).needsSignIn);
    if (!done) return;
    window.removeEventListener('focus', onFocus);
    welcome(done.id);
    await signInToNext();
  }
  const onFocus = () => void lookForSignIn();

  /** Opens the provider's sign-in page. In a browser that leaves RelayMail, and `finishSignIn` runs afterwards. */
  async function openSignIn(provider: SignInProvider, account?: string): Promise<void> {
    useUi.setState({ signInProblem: null });
    try {
      await platform.mail.signIn(provider, account);
      window.addEventListener('focus', onFocus);
    } catch (error) {
      toast.error(`The sign-in page did not open. ${reasonOf(error)}`);
    }
  }

  /** Goes on with the accounts that `signInToAll` was given, until none is left. */
  async function signInToNext(): Promise<void> {
    const saved = sessionStorage.getItem(QUEUE);
    if (saved === null) return;
    const here = new Set(all().map(({ email }) => email.toLowerCase()));
    const left = QueueSchema.parse(JSON.parse(saved)).filter(({ email }) => !here.has(email));
    const [next, ...later] = left;
    // Each one gets a single try. Somebody who signs in as another person would never get past it otherwise.
    if (later.length > 0) sessionStorage.setItem(QUEUE, JSON.stringify(later));
    else sessionStorage.removeItem(QUEUE);
    if (next && next.provider !== 'imap') await openSignIn(next.provider, next.email);
  }

  function signIn(provider: SignInProvider, accountId?: string): Promise<void> {
    sessionStorage.removeItem(QUEUE);
    return openSignIn(provider, accountId);
  }

  return {
    adoptAccounts,
    signIn,

    /** Opens one sign-in page after the other, each as soon as the one before is done. */
    signInToAll(accounts: readonly OutlookAccount[]) {
      const queue = accounts.filter(({ provider }) => provider !== 'imap');
      sessionStorage.setItem(QUEUE, JSON.stringify(queue));
      return signInToNext();
    },

    /** Saves what the provider knows RelayMail as and goes on to its sign-in page. Throws when that is refused. */
    async setUpSignIn(provider: SignInProvider, client: ClientSettings) {
      await platform.mail.setUpSignIn(provider, client);
      await queries.invalidateQueries({ queryKey: ['mail-host'] });
      await signIn(provider);
    },

    /** Deletes everything that is stored here. The host stays signed in, so its accounts come back. */
    async startOver() {
      await engine.store.clear();
      // The other tabs still show what is gone now.
      restartEverywhere();
    },

    showAccounts: () => useUi.setState({ dialog: 'settings', settingsPage: 'accounts', sidebarOver: false }),

    /** A sign-in in the browser ends by opening RelayMail with the result in the address. */
    async finishSignIn() {
      const params = new URLSearchParams(location.search);
      const id = params.get('signed-in');
      const problem = params.get('sign-in-error');
      if (id === null && problem === null) return;
      history.replaceState(null, '', location.pathname);
      if (id !== null) {
        await adoptAccounts();
        welcome(id);
        return signInToNext();
      }
      sessionStorage.removeItem(QUEUE);
      const signInProblem = describeSignInProblem(problem ?? '');
      useUi.setState({ dialog: 'settings', settingsPage: 'accounts', signInProblem });
    },

    /** Throws with the words of the mail server when it refuses. */
    async addImap(settings: ImapSettings) {
      const account = await platform.mail.addImap(settings);
      await adopt([account]);
      welcome(account.id);
    },

    async removeAccount(account: Account) {
      try {
        // Otherwise the server would stay signed in, and the account would be back after the next start.
        if (account.provider !== 'demo') await platform.mail.remove(account.id);
      } catch (error) {
        toast.error(`${account.email} was not removed. ${reasonOf(error)}`);
        return;
      }
      await forget([account]);
    },
  };
}
