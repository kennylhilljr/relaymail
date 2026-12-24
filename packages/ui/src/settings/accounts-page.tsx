import { htmlToText, type Account } from '@relaymail/mail-core';
import { useId, useState } from 'react';
import { toast } from 'sonner';
import { useAccounts } from '../app/queries';
import { useRuntime } from '../app/runtime-context';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { RichTextField } from './rich-text-field';

const PROVIDERS: Record<Account['provider'], string> = {
  demo: 'Demo account',
  gmail: 'Gmail',
  microsoft: 'Microsoft',
  imap: 'IMAP',
};

function RemoveButton({ account }: { account: Account }) {
  const { engine } = useRuntime();
  const [isAsking, setIsAsking] = useState(false);
  if (!isAsking) {
    return (
      <Button size="sm" variant="destructive" className="ml-auto" onClick={() => setIsAsking(true)}>
        Remove account…
      </Button>
    );
  }
  return (
    <div className="ml-auto flex items-center gap-2">
      <span className="text-xs">Delete its mail from this computer?</span>
      <Button size="sm" variant="outline" onClick={() => setIsAsking(false)}>
        Keep it
      </Button>
      <Button size="sm" onClick={() => void engine.removeAccount(account.id)}>
        Delete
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
        <h3 className="truncate font-semibold">{account.email}</h3>
        <span className="text-xs text-muted-foreground">{PROVIDERS[account.provider]}</span>
      </div>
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
    <ul>
      {[...accounts.values()].map((account) => (
        <AccountCard key={account.id} account={account} />
      ))}
    </ul>
  );
}
