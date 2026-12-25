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

it('finds out in Local-Only Mode where an Ollama model runs', async () => {
  const ollamaBaseUrl = 'http://localhost:11434';
  const asked: string[] = [];
  const check = (model: string, answer: Response) =>
    refusalFor(
      {
        provider: 'ollama',
        method: 'POST',
        url: `${ollamaBaseUrl}/api/chat`,
        body: JSON.stringify({ model }),
      },
      { localOnly: true, ollamaBaseUrl },
      (url) => {
        asked.push(url);
        return Promise.resolve(answer);
      },
    );
  expect(await check('writer', Response.json({ remote_host: 'https://ollama.com:443' }))).toBe('local-only');
  expect(await check('writer', Response.json({}))).toBeNull();
  expect(await check('writer', Response.json({}, { status: 404 }))).toBeNull();
  expect(await check('writer', Response.json({}, { status: 500 }))).toBe('local-only');
  expect(asked).toEqual(Array.from({ length: 4 }, () => `${ollamaBaseUrl}/api/show`));
  // Ollama would pass on a question about this one too, so it isn't asked.
  expect(await check('glm-5:cloud', Response.json({}))).toBe('local-only');
  expect(asked).toHaveLength(4);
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
