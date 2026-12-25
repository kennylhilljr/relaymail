import { UnreachableError } from '@relaymail/mail-core';
import { LOST_WHILE_SENDING } from '@relaymail/mail-core/providers';
import type { ImapServers, MailServer } from '@relaymail/platform';
import SMTPConnection, { type SMTPConnectionSendInfo } from 'nodemailer/lib/smtp-connection';
import { isLoopback } from '../config';
import { detailOf, explainConnection, refusedSignIn, type Network } from './connection';

type Step = <T>(start: (done: (error?: Error | null, value?: T) => void) => void) => Promise<T>;

function explainSignIn(error: unknown, server: MailServer): Error {
  const code = detailOf(error, 'code');
  const reply = detailOf(error, 'response');
  if (!reply || code === 'ETLS') return explainConnection(error, server);
  // A reply that starts with 4 stands for a problem that passes.
  if (code === 'EAUTH' && !reply.startsWith('4')) return refusedSignIn(server.host, reply);
  return new UnreachableError(`${server.host} answered: ${reply}`);
}

function explainSending(error: unknown, host: string): Error {
  const reply = detailOf(error, 'response');
  if (reply.startsWith('4')) return new UnreachableError(`${host} can’t take this message now: ${reply}`);
  if (reply) return new Error(`${host} refused this message: ${reply}`);
  // The library compares the size with the limit of the server before it sends anything.
  if (detailOf(error, 'code') === 'EMESSAGE') return new Error(`This message is too large for ${host}.`);
  return new Error(LOST_WHILE_SENDING);
}

/** Connects, signs in and runs one job. Every error that isn't the job's own means that nothing was sent. */
async function signedIn<T>(
  { username, smtp }: ImapServers,
  password: string,
  network: Network,
  job: (connection: SMTPConnection, step: Step) => Promise<T>,
): Promise<T> {
  const { host, port, security } = smtp;
  const connection = new SMTPConnection({
    host,
    port,
    secure: security === 'tls',
    requireTLS: security === 'starttls',
    ignoreTLS: security === 'none',
    tls: { rejectUnauthorized: !isLoopback(host) },
    // Otherwise the name of this computer would end up in the headers of every message.
    name: '[127.0.0.1]',
    connectionTimeout: 20_000,
    greetingTimeout: 20_000,
    // After a large message, a server may take minutes to look for viruses.
    socketTimeout: 300_000,
    connection: network.smtp?.(smtp),
  });
  // A connection that breaks says so with an event, and the step that is running never hears about it.
  const broken = new Promise<never>((_resolve, reject) => {
    connection.on('error', reject);
    connection.on('end', () => reject(new Error('The connection ended.')));
  });
  broken.catch(() => undefined);
  const step: Step = (start) => {
    const finished = new Promise<never>((resolve, reject) => {
      start((error, value) => (error ? reject(error) : resolve(value as never)));
    });
    return Promise.race([broken, finished]);
  };
  try {
    try {
      await step((done) => connection.connect(done));
      await step((done) => connection.login({ user: username, pass: password }, done));
    } catch (error) {
      throw explainSignIn(error, smtp);
    }
    const result = await job(connection, step);
    connection.quit();
    return result;
  } catch (error) {
    connection.close();
    throw error;
  }
}

/** Finds out whether the server accepts the password. */
export function checkSmtp(servers: ImapServers, password: string, network: Network): Promise<void> {
  return signedIn(servers, password, network, () => Promise.resolve());
}

export interface Refusal {
  address: string;
  reason: string;
}

/** Sends a message and returns the addresses the server did not accept. The others get it all the same. */
export function sendOverSmtp(
  servers: ImapServers,
  password: string,
  network: Network,
  { from, to, raw }: { from: string; to: string[]; raw: string },
): Promise<Refusal[]> {
  return signedIn(servers, password, network, async (connection, step) => {
    const envelope = { from, to, size: raw.length };
    const { rejectedErrors = [] } = await step<SMTPConnectionSendInfo>((done) =>
      connection.send(envelope, raw, done),
    ).catch((error: unknown) => {
      throw explainSending(error, servers.smtp.host);
    });
    return rejectedErrors.map((error) => ({
      address: detailOf(error, 'recipient'),
      reason: detailOf(error, 'response'),
    }));
  });
}
