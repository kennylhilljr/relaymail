import { inspect } from 'node:util';
import { createDemoMailbox, type Message } from '@relaymail/mail-core';
import { afterEach, beforeEach, expect, it, vi, type MockInstance } from 'vitest';
import type { CloudProviderId } from './catalog';
import { listCloudModels } from './cloud-models';
import { AiError } from './errors';
import { readServer } from './ollama';
import type { AiState } from './policy';
import { readQuestion } from './question';
import type { Summary } from './results';
import { embedderFor, runTask } from './run';
import { DEFAULT_AI_SETTINGS, type ModelRef } from './schemas';
import { answerQuestion, rewriteText, summarize, writeDraft } from './tasks';
import { chatLines, FakeAiHost, FakeOllama, jsonLines, plausibleAnswer } from './testing';

const now = Date.UTC(2026, 11, 25, 12);
const [conversation] = createDemoMailbox({ now, threads: 50 }).threads;
const messages: Message[] = conversation!;
const last = messages.at(-1)!;
const asker = { me: { name: 'Alex', emails: ['alex@harborline.example'] }, now };
const LLAMA: ModelRef = { provider: 'ollama', model: 'llama3.2:latest' };
const CLOUD: Record<CloudProviderId, ModelRef> = {
  google: { provider: 'google', model: 'gemini-helium' },
  anthropic: { provider: 'anthropic', model: 'claude-haiku-5-5' },
  openai: { provider: 'openai', model: 'gpt-6-luna' },
};
const agreed = Object.fromEntries(
  Object.entries(DEFAULT_AI_SETTINGS.providers).map(([id, config]) => [
    id,
    { ...config, consents: { [id]: 1 } },
  ]),
) as AiState['settings']['providers'];

async function setup(ollama = new FakeOllama()) {
  const host = new FakeAiHost((request) => ollama.handle(request));
  const { models: ollamaModels } = await readServer(host, host.policy.ollamaBaseUrl);
  const settings = { ...DEFAULT_AI_SETTINGS, providers: agreed };
  return { ollama, host, ai: { host, state: { policy: host.policy, settings, ollamaModels } } };
}

/** A provider that answers every request in the same way, and what it got. */
async function setupCloud(answer: (request: Request) => Response) {
  const requests: Request[] = [];
  const { ai } = await setup();
  const host = new FakeAiHost((request) => {
    requests.push(request.clone());
    return Promise.resolve(answer(request));
  });
  return { requests, host, ai: { ...ai, host } };
}

const failureOf = (run: Promise<unknown>) =>
  run.then(
    () => null,
    (error: unknown) => error,
  );

// The SDK would log errors and warnings, and those can hold a whole prompt.
let spies: MockInstance[] = [];
beforeEach(() => {
  const methods = ['log', 'info', 'debug', 'warn', 'error'] as const;
  spies = methods.map((method) => vi.spyOn(console, method).mockImplementation(() => undefined));
});
afterEach(() => {
  for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});

it('streams a summary from Ollama', async () => {
  const { ollama, ai } = await setup();
  const seen: Summary[] = [];
  const { value, prompt } = await runTask(summarize(asker, messages), LLAMA, ai, {
    trigger: 'user',
    onProgress: (answer) => seen.push(answer.value),
  });
  expect(value.points).toEqual([`It is about ${last.subject}.`, 'Nobody has answered yet.']);
  expect(value.actions).toHaveLength(2);
  expect(prompt.messages).toHaveLength(messages.length);
  // It grows, and an item is only there when it has all its parts.
  expect(seen[0]).toEqual({ points: [], decisions: [], actions: [] });
  expect(seen.some(({ points, actions }) => points.length === 2 && actions.length === 1)).toBe(true);
  expect(seen.at(-1)).toEqual(value);

  const [chat] = ollama.chats;
  expect(chat).toMatchObject({ think: false, truncate: false, shift: false });
  expect(chat?.options).toMatchObject({ num_ctx: 8192, temperature: 0.2 });
  expect(Object.keys(chat?.format?.properties ?? {}).sort()).toEqual(['actions', 'decisions', 'points']);
  expect(chat?.messages).toEqual([
    { role: 'system', content: prompt.instructions },
    { role: 'user', content: prompt.prompt },
  ]);
});

it('streams text, and leaves the wording to the model', async () => {
  const { ollama, ai } = await setup();
  const style = { tone: 'warm', length: 'short' } as const;
  ollama.reply = () => '\nHi Kate,\n\nyes, gladly.\n';
  const draft = await runTask(writeDraft(asker, messages, 'say yes', style), LLAMA, ai, { trigger: 'user' });
  expect(draft.value).toBe('Hi Kate,\n\nyes, gladly.');
  await runTask(rewriteText('Yes.', style), LLAMA, ai, { trigger: 'user' });
  expect(ollama.chats.map(({ format, options }) => [format, options.temperature])).toEqual([
    [undefined, undefined],
    [undefined, undefined],
  ]);
});

