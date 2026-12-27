import { htmlToText, type Account } from '@relaymail/mail-core';
import { useId, useState } from 'react';
import { toast } from 'sonner';
import { useAccounts, useCollection, useSyncState, useWaitingMail } from '../app/queries';
import { useRuntime } from '../app/runtime-context';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { AddAccount } from './add-account';
import { ImapSignIn } from './imap-form';
import { OutlookMove } from './outlook-move';
import { RichTextField } from './rich-text-field';
import { SettingsNotice, SettingsSection } from './settings-parts';

const PROVIDERS: Record<Account['provider'], string> = {
  demo: 'Demo account',
  gmail: 'Gmail',
  microsoft: 'Microsoft',
  imap: 'IMAP',
};

/** Says why an account has no new mail, and lets the user sign in again when that is the reason. */
function SyncProblem({ account }: { account: Account }) {
  const { actions } = useRuntime();
  const { error, needsSignIn } = useSyncState(account.id);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const { id, provider } = account;
  if (error === null) return null;
  return (
    <div className="mb-3">
      <SettingsNotice isError>{error}</SettingsNotice>
      {isFormOpen && <ImapSignIn account={account} onCancel={() => setIsFormOpen(false)} />}
      {needsSignIn && !isFormOpen && provider !== 'demo' && (
        <Button
          size="sm"
          onClick={() => (provider === 'imap' ? setIsFormOpen(true) : void actions.signIn(provider, id))}
        >
          Sign in again
        </Button>
      )}
    </div>
  );
}

function RemoveButton({ account }: { account: Account }) {
  const { actions } = useRuntime();
  const [isAsking, setIsAsking] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  const isLosingMail = useWaitingMail().some(({ draft }) => draft.accountId === account.id);
  const isLosingDrafts = useCollection('drafts').some(({ accountId }) => accountId === account.id);
  // Signing out at the provider can take a moment. The card is gone when it has worked.
  const remove = async () => {
    setIsRemoving(true);
    await actions.removeAccount(account);
    setIsRemoving(false);
  };
  if (!isAsking) {
    return (
      <Button size="sm" variant="destructive" className="ml-auto" onClick={() => setIsAsking(true)}>
        Remove account…
      </Button>
    );
  }
  return (
    <div className="ml-auto flex items-center gap-2">
      <span className="text-xs">
        {account.provider === 'demo' ? 'Delete its mail?' : 'Sign out and delete the copy of its mail here?'}
        {isLosingDrafts && ' Your drafts from this account go too.'}
        {isLosingMail && ' Messages waiting under Scheduled won’t be sent.'}
      </span>
      <Button size="sm" variant="outline" disabled={isRemoving} onClick={() => setIsAsking(false)}>
        Keep it
      </Button>
      <Button size="sm" disabled={isRemoving} onClick={() => void remove()}>
        {account.provider === 'demo' ? 'Delete' : 'Remove'}
      </Button>
    </div>
  );
}

function AccountCard({ account }: { account: Account }) {
  const { engine } = useRuntime();
  const nameId = useId();
  const [name, setName] = useState(account.name);
  const [signature, setSignature] = useState(account.signature);
  const isChanged = name !== account.name || signature !== account.signature;

  const save = async () => {
    // An emptied editor still has a blank paragraph in it.
    const text = htmlToText(signature) === '' && !signature.includes('<img') ? '' : signature;
    await engine.save('accounts', [{ ...account, name: name.trim() || account.name, signature: text }]);
    toast('Account saved');
  };
  return (
    <li className="mb-4 rounded-lg border p-4 last:mb-0">
      <div className="mb-3 flex items-baseline gap-2">
        <h4 className="truncate font-semibold">{account.email}</h4>
        <span className="text-xs text-muted-foreground">{PROVIDERS[account.provider]}</span>
      </div>
      <SyncProblem account={account} />
      <label htmlFor={nameId} className="mb-1 block text-xs font-medium text-muted-foreground">
        Name others see
      </label>
      <Input id={nameId} value={name} onChange={(event) => setName(event.target.value)} className="mb-3" />
      <div className="mb-1 text-xs font-medium text-muted-foreground">Signature</div>
      <RichTextField
        label={`Signature for ${account.email}`}
        placeholder="Goes under every new message"
        html={account.signature}
        onChange={setSignature}
      />
      <div className="mt-3 flex items-center">
        <Button size="sm" disabled={!isChanged} onClick={() => void save()}>
          Save
        </Button>
        <RemoveButton account={account} />
      </div>
    </li>
  );
}

export function AccountsPage() {
  const accounts = useAccounts();
  return (
    <>
      <OutlookMove />
      <AddAccount />
      {accounts.size > 0 && (
        <SettingsSection title="Your accounts">
          <ul className="mt-2">
            {[...accounts.values()].map((account) => (
              <AccountCard key={account.id} account={account} />
            ))}
          </ul>
        </SettingsSection>
      )}
    </>
  );
}
