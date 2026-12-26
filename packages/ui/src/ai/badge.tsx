import { AiError, PROVIDER_NAMES, type RouteId } from '@relaymail/ai-core';
import { Cloud, HardDrive } from 'lucide-react';
import { cn } from '../lib/cn';
import { choiceFor, useAiState } from '../state/ai';

const NAMES: Partial<Record<string, string>> = PROVIDER_NAMES;

/** Who gets mail, by name. An Ollama server somewhere else only has the name of its host. */
export const recipientName = (recipient: string) => NAMES[recipient] ?? recipient;

interface PlaceBadgeProps {
  /** Null when mail stays on the user's own computer or network. */
  recipient: string | null;
  className?: string;
}

/** Says where a model runs. It stands next to every model in use. */
export function PlaceBadge({ recipient, className }: PlaceBadgeProps) {
  const Icon = recipient === null ? HardDrive : Cloud;
  return (
    <span
      title={
        recipient === null
          ? 'Your mail stays on your computer or network'
          : `Your mail goes to ${recipientName(recipient)}`
      }
      className={cn(
        'inline-flex h-4.5 shrink-0 items-center gap-1 rounded-[5px] border border-current/35 px-1.5 text-[11px] font-medium',
        recipient === null ? 'text-local' : 'text-cloud',
        className,
      )}
    >
      <Icon className="size-3 text-current" aria-hidden />
      {recipient === null ? 'Local' : 'Cloud'}
    </span>
  );
}

/** The same for the model that a kind of work would go to now. */
export function RouteBadge({ route }: { route: RouteId }) {
  const choice = choiceFor(route, useAiState());
  return choice instanceof AiError ? null : <PlaceBadge recipient={choice.recipient} />;
}
