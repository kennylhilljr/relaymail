import type { AiHostPolicy, AiProviderId, HostErrorCode } from '@relaymail/platform';
import { z } from 'zod';
import type { CloudProviderId } from './catalog';
import { ProviderIdSchema } from './schemas';

/**
 * What a host needs to enforce the AI policy itself, below the UI. Nothing in here may import the AI SDK. The Mac
 * app has the same rules in Rust, in src-tauri/src/policy.rs. The tests of both read fixtures/host-policy.json, so a
 * new rule starts there.
 */

const PRIVATE_IPV4 =
  /^(?:(?:127|10)(?:\.\d+){3}|192\.168(?:\.\d+){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d+){2}|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])(?:\.\d+){2})$/;
const PRIVATE_IPV6 = /^\[(?:::1|f[cd][\da-f]{2}:.*)\]$/;
/** Names without a dot, and endings that are reserved for private networks. */
const PRIVATE_NAME = /^[^.:[\]]+$|\.(?:localhost|local|internal|home\.arpa)$/;

/**
 * True for this machine and for addresses that exist only on the user's own network, including Tailscale's
 * 100.64.0.0/10. Takes `URL.hostname`, where odd spellings such as 0x7f.1 are normal addresses already.
 */
export function isPrivateHost(hostname: string): boolean {
  return PRIVATE_IPV4.test(hostname) || PRIVATE_IPV6.test(hostname) || PRIVATE_NAME.test(hostname);
}

/**
 * Ollama sends these to its own servers, whatever is installed: "glm-5:cloud", "gpt-oss:120b-cloud". It also asks
 * those servers when somebody wants to know more about such a model, so its own answer doesn't tell.
 */
export function isCloudName(model: string): boolean {
  return /:(?:[^/:]*-)?cloud\s*$/i.test(model);
}

export const DEFAULT_HOST_POLICY: AiHostPolicy = {
  localOnly: false,
  ollamaBaseUrl: 'http://localhost:11434',
};

/** The address of an Ollama server as people type it, turned into a base URL without `/api`. */
export const OllamaUrlSchema = z.string().transform((input, context) => {
  const text = input.trim();
  const address = /^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `http://${text}`;
  const url = URL.canParse(address) ? new URL(address) : null;
  if (!url || !/^https?:$/.test(url.protocol) || url.username || url.password || url.search || url.hash) {
    context.addIssue('Enter an address such as http://localhost:11434.');
    return z.NEVER;
  }
  // Ollama's own setting for "listen everywhere". It isn't an address to connect to.
  if (url.hostname === '0.0.0.0') url.hostname = '127.0.0.1';
  if (url.protocol === 'http:' && !isPrivateHost(url.hostname)) {
    context.addIssue('A server outside your own network needs https.');
    return z.NEVER;
  }
  return url.origin + url.pathname.replace(/\/+$/, '').replace(/\/(?:api|v1)$/, '');
});

export const HostPolicySchema = z.object({ localOnly: z.boolean(), ollamaBaseUrl: OllamaUrlSchema });

interface CloudApi {
  origin: string;
  /** The only calls RelayMail makes. A page that got hold of the host can't use the key for anything else. */
  paths: Record<'GET' | 'POST', RegExp>;
  authorize(key: string): [header: string, value: string];
}

export const CLOUD_APIS: Record<CloudProviderId, CloudApi> = {
  google: {
    origin: 'https://generativelanguage.googleapis.com',
    paths: {
      GET: /^\/v1beta\/models$/,
      POST: /^\/v1beta\/models\/[\w.-]+:streamGenerateContent$/,
    },
    authorize: (key) => ['x-goog-api-key', key],
  },
  anthropic: {
    origin: 'https://api.anthropic.com',
    paths: { GET: /^\/v1\/models$/, POST: /^\/v1\/messages$/ },
    authorize: (key) => ['x-api-key', key],
  },
  openai: {
    origin: 'https://api.openai.com',
    paths: { GET: /^\/v1\/models$/, POST: /^\/v1\/responses$/ },
    authorize: (key) => ['authorization', `Bearer ${key}`],
  },
};

