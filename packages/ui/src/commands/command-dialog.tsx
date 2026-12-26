import type { Folder, FolderMap } from '@relaymail/mail-core';
import { Check, Clock, Folder as FolderIcon, Inbox, MessageCircleQuestionMark, Search } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { targetIds } from '../app/mail-actions';
import { useAccounts, useCollection, useFolders } from '../app/queries';
import { useRuntime } from '../app/runtime-context';
import { TimeForm } from '../components/time-form';
import { tint } from '../components/tinted';
import {
  Command as CommandMenu,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '../components/ui/command';
import { Dialog, DialogContent } from '../components/ui/dialog';
import { Kbd } from '../components/ui/kbd';
import { formatUpcoming } from '../lib/format';
import { laterTimes } from '../lib/snooze-times';
import { useNow } from '../lib/use-now';
import { useUi, type AppView, type PickerPage } from '../state/ui';
import { COMMAND_GROUPS, COMMANDS, type Command } from './commands';

const TITLES: Record<PickerPage, string> = {
  commands: 'Command palette',
  snooze: 'Snooze',
  label: 'Label',
  move: 'Move to folder',
};

const close = () => useUi.setState({ picker: null });

/** "Projects / Atlas" for a folder inside another one. */
function folderPath(folder: Folder, folders: FolderMap): string {
  const parent = folder.parentId === null ? undefined : folders.get(folder.parentId);
  return parent ? `${folderPath(parent, folders)} / ${folder.name}` : folder.name;
}

function Dot({ color }: { color: Parameters<typeof tint>[0] }) {
  return <span className="mx-[3px] size-2.5 shrink-0 rounded-full bg-(--tint)" style={tint(color)} />;
}

function Aside({ children }: { children: ReactNode }) {
  return <span className="ml-auto truncate pl-4 text-xs text-muted-foreground">{children}</span>;
}

/** The conversations a picker acts on, and the accounts they belong to. */
function useTargets() {
  const { engine } = useRuntime();
  const accounts = useAccounts();
  const threads = targetIds().flatMap((id) => engine.thread(id) ?? []);
  const accountIds = new Set(threads.map(({ accountId }) => accountId));
  return { threads, accounts: [...accounts.values()].filter(({ id }) => accountIds.has(id)) };
}

function CommandsPage() {
  const runtime = useRuntime();
  const ui = useUi();
  const accounts = useAccounts();
  const folders = useFolders();
  const labels = useCollection('labels');
  const [text, setText] = useState('');
  const hasDemo = [...accounts.values()].some(({ provider }) => provider === 'demo');
  const isOffered = (command: Command) =>
    !command.keyOnly && (!command.demoOnly || hasDemo) && (command.when?.(ui) ?? true);

  const run = (action: () => unknown) => {
    // An open dialog pulls the focus back, so it has to be gone before a command moves it elsewhere.
    flushSync(close);
    void action();
  };
  const choose = (command: Command) => {
    if (command.id in TITLES) command.run(runtime);
    else run(() => command.run(runtime));
  };
  const place = (id: string, name: string, accountId: string, view: AppView, icon: ReactNode) => (
    <CommandItem key={id} value={`${name} ${id}`} onSelect={() => run(() => runtime.actions.go(view))}>
      {icon}
      <span className="truncate">{name}</span>
      <Aside>{accounts.get(accountId)?.email}</Aside>
    </CommandItem>
  );
  return (
    <CommandMenu loop>
      <CommandInput placeholder="Type a command or a place" value={text} onValueChange={setText} />
      <CommandList>
        <CommandEmpty>Nothing matches.</CommandEmpty>
        {COMMAND_GROUPS.map((group) => (
          <CommandGroup key={group} heading={group}>
            {COMMANDS.filter((command) => command.group === group && isOffered(command)).map((command) => (
              <CommandItem key={command.id} value={command.title} onSelect={() => choose(command)}>
                <command.icon aria-hidden />
                {command.title}
                {command.keys?.[0] && (
                  <Kbd keys={command.keys[0]} className="ml-auto text-muted-foreground" />
                )}
              </CommandItem>
            ))}
          </CommandGroup>
        ))}
        <CommandGroup heading="Folders and labels">
          {[...folders.values()].map((folder) =>
            place(
              folder.id,
              folderPath(folder, folders),
              folder.accountId,
              { kind: 'folder', folderId: folder.id },
              <FolderIcon aria-hidden />,
            ),
          )}
          {labels.map((label) =>
            place(
              label.id,
              label.name,
              label.accountId,
              { kind: 'label', labelId: label.id },
              <Dot color={label.color} />,
            ),
          )}
        </CommandGroup>
        {text.trim() !== '' && (
          <CommandGroup heading="Search">
            <CommandItem
              value={`search mail for ${text}`}
              onSelect={() => run(() => runtime.actions.find(text.trim()))}
            >
              <Search aria-hidden />
              <span className="truncate">Search mail for “{text.trim()}”</span>
            </CommandItem>
            <CommandItem
              value={`ask about your mail ${text}`}
              onSelect={() => run(() => runtime.actions.askMail(text))}
            >
              <MessageCircleQuestionMark aria-hidden />
              <span className="truncate">Ask about your mail: “{text.trim()}”</span>
            </CommandItem>
          </CommandGroup>
        )}
      </CommandList>
    </CommandMenu>
  );
}

function SnoozePage() {
  const { actions } = useRuntime();
  const { threads } = useTargets();
  const now = useNow();
  const snooze = (time: number) => {
    close();
    void actions.snooze(time);
  };
  return (
    <>
      <CommandMenu loop>
        <CommandInput placeholder="Snooze until" />
        <CommandList>
          <CommandEmpty>Pick a date and time below.</CommandEmpty>
          {laterTimes(now).map(({ label, time }) => (
            <CommandItem key={label} value={label} onSelect={() => snooze(time)}>
              <Clock aria-hidden />
              {label}
              <Aside>{formatUpcoming(time, now)}</Aside>
            </CommandItem>
          ))}
          {threads.some(({ snoozedUntil }) => snoozedUntil !== null) && (
            <CommandItem
              value="Back to the inbox now"
              onSelect={() => {
                close();
                void actions.unsnooze();
              }}
            >
              <Inbox aria-hidden />
              Back to the inbox now
            </CommandItem>
          )}
        </CommandList>
      </CommandMenu>
      <div className="border-t p-3">
        <TimeForm label="Snooze until" action="Snooze" onPick={snooze} />
      </div>
    </>
  );
}

function LabelPage() {
  const { actions } = useRuntime();
  const { threads, accounts } = useTargets();
  const labels = useCollection('labels');
  return (
    <CommandMenu loop>
      <CommandInput placeholder="Add or remove a label" />
      <CommandList>
        <CommandEmpty>No label with that name.</CommandEmpty>
        {accounts.map((account) => (
          <CommandGroup key={account.id} heading={accounts.length > 1 ? account.email : undefined}>
            {labels
              .filter(({ accountId }) => accountId === account.id)
              .map((label) => {
                const own = threads.filter(({ accountId }) => accountId === account.id);
                const isOn = own.every(({ labelIds }) => labelIds.includes(label.id));
                return (
                  <CommandItem
                    key={label.id}
                    value={`${label.name} ${label.id}`}
                    onSelect={() => {
                      close();
                      void actions.setLabel(label, !isOn);
                    }}
                  >
                    <Dot color={label.color} />
                    {label.name}
                    {isOn && <Check className="ml-auto" aria-label="On" />}
                  </CommandItem>
                );
              })}
          </CommandGroup>
        ))}
      </CommandList>
    </CommandMenu>
  );
}

function MovePage() {
  const { actions } = useRuntime();
  const { accounts } = useTargets();
  const folders = useFolders();
  return (
    <CommandMenu loop>
      <CommandInput placeholder="Move to" />
      <CommandList>
        <CommandEmpty>No folder with that name.</CommandEmpty>
        {accounts.map((account) => (
          <CommandGroup key={account.id} heading={accounts.length > 1 ? account.email : undefined}>
            {[...folders.values()]
              .filter(({ accountId, role }) => accountId === account.id && role !== 'sent')
              .map((folder) => (
                <CommandItem
                  key={folder.id}
                  value={`${folderPath(folder, folders)} ${folder.id}`}
                  onSelect={() => {
                    close();
                    void actions.moveTo(folder);
                  }}
                >
                  <FolderIcon aria-hidden />
                  {folderPath(folder, folders)}
                </CommandItem>
              ))}
          </CommandGroup>
        ))}
      </CommandList>
    </CommandMenu>
  );
}

const PAGES: Record<PickerPage, () => ReactNode> = {
  commands: CommandsPage,
  snooze: SnoozePage,
  label: LabelPage,
  move: MovePage,
};

/** The command palette, and the lists for snoozing, labeling and moving. */
export function CommandDialog() {
  const picker = useUi((ui) => ui.picker);
  // Remembered, so the contents stay while the dialog fades out.
  const [page, setPage] = useState<PickerPage>('commands');
  if (picker !== null && picker !== page) setPage(picker);
  const Page = PAGES[page];
  return (
    <Dialog open={picker !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent bare title={TITLES[page]} className="top-[14vh] w-[min(92vw,560px)] translate-y-0">
        <Page />
      </DialogContent>
    </Dialog>
  );
}
