import type { AiHost } from '@relaymail/platform';
import { estimateTokens, limitsFor } from './budget';
import { AiError } from './errors';
import { embed } from './ollama';
import { blockFor, recipientOf, type AiState, type TaskId, type Trigger } from './policy';
import type { MailPrompt } from './prompts';
import type { Library } from './retrieval';
import type { ModelLimits, ModelRef } from './schemas';
import type { Task } from './tasks';

export interface Ai {
  host: AiHost;
  state: AiState;
}

export interface Answer<T> {
  value: T;
  /** What the model was given. The numbers in an answer stand for its messages. */
  prompt: MailPrompt;
}

export interface RunOptions<T> {
  trigger: Trigger;
  signal?: AbortSignal;
  /** Gets the answer as far as it is written. */
  onProgress?: (answer: Answer<T>) => void;
}

/** What the model may take in, which can't be more than it was made for. */
export function limitsIn(state: AiState, ref: ModelRef): ModelLimits {
  const installed =
    ref.provider === 'ollama' ? state.ollamaModels?.find(({ name }) => name === ref.model) : undefined;
  return limitsFor(state.settings, ref, installed?.contextLength ?? undefined);
}

const EXACT: ReadonlySet<TaskId> = new Set(['triage', 'summarize', 'extract', 'ask']);

/** Asks a model. Everything goes through here, and nothing is sent before the policy has agreed. */
export async function runTask<T>(
  task: Task<T>,
  ref: ModelRef,
  { host, state }: Ai,
  { trigger, signal, onProgress }: RunOptions<T>,
): Promise<Answer<T>> {
  const block = blockFor(task.id, ref, trigger, state);
  if (block) throw new AiError(block);
  const { schema, read } = task.format;
  const limits = limitsIn(state, ref);
  const { streamAnswer } = await import('./stream');

  const attempt = async (prompt: MailPrompt): Promise<Answer<T>> => {
    const answers = streamAnswer({
      host,
      ollamaBaseUrl: state.policy.ollamaBaseUrl,
      ref,
      prompt,
      schema,
      numCtx: limits.numCtx,
      exact: EXACT.has(task.id),
      effort: task.id === 'ask' ? 'medium' : 'low',
      signal,
    });
    let last: unknown;
    for await (last of answers) {
      const soFar = read.safeParse(last);
      if (soFar.success) onProgress?.({ value: soFar.data, prompt });
    }
    const isComplete = schema === null || schema.safeParse(last).success;
    const { data, success } = read.safeParse(last);
    if (!isComplete || !success) throw new AiError('bad-output');
    return { value: data, prompt };
  };

  const prompt = task.write(limits);
  try {
    return await attempt(prompt);
  } catch (error) {
    const isTooLong = error instanceof AiError && error.code === 'too-long';
    if (!isTooLong || prompt.messages.length === 0) throw error;
    // The count of tokens is an estimate, and this text has more of them.
    const half = Math.floor(estimateTokens(prompt.prompt) / 2);
    return attempt(task.write({ ...limits, maxEmailTokens: half }));
  }
}

/** Ranks mail by meaning for `findSources`. This happens to many messages at once, so only a local model may do it. */
export function embedderFor({ host, state }: Ai, signal?: AbortSignal): Library['embed'] {
  const { policy, settings } = state;
  const model = settings.embeddingModel;
  // Only the server can say where a model runs, so one that isn't in its list stays out.
  const isInstalled = state.ollamaModels?.some(({ name }) => name === model) ?? false;
  if (model === null || !isInstalled) return undefined;
  if (recipientOf({ provider: 'ollama', model }, state) !== null) return undefined;
  return (texts) => embed(host, policy.ollamaBaseUrl, model, texts, signal);
}
