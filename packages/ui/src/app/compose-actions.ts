import {
  htmlToText,
  isPicture,
  newId,
  RecipientSchema,
  textToHtml,
  type Account,
  type Attachment,
  type Draft,
  type Message,
  type OutboxItem,
} from '@relaymail/mail-core';
import { toast } from 'sonner';
import { blankDraft, forwardDraft, mailtoDraft, replyDraft } from '../composer/new-draft';
import { fileToBase64 } from '../lib/files';
import { formatUpcoming } from '../lib/format';
import { useSettings } from '../state/settings';
import { useUi, type Notice, type OpenComposer } from '../state/ui';
import type { Services } from './runtime';
import { offerUndo, setUndo } from './undo';

type Place = OpenComposer['place'];

const SAVE_AFTER = 500;
/** Gmail and Outlook both refuse more than this. */
const MAX_BYTES = 25 * 1024 * 1024;
/** A toast keeps its old options until they are replaced. */
const plain = { action: undefined, duration: undefined, description: undefined };
const MENTIONS_FILE = /\b(?:attached|attachments?|attaching|enclosed)\b/i;
/** A model writes "[date]" where the notes leave something out. */
const PLACEHOLDER = /\[\p{L}[\p{L} ]{1,40}\]/u;

function problemWith(draft: Draft): Notice | null {
  const recipients = [...draft.to, ...draft.cc, ...draft.bcc];
  if (recipients.length === 0) return { text: 'Add at least one recipient.', canSendAnyway: false };
  const wrong = recipients.find((address) => !RecipientSchema.safeParse(address).success);
  if (wrong) return { text: `“${wrong.email}” is not an email address.`, canSendAnyway: false };
  const text = htmlToText(draft.html);
  const [gap] = PLACEHOLDER.exec(text) ?? [];
  if (gap) return { text: `The text still says “${gap}”.`, canSendAnyway: true };
  if (draft.subject.trim() === '') return { text: 'There is no subject.', canSendAnyway: true };
  const hasFile = draft.attachments.some((file) => file.contentId === null);
  if (!hasFile && MENTIONS_FILE.test(text)) {
    return { text: 'You mention an attachment, but nothing is attached.', canSendAnyway: true };
  }
  return null;
}

/** Whether two drafts answer the same conversation, or the same message when that is in Trash or Spam. */
function isSameAnswer(a: Draft, b: Draft): boolean {
  if (a.threadId !== null || b.threadId !== null) return a.threadId === b.threadId;
  return a.inReplyTo !== null && a.inReplyTo === b.inReplyTo;
}

/** The composer that has the keyboard focus. */
export function focusedComposerId(): string | null {
  return document.activeElement?.closest<HTMLElement>('[data-composer]')?.dataset.composer ?? null;
}

export type ComposeActions = ReturnType<typeof createComposeActions>;

