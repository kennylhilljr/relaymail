import { SearchIndex, type SearchDoc } from './search-index';

export type SearchRequest =
  | { type: 'upsert'; docs: readonly SearchDoc[] }
  | { type: 'remove'; ids: readonly string[] }
  | { type: 'search'; request: number; text: string };

export interface SearchReply {
  request: number;
  ids: string[];
}

const index = new SearchIndex();

self.onmessage = async ({ data }: MessageEvent<SearchRequest>) => {
  if (data.type === 'upsert') index.upsert(data.docs);
  else if (data.type === 'remove') index.remove(data.ids);
  else self.postMessage({ request: data.request, ids: await index.search(data.text) } satisfies SearchReply);
};
