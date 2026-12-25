import { expect, it } from 'vitest';
import { DEFAULT_HOST_POLICY, HostError } from './host';
import { callOllama, pullModel, readLines, readServer } from './ollama';
import { FakeAiHost, FakeOllama, jsonLines } from './testing';

const { ollamaBaseUrl } = DEFAULT_HOST_POLICY;
const hostOf = (ollama: FakeOllama) => new FakeAiHost((request) => ollama.handle(request));
const answering = (response: () => Response) => new FakeAiHost(() => Promise.resolve(response()));

async function download(host: FakeAiHost) {
  const steps: (number | null)[] = [];
  for await (const { fraction } of pullModel(host, ollamaBaseUrl, 'llama3.2')) steps.push(fraction);
  return steps;
}

it('lists what is installed and where each model runs', async () => {
  const ollama = new FakeOllama([
    { name: 'llama3.2:latest', contextLength: 131_072 },
    { name: 'nomic-embed-text:latest', capabilities: ['embedding'] },
    { name: 'glm-5:cloud' },
    { name: 'writer:latest', remoteHost: 'https://ollama.com:443' },
  ]);
  const { version, models } = await readServer(hostOf(ollama), ollamaBaseUrl);
  expect(version).toBe('0.40.22');
  expect(models[0]).toMatchObject({ name: 'llama3.2:latest', parameters: '3.2B', contextLength: 131_072 });
  expect(models.map(({ embeds }) => embeds)).toEqual([false, true, false, false]);
  expect(models.map(({ remoteHost }) => remoteHost)).toEqual([null, null, 'ollama.com', 'ollama.com']);
});

it('tells a server that is off from one that is no Ollama', async () => {
  const off = new FakeAiHost(() => Promise.reject(new HostError('unreachable')));
  await expect(readServer(off, ollamaBaseUrl)).rejects.toMatchObject({ code: 'ollama-unreachable' });
  const page = answering(() => new Response('<h1>Printer</h1>'));
  await expect(readServer(page, ollamaBaseUrl)).rejects.toMatchObject({ code: 'failed' });
});

it('follows a download until the model is there', async () => {
  const ollama = new FakeOllama([]);
  expect(await download(hostOf(ollama))).toEqual([null, 0, 0.4, 1, 1, 1]);
  expect(ollama.models).toEqual([{ name: 'llama3.2' }]);

  const layer = { status: 'pulling a1b2c3', digest: 'sha256:a1b2c3', total: 1000, completed: 400 };
  const stopped = answering(() => jsonLines([layer]));
  await expect(download(stopped)).rejects.toMatchObject({ code: 'failed' });
  const unknown = answering(() => jsonLines([{ error: 'pull model manifest: file does not exist' }]));
  await expect(download(unknown)).rejects.toMatchObject({
    detail: 'pull model manifest: file does not exist',
  });
});

it('says when a model is missing', async () => {
  const chat = callOllama(hostOf(new FakeOllama([])), `${ollamaBaseUrl}/api/chat`, { model: 'llama3.2' });
  await expect(chat).rejects.toMatchObject({ code: 'model-missing' });
});

it('puts lines together that arrive in pieces', async () => {
  const bytes = new TextEncoder().encode('{"text":"Zoë"}\n\n{"text":"👋"}');
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    },
  });
  const lines: unknown[] = [];
  for await (const line of readLines(new Response(stream))) lines.push(line);
  expect(lines).toEqual([{ text: 'Zoë' }, { text: '👋' }]);
});
