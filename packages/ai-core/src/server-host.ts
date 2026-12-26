import { ProblemSchema } from '@relaymail/mail-core';
import type { AiHost, AiHostPolicy, AiKeys, AiProviderId, HostErrorCode } from '@relaymail/platform';
import { z } from 'zod';
import {
  DEFAULT_HOST_POLICY,
  HostError,
  HostPolicySchema,
  refusalFor,
  STATUS_HEADER,
  type PageRequest,
} from './host';
import { ProviderIdSchema } from './schemas';

const KeysSchema = z.object({
  problem: z.enum(['offline', 'locked', 'no-storage']).nullable(),
  saved: z.array(ProviderIdSchema),
}) satisfies z.ZodType<AiKeys>;
const SavedPolicySchema = z.object({ policy: HostPolicySchema.nullable() });
const CopySchema = z.object({ policy: HostPolicySchema, isSent: z.boolean() });
const RefusedSchema = z.enum([
  'local-only',
  'not-allowed',
  'no-key',
  'unreachable',
]) satisfies z.ZodType<HostErrorCode>;

const COPY = 'relaymail-ai-policy';
const JSON_BODY = { 'content-type': 'application/json' };
/** Besides its own server these are the only addresses that the page's security policy lets it reach. */
const ON_THIS_COMPUTER = /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\//;

type Send = (url: string, init: RequestInit) => Promise<Response>;

export interface AiServerConnection {
  /** Sends a request to the RelayMail server. The path starts with /api/. */
  request: Send;
  /** Sends a request straight from the page. */
  fetch: Send;
  /** Keeps a copy of the policy, because an Ollama on this computer works without the server. */
  storage: Pick<Storage, 'getItem' | 'setItem'>;
}

