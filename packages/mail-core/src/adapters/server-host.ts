import type { HostAccount, ImapSettings, MailHost, MailHostStatus } from '@relaymail/platform';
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

const StatusSchema = z.object({
  problem: z.enum(['offline', 'no-storage']).nullable(),
  signIns: z.array(z.enum(['gmail', 'microsoft'])),
}) satisfies z.ZodType<MailHostStatus>;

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
      return StatusSchema.safeParse(answer).data ?? { problem: isLocked ? 'locked' : 'offline', signIns: [] };
    },
    async accounts() {
      const AccountsSchema = z.object({ accounts: z.array(HostAccountSchema) });
      return readAnswer(await send('accounts', 'GET'), AccountsSchema).accounts;
    },
    signIn(provider, accountId) {
      const query = accountId === undefined ? '' : `?account=${encodeURIComponent(accountId)}`;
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
