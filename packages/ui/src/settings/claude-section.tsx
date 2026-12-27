import type { ClaudeSetup } from '@relaymail/platform';
import { useQuery } from '@tanstack/react-query';
import { Copy } from 'lucide-react';
import { toast } from 'sonner';
import { PlaceBadge } from '../ai/badge';
import { useRuntime } from '../app/runtime-context';
import { Button } from '../components/ui/button';
import { Switch } from '../components/ui/switch';
import { useAi, useAiSettings } from '../state/ai';
import { SettingsNotice, SettingsRow, SettingsSection } from './settings-parts';

/** For a shell, which would take a space or a quote in a path for something else. */
const quoted = (word: string) => (/^[\w./=:-]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`);

/** What a user has to run in a terminal, once. */
const forClaudeCode = ({ command, args }: ClaudeSetup) =>
  `claude mcp add --scope user relaymail -- ${[command, ...args].map(quoted).join(' ')}`;

const forClaudeDesktop = (setup: ClaudeSetup) =>
  JSON.stringify({ mcpServers: { relaymail: setup } }, null, 2);

function CopyText({ name, hint, text }: { name: string; hint: string; text: string }) {
  const copy = () =>
    navigator.clipboard.writeText(text).then(
      () => toast.success('Copied'),
      () => toast.error('That could not be copied. Select the text and copy it yourself.'),
    );
  return (
    <div className="border-b py-2.5 last:border-0">
      <div className="mb-2 flex items-center gap-x-6">
        <div className="min-w-0 flex-1">
          <div className="font-medium">{name}</div>
          <div className="mt-0.5 text-xs text-pretty text-muted-foreground">{hint}</div>
        </div>
        <Button size="sm" variant="outline" aria-label={`Copy for ${name}`} onClick={() => void copy()}>
          <Copy aria-hidden /> Copy
        </Button>
      </div>
      <code className="block rounded-md bg-muted px-3 py-2 text-xs break-all whitespace-pre-wrap select-text">
        {text}
      </code>
    </div>
  );
}

function Setup() {
  const { platform } = useRuntime();
  const { data, isPending } = useQuery({
    queryKey: ['claude-setup'],
    queryFn: () => platform.claude.setup(),
    // The server may have been away the last time.
    staleTime: 0,
  });
  if (isPending) return null;
  if (data === undefined) {
    return (
      <SettingsNotice isError>
        The RelayMail server can’t be reached. Claude asks it for your mail, so it has to run.
      </SettingsNotice>
    );
  }
  if (data === null) {
    return (
      <SettingsNotice>
        This RelayMail runs on a server. Claude can only be connected to one on its own computer.
      </SettingsNotice>
    );
  }
  return (
    <>
      <CopyText name="Claude Code" hint="Run this once in a terminal." text={forClaudeCode(data)} />
      <CopyText
        name="Claude Desktop"
        hint="In Claude, open Settings > Developer > Edit Config, add this to the file and start Claude again."
        text={forClaudeDesktop(data)}
      />
    </>
  );
}

/** Lets Claude Desktop and Claude Code, which run on the user's own plan, ask RelayMail for mail. */
export function ClaudeSection() {
  const { actions } = useRuntime();
  const localOnly = useAi((ai) => ai.policy.localOnly);
  const isOn = useAiSettings((settings) => settings.claudeConnection);
  return (
    <SettingsSection title="Claude apps">
      <SettingsRow
        label="Let Claude use RelayMail"
        hint="Claude Desktop and Claude Code can then search and read your mail and calendar, on your Claude plan and without a key. What they read goes to Anthropic. They can write drafts, but only you can send them. RelayMail has to be open."
      >
        <div className="flex items-center gap-2.5">
          <PlaceBadge recipient="anthropic" />
          <Switch
            aria-label="Let Claude use RelayMail"
            checked={isOn}
            onCheckedChange={actions.connectClaude}
          />
        </div>
      </SettingsRow>
      {isOn && localOnly && <SettingsNotice>Local-Only Mode is on, so Claude gets nothing.</SettingsNotice>}
      {isOn && !localOnly && <Setup />}
    </SettingsSection>
  );
}
