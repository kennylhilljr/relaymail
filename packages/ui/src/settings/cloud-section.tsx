import { CLOUD_PROVIDERS, PROVIDER_NAMES, type CloudProviderId } from '@relaymail/ai-core';
import type { AiKeys, Platform } from '@relaymail/platform';
import { ExternalLink } from 'lucide-react';
import { PlaceBadge } from '../ai/badge';
import { openSettings } from '../ai/models';
import { useRuntime } from '../app/runtime-context';
import { Button } from '../components/ui/button';
import { useAi } from '../state/ai';
import { Consents } from './consents';
import { KeySetting } from './key-setting';
import { SettingsNotice, SettingsSection } from './settings-parts';

/** Where people get a key for each of them. */
const KEY_PAGES: Record<CloudProviderId, string> = {
  google: 'https://aistudio.google.com/apikey',
  anthropic: 'https://platform.claude.com/settings/keys',
  openai: 'https://platform.openai.com/api-keys',
};

const SERVER_PROBLEMS: Record<NonNullable<AiKeys['problem']>, string> = {
  offline:
    'The RelayMail server can’t be reached. It keeps the keys and talks to these providers, so it has to run before you can use one.',
  locked: 'The RelayMail server asks for its access password. Reload this page to enter it.',
  'no-storage':
    'The RelayMail server has no master key, so it has no safe place for keys. Set RELAYMAIL_MASTER_KEY as described in docs/accounts.md, then start it again.',
};

function problemText(problem: AiKeys['problem'], kind: Platform['kind']): string | null {
  if (problem === null) return null;
  if (kind === 'web') return SERVER_PROBLEMS[problem];
  return 'The Keychain didn’t let RelayMail in, so keys can’t be saved or used now.';
}

function Provider({ provider }: { provider: CloudProviderId }) {
  const { platform } = useRuntime();
  const isOff = useAi((ai) => ai.policy.localOnly);
  const name = PROVIDER_NAMES[provider];
  return (
    <li className="mb-3 rounded-lg border p-4 last:mb-0">
      <div className="mb-2.5 flex flex-wrap items-center gap-x-2">
        <h4 className="font-semibold">{name}</h4>
        <PlaceBadge recipient={provider} />
        <Button
          size="sm"
          variant="link"
          className="-mr-2.5 ml-auto"
          aria-label={`Get a key for ${name}`}
          onClick={() => void platform.openExternal(KEY_PAGES[provider])}
        >
          Get a key <ExternalLink className="size-3.5" aria-hidden />
        </Button>
      </div>
      <KeySetting provider={provider} name={`Key for ${name}`} isOff={isOff} />
      <Consents provider={provider} />
    </li>
  );
}

/** Gemini, Claude and GPT. Each one needs a key of the user, and nothing here is needed for local models. */
export function CloudSection() {
  const { platform } = useRuntime();
  const localOnly = useAi((ai) => ai.policy.localOnly);
  const problem = useAi((ai) => problemText(ai.keys?.problem ?? null, platform.kind));
  return (
    <SettingsSection title="Cloud models">
      <p className="mb-3 text-pretty text-muted-foreground">
        With a key of your own, the assistant can also use these.{' '}
        {platform.kind === 'macos' ? 'Your Keychain' : 'The RelayMail server'} keeps the key, and RelayMail
        asks you before a provider gets mail for the first time. Under{' '}
        <button type="button" className="text-link hover:underline" onClick={() => openSettings('assistant')}>
          Assistant
        </button>{' '}
        you pick the model for each kind of work.
      </p>
      {localOnly && <SettingsNotice>Local-Only Mode is on, so none of these gets anything.</SettingsNotice>}
      {problem !== null && <SettingsNotice>{problem}</SettingsNotice>}
      <ul>
        {CLOUD_PROVIDERS.map((provider) => (
          <Provider key={provider} provider={provider} />
        ))}
      </ul>
    </SettingsSection>
  );
}
