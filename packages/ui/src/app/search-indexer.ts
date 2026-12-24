import { toSearchDoc, type MailEngine, type Message, type SearchBackend } from '@relaymail/mail-core';

const BATCH = 250;

/**
 * Keeps the search index up to date. The index lives in memory, so all mail goes in again at every start, newest
 * first and in small batches that leave room for the interface.
 */
export function startIndexing(engine: MailEngine, search: SearchBackend, onReady: () => void): void {
  const waiting = new Set<string>();
  let running = false;

  async function indexBatch(): Promise<void> {
    const ids = [...waiting].slice(0, BATCH);
    for (const id of ids) waiting.delete(id);
    const byThread = new Map<string, Message[]>(ids.map((id) => [id, []]));
    for (const message of await engine.store.messagesInThreads(ids)) {
      byThread.get(message.threadId)?.push(message);
    }
    const threads = ids.flatMap((id) => engine.thread(id) ?? []);
    const known = new Set(threads.map((thread) => thread.id));
    search.upsert(threads.map((thread) => toSearchDoc(thread, byThread.get(thread.id) ?? [])));
    search.remove(ids.filter((id) => !known.has(id)));
  }

  async function run(): Promise<void> {
    if (running) return;
    running = true;
    try {
      while (waiting.size > 0) {
        await indexBatch();
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    } finally {
      running = false;
    }
    onReady();
  }

  engine.subscribe(({ threadIds }) => {
    if (threadIds.length === 0) return;
    for (const id of threadIds) waiting.add(id);
    void run();
  });
  const newestFirst = [...engine.threads].sort((a, b) => b.lastMessageAt - a.lastMessageAt);
  for (const { id } of newestFirst) waiting.add(id);
  void run();
}
