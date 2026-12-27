import type { MailText, Message } from '@relaymail/mail-core';
import type { TaskId } from './policy';
import {
  actionsPrompt,
  draftPrompt,
  questionPrompt,
  repliesPrompt,
  rewritePrompt,
  summaryPrompt,
  triagePrompt,
  type Length,
  type MailContext,
  type MailPrompt,
  type Style,
  type Tone,
} from './prompts';
import type { Question } from './question';
import { ACTIONS, REPLIES, SUMMARY, TEXT, TRIAGE } from './results';
import type { Actions, Format, Replies, Summary, Triage } from './results';
import type { ModelLimits } from './schemas';

/** One thing a model can do. `write` shows what would be sent before anything is. */
export interface Task<T> {
  id: TaskId;
  format: Format<T>;
  write(limits: ModelLimits): MailPrompt;
}

/** Who asks, and when. */
export type Asker = Omit<MailContext, 'limits'>;

export const summarize = (asker: Asker, messages: readonly Message[]): Task<Summary> => ({
  id: 'summarize',
  format: SUMMARY,
  write: (limits) => summaryPrompt({ ...asker, limits }, messages),
});

export const findActions = (asker: Asker, messages: readonly Message[]): Task<Actions> => ({
  id: 'extract',
  format: ACTIONS,
  write: (limits) => actionsPrompt({ ...asker, limits }, messages),
});

/** `messages` come from `mailForAnswer`, as they do in `writeDraft`. */
export const suggestReplies = (asker: Asker, messages: readonly Message[], style: Style): Task<Replies> => ({
  id: 'suggest',
  format: REPLIES,
  write: (limits) => repliesPrompt({ ...asker, limits }, messages, style),
});

export const writeDraft = (
  asker: Asker,
  messages: readonly Message[],
  notes: string,
  style: Style,
): Task<string> => ({
  id: 'draft',
  format: TEXT,
  write: (limits) => draftPrompt({ ...asker, limits }, messages, notes, style),
});

export const rewriteText = (text: string, style: { tone: Tone; length: Length | null }): Task<string> => ({
  id: 'rewrite',
  format: TEXT,
  write: () => ({
    ...rewritePrompt(text, style),
    messages: [],
    trimmed: { dropped: 0, cut: false },
  }),
});

export const sortMessage = (asker: Asker, message: Message): Task<Triage> => ({
  id: 'triage',
  format: TRIAGE,
  write: (limits) => triagePrompt({ ...asker, limits }, message),
});

/** `sources` come from `findSources`. */
export const answerQuestion = (
  asker: Asker,
  sources: readonly MailText[],
  question: Question,
): Task<string> => ({
  id: 'ask',
  format: TEXT,
  write: (limits) => questionPrompt({ ...asker, limits }, sources, question),
});
