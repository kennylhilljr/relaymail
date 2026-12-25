/** The IMAP server that the tests run against. It comes without types, so these are the parts in use. */
declare module 'hoodiecrow-imap' {
  import type { Duplex } from 'node:stream';

  interface ParsedCommand {
    tag: string;
    attributes?: ({ value?: string } | null)[];
  }
  interface Connection {
    send(answer: object, description: string, parsed: ParsedCommand, data: unknown): void;
  }
  type CommandHandler = (
    connection: Connection,
    parsed: ParsedCommand,
    data: unknown,
    callback: () => void,
  ) => void;

  interface ImapServer {
    getCommandHandler(command: string): CommandHandler;
    setCommandHandler(command: string, handler: CommandHandler): void;
    createClient(socket: Duplex): void;
    createMailbox(path: string): void;
    deleteMailbox(path: string): void;
    appendMessage(path: string, flags: string[], arrivedAt: Date, raw: string): void;
  }

  export default function hoodiecrow(options: {
    plugins: string[];
    storage: object;
    users: Record<string, { password: string }>;
  }): ImapServer;
}
