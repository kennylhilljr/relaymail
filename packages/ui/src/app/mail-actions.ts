import {
  findThreads,
  isDiscarded,
  isEmptyQuery,
  parseQuery,
  siblingIds,
  type Folder,
  type Label,
  type Message,
  type Thread,
  type ThreadAction,
} from '@relaymail/mail-core';
import { toast } from 'sonner';
import { formatUpcoming } from '../lib/format';
import { readerCoversList } from '../state/layout';
import { INBOX, useUi, type AppView } from '../state/ui';
import { messagesQuery } from './queries';
import type { Services } from './runtime';
import { offerUndo } from './undo';
import { currentThreads } from './visible-threads';

/** "Archived" for one conversation, "3 conversations archived" for more. */
function describe(count: number, done: string): string {
  return count === 1 ? done.charAt(0).toUpperCase() + done.slice(1) : `${count} conversations ${done}`;
}

/** What the user has checked, or else the highlighted conversation. */
export function targetIds(): string[] {
  const { selectedIds, activeId } = useUi.getState();
  if (selectedIds.size > 0) return [...selectedIds];
  return activeId === null ? [] : [activeId];
}

export type MailActions = ReturnType<typeof createMailActions>;

/** Everything the user can do to conversations. Buttons, keys and drag and drop all end up here. */
export function createMailActions({ engine, search, queries }: Services) {
  let latestSearch = 0;
  let viewBeforeSearch: AppView = INBOX;

  /** Closes and deselects conversations that no longer exist. */
  function dropMissing(): void {
    const { activeId, selectedIds } = useUi.getState();
    const isMissing = (id: string) => engine.thread(id) === undefined;
    if (activeId !== null && isMissing(activeId)) useUi.setState({ activeId: null, reading: false });
    if ([...selectedIds].some(isMissing)) {
      useUi.setState({ selectedIds: new Set([...selectedIds].filter((id) => !isMissing(id))) });
    }
  }
  engine.subscribe(({ kinds }) => {
    // Something else than the user can have deleted them. If it was the user, `keepPlace` has opened the next one by
    // the time this runs.
    if (kinds.has('threads')) setTimeout(dropMissing);
  });

  /** When the open conversation leaves the list, the next one takes its place. */
  function keepPlace(before: readonly Thread[]): void {
    const after = new Set(currentThreads(engine).map(({ id }) => id));
    const { activeId, selectedIds } = useUi.getState();
    useUi.setState({ selectedIds: new Set([...selectedIds].filter((id) => after.has(id))) });
    const index = before.findIndex(({ id }) => id === activeId);
    if (index === -1 || activeId === null || after.has(activeId)) return;
    const isLeft = ({ id }: Thread) => after.has(id);
    const next = before.slice(index).find(isLeft) ?? before.slice(0, index).findLast(isLeft);
    useUi.setState({ activeId: next?.id ?? null, reading: false });
  }

  async function perform(
    ids: readonly string[],
    action: ThreadAction,
    done?: string,
    messageIds?: readonly string[],
  ): Promise<void> {
    if (ids.length === 0) return;
    const before = currentThreads(engine);
    try {
      const undo = await engine.act(ids, action, messageIds);
      keepPlace(before);
      if (done) offerUndo(describe(ids.length, done), undo);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'That did not work.');
    }
  }

  /** Files conversations in categories and inbox tabs, with one undo for all of them. */
  async function sort(
    choices: ReadonlyMap<string, Pick<Thread, 'category' | 'focused'>>,
    by: 'ai' | 'user',
    done: string,
  ): Promise<void> {
    const before = currentThreads(engine);
    const undos = await Promise.all(
      [...choices].map(([id, { category, focused }]) =>
        engine.act([id], { type: 'sort', category, focused, by }),
      ),
    );
    keepPlace(before);
    offerUndo(describe(choices.size, done), () => Promise.all(undos.map((undo) => undo())));
  }

  /** Folders and labels belong to one account, so conversations from other accounts are left out. */
  function ownedBy(accountId: string, ids: readonly string[]): string[] {
    const own = ids.filter((id) => engine.thread(id)?.accountId === accountId);
    if (own.length < ids.length) {
      const account = engine.accounts.get(accountId);
      toast(`Only mail from ${account?.email ?? 'the same account'} can go there.`);
    }
    return own;
  }

  function activate(id: string): void {
    useUi.setState({ activeId: id, anchorId: id });
    const list = currentThreads(engine);
    const index = list.findIndex((thread) => thread.id === id);
    // The neighbors are likely next, so their messages are read ahead.
    for (const neighbor of [list[index + 1], list[index - 1]]) {
      if (neighbor) void queries.prefetchQuery(messagesQuery(engine, neighbor.id));
    }
  }

  function go(view: AppView): void {
    latestSearch += 1;
    useUi.setState({
      view,
      activeId: null,
      reading: false,
      selectedIds: new Set(),
      anchorId: null,
      searchText: '',
      searchIds: [],
      sidebarOver: false,
    });
  }

  /** The ids of matching conversations. Those that `shown` returns once the index has answered stay in. */
  async function lookUp(text: string, shown: () => readonly string[]): Promise<string[]> {
    const query = parseQuery(text);
    const [ranked, labels] = await Promise.all([
      query.text ? search.search(query.text, { role: query.role }) : [],
      engine.store.labels.all(),
    ]);
    const found = findThreads(
      query,
      new Map(engine.threads.map((thread) => [thread.id, thread])),
      ranked,
      engine.folders,
      new Map(labels.map((label) => [label.id, label])),
      new Set(shown()),
    );
    return found.map(({ id }) => id);
  }

  async function find(text: string): Promise<void> {
    const { view } = useUi.getState();
    if (view.kind !== 'search') viewBeforeSearch = view;
    if (isEmptyQuery(text)) return go(viewBeforeSearch);
    latestSearch += 1;
    const request = latestSearch;
    useUi.setState({ searchText: text });
    const searchIds = await lookUp(text, () => []);
    if (request !== latestSearch) return;
    useUi.setState(({ activeId }) => ({
      view: { kind: 'search' },
      searchIds,
      activeId: searchIds.find((id) => id === activeId) ?? null,
      reading: false,
      selectedIds: new Set<string>(),
    }));
  }

  /** Adds mail that has arrived since to the search on screen. */
  async function refreshSearch(): Promise<void> {
    const { searchText } = useUi.getState();
    if (searchText === '') return;
    const request = latestSearch;
    const searchIds = await lookUp(searchText, () => useUi.getState().searchIds);
    if (request === latestSearch) useUi.setState({ searchIds });
  }

  function toggleSelected(id: string): void {
    useUi.setState(({ selectedIds }) => {
      const next = new Set(selectedIds);
      if (!next.delete(id)) next.add(id);
      return { selectedIds: next, anchorId: id };
    });
  }

  function open(id: string): void {
    activate(id);
    useUi.setState({ reading: true });
  }

  return {
    go,
    find,
    refreshSearch,
    activate,
    perform,
    sort,
    toggleSelected,
    open,
    /** Opens a conversation from somewhere else in the app, in a list that has it. */
    reveal(threadId: string) {
      // It may have been deleted or brought back since, and then its thread is another one.
      const [thread] = [threadId, ...siblingIds(threadId)].flatMap((id) => engine.thread(id) ?? []);
      if (!thread) return void toast('That conversation is no longer here.');
      if (!currentThreads(engine).some(({ id }) => id === thread.id)) {
        // What was deleted is only listed in its folder.
        const folderId = isDiscarded(thread, engine.folders) ? thread.folderIds[0] : undefined;
        go(folderId === undefined ? { kind: 'all' } : { kind: 'folder', folderId });
      }
      open(thread.id);
    },
    step(by: 1 | -1) {
      const list = currentThreads(engine);
      const index = list.findIndex(({ id }) => id === useUi.getState().activeId);
      const next = index === -1 ? list[0] : list[index + by];
      if (next) activate(next.id);
    },
    /** One step out: the sidebar over the mail first, then the selection, the open conversation and the search. */
    back() {
      const { sidebarOver, selectedIds, reading, view } = useUi.getState();
      if (sidebarOver) useUi.setState({ sidebarOver: false });
      else if (selectedIds.size > 0) useUi.setState({ selectedIds: new Set() });
      else if (reading && readerCoversList()) useUi.setState({ reading: false });
      else if (view.kind === 'search') go(viewBeforeSearch);
    },
    selectTo(id: string) {
      const list = currentThreads(engine);
      const from = list.findIndex((thread) => thread.id === useUi.getState().anchorId);
      const to = list.findIndex((thread) => thread.id === id);
      if (from === -1 || to === -1) return toggleSelected(id);
      const range = list.slice(Math.min(from, to), Math.max(from, to) + 1);
      useUi.setState(({ selectedIds }) => ({
        selectedIds: new Set([...selectedIds, ...range.map((thread) => thread.id)]),
      }));
    },
    selectAll() {
      useUi.setState({ selectedIds: new Set(currentThreads(engine).map(({ id }) => id)) });
    },
    archive: (ids = targetIds()) => perform(ids, { type: 'move', to: { role: 'archive' } }, 'archived'),
    trash: (ids = targetIds()) => perform(ids, { type: 'move', to: { role: 'trash' } }, 'moved to Trash'),
    spam: (ids = targetIds()) => perform(ids, { type: 'move', to: { role: 'spam' } }, 'marked as spam'),
    toInbox: (ids = targetIds()) => perform(ids, { type: 'move', to: { role: 'inbox' } }, 'moved to Inbox'),
    /** Brings back one message that was deleted or marked as spam. */
    restore: ({ id, threadId }: Message) =>
      perform([threadId], { type: 'move', to: { role: 'inbox' } }, 'moved to Inbox', [id]),
    moveTo(folder: Folder, ids = targetIds()) {
      return perform(
        ownedBy(folder.accountId, ids),
        { type: 'move', to: { folderId: folder.id } },
        `moved to ${folder.name}`,
      );
    },
    setLabel(label: Label, on: boolean, ids = targetIds()) {
      return perform(
        ownedBy(label.accountId, ids),
        { type: 'label', labelId: label.id, on },
        on ? `labeled ${label.name}` : `no longer labeled ${label.name}`,
      );
    },
    snooze: (until: number, ids = targetIds()) =>
      perform(ids, { type: 'snooze', until }, `snoozed until ${formatUpcoming(until, Date.now())}`),
    unsnooze: (ids = targetIds()) => perform(ids, { type: 'snooze', until: null }, 'back in the inbox'),
    markRead: (read: boolean, ids = targetIds()) =>
      perform(ids, { type: 'read', read }, read ? 'marked as read' : 'marked as unread'),
    toggleStar(ids = targetIds()) {
      const starred = ids.some((id) => engine.thread(id)?.starred === false);
      return perform(ids, { type: 'star', starred });
    },
    setFocused(focused: boolean, ids = targetIds()) {
      const threads = ids.flatMap((id) => engine.thread(id) ?? []);
      const choices = new Map(threads.map(({ id, category }) => [id, { category, focused }]));
      return sort(choices, 'user', focused ? 'moved to Focused' : 'moved to Other');
    },
    syncAll: () => Promise.all([...engine.accounts.keys()].map((id) => engine.sync(id))),
  };
}
