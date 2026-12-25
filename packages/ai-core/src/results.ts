import { CategorySchema } from '@relaymail/mail-core';
import { z } from 'zod';

/**
 * What a model may return. It has read mail from strangers, so its answer is only ever shown as text, and nothing
 * happens with it before the user clicks.
 */
export const ActionItemSchema = z.object({
  title: z.string(),
  /** A name, "me" for the user, or null when the mail doesn't say. */
  owner: z.string().nullable(),
  /** A day such as 2026-12-24. Read it with `dueTime`. */
  due: z.string().nullable(),
});
export type ActionItem = z.infer<typeof ActionItemSchema>;

export const ActionsSchema = z.object({ actions: z.array(ActionItemSchema) });

export const SummarySchema = ActionsSchema.extend({
  points: z.array(z.string()),
  decisions: z.array(z.string()),
});
export type Summary = z.infer<typeof SummarySchema>;

export const RepliesSchema = z.object({
  replies: z.array(z.object({ label: z.string(), text: z.string() })),
});
export type Replies = z.infer<typeof RepliesSchema>;

export const TriageSchema = z.object({
  items: z.array(z.object({ number: z.number().int(), category: CategorySchema, focused: z.boolean() })),
});
export type Triage = z.infer<typeof TriageSchema>;

/** The start of the day an action item is due, or null if the model wrote something else. */
export function dueTime(due: string | null): number | null {
  const [, year, month, date] = /^(\d{4})-(\d{2})-(\d{2})$/.exec(due?.trim() ?? '') ?? [];
  if (!year) return null;
  const time = new Date(Number(year), Number(month) - 1, Number(date));
  // February 31 would turn into a day in March, and month 13 into next January.
  return time.getMonth() === Number(month) - 1 ? time.getTime() : null;
}

/** Matches the result with the messages that were numbered in the prompt. Made-up numbers are ignored. */
export function sortedMessages<T>({ items }: Triage, messages: readonly T[]) {
  return items.flatMap(({ number, category, focused }) => {
    const message = messages[number - 1];
    return message === undefined ? [] : [{ message, category, focused }];
  });
}

/** Splits an answer into text and the numbers of the messages it refers to, as in [2] or [1, 3]. */
export function splitAnswer(answer: string, sources: number): (string | number)[] {
  return answer.split(/(\[\d+(?:, ?\d+)*\])/).flatMap((part, index): (string | number)[] => {
    if (index % 2 === 0) return part === '' ? [] : [part];
    const numbers = (part.match(/\d+/g) ?? []).map(Number);
    return numbers.every((number) => number >= 1 && number <= sources) ? numbers : [part];
  });
}