/** AI requests of a web page. The RelayMail server sends them and keeps the keys. */
export function createServerAiHost({ request, fetch, storage }: AiServerConnection): AiHost {
  function readCopy() {
    const text = storage.getItem(COPY);
    if (text === null) return { policy: DEFAULT_HOST_POLICY, isSent: true };
    try {
      return CopySchema.parse(JSON.parse(text));
    } catch {
      // Nobody knows what it said, so the strict setting counts.
      return { policy: { ...DEFAULT_HOST_POLICY, localOnly: true }, isSent: true };
    }
  }
  const textOf = (policy: AiHostPolicy, isSent: boolean) => JSON.stringify({ policy, isSent });

  async function call(path: string, method: string, body?: unknown): Promise<unknown> {
    const json = { headers: JSON_BODY, body: JSON.stringify(body) };
    try {
      const response = await request(`/api/ai/${path}`, { method, ...(body !== undefined && json) });
      return await response.json();
    } catch {
      // No server, or one that isn't RelayMail and answers with a web page.
      throw new HostError('no-host');
    }
  }

  async function change(path: string, method: string, body?: unknown) {
    const problem = ProblemSchema.safeParse(await call(path, method, body)).data;
    if (problem) throw new Error(problem.error.message);
  }

  /** Requests about the policy go one by one, so that the server hears of changes in their order. */
  let last: Promise<unknown> = Promise.resolve();
  let waiting = 0;
  function inTurn<T>(work: () => Promise<T>): Promise<T> {
    const turn = last.then(work);
    last = turn.catch(() => undefined);
    return turn;
  }

  /** While the server is away, a change waits for the next `getPolicy`. */
  async function tellServer(policy: AiHostPolicy) {
    const hasHeard = await change('policy', 'PUT', policy).then(
      () => true,
      () => false,
    );
    // By now the user may have changed it again.
    if (hasHeard && storage.getItem(COPY) === textOf(policy, false))
      storage.setItem(COPY, textOf(policy, true));
  }

  /** Undefined while the server is away. Its policy is null until a page has set one. */
  async function askServer() {
    const answer = await call('policy', 'GET').catch(() => null);
    return SavedPolicySchema.safeParse(answer).data;
  }

  async function throughServer(provider: AiProviderId, url: string, init: RequestInit) {
    const wanted: PageRequest = {
      provider,
      method: init.method ?? 'GET',
      url,
      headers: Object.fromEntries(new Headers(init.headers)),
      body: typeof init.body === 'string' ? init.body : null,
    };
    const { signal } = init;
    let response: Response;
    try {
      const body = JSON.stringify(wanted);
      response = await request('/api/ai/request', { method: 'POST', headers: JSON_BODY, body, signal });
    } catch (error) {
      throw signal?.aborted ? error : new HostError('no-host');
    }
    const status = Number(response.headers.get(STATUS_HEADER));
    if (status) return new Response(response.body, { status, headers: response.headers });
    const problem = ProblemSchema.safeParse(await response.json().catch(() => null)).data;
    throw new HostError(RefusedSchema.safeParse(problem?.error.code).data ?? 'no-host');
  }

  async function directly(url: string, init: RequestInit) {
    try {
      return await fetch(url, init);
    } catch (error) {
      throw init.signal?.aborted ? error : new HostError('unreachable');
    }
  }

  return {
    async fetch(provider, url, init = {}) {
      const method = init.method ?? 'GET';
      const body = typeof init.body === 'string' ? init.body : null;
      // What Ollama says about a model has to come from the same place that gets the mail.
      const sendBy = async (send: Send) => {
        const refusal = await refusalFor({ provider, method, url, body }, readCopy().policy, send);
        if (refusal) throw new HostError(refusal);
        return send(url, init);
      };
      try {
        return await sendBy((target, options) => throughServer(provider, target, options));
      } catch (error) {
        const isAway =
          error instanceof HostError && (error.code === 'no-host' || error.code === 'unreachable');
        if (!isAway || provider !== 'ollama' || !ON_THIS_COMPUTER.test(url)) throw error;
        // The server has no Ollama, but there may be one on the computer that shows the page.
        return sendBy(directly);
      }
    },

    getPolicy: () =>
      inTurn(async () => {
        const saved = await askServer();
        const own = readCopy();
        // A change that waits for its turn is newer than this answer.
        if (!saved || waiting > 0) return own.policy;
        if (own.isSent && saved.policy) {
          storage.setItem(COPY, textOf(saved.policy, true));
          return saved.policy;
        }
        // One of them hasn't heard of the other's settings. Local-Only Mode stays on if either has it.
        const localOnly = own.policy.localOnly || saved.policy?.localOnly === true;
        const policy = { ...own.policy, localOnly };
        storage.setItem(COPY, textOf(policy, false));
        await tellServer(policy);
        return policy;
      }),

    async setPolicy(patch) {
      const before = readCopy();
      const wanted = HostPolicySchema.parse({ ...before.policy, ...patch });
      // From now on it counts here, whatever becomes of the server.
      storage.setItem(COPY, textOf(wanted, false));
      waiting += 1;
      const policy = await inTurn(async () => {
        const theirs = (await askServer())?.policy;
        // Another browser may have changed the rest. Without that, this one would switch its Local-Only Mode off.
        const rest = before.isSent ? theirs : theirs?.localOnly && { localOnly: true };
        const merged = HostPolicySchema.parse({ ...wanted, ...rest, ...patch });
        if (storage.getItem(COPY) === textOf(wanted, false)) storage.setItem(COPY, textOf(merged, false));
        await tellServer(merged);
        return merged;
      });
      waiting -= 1;
      return policy;
    },

    async keys() {
      const answer = await call('keys', 'GET').catch(() => null);
      const isLocked = ProblemSchema.safeParse(answer).data?.error.code === 'locked';
      return KeysSchema.safeParse(answer).data ?? { problem: isLocked ? 'locked' : 'offline', saved: [] };
    },

    saveKey: (provider, key) => change(`keys/${provider}`, 'PUT', { key }),
    removeKey: (provider) => change(`keys/${provider}`, 'DELETE'),
  };
}
