import type { DatabaseSync } from 'node:sqlite';
import { serveStatic } from '@hono/node-server/serve-static';
import { ClaudeQuestionSchema, ClaudeReplySchema } from '@relaymail/ai-core/claude';
import { ApiKeySchema, HostError, HostPolicySchema, PageRequestSchema } from '@relaymail/ai-core/host';
import {
  ClientSettingsSchema,
  describeError,
  describeSignInProblem,
  ImapSettingsSchema,
  NoteOperationSchema,
  OPERATIONS,
  runNoteOperation,
  runOperation,
} from '@relaymail/mail-core';
import { systemClock, type Clock } from '@relaymail/mail-core/providers';
import type { MailHostStatus, NotesHost } from '@relaymail/platform';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { HTTPException } from 'hono/http-exception';
import { secureHeaders } from 'hono/secure-headers';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { z } from 'zod';
import { createAccounts } from './accounts';
import { createAiProxy } from './ai';
import { createAppleNotes } from './apple-notes';
import { createClaudeRelay } from './claude';
import { setupFor } from './claude-bridge';
import { isLoopback, type ApiConfig } from './config';
import { askPassword, onlyOwnPage } from './guard';
import type { Network } from './imap/connection';
import type { Log } from './log';
import { createSignIn, SignInError } from './oauth';
import type { Fetch } from './outgoing';
import { createOutlook, type Outlook } from './outlook';
import { createSentLog } from './sent-log';
import { openVault } from './vault';

/** 25 MB of attachments are 34 MB as text, and the page may send them along with a long message. */
const LARGEST_REQUEST = 60 * 1024 * 1024;

const ProviderSchema = z.enum(['gmail', 'microsoft']);
const OperationSchema = z.enum(OPERATIONS);
const AiProviderSchema = PageRequestSchema.shape.provider;
const NewKeySchema = z.object({ key: ApiKeySchema });

/** 401 is left out on purpose, because it makes the browser ask for the access password. */
const STATUS_CODES: Readonly<Record<string, ContentfulStatusCode>> = {
  'sign-in-needed': 403,
  'sync-expired': 410,
  'change-rejected': 422,
  'local-only': 403,
  'not-allowed': 403,
  'no-key': 403,
  unreachable: 503,
};

const COOKIE = { name: 'relaymail-sign-in', path: '/api/oauth' };

/** The last page of a sign-in that the Mac app started. The page has nowhere to send the browser back to. */
const lastPage = (title: string, text: string) => `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>RelayMail</title>
<style>
:root { color-scheme: light dark }
body { font: 16px/1.5 system-ui; display: grid; place-content: center; min-height: 90vh; text-align: center }
h1 { font-size: 20px; margin: 0 }
</style>
<h1>${title}</h1>
<p>${text}</p>
</html>`;

export interface AppServices {
  config: ApiConfig;
  /** Null without a master key, since there would be nowhere safe to keep a sign-in. */
  database: DatabaseSync | null;
  fetch?: Fetch;
  clock?: Clock;
  network?: Network;
  notes?: NotesHost;
  outlook?: Outlook;
  log?: Log;
}