it('sends nothing when the policy says no, and the host checks again', async () => {
  const task = summarize(asker, messages);
  const { requests, host, ai } = await setupCloud(() => Response.json({}));
  const run = (state: AiState) =>
    failureOf(runTask(task, CLOUD.google, { host, state }, { trigger: 'user' }));

  const localOnly = { ...ai.state, policy: { ...host.policy, localOnly: true } };
  expect(await run(localOnly)).toMatchObject({ code: 'local-only' });
  expect(await run({ ...ai.state, settings: DEFAULT_AI_SETTINGS })).toMatchObject({ code: 'needs-consent' });
  // The app believes that the mode is off, but the host knows better.
  await host.setPolicy({ localOnly: true });
  expect(await run(ai.state)).toMatchObject({ code: 'local-only' });
  expect(requests).toEqual([]);
});

it('tries again with half of the mail when it was too much', async () => {
  const { ollama, ai } = await setup();
  ollama.reply = (chat) =>
    ollama.chats.length === 1
      ? Response.json({ error: 'the input length exceeds the context length' }, { status: 400 })
      : plausibleAnswer(chat);
  const long = messages.map((message) => ({ ...message, text: 'All of this matters. '.repeat(300) }));
  const { prompt } = await runTask(summarize(asker, long), LLAMA, ai, { trigger: 'user' });
  const [first, second] = ollama.chats.map((chat) => chat.messages[1]!.content.length);
  expect(second).toBeLessThan(first! * 0.6);
  expect(prompt.trimmed.dropped + Number(prompt.trimmed.cut)).toBeGreaterThan(0);
});

it.each([
  ['an error of the server', () => Response.json({ error: last.text }, { status: 500 }), 'failed'],
  ['an error in the middle', () => jsonLines([{ error: 'llama runner process has terminated' }]), 'failed'],
  ['something that is no JSON', () => new Response(`${last.text}\n`), 'bad-output'],
  ['an answer in words', () => chatLines('m', 'The mail is about a budget.'), 'bad-output'],
  ['an object without the list', () => chatLines('m', '{"points":["One"]}'), 'bad-output'],
  ['nothing', () => chatLines('m', ''), 'bad-output'],
  ['an answer that stops early', () => chatLines('m', '{"points":["One', 'length'), 'cut-off'],
])('explains what is wrong when it gets %s', async (_, reply, code) => {
  const { ollama, ai } = await setup();
  ollama.reply = reply;
  const failure = await failureOf(runTask(summarize(asker, messages), LLAMA, ai, { trigger: 'user' }));
  expect(failure).toBeInstanceOf(AiError);
  expect(failure).toMatchObject({ code });
});

it('reads JSON that a model puts into a code fence', async () => {
  const { ollama, ai } = await setup();
  ollama.reply = (chat) => `Here it is:\n\`\`\`json\n${plausibleAnswer(chat)}\n\`\`\``;
  const { value } = await runTask(summarize(asker, messages), LLAMA, ai, { trigger: 'user' });
  expect(value.points).toHaveLength(2);
});

it('stops the model when the user does', async () => {
  const { ollama, ai } = await setup();
  let isStopped = false;
  ollama.reply = () => {
    const { body } = jsonLines([]);
    void body?.cancel();
    const line = { model: 'm', created_at: '', message: { role: 'assistant', content: 'a' }, done: false };
    return new Response(
      new ReadableStream<Uint8Array>({
        async pull(controller) {
          await new Promise((resolve) => setTimeout(resolve, 1));
          controller.enqueue(new TextEncoder().encode(`${JSON.stringify(line)}\n`));
        },
        cancel() {
          isStopped = true;
        },
      }),
    );
  };
  const controller = new AbortController();
  const run = runTask(rewriteText('Yes.', { tone: 'warm', length: null }), LLAMA, ai, {
    trigger: 'user',
    signal: controller.signal,
    onProgress: ({ value }) => {
      if (value.length === 3) controller.abort();
    },
  });
  expect(await failureOf(run)).toMatchObject({ name: 'AbortError' });
  await vi.waitFor(() => expect(isStopped).toBe(true));
});

const events = (items: readonly object[]) =>
  new Response(items.map((item) => `data: ${JSON.stringify(item)}\n\n`).join(''), {
    headers: { 'content-type': 'text/event-stream' },
  });
const usage = { input_tokens: 1, output_tokens: 1 };

