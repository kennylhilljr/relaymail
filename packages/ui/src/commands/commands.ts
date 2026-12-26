import { CategorySchema, createDemoArrival, type Category } from '@relaymail/mail-core';
import {
  Archive,
  ArrowDown,
  ArrowUp,
  AtSign,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  CircleHelp,
  Clock,
  Command as CommandIcon,
  CornerUpLeft,
  Cpu,
  Forward,
  FolderInput,
  Inbox,
  Info,
  ListChecks,
  ListTodo,
  Mail,
  MailOpen,
  MailPlus,
  MessageCircleQuestionMark,
  MessageSquareReply,
  Monitor,
  Moon,
  Newspaper,
  NotebookPen,
  OctagonAlert,
  PanelBottom,
  PanelLeft,
  PanelRight,
  Pencil,
  Receipt,
  RefreshCw,
  Reply,
  ReplyAll,
  Rows3,
  ScrollText,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Star,
  Sun,
  Tag,
  Tags,
  Trash2,
  Undo2,
  X,
  type LucideIcon,
} from 'lucide-react';
import { openSettings } from '../ai/models';
import { focusedComposerId } from '../app/compose-actions';
import type { Runtime } from '../app/runtime';
import { CATEGORY_NAMES } from '../lib/format';
import { togglePlan, toggleSidebar } from '../state/layout';
import { updateSettings, useSettings } from '../state/settings';
import { INBOX, useUi, type AppView, type UiState } from '../state/ui';

export const COMMAND_GROUPS = ['Conversation', 'Write', 'Go to', 'View', 'App'] as const;

export interface Command {
  id: string;
  title: string;
  group: (typeof COMMAND_GROUPS)[number];
  icon: LucideIcon;
  /** Every way to press it: a character, 'mod+k', or a sequence such as 'g i'. The first one is shown. */
  keys?: readonly string[];
  /** Runs even while the user is typing. Only for Escape and shortcuts with Cmd or Ctrl. */
  whileTyping?: boolean;
  /** Runs again while the key is held down. */
  repeats?: boolean;
  /** Not in the palette, because it only makes sense as a key. */
  keyOnly?: boolean;
  /** Only offered while there is a demo account. */
  demoOnly?: boolean;
  when?: (ui: UiState) => boolean;
  run: (runtime: Runtime) => unknown;
}

export const CATEGORY_ICONS: Record<Category, LucideIcon> = {
  'needs-reply': Reply,
  fyi: Info,
  newsletter: Newspaper,
  receipt: Receipt,
};

const hasTarget = (ui: UiState) => ui.selectedIds.size > 0 || ui.activeId !== null;
const hasActive = (ui: UiState) => ui.activeId !== null;
/** While several are selected, no conversation is on screen, and an answer would open out of sight. */
const canAnswer = (ui: UiState) => ui.activeId !== null && ui.selectedIds.size < 2;
const goTo = (view: AppView) => (runtime: Runtime) => runtime.actions.go(view);

export function focusSearch(): void {
  document.getElementById('mail-search')?.focus();
}

/** Opens the panel for questions. Its field takes the focus by itself when it is new. */
export function askAboutMail(): void {
  useUi.setState({ assistantOpen: true });
  document.getElementById('assistant-question')?.focus();
}

/** For what a model writes about the open conversation. */
const withActive = (run: (threadId: string, runtime: Runtime) => unknown) => (runtime: Runtime) => {
  const { activeId } = useUi.getState();
  if (activeId) void run(activeId, runtime);
};

/**
 * Every keyboard shortcut in the app. The palette and the shortcut list are drawn from here, so a command added
 * here shows up in both.
 */
