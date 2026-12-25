import { UncertainError, UnreachableError } from './adapters/types';
import { newId } from './id';
import type { Draft, OutboxItem } from './schemas';
import type { Collection } from './store/types';

export interface OutboxOptions {
  items: Collection<OutboxItem>;
  /** Hands the message to the provider. Throws an `UnreachableError` if it can be tried again. */
  deliver(item: OutboxItem): Promise<void>;
  now(): number;
  onChange(): void;
}

/** Waits this long past `sendAt`, so an Undo clicked at the last moment still wins. */
const GRACE_MS = 400;
/** How long a message waits before it looks for a connection again. */
const RETRY_MS = 30_000;

export const INTERRUPTED_MESSAGE =
  'RelayMail closed while this was being sent. Check your Sent folder before you try again.';

/**
 * Holds messages until they are due. Undo Send and Schedule Send both go through here, and each message is
 * saved before its countdown starts, so closing the app doesn't lose it.
 */
export class Outbox {
  readonly #options: OutboxOptions;
  #busy = false;

  constructor(options: OutboxOptions) {
    this.#options = options;
  }

  async queue(draft: Draft, when: { sendAt: number; scheduled: boolean }): Promise<OutboxItem> {
    const item: OutboxItem = { id: newId(), draft, ...when, state: 'queued', error: null };
    await this.#save(item);
    return item;
  }

  /** Takes a message back and returns it, or null when it is on its way or has already left. */
  async cancel(id: string): Promise<OutboxItem | null> {
    const item = await this.#options.items.change(id, (now) => (now.state === 'sending' ? now : null));
    if (!item || item.state === 'sending') return null;
    this.#options.onChange();
    return item;
  }

  /** Makes a message due. The tab that sends mail picks it up within a second. */
  async sendNow(id: string): Promise<void> {
    const sendAt = this.#options.now() - GRACE_MS;
    await this.#options.items.change(id, (now) =>
      now.state === 'sending' ? now : { ...now, state: 'queued', error: null, sendAt },
    );
    this.#options.onChange();
  }

  /**
   * Run before the first `sendDue`, when no other tab sends mail anymore. Nobody knows whether a message that was
   * mid-send got out, so it is never resent automatically.
   */
  async recover(): Promise<void> {
    const interrupted = (await this.#options.items.all()).filter((item) => item.state === 'sending');
    if (interrupted.length === 0) return;
    await this.#options.items.put(
      interrupted.map((item) => ({
        ...item,
        state: 'failed' as const,
        error: INTERRUPTED_MESSAGE,
        isUncertain: true,
      })),
    );
    this.#options.onChange();
  }

  /** Only one tab may call this. */
  async sendDue(): Promise<void> {
    if (this.#busy) return;
    this.#busy = true;
    try {
      const now = this.#options.now();
      const items = await this.#options.items.all();
      for (const item of items) {
        if (item.state === 'queued' && item.sendAt + GRACE_MS <= now) await this.#send(item);
      }
    } finally {
      this.#busy = false;
    }
  }

  async #send({ id }: OutboxItem): Promise<void> {
    // It may have been taken back since the list was read. From here on, that is no longer possible.
    const item = await this.#options.items.change(id, (now) =>
      now.state === 'queued' ? { ...now, state: 'sending' } : now,
    );
    if (item?.state !== 'queued') return;
    this.#options.onChange();
    try {
      await this.#options.deliver(item);
      await this.#options.items.remove([item.id]);
      this.#options.onChange();
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'The message could not be sent.';
      const next: Partial<OutboxItem> =
        error instanceof UnreachableError
          ? { sendAt: this.#options.now() + RETRY_MS, isUncertain: error.mayHaveArrived }
          : { state: 'failed', isUncertain: error instanceof UncertainError };
      await this.#save({ ...item, ...next, error: reason });
    }
  }

  async #save(item: OutboxItem): Promise<void> {
    await this.#options.items.put([item]);
    this.#options.onChange();
  }
}
