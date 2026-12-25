import type { Socket } from 'node:net';
import { describeError, SignInNeededError, UnreachableError } from '@relaymail/mail-core';
import type { Clock } from '@relaymail/mail-core/providers';
import type { MailServer } from '@relaymail/platform';
import { ImapFlow, type ImapTransport } from 'imapflow';
import { isLoopback } from '../config';

/** Where connections go. Tests put mail servers here that live in memory. */
export interface Network {
  imap?: ImapTransport;
  smtp?: (server: MailServer) => Socket;
}

/** Reads one of the fields that the mail libraries add to their errors. */
export function detailOf(error: unknown, field: string): string {
  const value: unknown = error instanceof Error ? Reflect.get(error, field) : undefined;
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

/** Says in plain words why there is no connection, with the name of the server, because the user typed it in. */
export function explainConnection(error: unknown, { host, port }: MailServer): UnreachableError {
  const code = detailOf(error, 'originalCode') || detailOf(error, 'code');
  if (/ENOTFOUND|EAI_AGAIN|EDNS/.test(code)) {
    return new UnreachableError(`RelayMail can’t find ${host}. Check the name and your connection.`);
  }
  if (/CERT|SELF_SIGNED|UNABLE_TO_/.test(code)) {
    return new UnreachableError(`The certificate of ${host} can’t be trusted, so RelayMail did not sign in.`);
  }
  if (/^ERR_SSL|EPROTO$|ETLS/.test(code) || (error instanceof Error && 'tlsFailed' in error)) {
    return new UnreachableError(`The encryption setting doesn’t fit port ${port} of ${host}.`);
  }
  return new UnreachableError(`${host} doesn’t answer on port ${port}.`);
}

/** The words of the server often say what to do about it, such as making an app password. */
export function refusedSignIn(host: string, words: string): SignInNeededError {
  return new SignInNeededError(`${host} refused the user name or password${words ? `: ${words}` : '.'}`);
}

/** Opens a connection and signs in. The password never travels unless the chosen encryption is on. */
export async function connectImap(
  server: MailServer,
  user: string,
  pass: string,
  network: Network,
): Promise<ImapFlow> {
  const { host, port, security } = server;
  const client = new ImapFlow({
    host,
    port,
    secure: security === 'tls',
    // Left open, the library would go on in the clear with a server that doesn't offer encryption.
    doSTARTTLS: security === 'starttls',
    // A mail bridge on this machine makes its own certificate.
    tls: { rejectUnauthorized: !isLoopback(host) },
    auth: { user, pass },
    clientInfo: { name: 'RelayMail' },
    logger: false,
    disableAutoIdle: true,
    // With this off, parts arrive encoded the way they were sent, whatever the server can do.
    disableBinary: true,
    connectionTimeout: 20_000,
    // An unused connection closes itself after this.
    socketTimeout: 90_000,
    transport: network.imap,
  });
  // Somebody has to listen, or an error between two commands would end the process.
  client.on('error', () => undefined);
  try {
    await client.connect();
    return client;
  } catch (error) {
    client.close();
    const words = detailOf(error, 'responseText');
    const wasRefused = error instanceof Error && 'authenticationFailed' in error;
    if (wasRefused && detailOf(error, 'serverResponseCode') !== 'UNAVAILABLE')
      throw refusedSignIn(host, words);
    throw words ? new UnreachableError(`${host} answered: ${words}`) : explainConnection(error, server);
  }
}

/** Gives a command that failed the kind of error that tells the engine what to do. */
function explainFailure(error: unknown, isConnected: boolean): Error {
  if (!(error instanceof Error)) return new Error('Something went wrong.');
  if (describeError(error).error.code !== 'failed') return error;
  if (!isConnected) return new UnreachableError('The connection to the mail server broke.');
  if (detailOf(error, 'code') === 'ETHROTTLE') {
    return new UnreachableError('The mail server is busy. RelayMail will try again.');
  }
  const words = detailOf(error, 'responseText');
  return words ? new Error(`The mail server refused this: ${words}`) : error;
}

/** After this long without use, a connection has to show that it still works. */
const TEST_AFTER = 20_000;
const TEST_LIMIT = 5000;
/** Servers lock people out who keep knocking with a wrong password. */
const PAUSE_AFTER_REFUSAL = 15 * 60_000;

/** Keeps one connection to an account and runs one job at a time on it. */
export class ImapConnection {
  readonly #connect: () => Promise<ImapFlow>;
  readonly #clock: Clock;
  #client: ImapFlow | null = null;
  #usedAt = 0;
  #refusal: { error: SignInNeededError; until: number } | null = null;
  #last: Promise<unknown> = Promise.resolve();
  #isClosed = false;

  constructor(connect: () => Promise<ImapFlow>, clock: Clock) {
    this.#connect = connect;
    this.#clock = clock;
  }

  run<T>(job: (client: ImapFlow) => Promise<T>): Promise<T> {
    const result = this.#last.then(async () => {
      const client = await this.#open();
      try {
        return await job(client);
      } catch (error) {
        throw explainFailure(error, client.usable);
      } finally {
        this.#usedAt = this.#clock.now();
      }
    });
    this.#last = result.catch(() => undefined);
    return result;
  }

  close(): void {
    this.#isClosed = true;
    this.#client?.close();
  }

  async #open(): Promise<ImapFlow> {
    if (this.#isClosed) throw new UnreachableError('The connection was closed.');
    if (this.#client && (await this.#works(this.#client))) return this.#client;
    this.#client?.close();
    this.#client = null;
    if (this.#refusal && this.#clock.now() < this.#refusal.until) throw this.#refusal.error;
    try {
      this.#client = await this.#connect();
      return this.#client;
    } catch (error) {
      if (error instanceof SignInNeededError) {
        this.#refusal = { error, until: this.#clock.now() + PAUSE_AFTER_REFUSAL };
      }
      throw error;
    }
  }

  async #works(client: ImapFlow): Promise<boolean> {
    if (!client.usable) return false;
    if (this.#clock.now() - this.#usedAt < TEST_AFTER) return true;
    const answered = client.noop().then(() => true);
    const waited = this.#clock.sleep(TEST_LIMIT).then(() => false);
    // This command doesn't report errors. A connection that broke is no longer usable, though.
    return (await Promise.race([answered, waited])) && client.usable;
  }
}
