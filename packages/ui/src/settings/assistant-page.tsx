import {
  AiError,
  PROVIDER_NAMES,
  recipientOf,
  RouteIdSchema,
  type ModelRef,
  type RouteId,
} from '@relaymail/ai-core';
import { RouteBadge } from '../ai/badge';
import { LocalOnlySwitch } from '../ai/local-only-switch';
import {
  automaticChoice,
  isSameModel,
  modelName,
  ROUTE_NAMES,
  useFreshModels,
  useModelGroups,
  type ModelOption,
} from '../ai/models';
import { Problem } from '../ai/problem';
import { useRuntime } from '../app/runtime-context';
import { Button } from '../components/ui/button';
import { Select } from '../components/ui/input';
import { Switch } from '../components/ui/switch';
import { choiceFor, describeError, useAi, useAiSettings, useAiState } from '../state/ai';
import { ClaudeSection } from './claude-section';
import { DownloadProgress } from './download-progress';
import { LimitsButton } from './limits-button';
import { SettingsNotice, SettingsRow, SettingsSection } from './settings-parts';

const ROUTE_HINTS: Record<RouteId, string> = {
  triage: 'Files mail under Needs reply, FYI, Newsletters or Receipts. A small, quick model is enough.',
  summary: 'Sums up conversations and finds what is left to do.',
  writing: 'Writes drafts, suggests replies and answers questions. A larger model does this better.',
};

const keyOf = ({ provider, model }: ModelRef) => `${provider}/${model}`;
/** Ollama lists the models that run on its own servers together with the others. */
const optionName = ({ ref, recipient }: ModelOption) =>
  modelName(ref.model) + (ref.provider === 'ollama' && recipient !== null ? ' (Cloud)' : '');

function ModelRow({ route }: { route: RouteId }) {
  const { actions } = useRuntime();
  const state = useAiState();
  const groups = useModelGroups();
  const all = groups.flatMap(({ options }) => options);
  const chosen = state.settings.routes[route];
  const automatic = automaticChoice(route, state);
  const current = choiceFor(route, state);
  const isMissing = chosen !== null && !all.some(({ ref }) => isSameModel(ref, chosen));
  return (
    <SettingsRow label={ROUTE_NAMES[route]} hint={ROUTE_HINTS[route]}>
      <div className="flex items-center gap-1.5">
        <RouteBadge route={route} />
        <Select
          aria-label={`Model for ${ROUTE_NAMES[route]}`}
          className="w-52 min-w-0 [&>select]:truncate"
          value={chosen ? keyOf(chosen) : ''}
          onChange={({ target }) => {
            const option = all.find(({ ref }) => keyOf(ref) === target.value);
            if (option || target.value === '') actions.chooseModel(route, option?.ref ?? null);
          }}
        >
          <option value="">
            Automatic{!(automatic instanceof AiError) && ` (${modelName(automatic.ref.model)})`}
          </option>
          {isMissing && <option value={keyOf(chosen)}>{modelName(chosen.model)} (not available now)</option>}
          {groups.map(({ provider, options }) => (
            <optgroup key={provider} label={PROVIDER_NAMES[provider]}>
              {options.map((option) => (
                <option key={option.ref.model} value={keyOf(option.ref)} disabled={option.isBlocked}>
                  {optionName(option)}
                </option>
              ))}
            </optgroup>
          ))}
        </Select>
        {!(current instanceof AiError) && <LimitsButton model={current.ref} />}
      </div>
    </SettingsRow>
  );
}

/** What keeps some of the work from having a model. Each reason is listed once. */
function SetupProblems() {
  const { actions } = useRuntime();
  const state = useAiState();
  const isKnown = useAi((ai) => ai.ollama.status !== 'unknown');
  if (!isKnown) return null;
  const reasons = new Map<string, { route: RouteId; error: AiError }>();
  for (const route of RouteIdSchema.options) {
    const error = choiceFor(route, state);
    if (error instanceof AiError && !reasons.has(error.code)) reasons.set(error.code, { route, error });
  }
  return [...reasons.values()].map(({ route, error }) => (
    <div key={error.code} className="my-2">
      <Problem error={error} route={route} onRetry={() => void actions.refreshAi()} page="assistant" />
    </div>
  ));
}

function AutomaticSorting() {
  const { actions } = useRuntime();
  const isOn = useAiSettings((settings) => settings.autoTriage !== null);
  const problem = useAi((ai) => ai.sortProblem);
  return (
    <>
      <SettingsRow
        label="Sort new mail automatically"
        hint="The model for sorting reads the start of every new message and files it. Otherwise a few simple rules do that."
      >
        <div className="flex items-center gap-2.5">
          <RouteBadge route="triage" />
          <Switch
            aria-label="Sort new mail automatically"
            checked={isOn}
            onCheckedChange={(next) => void actions.sortAutomatically(next)}
          />
        </div>
      </SettingsRow>
      {isOn && problem && (
        <SettingsNotice isError>New mail is not being sorted. {describeError(problem)}</SettingsNotice>
      )}
    </>
  );
}

/** A small model that only compares texts. */
const EMBEDDER = 'nomic-embed-text:latest';

function MeaningRow() {
  const { actions } = useRuntime();
  const state = useAiState();
  const isDownloading = useAi((ai) => ai.download !== null);
  const chosen = state.settings.embeddingModel;
  const isOwn = (model: string) => recipientOf({ provider: 'ollama', model }, state) === null;
  const installed = (state.ollamaModels ?? [])
    .filter(({ name, embeds }) => embeds && isOwn(name))
    .map(({ name }) => name);
  const isMissing = chosen !== null && !installed.includes(chosen);
  const download = async () => {
    if (await actions.downloadModel(EMBEDDER)) actions.chooseEmbeddingModel(EMBEDDER);
  };
  return (
    <SettingsRow
      label="Find mail by its meaning"
      hint="When you ask about your mail, this also finds messages that say it in other words. It takes a small extra model in Ollama, on your own computer or network."
    >
      {installed.length > 0 || isMissing ? (
        <Select
          aria-label="Find mail by its meaning"
          value={chosen ?? ''}
          onChange={({ target }) => actions.chooseEmbeddingModel(target.value || null)}
        >
          <option value="">Off</option>
          {isMissing && <option value={chosen}>{modelName(chosen)} (not available now)</option>}
          {installed.map((name) => (
            <option key={name} value={name}>
              {modelName(name)}
            </option>
          ))}
        </Select>
      ) : (
        <Button
          variant="outline"
          className="max-sm:h-auto max-sm:max-w-full max-sm:py-1 max-sm:whitespace-normal"
          disabled={isDownloading || state.ollamaModels === null || !isOwn(EMBEDDER)}
          onClick={() => void download()}
        >
          Download {modelName(EMBEDDER)}, 274 MB
        </Button>
      )}
    </SettingsRow>
  );
}

export function AssistantPage() {
  useFreshModels();
  return (
    <>
      <SettingsSection title="Privacy">
        <SettingsRow
          label="Local-Only Mode"
          hint="Blocks every cloud model. The assistant then only uses Ollama on your computer or network."
        >
          <LocalOnlySwitch />
        </SettingsRow>
      </SettingsSection>
      <SettingsSection title="Models">
        <SetupProblems />
        {RouteIdSchema.options.map((route) => (
          <ModelRow key={route} route={route} />
        ))}
      </SettingsSection>
      <SettingsSection title="Mail">
        <AutomaticSorting />
        <MeaningRow />
        <DownloadProgress />
      </SettingsSection>
      <ClaudeSection />
    </>
  );
}