/** The header that carries a key. For Ollama that is the token of a server that asks for one. */
export function authorize(provider: AiProviderId, key: string): [header: string, value: string] {
  return provider === 'ollama' ? ['authorization', `Bearer ${key}`] : CLOUD_APIS[provider].authorize(key);
}

/** The headers of a request that a host passes on. */
export const PASSED_HEADERS = ['content-type', 'accept', 'anthropic-version', 'anthropic-beta'] as const;

/** A key as people paste it. A header takes nothing but printable ASCII. */
export const ApiKeySchema = z
  .string()
  .trim()
  .regex(/^[!-~]{1,4000}$/, 'A key is one long word without spaces or accents.');

const OLLAMA_PATHS: Record<'GET' | 'POST', readonly string[]> = {
  GET: ['/api/tags', '/api/version'],
  POST: ['/api/show', '/api/pull', '/api/chat', '/api/embed'],
};

/** What the `fetch` of an `AiHost` rejects with. */
export class HostError extends Error {
  constructor(readonly code: HostErrorCode) {
    super(code);
  }
}

export type Refusal = Extract<HostErrorCode, 'local-only' | 'not-allowed'>;

export interface HostRequest {
  provider: AiProviderId;
  method: string;
  url: string;
  body: string | null;
}

/** Decides from the address alone. `refusalFor` is the complete check. */
export function checkAddress(
  { provider, method, url }: Omit<HostRequest, 'body'>,
  policy: AiHostPolicy,
): Refusal | null {
  if (method !== 'GET' && method !== 'POST') return 'not-allowed';
  const target = new URL(url);
  if (provider !== 'ollama') {
    if (policy.localOnly) return 'local-only';
    const { origin, paths } = CLOUD_APIS[provider];
    return target.origin === origin && paths[method].test(target.pathname) ? null : 'not-allowed';
  }
  if (!OLLAMA_PATHS[method].some((path) => policy.ollamaBaseUrl + path === target.href)) return 'not-allowed';
  return policy.localOnly && !isPrivateHost(target.hostname) ? 'local-only' : null;
}

const NamedSchema = z.object({ model: z.string() });
const ShowSchema = z.object({ remote_host: z.string().optional() });

/**
 * Says why a host must not send a request, or null when it may. In Local-Only Mode it also finds out where an Ollama
 * model runs, because Ollama can pass a request on to its own cloud.
 */
export async function refusalFor(
  request: HostRequest,
  policy: AiHostPolicy,
  send: (url: string, init: RequestInit) => Promise<Response>,
): Promise<Refusal | null> {
  const refusal = checkAddress(request, policy);
  const carriesMail = /\/api\/(?:chat|embed)$/.test(request.url);
  if (refusal || request.provider !== 'ollama' || !policy.localOnly || !carriesMail) return refusal;
  const { model } = NamedSchema.parse(JSON.parse(request.body ?? 'null'));
  if (isCloudName(model)) return 'local-only';
  // A model under any other name can stand for one in the cloud too, and Ollama says so.
  const response = await send(`${policy.ollamaBaseUrl}/api/show`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model }),
  });
  // The request itself will report that the model is missing.
  if (response.status === 404) return null;
  const answer: unknown = response.ok ? await response.json().catch(() => null) : null;
  const shown = ShowSchema.safeParse(answer).data;
  return shown && !shown.remote_host ? null : 'local-only';
}

/** What a web page asks the RelayMail server to send. */
export const PageRequestSchema = z.object({
  provider: ProviderIdSchema,
  method: z.string(),
  url: z.url(),
  headers: z.record(z.string(), z.string()),
  body: z.string().nullable(),
});
export type PageRequest = z.infer<typeof PageRequestSchema>;

/** Where the RelayMail server puts the status of the answer. Its own status says whether it sent the request at all. */
export const STATUS_HEADER = 'x-relaymail-status';