export function createComposeActions({ engine, platform }: Services) {
  const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /** Files that are being read for a draft. Each promise tells whether all of them could be. */
  const adding = new Map<string, Promise<boolean>>();
  /** Messages the user wants to hear the end of, by their id in the outbox. */
  const leaving = new Map<string, Draft>();
  /** The messages with a problem, and the state they were in when the user was told about it. */
  const told = new Map<string, OutboxItem['state']>();
  /** When the next message goes out. */
  let nextDeparture = Infinity;
  /** Messages whose files are being loaded before they are forwarded. */
  const forwarding = new Set<string>();

  const composerOf = (id: string) => useUi.getState().composers.find(({ draft }) => draft.id === id);

  function patchComposer(id: string, patch: Partial<OpenComposer>): void {
    useUi.setState(({ composers }) => ({
      composers: composers.map((item) => (item.draft.id === id ? { ...item, ...patch } : item)),
    }));
  }

  function openDraft(draft: Draft, place: Place): void {
    useUi.setState(({ composers }) => ({
      composers: [
        ...composers
          .filter((item) => item.draft.id !== draft.id)
          // A new window needs the room.
          .map((item) =>
            place === 'window' && item.place === 'window' ? { ...item, minimized: true } : item,
          ),
        { draft, place, minimized: false, notice: null },
      ],
    }));
  }

  function stopTimer(id: string): boolean {
    clearTimeout(saveTimers.get(id));
    return saveTimers.delete(id);
  }

  async function saveDraft(id: string): Promise<void> {
    const composer = composerOf(id);
    if (stopTimer(id) && composer) await engine.save('drafts', [composer.draft]);
  }

  function updateDraft(id: string, patch: Partial<Draft>): void {
    const composer = composerOf(id);
    if (!composer) return;
    patchComposer(id, { draft: { ...composer.draft, ...patch, updatedAt: Date.now() }, notice: null });
    stopTimer(id);
    saveTimers.set(
      id,
      setTimeout(() => void saveDraft(id), SAVE_AFTER),
    );
  }

  /** Takes the composer off the screen. An untouched draft leaves nothing behind. */
  function closeComposer(id: string): void {
    void saveDraft(id);
    useUi.setState(({ composers }) => ({ composers: composers.filter(({ draft }) => draft.id !== id) }));
  }

  function currentAccount(): Account | undefined {
    const { view } = useUi.getState();
    const id =
      view.kind === 'inbox'
        ? view.accountId
        : view.kind === 'folder'
          ? engine.folders.get(view.folderId)?.accountId
          : null;
    return (id ? engine.accounts.get(id) : undefined) ?? [...engine.accounts.values()][0];
  }

  /** The message an answer is about: the one that was clicked, or the latest in the open conversation. */
  async function findMessage(messageId?: string): Promise<{ message: Message; account: Account } | null> {
    const { activeId } = useUi.getState();
    if (activeId === null) return null;
    const { messages, hidden } = await engine.conversation(activeId);
    const message = [...messages, ...hidden].find(({ id }) => id === messageId) ?? messages.at(-1);
    const account = message && engine.accounts.get(message.accountId);
    return account ? { message, account } : null;
  }

  function focusComposer(id: string): void {
    patchComposer(id, { minimized: false });
    // A window that was minimized can only take the focus once it is back on the screen.
    requestAnimationFrame(() => {
      document.querySelector<HTMLElement>(`[data-composer="${id}"] [contenteditable]`)?.focus();
    });
  }

  /** With a text, a new answer starts with it. One that exists already is opened as it is. */
  async function reply(kind: 'reply' | 'reply-all', messageId?: string, text?: string): Promise<void> {
    const found = await findMessage(messageId);
    if (!found) return;
    useUi.setState({ reading: true });
    const answer = replyDraft(kind, found.message, found.account);
    const saved = (await engine.store.drafts.all()).find((draft) => isSameAnswer(draft, answer));
    // Looked up after the last wait, or two quick presses would open two answers.
    const open = useUi.getState().composers.find(({ draft }) => isSameAnswer(draft, answer));
    if (open) return focusComposer(open.draft.id);
    const draft =
      text === undefined ? answer : { ...answer, html: textToHtml(text) + found.account.signature };
    openDraft(saved ?? draft, answer.threadId === null ? 'window' : 'thread');
    // An untouched draft is not kept when its composer is closed. This one has words in it already.
    if (text !== undefined && !saved) updateDraft(draft.id, {});
  }

  async function takeBack(itemId: string, place: Place): Promise<void> {
    leaving.delete(itemId);
    const item = await engine.outbox.cancel(itemId);
    if (!item) {
      const current = await engine.store.outbox.get(itemId);
      // It can still fail, so the user hears how it ends.
      if (current) return follow(current, 'Too late, the message is being sent…');
      toast.info('Too late, the message has already been sent.', { ...plain, id: itemId });
      return;
    }
    toast.dismiss(itemId);
    await engine.save('drafts', [item.draft]);
    openDraft(item.draft, place);
    if (item.isUncertain) {
      const text = 'This message may have gone out already.';
      toast.warning(`${text} Check your Sent folder before you send it again.`, { duration: 20_000 });
    }
  }

  /** Shows a message as being sent until its end is known. It may be known by now, so this looks right away. */
  function follow({ id, draft }: OutboxItem, text: string): Promise<void> {
    told.delete(id);
    leaving.set(id, draft);
    toast.loading(text, { ...plain, id });
    return reportSent();
  }

  /** Says that a message is late or was not sent. Scheduled ones are in the outbox without anybody watching. */
  function reportProblem({ id, draft, state, error, isUncertain }: OutboxItem): void {
    if (error === null) told.delete(id);
    if (error === null || state === 'sending' || told.get(id) === state) return;
    told.set(id, state);
    const name = draft.subject.trim() ? `“${draft.subject}”` : 'Your message';
    if (state === 'queued') {
      // Whoever hears that it is late also hears that it has left.
      leaving.set(id, draft);
      const description = `${error} Your message goes out when there is a connection.`;
      toast.info(`${name} has not left yet`, { id, description, duration: 10_000 });
    } else {
      const description = `${error} The message is under Scheduled.`;
      const what = isUncertain ? 'may not have been sent' : 'was not sent';
      toast.error(`${name} ${what}`, { ...plain, id, description });
    }
  }

  /** Follows messages out of the outbox, so the user hears whether they were really sent. */
  async function reportSent(): Promise<void> {
    // A message that is added while this waits is missing in what it reads.
    const followed = [...leaving];
    const waiting = await engine.store.outbox.all();
    nextDeparture = Math.min(...waiting.flatMap(({ state, sendAt }) => (state === 'failed' ? [] : sendAt)));
    const items = new Map(waiting.map((item) => [item.id, item]));
    const drafts = [...(await engine.store.drafts.all()), ...waiting.map(({ draft }) => draft)];
    const unsent = new Set(drafts.map(({ id }) => id));
    for (const item of items.values()) {
      if (item.state === 'failed') leaving.delete(item.id);
      reportProblem(item);
    }
    for (const [id, draft] of followed) {
      if (items.has(id) || !leaving.delete(id)) continue;
      // It never left when it was taken back, which another tab can do, or when its account was removed.
      if (unsent.has(draft.id) || !engine.accounts.has(draft.accountId)) toast.dismiss(id);
      else toast.success('Message sent', { ...plain, id });
    }
  }
  window.addEventListener('pagehide', () => {
    for (const id of [...saveTimers.keys()]) void saveDraft(id);
  });
  // Nothing leaves once the app is closed, so the browser asks first when a message is about to go out. There is only
  // this one handler, because starting over has to take it away.
  window.onbeforeunload = (event) => {
    if (nextDeparture < Date.now() + 60_000) event.preventDefault();
  };

  /** Without `sendAt` it goes out after the undo window. */
  async function send(id: string, sendAt?: number): Promise<void> {
    const files = adding.get(id);
    if (files) {
      patchComposer(id, {
        notice: { text: 'One moment, a file is still being added.', canSendAnyway: false },
      });
      if (!(await files)) return;
      // A picture goes into the text right after it was read, and has to be there.
      await new Promise((resolve) => setTimeout(resolve));
    }
    const composer = composerOf(id);
    if (!composer) return;
    const { draft, place, notice } = composer;
    const problem = problemWith(draft);
    // Asking twice would be a nuisance: the second press means "send it anyway".
    if (problem && !(problem.canSendAnyway && notice?.canSendAnyway)) {
      patchComposer(id, { notice: { ...problem, sendAt } });
      return;
    }
    stopTimer(id);
    // It leaves the screen before anything is saved, or a second click on Send would send it twice.
    closeComposer(id);
    const now = Date.now();
    const wait = useSettings.getState().undoSeconds * 1000;
    const item = await engine.outbox
      .queue(draft, { sendAt: sendAt ?? now + wait, scheduled: sendAt !== undefined })
      .catch(() => null);
    if (!item) {
      openDraft(draft, place);
      toast.error('Your message could not be stored, so it was not sent. Is the disk full?');
      return;
    }
    await engine.remove('drafts', [id]);
    if (sendAt !== undefined) {
      offerUndo(`Scheduled for ${formatUpcoming(sendAt, now)}`, () => takeBack(item.id, place));
      return;
    }
    leaving.set(item.id, draft);
    const undo = setUndo(() => takeBack(item.id, place));
    toast.loading('Sending…', {
      id: item.id,
      duration: Infinity,
      action: {
        label: 'Undo',
        onClick(event) {
          // The message stays on screen, because it has to say so when it is too late.
          event.preventDefault();
          void undo();
        },
      },
    });
  }

  /** Copies a file into the store. It is sent from there. */
  async function storeFile(file: File, inline: boolean): Promise<Attachment> {
    const id = newId();
    const name = file.name || 'image.png';
    await engine.save('blobs', [{ id, base64: await fileToBase64(file) }]);
    return {
      id,
      name,
      mimeType: file.type || 'application/octet-stream',
      size: file.size,
      // Pictures that browsers can't show, such as photos in HEIC, are attached instead.
      contentId: inline && isPicture(file.type, name) ? id : null,
    };
  }

  /** Stores a file of a message once more, for a draft. Null stands for a picture that is out of reach. */
  async function copyFile(message: Message, file: Attachment): Promise<Attachment | null> {
    const copy = { ...file, id: newId() };
    try {
      await engine.save('blobs', [{ id: copy.id, base64: await engine.attachment(message, file) }]);
    } catch (error) {
      // The text can go without a picture, but nobody should pass a message on without its files by mistake.
      if (file.contentId === null) throw error;
      return null;
    }
    return copy;
  }

  /** Lets `send` wait for files that are being read. */
  function trackFiles(id: string, reading: Promise<boolean>): void {
    const all = Promise.all([adding.get(id), reading]).then(([earlier = true, now]) => earlier && now);
    adding.set(id, all);
    void all.then(() => {
      if (adding.get(id) === all) adding.delete(id);
    });
  }

  function compose(): void {
    useUi.setState({ sidebarOver: false });
    const account = currentAccount();
    if (account) openDraft(blankDraft(account), 'window');
    // Nobody can write without an account, so the next step is to add one.
    else useUi.setState({ dialog: 'settings', settingsPage: 'accounts' });
  }

  return {
    openDraft,
    updateDraft,
    closeComposer,
    patchComposer,
    send,
    reply,
    compose,
    /** Links in mail: addresses open the composer, everything else opens outside the app. */
    openLink(address: string) {
      if (!URL.canParse(address)) return;
      const url = new URL(address);
      const account = currentAccount();
      if (url.protocol !== 'mailto:') void platform.openExternal(url.href);
      else if (account) openDraft(mailtoDraft(url, account), 'window');
    },
    async forward(messageId?: string) {
      const found = await findMessage(messageId);
      if (!found) return;
      const { message, account } = found;
      if (forwarding.has(message.id)) return;
      forwarding.add(message.id);
      const toastId = `forward-${message.id}`;
      const patience = setTimeout(() => toast.loading('Loading the attached files…', { id: toastId }), 400);
      try {
        const copies = await Promise.all(message.attachments.map((file) => copyFile(message, file)));
        const loaded = copies.filter((copy) => copy !== null);
        openDraft(forwardDraft(message, account, loaded), 'window');
        if (loaded.length === copies.length) toast.dismiss(toastId);
        else {
          const text = 'Some pictures in the text could not be loaded, so they are left out.';
          toast.warning(text, { id: toastId, duration: 10_000 });
        }
      } catch (error) {
        const reason = error instanceof Error ? error.message : '';
        toast.error(`The attached files could not be loaded. ${reason}`, { id: toastId });
      } finally {
        clearTimeout(patience);
        forwarding.delete(message.id);
      }
    },
    async addFiles(id: string, files: readonly File[], inline: boolean): Promise<Attachment[]> {
      const before = composerOf(id)?.draft.attachments ?? [];
      const total = [...before, ...files].reduce((sum, { size }) => sum + size, 0);
      if (total > MAX_BYTES) {
        toast.error('Attachments can be 25 MB together at most.');
        return [];
      }
      // An untouched draft is not kept when its composer is closed. This one has to be there for its files.
      updateDraft(id, {});
      const reading = Promise.allSettled(files.map((file) => storeFile(file, inline)));
      const isComplete = async () => (await reading).every(({ status }) => status === 'fulfilled');
      trackFiles(id, isComplete());
      const results = await reading;
      const added = results.flatMap((result) => (result.status === 'fulfilled' ? result.value : []));
      const unread = files.filter((_, index) => results[index]?.status === 'rejected');
      for (const { name } of unread) toast.error(`${name} could not be read, so it is not attached.`);

      // Looked up again: the user may have typed while the files were loading.
      const composer = composerOf(id);
      if (composer) {
        updateDraft(id, { attachments: [...composer.draft.attachments, ...added] });
        return added;
      }
      // Or closed the composer. There is no text to put a picture into now, so it is attached instead.
      const draft = await engine.store.drafts.get(id);
      const attached = added.map((file) => ({ ...file, contentId: null }));
      if (draft) {
        await engine.save('drafts', [{ ...draft, attachments: [...draft.attachments, ...attached] }]);
      }
      return [];
    },
    async discardDraft(draft: Draft, place: Place) {
      stopTimer(draft.id);
      useUi.setState(({ composers }) => ({
        composers: composers.filter((item) => item.draft.id !== draft.id),
      }));
      await engine.remove('drafts', [draft.id]);
      offerUndo('Draft deleted', async () => {
        await engine.save('drafts', [draft]);
        openDraft(draft, place);
      });
    },
    /** Pulls a scheduled or failed message back into the composer. */
    editOutgoing: (itemId: string) => takeBack(itemId, 'window'),
    /** Sends a scheduled message now, or a failed one again. */
    async sendNow(item: OutboxItem) {
      await engine.outbox.sendNow(item.id);
      await follow(item, 'Sending…');
    },
    /** Keeps the user posted about the outbox, and about what was in it when the app was closed. */
    followOutbox(): () => void {
      void engine.store.outbox.all().then((items) => {
        for (const { id, draft, state, scheduled } of items) {
          if (!scheduled && state !== 'failed') leaving.set(id, draft);
        }
        return reportSent();
      });
      return engine.subscribe(({ kinds }) => {
        if (kinds.has('outbox')) void reportSent();
      });
    },
  };
}
