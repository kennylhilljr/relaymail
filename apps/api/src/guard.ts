import { createHash, timingSafeEqual } from 'node:crypto';
import type { Problem } from '@relaymail/mail-core';
import type { Context, MiddlewareHandler } from 'hono';
import { basicAuth } from 'hono/basic-auth';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { ApiConfig } from './config';

const digest = (text: string) => createHash('sha256').update(text).digest();

const LOCKED: Problem = {
  error: { code: 'locked', message: 'The RelayMail server asks for its access password.' },
};

/** Asks for the access password with the browser's own prompt. The user name doesn't matter. */
export function askPassword(password: string): MiddlewareHandler {
  const expected = digest(password);
  return basicAuth({
    realm: 'RelayMail',
    verifyUser: (_user, given) => timingSafeEqual(digest(given), expected),
    // The Mac app has no prompt, so it reads here why it gets nothing.
    invalidUserMessage: ({ req }) => (req.path.startsWith('/api/') ? LOCKED : LOCKED.error.message),
  });
}

const refuse = (c: Context, status: ContentfulStatusCode, message: string) =>
  c.json({ error: { code: 'refused', message } }, status);

type Addresses = Pick<ApiConfig, 'publicUrl' | 'callbackUrl' | 'port'>;

/** Lets in requests from RelayMail's own page and nothing that another website could make a browser send. */
export function onlyOwnPage({ publicUrl, callbackUrl, port }: Addresses): MiddlewareHandler {
  const origins = new Set([publicUrl, callbackUrl, `http://localhost:${port}`, `http://127.0.0.1:${port}`]);
  const hosts = new Set([...origins].map((origin) => new URL(origin).host));
  return async (c, next) => {
    // A foreign name that points to this machine is how a website gets around the same-origin policy.
    if (!hosts.has(new URL(c.req.url).host)) return refuse(c, 421, `Open RelayMail at ${publicUrl}`);
    if (c.req.method !== 'GET') {
      if (!origins.has(c.req.header('Origin') ?? '')) return refuse(c, 403, 'This page is not RelayMail.');
      const isJson = /^application\/json\b/i.test(c.req.header('Content-Type') ?? '');
      if (c.req.method !== 'DELETE' && !isJson) return refuse(c, 415, 'Only JSON is accepted.');
    }
    return next();
  };
}
