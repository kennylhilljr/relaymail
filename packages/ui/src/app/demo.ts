import type { DemoMailbox, MailEngine } from '@relaymail/mail-core';

/** Fills an empty store with the demo accounts. Resolves when both inboxes have mail; the rest keeps coming in. */
export async function seedDemo(engine: MailEngine, mailbox: DemoMailbox): Promise<void> {
  await engine.save('tasks', mailbox.tasks);
  await engine.save('events', mailbox.events);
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
