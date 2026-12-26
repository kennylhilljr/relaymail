import type { AiError, AiErrorCode, RouteId } from '@relaymail/ai-core';
import { TriangleAlert } from 'lucide-react';
import { useRuntime } from '../app/runtime-context';
import { Button } from '../components/ui/button';
import { focusAround } from '../lib/focus';
import { describeError, useAiSettings } from '../state/ai';
import type { SettingsPage } from '../state/ui';
import { modelName, openSettings } from './models';

/** Where the user can do something about a problem. Any other may be gone with the next try. */
const REMEDIES: Partial<Record<AiErrorCode, { page: SettingsPage; label: string }>> = {
  'ollama-unreachable': { page: 'models', label: 'Set up Ollama' },
  'no-model': { page: 'models', label: 'Get a model' },
  'model-missing': { page: 'assistant', label: 'Choose a model' },
  'no-key': { page: 'models', label: 'Add a key' },
  'key-rejected': { page: 'models', label: 'Check the key' },
  'too-long': { page: 'models', label: 'Change the limits' },
};

interface ProblemProps {
  error: AiError;
  route: RouteId;
  onRetry: () => void;
  /** The settings page that shows it, which needs no button that leads there. */
  page?: SettingsPage;
}

/** Why a model gave no answer, with what helps. */
export function Problem({ error, route, onRetry, page }: ProblemProps) {
  const { actions } = useRuntime();
  const chosen = useAiSettings((settings) => settings.routes[route]);
  const remedy = REMEDIES[error.code];
  // Somebody has deleted it, or the address now belongs to another server.
  const missing = error.code === 'model-missing' && chosen?.provider === 'ollama' ? chosen.model : null;
  return (
    <div role="alert" className="rounded-md bg-destructive/8 px-3 py-2">
      <p className="flex items-start gap-2 text-pretty wrap-anywhere text-destructive">
        <TriangleAlert className="mt-px size-4 shrink-0" aria-hidden />
        {describeError(error)}
      </p>
      <div className="mt-2 flex flex-wrap gap-1.5 pl-6">
        {missing !== null && (
          <Button
            size="sm"
            onClick={() => {
              openSettings('models');
              void actions.downloadModel(missing);
            }}
          >
            Download {modelName(missing)}
          </Button>
        )}
        {remedy && remedy.page !== page && (
          <Button size="sm" variant="outline" onClick={() => openSettings(remedy.page)}>
            {remedy.label}
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          onClick={({ currentTarget }) => {
            focusAround(currentTarget);
            onRetry();
          }}
        >
          Try again
        </Button>
      </div>
    </div>
  );
}
