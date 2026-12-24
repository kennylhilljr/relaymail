import type {
  Account,
  CollectionName,
  Collections,
  Label,
  MailEngine,
  Message,
  StoredTypes,
  SyncState,
  Thread,
  FolderMap,
} from '@relaymail/mail-core';
import { queryOptions, useQuery, type QueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { useRuntime } from './runtime-context';

export const messagesQuery = (engine: MailEngine, threadId: string) =>
  queryOptions({ queryKey: ['messages', threadId], queryFn: () => engine.messages(threadId) });

/** Cached reads are dropped as soon as the engine changes what they were read from. */
export function connectQueries(engine: MailEngine, queries: QueryClient): void {
  engine.subscribe(({ kinds, threadIds }) => {
    const changed = new Set(threadIds);
    const isStale = (threadId: unknown) => changed.size === 0 || changed.has(String(threadId));
    for (const kind of kinds) {
      void queries.invalidateQueries({
        queryKey: [kind],
        predicate: ({ queryKey }) => kind !== 'messages' || isStale(queryKey[1]),
      });
    }
  });
}

/** For what the engine keeps in memory. `read` has to return the same reference until something changes. */
function useEngine<T>(read: (engine: MailEngine) => T): T {
  const { engine } = useRuntime();
  const subscribe = useCallback((listener: () => void) => engine.subscribe(listener), [engine]);
  return useSyncExternalStore(subscribe, () => read(engine));
}

export const useThreads = (): readonly Thread[] => useEngine((engine) => engine.threads);
export const useFolders = (): FolderMap => useEngine((engine) => engine.folders);
export const useAccounts = (): ReadonlyMap<string, Account> => useEngine((engine) => engine.accounts);
export const useThread = (id: string | null): Thread | undefined =>
  useEngine((engine) => (id === null ? undefined : engine.thread(id)));
export const useSyncState = (accountId: string): SyncState =>
  useEngine((engine) => engine.syncState(accountId));

/** The user's own addresses in lower case. */
export function useMyEmails(): ReadonlySet<string> {
  const accounts = useAccounts();
  return useMemo(() => new Set([...accounts.values()].map(({ email }) => email.toLowerCase())), [accounts]);
}

function collectionQuery<Name extends CollectionName>(engine: MailEngine, name: Name) {
  const collections: Collections = engine.store;
  return queryOptions({ queryKey: [name], queryFn: () => collections[name].all() });
}

/** Reads what the first screen shows. Arriving later, it would push the rest around. */
export async function preload(engine: MailEngine, queries: QueryClient): Promise<void> {
  const names = ['labels', 'drafts', 'outbox', 'events', 'tasks'] as const;
  await Promise.all(names.map((name) => queries.prefetchQuery(collectionQuery(engine, name))));
}

const NOTHING: readonly never[] = [];

export function useCollection<Name extends CollectionName>(name: Name): readonly StoredTypes[Name][] {
  const { engine } = useRuntime();
  return useQuery(collectionQuery(engine, name)).data ?? NOTHING;
}

export function useLabels(): ReadonlyMap<string, Label> {
  const labels = useCollection('labels');
  return useMemo(() => new Map(labels.map((label) => [label.id, label])), [labels]);
}

export function useMessages(threadId: string): readonly Message[] | undefined {
  const { engine } = useRuntime();
  return useQuery(messagesQuery(engine, threadId)).data;
}
