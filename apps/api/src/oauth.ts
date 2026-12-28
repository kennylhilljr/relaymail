import { SignInNeededError, UnreachableError, type MailAdapter } from '@relaymail/mail-core';
import {
  createGmailAdapter,
  createGraphAdapter,
  GMAIL_ORIGIN,
  GRAPH_ORIGIN,
  GRAPH_UPLOAD_ORIGINS,
  readGmailIdentity,
  readGraphIdentity,
  type Clock,
  type SendRequest,
} from '@relaymail/mail-core/providers';
import type { SignInProblem } from '@relaymail/mail-core';
import type { SignInProvider } from '@relaymail/platform';
import * as openid from 'openid-client';
import { z } from 'zod';
import type { ApiConfig, Registration } from './config';
import type { Fetch } from './outgoing';
import type { Vault } from './vault';

const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.modify';

interface Provider {
  origins: { api: string; upload: RegExp | null };
  scope: string;
  /** Google lets people untick a permission. Without this one there is no mail to show. */
  needed: string | null;
  parameters: Record<string, string>;
  /** The `prompt` for an account that is new here. Without the choice, the browser takes whoever is signed in. */
  promptForNew: string;
  endpoints: (config: ApiConfig) => openid.ServerMetadata;
  readIdentity: typeof readGmailIdentity;
  createAdapter: (account: { id: string }, send: SendRequest, clock: Clock) => MailAdapter;
}

export const PROVIDERS: Record<SignInProvider, Provider> = {
  gmail: {
    origins: { api: GMAIL_ORIGIN, upload: null },
    scope: GMAIL_SCOPE,
    needed: GMAIL_SCOPE,
    // Google only hands out a refresh token when it asks for consent.
    parameters: { access_type: 'offline', prompt: 'consent' },
    promptForNew: 'select_account consent',
    endpoints: () => ({
      issuer: 'https://accounts.google.com',
      authorization_endpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
      token_endpoint: 'https://oauth2.googleapis.com/token',
      revocation_endpoint: 'https://oauth2.googleapis.com/revoke',
    }),
    readIdentity: readGmailIdentity,
    createAdapter: createGmailAdapter,
  },
  microsoft: {
    origins: { api: GRAPH_ORIGIN, upload: GRAPH_UPLOAD_ORIGINS },
    scope: 'offline_access User.Read Mail.ReadWrite Mail.Send MailboxSettings.Read',
    needed: null,
    parameters: { prompt: 'select_account' },
    promptForNew: 'select_account',
    endpoints({ microsoftTenant }) {
      const base = `https://login.microsoftonline.com/${microsoftTenant}`;
      return {
        issuer: `${base}/v2.0`,
        authorization_endpoint: `${base}/oauth2/v2.0/authorize`,
        token_endpoint: `${base}/oauth2/v2.0/token`,
      };
    },
    readIdentity: readGraphIdentity,
    createAdapter: createGraphAdapter,
  },
};

/** Why a sign-in did not work out. The page has a text for each of these. */
export class SignInError extends Error {
  readonly code: SignInProblem;
  constructor(code: SignInError['code'], options?: ErrorOptions) {
    super(`Sign-in failed: ${code}`, options);
    this.code = code;
  }
}

const TIME_LIMIT = 10 * 60_000;
/** Renew a little early, so a token doesn't run out on its way. */
const MARGIN = 60_000;
/** Answers of the token endpoint that only a new sign-in can change. */
const SIGN_IN_AGAIN = new Set([
  'invalid_grant',
  'interaction_required',
  'login_required',
  'consent_required',
]);

/** Answers of the token endpoint about the registration, whoever signs in. */
const CLIENT_REFUSED = new Set(['invalid_client', 'unauthorized_client']);
const isClientRefused = (error: unknown) =>
  error instanceof openid.WWWAuthenticateChallengeError ||
  (error instanceof openid.ResponseBodyError && CLIENT_REFUSED.has(error.error));

const RegistrationSchema = z.object({
  clientId: z.string().min(1),
  clientSecret: z.string().min(1).nullable(),
}) satisfies z.ZodType<Registration>;

const UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;

export interface Tokens {
  token: string;
  expiresAt: number;
  /** Microsoft sends a new one each time, Google only once. */
  refreshToken: string | undefined;
}

