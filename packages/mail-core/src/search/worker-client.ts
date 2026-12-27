import type { SearchBackend } from './search-index';
import type { SearchReply, SearchRequest } from './search.worker';

interface Waiting {
  resolve: (ids: string[]) => void;
  reject: (error: Error) => void;
}

/** Runs the index off the main thread, so typing stays smooth while 10,000 threads are searched. */
export function createSearchWorker(): SearchBackend & { close(): void } {
  const worker = new Worker(new URL('./search.worker.ts', import.meta.url), { type: 'module' });
  const waiting = new Map<number, Waiting>();
  let lastRequest = 0;
  const post = (request: SearchRequest) => worker.postMessage(request);

  worker.onmessage = ({ data }: MessageEvent<SearchReply>) => {
    waiting.get(data.request)?.resolve(data.ids);
    waiting.delete(data.request);
  };
  worker.onerror = (event) => {
    for (const { reject } of waiting.values()) reject(new Error(`Search stopped working: ${event.message}`));
    waiting.clear();
  };

  return {
    upsert: (docs) => post({ type: 'upsert', docs }),
    remove: (ids) => post({ type: 'remove', ids }),
    search: (text, scope) =>
      new Promise((resolve, reject) => {
        const request = ++lastRequest;
        waiting.set(request, { resolve, reject });
        post({ type: 'search', request, text, scope });
      }),
    close: () => worker.terminate(),
  };
}
