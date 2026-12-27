import { SearchIndex, type SearchDoc, type SearchScope } from './search-index';

export type SearchRequest =
  | { type: 'upsert'; docs: readonly SearchDoc[] }
  | { type: 'remove'; ids: readonly string[] }
  | { type: 'search'; request: number; text: string; scope?: SearchScope };

export interface SearchReply {
  request: number;
  ids: string[];
}

const index = new SearchIndex();

self.onmessage = async ({ data }: MessageEvent<SearchRequest>) => {
  if (data.type === 'upsert') index.upsert(data.docs);
  else if (data.type === 'remove') index.remove(data.ids);
  else {
    const ids = await index.search(data.text, data.scope);
    self.postMessage({ request: data.request, ids } satisfies SearchReply);
  }
};
