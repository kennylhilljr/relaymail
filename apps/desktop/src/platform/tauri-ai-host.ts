import { ApiKeySchema, HostError, HostPolicySchema } from '@relaymail/ai-core/host';
import type { AiHost, HostErrorCode } from '@relaymail/platform';
import { Channel, invoke } from '@tauri-apps/api/core';

/** What Rust reports about a request, with the pieces of the answer in between. */
type RequestEvent =
  | { head: { status: number; headers: Record<string, string> } }
  | { failed: HostErrorCode }
  | 'done'
  | ArrayBuffer;

/** AI requests of the Mac app. Rust sends them, because the page has no network access of its own. */
export function createTauriAiHost(): AiHost {
  let lastId = 0;

  function send(request: object, signal: AbortSignal | null | undefined): Promise<Response> {
    const id = (lastId += 1);
    const stop = () => void invoke('stop_ai_request', { id });
    let isOver = false;
    let body!: ReadableStreamDefaultController<Uint8Array>;
    const stream = new ReadableStream<Uint8Array>({
      start: (controller) => void (body = controller),
      cancel() {
        isOver = true;
        stop();
      },
    });
    return new Promise((resolve, reject) => {
      const fail = (error: Error) => {
        if (isOver) return;
        isOver = true;
        body.error(error);
        reject(error);
      };
      const onAbort = () => {
        stop();
        fail(signal?.reason as Error);
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      const events = new Channel<RequestEvent>((event) => {
        // Some of it may still be on the way after the page has stopped the request.
        if (isOver) return;
        if (event instanceof ArrayBuffer) return body.enqueue(new Uint8Array(event));
        if (event !== 'done' && 'head' in event) return resolve(new Response(stream, event.head));
        signal?.removeEventListener('abort', onAbort);
        if (event !== 'done') return fail(new HostError(event.failed));
        isOver = true;
        body.close();
      });
      invoke('send_ai_request', { id, request, events }).catch((error: unknown) =>
        fail(new Error(String(error))),
      );
    });
  }

  return {
    async fetch(provider, url, { method = 'GET', headers, body, signal } = {}) {
      signal?.throwIfAborted();
      const request = {
        provider,
        method,
        url,
        headers: Object.fromEntries(new Headers(headers)),
        body: typeof body === 'string' ? body : null,
      };
      return send(request, signal);
    },
    getPolicy: async () => HostPolicySchema.parse(await invoke('ai_policy')),
    setPolicy: (patch) => invoke('set_ai_policy', { patch: HostPolicySchema.partial().parse(patch) }),
    keys: () => invoke('ai_keys'),
    saveKey: (provider, key) => invoke('save_ai_key', { provider, key: ApiKeySchema.parse(key) }),
    removeKey: (provider) => invoke('remove_ai_key', { provider }),
  };
}
