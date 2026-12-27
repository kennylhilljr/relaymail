import { displayName, isInInbox, type ChangeKind, type MailEngine, type Message } from '@relaymail/mail-core';
import type { Platform } from '@relaymail/platform';
import { toast } from 'sonner';
import { useSettings } from '../state/settings';

const SYNC_EVERY = 60_000;
const CHANNEL = 'relaymail';
const LOCK = 'relaymail-background';

type TabMessage = ChangeKind[] | 'restart';

/** Loads the app again. The mail on this page is gone already, so nothing asks whether to stay. */
function restart(): void {
  window.onbeforeunload = null;
  location.reload();
}

/** Does the same in every open tab. */
export function restartEverywhere(): void {
  new BroadcastChannel(CHANNEL).postMessage('restart' satisfies TabMessage);
  restart();
}

/** Tells other tabs what changed here, and reads again what they changed. */
function shareWithOtherTabs(engine: MailEngine, reloadSettings: () => void): void {
  const tabs = new BroadcastChannel(CHANNEL);
  let timer: ReturnType<typeof setTimeout> | undefined;
  engine.subscribe(({ kinds, reloaded }) => {
    const changed = [...kinds].filter((kind) => kind !== 'sync');
    if (!reloaded && changed.length > 0) tabs.postMessage(changed satisfies TabMessage);
  });
  tabs.onmessage = ({ data }: MessageEvent<TabMessage>) => {
    if (data === 'restart') return restart();
    if (data.every((kind) => kind === 'settings')) return reloadSettings();
    clearTimeout(timer);
    timer = setTimeout(() => void engine.reload(), 250);
  };
}

function reportUnread(engine: MailEngine, platform: Platform): void {
  let reported = -1;
  const report = () => {
    const unread = engine.threads.filter(
      (thread) => thread.unreadCount > 0 && isInInbox(thread, engine.folders),
    ).length;
    if (unread === reported) return;
    reported = unread;
    void platform.setUnreadCount(unread);
  };
  engine.subscribe(({ kinds }) => {
    if (kinds.has('threads')) report();
  });
  report();
}

/** Edits show up at once, so somebody has to say it when the mail server doesn't want one. */
function reportRefusals(engine: MailEngine): void {
  engine.subscribe(({ refused }) => {
    if (refused !== null) toast.error('Your change was taken back', { id: 'refused', description: refused });
  });
}

/** Sends due mail, wakes snoozed threads, fetches new mail, has it sorted and announces it. */
function runMailLoop({ engine, platform, sortArrivals }: BackgroundWork): void {
  const sync = () => {
    for (const id of engine.accounts.keys()) void engine.sync(id);
  };
  sync();
  setInterval(sync, SYNC_EVERY);
  setInterval(() => void engine.tick(), 1000);
  window.addEventListener('online', sync);
  engine.subscribe(({ arrived }) => {
    const [first, ...more] = arrived;
    if (!first) return;
    void sortArrivals(arrived);
    if (!useSettings.getState().notifications) return;
    void platform.notify(
      more.length === 0
        ? { title: displayName(first.from), body: first.subject }
        : {
            title: `${arrived.length} new messages`,
            body: arrived.map(({ from }) => displayName(from)).join(', '),
          },
    );
  });
}

interface BackgroundWork {
  engine: MailEngine;
  platform: Platform;
  sortArrivals: (messages: readonly Message[]) => Promise<void>;
  /** Answers what Claude's own apps ask, for as long as the page is open. */
  serveClaude: () => Promise<never>;
  reloadSettings: () => void;
}

export function startBackgroundWork(work: BackgroundWork): void {
  const { engine, platform, reloadSettings } = work;
  shareWithOtherTabs(engine, reloadSettings);
  reportUnread(engine, platform);
  reportRefusals(engine);
  const run = async () => {
    // Whoever had the lock is gone, so a message that was still on its way was cut off.
    await engine.outbox.recover();
    runMailLoop(work);
    return work.serveClaude();
  };
  // Only one tab holds the lock, so a message is never sent twice. When that tab closes, the next one takes over.
  void navigator.locks.request(LOCK, { ifAvailable: true }, async (lock) => {
    if (!lock) return void navigator.locks.request(LOCK, run);
    // Nobody else had it, so no other tab is open and nobody misses these files.
    await engine.removeLostFiles().catch(() => undefined);
    return run();
  });
}
