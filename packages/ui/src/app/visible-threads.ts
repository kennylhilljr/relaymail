import {
  isDiscarded,
  threadsInView,
  type FolderMap,
  type MailEngine,
  type Thread,
} from '@relaymail/mail-core';
import { useSettings } from '../state/settings';
import { useUi, type UiState } from '../state/ui';
import { useFolders, useThreads } from './queries';

type Screen = Pick<UiState, 'view' | 'searchIds' | 'searchText'>;
type Inputs = readonly [readonly Thread[], FolderMap, Screen['view'], readonly string[], string, boolean];

function compute([threads, folders, view, searchIds, searchText, splitInbox]: Inputs): readonly Thread[] {
  if (view.kind === 'drafts' || view.kind === 'scheduled') return [];
  if (view.kind === 'search') {
    // The result stays as it was found, so reading a message doesn't take it out of "is:unread".
    const byId = new Map(threads.map((thread) => [thread.id, thread]));
    const found = searchIds.flatMap((id) => byId.get(id) ?? []);
    if (/\bin:(?:trash|spam)\b/i.test(searchText)) return found;
    return found.filter((thread) => !isDiscarded(thread, folders));
  }
  if (view.kind === 'inbox' && !splitInbox) return threadsInView(threads, { ...view, tab: 'all' }, folders);
  return threadsInView(threads, view, folders);
}

let last: { inputs: Inputs; result: readonly Thread[] } | undefined;

/** The list and the keyboard commands ask for the same thing, so the latest answer is kept. */
function listThreads(inputs: Inputs): readonly Thread[] {
  const known = last;
  if (known && inputs.every((input, index) => input === known.inputs[index])) return known.result;
  const result = compute(inputs);
  last = { inputs, result };
  return result;
}

/** The conversations in the message list, in order. */
export function currentThreads(engine: MailEngine): readonly Thread[] {
  const { view, searchIds, searchText } = useUi.getState();
  const { splitInbox } = useSettings.getState();
  return listThreads([engine.threads, engine.folders, view, searchIds, searchText, splitInbox]);
}

export function useVisibleThreads(): readonly Thread[] {
  const threads = useThreads();
  const folders = useFolders();
  const view = useUi((ui) => ui.view);
  const searchIds = useUi((ui) => ui.searchIds);
  const searchText = useUi((ui) => ui.searchText);
  const splitInbox = useSettings((settings) => settings.splitInbox);
  return listThreads([threads, folders, view, searchIds, searchText, splitInbox]);
}
