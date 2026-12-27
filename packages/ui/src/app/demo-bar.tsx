import { Button } from '../components/ui/button';
import { useUi } from '../state/ui';
import { useAccounts } from './queries';

/** Says that this mail is made up, and leads to the real one. Gone with the first account of the user's own. */
export function DemoBar() {
  const accounts = [...useAccounts().values()];
  if (accounts.length === 0 || accounts.some(({ provider }) => provider !== 'demo')) return null;
  return (
    <div className="flex shrink-0 items-center gap-3 border-b bg-muted px-3 py-1.5">
      <p className="min-w-0 flex-1">This is demo mail. Connect an account to see your own.</p>
      <Button size="sm" onClick={() => useUi.setState({ dialog: 'settings', settingsPage: 'accounts' })}>
        Connect your mail
      </Button>
    </div>
  );
}
