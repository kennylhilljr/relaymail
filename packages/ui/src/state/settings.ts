import { LENGTHS, TONES, type Length, type Tone } from '@relaymail/ai-core';
import { z } from 'zod';
import { create } from 'zustand';
import { CALENDAR_VIEWS } from '../calendar/days';

export const UNDO_SECONDS = { min: 5, max: 30 };

/** Every field has a fallback, so settings saved by an older version still load. */
export const SettingsSchema = z.object({
  theme: z.enum(['system', 'light', 'dark']).catch('system'),
  /** Where a conversation opens: beside the list, under it, or in its place. */
  readingPane: z.enum(['right', 'bottom', 'off']).catch('right'),
  density: z.enum(['comfortable', 'compact']).catch('comfortable'),
  splitInbox: z.boolean().catch(true),
  sidebarOpen: z.boolean().catch(true),
  /** Open at first only where there is room for it next to both panes. */
  planOpen: z.boolean().catch(() => window.innerWidth >= 1360),
  calendarView: z.enum(CALENDAR_VIEWS).catch('month'),
  /** The user has connected the Notes app. Until then, nothing asks for it. */
  appleNotes: z.boolean().catch(false),
  closedSections: z.array(z.string()).catch([]),
  undoSeconds: z.number().int().min(UNDO_SECONDS.min).max(UNDO_SECONDS.max).catch(10),
  remoteImages: z.enum(['ask', 'show']).catch('ask'),
  /** Addresses whose pictures load without asking. */
  trustedSenders: z.array(z.string()).catch([]),
  notifications: z.boolean().catch(false),
  /** System-wide compose shortcut in the Mac app. */
  quickCompose: z.string().nullable().catch('Ctrl+Alt+M'),
  /** How the assistant writes, as it was chosen last. */
  tone: z.enum(Object.keys(TONES) as Tone[]).catch('concise'),
  length: z.enum(Object.keys(LENGTHS) as Length[]).catch('short'),
});
export type Settings = z.infer<typeof SettingsSchema>;

export const useSettings = create<Settings>()(() => SettingsSchema.parse({}));

export const updateSettings = (patch: Partial<Settings>) => useSettings.setState(patch);
