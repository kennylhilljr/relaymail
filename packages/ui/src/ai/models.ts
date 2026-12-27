import {
  catalogModels,
  CLOUD_PROVIDERS,
  recipientOf,
  type AiState,
  type ModelRef,
  type RouteId,
} from '@relaymail/ai-core';
import type { AiProviderId } from '@relaymail/platform';
import { useEffect } from 'react';
import { useRuntime } from '../app/runtime-context';
import { choiceFor, useAi, useAiState } from '../state/ai';
import { useUi, type SettingsPage } from '../state/ui';

export const ROUTE_NAMES: Record<RouteId, string> = {
  triage: 'Sorting',
  summary: 'Summaries and action items',
  writing: 'Writing and questions',
};

/** Ollama calls the usual version of a model "latest", which tells nobody anything. */
export const modelName = (model: string) => model.replace(/:latest$/, '');

export const isSameModel = (a: ModelRef | null, b: ModelRef | null) =>
  a?.provider === b?.provider && a?.model === b?.model;

/** The model that RelayMail would pick for a kind of work if the user hadn't chosen one. */
export const automaticChoice = (route: RouteId, state: AiState) =>
  choiceFor(route, {
    ...state,
    settings: { ...state.settings, routes: { ...state.settings.routes, [route]: null } },
  });

export const openSettings = (settingsPage: SettingsPage) =>
  useUi.setState({ dialog: 'settings', settingsPage });

export interface ModelOption {
  ref: ModelRef;
  recipient: string | null;
  /** Local-Only Mode is on, and this model would get mail sent away. */
  isBlocked: boolean;
}

export interface ModelGroup {
  provider: AiProviderId;
  options: readonly ModelOption[];
}

/** What the user can choose from: the models that Ollama has, and those of each provider with a key. */
export function useModelGroups(): readonly ModelGroup[] {
  const state = useAiState();
  const saved = useAi((ai) => ai.keys?.saved);
  const cloudModels = useAi((ai) => ai.cloudModels);
  const toGroup = (provider: AiProviderId, models: readonly string[]): ModelGroup => ({
    provider,
    options: models.map((model) => {
      const ref = { provider, model };
      const recipient = recipientOf(ref, state);
      return { ref, recipient, isBlocked: recipient !== null && state.policy.localOnly };
    }),
  });
  const installed = (state.ollamaModels ?? []).filter(({ embeds }) => !embeds).map(({ name }) => name);
  const cloud = CLOUD_PROVIDERS.filter((provider) => saved?.includes(provider));
  return [
    toGroup('ollama', installed),
    ...cloud.map((provider) => toGroup(provider, cloudModels[provider] ?? catalogModels(provider))),
  ].filter(({ options }) => options.length > 0);
}

/** For the settings pages. Ollama may have been started or got another model since the last look. */
export function useFreshModels(): void {
  const { actions } = useRuntime();
  useEffect(() => void actions.refreshAi().then(() => actions.loadCloudModels()), [actions]);
}
