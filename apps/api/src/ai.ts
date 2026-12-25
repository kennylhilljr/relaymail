import {
  authorize,
  DEFAULT_HOST_POLICY,
  HostError,
  HostPolicySchema,
  PASSED_HEADERS,
  refusalFor,
  STATUS_HEADER,
  type PageRequest,
} from '@relaymail/ai-core/host';
import type { AiHostPolicy, AiKeys, AiProviderId } from '@relaymail/platform';
import type { Fetch } from './outgoing';
import type { Vault } from './vault';

const POLICY = 'ai.policy';
const PROVIDERS: readonly AiProviderId[] = ['google', 'anthropic', 'openai', 'ollama'];
const nameOf = (provider: AiProviderId) => `ai.key.${provider}`;

function pickHeaders(from: Headers, names: readonly string[]): Headers {
  const picked = new Headers();
  for (const name of names) {
    const value = from.get(name);
    if (value !== null) picked.set(name, value);
  }
  return picked;
}

/**
 * Sends requests to AI providers for the page. It checks Local-Only Mode and the addresses again, so a mistake in
 * the page can't get around them.
 */
export function createAiProxy(vault: Vault | null, fetch: Fetch) {
  // Without a master key there is no place for it, and it is gone when the server stops.
  let unsaved: AiHostPolicy | null = null;

  /** Null until a page has set one. */
  function policy(): AiHostPolicy | null {
    if (!vault) return unsaved;
    try {
      const text = vault.get(POLICY);
      return text === undefined ? null : HostPolicySchema.parse(JSON.parse(text));
    } catch {
      // Nobody knows what it said, so the strict setting counts.
      return { ...DEFAULT_HOST_POLICY, localOnly: true };
    }
  }

  return {
    policy,

    setPolicy(next: AiHostPolicy) {
      const address = (policy() ?? DEFAULT_HOST_POLICY).ollamaBaseUrl;
      // A token belongs to the server it was entered for.
      if (new URL(address).origin !== new URL(next.ollamaBaseUrl).origin) vault?.remove(nameOf('ollama'));
      if (vault) vault.set(POLICY, JSON.stringify(next));
      else unsaved = next;
    },

    keys(): AiKeys {
      const names = new Set(vault?.names());
      const saved = PROVIDERS.filter((provider) => names.has(nameOf(provider)));
      return { problem: vault ? null : 'no-storage', saved };
    },

    setKey(provider: AiProviderId, key: string) {
      if (!vault) throw new Error('The RelayMail server has no master key, so it can’t keep API keys.');
      vault.set(nameOf(provider), key);
    },

    removeKey(provider: AiProviderId) {
      vault?.remove(nameOf(provider));
    },

    /** Passes on the answer while it comes in. It ends when the page is gone, so that a model stops writing. */
    async send(
      { provider, method, url, headers, body }: PageRequest,
      signal: AbortSignal,
    ): Promise<Response> {
      const key = vault?.get(nameOf(provider));
      const send = async (target: string, init: RequestInit) => {
        const passed = pickHeaders(new Headers(init.headers), PASSED_HEADERS);
        if (key !== undefined) passed.set(...authorize(provider, key));
        try {
          // A redirect could take the key or the mail to a server that nobody has checked.
          return await fetch(target, { ...init, headers: passed, redirect: 'manual', signal });
        } catch (error) {
          throw signal.aborted ? error : new HostError('unreachable');
        }
      };
      const refusal = await refusalFor(
        { provider, method, url, body },
        policy() ?? DEFAULT_HOST_POLICY,
        send,
      );
      if (refusal) throw new HostError(refusal);
      if (provider !== 'ollama' && key === undefined) throw new HostError('no-key');

      const response = await send(url, { method, headers, body });
      const answered = pickHeaders(response.headers, ['retry-after', 'retry-after-ms']);
      answered.set(STATUS_HEADER, String(response.status));
      // Only the page's code reads the answer. A browser must never show it as a page of this server.
      answered.set('content-type', 'application/octet-stream');
      answered.set('cache-control', 'no-store');
      return new Response(response.body, { headers: answered });
    },
  };
}
