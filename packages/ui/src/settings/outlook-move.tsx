import { findPreset } from '@relaymail/mail-core';
import type { ImapServers, OutlookAccount } from '@relaymail/platform';
import { useQuery } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import { useState } from 'react';
import { useMailHost, useMyEmails } from '../app/queries';
import { useRuntime } from '../app/runtime-context';
import { Button } from '../components/ui/button';
import { ImapForm } from './imap-form';
import { SettingsNotice, SettingsRow, SettingsSection } from './settings-parts';

const NAMES: Record<OutlookAccount['provider'], string> = {
  gmail: 'Google',
  microsoft: 'Microsoft',
  imap: 'IMAP',
};

/** Google runs the mail of many addresses that don't end in gmail.com. */
function serversOf({ email, provider }: OutlookAccount): ImapServers | null {
  const preset = provider === 'gmail' ? findPreset('any@gmail.com') : null;
  return preset && { username: email, imap: preset.imap, smtp: preset.smtp };
}

function AccountList({ accounts }: { accounts: readonly OutlookAccount[] }) {
  const { actions } = useRuntime();
  const here = useMyEmails();
  const signIns = useMailHost()?.signIns ?? [];
  const [opened, setOpened] = useState<string | null>(null);

  const missing = accounts.filter(({ email }) => !here.has(email));
  const canSignIn = ({ provider }: OutlookAccount) => provider !== 'imap' && signIns.includes(provider);
  const ready = missing.filter(canSignIn);
  const notSetUp = (['gmail', 'microsoft'] as const).filter(
    (provider) => !signIns.includes(provider) && missing.some((account) => account.provider === provider),
  );

  if (accounts.length === 0) return <SettingsNotice>Outlook has no accounts.</SettingsNotice>;
  return (
    <>
      {missing.length === 0 && <SettingsNotice>All accounts from Outlook are in RelayMail.</SettingsNotice>}
      {notSetUp.length > 0 && (
        <SettingsNotice>
          Set up the sign-in with {notSetUp.map((provider) => NAMES[provider]).join(' and ')} below, once.
          After that, RelayMail can take you through all of these accounts.
        </SettingsNotice>
      )}
      {ready.length > 0 && (
        <SettingsRow
          label={
            ready.length === 1 ? 'One account can sign in now' : `${ready.length} accounts can sign in now`
          }
          hint="The sign-in pages open one after the other, each with the right address."
        >
          <Button onClick={() => void actions.signInToAll(ready)}>Sign in to all</Button>
        </SettingsRow>
      )}
      <ul aria-label="Accounts in Outlook">
        {accounts.map((account) => {
          const { email, provider } = account;
          const isHere = here.has(email);
          const takesPassword = !isHere && !canSignIn(account) && provider !== 'microsoft';
          return (
            <li key={email} className="border-b py-1.5 last:border-0">
              <div className="flex min-h-7 items-center gap-3">
                <span className="min-w-0 flex-1 truncate">{email}</span>
                <span className="text-xs text-muted-foreground">{NAMES[provider]}</span>
                {isHere && (
                  <span className="flex items-center gap-1 text-xs">
                    <Check className="size-3.5" aria-hidden /> Added
                  </span>
                )}
                {takesPassword && (
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={`Enter the password for ${email}`}
                    aria-expanded={opened === email}
                    onClick={() => setOpened(opened === email ? null : email)}
                  >
                    {provider === 'gmail' ? 'Use an app password' : 'Enter password'}
                  </Button>
                )}
              </div>
              {takesPassword && opened === email && (
                <ImapForm email={email} known={serversOf(account)} onCancel={() => setOpened(null)} />
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** Brings the accounts of the Outlook on this Mac over. Nothing is read before the user asks for it. */
export function OutlookMove() {
  const { platform } = useRuntime();
  const status = useMailHost();
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ['outlook-accounts'],
    queryFn: () => platform.mail.outlookAccounts(),
    enabled: false,
    retry: false,
  });
  if (!status?.hasOutlook || status.problem) return null;
  return (
    <SettingsSection title="Move from Outlook">
      <SettingsRow
        label="Bring over your accounts"
        hint="RelayMail looks up which accounts Outlook on this Mac has. Outlook keeps its passwords and sign-ins to itself, so you sign in to each account once more."
      >
        <Button variant="outline" disabled={isFetching} onClick={() => void refetch()}>
          {isFetching ? 'Looking…' : 'Find accounts'}
        </Button>
      </SettingsRow>
      {error && <SettingsNotice isError>{error.message}</SettingsNotice>}
      {data && <AccountList accounts={data} />}
    </SettingsSection>
  );
}
