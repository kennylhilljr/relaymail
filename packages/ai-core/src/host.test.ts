import { expect, it } from 'vitest';
import { z } from 'zod';
import cases from '../fixtures/host-policy.json';
import { isCloudName, isPrivateHost, OllamaUrlSchema, refusalFor } from './host';
import { ProviderIdSchema } from './schemas';

const RequestsSchema = z.array(
  z.object({
    provider: ProviderIdSchema,
    method: z.string(),
    url: z.string(),
    localOnly: z.boolean(),
    ollamaBaseUrl: z.string(),
    expect: z.string(),
  }),
);

it.each(cases.hosts)('$url is on the own network: $private', (entry) => {
  expect(isPrivateHost(new URL(entry.url).hostname)).toBe(entry.private);
});

it.each(cases.models)('$name runs at Ollama: $cloud', ({ name, cloud }) => {
  expect(isCloudName(name)).toBe(cloud);
});

it.each(RequestsSchema.parse(cases.requests))(
  '$provider $method $url with Local-Only $localOnly: $expect',
  async ({ expect: expected, localOnly, ollamaBaseUrl, ...request }) => {
    const refusal = await refusalFor(
      { ...request, body: '{"model":"llama3.2"}' },
      { localOnly, ollamaBaseUrl },
      () => Promise.resolve(Response.json({})),
    );
    expect(refusal ?? 'ok').toBe(expected);
  },
);

/** Asks for a chat in Local-Only Mode. `shown` is what Ollama says about the model. */
async function chatWith(model: string, shown: Response) {
  const ollamaBaseUrl = 'http://localhost:11434';
  const asked: string[] = [];
  const refusal = await refusalFor(
    {
      provider: 'ollama',
      method: 'POST',
      url: `${ollamaBaseUrl}/api/chat`,
      body: JSON.stringify({ model }),
    },
    { localOnly: true, ollamaBaseUrl },
    (url) => {
      asked.push(url);
      return Promise.resolve(shown);
    },
  );
  return { asked, refusal };
}

it.each(cases.shown)(
  'takes $status $body from Ollama for $expect',
  async ({ status, body, expect: expected }) => {
    const { asked, refusal } = await chatWith('writer', new Response(body, { status }));
    expect(refusal ?? 'ok').toBe(expected);
    expect(asked).toEqual(['http://localhost:11434/api/show']);
  },
);

it('does not even ask Ollama about a model whose name says that it runs there', async () => {
  // Ollama would pass that question on to its own servers.
  expect(await chatWith('glm-5:cloud', Response.json({}))).toEqual({ asked: [], refusal: 'local-only' });
});

it.each([
  ['localhost:11434', 'http://localhost:11434'],
  [' http://gpu-box:11434/ ', 'http://gpu-box:11434'],
  ['https://ai.example.com/ollama/api/', 'https://ai.example.com/ollama'],
  ['http://localhost:11434/v1', 'http://localhost:11434'],
  ['0.0.0.0:11434', 'http://127.0.0.1:11434'],
  ['http://ai.example.com', undefined],
  ['https://user:word@ai.example.com', undefined],
  ['ftp://localhost', undefined],
  ['', undefined],
])('reads the server address %j as %j', (input, address) => {
  expect(OllamaUrlSchema.safeParse(input).data).toBe(address);
});
