import {
  toSearchDoc,
  type MailEngine,
  type Message,
  type SearchBackend,
  type Thread,
} from '@relaymail/mail-core';

const BATCH = 250;
/** How often a search on screen gets what has been added, in milliseconds. */
const REPORT_EVERY = 1000;

/** Changes whenever a message comes or goes. */
const versionOf = ({ lastMessageAt, messageCount, subject }: Thread) =>
  `${lastMessageAt} ${messageCount} ${subject}`;

/**
 * Keeps the search index up to date. The index lives in memory, so all mail goes in again at every start, newest
 * first and in small batches that leave room for the interface. `onProgress` hears about it now and then, and
 * whenever nothing is left to add.
 */
export function startIndexing(
  engine: MailEngine,
  search: SearchBackend,
  onProgress: (isDone: boolean) => void,
): void {
  const waiting = new Set<string>();
  /** The threads in the index, and which version of each. */
  const indexed = new Map<string, string>();
  let running = false;

  async function indexBatch(): Promise<void> {
    const ids = [...waiting].slice(0, BATCH);
    for (const id of ids) waiting.delete(id);
    const threads = ids.flatMap((id) => engine.thread(id) ?? []);
    const byThread = new Map<string, Message[]>(threads.map(({ id }) => [id, []]));
    for (const message of await engine.store.messagesInThreads([...byThread.keys()])) {
      byThread.get(message.threadId)?.push(message);
    }
    const gone = ids.filter((id) => !byThread.has(id));
    search.upsert(threads.map((thread) => toSearchDoc(thread, byThread.get(thread.id) ?? [])));
    search.remove(gone);
    for (const thread of threads) indexed.set(thread.id, versionOf(thread));
    for (const id of gone) indexed.delete(id);
  }

  async function run(): Promise<void> {
    if (running) return;
    running = true;
    let reportedAt = performance.now();
    try {
      while (waiting.size > 0) {
        await indexBatch();
        await new Promise((resolve) => setTimeout(resolve, 0));
        if (waiting.size === 0 || performance.now() - reportedAt < REPORT_EVERY) continue;
        onProgress(false);
        reportedAt = performance.now();
      }
    } finally {
      running = false;
    }
    onProgress(true);
  }

  /** What has changed since it was indexed. Another tab only tells that it has changed something. */
  function outdated(): string[] {
    const gone = [...indexed.keys()].filter((id) => !engine.thread(id));
    const changed = engine.threads.filter((thread) => indexed.get(thread.id) !== versionOf(thread));
    return [...gone, ...changed.map(({ id }) => id)];
  }

  engine.subscribe(({ threadIds, reloaded }) => {
    const ids = reloaded ? outdated() : threadIds;
    if (ids.length === 0) return;
    for (const id of ids) waiting.add(id);
    void run();
  });
  const newestFirst = [...engine.threads].sort((a, b) => b.lastMessageAt - a.lastMessageAt);
  for (const { id } of newestFirst) waiting.add(id);
  void run();
}
