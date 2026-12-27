import type { ImapServers, MailServer } from '@relaymail/platform';
import hoodiecrow from 'hoodiecrow-imap';
import { SMTPServer } from 'smtp-server';
import type { Network } from '../imap/connection';
import { createSocketPair, type SocketPair } from './socket-pair';

export const EMAIL = 'alex@mail.example';
export const PASSWORD = 'correct horse battery';

/** What most mail servers can do today. */
export const MODERN = [
  'ID',
  'UIDPLUS',
  'MOVE',
  'SPECIAL-USE',
  'LIST-EXTENDED',
  'LIST-STATUS',
  'ENABLE',
  'CONDSTORE',
  'NAMESPACE',
];

/** A message the way it travels. */
export function letter(subject: string, body = 'See you at nine.'): string {
  return [
    'From: Sarah Chen <sarah@harborline.example>',
    `To: ${EMAIL}`,
    `Subject: ${subject}`,
    `Message-ID: <${subject.toLowerCase().replaceAll(' ', '-')}@harborline.example>`,
    '',
    body,
  ].join('\r\n');
}

interface Delivery {
  from: string;
  to: string[];
  raw: string;
}

/** An IMAP and an SMTP server in memory. They accept one user, and nobody whose address starts with "nobody". */
export function createMailServers({ plugins = MODERN, storage }: { plugins?: string[]; storage: object }) {
  const imap = hoodiecrow({ plugins, storage, users: { [EMAIL]: { password: PASSWORD } } });
  const deliveries: Delivery[] = [];
  const smtp = new SMTPServer({
    disableReverseLookup: true,
    disabledCommands: ['STARTTLS'],
    allowInsecureAuth: true,
    logger: false,
    greetingDelay: 0,
    onAuth({ username, password }, _session, done) {
      if (username === EMAIL && password === PASSWORD) done(null, { user: username });
      else done(new Error('Use an app password'));
    },
    onRcptTo({ address }, _session, done) {
      done(address.startsWith('nobody') ? new Error('No such user here') : null);
    },
    onData(stream, { envelope }, done) {
      const chunks: Buffer[] = [];
      stream.on('data', (chunk: Buffer) => chunks.push(chunk));
      stream.on('end', () => {
        const from = envelope.mailFrom ? envelope.mailFrom.address : '';
        const to = envelope.rcptTo.map(({ address }) => address);
        deliveries.push({ from, to, raw: Buffer.concat(chunks).toString() });
        done();
      });
    },
  });

  const imapConnections: SocketPair[] = [];
  const smtpConnections: SocketPair[] = [];
  const network: Network = {
    imap: {
      connect(_options, onConnect) {
        const pair = createSocketPair();
        imapConnections.push(pair);
        imap.createClient(pair.server);
        setImmediate(onConnect);
        return pair.client;
      },
    },
    smtp() {
      const pair = createSocketPair();
      smtpConnections.push(pair);
      smtp.connect(pair.server, {});
      return pair.client;
    },
  };
  /** From now on, the IMAP server says no to this command for this folder. */
  function refuse(command: string, folder: string): void {
    const usual = imap.getCommandHandler(command);
    imap.setCommandHandler(command, (connection, parsed, data, callback) => {
      if (parsed.attributes?.[0]?.value !== folder) return usual(connection, parsed, data, callback);
      const attributes = [{ type: 'TEXT', value: 'Permission denied' }];
      connection.send({ tag: parsed.tag, command: 'NO', attributes }, command, parsed, data);
      callback();
    });
  }
  const at = (port: number): MailServer => ({ host: 'localhost', port, security: 'none' });
  const servers: ImapServers = { username: EMAIL, imap: at(143), smtp: at(587) };
  return { imap, network, servers, deliveries, imapConnections, smtpConnections, refuse };
}
