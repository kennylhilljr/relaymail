import type {
  ClientSettings,
  HostAccount,
  ImapSettings,
  MailHost,
  MailHostStatus,
  OutlookAccount,
} from '@relaymail/platform';
import { z } from 'zod';
import { ProblemSchema, readAnswer } from './remote';
import { UnreachableError } from './types';

const ServerSchema = z.object({
  host: z.string().trim().min(1),
  port: z.number().int().min(1).max(65535),
  security: z.enum(['tls', 'starttls', 'none']),
});
const ImapServersSchema = z.object({ username: z.string().min(1), imap: ServerSchema, smtp: ServerSchema });

/** What the user fills in to add an account with a password. */
export const ImapSettingsSchema = ImapServersSchema.extend({
  name: z.string(),
  email: z.email(),
  password: z.string().min(1),
}) satisfies z.ZodType<ImapSettings>;

export const HostAccountSchema = z.object({
  id: z.string().min(1),
  provider: z.enum(['gmail', 'microsoft', 'imap']),
  name: z.string(),
  email: z.email(),
  signature: z.string(),
  servers: ImapServersSchema.nullable(),
}) satisfies z.ZodType<HostAccount>;

/** Copied text often has a space or a line break at its end. */
export const ClientSettingsSchema = z.object({
  clientId: z.string().trim().min(1),
  clientSecret: z.string().trim().min(1).nullable(),
}) satisfies z.ZodType<ClientSettings>;

/** What can go wrong on a sign-in page. The server puts one of these words into the page's address. */
const SIGN_IN_PROBLEMS = {
  denied: 'You did not give RelayMail access to your mail, so nothing was added.',
  expired: 'That took too long, or the sign-in page was opened twice. Please try again.',
  'permission-missing':
    'One of the permissions was switched off, and RelayMail needs all of them. Sign in again and leave every box checked.',
  'client-refused':
    'The client ID or secret of this RelayMail was refused. Choose “Change setup” next to the provider and copy both again.',
  failed:
    'Signing in did not work. The RelayMail server prints more about it in the window it was started from.',
};
export type SignInProblem = keyof typeof SIGN_IN_PROBLEMS;

/** The address may hold anything, so an unknown word gets the general text. */
export function describeSignInProblem(code: string): string {
  return new Map(Object.entries(SIGN_IN_PROBLEMS)).get(code) ?? SIGN_IN_PROBLEMS.failed;
}

const StatusSchema = z.object({
  problem: z.enum(['offline', 'no-storage']).nullable(),
  signIns: z.array(z.enum(['gmail', 'microsoft'])),
  callbackUrl: z.string().nullable().default(null),
  hasOutlook: z.boolean().default(false),
}) satisfies z.ZodType<MailHostStatus>;

export const OutlookAccountSchema = z.object({
  email: z.email(),
  provider: z.enum(['gmail', 'microsoft', 'imap']),
}) satisfies z.ZodType<OutlookAccount>;

/** A part of `RequestInit` that any host can carry out. The body is JSON. */
export interface ServerRequest {
  method: string;
  headers?: Record<string, string>;
  body?: string;
}

export interface ServerConnection {
  /** Sends a request to the RelayMail server. The path starts with /api/. */
  request: (path: string, init: ServerRequest) => Promise<Response>;
  /** Shows a page of the server in the browser, which is where signing in happens. */
  open: (path: string) => Promise<void>;
}

/** Sends a request and returns the answer as it came, also when that describes a problem. */
export async function askServer(
  request: ServerConnection['request'],
  path: string,
  method: string,
  body?: unknown,
): Promise<unknown> {
  const json = { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
  try {
    const response = await request(`/api/${path}`, { method, ...(body === undefined ? {} : json) });
    return await response.json();
  } catch {
    // No server, or one that isn't RelayMail and answers with a web page.
    throw new UnreachableError('The RelayMail server can’t be reached.');
  }
}

/** Accounts that live on a RelayMail server, which keeps their passwords and tokens. */
export function createServerHost({ request, open }: ServerConnection): MailHost {
  const send = (path: string, method: string, body?: unknown) => askServer(request, path, method, body);
  const pathOf = (accountId: string) => `accounts/${encodeURIComponent(accountId)}`;
  return {
    async status() {
      const answer = await send('status', 'GET').catch(() => null);
      const isLocked = ProblemSchema.safeParse(answer).data?.error.code === 'locked';
      const problem = isLocked ? 'locked' : 'offline';
      return (
        StatusSchema.safeParse(answer).data ?? { problem, signIns: [], callbackUrl: null, hasOutlook: false }
      );
    },
    async accounts() {
      const AccountsSchema = z.object({ accounts: z.array(HostAccountSchema) });
      return readAnswer(await send('accounts', 'GET'), AccountsSchema).accounts;
    },
    async setUpSignIn(provider, client) {
      readAnswer(await send(`sign-ins/${provider}`, 'PUT', client), z.object({ ok: z.literal(true) }));
    },
    async outlookAccounts() {
      const AccountsSchema = z.object({ accounts: z.array(OutlookAccountSchema) });
      return readAnswer(await send('outlook/accounts', 'GET'), AccountsSchema).accounts;
    },
    signIn(provider, account) {
      const query = account === undefined ? '' : `?account=${encodeURIComponent(account)}`;
      return open(`/api/oauth/${provider}/start${query}`);
    },
    async addImap(settings) {
      const AccountSchema = z.object({ account: HostAccountSchema });
      return readAnswer(await send('accounts', 'POST', settings), AccountSchema).account;
    },
    async remove(accountId) {
      readAnswer(await send(pathOf(accountId), 'DELETE'), z.object({ ok: z.literal(true) }));
    },
    call: (accountId, operation, input) => send(`${pathOf(accountId)}/${operation}`, 'POST', input),
  };
}
