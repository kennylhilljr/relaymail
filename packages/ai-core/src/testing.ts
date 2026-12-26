import type { AiHost, AiHostPolicy, AiProviderId } from '@relaymail/platform';
import { z } from 'zod';
import type { CloudProviderId } from './catalog';
import { DEFAULT_HOST_POLICY, HostError, refusalFor } from './host';

/** Stand-ins for tests. The apps never load this file. */

/** A host that checks the policy like the real ones do, and gives every request to a function. */
export class FakeAiHost implements AiHost {
  policy: AiHostPolicy = { ...DEFAULT_HOST_POLICY };
  readonly saved = new Set<AiProviderId>();

  constructor(private readonly answer: (request: Request) => Promise<Response>) {}

  async fetch(provider: AiProviderId, url: string, init: RequestInit = {}): Promise<Response> {
    const send = (target: string, options: RequestInit) => this.answer(new Request(target, options));
    const body = typeof init.body === 'string' ? init.body : null;
    const request = { provider, method: init.method ?? 'GET', url, body };
    const refusal = await refusalFor(request, this.policy, send);
    if (refusal) throw new HostError(refusal);
    return send(url, init);
  }

  getPolicy() {
    return Promise.resolve(this.policy);
  }

  setPolicy(patch: Partial<AiHostPolicy>) {
    this.policy = { ...this.policy, ...patch };
    return Promise.resolve(this.policy);
  }

  keys() {
    return Promise.resolve({ problem: null, saved: [...this.saved] });
  }

  saveKey(provider: AiProviderId) {
    this.saved.add(provider);
    return Promise.resolve();
  }

  removeKey(provider: AiProviderId) {
    this.saved.delete(provider);
    return Promise.resolve();
  }
}

export interface FakeModel {
  name: string;
  /** Set for a model that Ollama passes on to another server. */
  remoteHost?: string;
  capabilities?: string[];
  contextLength?: number;
}

const NamedSchema = z.object({ model: z.string() });
const EmbedSchema = NamedSchema.extend({ input: z.array(z.string()) });
const ChatSchema = NamedSchema.extend({
  messages: z.array(z.object({ role: z.string(), content: z.string() })),
  format: z.object({ properties: z.record(z.string(), z.unknown()) }).optional(),
  think: z.boolean().optional(),
  truncate: z.boolean().optional(),
  shift: z.boolean().optional(),
  options: z.record(z.string(), z.unknown()).default({}),
});
export type FakeChat = z.infer<typeof ChatSchema>;

/** Sends one JSON object per line, with a pause after each if somebody wants to watch. */
export function jsonLines(items: readonly unknown[], pause = 0): Response {
  const encoder = new TextEncoder();
  const rest = [...items];
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (rest.length === 0) return controller.close();
      controller.enqueue(encoder.encode(`${JSON.stringify(rest.shift())}\n`));
      if (pause > 0) await new Promise((resolve) => setTimeout(resolve, pause));
    },
  });
  return new Response(stream, { headers: { 'content-type': 'application/x-ndjson' } });
}

/** An answer in pieces, as Ollama sends it. */
export function chatLines(model: string, text: string, reason = 'stop', pause = 0): Response {
  const line = (content: string, end: object) => ({
    model,
    created_at: '2026-12-25T12:00:00Z',
    message: { role: 'assistant', content },
    ...end,
  });
  const pieces = text.match(/[^]{1,12}/g) ?? [];
  return jsonLines(
    [...pieces.map((piece) => line(piece, { done: false })), line('', { done: true, done_reason: reason })],
    pause,
  );
}

/** Writes what a model might. The subject of the last message is in it, so a test can see which mail was sent. */
export function plausibleAnswer({ messages, format }: FakeChat): string {
  const prompt = messages.at(-1)?.content ?? '';
  const [, subject = 'your notes'] = [...prompt.matchAll(/ subject="([^"]*)"/g)].at(-1) ?? [];
  const fields = Object.keys(format?.properties ?? {});
  if (fields.includes('replies')) {
    return JSON.stringify({
      replies: [
        { label: 'Agree', text: `Yes to ${subject}.` },
        { label: 'Decline', text: `No to ${subject}.` },
        { label: 'Ask back', text: `What about ${subject}?` },
      ],
    });
  }
  if (fields.includes('category')) return JSON.stringify({ category: 'needs-reply', focused: true });
  if (fields.includes('actions')) {
    return JSON.stringify({
      points: [`It is about ${subject}.`, 'Nobody has answered yet.'],
      decisions: ['The meeting stays on Thursday.'],
      actions: [
        { title: `Answer ${subject}`, owner: 'me', due: '2031-03-14' },
        { title: 'Book the room', owner: 'Priya', due: null },
      ],
    });
  }
  return prompt.includes('\nQuestion: ') ? `The answer is in ${subject} [1].` : `A text about ${subject}.`;
}

