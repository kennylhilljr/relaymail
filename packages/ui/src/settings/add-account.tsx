import type { MailHostStatus, SignInProvider } from '@relaymail/platform';
import { useState } from 'react';
import { useMailHost } from '../app/queries';
import { useRuntime } from '../app/runtime-context';
import { Button } from '../components/ui/button';
import { useUi } from '../state/ui';
import { ImapForm } from './imap-form';
import { SettingsNotice, SettingsRow, SettingsSection } from './settings-parts';

const SIGN_INS: readonly { provider: SignInProvider; label: string; company: string }[] = [
  { provider: 'gmail', label: 'Gmail', company: 'Google' },
  { provider: 'microsoft', label: 'Outlook and Microsoft 365', company: 'Microsoft' },
];

const HOST_PROBLEMS: Record<NonNullable<MailHostStatus['problem']>, string> = {
  offline:
    'The RelayMail server can’t be reached. It signs in to your accounts and keeps the passwords, so it has to run before you can add one. The Mac app starts it by itself: quit RelayMail and open it again. For the browser, run pnpm start.',
  locked:
    'The RelayMail server asks for its access password, which the Mac app can’t enter yet. Open RelayMail in your browser, or start the server without RELAYMAIL_ACCESS_PASSWORD.',
  'no-storage':
    'The RelayMail server has no master key, so it has no safe place for passwords. Set RELAYMAIL_MASTER_KEY as described in docs/accounts.md, then start it again.',
};

export function AddAccount() {
  const { actions } = useRuntime();
  const status = useMailHost();
  const signInProblem = useUi((ui) => ui.signInProblem);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const isReady = status?.problem === null;

  return (
    <SettingsSection title="Add an account">
      {signInProblem && <SettingsNotice isError>{signInProblem}</SettingsNotice>}
      {status?.problem && <SettingsNotice>{HOST_PROBLEMS[status.problem]}</SettingsNotice>}
      {SIGN_INS.map(({ provider, label, company }) => {
        const isOffered = status?.signIns.includes(provider) ?? false;
        return (
          <SettingsRow
            key={provider}
            label={label}
            hint={
              isReady && !isOffered
                ? `The RelayMail server needs a client ID from ${company} first. docs/accounts.md shows how to get one.${provider === 'gmail' ? ' Or choose “Another provider” below and use a Gmail app password.' : ''}`
                : `You sign in on a page from ${company}. RelayMail never sees your password.`
            }
          >
            <Button
              variant="outline"
              aria-label={`Sign in with ${company}`}
              disabled={!isReady || !isOffered}
              onClick={() => void actions.signIn(provider)}
            >
              Sign in
            </Button>
          </SettingsRow>
        );
      })}
      <SettingsRow
        label="Another provider"
        hint="iCloud, Yahoo, Fastmail and everyone else with IMAP. The RelayMail server keeps the password, encrypted."
      >
        <Button
          variant="outline"
          aria-expanded={isFormOpen}
          disabled={!isReady}
          onClick={() => setIsFormOpen(!isFormOpen)}
        >
          Set up
        </Button>
      </SettingsRow>
      {isFormOpen && <ImapForm onCancel={() => setIsFormOpen(false)} />}
    </SettingsSection>
  );
}
