import { expect, it } from 'vitest';
import { blockFor, LOCAL, modelFor, recipientOf, ROUTE_OF, type AiState, type TaskId } from './policy';
import { DEFAULT_AI_SETTINGS, type ModelRef } from './schemas';

const installed = (name: string, remoteHost: string | null = null, embeds = false) => ({
  name,
  size: 1,
  parameters: null,
  contextLength: null,
  remoteHost,
  embeds,
});
const ollamaModels = [
  installed('nomic-embed-text', null, true),
  installed('glm-5:cloud', 'ollama.com'),
  installed('renamed', 'ollama.com'),
  installed('llama3.2'),
];
const ollama = (model: string): ModelRef => ({ provider: 'ollama', model });
const gemini: ModelRef = { provider: 'google', model: 'gemini-helium' };
const HERE = 'http://localhost:11434';
const ELSEWHERE = 'https://ollama.example.com';

const stateOf = (changes: Partial<AiState['settings']> = {}, policy: Partial<AiState['policy']> = {}) => ({
  policy: { localOnly: false, ollamaBaseUrl: HERE, ...policy },
  settings: { ...DEFAULT_AI_SETTINGS, ...changes },
  ollamaModels,
});

/** Every kind of model with the server it is on, and who would get the mail. */
const MODELS: { ref: ModelRef; server: string; recipient: string | null }[] = [
  { ref: gemini, server: HERE, recipient: 'google' },
  { ref: { provider: 'anthropic', model: 'claude-haiku-5-5' }, server: HERE, recipient: 'anthropic' },
  { ref: { provider: 'openai', model: 'gpt-6-luna' }, server: HERE, recipient: 'openai' },
  { ref: ollama('llama3.2'), server: HERE, recipient: null },
  { ref: ollama('llama3.2'), server: 'http://192.168.1.50:11434', recipient: null },
  { ref: ollama('llama3.2'), server: ELSEWHERE, recipient: 'ollama.example.com' },
  { ref: ollama('glm-5:cloud'), server: HERE, recipient: 'ollama.com' },
  { ref: ollama('renamed'), server: HERE, recipient: 'ollama.com' },
  { ref: ollama('not-in-the-list:120b-cloud'), server: HERE, recipient: 'ollama.com' },
];
const RECIPIENTS = ['google', 'anthropic', 'openai', 'ollama.com', 'ollama.example.com'];
const YES_NO = [true, false];

it.each(MODELS)('decides about $ref.model on $server in every situation', ({ ref, server, recipient }) => {
  let checked = 0;
  for (const task of Object.keys(ROUTE_OF) as TaskId[]) {
    for (const trigger of ['user', 'automation'] as const) {
      for (const localOnly of YES_NO) {
        for (const hasAgreed of YES_NO) {
          for (const autoTriage of [null, LOCAL, ...RECIPIENTS]) {
            const consents = hasAgreed && recipient !== null ? { [recipient]: 1 } : {};
            const state = stateOf(
              {
                autoTriage,
                providers: {
                  ...DEFAULT_AI_SETTINGS.providers,
                  [ref.provider]: { provider: ref.provider, consents, limits: {} },
                },
              },
              { localOnly, ollamaBaseUrl: server },
            );
            expect(recipientOf(ref, state)).toBe(recipient);

            const block = blockFor(task, ref, trigger, state);
            const mayLeave = recipient === null || (!localOnly && hasAgreed);
            const mayStart = trigger === 'user' || (task === 'triage' && autoTriage === (recipient ?? LOCAL));
            const situation = JSON.stringify({ task, trigger, localOnly, hasAgreed, autoTriage, block });
            expect(block === null, situation).toBe(mayLeave && mayStart);
            if (localOnly && recipient !== null) expect(block, situation).toBe('local-only');
            checked += 1;
          }
        }
      }
    }
  }
  expect(checked).toBe(7 * 2 * 2 * 2 * 7);
});

it('picks a model that keeps mail at home until the user chooses another', () => {
  const chosen = { routes: { triage: null, summary: gemini, writing: ollama('renamed') } };
  expect(modelFor('summary', stateOf())).toEqual(ollama('llama3.2'));
  expect(modelFor('summary', stateOf(chosen))).toEqual(gemini);
  expect(modelFor('writing', stateOf(chosen))).toEqual(ollama('renamed'));
  // In Local-Only Mode the choice has to wait.
  expect(modelFor('summary', stateOf(chosen, { localOnly: true }))).toEqual(ollama('llama3.2'));
  expect(modelFor('writing', stateOf(chosen, { localOnly: true }))).toEqual(ollama('llama3.2'));
  // A cloud model works without Ollama.
  expect(modelFor('summary', { ...stateOf(chosen), ollamaModels: null })).toEqual(gemini);
});

it('says why there is no model', () => {
  const failure = (state: AiState) => {
    try {
      return modelFor('writing', state).model;
    } catch (error) {
      return (error as { code: string }).code;
    }
  };
  const routes = { triage: null, summary: null, writing: ollama('deleted:7b') };
  const cloudOnly = ollamaModels.filter(({ remoteHost }) => remoteHost !== null);
  expect(failure({ ...stateOf(), ollamaModels: null })).toBe('ollama-unreachable');
  expect(failure({ ...stateOf(), ollamaModels: ollamaModels.slice(0, 1) })).toBe('no-model');
  expect(failure(stateOf({ routes }))).toBe('model-missing');
  expect(failure({ ...stateOf(), ollamaModels: cloudOnly })).toBe('glm-5:cloud');
  expect(failure({ ...stateOf({}, { localOnly: true }), ollamaModels: cloudOnly })).toBe('no-model');
});
