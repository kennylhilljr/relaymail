import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogle } from '@ai-sdk/google';
import { createOpenAI } from '@ai-sdk/openai';
import type { LanguageModelV4, SharedV4ProviderOptions } from '@ai-sdk/provider';
import type { AiHost } from '@relaymail/platform';
import { APICallError, Output, parsePartialJson, RetryError, streamText, type FinishReason } from 'ai';
import { createOllama } from 'ollama-ai-provider-v2';
import { z } from 'zod';
import type { CloudProviderId } from './catalog';
import { AiError, fromHost, fromStatus } from './errors';
import { CLOUD_APIS } from './host';
import { callOllama, readLines } from './ollama';
import type { Prompt } from './prompts';
import type { ModelRef } from './schemas';

/**
 * The only file that imports the AI SDK, which is large and therefore loaded when the first answer is wanted. Every
 * call to a model goes through `streamAnswer`, because the SDK would otherwise write errors to the console, and
 * those can hold the whole prompt.
 */

export interface AnswerRequest {
  host: AiHost;
  ollamaBaseUrl: string;
  ref: ModelRef;
  prompt: Prompt;
  /** What the answer has to look like. Null stands for plain text. */
  schema: z.ZodType | null;
  /** The context window to ask Ollama for. */
  numCtx: number | null;
  /** The answer has to stick to the mail, so a local model should not get creative. */
  exact: boolean;
  /** How much a cloud model may think before it writes. */
  effort: 'low' | 'medium';
  signal: AbortSignal | undefined;
}

const cloudFetch =
  (host: AiHost, provider: CloudProviderId): typeof fetch =>
  (input, init) =>
    host.fetch(provider, new Request(input).url, init).catch((error: unknown) => {
      throw fromHost(error, provider);
    });

const BodySchema = z
  .string()
  .transform((text): unknown => JSON.parse(text))
  .pipe(z.record(z.string(), z.unknown()));

/**
 * Adds what the provider package has no option for. Without it Ollama drops the beginning of a prompt that is too
 * long, and the rules stand there. The answer is read here as well, since the package skips lines with an error.
 */
const ollamaFetch =
  (host: AiHost): typeof fetch =>
  async (input, init) => {
    const signal = init?.signal ?? undefined;
    const body = { ...BodySchema.parse(init?.body), truncate: false, shift: false };
    const response = await callOllama(host, new Request(input).url, body, signal);
    const lines = readLines(response);
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        const { done, value } = await lines.next().catch((error: unknown) => {
          // An answer that was stopped ends here. If it failed instead, the package would leave an error that nobody
          // handles, because it cancels the stream without waiting for the result.
          if (signal?.aborted) return { done: true, value: undefined } as const;
          throw error;
        });
        if (done) controller.close();
        else controller.enqueue(encoder.encode(`${JSON.stringify(value)}\n`));
      },
      async cancel() {
        await lines.return(undefined);
      },
    });
    return new Response(stream);
  };

/** Returns a model object, never a name. The SDK would send a name to Vercel's gateway. */
function createModel({ host, ollamaBaseUrl, ref: { provider, model } }: AnswerRequest): LanguageModelV4 {
  if (provider === 'ollama') {
    return createOllama({ baseURL: `${ollamaBaseUrl}/api`, fetch: ollamaFetch(host) })(model);
  }
  const { origin } = CLOUD_APIS[provider];
  // The host puts the real key in this place.
  const options = { apiKey: 'added-by-the-host', fetch: cloudFetch(host, provider) };
  if (provider === 'google') return createGoogle({ ...options, baseURL: `${origin}/v1beta` })(model);
  if (provider === 'anthropic') return createAnthropic({ ...options, baseURL: `${origin}/v1` })(model);
  return createOpenAI({ ...options, baseURL: `${origin}/v1` }).responses(model);
}

interface Settings {
  maxOutputTokens?: number;
  maxRetries?: number;
  reasoning?: AnswerRequest['effort'];
  providerOptions: SharedV4ProviderOptions;
}

function settingsFor({ ref, numCtx, exact, effort }: AnswerRequest): Settings {
  if (ref.provider !== 'ollama') {
    return {
      // Thinking counts too.
      maxOutputTokens: 16_000,
      reasoning: effort,
      providerOptions: {
        // For names it doesn't know, the package would ask in an older way that new models refuse.
        anthropic: { structuredOutputMode: 'outputFormat' },
        // OpenAI keeps answers for a month unless told not to. A summary of the thinking needs a verified account.
        openai: { store: false, reasoningSummary: null },
      },
    };
  }
  const options = {
    // Stops a small model that has started to repeat itself.
    num_predict: 4096,
    ...(numCtx !== null && { num_ctx: numCtx }),
    ...(exact && { temperature: 0.2 }),
  };
  return { maxRetries: 0, providerOptions: { ollama: { think: false, options } } };
}

const MessageSchema = z.object({ message: z.string() });

/** Keeps the status and the provider's message. The rest of an SDK error can hold the prompt. */
function toAiError(error: unknown): AiError {
  if (error instanceof AiError) return error;
  if (RetryError.isInstance(error)) return toAiError(error.lastError);
  if (APICallError.isInstance(error)) {
    return error.statusCode === undefined
      ? new AiError('offline')
      : fromStatus(error.statusCode, error.message);
  }
  return fromStatus(null, MessageSchema.safeParse(error).data?.message ?? '');
}

/** Some models write a sentence or a code fence around their JSON. */
const jsonStart = (text: string) => text.slice(Math.max(0, text.indexOf('{')));

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  } catch {
    throw new AiError('bad-output');
  }
}

/**
 * Yields the answer again and again while it grows: the text, or with a schema the part of the object that is there.
 * The last value is the complete one. Throws an `AiError`, or the reason of the signal.
 */
export async function* streamAnswer(request: AnswerRequest): AsyncGenerator<unknown> {
  const { prompt, schema, signal } = request;
  let text = '';
  let reason: FinishReason = 'other';
  try {
    const { stream } = streamText({
      model: createModel(request),
      instructions: prompt.instructions,
      prompt: prompt.prompt,
      ...(schema && { output: Output.object({ schema }) }),
      ...settingsFor(request),
      abortSignal: signal,
      telemetry: { isEnabled: false },
      onError: () => undefined,
      onWarning: () => undefined,
    });
    for await (const part of stream) {
      if (part.type === 'error') throw toAiError(part.error);
      if (part.type === 'finish') reason = part.finishReason;
      if (part.type !== 'text-delta') continue;
      text += part.text;
      yield schema ? (await parsePartialJson(jsonStart(text))).value : text;
    }
  } catch (error) {
    signal?.throwIfAborted();
    throw toAiError(error);
  }
  signal?.throwIfAborted();
  if (reason === 'length') throw new AiError('cut-off');
  if (reason === 'content-filter') throw new AiError('refused');
  if (reason === 'error' || text.trim() === '') throw new AiError('bad-output');
  if (schema) yield parseJson(text);
}
