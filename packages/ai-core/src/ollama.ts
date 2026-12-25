import type { AiHost } from '@relaymail/platform';
import { z } from 'zod';
import { AiError, fromHost, fromStatus } from './errors';
import { isCloudName } from './host';

export interface OllamaModel {
  name: string;
  /** Bytes on disk. */
  size: number;
  /** As Ollama writes it, for example "14.8B". */
  parameters: string | null;
  contextLength: number | null;
  /** The host that runs the model when that isn't the server itself, for example "ollama.com". */
  remoteHost: string | null;
  /** Turns text into vectors and can't write. */
  embeds: boolean;
}

export interface OllamaServer {
  version: string;
  models: OllamaModel[];
}

const VersionSchema = z.object({ version: z.string() });
const TagSchema = z.object({
  name: z.string(),
  size: z.number(),
  remote_host: z.string().optional(),
  capabilities: z.array(z.string()).optional(),
  details: z.object({
    family: z.string().default(''),
    parameter_size: z.string().default(''),
    context_length: z.number().optional(),
  }),
});
const TagsSchema = z.object({ models: z.array(TagSchema).nullable() });
const ProgressSchema = z.object({
  status: z.string(),
  digest: z.string().optional(),
  total: z.number().optional(),
  completed: z.number().default(0),
});
const FailureSchema = z.object({ error: z.string() });

function toModel({ name, size, remote_host, capabilities, details }: z.infer<typeof TagSchema>): OllamaModel {
  // Older servers don't list capabilities.
  const abilities = capabilities ?? [details.family.includes('bert') ? 'embedding' : 'completion'];
  const remote = remote_host && URL.canParse(remote_host) ? new URL(remote_host).hostname : remote_host;
  return {
    name,
    size,
    parameters: details.parameter_size || null,
    contextLength: details.context_length ?? null,
    remoteHost: remote || (isCloudName(name) ? 'ollama.com' : null),
    embeds: !abilities.includes('completion'),
  };
}

/** Sends one request to Ollama. Whatever goes wrong comes out as an `AiError`, except an abort. */
export async function callOllama(
  host: AiHost,
  url: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<Response> {
  const init: RequestInit = body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) };
  const headers = { 'content-type': 'application/json' };
  const response = await host
    .fetch('ollama', url, { method: 'GET', headers, signal, ...init })
    .catch((error: unknown) => {
      throw fromHost(error, 'ollama');
    });
  if (response.ok) return response;
  const { data } = FailureSchema.safeParse(await response.json().catch(() => null));
  throw fromStatus(response.status, data?.error ?? '');
}

/** Reads one JSON object per line. Ollama reports a failure halfway through as a line with an error. */
export async function* readLines(response: Response): AsyncGenerator<unknown, void> {
  const reader = response.body?.getReader();
  if (!reader) return;
  const decoder = new TextDecoder();
  let rest = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      rest += decoder.decode(value, { stream: !done });
      const lines = rest.split('\n');
      rest = done ? '' : (lines.pop() ?? '');
      for (const line of lines) {
        if (!line.trim()) continue;
        const entry = parse(line);
        const failed = FailureSchema.safeParse(entry);
        if (failed.success) throw fromStatus(null, failed.data.error);
        yield entry;
      }
      if (done) return;
    }
  } finally {
    // Leaving early has to stop the model too, or it keeps writing for nobody.
    void reader.cancel().catch(() => undefined);
  }
}

function parse(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    throw new AiError('bad-output');
  }
}

/** Finds out what the server has. The model list always comes from here, never from a list in the code. */
export async function readServer(host: AiHost, baseUrl: string, signal?: AbortSignal): Promise<OllamaServer> {
  try {
    const read = async (path: string): Promise<unknown> =>
      (await callOllama(host, baseUrl + path, undefined, signal)).json();
    const [version, tags] = await Promise.all([read('/api/version'), read('/api/tags')]);
    const { models } = TagsSchema.parse(tags);
    return { version: VersionSchema.parse(version).version, models: (models ?? []).map(toModel) };
  } catch (error) {
    const wrongServer =
      error instanceof z.ZodError ||
      error instanceof SyntaxError ||
      (error instanceof AiError && error.code === 'model-missing');
    throw wrongServer ? new AiError('failed', "That address doesn't answer like an Ollama server.") : error;
  }
}

export interface PullProgress {
  /** Ollama's own words, for example "verifying sha256 digest". */
  status: string;
  /** From 0 to 1, or null until the size is known. */
  fraction: number | null;
}

/** Downloads a model to the server. Aborting keeps what arrived, and the next try continues from there. */
export async function* pullModel(
  host: AiHost,
  baseUrl: string,
  model: string,
  signal?: AbortSignal,
): AsyncGenerator<PullProgress> {
  const response = await callOllama(host, `${baseUrl}/api/pull`, { model }, signal);
  const layers = new Map<string, { total: number; completed: number }>();
  let last = '';
  for await (const line of readLines(response)) {
    const { status, digest, total, completed } = ProgressSchema.parse(line);
    if (digest && total) layers.set(digest, { total, completed });
    const sum = (key: 'total' | 'completed') =>
      [...layers.values()].reduce((all, layer) => all + layer[key], 0);
    last = status;
    yield { status, fraction: layers.size > 0 ? sum('completed') / sum('total') : null };
  }
  if (last !== 'success') throw new AiError('failed', 'The download stopped before it was complete.');
}

const EmbedSchema = z.object({ embeddings: z.array(z.array(z.number())) });

export async function embed(
  host: AiHost,
  baseUrl: string,
  model: string,
  input: readonly string[],
  signal?: AbortSignal,
): Promise<number[][]> {
  const response = await callOllama(host, `${baseUrl}/api/embed`, { model, input, truncate: true }, signal);
  return EmbedSchema.parse(await response.json()).embeddings;
}
