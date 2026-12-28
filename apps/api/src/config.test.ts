import { homedir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { loadConfig } from './config';

const PASSWORD = 'correct horse battery';

it('listens on this machine only and keeps no accounts unless it is told otherwise', () => {
  expect(loadConfig({})).toEqual({
    host: '127.0.0.1',
    port: 7993,
    publicUrl: 'http://localhost:5173',
    callbackUrl: 'http://localhost:7993',
    webDir: null,
    dataDir: join(homedir(), '.relaymail'),
    masterKey: null,
    password: null,
    gmail: null,
    microsoft: null,
    microsoftTenant: 'common',
  });
});

it('needs no secret from Microsoft, which gives none to apps on a computer', () => {
  expect(loadConfig({ RELAYMAIL_MICROSOFT_CLIENT_ID: 'id' }).microsoft).toEqual({
    clientId: 'id',
    clientSecret: null,
  });
});

it('takes an empty line for a setting that nobody has filled in', () => {
  expect(loadConfig({ RELAYMAIL_API_PORT: '', RELAYMAIL_MASTER_KEY: ' ' })).toEqual(loadConfig({}));
});

it.each([
  ['a port that is no number', { RELAYMAIL_API_PORT: 'web' }, 'RELAYMAIL_API_PORT'],
  ['a key that is too short', { RELAYMAIL_MASTER_KEY: 'c2hvcnQ=' }, 'openssl rand -base64 32'],
  ['a client ID without its secret', { RELAYMAIL_GOOGLE_CLIENT_ID: 'id' }, 'RELAYMAIL_GOOGLE_CLIENT_SECRET'],
  ['an address with a path', { RELAYMAIL_PUBLIC_URL: 'https://a.example/mail' }, 'RELAYMAIL_PUBLIC_URL'],
  ['a folder without the web app', { RELAYMAIL_WEB_DIR: '/nowhere' }, 'RELAYMAIL_WEB_DIR'],
  ['an open door to the network', { RELAYMAIL_API_HOST: '0.0.0.0' }, 'RELAYMAIL_ACCESS_PASSWORD'],
  ['a public address without a password', { RELAYMAIL_PUBLIC_URL: 'https://a.example' }, 'ACCESS_PASSWORD'],
  [
    'a public address without encryption',
    { RELAYMAIL_PUBLIC_URL: 'http://a.example', RELAYMAIL_ACCESS_PASSWORD: PASSWORD },
    'https',
  ],
])('refuses %s and says what to change', (_, env, hint) => {
  expect(() => loadConfig(env)).toThrow(hint);
});

it('never repeats a value in its message, since it may be a secret', () => {
  const env = { RELAYMAIL_MASTER_KEY: 'not-a-key', RELAYMAIL_ACCESS_PASSWORD: 'too short' };
  expect(() => loadConfig(env)).toThrow(/^(?!.*(not-a-key|too short))/s);
});