export function createApp({
  config,
  database,
  fetch = globalThis.fetch,
  clock = systemClock,
  network = {},
  notes = createAppleNotes(),
  outlook = createOutlook(),
  log = () => undefined,
}: AppServices): Hono {
  const vault = config.masterKey && database ? openVault(database, config.masterKey) : null;
  const signIn = createSignIn(config, vault, fetch, clock);
  const accounts =
    vault && database
      ? createAccounts({ vault, sendOnce: createSentLog(database, clock), signIn, fetch, clock, network })
      : null;
  const needAccounts = () => {
    if (!accounts) throw new Error('The RelayMail server has no master key, so it can’t keep accounts.');
    return accounts;
  };
  const ai = createAiProxy(vault, fetch);
  const claude = createClaudeRelay(() => ai.policy()?.localOnly ?? false);

  /** The person who uses RelayMail sits at this computer, so its other apps are theirs. */
  const isAtHome = isLoopback(new URL(config.publicUrl).hostname);
  const hasOutlook = () => isAtHome && outlook.isHere();

  const app = new Hono();
  app.get('/api/health', (c) => c.json({ ok: true }));
  if (config.password) app.use(askPassword(config.password));
  app.use(
    secureHeaders({
      contentSecurityPolicy: { frameAncestors: ["'none'"] },
      xFrameOptions: 'DENY',
      // Whoever runs this behind https decides for the whole domain.
      strictTransportSecurity: false,
    }),
  );
  app.use('/api/*', onlyOwnPage(config), bodyLimit({ maxSize: LARGEST_REQUEST }));

  app.get('/api/status', (c) => {
    const problem = accounts ? null : 'no-storage';
    const { callbackUrl } = config;
    const status = { problem, signIns: signIn.available(), callbackUrl, hasOutlook: hasOutlook() } as const;
    return c.json(status satisfies MailHostStatus);
  });

  app.get('/api/outlook/accounts', async (c) => {
    if (!hasOutlook()) throw new Error('There is no Outlook on this Mac that RelayMail could look into.');
    return c.json({ accounts: await outlook.accounts() });
  });

  app.put('/api/sign-ins/:provider', async (c) => {
    const provider = ProviderSchema.parse(c.req.param('provider'));
    await signIn.register(provider, ClientSettingsSchema.parse(await readBody(c)));
    log('sign-in-set-up', { provider });
    return c.json({ ok: true });
  });

  app.get('/api/accounts', (c) => c.json({ accounts: accounts?.list() ?? [] }));

  app.post('/api/accounts', async (c) => {
    const settings = ImapSettingsSchema.parse(await readBody(c));
    for (const { host, security } of [settings.imap, settings.smtp]) {
      if (security !== 'none' || isLoopback(host)) continue;
      throw new Error(`The password would travel to ${host} in the clear. Choose TLS or STARTTLS.`);
    }
    const account = await needAccounts().addImap(settings);
    log('signed-in', { provider: 'imap' });
    return c.json({ account });
  });

  app.delete('/api/accounts/:id', async (c) => {
    await needAccounts().remove(c.req.param('id'));
    return c.json({ ok: true });
  });

  app.post('/api/accounts/:id/:operation', async (c) => {
    const operation = OperationSchema.parse(c.req.param('operation'));
    const adapter = needAccounts().adapter(c.req.param('id'));
    return c.json(await runOperation(adapter, operation, await readBody(c)));
  });

  app.post('/api/apple-notes/:operation', async (c) => {
    const operation = NoteOperationSchema.parse(c.req.param('operation'));
    return c.json(await runNoteOperation(notes, operation, await readBody(c)));
  });

  app.get('/api/ai/policy', (c) => c.json({ policy: ai.policy() }));

  app.put('/api/ai/policy', async (c) => {
    ai.setPolicy(HostPolicySchema.parse(await readBody(c)));
    return c.json({ ok: true });
  });

  app.get('/api/ai/keys', (c) => c.json(ai.keys()));

  app.put('/api/ai/keys/:provider', async (c) => {
    const { key } = NewKeySchema.parse(await readBody(c));
    ai.setKey(AiProviderSchema.parse(c.req.param('provider')), key);
    return c.json({ ok: true });
  });

  app.delete('/api/ai/keys/:provider', (c) => {
    ai.removeKey(AiProviderSchema.parse(c.req.param('provider')));
    return c.json({ ok: true });
  });

  app.post('/api/ai/request', async (c) =>
    ai.send(PageRequestSchema.parse(await readBody(c)), c.req.raw.signal),
  );

  app.post('/api/claude/ask', async (c) => {
    const { tool, input } = ClaudeQuestionSchema.parse(await readBody(c));
    return c.json(await claude.ask(tool, input));
  });

  app.post('/api/claude/next', async (c) => c.json({ request: await claude.next(c.req.raw.signal) }));

  app.post('/api/claude/answer', async (c) => {
    const { id, answer } = ClaudeReplySchema.parse(await readBody(c));
    claude.answer(id, answer);
    return c.json({ ok: true });
  });

  app.post('/api/claude/setup', (c) => {
    // The bridge only talks to a server on its own computer.
    return c.json({ setup: isAtHome ? setupFor(config.port) : null });
  });

  /** Ends a sign-in where it began, in the web page or in the Mac app. */
  function leave(c: Context, startedIn: string, result: { id: string } | { code: string }): Response {
    const isDone = 'id' in result;
    if (startedIn === 'app') {
      const goBack = 'You can close this page and go back to RelayMail.';
      if (isDone) return c.html(lastPage('You are signed in', goBack));
      return c.html(lastPage('You are not signed in', `${describeSignInProblem(result.code)} ${goBack}`));
    }
    const query = isDone ? `signed-in=${result.id}` : `sign-in-error=${result.code}`;
    return c.redirect(`${config.publicUrl}/?${query}`);
  }

  app.get('/api/oauth/:provider/start', async (c) => {
    const provider = ProviderSchema.parse(c.req.param('provider'));
    // Another website has no business sending people here.
    if (c.req.header('Sec-Fetch-Site') === 'cross-site') return c.redirect(config.publicUrl);
    const startedIn = c.req.query('app') ? 'app' : 'page';
    if (!accounts || !signIn.available().includes(provider)) return leave(c, startedIn, { code: 'failed' });
    const account = c.req.query('account');
    const known = accounts.list().find(({ id }) => id === account);
    const email = known?.email ?? z.email().safeParse(account).data;
    const { url, state } = await signIn.start(provider, email);
    setCookie(c, COOKIE.name, `${state}~${startedIn}`, {
      path: COOKIE.path,
      httpOnly: true,
      sameSite: 'Lax',
      secure: config.callbackUrl.startsWith('https:'),
      maxAge: 600,
    });
    return c.redirect(url);
  });

  app.get('/api/oauth/:provider/callback', async (c) => {
    const provider = ProviderSchema.parse(c.req.param('provider'));
    const [state, startedIn = 'page'] = (getCookie(c, COOKIE.name) ?? '').split('~');
    deleteCookie(c, COOKIE.name, { path: COOKIE.path });
    try {
      const tokens = await signIn.finish(provider, new URL(c.req.url).searchParams, state);
      const { id } = await needAccounts().signedIn(provider, tokens);
      log('signed-in', { provider });
      return leave(c, startedIn, { id });
    } catch (error) {
      const code = error instanceof SignInError ? error.code : 'failed';
      log('sign-in-failed', { provider, code, name: error instanceof Error ? error.name : 'unknown' });
      return leave(c, startedIn, { code });
    }
  });

  const { webDir } = config;
  if (webDir) {
    // The names of these files change with their contents.
    const onFound = (path: string, c: Context) =>
      c.header(
        'Cache-Control',
        path.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      );
    app.use(serveStatic({ root: webDir, onFound }));
  }
  app.notFound((c) =>
    c.json({ error: { code: 'failed', message: 'There is nothing at this address.' } }, 404),
  );

  app.onError((error, c) => {
    if (error instanceof HTTPException) return error.getResponse();
    if (error instanceof z.ZodError) {
      log('request-refused', { path: c.req.path });
      const message = 'The RelayMail server did not understand this request.';
      return c.json({ error: { code: 'failed', message } }, 400);
    }
    const problem =
      error instanceof HostError
        ? { error: { code: error.code, message: error.message } }
        : describeError(error);
    log('request-failed', { path: c.req.path, code: problem.error.code, name: error.name });
    return c.json(problem, STATUS_CODES[problem.error.code] ?? 502);
  });
  return app;
}

/** Undefined when the body is no JSON. No schema accepts that, so it ends as a request that makes no sense. */
function readBody(c: Context): Promise<unknown> {
  return c.req.json<unknown>().catch(() => undefined);
}
