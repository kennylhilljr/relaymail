import type { AiHostPolicy } from '@relaymail/platform';
import { AiError } from './errors';
import { isCloudName, isPrivateHost } from './host';
import type { OllamaModel } from './ollama';
import type { AiSettings, ModelRef, RouteId } from './schemas';

export type TaskId = 'triage' | 'summarize' | 'extract' | 'suggest' | 'draft' | 'rewrite' | 'ask';

/** Which of the three routes in Settings a task uses. */
export const ROUTE_OF: Record<TaskId, RouteId> = {
  triage: 'triage',
  summarize: 'summary',
  extract: 'summary',
  suggest: 'writing',
  draft: 'writing',
  rewrite: 'writing',
  ask: 'writing',
};

export interface AiState {
  policy: AiHostPolicy;
  settings: AiSettings;
  /** What the Ollama server has, or null while it can't be reached. */
  ollamaModels: readonly OllamaModel[] | null;
}

/**
 * Who would get the mail: a provider, or the host that runs the Ollama model. Null means that it stays on the user's
 * own machine or network. Consent is kept per recipient.
 */
export function recipientOf(ref: ModelRef, { policy, ollamaModels }: AiState): string | null {
  if (ref.provider !== 'ollama') return ref.provider;
  const remoteHost = ollamaModels?.find(({ name }) => name === ref.model)?.remoteHost;
  if (remoteHost) return remoteHost;
  if (isCloudName(ref.model)) return 'ollama.com';
  const { hostname } = new URL(policy.ollamaBaseUrl);
  return isPrivateHost(hostname) ? null : hostname;
}

/** The user clicked something, or an automation started on its own. */
export type Trigger = 'user' | 'automation';

export type Block = 'local-only' | 'automation-off' | 'needs-consent';

/** Stands for "no recipient" where the opt-in for sorting is stored. */
export const LOCAL = 'local';

/** The only place that decides whether a task may send mail to a model. Null means that it may. */
export function blockFor(task: TaskId, ref: ModelRef, trigger: Trigger, state: AiState): Block | null {
  const { policy, settings } = state;
  const recipient = recipientOf(ref, state);
  if (recipient !== null && policy.localOnly) return 'local-only';
  // Choosing another model later must not carry the opt-in over to somebody else.
  const optedIn = task === 'triage' && settings.autoTriage === (recipient ?? LOCAL);
  if (trigger === 'automation' && !optedIn) return 'automation-off';
  const hasConsent = recipient === null || recipient in settings.providers[ref.provider].consents;
  return hasConsent ? null : 'needs-consent';
}

/** Whether Claude's own apps get an answer. The user switches that on, and Local-Only Mode stands above it. */
export function isClaudeAllowed({ policy, settings }: Pick<AiState, 'policy' | 'settings'>): boolean {
  return settings.claudeConnection && !policy.localOnly;
}

/**
 * The model for a kind of work. Without a choice it is an installed one, and one that keeps mail with the user comes
 * first. Local-Only Mode uses that as well when the choice would send mail away.
 */
export function modelFor(route: RouteId, state: AiState): ModelRef {
  const chosen = state.settings.routes[route];
  const isOpen = (ref: ModelRef) => !state.policy.localOnly || recipientOf(ref, state) === null;
  if (chosen && chosen.provider !== 'ollama' && isOpen(chosen)) return chosen;

  if (!state.ollamaModels) throw new AiError('ollama-unreachable');
  const installed = state.ollamaModels
    .filter(({ embeds }) => !embeds)
    .map(({ name }): ModelRef => ({ provider: 'ollama', model: name }));
  if (chosen?.provider === 'ollama' && isOpen(chosen)) {
    if (installed.some(({ model }) => model === chosen.model)) return chosen;
    throw new AiError('model-missing');
  }
  const model = installed.find((ref) => recipientOf(ref, state) === null) ?? installed.find(isOpen);
  if (!model) throw new AiError('no-model');
  return model;
}