/** How each provider streams a text that arrives in two parts. */
const STREAMS: Record<CloudProviderId, (first: string, second: string) => Response> = {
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
const PROVIDERS = Object.keys(STREAMS) as CloudProviderId[];

it.each(PROVIDERS)('gets a summary from %s', async (provider) => {
  const text = JSON.stringify({ points: ['One', 'Two'], decisions: [], actions: [] });
  const { requests, ai } = await setupCloud(() => STREAMS[provider](text.slice(0, 15), text.slice(15)));
  const seen: Summary[] = [];
  const { value } = await runTask(summarize(asker, messages), CLOUD[provider], ai, {
    trigger: 'user',
    onProgress: (answer) => seen.push(answer.value),
  });
  expect(value).toEqual({ points: ['One', 'Two'], decisions: [], actions: [] });
  expect(seen[0]?.points).toEqual(['One']);

  // One request that asks for the shape and carries no key.
  expect(requests).toHaveLength(1);
  const sent = JSON.stringify(await requests[0]!.json());
  expect(sent).toContain(JSON.stringify(last.text.slice(0, 40)).slice(1, -1));
  expect(sent).toContain('"decisions"');
  const headers = JSON.stringify([...requests[0]!.headers]);
  expect(headers).not.toMatch(/sk-|AIza/);
  if (provider === 'openai') expect(sent).toContain('"store":false');
  if (provider === 'anthropic') expect(sent).toMatch(/"output_config":\{[^]*"json_schema"/);
});

/** An error in a form that fits all three. */
const refusal = (status: number, message: string) =>
  Response.json(
    { type: 'error', error: { type: 'some_error', code: status, status: 'SOME_ERROR', message } },
    { status, headers: { 'retry-after-ms': '1' } },
  );

it.each(PROVIDERS)('explains a refusal of %s without the mail', async (provider) => {
  const answers: Record<string, () => Response> = {
    'key-rejected': () => refusal(401, 'API key not valid.'),
    'model-missing': () => refusal(404, 'No such model.'),
    'too-long': () => refusal(400, 'The prompt is too long.'),
    busy: () => refusal(429, 'Slow down.'),
    failed: () => new Response('<h1>Bad request</h1>', { status: 400 }),
  };
  for (const [code, answer] of Object.entries(answers)) {
    const { ai } = await setupCloud(answer);
    const sources = messages.map((message) => ({ message, text: message.text }));
    const task = answerQuestion(asker, sources, readQuestion('What is new?', now));
    const failure = await failureOf(runTask(task, CLOUD[provider], ai, { trigger: 'user' }));
    expect(failure).toMatchObject({ code });
    expect(inspect(failure, { depth: 10 })).not.toContain(last.text.slice(0, 40));
  }
});

it('lists the models that can write, with the suggested ones first', async () => {
  const named = (...ids: string[]) => ({ data: ids.map((id) => ({ id })) });
  const google = (name: string, method = 'generateContent') => ({
    name: `models/${name}`,
    supportedGenerationMethods: [method],
  });
  const lists: Record<CloudProviderId, object> = {
    google: {
      models: [
        google('gemini-4-flash'),
        google('gemini-4-carbon'),
        google('gemini-4-flash-image'),
        google('text-embedding-9', 'embedContent'),
        google('gemini-helium'),
      ],
    },
    anthropic: named('claude-opus-5-5', 'claude-sonnet-5-6', 'claude-haiku-5-5'),
    openai: named('gpt-5', 'whisper-1', 'gpt-6-luna', 'gpt-6.1', 'gpt-6-realtime', 'gpt-6.2-sol', 'dall-e-3'),
  };
  const read = async (provider: CloudProviderId) =>
    listCloudModels((await setupCloud(() => Response.json(lists[provider]))).host, provider);
  expect(await read('google')).toEqual(['gemini-helium', 'gemini-4-carbon', 'gemini-4-flash']);
  expect(await read('anthropic')).toEqual(['claude-haiku-5-5', 'claude-sonnet-5-6', 'claude-opus-5-5']);
  expect(await read('openai')).toEqual(['gpt-6-luna', 'gpt-6.2-sol', 'gpt-6.1', 'gpt-5']);

  const { host } = await setupCloud(() =>
    Response.json({ error: { message: 'Bad API key.' } }, { status: 400 }),
  );
  await expect(listCloudModels(host, 'google')).rejects.toMatchObject({ code: 'key-rejected' });
});

it('ranks by meaning only with a model at home', async () => {
  const { ai } = await setup(
    new FakeOllama([{ name: 'nomic-embed-text' }, { name: 'far', remoteHost: 'https://ollama.com:443' }]),
  );
  const embedder = (embeddingModel: string | null, ollamaBaseUrl = ai.state.policy.ollamaBaseUrl) =>
    embedderFor({
      ...ai,
      state: {
        ...ai.state,
        policy: { localOnly: false, ollamaBaseUrl },
        settings: { ...ai.state.settings, embeddingModel },
      },
    });
  expect(await embedder('nomic-embed-text')?.(['a budget', 'the budget'])).toHaveLength(2);
  expect(embedder(null)).toBeUndefined();
  expect(embedder('far')).toBeUndefined();
  expect(embedder('nomic-embed-text', 'https://ollama.example.com')).toBeUndefined();
});
