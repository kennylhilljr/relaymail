import { AiError, PROVIDER_NAMES, type ModelRef, type RouteId } from '@relaymail/ai-core';
import { ChevronDown, Cpu } from 'lucide-react';
import { Fragment } from 'react';
import { useRuntime } from '../app/runtime-context';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../components/ui/dropdown-menu';
import { choiceFor, useAi, useAiState, type Choice } from '../state/ai';
import { PlaceBadge } from './badge';
import {
  automaticChoice,
  isSameModel,
  modelName,
  openSettings,
  ROUTE_NAMES,
  useModelGroups,
  type ModelOption,
} from './models';

/** How many models of one provider the menu lists. The ones RelayMail knows come first, and Settings has all. */
const MOST = 6;

const OLLAMA_NOTES = {
  unknown: 'Looking for Ollama…',
  unreachable: 'Ollama can’t be reached',
  connected: 'Ollama has no model yet',
};

interface ModelMenuProps {
  route: RouteId;
  /** The model that wrote what is on screen. Without one, the menu shows which model is next. */
  model?: Choice | null;
  /** Runs after the user has chosen another one. */
  onChoose?: () => void;
}

/** Shows which model does the work and where it runs, and switches to another one. */
export function ModelMenu({ route, model, onChoose }: ModelMenuProps) {
  const { actions } = useRuntime();
  const state = useAiState();
  const groups = useModelGroups();
  const { status } = useAi((ai) => ai.ollama);
  const chosen = state.settings.routes[route];
  const next = choiceFor(route, state);
  const shown = model ?? (next instanceof AiError ? null : next);
  const automatic = automaticChoice(route, state);
  const hasOllama = groups.some(({ provider }) => provider === 'ollama');
  const hasBlocked = groups.some(({ options }) => options.some(({ isBlocked }) => isBlocked));

  const look = () => {
    void actions.loadCloudModels();
    if (status !== 'connected') void actions.refreshAi();
  };
  const choose = (ref: ModelRef | null) => {
    actions.chooseModel(route, ref);
    onChoose?.();
  };
  const isListed = ({ ref }: ModelOption, index: number) => index < MOST || isSameModel(ref, chosen);

  return (
    <DropdownMenu onOpenChange={(isOpen) => isOpen && look()}>
      <DropdownMenuTrigger className="relative inline-flex h-7 min-w-0 items-center gap-1.5 rounded-md px-1.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground aria-expanded:bg-accent">
        {shown ? (
          <>
            <span className="sr-only">Model: </span>
            <span className="max-w-44 min-w-0 truncate @max-sm:sr-only">{modelName(shown.ref.model)}</span>
            <PlaceBadge recipient={shown.recipient} />
          </>
        ) : (
          <span className="min-w-0 truncate">No model</span>
        )}
        <ChevronDown className="size-3 shrink-0" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuLabel>{ROUTE_NAMES[route]}</DropdownMenuLabel>
        <DropdownMenuCheckboxItem checked={chosen === null} onSelect={() => choose(null)}>
          Automatic
          {!(automatic instanceof AiError) && (
            <span className="ml-auto min-w-0 truncate text-xs text-muted-foreground">
              {modelName(automatic.ref.model)}
            </span>
          )}
        </DropdownMenuCheckboxItem>
        {groups.map(({ provider, options }) => (
          <Fragment key={provider}>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>{PROVIDER_NAMES[provider]}</DropdownMenuLabel>
            {options.filter(isListed).map(({ ref, recipient, isBlocked }) => (
              <DropdownMenuCheckboxItem
                key={ref.model}
                checked={isSameModel(ref, chosen)}
                disabled={isBlocked}
                onSelect={() => choose(ref)}
              >
                <span className="min-w-0 truncate">{modelName(ref.model)}</span>
                <PlaceBadge recipient={recipient} className="ml-auto" />
              </DropdownMenuCheckboxItem>
            ))}
          </Fragment>
        ))}
        <DropdownMenuSeparator />
        {!hasOllama && <DropdownMenuLabel>{OLLAMA_NOTES[status]}</DropdownMenuLabel>}
        {hasBlocked && <DropdownMenuLabel>Local-Only Mode is on, so cloud models are off</DropdownMenuLabel>}
        <DropdownMenuItem onSelect={() => openSettings('models')}>
          <Cpu /> Set up models…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
