import type { CalendarEvent, Draft, ThreadView } from '@relaymail/mail-core';
import { create } from 'zustand';

export type AppView =
  | ThreadView
  | { kind: 'drafts' }
  | { kind: 'scheduled' }
  | { kind: 'search' }
  | { kind: 'calendar' }
  | { kind: 'notes' };
export type PickerPage = 'commands' | 'snooze' | 'label' | 'move';
export type SettingsPage = 'appearance' | 'mail' | 'accounts' | 'templates' | 'assistant' | 'models' | 'data';

export interface Notice {
  text: string;
  canSendAnyway: boolean;
  /** The time it was going to be sent, if that wasn't right away. */
  sendAt?: number | undefined;
}

export interface OpenComposer {
  draft: Draft;
  /** A window of its own, or under the conversation it answers. */
  place: 'window' | 'thread';
  minimized: boolean;
  /** Something to fix or confirm before it can be sent. */
  notice: Notice | null;
}

/** A note of RelayMail, or one in the Notes app. */
export interface OpenNote {
  place: 'here' | 'apple';
  id: string;
}

/** What the user is looking at. It is not saved, unlike settings and mail. */
export interface UiState {
  view: AppView;
  /** The highlighted conversation. With a reading pane it is also the one on screen. */
  activeId: string | null;
  /** Only without a reading pane: the conversation is showing instead of the list. */
  reading: boolean;
  selectedIds: ReadonlySet<string>;
  /** Where a Shift-click range starts. */
  anchorId: string | null;
  searchText: string;
  searchIds: readonly string[];
  /** The search index is still being built. */
  indexing: boolean;
  picker: PickerPage | null;
  dialog: 'settings' | 'shortcuts' | null;
  /** Only in a narrow window: the whole sidebar is open, on top of the mail. */
  sidebarOver: boolean;
  settingsPage: SettingsPage;
  /** Why the last sign-in failed, until the user tries again. */
  signInProblem: string | null;
  composers: readonly OpenComposer[];
  /** The panel for questions about mail is open. It covers the plan. */
  assistantOpen: boolean;
  /** The day shown in the plan panel and the calendar. Null means today, also after midnight. */
  planDay: number | null;
  /** The event open in the event form, saved or new, with what has been typed so far. */
  editedEvent: CalendarEvent | null;
  /** The same event as it was when the form opened. */
  eventBefore: CalendarEvent | null;
  openNote: OpenNote | null;
  undo: (() => Promise<void>) | null;
}

/** Tells places in the sidebar apart. Both inbox tabs are the same place. */
export function placeOf(view: AppView): string {
  switch (view.kind) {
    case 'inbox':
      return `inbox:${view.accountId ?? 'all'}`;
    case 'folder':
      return `folder:${view.folderId}`;
    case 'label':
      return `label:${view.labelId}`;
    case 'category':
      return `category:${view.category}`;
    default:
      return view.kind;
  }
}

export const INBOX: AppView = { kind: 'inbox', accountId: null, tab: 'focused' };

export const useUi = create<UiState>()(() => ({
  view: INBOX,
  activeId: null,
  reading: false,
  selectedIds: new Set<string>(),
  anchorId: null,
  searchText: '',
  searchIds: [],
  indexing: true,
  picker: null,
  dialog: null,
  sidebarOver: false,
  settingsPage: 'appearance',
  signInProblem: null,
  composers: [],
  assistantOpen: false,
  planDay: null,
  editedEvent: null,
  eventBefore: null,
  openNote: null,
  undo: null,
}));
