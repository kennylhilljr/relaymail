import { UnreachableError } from '@relaymail/mail-core';
import { ProviderError, type SendRequest } from '@relaymail/mail-core/providers';

/** The part of `fetch` the server needs. Tests put a fake provider here. */
export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** The connection was never made. After any other error the request may have arrived. */
const NEVER_LEFT = new Set([
  'ENOTFOUND',
  'EAI_AGAIN',
  'ECONNREFUSED',
  'ENETUNREACH',
  'ENETDOWN',
  'EHOSTUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
]);

export function neverLeft(error: unknown): boolean {
  for (let cause = error; cause instanceof Error; cause = cause.cause) {
    if ('code' in cause && NEVER_LEFT.has(String(cause.code))) return true;
  }
  return false;
}

const LONGEST_READ = 60_000;

/** Gives connection problems the type the engine knows, and stops waiting for an answer that never comes. */
export function reportConnection(fetch: Fetch): Fetch {
  return async (url, init = {}) => {
    const isRead = (init.method ?? 'GET') === 'GET';
    try {
      return await fetch(url, isRead ? { ...init, signal: AbortSignal.timeout(LONGEST_READ) } : init);
    } catch (error) {
      throw neverLeft(error) ? new UnreachableError() : error;
    }
  };
}

/** Keeps one account's access token fresh. Requests that need a new one at the same time share it. */
export class TokenSource {
  readonly #renew: () => Promise<{ token: string; expiresAt: number }>;
  readonly #now: () => number;
  #current = { token: '', expiresAt: 0 };
  #renewal: Promise<string> | null = null;

  constructor(renew: () => Promise<{ token: string; expiresAt: number }>, now: () => number) {
    this.#renew = renew;
    this.#now = now;
  }

  async get(): Promise<string> {
    if (this.#now() < this.#current.expiresAt) return this.#current.token;
    this.#renewal ??= this.#renew()
      .then((renewed) => (this.#current = renewed).token)
      .finally(() => (this.#renewal = null));
    return this.#renewal;
  }

  /** The provider refused this token before its time was up. */
  drop(token: string): void {
    if (token === this.#current.token) this.#current = { token: '', expiresAt: 0 };
  }
}

/**
 * Adds the sign-in to requests that go to the provider's API. Addresses can come from a cursor that a page sent,
 * so every other server is refused. Upload addresses carry their own permission and get no token.
 */
export function withToken(
  fetch: Fetch,
  tokens: TokenSource,
  { api, upload }: { api: string; upload: RegExp | null },
): SendRequest {
  return async (url, init = {}) => {
    const { origin } = new URL(url);
    if (upload?.test(origin)) return fetch(url, { ...init, redirect: 'error' });
    if (origin !== api) {
      throw new ProviderError(400, 'foreign-address', 'This address does not belong to the mail provider.');
    }
    const attempt = async (token: string) => {
      const headers = new Headers(init.headers);
      headers.set('Authorization', `Bearer ${token}`);
      return fetch(url, { ...init, headers, redirect: 'error' });
    };
    const token = await tokens.get();
    const response = await attempt(token);
    if (response.status !== 401) return response;
    tokens.drop(token);
    return attempt(await tokens.get());
  };
}
