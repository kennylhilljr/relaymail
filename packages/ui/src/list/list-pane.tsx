import { isInInbox, type Account, type FolderMap, type Label, type Thread } from '@relaymail/mail-core';
import { Archive, Clock, FolderInput, Inbox, MailOpen, SearchX, Tag, Trash2, X } from 'lucide-react';
import { useMemo } from 'react';
import { useAccounts, useFolders, useIsFilling, useLabels, useThreads } from '../app/queries';
import { useRuntime } from '../app/runtime-context';
import { useVisibleThreads } from '../app/visible-threads';
import { keysOf } from '../commands/commands';
import { EmptyState } from '../components/empty-state';
import { Button } from '../components/ui/button';
import { IconButton } from '../components/ui/icon-button';
import { Segmented } from '../components/ui/segmented';
import { CATEGORY_NAMES, plural } from '../lib/format';
import { useSettings } from '../state/settings';
import { placeOf, useUi, type AppView } from '../state/ui';
import { DraftList } from './draft-list';
import { OutboxList } from './outbox-list';
import { ThreadList } from './thread-list';

const PLAIN_TITLES = {
  starred: 'Starred',
  snoozed: 'Snoozed',
  sent: 'Sent',
  all: 'All mail',
  drafts: 'Drafts',
  scheduled: 'Scheduled',
  search: 'Search results',
  calendar: 'Calendar',
  notes: 'Notes',
} as const;

function titleOf(
  view: AppView,
  accounts: ReadonlyMap<string, Account>,
  folders: FolderMap,
  labels: ReadonlyMap<string, Label>,
): string {
  switch (view.kind) {
    case 'inbox':
      return (view.accountId && accounts.get(view.accountId)?.email) || 'Inbox';
    case 'folder':
      return folders.get(view.folderId)?.name ?? 'Folder';
    case 'label':
      return labels.get(view.labelId)?.name ?? 'Label';
    case 'category':
      return CATEGORY_NAMES[view.category];
    default:
      return PLAIN_TITLES[view.kind];
  }
}

function SelectionBar({ count }: { count: number }) {
  const { actions } = useRuntime();
  const pick = (picker: 'snooze' | 'label' | 'move') => () => useUi.setState({ picker });
  return (
    <>
      <span className="font-semibold tabular-nums">{count} selected</span>
      <div role="toolbar" aria-label="Selected conversations" className="ml-auto flex">
        <IconButton
          size="icon-sm"
          label="Archive"
          keys={keysOf('archive')}
          onClick={() => void actions.archive()}
        >
          <Archive />
        </IconButton>
        <IconButton size="icon-sm" label="Delete" keys={keysOf('trash')} onClick={() => void actions.trash()}>
          <Trash2 />
        </IconButton>
        <IconButton size="icon-sm" label="Snooze" keys={keysOf('snooze')} onClick={pick('snooze')}>
          <Clock />
        </IconButton>
        <IconButton size="icon-sm" label="Label" keys={keysOf('label')} onClick={pick('label')}>
          <Tag />
        </IconButton>
        <IconButton size="icon-sm" label="Move" keys={keysOf('move')} onClick={pick('move')}>
          <FolderInput />
        </IconButton>
        <IconButton
          size="icon-sm"
          label="Mark as read"
          keys={keysOf('read')}
          onClick={() => void actions.markRead(true)}
        >
          <MailOpen />
        </IconButton>
        <IconButton size="icon-sm" label="Clear selection" keys="Escape" onClick={() => actions.back()}>
          <X />
        </IconButton>
      </div>
    </>
  );
}

/** Splits the inbox into mail that matters and the rest. */
function InboxTabs({ view }: { view: Extract<AppView, { kind: 'inbox' }> }) {
  const { actions } = useRuntime();
  const threads = useThreads();
  const folders = useFolders();
  const unread = useMemo(() => {
    const own = (thread: Thread) =>
      thread.unreadCount > 0 &&
      isInInbox(thread, folders) &&
      (view.accountId === null || thread.accountId === view.accountId);
    const found = threads.filter(own);
    const focused = found.filter((thread) => thread.focused).length;
    return { focused, other: found.length - focused };
  }, [threads, folders, view.accountId]);
  return (
    <Segmented
      label="Inbox section"
      className="ml-auto"
      value={view.tab === 'other' ? 'other' : 'focused'}
      onValueChange={(tab) => actions.go({ ...view, tab })}
      options={[
        { value: 'focused', label: 'Focused', count: unread.focused },
        { value: 'other', label: 'Other', count: unread.other },
      ]}
    />
  );
}

function EmptyList({ view }: { view: AppView }) {
  const { actions } = useRuntime();
  const splitInbox = useSettings((settings) => settings.splitInbox);
  const isFilling = useIsFilling(view.kind === 'inbox' ? view.accountId : null);
  const hasOther = view.kind === 'inbox' && view.tab === 'focused' && splitInbox;
  if (useAccounts().size === 0) {
    return (
      <EmptyState icon={Inbox} title="No account yet">
        <Button size="sm" variant="outline" className="mt-1.5" onClick={actions.showAccounts}>
          Add an account
        </Button>
      </EmptyState>
    );
  }
  return (
    <EmptyState icon={Inbox} title={isFilling ? 'Your mail is on its way…' : 'Nothing here'}>
      {hasOther && !isFilling ? 'Less urgent mail is under Other.' : null}
    </EmptyState>
  );
}

export function ListPane({ wide }: { wide: boolean }) {
  const view = useUi((ui) => ui.view);
  const searchText = useUi((ui) => ui.searchText);
  const indexing = useUi((ui) => ui.indexing);
  const selected = useUi((ui) => ui.selectedIds.size);
  const splitInbox = useSettings((settings) => settings.splitInbox);
  const threads = useVisibleThreads();
  const title = titleOf(view, useAccounts(), useFolders(), useLabels());
  const place = view.kind === 'inbox' ? `${placeOf(view)}:${view.tab}` : placeOf(view);
  const hasThreads = view.kind !== 'drafts' && view.kind !== 'scheduled';

  let content;
  if (view.kind === 'drafts') content = <DraftList />;
  else if (view.kind === 'scheduled') content = <OutboxList />;
  else if (threads.length > 0) {
    // Every new search starts at the top.
    const key = view.kind === 'search' ? `search:${searchText}` : place;
    content = <ThreadList key={key} place={key} threads={threads} label={title} wide={wide} />;
  } else if (view.kind === 'search') {
    content = (
      <EmptyState icon={SearchX} title={`Nothing found for “${searchText}”`}>
        {indexing ? 'Older mail is still being prepared for search.' : 'Try fewer words, or a name.'}
      </EmptyState>
    );
  } else content = <EmptyList view={view} />;

  return (
    <section aria-label="Messages" className="flex h-full min-w-0 flex-col">
      <header className="flex h-11 shrink-0 items-center gap-2 border-b pr-2 pl-4">
        {selected > 0 ? (
          <SelectionBar count={selected} />
        ) : (
          <>
            <h1 className="truncate text-sm font-semibold">{title}</h1>
            {hasThreads && !(view.kind === 'inbox' && splitInbox) && (
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                {plural(threads.length, 'conversation')}
              </span>
            )}
            {view.kind === 'inbox' && splitInbox && <InboxTabs view={view} />}
          </>
        )}
      </header>
      {content}
    </section>
  );
}
