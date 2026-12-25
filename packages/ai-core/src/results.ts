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
export type Actions = z.infer<typeof ActionsSchema>;

/** Models write the parts in this order, so the points are there first. */
export const SummarySchema = z.object({
  points: z.array(z.string()),
  decisions: z.array(z.string()),
  actions: z.array(ActionItemSchema),
});
export type Summary = z.infer<typeof SummarySchema>;

const ReplySchema = z.object({ label: z.string(), text: z.string() });
export const RepliesSchema = z.object({ replies: z.array(ReplySchema) });
export type Replies = z.infer<typeof RepliesSchema>;

export const TriageSchema = z.object({ category: CategorySchema, focused: z.boolean() });
export type Triage = z.infer<typeof TriageSchema>;

export interface Format<T> {
  /** What the model has to return. Null stands for plain text. */
  schema: z.ZodType | null;
  /** Reads the answer. It also takes one that is still being written. */
  read: z.ZodType<T>;
}

/** Keeps the entries of a list that have all their parts already. */
const complete = <T>(entry: z.ZodType<T>) =>
  z
    .array(z.unknown())
    .catch([])
    .transform((entries) => entries.flatMap((item) => entry.safeParse(item).data ?? []));

const lines = complete(z.string().trim().min(1));
const actions = complete(ActionItemSchema);

export const SUMMARY: Format<Summary> = {
  schema: SummarySchema,
  read: z.object({ points: lines, decisions: lines, actions }),
};
export const ACTIONS: Format<Actions> = { schema: ActionsSchema, read: z.object({ actions }) };
export const REPLIES: Format<Replies> = {
  schema: RepliesSchema,
  read: z.object({ replies: complete(ReplySchema) }),
};
export const TRIAGE: Format<Triage> = { schema: TriageSchema, read: TriageSchema };
export const TEXT: Format<string> = { schema: null, read: z.string().trim() };

/** The start of the day an action item is due, or null if the model wrote something else. */
export function dueTime(due: string | null): number | null {
  const [, year, month, date] = /^(\d{4})-(\d{2})-(\d{2})$/.exec(due?.trim() ?? '') ?? [];
  if (!year) return null;
  const time = new Date(Number(year), Number(month) - 1, Number(date));
  // February 31 would turn into a day in March, month 13 into next January, and the year 26 into 1926.
  const isSame = time.getFullYear() === Number(year) && time.getMonth() === Number(month) - 1;
  return isSame ? time.getTime() : null;
}

/** Splits an answer into text and the numbers of the messages it refers to, as in [2] or [1, 3]. */
export function splitAnswer(answer: string, sources: number): (string | number)[] {
  return answer.split(/(\[\d+(?:, ?\d+)*\])/).flatMap((part, index): (string | number)[] => {
    if (index % 2 === 0) return part === '' ? [] : [part];
    const numbers = (part.match(/\d+/g) ?? []).map(Number);
    return numbers.every((number) => number >= 1 && number <= sources) ? numbers : [part];
  });
}
