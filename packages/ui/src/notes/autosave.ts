import { ChangeRejectedError } from '@relaymail/mail-core';

/** `conflict`: the note was changed somewhere else, and the user has to choose. */
export type SaveStatus = 'saved' | 'unsaved' | 'failed' | 'conflict';

export interface AutosaveState {
  text: string;
  status: SaveStatus;
  /** Why it wasn't saved. */
  error: string | null;
}

interface AutosaveOptions {
  /** Saves a text that was made from `base`, and returns it as it is stored now. */
  save: (text: string, base: string) => Promise<string>;
  /** Gets a text that could not be saved while its editor is no longer there. */
  onLost: (text: string) => void;
  delay?: number;
}

/** Saves a text a moment after the last key press, and never two versions at the same time. */
export class Autosave {
  readonly #options: AutosaveOptions;
  readonly #listeners = new Set<() => void>();
  #state: AutosaveState;
  /** What is stored, and what was sent to be stored. They differ when Notes tidies a text up. */
  #base: string;
  #saved: string;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #running: Promise<void> | null = null;
  #isOpen = true;

  constructor(stored: string, options: AutosaveOptions) {
    this.#options = options;
    this.#base = stored;
    this.#saved = stored;
    this.#state = { text: stored, status: 'saved', error: null };
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  getState = (): AutosaveState => this.#state;

  #set(state: AutosaveState): void {
    this.#state = state;
    for (const listener of this.#listeners) listener();
  }

  change(text: string): void {
    const { status } = this.#state;
    if (status === 'conflict') return this.#set({ ...this.#state, text });
    this.#set({ text, status: text === this.#saved ? 'saved' : 'unsaved', error: null });
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => void this.flush(), this.#options.delay ?? 800);
  }

  /** The note as it is stored now. Shown unless the user has changed something that isn't saved yet. */
  receive(stored: string): void {
    if (stored === this.#base || this.#running || this.#state.status !== 'saved') return;
    this.useOther(stored);
  }

  /** Saves what isn't saved yet. */
  flush(): Promise<void> {
    clearTimeout(this.#timer);
    this.#running ??= this.#save().finally(() => {
      this.#running = null;
    });
    return this.#running;
  }

  async #save(): Promise<void> {
    while (this.#state.text !== this.#saved && this.#state.status !== 'conflict') {
      const { text } = this.#state;
      try {
        this.#base = await this.#options.save(text, this.#base);
        this.#saved = text;
      } catch (error) {
        const status = error instanceof ChangeRejectedError ? 'conflict' : 'failed';
        this.#set({
          text: this.#state.text,
          status,
          error: error instanceof Error ? error.message : 'Something went wrong.',
        });
        if (!this.#isOpen) this.#options.onLost(this.#state.text);
        return;
      }
      const isDone = this.#state.text === text;
      this.#set({ text: this.#state.text, status: isDone ? 'saved' : 'unsaved', error: null });
    }
  }

  /** Ends a conflict: this text takes the place of the other version. */
  keepMine(other: string): Promise<void> {
    this.#base = other;
    this.#set({ ...this.#state, status: 'unsaved', error: null });
    return this.flush();
  }

  /** Ends a conflict: the other version takes the place of this text. */
  useOther(other: string): void {
    this.#base = other;
    this.#saved = other;
    this.#set({ text: other, status: 'saved', error: null });
  }

  /** For a note that is being deleted. */
  cancel(): void {
    clearTimeout(this.#timer);
    this.#saved = this.#state.text;
  }

  open(): void {
    this.#isOpen = true;
  }

  /** The editor goes away. What it still has to save is saved, or handed over. */
  close(): void {
    this.#isOpen = false;
    const { text, status } = this.#state;
    if (text === this.#saved) return;
    if (status === 'conflict') this.#options.onLost(text);
    else void this.flush();
  }
}
