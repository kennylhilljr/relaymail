import { z } from 'zod';
import {
  AttachmentSchema,
  MailChangeSchema,
  MessageSchema,
  OutgoingMessageSchema,
  SyncPageSchema,
} from '../schemas';
import {
  ChangeRejectedError,
  SignInNeededError,
  SyncExpiredError,
  UncertainError,
  UnreachableError,
  type MailAdapter,
} from './types';

/** The kinds of error that mean something to the engine. They keep their type on the way from a server. */
const ERROR_TYPES = {
  unreachable: UnreachableError,
  'sign-in-needed': SignInNeededError,
  'sync-expired': SyncExpiredError,
  'change-rejected': ChangeRejectedError,
  uncertain: UncertainError,
  // The server wants its access password first. It will take the same request once it has that.
  locked: UnreachableError,
};
const isKnownCode = (code: string): code is keyof typeof ERROR_TYPES => code in ERROR_TYPES;

export const ProblemSchema = z.object({ error: z.object({ code: z.string(), message: z.string() }) });
export type Problem = z.infer<typeof ProblemSchema>;

export function describeError(error: unknown): Problem {
  const code = Object.keys(ERROR_TYPES).find((key) => isKnownCode(key) && error instanceof ERROR_TYPES[key]);
  const message = error instanceof Error ? error.message : 'Something went wrong.';
  return { error: { code: code ?? 'failed', message } };
}

const SyncInput = z.object({ cursor: z.string().nullable() });
const ApplyInput = z.object({ change: MailChangeSchema });
const ApplyOutput = z.object({ newIds: z.record(z.string(), z.string()) });
const SendInput = z.object({ message: OutgoingMessageSchema });
const SendOutput = z.object({ message: MessageSchema });
const AttachmentInput = z.object({ messageId: z.string(), attachment: AttachmentSchema });
const AttachmentOutput = z.object({ base64: z.string() });

/** Everything a page can ask a server to do with an account. */
export const OPERATIONS = ['sync', 'apply', 'send', 'attachment'] as const;
export type Operation = (typeof OPERATIONS)[number];

/** Asks a server to run an operation and returns its answer as it came, also when that is a `Problem`. */
export type CallServer = (operation: Operation, input: unknown) => Promise<unknown>;

/** Returns what a server answered, or throws the problem that the answer describes. */
export function readAnswer<T>(answer: unknown, schema: z.ZodType<T>): T {
  const problem = ProblemSchema.safeParse(answer).data?.error;
  if (problem) {
    const { code, message } = problem;
    throw isKnownCode(code) ? new ERROR_TYPES[code](message) : new Error(message);
  }
  const parsed = schema.safeParse(answer);
  if (!parsed.success) throw new Error('The RelayMail server sent an answer this page can’t read.');
  return parsed.data;
}

/** The page's side: an account whose adapter runs on a server. */
export function createRemoteAdapter(callServer: CallServer): MailAdapter {
  async function call<T>(operation: Operation, input: unknown, schema: z.ZodType<T>): Promise<T> {
    let answer: unknown;
    try {
      answer = await callServer(operation, input);
    } catch {
      // The server remembers what it has sent, so even sending is safe to repeat.
      throw new UnreachableError('The RelayMail server can’t be reached.', true);
    }
    return readAnswer(answer, schema);
  }
  return {
    sync: (cursor) => call('sync', { cursor }, SyncPageSchema),
    apply: async (change) => (await call('apply', { change }, ApplyOutput)).newIds,
    send: async (message) => (await call('send', { message }, SendOutput)).message,
    fetchAttachment: async (messageId, attachment) =>
      (await call('attachment', { messageId, attachment }, AttachmentOutput)).base64,
  };
}

/** The server's side: runs one operation. Throws a ZodError when the input makes no sense. */
export async function runOperation(adapter: MailAdapter, operation: Operation, input: unknown) {
  switch (operation) {
    case 'sync':
      return adapter.sync(SyncInput.parse(input).cursor);
    case 'apply':
      return { newIds: await adapter.apply(ApplyInput.parse(input).change) };
    case 'send':
      return { message: await adapter.send(SendInput.parse(input).message) };
    case 'attachment': {
      const { messageId, attachment } = AttachmentInput.parse(input);
      return { base64: await adapter.fetchAttachment(messageId, attachment) };
    }
  }
}
