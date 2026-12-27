import { CalendarCheck, Keyboard, Search, Settings, Sparkles, X } from 'lucide-react';
import { useState, type KeyboardEvent } from 'react';
import { keysOf } from '../commands/commands';
import { IconButton } from '../components/ui/icon-button';
import { Kbd } from '../components/ui/kbd';
import { useThreadDrop } from '../lib/thread-drag';
import { togglePlan } from '../state/layout';
import { useSettings } from '../state/settings';
import { useUi } from '../state/ui';
import { useRuntime } from './runtime-context';

const EXAMPLES = ['from:sarah', 'has:attachment', 'is:unread', 'newer_than:7d', 'label:finance'];

function SearchBox() {
  const { actions } = useRuntime();
  const text = useUi((ui) => ui.searchText);
  const [isFocused, setIsFocused] = useState(false);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      void actions.find('');
      event.currentTarget.blur();
    } else if (event.key === 'Enter' || event.key === 'ArrowDown') {
      event.preventDefault();
      if (useUi.getState().activeId === null) actions.step(1);
      document.getElementById('thread-list')?.focus();
    }
  };

  return (
    <div role="search" className="relative w-full max-w-xl">
      <Search
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <input
        id="mail-search"
        type="text"
        aria-label="Search mail"
        placeholder="Search mail"
        autoComplete="off"
        spellCheck={false}
        value={text}
        onChange={(event) => void actions.find(event.target.value)}
        onKeyDown={onKeyDown}
        onFocus={() => setIsFocused(true)}
        onBlur={() => setIsFocused(false)}
        className="h-8 w-full rounded-lg border border-transparent bg-muted pr-9 pl-9 transition-colors placeholder:text-muted-foreground focus:border-input focus:bg-background"
      />
      {text === '' ? (
        <Kbd keys="/" className="absolute top-1/2 right-2.5 -translate-y-1/2 text-muted-foreground" />
      ) : (
        <IconButton
          label="Clear search"
          size="icon-sm"
          className="absolute top-0.5 right-0.5"
          onClick={() => void actions.find('')}
        >
          <X />
        </IconButton>
      )}
      {isFocused && text === '' && (
        <div className="absolute top-full right-0 left-0 z-30 mt-1.5 flex flex-wrap items-center gap-1.5 rounded-lg border bg-popover p-2.5 shadow-lg">
          <span className="mr-1 text-xs text-muted-foreground">Try</span>
          {EXAMPLES.map((example) => (
            <button
              key={example}
              type="button"
              // Keeps the focus in the search field.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => void actions.find(example)}
              className="rounded-md bg-accent px-2 py-1 font-mono text-xs hover:bg-selected"
            >
              {example}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function TopBar() {
  const { actions } = useRuntime();
  const assistantOpen = useUi((ui) => ui.assistantOpen);
  const planOpen = useSettings((settings) => settings.planOpen) && !assistantOpen;
  const { isOver, dropProps } = useThreadDrop((ids) => void actions.tasksFromThreads(ids));
  return (
    <header data-tauri-drag-region className="flex h-12 shrink-0 items-center gap-3 border-b px-3">
      <SearchBox />
      <div className="ml-auto flex items-center gap-0.5">
        <IconButton
          label="Assistant"
          keys={keysOf('ask')}
          aria-pressed={assistantOpen}
          onClick={() => useUi.setState({ assistantOpen: !assistantOpen })}
        >
          <Sparkles />
        </IconButton>
        <IconButton
          label="Calendar and tasks"
          keys={keysOf('plan')}
          aria-pressed={planOpen}
          className={isOver ? 'outline-2 outline-ring' : undefined}
          onClick={togglePlan}
          {...dropProps}
        >
          <CalendarCheck />
        </IconButton>
        <IconButton
          label="Keyboard shortcuts"
          keys={keysOf('shortcuts')}
          onClick={() => useUi.setState({ dialog: 'shortcuts' })}
        >
          <Keyboard />
        </IconButton>
        <IconButton
          label="Settings"
          keys={keysOf('settings')}
          onClick={() => useUi.setState({ dialog: 'settings' })}
        >
          <Settings />
        </IconButton>
      </div>
    </header>
  );
}
