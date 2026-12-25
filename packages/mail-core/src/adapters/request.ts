import { z } from 'zod';
import { SignInNeededError, SyncExpiredError, UnreachableError } from './types';

/**
 * Sends a request with the account's sign-in added, which every host does in its own way.
 * Throws an `UnreachableError` when the request never left, and anything else when it may have arrived.
 */
export type SendRequest = (url: string, init?: RequestInit) => Promise<Response>;

export interface Clock {
  now: () => number;
  sleep: (ms: number) => Promise<void>;
}

export const systemClock: Clock = {
  now: Date.now,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/** The provider understood the request and refused it, or the host refused to send it there. */
export class ProviderError extends Error {
  override name = 'ProviderError';
  readonly status: number;
  /** The provider's own code for the problem. */
  readonly reason: string;
  constructor(status: number, reason: string, message: string) {
    super(message);
    this.status = status;
    this.reason = reason;
  }
}

export function isNotFound(error: unknown): boolean {
  return error instanceof ProviderError && error.status === 404;
}

/** Google and Microsoft both answer with an `error` object and fill in different halves of it. */
const ErrorBodySchema = z.object({
  error: z.object({
    code: z.union([z.string(), z.number()]).optional(),
    message: z.string().default(''),
    errors: z.array(z.object({ reason: z.string().default('') })).default([]),
  }),
});

async function readProblem(response: Response): Promise<ProviderError> {
  const { data } = ErrorBodySchema.safeParse(await response.json().catch(() => null));
  const { code, message, errors } = data?.error ?? { code: '', message: '', errors: [] };
  const reason = errors[0]?.reason || (typeof code === 'string' ? code : '');
  return new ProviderError(
    response.status,
    reason,
    message || `The mail server answered with error ${response.status}.`,
  );
}

const MAX_TRIES = 5;
const LONGEST_WAIT = 30_000;
export const LOST_WHILE_SENDING =
  'The connection broke while this was being sent. Check your Sent folder before you try again.';

function secondsAsked(response: Response): number | null {
  const seconds = Number(response.headers.get('Retry-After') ?? NaN);
  return Number.isFinite(seconds) ? seconds : null;
}

export type Requester = (
  url: string,
  init?: RequestInit,
  /** `repeatable` is false for a request that must never run twice, which is sending mail. */
  options?: { repeatable?: boolean },
) => Promise<Response>;

/** Waits and tries again when the provider is busy, and gives every other problem a type. */
export function createRequester(send: SendRequest, clock: Clock): Requester {
  return async (url, init, { repeatable = true } = {}) => {
    for (let attempt = 1; ; attempt++) {
      let response: Response;
      try {
        response = await send(url, init);
      } catch (error) {
        const isExplained = [SignInNeededError, UnreachableError, ProviderError].some(
          (type) => error instanceof type,
        );
        if (isExplained) throw error;
        throw repeatable ? new UnreachableError() : new Error(LOST_WHILE_SENDING);
      }
      if (response.ok) return response;

      const problem = await readProblem(response);
      if (problem.status === 401 || problem.reason === 'insufficientPermissions')
        throw new SignInNeededError();
      // A busy server has not done anything yet. One that broke down may have.
      const isBusy = problem.status === 429 || /rateLimitExceeded/i.test(problem.reason);
      if (!isBusy && problem.status < 500) throw problem;
      if (!isBusy && !repeatable) throw new Error(LOST_WHILE_SENDING);
      const wait = (secondsAsked(response) ?? 2 ** (attempt - 1)) * 1000;
      if (attempt === MAX_TRIES || wait > LONGEST_WAIT) {
        throw new UnreachableError('The mail server is busy. RelayMail will try again.');
      }
      await clock.sleep(wait);
    }
  };
}

export async function readJson<T>(response: Response, schema: z.ZodType<T>): Promise<T> {
  const parsed = schema.safeParse(await response.json().catch(() => undefined));
  if (!parsed.success) throw new Error('The mail server sent an answer RelayMail can’t read.');
  return parsed.data;
}

/** A cursor from an older version of RelayMail means starting over, not failing for good. */
export function readCursor<T>(cursor: string, schema: z.ZodType<T>): T {
  try {
    return schema.parse(JSON.parse(cursor));
  } catch {
    throw new SyncExpiredError();
  }
}

/** Lets at most `limit` requests run at once and makes the others wait their turn. */
export function limitRequests(send: SendRequest, limit: number): SendRequest {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async (url, init) => {
    while (running >= limit) await new Promise<void>((resolve) => waiting.push(resolve));
    running++;
    try {
      return await send(url, init);
    } finally {
      running--;
      waiting.shift()?.();
    }
  };
}