/** Signs people in at Google and Microsoft with the authorization code flow and PKCE. */
export function createSignIn(config: ApiConfig, vault: Vault | null, fetch: Fetch, clock: Clock) {
  const attempts = new Map<string, { provider: SignInProvider; verifier: string; expiresAt: number }>();
  const callback = (provider: SignInProvider) => `${config.callbackUrl}/api/oauth/${provider}/callback`;

  const nameOf = (provider: SignInProvider) => `sign-in.${provider}`;

  /** What was saved in the app goes before the settings, because it is what somebody did last. */
  function registrationOf(provider: SignInProvider): Registration | null {
    const saved = vault?.get(nameOf(provider));
    return saved === undefined ? config[provider] : RegistrationSchema.parse(JSON.parse(saved));
  }

  function client(provider: SignInProvider, registration = registrationOf(provider)): openid.Configuration {
    if (!registration) throw new SignInNeededError('This sign-in is not set up on the RelayMail server.');
    const { clientId, clientSecret } = registration;
    const endpoints = PROVIDERS[provider].endpoints(config);
    const configuration = new openid.Configuration(
      endpoints,
      clientId,
      undefined,
      clientSecret === null ? openid.None() : openid.ClientSecretPost(clientSecret),
    );
    configuration[openid.customFetch] = (url, options) => fetch(url, options);
    return configuration;
  }

  /** Google looks at the client before the code, so a code that can't exist shows whether it knows the client. */
  async function checkAtGoogle(registration: Registration): Promise<void> {
    const request = {
      code: 'check',
      redirect_uri: callback('gmail'),
      code_verifier: openid.randomPKCECodeVerifier(),
    };
    try {
      await openid.genericGrantRequest(client('gmail', registration), 'authorization_code', request);
    } catch (error) {
      if (!isClientRefused(error)) return;
      throw new Error('Google doesn’t know this client ID and secret. Copy both again.', { cause: error });
    }
  }

  const toTokens = (answer: openid.TokenEndpointResponse): Tokens => ({
    token: answer.access_token,
    expiresAt: clock.now() + (answer.expires_in ?? 300) * 1000 - MARGIN,
    refreshToken: answer.refresh_token,
  });

  return {
    available: () =>
      (['gmail', 'microsoft'] as const).filter((provider) => registrationOf(provider) !== null),

    /** Saves what RelayMail is registered as, after looking for mistakes. It counts from the next sign-in on. */
    async register(provider: SignInProvider, registration: Registration): Promise<void> {
      if (!vault)
        throw new Error('The RelayMail server has no master key, so it can’t keep a client secret.');
      const { clientId, clientSecret } = registration;
      if (provider === 'gmail') {
        if (clientSecret === null) throw new Error('Google needs the client secret too.');
        await checkAtGoogle(registration);
      } else {
        // Microsoft only says on its sign-in page whether it knows a client, so these are the mistakes to be seen here.
        if (!UUID.test(clientId)) {
          throw new Error(
            'This is not an application ID from Microsoft. It has 36 characters, such as 1a2b3c4d-….',
          );
        }
        if (clientSecret !== null && UUID.test(clientSecret)) {
          throw new Error('This is the ID of the secret. Copy what Microsoft shows under “Value”.');
        }
      }
      vault.set(nameOf(provider), JSON.stringify(registration));
    },

    /** Returns where to send the browser, and the state that has to come back with it. */
    async start(provider: SignInProvider, email?: string): Promise<{ url: string; state: string }> {
      const verifier = openid.randomPKCECodeVerifier();
      const state = openid.randomState();
      for (const [key, { expiresAt }] of attempts) if (expiresAt < clock.now()) attempts.delete(key);
      attempts.set(state, { provider, verifier, expiresAt: clock.now() + TIME_LIMIT });
      const { scope, parameters, promptForNew } = PROVIDERS[provider];
      const url = openid.buildAuthorizationUrl(client(provider), {
        redirect_uri: callback(provider),
        scope,
        state,
        code_challenge: await openid.calculatePKCECodeChallenge(verifier),
        code_challenge_method: 'S256',
        ...parameters,
        ...(email ? { login_hint: email } : { prompt: promptForNew }),
      });
      return { url: url.href, state };
    },

    /** Trades what the provider sent back for tokens. `cookie` proves that this browser asked for it. */
    async finish(
      provider: SignInProvider,
      answer: URLSearchParams,
      cookie: string | undefined,
    ): Promise<Tokens> {
      const state = answer.get('state') ?? '';
      const attempt = attempts.get(state);
      if (!attempt || state !== cookie || attempt.provider !== provider || attempt.expiresAt < clock.now()) {
        throw new SignInError('expired');
      }
      attempts.delete(state);
      const error = answer.get('error');
      if (error) throw new SignInError(error === 'access_denied' ? 'denied' : 'failed');
      const url = new URL(callback(provider));
      url.searchParams.set('code', answer.get('code') ?? '');
      url.searchParams.set('state', state);
      const checks = { pkceCodeVerifier: attempt.verifier, expectedState: state };
      const tokens = await openid
        .authorizationCodeGrant(client(provider), url, checks)
        .catch((cause: unknown) => {
          throw new SignInError(isClientRefused(cause) ? 'client-refused' : 'failed', { cause });
        });
      const { needed } = PROVIDERS[provider];
      const granted = tokens.scope?.split(' ');
      if (needed && granted && !granted.includes(needed)) throw new SignInError('permission-missing');
      return toTokens(tokens);
    },

    async renew(provider: SignInProvider, refreshToken: string): Promise<Tokens> {
      const configuration = client(provider);
      try {
        return toTokens(await openid.refreshTokenGrant(configuration, refreshToken));
      } catch (error) {
        const answer = error instanceof openid.ResponseBodyError ? error : null;
        const wasRefused = answer
          ? answer.status < 500
          : error instanceof openid.WWWAuthenticateChallengeError;
        if (!wasRefused) throw new UnreachableError();
        if (answer && SIGN_IN_AGAIN.has(answer.error)) throw new SignInNeededError();
        throw new SignInNeededError(
          'The client ID or secret of the RelayMail server was refused. Set up this sign-in again under “Add an account”.',
        );
      }
    },

    /** Tells the provider to forget the sign-in, where it has a way to do that. */
    async revoke(provider: SignInProvider, refreshToken: string): Promise<void> {
      const configuration = client(provider);
      if (!configuration.serverMetadata().revocation_endpoint) return;
      await openid.tokenRevocation(configuration, refreshToken).catch(() => undefined);
    },
  };
}

export type SignIn = ReturnType<typeof createSignIn>;
