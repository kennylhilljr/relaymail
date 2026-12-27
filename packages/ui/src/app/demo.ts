import type { DemoFiles, DemoMailbox, MailEngine, MailStore } from '@relaymail/mail-core';
import { z } from 'zod';

/** Files that were sent in the demo. The ones in `blobs` belong to messages that are still being written. */
export function demoFiles(store: MailStore): DemoFiles {
  const key = (id: string) => `demo-file.${id}`;
  return {
    get: async (id) => z.string().safeParse(await store.getSetting(key(id))).data,
    set: (id, base64) => store.setSetting(key(id), base64),
  };
}

/** Fills an empty store with the demo accounts. Resolves when both inboxes have mail; the rest keeps coming in. */
export async function seedDemo(engine: MailEngine, mailbox: DemoMailbox): Promise<void> {
  await engine.save('tasks', mailbox.tasks);
  await engine.save('events', mailbox.events);
  await engine.save('notes', mailbox.notes);
  await engine.save('snippets', mailbox.snippets);
  await engine.save('drafts', mailbox.drafts);
  await engine.store.outbox.put(mailbox.outbox);
  await engine.save('accounts', mailbox.accounts);

  const firstPages = new Promise<void>((resolve) => {
    const stop = engine.subscribe(() => {
      if (!mailbox.accounts.every(({ id }) => engine.threads.some((thread) => thread.accountId === id)))
        return;
      stop();
      resolve();
    });
  });
  const everything = Promise.all(mailbox.accounts.map(({ id }) => engine.sync(id)));
  await Promise.race([firstPages, everything]);
  for (const { threadId, until } of mailbox.snoozed) await engine.act([threadId], { type: 'snooze', until });
}
