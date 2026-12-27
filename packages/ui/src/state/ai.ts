import {
  AiError,
  DEFAULT_AI_SETTINGS,
  DEFAULT_HOST_POLICY,
  modelFor,
  recipientOf,
  type Actions,
  type AiSettings,
  type AiState,
  type CloudProviderId,
  type MailPrompt,
  type ModelRef,
  type OllamaServer,
  type PullProgress,
  type Replies,
  type RouteId,
  type Summary,
} from '@relaymail/ai-core';
import type { AiHostPolicy, AiKeys } from '@relaymail/platform';
import { useMemo } from 'react';
import { create, type StoreApi, type UseBoundStore } from 'zustand';

/** What the user decided about AI. This is saved, and everything below is gone when the app closes. */
export const useAiSettings = create<AiSettings>()(() => DEFAULT_AI_SETTINGS);

/** What the Ollama server said the last time it was asked. */
export type OllamaStatus =
  | { status: 'unknown' }
  | ({ status: 'connected' } & OllamaServer)
  | { status: 'unreachable'; problem: AiError };

/** A model, and who gets the mail that it works on. Null means that the mail stays with the user. */
export interface Choice {
  ref: ModelRef;
  recipient: string | null;
}

/** A question to the user before somebody gets mail for the first time. */
export interface ConsentRequest extends Choice {
  recipient: string;
  /** What would be sent now. Null when it is about all new mail from now on. */
  prompt: MailPrompt | null;
  answer: (isAllowed: boolean) => void;
}

export interface Download {
  model: string;
  progress: PullProgress;
  stop: () => void;
}

/** Something the user asked about their mail. */
export interface AskedQuestion {
  id: string;
  text: string;
}

export interface AiStatus {
  /** A copy. The host has the original and checks every request against it. */
  policy: AiHostPolicy;
  ollama: OllamaStatus;
  /** Null until the host has answered. */
  keys: AiKeys | null;
  /** What each provider offers for the saved key, as far as it has been asked. */
  cloudModels: Readonly<Partial<Record<CloudProviderId, readonly string[]>>>;
  download: Download | null;
  consent: ConsentRequest | null;
  /** Newest first. */
  questions: readonly AskedQuestion[];
  /** Why the last new message was not sorted, while that happens automatically. */
  sortProblem: AiError | null;
}

export const useAi = create<AiStatus>()(() => ({
  policy: DEFAULT_HOST_POLICY,
  ollama: { status: 'unknown' },
  keys: null,
  cloudModels: {},
  download: null,
  consent: null,
  questions: [],
  sortProblem: null,
}));

const toState = (policy: AiHostPolicy, ollama: OllamaStatus, settings: AiSettings): AiState => ({
  policy,
  settings,
  ollamaModels: ollama.status === 'connected' ? ollama.models : null,
});

/** What the policy decides from, as it is now. */
export function aiState(): AiState {
  const { policy, ollama } = useAi.getState();
  return toState(policy, ollama, useAiSettings.getState());
}

/** The same for a component, which is drawn again when something about it changes. */
export function useAiState(): AiState {
  const policy = useAi((ai) => ai.policy);
  const ollama = useAi((ai) => ai.ollama);
  const settings = useAiSettings();
  return useMemo(() => toState(policy, ollama, settings), [policy, ollama, settings]);
}

/** The model that does a kind of work now, or why there is none. */
export function choiceFor(route: RouteId, state: AiState): Choice | AiError {
  try {
    const ref = modelFor(route, state);
    return { ref, recipient: recipientOf(ref, state) };
  } catch (error) {
    if (error instanceof AiError) return error;
    throw error;
  }
}

export function toAiError(error: unknown): AiError {
  if (error instanceof AiError) return error;
  return new AiError('failed', error instanceof Error ? error.message : null);
}

/** What went wrong, with the words of the provider if there are any. */
export const describeError = ({ message, detail }: AiError) => (detail ? `${message} ${detail}` : message);

/** One text by a model, from the click until the user closes it. */
export interface Job<T> {
  /** Null until one is picked. */
  model: Choice | null;
  /** As far as it is written. If it is still null at the end, no mail had anything to say about it. */
  value: T | null;
  /** What the model was given. */
  prompt: MailPrompt | null;
  isRunning: boolean;
  error: AiError | null;
  stop: () => void;
}

export type JobStore<T> = UseBoundStore<StoreApi<Readonly<Record<string, Job<T>>>>>;

const jobs = <T>(): JobStore<T> => create<Readonly<Record<string, Job<T>>>>()(() => ({}));

/** What a model can write about a conversation. */
export type CardKind = 'summary' | 'actions' | 'replies';

/** These three have the id of a conversation as their key. */
export const useSummaries = jobs<Summary>();
export const useActionLists = jobs<Actions>();
export const useReplies = jobs<Replies>();
/** By the id of a draft. */
export const useWriting = jobs<string>();
/** By the id of a question. */
export const useAnswers = jobs<string>();

/** Stops a job and forgets what it wrote. */
export function closeJob<T>(useJobs: JobStore<T>, key: string): void {
  const { [key]: job, ...others } = useJobs.getState();
  job?.stop();
  useJobs.setState(others, true);
}