const toDetails = ({ name, capabilities, contextLength = 32_768 }: FakeModel) => ({
  capabilities: capabilities ?? ['completion'],
  details: { family: name.split(':')[0], parameter_size: '3.2B', context_length: contextLength },
});

/** Speaks the part of Ollama's API that RelayMail uses. */
export class FakeOllama {
  /** What it was asked to write, in order. */
  readonly chats: FakeChat[] = [];
  /** Decides what a chat gets back. */
  reply: (chat: FakeChat) => string | Response = plausibleAnswer;
  /** Milliseconds between two pieces of an answer. */
  pause = 0;

  constructor(public models: FakeModel[] = [{ name: 'llama3.2:latest' }]) {}

  async handle(request: Request): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (request.method === 'GET') {
      if (pathname === '/api/version') return Response.json({ version: '0.40.22' });
      if (pathname === '/api/tags') {
        const models = this.models.map((model) => ({
          name: model.name,
          size: 2_019_393_189,
          remote_host: model.remoteHost,
          ...toDetails(model),
        }));
        return Response.json({ models });
      }
    }
    const body: unknown = await request.json();
    const { model: name } = NamedSchema.parse(body);
    if (pathname === '/api/pull') return this.pull(name);
    const model = this.models.find((entry) => entry.name === name);
    if (!model) return Response.json({ error: `model '${name}' not found` }, { status: 404 });
    if (pathname === '/api/show') {
      return Response.json({ remote_host: model.remoteHost, ...toDetails(model) });
    }
    if (pathname === '/api/embed') {
      const { input } = EmbedSchema.parse(body);
      return Response.json({ embeddings: input.map((text) => letterCounts(text)) });
    }
    const chat = ChatSchema.parse(body);
    this.chats.push(chat);
    const answer = this.reply(chat);
    return typeof answer === 'string' ? chatLines(name, answer, 'stop', this.pause) : answer;
  }

  private pull(name: string): Response {
    if (!this.models.some((model) => model.name === name)) this.models = [...this.models, { name }];
    const layer = { status: 'pulling a1b2c3', digest: 'sha256:a1b2c3', total: 1000 };
    return jsonLines(
      [
        { status: 'pulling manifest' },
        layer,
        { ...layer, completed: 400 },
        { ...layer, completed: 1000 },
        { status: 'verifying sha256 digest' },
        { status: 'success' },
      ],
      this.pause,
    );
  }
}

/** Not a measure of meaning, but the same text always gets the same vector and a similar text a similar one. */
function letterCounts(text: string): number[] {
  const counts = Array.from({ length: 26 }, () => 0);
  for (const char of text.toLowerCase()) {
    const place = char.charCodeAt(0) - 97;
    if (place >= 0 && place < 26) counts[place] = (counts[place] ?? 0) + 1;
  }
  return counts;
}

/** The RelayMail server gives every answer this content type, so nothing may depend on the real one. */
const events = (items: readonly object[]) =>
  new Response(items.map((item) => `data: ${JSON.stringify(item)}\n\n`).join(''), {
    headers: { 'content-type': 'application/octet-stream' },
  });
const usage = { input_tokens: 1, output_tokens: 1 };

/** How each provider streams a text that arrives in two parts. */
export const CLOUD_STREAMS: Record<CloudProviderId, (first: string, second: string) => Response> = {
  google: (first, second) =>
    events([
      { candidates: [{ content: { role: 'model', parts: [{ text: first }] }, index: 0 }] },
      {
        candidates: [
          { content: { role: 'model', parts: [{ text: second }] }, finishReason: 'STOP', index: 0 },
        ],
      },
    ]),
  anthropic: (first, second) =>
    events([
      {
        type: 'message_start',
        message: { id: 'm', type: 'message', role: 'assistant', model: 'm', content: [], usage },
      },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: first } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: second } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage },
      { type: 'message_stop' },
    ]),
  openai: (first, second) =>
    events([
      { type: 'response.created', response: { id: 'r', created_at: 1, model: 'm' } },
      { type: 'response.output_item.added', output_index: 0, item: { type: 'message', id: 'i' } },
      { type: 'response.output_text.delta', item_id: 'i', output_index: 0, content_index: 0, delta: first },
      { type: 'response.output_text.delta', item_id: 'i', output_index: 0, content_index: 0, delta: second },
      { type: 'response.output_item.done', output_index: 0, item: { type: 'message', id: 'i' } },
      { type: 'response.completed', response: { usage } },
    ]),
};
