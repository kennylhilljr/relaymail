import type { DatabaseSync } from 'node:sqlite';
import { UncertainError, type Message, type OutgoingMessage } from '@relaymail/mail-core';
import { sentCopy, type Clock } from '@relaymail/mail-core/providers';
import { z } from 'zod';

const MONTH = 30 * 24 * 3_600_000;

/** The message went out, and there is something the user has to know about it. It must not be sent again. */
export class DeliveredError extends UncertainError {
  override name = 'DeliveredError';
  constructor(
    message: string,
    readonly copy: Message,
  ) {
    super(message);
  }
}

/** Where the sent copy is. What the message said is not kept. */
const PlaceSchema = z.object({
  id: z.string(),
  accountId: z.string(),
  threadId: z.string(),
  folderId: z.string(),
  sentAt: z.number(),
});

/**
 * Makes sure that a message goes out once, however often a page asks for it. A page asks again when it lost the
 * connection to this server and can't know what became of the first try.
 */
export function createSentLog(database: DatabaseSync, clock: Clock) {
  database.exec(
    'CREATE TABLE IF NOT EXISTS sent (id TEXT PRIMARY KEY, at INTEGER NOT NULL, place TEXT) STRICT',
  );
  const find = database.prepare('SELECT place FROM sent WHERE id = ?');
  const begin = database.prepare('INSERT INTO sent (id, at) VALUES (?, ?)');
  const finish = database.prepare('UPDATE sent SET place = ? WHERE id = ?');
  const forget = database.prepare('DELETE FROM sent WHERE id = ?');
  const forgetOld = database.prepare('DELETE FROM sent WHERE at < ?');
  const running = new Map<string, Promise<Message>>();

  return async (mail: OutgoingMessage, send: () => Promise<Message>): Promise<Message> => {
    const current = running.get(mail.id);
    if (current) return current;
    const known = find.get(mail.id);
    if (typeof known?.place === 'string') return sentCopy(mail, PlaceSchema.parse(JSON.parse(known.place)));
    if (known) {
      forget.run(mail.id);
      throw new UncertainError(
        'The RelayMail server stopped while this was being sent. Check your Sent folder before you try again.',
      );
    }
    forgetOld.run(clock.now() - MONTH);
    begin.run(mail.id, clock.now());
    const remember = (copy: Message) => finish.run(JSON.stringify(PlaceSchema.parse(copy)), mail.id);
    const run = send()
      .then(
        (message) => {
          remember(message);
          return message;
        },
        (error: unknown) => {
          if (error instanceof DeliveredError) remember(error.copy);
          else forget.run(mail.id);
          throw error;
        },
      )
      .finally(() => running.delete(mail.id));
    running.set(mail.id, run);
    return run;
  };
}

export type SendOnce = ReturnType<typeof createSentLog>;
