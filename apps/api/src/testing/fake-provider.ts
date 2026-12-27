import { createHash, randomUUID } from 'node:crypto';
import { Hono, type Context, type Next } from 'hono';
import type { Fetch } from '../outgoing';

/** What RelayMail is registered as at both providers. */
export const CLIENT = { id: '11111111-aaaa-4bbb-8ccc-222222222222', secret: 'secret-of-the-client' };
/** Registered at Microsoft as an app on somebody's computer, which must not send a secret. */
export const PUBLIC_CLIENT = { id: '33333333-aaaa-4bbb-8ccc-444444444444' };
const REDIRECT = /^http:\/\/localhost:7993\/api\/oauth\/(gmail|microsoft)\/callback$/;

/** What the person does on the provider's page. */
export interface Answer {
  deny?: boolean;
  /** The permissions that stay ticked. All of them if this is left out. */
  scope?: string;
  /** Who signs in. */
  email?: string;
}

interface Grant {
  scope: string;
  email: string;
}

/**
 * Stands in for Google and Microsoft. It checks what they check when somebody signs in, and has an empty mailbox for
 * everyone who comes with a valid token.
 */
export function createFakeProvider() {
  const codes = new Map<string, { challenge: string; redirectUri: string; grant: Grant }>();
  /** Who each token belongs to. */
  const refreshTokens = new Map<string, Grant>();
  const accessTokens = new Map<string, Grant>();
  const requests: string[] = [];

  function issue(grant: Grant, withRefreshToken: boolean) {
    const token = `access-${randomUUID()}`;
    accessTokens.set(token, grant);
    const answer = { access_token: token, token_type: 'Bearer', expires_in: 3600, scope: grant.scope };
    if (!withRefreshToken) return answer;
    const refreshToken = `refresh-${randomUUID()}`;
    refreshTokens.set(refreshToken, grant);
    return { ...answer, refresh_token: refreshToken };
  }

  /** Microsoft replaces the refresh token each time it is used. Google keeps the first one. */
  const tokenEndpoint = (rotates: boolean) => async (c: Context) => {
    const form = new URLSearchParams(await c.req.text());
    const isPublic = rotates && form.get('client_id') === PUBLIC_CLIENT.id && !form.has('client_secret');
    const isKnown = form.get('client_id') === CLIENT.id && form.get('client_secret') === CLIENT.secret;
    if (!isPublic && !isKnown) {
      return c.json({ error: 'invalid_client' }, 401);
    }
    if (form.get('grant_type') === 'refresh_token') {
      const used = form.get('refresh_token') ?? '';
      const grant = refreshTokens.get(used);
      if (!grant) return c.json({ error: 'invalid_grant' }, 400);
      if (rotates) refreshTokens.delete(used);
      return c.json(issue(grant, rotates));
    }
    const code = codes.get(form.get('code') ?? '');
    codes.delete(form.get('code') ?? '');
    const verifier = form.get('code_verifier') ?? '';
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const isRight = code?.challenge === challenge && code.redirectUri === form.get('redirect_uri');
    return isRight ? c.json(issue(code.grant, true)) : c.json({ error: 'invalid_grant' }, 400);
  };

  const visitor = (c: Context) =>
    accessTokens.get(c.req.header('Authorization')?.replace('Bearer ', '') ?? '');

  async function needToken(c: Context, next: Next) {
    if (visitor(c)) return next();
    return c.json({ error: { code: 401, message: 'Invalid credentials' } }, 401);
  }

  // The name of the server is the first part of each path.
  const app = new Hono({ getPath: ({ url }) => url.replace(/^https:\/([^?]*).*$/, '$1') });
  app.post('/oauth2.googleapis.com/token', tokenEndpoint(false));
  app.post('/oauth2.googleapis.com/revoke', async (c) => {
    refreshTokens.delete(new URLSearchParams(await c.req.text()).get('token') ?? '');
    return c.body(null, 200);
  });
  app.post('/login.microsoftonline.com/common/oauth2/v2.0/token', tokenEndpoint(true));

  const gmail = app.basePath('/gmail.googleapis.com/gmail/v1/users/me');
  gmail.use(needToken);
  gmail.get('/settings/sendAs', (c) =>
    c.json({
      sendAs: [{ sendAsEmail: visitor(c)?.email, displayName: 'Alex Rivera', isPrimary: true }],
    }),
  );
  gmail.get('/profile', (c) => c.json({ historyId: '1' }));
  gmail.get('/labels', (c) => c.json({ labels: [] }));
  gmail.get('/messages', (c) => c.json({}));

  const graph = app.basePath('/graph.microsoft.com/v1.0/me');
  graph.use(needToken);
  graph.get('/', (c) =>
    c.json({ displayName: 'Alex Rivera', mail: null, userPrincipalName: visitor(c)?.email }),
  );
  graph.get('/mailFolders', (c) => c.json({ value: [{ id: 'folder-1', displayName: 'Inbox' }] }));
  graph.get('/mailFolders/inbox', (c) => c.json({ id: 'folder-1' }));
  graph.get('/mailFolders/folder-1/messages/delta', (c) =>
    c.json({ value: [], '@odata.deltaLink': 'https://graph.microsoft.com/v1.0/me/later' }),
  );
  graph.get('/outlook/masterCategories', (c) => c.json({ value: [] }));
  app.notFound((c) => c.json({ error: { code: 'ErrorItemNotFound', message: 'Not found' } }, 404));

  const fetch: Fetch = async (url, init) => {
    requests.push(url);
    return app.request(url, init);
  };
  return {
    fetch,
    /** Addresses that RelayMail has asked. */
    requests,

    /** Plays the person at the provider's page. Returns the address that the browser is sent back to. */
    answer(address: string, { deny = false, scope, email = 'alex@harborline.example' }: Answer = {}): string {
      const { searchParams } = new URL(address);
      const asked = (name: string) => searchParams.get(name) ?? '';
      const redirectUri = asked('redirect_uri');
      const isKnown = [CLIENT.id, PUBLIC_CLIENT.id].includes(asked('client_id'));
      if (!isKnown || !REDIRECT.test(redirectUri)) throw new Error('Unknown client');
      if (asked('response_type') !== 'code' || asked('code_challenge_method') !== 'S256') {
        throw new Error('Not an authorization code flow with PKCE');
      }
      const result = new URLSearchParams({ state: asked('state') });
      if (deny) result.set('error', 'access_denied');
      else {
        const code = `code-${randomUUID()}`;
        const grant = { scope: scope ?? asked('scope'), email };
        codes.set(code, { challenge: asked('code_challenge'), redirectUri, grant });
        result.set('code', code);
      }
      return `${redirectUri}?${result.toString()}`;
    },

    /** What happens when the person takes the permission back, or changes their password. */
    forgetSignIns(): void {
      refreshTokens.clear();
      accessTokens.clear();
    },
    forgetAccessTokens: () => accessTokens.clear(),
  };
}