export const COMMANDS: readonly Command[] = [
  {
    id: 'next',
    title: 'Next conversation',
    group: 'Go to',
    icon: ArrowDown,
    keys: ['j', 'ArrowDown'],
    repeats: true,
    keyOnly: true,
    run: ({ actions }) => actions.step(1),
  },
  {
    id: 'previous',
    title: 'Previous conversation',
    group: 'Go to',
    icon: ArrowUp,
    keys: ['k', 'ArrowUp'],
    repeats: true,
    keyOnly: true,
    run: ({ actions }) => actions.step(-1),
  },
  {
    id: 'open',
    title: 'Open conversation',
    group: 'Go to',
    icon: MailOpen,
    keys: ['o', 'Enter'],
    keyOnly: true,
    when: hasActive,
    run: ({ actions }) => {
      const { activeId } = useUi.getState();
      if (activeId) actions.open(activeId);
    },
  },
  {
    id: 'back',
    title: 'Back to the list',
    group: 'Go to',
    icon: CornerUpLeft,
    keys: ['u', 'Escape'],
    keyOnly: true,
    run: ({ actions }) => actions.back(),
  },
  {
    id: 'archive',
    title: 'Archive',
    group: 'Conversation',
    icon: Archive,
    keys: ['e'],
    when: hasTarget,
    run: ({ actions }) => actions.archive(),
  },
  {
    id: 'trash',
    title: 'Delete',
    group: 'Conversation',
    icon: Trash2,
    keys: ['#'],
    when: hasTarget,
    run: ({ actions }) => actions.trash(),
  },
  {
    id: 'snooze',
    title: 'Snooze…',
    group: 'Conversation',
    icon: Clock,
    keys: ['s', 'b'],
    when: hasTarget,
    run: () => useUi.setState({ picker: 'snooze' }),
  },
  {
    id: 'label',
    title: 'Label…',
    group: 'Conversation',
    icon: Tag,
    keys: ['l'],
    when: hasTarget,
    run: () => useUi.setState({ picker: 'label' }),
  },
  {
    id: 'move',
    title: 'Move to folder…',
    group: 'Conversation',
    icon: FolderInput,
    keys: ['v'],
    when: hasTarget,
    run: () => useUi.setState({ picker: 'move' }),
  },
  {
    id: 'star',
    title: 'Add or remove star',
    group: 'Conversation',
    icon: Star,
    keys: ['S'],
    when: hasTarget,
    run: ({ actions }) => actions.toggleStar(),
  },
  {
    id: 'read',
    title: 'Mark as read',
    group: 'Conversation',
    icon: MailOpen,
    keys: ['I'],
    when: hasTarget,
    run: ({ actions }) => actions.markRead(true),
  },
  {
    id: 'unread',
    title: 'Mark as unread',
    group: 'Conversation',
    icon: Mail,
    keys: ['U'],
    when: hasTarget,
    run: ({ actions }) => actions.markRead(false),
  },
  {
    id: 'task',
    title: 'Add to tasks',
    group: 'Conversation',
    icon: ListTodo,
    keys: ['t'],
    when: hasTarget,
    run: ({ actions }) => actions.tasksFromThreads(),
  },
  {
    id: 'event',
    title: 'Plan an event',
    group: 'Conversation',
    icon: CalendarPlus,
    keys: ['T'],
    run: ({ actions }) => actions.planEvent(useUi.getState().activeId),
  },
  {
    id: 'note',
    title: 'Add to notes',
    group: 'Conversation',
    icon: NotebookPen,
    keys: ['n'],
    when: canAnswer,
    run: withActive((id, { actions }) => actions.noteFromThread(id)),
  },
  {
    id: 'summarize',
    title: 'Summarize',
    group: 'Conversation',
    icon: ScrollText,
    keys: ['i'],
    when: canAnswer,
    run: withActive((id, { actions }) => actions.openSummary(id)),
  },
  {
    id: 'action-items',
    title: 'Find action items',
    group: 'Conversation',
    icon: ListChecks,
    when: canAnswer,
    run: withActive((id, { actions }) => actions.openActionItems(id)),
  },
  {
    id: 'sort-ai',
    title: 'Sort with AI',
    group: 'Conversation',
    icon: Tags,
    when: hasTarget,
    run: ({ actions }) => actions.sortWithAi(),
  },
  {
    id: 'select',
    title: 'Select or deselect',
    group: 'Conversation',
    icon: ListChecks,
    keys: ['x'],
    when: hasActive,
    run: ({ actions }) => {
      const { activeId } = useUi.getState();
      if (activeId) actions.toggleSelected(activeId);
    },
  },
  {
    id: 'select-all',
    title: 'Select all in this list',
    group: 'Conversation',
    icon: ListChecks,
    run: ({ actions }) => actions.selectAll(),
  },
  {
    id: 'inbox',
    title: 'Move to Inbox',
    group: 'Conversation',
    icon: Inbox,
    when: hasTarget,
    run: ({ actions }) => actions.toInbox(),
  },
  {
    id: 'focused',
    title: 'Move to Focused',
    group: 'Conversation',
    icon: Inbox,
    when: hasTarget,
    run: ({ actions }) => actions.setFocused(true),
  },
  {
    id: 'other',
    title: 'Move to Other',
    group: 'Conversation',
    icon: Inbox,
    when: hasTarget,
    run: ({ actions }) => actions.setFocused(false),
  },
  {
    id: 'spam',
    title: 'Mark as spam',
    group: 'Conversation',
    icon: OctagonAlert,
    keys: ['!'],
    when: hasTarget,
    run: ({ actions }) => actions.spam(),
  },
  {
    id: 'compose',
    title: 'New message',
    group: 'Write',
    icon: Pencil,
    keys: ['c'],
    run: ({ actions }) => actions.compose(),
  },
  {
    id: 'new-note',
    title: 'New note',
    group: 'Write',
    icon: NotebookPen,
    run: ({ actions }) => actions.newNote(),
  },
  {
    id: 'reply',
    title: 'Reply',
    group: 'Write',
    icon: Reply,
    keys: ['r'],
    when: canAnswer,
    run: ({ actions }) => actions.reply('reply'),
  },
  {
    id: 'reply-all',
    title: 'Reply to all',
    group: 'Write',
    icon: ReplyAll,
    keys: ['a'],
    when: canAnswer,
    run: ({ actions }) => actions.reply('reply-all'),
  },
  {
    id: 'forward',
    title: 'Forward',
    group: 'Write',
    icon: Forward,
    keys: ['f'],
    when: canAnswer,
    run: ({ actions }) => actions.forward(),
  },
  {
    id: 'suggest',
    title: 'Suggest replies',
    group: 'Write',
    icon: MessageSquareReply,
    when: canAnswer,
    run: withActive((id, { actions }) => actions.openSuggestions(id)),
  },
  {
    id: 'send',
    title: 'Send the message you are writing',
    group: 'Write',
    icon: Send,
    keys: ['mod+Enter'],
    whileTyping: true,
    keyOnly: true,
    when: () => focusedComposerId() !== null,
    run: ({ actions }) => {
      const id = focusedComposerId();
      return id && actions.send(id);
    },
  },
  {
    id: 'close-composer',
    title: 'Save the draft and close it',
    group: 'Write',
    icon: X,
    keys: ['Escape'],
    whileTyping: true,
    keyOnly: true,
    when: () => focusedComposerId() !== null,
    run: ({ actions }) => {
      const id = focusedComposerId();
      if (id) actions.closeComposer(id);
    },
  },
  {
    id: 'search',
    title: 'Search mail',
    group: 'Go to',
    icon: Search,
    keys: ['/'],
    keyOnly: true,
    run: focusSearch,
  },
  {
    id: 'ask',
    title: 'Ask about your mail',
    group: 'Go to',
    icon: MessageCircleQuestionMark,
    keys: ['q'],
    run: askAboutMail,
  },
  { id: 'go-inbox', title: 'Inbox', group: 'Go to', icon: Inbox, keys: ['g i'], run: goTo(INBOX) },
  {
    id: 'go-starred',
    title: 'Starred',
    group: 'Go to',
    icon: Star,
    keys: ['g s'],
    run: goTo({ kind: 'starred' }),
  },
  {
    id: 'go-snoozed',
    title: 'Snoozed',
    group: 'Go to',
    icon: Clock,
    keys: ['g z'],
    run: goTo({ kind: 'snoozed' }),
  },
  { id: 'go-sent', title: 'Sent', group: 'Go to', icon: Send, keys: ['g t'], run: goTo({ kind: 'sent' }) },
  {
    id: 'go-drafts',
    title: 'Drafts',
    group: 'Go to',
    icon: Pencil,
    keys: ['g d'],
    run: goTo({ kind: 'drafts' }),
  },
  {
    id: 'go-scheduled',
    title: 'Scheduled',
    group: 'Go to',
    icon: CalendarClock,
    keys: ['g c'],
    run: goTo({ kind: 'scheduled' }),
  },
  { id: 'go-all', title: 'All mail', group: 'Go to', icon: Mail, keys: ['g a'], run: goTo({ kind: 'all' }) },
  {
    id: 'go-calendar',
    title: 'Calendar',
    group: 'Go to',
    icon: CalendarDays,
    keys: ['g l'],
    run: goTo({ kind: 'calendar' }),
  },
  {
    id: 'go-notes',
    title: 'Notes',
    group: 'Go to',
    icon: NotebookPen,
    keys: ['g n'],
    run: goTo({ kind: 'notes' }),
  },
  ...CategorySchema.options.map((category): Command => ({
    id: `go-${category}`,
    title: CATEGORY_NAMES[category],
    group: 'Go to',
    icon: CATEGORY_ICONS[category],
    run: goTo({ kind: 'category', category }),
  })),
  {
    id: 'undo',
    title: 'Undo',
    group: 'App',
    icon: Undo2,
    keys: ['z'],
    when: (ui) => ui.undo !== null,
    run: () => useUi.getState().undo?.(),
  },
  {
    id: 'palette',
    title: 'Command palette',
    group: 'App',
    icon: CommandIcon,
    keys: ['mod+k'],
    whileTyping: true,
    keyOnly: true,
    run: () => useUi.setState(({ picker }) => ({ picker: picker === 'commands' ? null : 'commands' })),
  },
  {
    id: 'shortcuts',
    title: 'Keyboard shortcuts',
    group: 'App',
    icon: CircleHelp,
    keys: ['?'],
    run: () => useUi.setState({ dialog: 'shortcuts' }),
  },
  {
    id: 'settings',
    title: 'Settings',
    group: 'App',
    icon: Settings,
    keys: ['mod+,'],
    whileTyping: true,
    run: () => useUi.setState({ dialog: 'settings' }),
  },
  {
    id: 'accounts',
    title: 'Add or remove an account',
    group: 'App',
    icon: AtSign,
    run: ({ actions }) => actions.showAccounts(),
  },
  {
    id: 'models',
    title: 'Set up AI models',
    group: 'App',
    icon: Cpu,
    run: () => openSettings('models'),
  },
  {
    id: 'local-only',
    title: 'Switch Local-Only Mode on or off',
    group: 'App',
    icon: ShieldCheck,
    run: ({ actions }) => actions.toggleLocalOnly(),
  },
  {
    id: 'sync',
    title: 'Check for new mail',
    group: 'App',
    icon: RefreshCw,
    keys: ['N'],
    run: ({ actions }) => actions.syncAll(),
  },
  {
    id: 'demo-message',
    title: 'Receive a demo message',
    group: 'App',
    icon: MailPlus,
    demoOnly: true,
    run: async ({ engine }) => {
      const account = [...engine.accounts.values()].find(({ provider }) => provider === 'demo');
      if (!account) return;
      const now = Date.now();
      const message = createDemoArrival(account, Math.floor(now / 1000), now);
      await engine.ingest(account.id, { messages: [message] });
    },
  },
  {
    id: 'sidebar',
    title: 'Show or hide the sidebar',
    group: 'View',
    icon: PanelLeft,
    keys: ['['],
    run: toggleSidebar,
  },
  {
    id: 'plan',
    title: 'Show or hide calendar and tasks',
    group: 'View',
    icon: PanelRight,
    keys: [']'],
    run: togglePlan,
  },
  {
    id: 'pane-right',
    title: 'Reading pane on the right',
    group: 'View',
    icon: PanelRight,
    run: () => updateSettings({ readingPane: 'right' }),
  },
  {
    id: 'pane-bottom',
    title: 'Reading pane at the bottom',
    group: 'View',
    icon: PanelBottom,
    run: () => updateSettings({ readingPane: 'bottom' }),
  },
  {
    id: 'pane-off',
    title: 'No reading pane',
    group: 'View',
    icon: Rows3,
    run: () => updateSettings({ readingPane: 'off' }),
  },
  {
    id: 'density',
    title: 'Switch between comfortable and compact rows',
    group: 'View',
    icon: Rows3,
    run: () =>
      updateSettings({ density: useSettings.getState().density === 'compact' ? 'comfortable' : 'compact' }),
  },
  {
    id: 'theme-light',
    title: 'Light theme',
    group: 'View',
    icon: Sun,
    run: () => updateSettings({ theme: 'light' }),
  },
  {
    id: 'theme-dark',
    title: 'Dark theme',
    group: 'View',
    icon: Moon,
    run: () => updateSettings({ theme: 'dark' }),
  },
  {
    id: 'theme-system',
    title: 'Match the system theme',
    group: 'View',
    icon: Monitor,
    run: () => updateSettings({ theme: 'system' }),
  },
];

/** The first shortcut of a command, for tooltips and menus. */
export function keysOf(id: string): string | undefined {
  return COMMANDS.find((command) => command.id === id)?.keys?.[0];
}
