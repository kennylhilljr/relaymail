import type { MailHostStatus, SignInProvider } from '@relaymail/platform';
import { Fragment, useState } from 'react';
import { useMailHost } from '../app/queries';
import { useRuntime } from '../app/runtime-context';
import { Button } from '../components/ui/button';
import { useUi } from '../state/ui';
import { ImapForm } from './imap-form';
import { SettingsNotice, SettingsRow, SettingsSection } from './settings-parts';
import { SignInSetup } from './sign-in-setup';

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
  const [opened, setOpened] = useState<SignInProvider | 'imap' | null>(null);
  const toggle = (form: SignInProvider | 'imap') => setOpened(opened === form ? null : form);
  const isReady = status?.problem === null;

  return (
    <SettingsSection title="Add an account">
      {signInProblem && <SettingsNotice isError>{signInProblem}</SettingsNotice>}
      {status?.problem && <SettingsNotice>{HOST_PROBLEMS[status.problem]}</SettingsNotice>}
      {SIGN_INS.map(({ provider, label, company }) => {
        const isOffered = status?.signIns.includes(provider) ?? false;
        const hint = isOffered
          ? `You sign in on a page from ${company}. To add another account, sign in again and choose that one.`
          : provider === 'gmail'
            ? 'Quickest with an app password, one per address. Google’s own sign-in page has to be set up once.'
            : 'Microsoft’s sign-in page has to be set up once. After that, you can add any number of accounts.';
        return (
          <Fragment key={provider}>
            <SettingsRow label={label} hint={hint}>
              <div className="flex gap-2">
                {provider === 'gmail' && !isOffered && (
                  <Button variant="outline" disabled={!isReady} onClick={() => setOpened('imap')}>
                    Use an app password
                  </Button>
                )}
                <Button
                  variant={isOffered ? 'ghost' : 'outline'}
                  aria-label={isOffered ? `Change setup for ${company}` : `Set up sign-in with ${company}`}
                  aria-expanded={opened === provider}
                  disabled={!isReady}
                  onClick={() => toggle(provider)}
                >
                  {isOffered ? 'Change setup' : 'Set up sign-in'}
                </Button>
                {isOffered && (
                  <Button
                    variant="outline"
                    aria-label={`Sign in with ${company}`}
                    disabled={!isReady}
                    onClick={() => void actions.signIn(provider)}
                  >
                    Sign in
                  </Button>
                )}
              </div>
            </SettingsRow>
            {opened === provider && (
              <SignInSetup
                provider={provider}
                company={company}
                callbackUrl={status?.callbackUrl ?? 'http://localhost:7993'}
                onClose={() => setOpened(null)}
              />
            )}
          </Fragment>
        );
      })}
      <SettingsRow
        label="Another provider"
        hint="iCloud, Yahoo, Fastmail and everyone else with IMAP. The RelayMail server keeps the password, encrypted."
      >
        <Button
          variant="outline"
          aria-expanded={opened === 'imap'}
          disabled={!isReady}
          onClick={() => toggle('imap')}
        >
          Set up
        </Button>
      </SettingsRow>
      {opened === 'imap' && <ImapForm onCancel={() => setOpened(null)} />}
    </SettingsSection>
  );
}
