import {
  htmlToText,
  newId,
  RecipientSchema,
  type Account,
  type Attachment,
  type Draft,
  type Message,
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
const MENTIONS_FILE = /\b(?:attached|attachments?|attaching|enclosed)\b/i;

function problemWith(draft: Draft): Notice | null {
  const recipients = [...draft.to, ...draft.cc, ...draft.bcc];
  if (recipients.length === 0) return { text: 'Add at least one recipient.', canSendAnyway: false };
  const wrong = recipients.find((address) => !RecipientSchema.safeParse(address).success);
  if (wrong) return { text: `“${wrong.email}” is not an email address.`, canSendAnyway: false };
  if (draft.subject.trim() === '') return { text: 'There is no subject.', canSendAnyway: true };
  const hasFile = draft.attachments.some((file) => file.contentId === null);
  if (!hasFile && MENTIONS_FILE.test(htmlToText(draft.html))) {
    return { text: 'You mention an attachment, but nothing is attached.', canSendAnyway: true };
  }
  return null;
}

/** The composer that has the keyboard focus. */
export function focusedComposerId(): string | null {
  return document.activeElement?.closest<HTMLElement>('[data-composer]')?.dataset.composer ?? null;
}

export type ComposeActions = ReturnType<typeof createComposeActions>;

export function createComposeActions({ engine, platform }: Services) {
  const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /** Messages in their undo window, with the place their composer had. */
  const leaving = new Map<string, Place>();
  /** Those of them that wait for a connection, which the user has been told. */
  const delayed = new Set<string>();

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
    const messages = await engine.messages(activeId);
    const message = messages.find(({ id }) => id === messageId) ?? messages.at(-1);
    const account = message && engine.accounts.get(message.accountId);
    return account ? { message, account } : null;
  }

  function focusComposer(id: string): void {
    document.querySelector<HTMLElement>(`[data-composer="${id}"] [contenteditable]`)?.focus();
  }

  async function reply(kind: 'reply' | 'reply-all', messageId?: string): Promise<void> {
    const found = await findMessage(messageId);
    if (!found) return;
    const { message, account } = found;
    useUi.setState({ reading: true });
    const saved = (await engine.store.drafts.all()).find((draft) => draft.threadId === message.threadId);
    // Looked up after the last wait, or two quick presses would open two answers.
    const open = useUi.getState().composers.find(({ draft }) => draft.threadId === message.threadId);
    if (open) return focusComposer(open.draft.id);
    openDraft(saved ?? replyDraft(kind, message, account), 'thread');
  }

  async function takeBack(itemId: string, place: Place): Promise<void> {
    leaving.delete(itemId);
    toast.dismiss(itemId);
    const draft = await engine.outbox.cancel(itemId);
    if (!draft) {
      toast('Too late, the message has already been sent.');
      return;
    }
    await engine.save('drafts', [draft]);
    openDraft(draft, place);
  }

  /** Follows messages out of the outbox, so the user hears whether they were really sent. */
  async function reportSent(): Promise<void> {
    if (leaving.size === 0) return;
    const items = new Map((await engine.store.outbox.all()).map((item) => [item.id, item]));
    for (const id of leaving.keys()) {
      const item = items.get(id);
      if (item && item.state !== 'failed') {
        if (item.error !== null && !delayed.has(id)) {
          delayed.add(id);
          toast(`${item.error} Your message goes out when there is a connection.`, { id, duration: 10_000 });
        }
        continue;
      }
      leaving.delete(id);
      // A toast keeps its old options until they are replaced.
      const options = { id, action: undefined, duration: undefined };
      if (!item) toast.success('Message sent', options);
      else toast.error(`Not sent. ${item.error ?? ''} It is waiting under Scheduled.`, options);
    }
  }
  engine.subscribe(({ kinds }) => {
    if (kinds.has('outbox')) void reportSent();
  });
  window.addEventListener('pagehide', () => {
    for (const id of [...saveTimers.keys()]) void saveDraft(id);
  });

  /** Without `sendAt` it goes out after the undo window. */
  async function send(id: string, sendAt?: number): Promise<void> {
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
    leaving.set(item.id, place);
    const undo = setUndo(() => takeBack(item.id, place));
    toast.loading('Sending…', {
      id: item.id,
      duration: Infinity,
      action: { label: 'Undo', onClick: () => void undo() },
    });
  }

  function compose(): void {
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
      const files = await Promise.all(
        message.attachments
          .filter((file) => file.contentId === null)
          .map(async (file) => ({
            copy: { ...file, id: newId() },
            base64: await engine.attachment(message, file),
          })),
      );
      await engine.save(
        'blobs',
        files.map(({ copy, base64 }) => ({ id: copy.id, base64 })),
      );
      openDraft(
        forwardDraft(
          message,
          account,
          files.map(({ copy }) => copy),
        ),
        'window',
      );
    },
    async addFiles(id: string, files: readonly File[], inline: boolean): Promise<Attachment[]> {
      const before = composerOf(id)?.draft.attachments ?? [];
      const total = [...before, ...files].reduce((sum, { size }) => sum + size, 0);
      if (total > MAX_BYTES) {
        toast.error('Attachments can be 25 MB together at most.');
        return [];
      }
      const added = await Promise.all(
        files.map(async (file): Promise<Attachment> => {
          const fileId = newId();
          await engine.save('blobs', [{ id: fileId, base64: await fileToBase64(file) }]);
          return {
            id: fileId,
            name: file.name || 'image.png',
            mimeType: file.type || 'application/octet-stream',
            size: file.size,
            contentId: inline ? fileId : null,
          };
        }),
      );
      // Read again: the user may have typed while the files were loading.
      const attachments = composerOf(id)?.draft.attachments ?? [];
      updateDraft(id, { attachments: [...attachments, ...added] });
      return added;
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
  };
}
