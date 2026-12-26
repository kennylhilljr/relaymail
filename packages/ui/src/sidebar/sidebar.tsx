import { CategorySchema, type Account, type Folder, type FolderRole, type Label } from '@relaymail/mail-core';
import {
  Archive,
  CalendarClock,
  CalendarDays,
  ChevronRight,
  Clock,
  Folder as FolderIcon,
  Inbox,
  KeyRound,
  Mail,
  NotebookPen,
  OctagonAlert,
  PanelLeft,
  Pencil,
  Plus,
  Send,
  SquarePen,
  Star,
  Trash2,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import {
  useAccounts,
  useCollection,
  useFolders,
  useSyncState,
  useThreads,
  useWaitingMail,
} from '../app/queries';
import { useRuntime } from '../app/runtime-context';
import { CATEGORY_ICONS, keysOf } from '../commands/commands';
import { Button } from '../components/ui/button';
import { IconButton } from '../components/ui/icon-button';
import { cn } from '../lib/cn';
import { CATEGORY_NAMES } from '../lib/format';
import { toggleSidebar } from '../state/layout';
import { updateSettings, useSettings } from '../state/settings';
import { INBOX, type AppView } from '../state/ui';
import { branches } from './folder-tree';
import { NavItem, type NavItemProps } from './nav-item';
import { countUnread } from './unread-counts';

interface Place {
  view: AppView;
  label: string;
  icon: LucideIcon;
  command?: string;
}

const MAIN: readonly Place[] = [
  { view: INBOX, label: 'Inbox', icon: Inbox, command: 'go-inbox' },
  { view: { kind: 'starred' }, label: 'Starred', icon: Star, command: 'go-starred' },
  { view: { kind: 'snoozed' }, label: 'Snoozed', icon: Clock, command: 'go-snoozed' },
  { view: { kind: 'scheduled' }, label: 'Scheduled', icon: CalendarClock, command: 'go-scheduled' },
  { view: { kind: 'drafts' }, label: 'Drafts', icon: Pencil, command: 'go-drafts' },
  { view: { kind: 'sent' }, label: 'Sent', icon: Send, command: 'go-sent' },
  { view: { kind: 'all' }, label: 'All mail', icon: Mail, command: 'go-all' },
  { view: { kind: 'calendar' }, label: 'Calendar', icon: CalendarDays, command: 'go-calendar' },
  { view: { kind: 'notes' }, label: 'Notes', icon: NotebookPen, command: 'go-notes' },
];

const SMART: readonly Place[] = CategorySchema.options.map((category) => ({
  view: { kind: 'category', category },
  label: CATEGORY_NAMES[category],
  icon: CATEGORY_ICONS[category],
}));

const SYSTEM_FOLDERS: readonly { role: FolderRole; icon: LucideIcon }[] = [
  { role: 'archive', icon: Archive },
  { role: 'spam', icon: OctagonAlert },
  { role: 'trash', icon: Trash2 },
];

function Section({
  id,
  title,
  aside,
  children,
}: {
  id: string;
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  const isClosed = useSettings((settings) => settings.closedSections.includes(id));
  const toggle = () => {
    const { closedSections } = useSettings.getState();
    updateSettings({
      closedSections: isClosed ? closedSections.filter((item) => item !== id) : [...closedSections, id],
    });
  };
  return (
    <section className="mt-4">
      <h2>
        <button
          type="button"
          aria-expanded={!isClosed}
          onClick={toggle}
          className="flex h-6 w-full items-center gap-1 rounded-md px-1.5 text-left text-xs font-semibold text-muted-foreground hover:text-foreground"
        >
          <ChevronRight className={cn('size-3 transition-transform', !isClosed && 'rotate-90')} aria-hidden />
          <span className="min-w-0 flex-1 truncate">{title}</span>
          {aside}
        </button>
      </h2>
      {!isClosed && <div className="mt-0.5">{children}</div>}
    </section>
  );
}

/** A folder and everything inside it. */
function FolderBranch({
  folder,
  all,
  depth,
  item,
}: {
  folder: Folder;
  all: readonly Folder[];
  depth: number;
  item: (folder: Folder, icon: LucideIcon, depth: number) => ReactNode;
}) {
  return (
    <>
      {item(folder, FolderIcon, depth)}
      {all
        .filter(({ parentId }) => parentId === folder.id)
        .map((child) => (
          <FolderBranch key={child.id} folder={child} all={all} depth={depth + 1} item={item} />
        ))}
    </>
  );
}

function AccountSection({
  account,
  folders,
  labels,
  counts,
}: {
  account: Account;
  folders: readonly Folder[];
  labels: readonly Label[];
  counts: ReadonlyMap<string, number>;
}) {
  const { actions } = useRuntime();
  const { error, needsSignIn } = useSyncState(account.id);
  const custom = folders.filter(({ role }) => role === 'custom');
  const item = (folder: Folder, icon: LucideIcon, depth = 0) => (
    <NavItem
      key={folder.id}
      view={{ kind: 'folder', folderId: folder.id }}
      label={folder.name}
      icon={icon}
      depth={depth}
      count={folder.role === 'trash' ? undefined : counts.get(`folder:${folder.id}`)}
      onThreads={(ids) => void actions.moveTo(folder, ids)}
    />
  );
  return (
    <Section
      id={account.id}
      title={account.email}
      aside={
        error === null ? null : <TriangleAlert className="size-3.5 text-destructive" aria-label={error} />
      }
    >
      {needsSignIn && (
        <button
          type="button"
          onClick={actions.showAccounts}
          className="flex h-7.5 w-full items-center gap-2.5 rounded-md px-2 text-left font-medium text-destructive hover:bg-sidebar-accent"
        >
          <KeyRound className="size-4 shrink-0" aria-hidden />
          Sign in again
        </button>
      )}
      <NavItem
        view={{ kind: 'inbox', accountId: account.id, tab: 'focused' }}
        label="Inbox"
        icon={Inbox}
        count={counts.get(`inbox:${account.id}`)}
        onThreads={(ids) => void actions.toInbox(ids)}
      />
      {branches(custom).map((folder) => (
        <FolderBranch key={folder.id} folder={folder} all={custom} depth={0} item={item} />
      ))}
      {labels.map((label) => (
        <NavItem
          key={label.id}
          view={{ kind: 'label', labelId: label.id }}
          label={label.name}
          icon={label.color}
          onThreads={(ids) => void actions.setLabel(label, true, ids)}
        />
      ))}
      {SYSTEM_FOLDERS.flatMap(({ role, icon }) => {
        const folder = folders.find((candidate) => candidate.role === role);
        return folder ? [item(folder, icon)] : [];
      })}
    </Section>
  );
}

interface SidebarProps {
  iconOnly: boolean;
  /** On top of the mail, not next to it. */
  isOver: boolean;
}

export function Sidebar({ iconOnly, isOver }: SidebarProps) {
  const { actions, platform } = useRuntime();
  const accounts = useAccounts();
  const folders = useFolders();
  const threads = useThreads();
  const labels = useCollection('labels');
  const drafts = useCollection('drafts');
  const waiting = useWaitingMail();
  const counts = useMemo(() => countUnread(threads, folders), [threads, folders]);

  const countFor = ({ view }: Place): NavItemProps['count'] => {
    if (view.kind === 'drafts') return drafts.length;
    if (view.kind === 'scheduled') return waiting.length;
    if (view.kind === 'inbox') return counts.get('inbox:all');
    return view.kind === 'category' ? counts.get(`category:${view.category}`) : undefined;
  };
  const item = (place: Place) => (
    <NavItem
      key={place.label}
      view={place.view}
      label={place.label}
      icon={place.icon}
      count={countFor(place)}
      keys={place.command && keysOf(place.command)}
      iconOnly={iconOnly}
    />
  );
  // The window buttons of the Mac app sit on top of the sidebar.
  const isMac = platform.kind === 'macos';
  const iconWidth = isMac ? 'w-19' : 'w-14';

  return (
    <>
      {isOver && (
        <>
          {/* Leaves the mail where it was next to the icons. */}
          <div className={cn('shrink-0', iconWidth)} />
          <div aria-hidden className="absolute inset-0 z-35 bg-black/20" onClick={toggleSidebar} />
        </>
      )}
      <div
        className={cn(
          'flex h-full shrink-0 flex-col border-r',
          iconOnly ? iconWidth : 'w-58',
          isOver ? 'absolute top-0 left-0 z-35 bg-popover shadow-2xl' : 'bg-sidebar',
        )}
      >
        <div
          data-tauri-drag-region
          className={cn('flex h-12 shrink-0 items-center px-2.5', isMac ? 'justify-end' : 'justify-between')}
        >
          {!iconOnly && !isMac && (
            <span className="pl-1.5 text-sm font-semibold tracking-tight">RelayMail</span>
          )}
          {!(iconOnly && isMac) && (
            <IconButton
              label={iconOnly ? 'Show sidebar' : 'Hide sidebar'}
              keys={keysOf('sidebar')}
              side="right"
              onClick={toggleSidebar}
            >
              <PanelLeft />
            </IconButton>
          )}
        </div>
        <div className="px-2.5 pb-2">
          {iconOnly ? (
            <IconButton
              label="New message"
              keys={keysOf('compose')}
              side="right"
              variant="default"
              className="mx-auto flex size-9"
              onClick={() => actions.compose()}
            >
              <SquarePen />
            </IconButton>
          ) : (
            <Button className="w-full" onClick={() => actions.compose()}>
              <SquarePen aria-hidden />
              New message
            </Button>
          )}
        </div>
        <nav aria-label="Mailboxes" className="min-h-0 flex-1 overflow-y-auto px-2.5 pt-1 pb-4">
          {MAIN.map(item)}
          {iconOnly ? (
            <div className="mt-2 border-t pt-2">{SMART.map(item)}</div>
          ) : (
            <>
              <Section id="smart" title="Smart categories">
                {SMART.map(item)}
              </Section>
              {[...accounts.values()].map((account) => (
                <AccountSection
                  key={account.id}
                  account={account}
                  folders={[...folders.values()].filter(({ accountId }) => accountId === account.id)}
                  labels={labels.filter(({ accountId }) => accountId === account.id)}
                  counts={counts}
                />
              ))}
              <button
                type="button"
                onClick={actions.showAccounts}
                className="mt-4 flex h-7.5 w-full items-center gap-2.5 rounded-md px-2 text-left text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
              >
                <Plus className="size-4 shrink-0" aria-hidden />
                Add an account
              </button>
            </>
          )}
        </nav>
      </div>
    </>
  );
}
