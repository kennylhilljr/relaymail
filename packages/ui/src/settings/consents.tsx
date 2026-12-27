import type { AiProviderId } from '@relaymail/platform';
import { recipientName } from '../ai/badge';
import { useRuntime } from '../app/runtime-context';
import { Button } from '../components/ui/button';
import { focusAround } from '../lib/focus';
import { formatFull } from '../lib/format';
import { useAiSettings } from '../state/ai';

/** Everybody outside who may get mail through a provider. Without the consent, RelayMail asks again. */
export function Consents({ provider }: { provider: AiProviderId }) {
  const { actions } = useRuntime();
  const consents = useAiSettings((settings) => settings.providers[provider].consents);
  return Object.entries(consents).map(([recipient, time]) => (
    <div key={recipient} className="mt-2 flex items-center gap-3">
      <p className="min-w-0 flex-1 text-xs text-pretty text-muted-foreground">
        {recipientName(recipient)} may get mail when you ask for something. You agreed on {formatFull(time)}.
      </p>
      <Button
        size="sm"
        variant="outline"
        aria-label={`Withdraw the consent for ${recipientName(recipient)}`}
        onClick={({ currentTarget }) => {
          focusAround(currentTarget);
          actions.withdrawConsent(provider, recipient);
        }}
      >
        Withdraw
      </Button>
    </div>
  ));
}
