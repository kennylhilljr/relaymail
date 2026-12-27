import { findPreset, type Account } from '@relaymail/mail-core';
import type { ImapServers, MailServer } from '@relaymail/platform';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useRuntime } from '../app/runtime-context';
import { Field } from '../components/field';
import { Button } from '../components/ui/button';
import { Input, Select } from '../components/ui/input';
import { cn } from '../lib/cn';

const ENCRYPTION: readonly { value: MailServer['security']; label: string }[] = [
  { value: 'tls', label: 'TLS' },
  { value: 'starttls', label: 'STARTTLS' },
  { value: 'none', label: 'None' },
];

function serversFor(email: string): ImapServers {
  const preset = findPreset(email);
  return {
    username: email,
    imap: preset?.imap ?? { host: '', port: 993, security: 'tls' },
    smtp: preset?.smtp ?? { host: '', port: 465, security: 'tls' },
  };
}

function ServerFields({
  title,
  server,
  onChange,
}: {
  title: string;
  server: MailServer;
  onChange: (server: MailServer) => void;
}) {
  const change = (patch: Partial<MailServer>) => onChange({ ...server, ...patch });
  return (
    <fieldset>
      <legend className="mb-1.5 font-medium">{title}</legend>
      <div className="grid grid-cols-[1fr_5rem_8rem] gap-3">
        <Field label="Server">
          <Input
            required
            spellCheck={false}
            value={server.host}
            onChange={({ target }) => change({ host: target.value.trim() })}
          />
        </Field>
        <Field label="Port">
          <Input
            required
            type="number"
            min={1}
            max={65535}
            value={server.port || ''}
            onChange={({ target }) => change({ port: target.valueAsNumber || 0 })}
          />
        </Field>
        <Field label="Encryption">
          <Select
            className="w-full"
            value={server.security}
            onChange={({ target }) => change({ security: ENCRYPTION[target.selectedIndex]?.value ?? 'tls' })}
          >
            {ENCRYPTION.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
    </fieldset>
  );
}

interface ImapFormProps {
  /** Signs in to this account again instead of adding one. */
  account?: Account;
  /** The address, when it is known already. */
  email?: string;
  /** The servers of that account or address. */
  known?: ImapServers | null;
  onCancel: () => void;
}

/** Adds an account with a password. The server signs in once before it saves anything. */
export function ImapForm({ account, email: givenEmail, known = null, onCancel }: ImapFormProps) {
  const { actions } = useRuntime();
  const [name, setName] = useState(account?.name ?? '');
  const [email, setEmail] = useState(account?.email ?? givenEmail ?? '');
  const [password, setPassword] = useState('');
  // Follows `email` when the user leaves the field. With every letter, the form would keep changing its shape.
  const [address, setAddress] = useState(email);
  // Until the user changes something by hand, the servers follow from the address.
  const [ownServers, setOwnServers] = useState(known);
  // Null until somebody decides. Then a guess is shown, because it has to be checked, and known settings aren't.
  const [isOpened, setIsOpened] = useState(known ? false : null);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const preset = findPreset(address);
  const servers = ownServers ?? serversFor(address);
  const showServers = isOpened ?? (address !== '' && !preset?.provider);
  const changeServers = (patch: Partial<ImapServers>) => {
    setOwnServers({ ...servers, ...patch });
    setIsOpened(true);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (isBusy) return;
    const target = ownServers ?? serversFor(email);
    if (target.imap.host === '') {
      setAddress(email);
      return;
    }
    setIsBusy(true);
    setError(null);
    try {
      // Google shows app passwords in groups of four, but the spaces don't belong to them.
      const isGmail = target.imap.host === 'imap.gmail.com';
      const typed = isGmail ? password.replaceAll(/\s/g, '') : password;
      await actions.addImap({ name: name.trim(), email, password: typed, ...target });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'That did not work.');
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <form
      aria-label={account ? `Sign in to ${account.email}` : 'Add an account'}
      className="mt-3 space-y-3 rounded-lg border bg-background p-4"
      onSubmit={(event) => void submit(event)}
    >
      <div className="grid grid-cols-2 gap-3">
        {!account && (
          <>
            <Field label="Your name">
              <Input
                autoFocus
                required
                autoComplete="name"
                value={name}
                onChange={({ target }) => setName(target.value)}
              />
            </Field>
            <Field label="Email address">
              <Input
                required
                type="email"
                autoComplete="email"
                value={email}
                onChange={({ target }) => setEmail(target.value)}
                onBlur={() => setAddress(email)}
              />
            </Field>
          </>
        )}
        <Field label="Password">
          <Input
            autoFocus={account !== undefined}
            required
            type="password"
            autoComplete="off"
            value={password}
            onChange={({ target }) => setPassword(target.value)}
          />
        </Field>
      </div>
      {preset && <p className="text-xs text-pretty text-muted-foreground">{preset.hint}</p>}
      <button
        type="button"
        aria-expanded={showServers}
        onClick={() => setIsOpened(!showServers)}
        className="flex h-6 items-center gap-1 rounded-md text-xs font-medium text-muted-foreground hover:text-foreground"
      >
        <ChevronRight className={cn('size-3 transition-transform', showServers && 'rotate-90')} aria-hidden />
        Server settings
      </button>
      {showServers && (
        <>
          <Field label="User name">
            <Input
              required
              spellCheck={false}
              value={servers.username}
              onChange={({ target }) => changeServers({ username: target.value })}
            />
          </Field>
          <ServerFields
            title="Incoming mail (IMAP)"
            server={servers.imap}
            onChange={(imap) => changeServers({ imap })}
          />
          <ServerFields
            title="Outgoing mail (SMTP)"
            server={servers.smtp}
            onChange={(smtp) => changeServers({ smtp })}
          />
        </>
      )}
      {error && (
        <p role="alert" className="text-pretty text-destructive">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={preset?.signInOnly}>
          {isBusy ? 'Signing in…' : account ? 'Sign in' : 'Add account'}
        </Button>
        <Button variant="outline" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** The same form for an account whose password no longer works, with the servers it already had. */
export function ImapSignIn({ account, onCancel }: { account: Account; onCancel: () => void }) {
  const { platform } = useRuntime();
  const { data, isPending } = useQuery({
    queryKey: ['mail-host', 'accounts'],
    queryFn: () => platform.mail.accounts(),
    staleTime: 0,
  });
  if (isPending) return null;
  const known = data?.find(({ id }) => id === account.id)?.servers ?? null;
  return <ImapForm account={account} known={known} onCancel={onCancel} />;
}
